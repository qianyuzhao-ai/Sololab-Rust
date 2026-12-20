import AppKit
import UserNotifications

@_cdecl("sololab_notification_preference")
func notificationPreference(_ completion: Bool, _ write: Bool, _ enabled: Bool) -> Bool {
    let key = completion ? "notifications.completion" : "notifications.choice"
    let defaults = UserDefaults.standard
    if write { defaults.set(enabled, forKey: key) }
    return defaults.object(forKey: key) as? Bool ?? true
}

private final class AgentNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = AgentNotifications()

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler respond: @escaping (UNNotificationPresentationOptions) -> Void) {
        respond([.banner, .list, .sound])
    }

    func send(completion: Bool) {
        let title = completion ? "Agent 已完成任务" : "Agent 需要你做出选择"
        let body = completion ? "打开 SoloLab 查看结果。" : "请返回 SoloLab 回答问题或确认操作。"
        // A bare cargo executable has no app bundle for UNUserNotificationCenter.
        guard Bundle.main.bundleURL.pathExtension == "app" else {
            let script = NSAppleScript(source: "display notification \"\(body)\" with title \"\(title)\"")
            var error: NSDictionary?
            script?.executeAndReturnError(&error)
            if let error { NSLog("SoloLab notification: %@", error) }
            return
        }
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { allowed, error in
            if let error { NSLog("SoloLab notification: %@", error.localizedDescription) }
            guard allowed, notificationPreference(completion, false, false) else { return }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)) { error in
                if let error { NSLog("SoloLab notification: %@", error.localizedDescription) }
            }
        }
    }
}

@_cdecl("sololab_notify")
func notifyAgentEvent(_ completion: Bool) {
    guard notificationPreference(completion, false, false) else { return }
    DispatchQueue.main.async { AgentNotifications.shared.send(completion: completion) }
}
