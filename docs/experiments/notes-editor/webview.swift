// Run in a scratch directory containing the bundled probe.js. See notes-editor-research.md.
import AppKit
import WebKit

@MainActor
final class Probe: NSObject, WKNavigationDelegate {
    let view: WKWebView
    private var window: NSWindow?

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: NSRect(x: 0, y: 0, width: 480, height: 800), configuration: config)
        super.init()
        view.navigationDelegate = self
    }

    func start() {
        let directory = URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory: true)
        view.loadFileURL(directory.appendingPathComponent("index.html"), allowingReadAccessTo: directory)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor in
            do {
                if CommandLine.arguments.contains("--input") {
                    try await checkInput()
                } else if CommandLine.arguments.contains("--edits") {
                    for name in ["blocknote", "tiptap", "lexical"] {
                        try await evaluate("return JSON.stringify(await window.undoTest(name))", ["name": name])
                    }
                    try await evaluate("return JSON.stringify(await window.nestedTest())")
                } else {
                    try await measure()
                }
                exit(0)
            } catch {
                print(error as NSError)
                exit(1)
            }
        }
    }

    private func evaluate(_ script: String, _ args: [String: Any] = [:]) async throws {
        let result = try await view.callAsyncJavaScript(script, arguments: args, in: nil, contentWorld: .page)
        if let text = result as? String { print(text) }
    }

    private func measure() async throws {
        let names = ["blocknote", "tiptap", "lexical"]
        for size in [100, 1000, 5000] {
            for offset in names.indices {
                for index in names.indices {
                    let name = names[(index + offset) % names.count]
                    try await evaluate("return JSON.stringify(await window.bench(name, n))",
                                       ["name": name, "n": size])
                }
            }
        }
    }

    private func checkInput() async throws {
        // A local, invisible window. No system keyboard shortcuts or input source changes.
        let host = NSWindow(contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window = host
        host.contentView = view
        host.makeFirstResponder(view)
        guard let input = view as? NSTextInputClient else { fatalError("Missing NSTextInputClient") }
        let noRange = NSRange(location: NSNotFound, length: 0)
        for name in ["blocknote", "tiptap", "lexical"] {
            for mode in ["other", "same", "guarded"] {
                let args = ["name": name, "mode": mode]
                try await evaluate("window.beginInput(name)", args)
                try await Task.sleep(for: .milliseconds(90))
                input.setMarkedText("pin", selectedRange: NSRange(location: 3, length: 0), replacementRange: noRange)
                try await Task.sleep(for: .milliseconds(100))
                try await evaluate("window.patchWhileComposing(mode)", args)
                try await Task.sleep(for: .milliseconds(80))
                input.insertText("拼", replacementRange: noRange)
                try await Task.sleep(for: .milliseconds(90))
                try await evaluate("return JSON.stringify(window.checkInput(name, mode))", args)
            }
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let probe = Probe()
probe.start()
DispatchQueue.main.asyncAfter(deadline: .now() + 120) { exit(2) }
app.run()
