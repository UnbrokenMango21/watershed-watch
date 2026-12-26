@preconcurrency import FirebaseRemoteConfig
import Foundation

/// Asks the server which build is the oldest one it still works with. A build below it shows a notice on Home.
/// Nothing is ever blocked or removed: visits are still recorded and kept on the phone, and the security rules
/// remain what refuses an old format. Without a connection or an answer there is no notice.
enum AppVersionGate {
    /// Same name in firebase/remoteconfig.template.json. A contract test compares them.
    static let minimumBuildKey = "ios_minimum_build"

    static var installedBuild: Int? {
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String).flatMap(Int.init)
    }

    static func needsUpdate(installed: Int?, minimum: Int) -> Bool {
        guard let installed, installed > 0, minimum > 0 else { return false }
        return installed < minimum
    }

    /// The SDK keeps the last answer for 12 hours, so this costs at most two small requests a day.
    static func check() async -> Bool {
        guard !FirebaseEnvironment.usesEmulators else { return false }
        let config = RemoteConfig.remoteConfig()
        _ = try? await config.fetchAndActivate()
        return needsUpdate(installed: installedBuild, minimum: config.configValue(forKey: minimumBuildKey).numberValue.intValue)
    }
}
