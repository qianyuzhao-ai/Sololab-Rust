import AVFoundation
import Foundation

protocol TranscriptionSocket {
    func resume()
    func send(_ message: URLSessionWebSocketTask.Message) async throws
    func receive() async throws -> URLSessionWebSocketTask.Message
    func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?)
}

extension URLSessionWebSocketTask: TranscriptionSocket {}

struct VoicePreferences: Decodable {
    var smart = false
    var vocabulary: [String] = []

    var transcriptionConfig: [String: Any] {
        var config = [String: Any]()
        if smart { config["mode"] = "SMART" }
        if !vocabulary.isEmpty { config["customVocabulary"] = vocabulary }
        return config
    }
}

// A single manual activity per connection. Queue audio during the handshake
// so speech immediately after the shortcut is retained.
final class Stream {
    let id: String
    private let preferences: VoicePreferences
    private let socket: TranscriptionSocket
    private let engine = AVAudioEngine()
    private var frames: AsyncStream<Data>.Continuation?
    private var timeout: DispatchWorkItem?
    private var closed = false
    private(set) var stopping = false
    private var lastLevelAt: CFAbsoluteTime = 0
    var update: (String, String) -> Void = { _, _ in }
    var onLevel: (Float) -> Void = { _ in }

    init(id: String, socket: TranscriptionSocket, preferences: VoicePreferences = VoicePreferences()) {
        self.preferences = preferences
        self.id = id
        self.socket = socket
    }

    convenience init(id: String, key: String, preferences: VoicePreferences) {
        let url = URL(string: "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent")!
        var request = URLRequest(url: url)
        request.setValue(key, forHTTPHeaderField: "x-goog-api-key")
        self.init(id: id, socket: URLSession.shared.webSocketTask(with: request), preferences: preferences)
    }

    private func timer(_ seconds: Double, _ action: @escaping () -> Void) {
        timeout?.cancel()
        let work = DispatchWorkItem(block: action)
        timeout = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    func start() {
        AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
            DispatchQueue.main.async {
                guard let self, !self.closed else { return }
                guard granted else { self.update("error", "请在系统设置中允许 SoloLab 使用麦克风"); return }
                self.record()
            }
        }
    }

    private func record() {
        let node = engine.inputNode
        let input = node.outputFormat(forBus: 0)
        guard input.sampleRate > 0, input.channelCount > 0,
              let pcm = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000,
                                      channels: 1, interleaved: false),
              let converter = AVAudioConverter(from: input, to: pcm) else {
            update("error", "没有可用的麦克风"); return
        }
        let audio = AsyncStream<Data>(bufferingPolicy: .bufferingOldest(200)) { self.frames = $0 }
        guard let queue = frames else { return }
        node.installTap(onBus: 0, bufferSize: 2048, format: input) { [weak self] buffer, _ in
            let capacity = AVAudioFrameCount(ceil(Double(buffer.frameLength) * 16000 / input.sampleRate)) + 64
            guard let output = AVAudioPCMBuffer(pcmFormat: pcm, frameCapacity: capacity) else { return }
            var supplied = false
            let result = converter.convert(to: output, error: nil) { _, status in
                if supplied { status.pointee = .noDataNow; return nil }
                supplied = true
                status.pointee = .haveData
                return buffer
            }
            if result == .error {
                DispatchQueue.main.async { self?.update("error", "麦克风音频转换失败") }
            } else if let samples = output.int16ChannelData, output.frameLength > 0 {
                let count = Int(output.frameLength)
                let ptr = samples[0]
                let now = CFAbsoluteTimeGetCurrent()
                if let self, now - self.lastLevelAt >= 0.028 {
                    self.lastLevelAt = now
                    var sumSq: Float = 0
                    for i in 0..<count {
                        let v = Float(ptr[i]) / 32768.0
                        sumSq += v * v
                    }
                    let rms = sqrt(sumSq / Float(count))
                    let db = 20.0 * log10(max(rms, 1e-5))
                    let normalized = max(0.0, min(1.0, (db + 50.0) / 38.0))
                    DispatchQueue.main.async { [weak self] in
                        guard let self, !self.closed, !self.stopping else { return }
                        self.onLevel(normalized)
                    }
                }
                let data = Data(bytes: ptr, count: count * 2)
                if case .dropped = queue.yield(data) {
                    DispatchQueue.main.async { self?.update("error", "网络过慢，听写已停止") }
                }
            }
        }
        do { try engine.start() } catch { update("error", "无法启动麦克风"); return }
        update("recording", "")
        timer(15) { [weak self] in self?.update("error", "连接 Gemini 超时") }
        socket.resume()
        Task { @MainActor in
            do { try await run(audio) }
            catch { if !closed { update("error", "Gemini 连接失败，请检查网络、密钥和模型权限") } }
        }
    }

    private func send(_ message: [String: Any]) async throws {
        let data = try JSONSerialization.data(withJSONObject: message)
        try await socket.send(.string(String(decoding: data, as: UTF8.self)))
    }

    @MainActor func run(_ audio: AsyncStream<Data>) async throws {
        try await send(["setup": [
            "model": "models/gemini-transcribe-live-1",
            "generationConfig": ["responseModalities": ["TEXT"]],
            "realtimeInputConfig": ["automaticActivityDetection": ["disabled": true]],
            "inputAudioTranscription": preferences.transcriptionConfig
        ]])
        var ready = false
        while !closed {
            let data: Data
            switch try await socket.receive() {
            case .string(let text): data = Data(text.utf8)
            case .data(let bytes): data = bytes
            @unknown default: continue
            }
            guard !closed, let msg = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
            if msg["error"] != nil { update("error", "Google 拒绝请求，请检查密钥、模型权限及配额"); return }
            if msg["setupComplete"] != nil && !ready {
                ready = true
                if !stopping { timer(120) { [weak self] in self?.stop() } }
                Task { @MainActor in
                    do {
                        try await send(["realtimeInput": ["activityStart": [String: Any]()]])
                        for await chunk in audio {
                            guard !closed else { return }
                            try await send(["realtimeInput": ["audio": [
                                "mimeType": "audio/pcm;rate=16000", "data": chunk.base64EncodedString()
                            ]]])
                        }
                        if !closed { try await send(["realtimeInput": ["activityEnd": [String: Any]()]]) }
                    } catch { if !closed { update("error", "音频传输中断") } }
                }
            }
            guard let content = msg["serverContent"] as? [String: Any] else { continue }
            if let final = content["inputTranscription"] as? [String: Any] {
                let text = (final["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if text.isEmpty { update("error", "没有识别到语音") }
                else { update("final", text) }
                return
            }
            if let partial = content["interimInputTranscription"] as? [String: Any],
               let text = partial["text"] as? String, !stopping { update("recording", text) }
        }
    }

    private func endAudio() {
        guard let frames else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        frames.finish()
        self.frames = nil
    }

    func stop() {
        guard !stopping else { return }
        guard frames != nil else { update("cancel", ""); return }
        stopping = true
        endAudio()
        update("transcribing", "")
        timer(15) { [weak self] in self?.update("error", "等待转写超时，请重试") }
    }

    func close() {
        closed = true
        timeout?.cancel()
        endAudio()
        socket.cancel(with: .goingAway, reason: nil)
    }
}
