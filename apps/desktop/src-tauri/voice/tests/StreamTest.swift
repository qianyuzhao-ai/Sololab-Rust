// Run with swiftc voice/Stream.swift voice/tests/StreamTest.swift -o /tmp/solo-stream && /tmp/solo-stream
import Foundation

private final class Fixture: TranscriptionSocket {
    typealias Message = URLSessionWebSocketTask.Message
    var config: [String: Any]?
    var sent = [String]()
    private var reply: AsyncStream<Message>.Continuation!
    private var replies: AsyncStream<Message>.Iterator
    init() {
        var producer: AsyncStream<Message>.Continuation!
        replies = AsyncStream<Message> { producer = $0 }.makeAsyncIterator()
        reply = producer
    }

    func resume() {}
    func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {}
    func send(_ message: Message) async throws {
        guard case .string(let json) = message else { fatalError() }
        let body = try JSONSerialization.jsonObject(with: Data(json.utf8)) as! [String: Any]
        if let setup = body["setup"] as? [String: Any] {
            precondition(setup["model"] as? String == "models/gemini-transcribe-live-1")
            config = setup["inputAudioTranscription"] as? [String: Any]
            sent.append("setup")
            return
        }
        let frame = body["realtimeInput"] as! [String: Any]
        sent.append(frame.keys.first!)
        if let audio = frame["audio"] as? [String: String] {
            precondition(audio["data"] == "AQI=" && audio["mimeType"] == "audio/pcm;rate=16000")
            reply.yield(.string(#"{"serverContent":{"interimInputTranscription":{"text":"测试"}}}"#))
        }
        if frame["activityEnd"] != nil {
            reply.yield(.data(Data(#"{"serverContent":{"inputTranscription":{"text":"测试 React"}}}"#.utf8)))
        }
    }
    private var first = true
    func receive() async throws -> Message {
        if first {
            first = false
            return .string(#"{"setupComplete":{}}"#)
        }
        return await replies.next()!
    }
}

@main struct StreamTest {
    @MainActor static func main() async throws {
        for smart in [false, true] {
            for vocabulary in [[], ["SoloLab", "Claude Code"]] as [[String]] {
                try await check(VoicePreferences(smart: smart, vocabulary: vocabulary))
            }
        }
        print("Streaming transcription passed")
    }

    @MainActor static func check(_ preferences: VoicePreferences) async throws {
        let fixture = Fixture()
        let stream = Stream(id: "test", socket: fixture, preferences: preferences)
        var events = [String]()
        stream.update = { events.append($0 + "/" + $1) }
        try await stream.run(AsyncStream { frames in
            frames.yield(Data([1, 2]))
            frames.finish()
        })
        stream.close()
        precondition(fixture.sent == ["setup", "activityStart", "audio", "activityEnd"])
        precondition(events == ["recording/测试", "final/测试 React"])
        let config = fixture.config!
        precondition(config["mode"] as? String == (preferences.smart ? "SMART" : nil))
        precondition(config["customVocabulary"] as? [String] ==
            (preferences.vocabulary.isEmpty ? nil : preferences.vocabulary))
    }
}
