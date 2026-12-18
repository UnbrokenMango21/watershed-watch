@preconcurrency import FirebaseAuth
import FirebaseFirestore
import SwiftData
import UIKit
import XCTest
@testable import PAWatershedWatch

/// Offline field collection on the iPhone, matched to the Android app: several visits kept on the phone,
/// a delivery state that survives a restart, idempotent retries and the desktop lock. These are unit
/// tests against a stand-in server, not a device test.
final class FieldSyncTests: XCTestCase {
    @MainActor
    func testFailuresSortIntoConnectionSignInLabEditedAndRefused() {
        XCTAssertEqual(SyncClassifier.failure(for: NSError(domain: FirestoreErrorDomain, code: 14)).problem, .connection, "unavailable")
        XCTAssertEqual(SyncClassifier.failure(for: NSError(domain: FirestoreErrorDomain, code: 4)).problem, .connection, "deadline exceeded")
        XCTAssertEqual(SyncClassifier.failure(for: NSError(domain: FirestoreErrorDomain, code: 7)).problem, .refused, "permission denied")
        XCTAssertEqual(SyncClassifier.failure(for: NSError(domain: FirestoreErrorDomain, code: 16)).problem, .signIn)
        XCTAssertEqual(SyncClassifier.failure(for: URLError(.notConnectedToInternet)).problem, .connection)
        XCTAssertEqual(SyncClassifier.failure(for: CanonicalizationError.invalid("Bad value")), SyncFailure(problem: .refused, message: "Bad value"))
        XCTAssertEqual(SyncClassifier.failure(for: SyncFailure.labEdited), .labEdited)

        XCTAssertEqual(QueueState.after(.connection), QueueState.waiting)
        XCTAssertEqual(QueueState.after(.signIn), QueueState.waiting)
        XCTAssertEqual(QueueState.after(.refused), QueueState.refused)
        XCTAssertEqual(QueueState.after(.labEdited), QueueState.labEdited)
        XCTAssertEqual(QueueState.stopped, [QueueState.refused, QueueState.labEdited])
        XCTAssertEqual(LocalMobileStore.reconciledSyncState(incoming: .synced, existing: .waiting, pendingQueueState: QueueState.labEdited), .failed)
        XCTAssertEqual(LocalMobileStore.reconciledSyncState(incoming: .synced, existing: .waiting, pendingQueueState: QueueState.refused), .failed)
    }

    @MainActor
    func testDeliveryStateFollowsTheNewestSavedVersion() {
        let id = UUID()
        let sent = Date(timeIntervalSince1970: 1_000)
        let later = sent.addingTimeInterval(5)
        XCTAssertFalse(DeliveryRules.needsSending(fieldCollected: false, blocked: false, lastSaved: sent, delivery: nil), "unsaved fieldwork stays local")
        XCTAssertFalse(DeliveryRules.needsSending(fieldCollected: true, blocked: true, lastSaved: sent, delivery: nil))
        XCTAssertTrue(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: sent, delivery: nil))

        let received = DraftDelivery(submissionID: id, state: .ready, receivedSavedAt: sent, triedSavedAt: sent)
        XCTAssertFalse(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: sent, delivery: received))
        XCTAssertTrue(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: later, delivery: received))
        XCTAssertEqual(DeliveryRules.shown(fieldCollected: true, lastSaved: sent, delivery: received), .ready)
        XCTAssertEqual(DeliveryRules.shown(fieldCollected: true, lastSaved: later, delivery: received), .local, "an edit after the send is on the phone only")

        let refused = DraftDelivery(submissionID: id, state: .failed, message: SyncText.refused, triedSavedAt: sent)
        XCTAssertFalse(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: sent, delivery: refused), "a refused version is not repeated")
        XCTAssertTrue(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: sent, delivery: refused, now: true), "unless the collector asks")
        XCTAssertTrue(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: later, delivery: refused), "or it changes")
        XCTAssertEqual(DeliveryRules.shown(fieldCollected: true, lastSaved: later, delivery: refused), .local)

        let locked = DraftDelivery(submissionID: id, state: .onWeb)
        XCTAssertFalse(DeliveryRules.needsSending(fieldCollected: true, blocked: false, lastSaved: later, delivery: locked, now: true), "the desktop lock holds even when asked")
        XCTAssertEqual(DeliveryRules.shown(fieldCollected: false, lastSaved: later, delivery: locked), .onWeb)
    }

    @MainActor
    func testRetryWaitsLongerAfterEachDroppedSendUpToFifteenMinutes() {
        XCTAssertEqual(SyncRetrySchedule.delay(afterFailures: 0), 30)
        XCTAssertEqual(SyncRetrySchedule.delay(afterFailures: 1), 60)
        XCTAssertEqual(SyncRetrySchedule.delay(afterFailures: 3), 240)
        XCTAssertEqual(SyncRetrySchedule.delay(afterFailures: 5), 900)
        XCTAssertEqual(SyncRetrySchedule.delay(afterFailures: 50), 900)
    }

    /// Firestore holds a write until it can be delivered. A hung write must end as a connection problem,
    /// or every send behind it on the serial queue would wait forever.
    @MainActor
    func testAHungWriteEndsAsAConnectionProblem() async {
        let started = Date()
        do {
            try await SyncDeadline.run(seconds: 0.2) { try await Task.sleep(nanoseconds: 30_000_000_000) }
            XCTFail("a write that never finishes must not succeed")
        } catch {
            XCTAssertEqual(error as? SyncFailure, .connection)
        }
        XCTAssertLessThan(Date().timeIntervalSince(started), 10)
        let value = try? await SyncDeadline.run(seconds: 5) { 42 }
        XCTAssertEqual(value, 42)
    }

    @MainActor
    func testSeveralVisitsStayOnThePhoneAndASubmittedOneIsNeverSavedBack() throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let store = LocalMobileStore(context: container.mainContext)
        let first = Self.completeDraft()
        let second = Self.completeDraft()
        let other = Self.completeDraft(ownerUID: "collector-b")
        try store.save(first)
        try store.save(second)
        try store.save(other)
        XCTAssertEqual(Set(try store.savedVisits(ownerUID: "collector-a").map(\.id)), [first.id, second.id])
        XCTAssertEqual(try store.loadDraft(ownerUID: "collector-a", submissionID: first.id, sites: [first.site!])?.revisionID, first.revisionID)
        XCTAssertNil(try store.loadDraft(ownerUID: "collector-a", submissionID: other.id, sites: [other.site!]), "another account's visit")

        try store.persist(try first.canonicalSnapshot(), workflow: .submitted, sync: .waiting, note: "Submitted")
        XCTAssertEqual(try store.savedVisits(ownerUID: "collector-a").map(\.id), [second.id])
        // A late autosave of the submitted revision must not bring the visit back.
        first.notes = "Typed after submitting"
        try store.save(first)
        XCTAssertEqual(try store.savedVisits(ownerUID: "collector-a").map(\.id), [second.id])
        XCTAssertNil(try store.loadDraft(ownerUID: "collector-a", submissionID: first.id, sites: [first.site!]))
    }

    @MainActor
    func testDeliverySurvivesARestartAndAnInterruptedSendIsWaiting() throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let store = LocalMobileStore(context: container.mainContext)
        let draft = Self.completeDraft()
        draft.fieldCollectedAt = Date(timeIntervalSince1970: 1_754_684_300)
        try store.save(draft)
        try store.putDelivery(ownerUID: "collector-a", DraftDelivery(submissionID: draft.id, state: .sending, triedSavedAt: draft.lastSaved, remoteSiteID: "SITE-TEST-001"))
        let submitted = Self.completeDraft()
        try store.persist(try submitted.canonicalSnapshot(), workflow: .submitted, sync: .syncing, note: "Submitted")
        let item = try XCTUnwrap(store.queue(ownerUID: "collector-a").first)
        try store.markQueue(item, state: QueueState.syncing, error: nil)
        XCTAssertEqual(try store.unsentCount(ownerUID: "collector-a"), 2)

        // The app closed mid-send. A new store on the same database reads what was left.
        let reopened = LocalMobileStore(context: ModelContext(container))
        try reopened.resetInterruptedSends(ownerUID: "collector-a")
        XCTAssertEqual(try reopened.deliveries(ownerUID: "collector-a")[draft.id]?.state, .waiting)
        XCTAssertEqual(try reopened.deliveries(ownerUID: "collector-a")[draft.id]?.remoteSiteID, "SITE-TEST-001")
        XCTAssertEqual(try reopened.queue(ownerUID: "collector-a").first?.state, QueueState.waiting)
        XCTAssertEqual(try reopened.loadRecords(ownerUID: "collector-a").first?.sync, .waiting)

        try reopened.putDelivery(ownerUID: "collector-a", DraftDelivery(submissionID: draft.id, state: .ready, receivedSavedAt: draft.lastSaved, triedSavedAt: draft.lastSaved))
        XCTAssertEqual(try reopened.unsentCount(ownerUID: "collector-a"), 1, "the received visit is no longer unsent")
        try reopened.deleteDraft(ownerUID: "collector-a", submissionID: draft.id)
        XCTAssertTrue(try reopened.deliveries(ownerUID: "collector-a").isEmpty, "removing a visit removes its delivery")
    }

    /// Draft and save a visit with no connection, then send it once the phone is back online.
    @MainActor
    func testAVisitSavedOfflineWaitsAndSendsOnReconnect() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        let model = Self.model(container, remote)
        model.connection = .offline
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        Self.fill(draft)
        model.saveFieldCollection()
        let waited = await eventually { model.fieldHandoff == .waiting }
        XCTAssertTrue(waited)
        XCTAssertTrue(remote.savedDrafts.isEmpty, "nothing is sent offline")
        XCTAssertEqual(model.unsentCount, 1)

        // The app restarts while still offline: the visit and its state are still there.
        let restarted = Self.model(container, remote)
        XCTAssertEqual(restarted.draft?.id, draft.id)
        XCTAssertEqual(restarted.fieldHandoff, .waiting)
        XCTAssertEqual(restarted.visits.map(\.id), [draft.id])

        restarted.connection = .online
        restarted.resumeSending()
        let sent = await eventually { restarted.fieldHandoff == .ready }
        XCTAssertTrue(sent)
        XCTAssertEqual(remote.savedDrafts.count, 1)
        XCTAssertEqual(remote.savedDrafts.first?.submissionID, draft.id)
        XCTAssertEqual(remote.savedDrafts.first?.revisionID, draft.revisionID)
        XCTAssertEqual(restarted.unsentCount, 0)

        // Nothing changed, so another pass sends nothing.
        restarted.resumeSending()
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(remote.savedDrafts.count, 1)
    }

    /// A dropped connection is retried with the same IDs, so the server ends with one copy of the visit.
    @MainActor
    func testADroppedSendIsRetriedWithTheSameIdentities() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.draftFailures = [NSError(domain: FirestoreErrorDomain, code: 14)]
        let model = Self.model(container, remote)
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        Self.fill(draft)
        model.saveFieldCollection()
        let waited = await eventually { model.fieldHandoff == .waiting && remote.draftAttempts == 1 }
        XCTAssertTrue(waited)
        XCTAssertEqual(model.fieldMessage, SyncText.connection)

        model.resumeSending()
        let sent = await eventually { model.fieldHandoff == .ready }
        XCTAssertTrue(sent)
        XCTAssertEqual(remote.draftAttempts, 2)
        let snapshot = try XCTUnwrap(remote.savedDrafts.last)
        XCTAssertEqual(snapshot.submissionID, draft.id)
        XCTAssertEqual(snapshot.eventID, draft.eventID)
        XCTAssertEqual(snapshot.revisionID, draft.revisionID)
        XCTAssertEqual(snapshot.measurements.map(\.id), try draft.canonicalSnapshot(forDraft: true).measurements.map(\.id))
    }

    /// After a desk saves the visit, the phone keeps a read-only copy and never writes it again, even
    /// after a restart or when the collector presses Send Now.
    @MainActor
    func testThePhoneNeverOverwritesAVisitTheDeskSaved() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        let model = Self.model(container, remote)
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        Self.fill(draft)
        model.saveFieldCollection()
        let sent = await eventually { model.fieldHandoff == .ready }
        XCTAssertTrue(sent)

        model.noteWebSave(id: draft.id, webRevision: 1, state: .draft, ownerUID: "collector-a")
        XCTAssertEqual(model.fieldHandoff, .onWeb)
        draft.notes = "Edited on the phone after the desk saved"
        let store = LocalMobileStore(context: container.mainContext)
        XCTAssertNotEqual(try store.loadDraft(ownerUID: "collector-a", submissionID: draft.id, sites: [draft.site!])?.notes, draft.notes, "the edit is not saved over the web copy")
        model.synchronizeFieldDraft()
        model.resumeSending()
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(remote.savedDrafts.count, 1, "the phone sends nothing after the desk save")

        let restarted = Self.model(container, remote)
        XCTAssertEqual(restarted.fieldHandoff, .onWeb)
    }

    /// The server can refuse a draft write because the lab already saved it. That ends as read-only too.
    @MainActor
    func testALabEditedRefusalMakesTheVisitReadOnly() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.draftFailures = [SyncFailure.labEdited]
        let model = Self.model(container, remote)
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        Self.fill(draft)
        model.saveFieldCollection()
        let locked = await eventually { model.fieldHandoff == .onWeb }
        XCTAssertTrue(locked)
        XCTAssertEqual(model.unsentCount, 0, "a visit the lab took over is not waiting to send")
    }

    @MainActor
    func testARefusedSubmissionStopsUntilTheCollectorRetries() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.syncFailures = [SyncFailure.refused]
        let model = Self.model(container, remote)
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        Self.fill(draft)
        model.submitDraft()
        XCTAssertNil(model.workflowError)
        let stopped = await eventually { model.records.first?.sync == .failed }
        XCTAssertTrue(stopped)
        XCTAssertEqual(model.records.first?.syncMessage, SyncText.refused)
        XCTAssertTrue(model.visits.isEmpty, "a submitted visit is no longer a draft")

        model.resumeSending()
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(remote.syncCalls, 1, "a refused submission is not repeated in the background")

        model.retrySync(recordID: draft.id, now: true)
        let confirmed = await eventually { model.records.first?.sync == .synced }
        XCTAssertTrue(confirmed)
        XCTAssertEqual(remote.syncCalls, 2)
        XCTAssertNil(model.records.first?.syncMessage)
        XCTAssertEqual(model.unsentCount, 0)
    }

    @MainActor
    func testADroppedSubmissionWaitsAndSaysItWillTryAgain() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.syncFailures = [NSError(domain: FirestoreErrorDomain, code: 14)]
        let model = Self.model(container, remote)
        model.startNewObservation()
        Self.fill(try XCTUnwrap(model.draft))
        model.submitDraft()
        let waiting = await eventually { remote.syncCalls == 1 && model.records.first?.sync == .waiting }
        XCTAssertTrue(waiting)
        XCTAssertEqual(model.records.first?.syncMessage, SyncText.connection)
        XCTAssertEqual(model.unsentCount, 1)
        model.resumeSending()
        let confirmed = await eventually { model.records.first?.sync == .synced }
        XCTAssertTrue(confirmed)
    }

    @MainActor
    func testStartingAnotherVisitKeepsTheFirstAndDropsOnlyAnEmptyOne() throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let model = Self.model(container, FakeFieldRemote())
        model.connection = .offline
        model.startNewObservation()
        let empty = try XCTUnwrap(model.draft)
        model.startNewObservation()
        XCTAssertFalse(model.visits.contains { $0.id == empty.id }, "a visit left empty is dropped")

        let first = try XCTUnwrap(model.draft)
        Self.fill(first)
        model.startNewObservation()
        let second = try XCTUnwrap(model.draft)
        XCTAssertNotEqual(first.id, second.id)
        XCTAssertTrue(model.visits.contains { $0.id == first.id }, "the earlier visit stays on the phone")

        model.openVisit(first.id)
        XCTAssertEqual(model.draft?.id, first.id)
        XCTAssertEqual(model.draft?.values[.ph], "7.2")
        XCTAssertFalse(model.visits.contains { $0.id == second.id }, "the untouched second visit was dropped on switching")

        model.deleteVisit(first.id)
        XCTAssertFalse(model.visits.contains { $0.id == first.id })
    }

    @MainActor
    func testTheSiteIsFixedOnceTheWebCopyExists() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        let model = Self.model(container, remote)
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        Self.fill(draft)
        model.saveFieldCollection()
        let sent = await eventually { model.fieldHandoff == .ready }
        XCTAssertTrue(sent)
        XCTAssertFalse(model.selectSite(Self.otherSite))
        XCTAssertNotNil(model.siteChangeProblem)
        XCTAssertEqual(draft.site?.id, "SITE-TEST-001")
        XCTAssertTrue(model.selectSite(try XCTUnwrap(draft.site)))
        XCTAssertNil(model.siteChangeProblem)
    }

    @MainActor
    func testTheReminderKeepsItsTimeAndNamesNoSiteOrPerson() async throws {
        let center = SilentReminderCenter()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "tests.\(UUID().uuidString)"))
        let reminders = VisitReminders(center: center, defaults: defaults)
        let start = Date(timeIntervalSince1970: 1_000_000)
        reminders.update(unsentCount: 2, now: start)
        XCTAssertTrue(center.scheduled.isEmpty, "nothing until the collector turns reminders on")

        let refused = await reminders.enable()
        XCTAssertFalse(refused, "permission declined")
        center.allows = true
        let enabled = await reminders.enable()
        XCTAssertTrue(enabled)
        reminders.update(unsentCount: 2, now: start)
        let first = try XCTUnwrap(center.scheduled[VisitReminders.identifier])
        XCTAssertEqual(first.title, "2 visits are still on this phone")
        XCTAssertEqual(first.after, VisitReminders.unsentAfter, accuracy: 1)

        reminders.update(unsentCount: 1, now: start.addingTimeInterval(3600))
        let second = try XCTUnwrap(center.scheduled[VisitReminders.identifier])
        XCTAssertEqual(second.title, "A visit is still on this phone")
        XCTAssertEqual(second.after, VisitReminders.unsentAfter - 3600, accuracy: 1, "editing never delays the reminder")
        XCTAssertFalse(second.body.contains("Spring Creek"))

        reminders.update(unsentCount: 0)
        XCTAssertNil(center.scheduled[VisitReminders.identifier])
    }

    // MARK: - Fixtures

    @MainActor
    private static func model(_ container: ModelContainer, _ remote: FakeFieldRemote) -> AppModel {
        try? LocalMobileStore(context: container.mainContext).replaceSites([site, otherSite])
        let model = AppModel(context: container.mainContext, remote: remote, signedInUID: "collector-a")
        // Sends in these tests start from the calls they make, not from the pause after an edit.
        model.draftSendPause = .seconds(600)
        return model
    }

    @MainActor private static let site = Site(id: "SITE-TEST-001", name: "Spring Creek at Houserville Road Bridge", county: "Centre County", watershed: "Spring Creek", latitude: 40.79, longitude: -77.86)
    @MainActor private static let otherSite = Site(id: "SITE-TEST-002", name: "Juniper Creek at Mill Road", county: "Centre County", watershed: "Spring Creek", latitude: 40.8, longitude: -77.8)

    @MainActor
    private static func fill(_ draft: ObservationDraft) {
        draft.site = site
        draft.date = Date(timeIntervalSince1970: 1_754_684_200)
        draft.weatherCondition = "Unknown"; draft.waterClarity = "Unknown"; draft.flowCondition = "Unknown"; draft.precipitation = "Unknown"
        draft.latitude = 40.7934; draft.longitude = -77.86; draft.accuracyMeters = 4.2; draft.gpsState = .good
        draft.testType = .fieldInstrument
        draft.method = "Calibrated multiparameter field meter"
        draft.instrument = "Fixture meter"
        draft[valueFor: .temperature] = "20"
        draft[valueFor: .ph] = "7.2"
    }

    @MainActor
    private static func completeDraft(ownerUID: String = "collector-a") -> ObservationDraft {
        let draft = ObservationDraft(ownerUID: ownerUID)
        draft.collector = "Test Collector"
        fill(draft)
        return draft
    }
}

@MainActor
private func eventually(timeout: TimeInterval = 5, _ condition: () -> Bool) async -> Bool {
    let end = Date().addingTimeInterval(timeout)
    while !condition() && Date() < end {
        try? await Task.sleep(nanoseconds: 10_000_000)
    }
    return condition()
}

private struct UnusedFieldCall: Error {}

private final class SilentListener: NSObject, ListenerRegistration, @unchecked Sendable {
    func remove() {}
}

/// Stands in for Firebase. Field draft writes and submissions succeed unless a failure is queued.
@MainActor
private final class FakeFieldRemote: RemoteMobileRepository {
    var draftFailures: [Error] = []
    var syncFailures: [Error] = []
    private(set) var savedDrafts: [CanonicalSnapshot] = []
    private(set) var draftAttempts = 0
    private(set) var syncCalls = 0

    func signIn(email: String, password: String) async throws -> User { throw UnusedFieldCall() }
    func signInWithGoogle(presenting viewController: UIViewController) async throws -> User { throw UnusedFieldCall() }
    func signInWithApple(idToken: String, rawNonce: String, fullName: PersonNameComponents?) async throws -> User { throw UnusedFieldCall() }
    func createAccount(fullName: String, email: String, password: String) async throws -> CreatedAccount { throw UnusedFieldCall() }
    func sendPasswordReset(email: String) async throws { throw UnusedFieldCall() }
    func resendEmailVerification() async throws { throw UnusedFieldCall() }
    func refreshAccount() async throws -> User { throw UnusedFieldCall() }
    func updateDisplayName(_ name: String) async throws { throw UnusedFieldCall() }
    func signOut() throws {}
    func deleteAccount() async throws { throw UnusedFieldCall() }
    func fetchSites() async throws -> [Site] { [] }

    func saveFieldDraft(_ snapshot: CanonicalSnapshot) async throws {
        draftAttempts += 1
        if !draftFailures.isEmpty { throw draftFailures.removeFirst() }
        savedDrafts.append(snapshot)
    }

    func sync(_ snapshot: CanonicalSnapshot) async throws -> WorkflowState {
        syncCalls += 1
        if !syncFailures.isEmpty { throw syncFailures.removeFirst() }
        return snapshot.correction ? .resubmitted : .submitted
    }

    func listen(ownerUID: String, onWeb: @escaping @MainActor (UUID, Int, WorkflowState) -> Void, onChange: @escaping @MainActor (UUID, WorkflowState, String?, ValidationSummary?, [ValidationFlag]) -> Void) -> ListenerRegistration {
        SilentListener()
    }
}
