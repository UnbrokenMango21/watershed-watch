@preconcurrency import FirebaseFirestore
import BackgroundTasks
import FirebaseAuth
import FirebaseFirestore
import Foundation
import SwiftData
import UserNotifications
@preconcurrency import UserNotifications

// Offline field collection: where each unsubmitted visit stands with the server, why a send stopped,
// and when to try again. Mirrors the Android app (VisitSync.kt) so both phones say the same thing.

/// Where an unsubmitted visit stands between this phone and the server. Stored by raw value.
enum FieldHandoff: String, Codable, Equatable, CaseIterable {
    /// Only on this phone, or changed since the server last confirmed it.
    case local
    /// Ready to send, waiting for a connection or a sign-in.
    case waiting
    case sending
    /// The server has this exact version as a web draft.
    case ready
    /// The lab saved it on the web. The phone never writes it again.
    case onWeb
    /// The server refused it. Not repeated until it changes or the person asks.
    case failed

    var title: String {
        switch self {
        case .local: "On this phone"
        case .waiting: "Waiting for connection"
        case .sending: "Sending"
        case .ready: "Received"
        case .onWeb: "Continued on the web"
        case .failed: "Needs attention"
        }
    }
}

/// Why a send did not finish. Only `connection` is retried without the person doing something.
nonisolated enum SyncProblem: String, Equatable {
    /// `paused`: the lab paused this account. The rules refuse every write until it is restored.
    case connection, signIn, labEdited, refused, paused
}

/// A send that did not finish, with words for the person holding the phone.
nonisolated struct SyncFailure: LocalizedError, Equatable {
    let problem: SyncProblem
    let message: String
    var errorDescription: String? { message }

    static let connection = SyncFailure(problem: .connection, message: SyncText.connection)
    static let signIn = SyncFailure(problem: .signIn, message: SyncText.signIn)
    static let labEdited = SyncFailure(problem: .labEdited, message: SyncText.labEdited)
    static let refused = SyncFailure(problem: .refused, message: SyncText.refused)
    static let paused = SyncFailure(problem: .paused, message: SyncText.paused)
}

nonisolated enum SyncText {
    static let connection = "The connection dropped. The app will try again by itself."
    static let signIn = "Sign in to send this visit."
    static let labEdited = "The lab is continuing this visit on the web, so this copy was not sent. It stays here for reference."
    static let laterRevision = "The lab already has a later revision of this visit. This copy stays here for reference."
    static let refused = "The server did not accept this visit. Your copy is safe on this phone. Try again, or show this to the lab."
    static let paused = "Your account is paused, so nothing was sent. Your visits stay on this phone. Ask the lab to restore your access, then send again."
    static let sendingNow = "This visit is being sent. Wait until it finishes, then remove it."
    static let siteInactive = "This site is no longer in the catalog. Edit the visit and choose another site."
    static let waiting = "It sends by itself when there is a connection."
    static let local = "On this phone. It sends a few seconds after your last change."

    static func siteFixed(_ name: String?) -> String {
        guard let name else { return "This visit is already online at another site, and its site can't change there. Switch the site back, or start a new visit." }
        return "This visit is already online at \(name), and its site can't change there. Start a new visit for the other site."
    }
}

enum SyncClassifier {
    /// Turns any error from a send into one of the four problems. An error nobody expected counts as a
    /// connection problem: every write uses fixed IDs, so retrying is safe, while giving up could strand a visit.
    static func failure(for error: Error) -> SyncFailure {
        if let failure = error as? SyncFailure { return failure }
        if let invalid = error as? CanonicalizationError {
            return SyncFailure(problem: .refused, message: invalid.errorDescription ?? SyncText.refused)
        }
        let value = error as NSError
        if value.domain == FirestoreErrorDomain {
            switch value.code {
            case 16: return .signIn // unauthenticated
            case 3, 5, 6, 7, 9, 11: return .refused // invalid argument, not found, exists, permission, precondition, range
            default: return .connection
            }
        }
        return .connection
    }
}

/// LocalSyncQueueEntity.state values for submitted revisions.
enum QueueState {
    static let waiting = "WAITING"
    static let syncing = "SYNCING"
    static let confirmed = "CONFIRMED"
    static let refused = "REFUSED"
    static let labEdited = "LAB_EDITED"
    /// Written by earlier builds for every failure. Retried like WAITING.
    static let legacyFailure = "RETRYABLE_FAILURE"

    /// Stopped until the person acts, so a refused write is never repeated in the background.
    static let stopped: Set<String> = [refused, labEdited]

    static func after(_ problem: SyncProblem) -> String {
        switch problem {
        case .connection, .signIn: waiting
        case .refused, .paused: refused
        case .labEdited: labEdited
        }
    }
}

/// Reads the server fields the Firestore rules use to refuse a phone write, so the phone can say why.
nonisolated enum ServerOwnership {
    /// Mirrors deskOwned() in firebase/firestore.rules. Once the lab has saved, imported or edited a
    /// visit on the web, the phone never writes it again, even after the temporary desktop lock clears.
    static func deskOwned(_ data: [String: Any]) -> Bool {
        present(data["desktop_revision_id"]) || data["web_owned"] as? Bool == true || present(data["science_editors"])
    }

    /// Mirrors notPaused() in firebase/firestore.rules: users/{uid}.active == false. A missing profile
    /// or field is not paused.
    static func paused(_ profile: [String: Any]?) -> Bool {
        profile?["active"] as? Bool == false
    }

    private static func present(_ value: Any?) -> Bool {
        guard let value else { return false }
        return !(value is NSNull)
    }
}

/// What this phone knows about the cloud copy of one unsubmitted visit.
struct DraftDelivery: Equatable {
    let submissionID: UUID
    var state: FieldHandoff
    var message: String? = nil
    /// Saved time of the version the server confirmed, and of the version last tried.
    var receivedSavedAt: Date? = nil
    var triedSavedAt: Date? = nil
    /// The rules fix a visit's site once its cloud draft exists.
    var remoteSiteID: String? = nil
    /// Review state the web last reported for a visit the lab took over.
    var webWorkflow: WorkflowState = .draft
}

enum DeliveryRules {
    /// Saved times round-trip through JSON and SwiftData; treat them as one version within a millisecond.
    static func sameVersion(_ first: Date?, _ second: Date) -> Bool {
        guard let first else { return false }
        return abs(first.timeIntervalSince(second)) < 0.001
    }

    /// Whether the automatic sender should pick this visit up.
    static func needsSending(fieldCollected: Bool, blocked: Bool, lastSaved: Date, delivery: DraftDelivery?, now: Bool = false) -> Bool {
        guard fieldCollected, !blocked else { return false }
        guard let delivery else { return true }
        if delivery.state == .onWeb { return false }
        if sameVersion(delivery.receivedSavedAt, lastSaved) { return false }
        // A refused version is not repeated until it changes or the person asks.
        if delivery.state == .failed && sameVersion(delivery.triedSavedAt, lastSaved) && !now { return false }
        return true
    }

    /// The state shown for an unsubmitted visit, given its newest saved version.
    static func shown(fieldCollected: Bool, lastSaved: Date, delivery: DraftDelivery?) -> FieldHandoff {
        guard let delivery else { return .local }
        if delivery.state == .onWeb { return .onWeb }
        guard fieldCollected else { return .local }
        if delivery.state == .ready && !sameVersion(delivery.receivedSavedAt, lastSaved) { return .local }
        if delivery.state == .failed, delivery.triedSavedAt != nil, !sameVersion(delivery.triedSavedAt, lastSaved) { return .local }
        return delivery.state
    }
}

extension ObservationDraft {
    /// Why a saved field visit cannot go to the server yet, or nil. It stays a normal visit on the phone.
    var sendBlocker: String? {
        if site == nil { return "Choose a site to send this visit." }
        if latitude == nil || longitude == nil || accuracyMeters == nil { return "Add a position to send this visit." }
        if testType == nil { return "Choose how you tested to send this visit." }
        if !visualObservationsComplete { return "Finish the visual inspection to send this visit." }
        return nil
    }

    /// True for a visit started and left without entering anything, which is not worth keeping. Anything
    /// the collector added (a photo, a recording, a lab analysis detail, a method for "Other") keeps it,
    /// because removing an untouched visit also deletes its files without asking.
    var isUntouched: Bool {
        func blank(_ text: String) -> Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        return !isCorrection && fieldCollectedAt == nil && labCompletedAt == nil
            && site == nil && latitude == nil && longitude == nil && accuracyMeters == nil
            && testType == nil && blank(testTypeOther) && blank(method) && blank(instrument)
            && values.values.allSatisfy(blank)
            && attachments.isEmpty
            && analysisDetails.values.allSatisfy { $0 == AnalysisProvenance() }
            && !labResultsPending
            && blank(notes) && blank(airTemperature) && blank(organization) && blank(revisionNote)
            && [weatherCondition, waterColor, waterClarity, flowCondition, precipitation, riparianBuffer].allSatisfy(blank)
    }
}

/// What removing an unsubmitted visit from the phone does, so the question names the right copies.
enum VisitRemoval: Equatable {
    /// Never sent. Removing it deletes the only copy.
    case onlyCopy
    /// A send was tried but not confirmed. A copy may still reach the server and stay there as a draft.
    case mayHaveArrived
    /// The server confirmed a copy, or the lab continued it on the web.
    case serverHasCopy
    /// Being sent right now. Not removed until the send finishes.
    case sending

    var message: String {
        switch self {
        case .onlyCopy: "This visit has not been sent. Removing it deletes the only copy, and that can't be undone."
        case .mayHaveArrived: "A send of this visit did not finish. If it reached the server, that copy stays in Collector as a draft. Removing it here deletes the copy on your phone."
        case .serverHasCopy: "This removes the copy on your phone. The visit stays in Collector."
        case .sending: SyncText.sendingNow
        }
    }
}

/// One unsubmitted visit, as listed on Home.
struct SavedVisit: Identifiable, Equatable {
    let id: UUID
    let siteID: String?
    let siteName: String?
    let collectedAt: Date
    let revisionNumber: Int
    let currentStep: Int
    let isCorrection: Bool
    let hasPosition: Bool
    let fieldCollected: Bool
    let lastSaved: Date
}

@Model final class LocalDraftDeliveryEntity {
    @Attribute(.unique) var storageID: String
    var submissionID: String
    var ownerUID: String
    var state: String
    var message: String?
    var receivedSavedAt: Date?
    var triedSavedAt: Date?
    var remoteSiteID: String?
    var webWorkflow: String?

    init(ownerUID: String, value: DraftDelivery) {
        let submission = value.submissionID.uuidString.lowercased()
        storageID = "\(ownerUID)|\(submission)"
        submissionID = submission
        self.ownerUID = ownerUID
        state = value.state.rawValue
        message = value.message
        receivedSavedAt = value.receivedSavedAt
        triedSavedAt = value.triedSavedAt
        remoteSiteID = value.remoteSiteID
        webWorkflow = value.webWorkflow.rawValue
    }

    func update(_ value: DraftDelivery) {
        state = value.state.rawValue
        message = value.message
        receivedSavedAt = value.receivedSavedAt
        triedSavedAt = value.triedSavedAt
        remoteSiteID = value.remoteSiteID
        webWorkflow = value.webWorkflow.rawValue
    }

    var value: DraftDelivery? {
        guard let id = UUID(uuidString: submissionID), let handoff = FieldHandoff(rawValue: state) else { return nil }
        return DraftDelivery(
            submissionID: id, state: handoff, message: message, receivedSavedAt: receivedSavedAt, triedSavedAt: triedSavedAt,
            remoteSiteID: remoteSiteID, webWorkflow: webWorkflow.flatMap(WorkflowState.init(rawValue:)) ?? .draft
        )
    }
}

/// When to try a dropped send again while the app is open: 30 s, doubling, at most 15 minutes.
enum SyncRetrySchedule {
    static func delay(afterFailures failures: Int) -> TimeInterval {
        min(30 * pow(2, Double(max(0, min(failures, 10)))), 900)
    }
}

@MainActor private final class DeadlineGate {
    private var finished = false
    func claim() -> Bool {
        if finished { return false }
        finished = true
        return true
    }
}

@MainActor enum SyncDeadline {
    /// Firestore holds a write until it can be delivered, so without a limit a weak signal would leave a
    /// visit "Sending" forever and hold up every send behind it. The write keeps going after the limit;
    /// it uses fixed IDs, so one that still lands later is harmless.
    static let attemptLimit: TimeInterval = 60

    static func run<T: Sendable>(seconds: TimeInterval = attemptLimit, _ work: @escaping @MainActor @Sendable () async throws -> T) async throws -> T {
        let gate = DeadlineGate()
        return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<T, Error>) in
            let worker = Task { @MainActor in
                do {
                    let value = try await work()
                    if gate.claim() { continuation.resume(returning: value) }
                } catch {
                    if gate.claim() { continuation.resume(throwing: error) }
                }
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                if gate.claim() {
                    worker.cancel()
                    continuation.resume(throwing: SyncFailure.connection)
                }
            }
        }
    }
}

/// The parts of the notification center the reminders use, so tests can stand in for it.
@MainActor protocol ReminderCenter: AnyObject {
    func authorized() async -> Bool
    func requestAuthorization() async -> Bool
    func schedule(identifier: String, title: String, body: String, after seconds: TimeInterval)
    func cancel(identifier: String)
}

@MainActor final class SystemReminderCenter: ReminderCenter {
    private var center: UNUserNotificationCenter { .current() }

    func authorized() async -> Bool {
        let status = await center.notificationSettings().authorizationStatus
        return status == .authorized || status == .provisional
    }

    func requestAuthorization() async -> Bool {
        (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
    }

    func schedule(identifier: String, title: String, body: String, after seconds: TimeInterval) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(60, seconds), repeats: false)
        center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: trigger))
    }

    func cancel(identifier: String) {
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        center.removeDeliveredNotifications(withIdentifiers: [identifier])
    }
}

/// Stands in for the notification center where nothing may be shown, such as unit tests.
@MainActor final class SilentReminderCenter: ReminderCenter {
    private(set) var scheduled: [String: (title: String, body: String, after: TimeInterval)] = [:]
    var allows = false
    func authorized() async -> Bool { allows }
    func requestAuthorization() async -> Bool { allows }
    func schedule(identifier: String, title: String, body: String, after seconds: TimeInterval) { scheduled[identifier] = (title, body, seconds) }
    func cancel(identifier: String) { scheduled[identifier] = nil }
}

/// Looks for returned visits while the app is closed. iOS chooses the moment, and may not run it for a phone
/// that rarely opens the app, so this is a convenience beside the app's own live view.
@MainActor enum ReturnedVisits {
    nonisolated static let task = "org.centralpawatershed.mobile.returned-visits"
    static let every: TimeInterval = 6 * 60 * 60
    private static let knownKey = "returnedVisits.known"

    /// One return of one revision. The same visit returned again later is a new key.
    static func key(submission: String, revision: String) -> String { "\(submission)|\(revision)" }

    /// What to announce. The first look has nothing to compare with, so it only takes note.
    static func fresh(found: Set<String>, known: Set<String>?) -> Set<String> {
        guard let known else { return [] }
        return found.subtracting(known)
    }

    /// Seen in the open app, so the background check does not say it again.
    static func markKnown(_ keys: Set<String>, defaults: UserDefaults = .standard) {
        guard !keys.isEmpty else { return }
        defaults.set(Array(known(defaults).map { $0.union(keys) } ?? keys), forKey: knownKey)
    }

    static func known(_ defaults: UserDefaults = .standard) -> Set<String>? {
        defaults.stringArray(forKey: knownKey).map(Set.init)
    }

    static func plan() {
        let request = BGAppRefreshTaskRequest(identifier: task)
        request.earliestBeginDate = Date(timeIntervalSinceNow: every)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func check(center: any ReminderCenter = SystemReminderCenter(), defaults: UserDefaults = .standard) async {
        guard VisitReminders(center: center, defaults: defaults).enabled, await center.authorized() else { return }
        plan()
        guard let uid = Auth.auth().currentUser?.uid,
              let snapshot = try? await Firestore.firestore().collection("submissions")
                .whereField("collector_user_id", isEqualTo: uid).whereField("status", isEqualTo: "NEEDS_CORRECTION")
                .getDocuments(source: .server) else { return }
        announce(Set(snapshot.documents.map { key(submission: $0.documentID, revision: $0.get("current_revision_id") as? String ?? "") }), center: center, defaults: defaults)
    }

    static func announce(_ found: Set<String>, center: any ReminderCenter, defaults: UserDefaults) {
        for key in fresh(found: found, known: known(defaults)) {
            center.schedule(
                identifier: "returned-" + key, title: String(localized: "A visit needs a correction"),
                body: String(localized: "Open Watershed Watch to see what the reviewer asked."), after: 60
            )
        }
        defaults.set(Array(found), forKey: knownKey)
    }
}

/// Notifications made on this phone only; there is no push service. They start when the collector turns
/// them on beside a waiting visit, and never name a site or a person on the lock screen.
@MainActor final class VisitReminders {
    static let unsentAfter: TimeInterval = 4 * 60 * 60
    static let identifier = "unsent-visits"
    private static let enabledKey = "visitReminders.enabled"
    private static let dueKey = "visitReminders.due"

    private let center: any ReminderCenter
    private let defaults: UserDefaults
    private(set) var enabled: Bool

    init(center: any ReminderCenter = SystemReminderCenter(), defaults: UserDefaults = .standard) {
        self.center = center
        self.defaults = defaults
        enabled = defaults.bool(forKey: Self.enabledKey)
    }

    /// Asks for permission with its reason on screen. Returns whether reminders are now on.
    func enable() async -> Bool {
        var allowed = await center.authorized()
        if !allowed { allowed = await center.requestAuthorization() }
        enabled = allowed
        defaults.set(allowed, forKey: Self.enabledKey)
        return allowed
    }

    /// Notification permission can be turned off in Settings while the app is closed. Called when the
    /// app comes to the front, so the app never says reminders are on when they cannot show.
    func refreshAuthorization() async -> Bool {
        guard enabled else { return false }
        if await center.authorized() { return true }
        enabled = false
        defaults.set(false, forKey: Self.enabledKey)
        center.cancel(identifier: Self.identifier)
        defaults.removeObject(forKey: Self.dueKey)
        return false
    }

    /// Keeps one reminder planned for the oldest unsent work, with the current count. Nothing unsent
    /// cancels it. The due time stays put while the count changes, so editing never delays it. Once the
    /// due time has passed that reminder has shown, so the next one is four hours later, never sooner.
    func update(unsentCount count: Int, now: Date = .now) {
        guard enabled, count > 0 else {
            center.cancel(identifier: Self.identifier)
            defaults.removeObject(forKey: Self.dueKey)
            return
        }
        let stored = defaults.object(forKey: Self.dueKey) as? Date
        var due = stored ?? now.addingTimeInterval(Self.unsentAfter)
        if due <= now { due = now.addingTimeInterval(Self.unsentAfter) }
        if due != stored { defaults.set(due, forKey: Self.dueKey) }
        let text = Self.text(count: count)
        center.schedule(identifier: Self.identifier, title: text.title, body: text.body, after: due.timeIntervalSince(now))
    }

    static func text(count: Int) -> (title: String, body: String) {
        (
            count == 1 ? "A visit is still on this phone" : "\(count) visits are still on this phone",
            "Open Watershed Watch where you have a connection to send \(count == 1 ? "it" : "them")."
        )
    }
}
