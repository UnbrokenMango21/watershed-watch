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
        XCTAssertEqual(QueueState.after(.paused), QueueState.refused, "a paused account is not retried in the background")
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

    // MARK: - Review findings 4 to 7 and the desk-owned and paused rules

    /// Finding 4. The previous release stored seven record types. This build adds the delivery record.
    /// A store written with the old model set must open with the new one and keep every record.
    @MainActor
    func testTheStoreFromThePreviousReleaseOpensWithTheNewSchema() throws {
        let folder = try Self.temporaryFolder("store-upgrade")
        defer { try? FileManager.default.removeItem(at: folder) }
        let oldURL = folder.appendingPathComponent("old/PAWatershedWatch.store")
        let draft = Self.completeDraft()
        draft.notes = "Bank undercut on the left"
        let submitted = Self.completeDraft()
        try Self.writePreviousReleaseStore(at: oldURL, draft: draft, submittedID: submitted.id, revisionID: submitted.revisionID)

        // Copy the files as the phone holds them after an app update, so no open connection is reused.
        let newURL = folder.appendingPathComponent("updated/PAWatershedWatch.store")
        try FileManager.default.createDirectory(at: newURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        for suffix in ["", "-wal", "-shm"] where FileManager.default.fileExists(atPath: oldURL.path + suffix) {
            try FileManager.default.copyItem(atPath: oldURL.path + suffix, toPath: newURL.path + suffix)
        }

        let container = try MobileModelContainer.make(url: newURL)
        let store = LocalMobileStore(context: container.mainContext)
        XCTAssertEqual(try store.savedVisits(ownerUID: "collector-a").map(\.id), [draft.id], "the unsent visit survives the upgrade")
        let reopened = try XCTUnwrap(store.loadDraft(ownerUID: "collector-a", submissionID: draft.id, sites: [Self.site]))
        XCTAssertEqual(reopened.notes, "Bank undercut on the left")
        XCTAssertEqual(reopened.values[.ph], "7.2")
        XCTAssertEqual(reopened.revisionID, draft.revisionID)
        XCTAssertEqual(try store.queue(ownerUID: "collector-a").map(\.submissionID), [submitted.id.uuidString.lowercased()], "the waiting submission survives")
        XCTAssertEqual(try store.cachedSites().map(\.id), ["SITE-TEST-001"])

        // The new record type starts empty and works on the upgraded file.
        XCTAssertTrue(try store.deliveries(ownerUID: "collector-a").isEmpty)
        try store.putDelivery(ownerUID: "collector-a", DraftDelivery(submissionID: draft.id, state: .ready, receivedSavedAt: draft.lastSaved, triedSavedAt: draft.lastSaved))
        let again = LocalMobileStore(context: ModelContext(container))
        XCTAssertEqual(try again.deliveries(ownerUID: "collector-a")[draft.id]?.state, .ready)
    }

    /// Finding 4. A store that will not open must not close the app or touch the file. The recovery screen
    /// keeps it, can try again, and exports a copy.
    @MainActor
    func testAStoreThatWillNotOpenShowsRecoveryAndKeepsTheFile() throws {
        let folder = try Self.temporaryFolder("store-recovery")
        defer { try? FileManager.default.removeItem(at: folder) }
        let url = folder.appendingPathComponent("PAWatershedWatch.store")
        let damaged = Data(String(repeating: "not a record store ", count: 400).utf8)
        try damaged.write(to: url)

        let launch = AppLaunch(storeURL: url, open: { try MobileModelContainer.make(url: url) }, makeModel: { AppModel(context: $0.mainContext, startServices: false) })
        guard case .failed(let failure) = launch.stage else { return XCTFail("a damaged store must show the recovery screen") }
        XCTAssertEqual(try Data(contentsOf: url), damaged, "the file is kept exactly as it was")
        XCTAssertTrue(failure.supportDetails.contains("PAWatershedWatch.store"))
        XCTAssertFalse(failure.reason.isEmpty)
        XCTAssertGreaterThanOrEqual(failure.storeSize, Int64(damaged.count))

        let copies = try failure.exportCopies(into: folder.appendingPathComponent("export", isDirectory: true))
        let copy = try XCTUnwrap(copies.first { $0.lastPathComponent == "PAWatershedWatch.store" })
        XCTAssertEqual(try Data(contentsOf: copy), damaged)
        XCTAssertTrue(FileManager.default.fileExists(atPath: url.path), "exporting copies, it never moves the original")
    }

    @MainActor
    func testTryAgainOpensTheStoreOnceItIsAvailable() throws {
        struct Unavailable: Error {}
        var attempts = 0
        let launch = AppLaunch(
            storeURL: URL(fileURLWithPath: "/nonexistent/PAWatershedWatch.store"),
            open: {
                attempts += 1
                if attempts == 1 { throw Unavailable() }
                return try MobileModelContainer.make(inMemory: true)
            },
            makeModel: { AppModel(context: $0.mainContext, startServices: false) }
        )
        guard case .failed(let failure) = launch.stage else { return XCTFail("the first open fails") }
        XCTAssertTrue(failure.files.isEmpty)
        XCTAssertTrue(try failure.exportCopies(into: Self.temporaryFolder("store-none")).isEmpty)
        launch.retry()
        guard case .ready = launch.stage else { return XCTFail("Try Again opens the store") }
        XCTAssertEqual(attempts, 2)
    }

    /// Finding 5. A visit holding anything the collector added is never dropped as empty, because dropping
    /// one also deletes its files without asking.
    @MainActor
    func testAVisitWithOnlyAPhotoRecordingAnalysisOrOtherMethodIsKept() throws {
        XCTAssertTrue(ObservationDraft(ownerUID: "collector-a").isUntouched)
        let unchangedDetail = ObservationDraft(ownerUID: "collector-a")
        unchangedDetail.analysisDetails[.chloride] = AnalysisProvenance()
        XCTAssertTrue(unchangedDetail.isUntouched, "an analysis row opened and left blank holds nothing")

        let photo = ObservationDraft(ownerUID: "collector-a")
        photo.attachments = [Self.attachment(for: photo, contentType: "image/jpeg")]
        XCTAssertFalse(photo.isUntouched, "photo")
        let audio = ObservationDraft(ownerUID: "collector-a")
        audio.attachments = [Self.attachment(for: audio, contentType: "audio/m4a")]
        XCTAssertFalse(audio.isUntouched, "audio")
        let analysis = ObservationDraft(ownerUID: "collector-a")
        analysis.analysisDetails[.nitrate] = AnalysisProvenance(stage: "LAB", method: "Ion chromatography")
        XCTAssertFalse(analysis.isUntouched, "analysis details")
        let other = ObservationDraft(ownerUID: "collector-a")
        other.testTypeOther = "Strip kit, brand on the field sheet"
        XCTAssertFalse(other.isUntouched, "other test type")
        let method = ObservationDraft(ownerUID: "collector-a")
        method.instrument = "Fixture meter"
        XCTAssertFalse(method.isUntouched, "instrument")
        let pending = ObservationDraft(ownerUID: "collector-a")
        pending.labResultsPending = true
        XCTAssertFalse(pending.isUntouched, "lab results pending")

        // Starting another visit keeps one that only has a photo, with its file.
        let container = try MobileModelContainer.make(inMemory: true)
        let model = Self.model(container, FakeFieldRemote())
        model.connection = .offline
        model.startNewObservation()
        let first = try XCTUnwrap(model.draft)
        let file = try Self.temporaryFolder("photo").appendingPathComponent("site.jpg")
        try Data([0xFF, 0xD8, 0xFF]).write(to: file)
        first.attachments = [Self.attachment(for: first, contentType: "image/jpeg", at: file)]
        model.startNewObservation()
        XCTAssertNotEqual(model.draft?.id, first.id)
        XCTAssertTrue(model.visits.contains { $0.id == first.id }, "the visit with a photo stays")
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.path), "and so does its photo")
        try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
    }

    /// Finding 6. After the reminder time passes, status changes must not schedule it again a minute later.
    @MainActor
    func testTheUnsentReminderShowsOncePerFourHours() async throws {
        let center = SilentReminderCenter()
        center.allows = true
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "tests.\(UUID().uuidString)"))
        let reminders = VisitReminders(center: center, defaults: defaults)
        let enabled = await reminders.enable()
        XCTAssertTrue(enabled)
        let start = Date(timeIntervalSince1970: 2_000_000)
        reminders.update(unsentCount: 1, now: start)
        XCTAssertEqual(try XCTUnwrap(center.scheduled[VisitReminders.identifier]).after, VisitReminders.unsentAfter, accuracy: 1)

        // The reminder has shown. Every later change plans the next one four hours on, not sooner.
        let afterFirst = start.addingTimeInterval(VisitReminders.unsentAfter + 30)
        reminders.update(unsentCount: 1, now: afterFirst)
        XCTAssertEqual(try XCTUnwrap(center.scheduled[VisitReminders.identifier]).after, VisitReminders.unsentAfter, accuracy: 1)
        for minutes in [1.0, 5, 20, 90] {
            reminders.update(unsentCount: 2, now: afterFirst.addingTimeInterval(minutes * 60))
            XCTAssertEqual(try XCTUnwrap(center.scheduled[VisitReminders.identifier]).after, VisitReminders.unsentAfter - minutes * 60, accuracy: 1, "\(minutes) min later the next reminder keeps its time")
        }
        // The plan survives a restart of the app.
        let restarted = VisitReminders(center: center, defaults: defaults)
        restarted.update(unsentCount: 2, now: afterFirst.addingTimeInterval(2 * 3600))
        XCTAssertEqual(try XCTUnwrap(center.scheduled[VisitReminders.identifier]).after, VisitReminders.unsentAfter - 2 * 3600, accuracy: 1)
    }

    /// Finding 7. Turning notifications off in Settings turns the reminder off in the app when it returns.
    @MainActor
    func testNotificationPermissionIsRecheckedWhenTheAppReturns() async throws {
        let center = SilentReminderCenter()
        center.allows = true
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "tests.\(UUID().uuidString)"))
        let reminders = VisitReminders(center: center, defaults: defaults)
        _ = await reminders.enable()
        reminders.update(unsentCount: 1, now: Date(timeIntervalSince1970: 3_000_000))
        let stillOn = await reminders.refreshAuthorization()
        XCTAssertTrue(stillOn)
        XCTAssertNotNil(center.scheduled[VisitReminders.identifier])

        center.allows = false
        let afterSettings = await reminders.refreshAuthorization()
        XCTAssertFalse(afterSettings)
        XCTAssertFalse(reminders.enabled)
        XCTAssertNil(center.scheduled[VisitReminders.identifier], "the planned reminder is withdrawn")
        XCTAssertFalse(VisitReminders(center: center, defaults: defaults).enabled, "and stays off after a restart")

        let container = try MobileModelContainer.make(inMemory: true)
        let model = AppModel(context: container.mainContext, remote: FakeFieldRemote(), signedInUID: "collector-a", reminders: VisitReminders(center: center, defaults: defaults))
        await model.refreshReminderPermission()
        XCTAssertFalse(model.remindersEnabled, "Home offers the reminder again")
    }

    /// Finding 7. A visit being sent is not removed mid-send, and the question says when a copy may
    /// already be on the server.
    @MainActor
    func testAVisitBeingSentIsNotRemovedUntilTheSendEnds() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.holdDrafts = true
        let model = Self.model(container, remote)
        model.startNewObservation()
        let draft = try XCTUnwrap(model.draft)
        XCTAssertEqual(model.removal(for: draft.id), .onlyCopy)
        Self.fill(draft)
        model.saveFieldCollection()
        let sending = await eventually { model.fieldHandoff == .sending }
        XCTAssertTrue(sending)
        XCTAssertEqual(model.removal(for: draft.id), .sending)
        XCTAssertFalse(model.deleteVisit(draft.id))
        XCTAssertEqual(model.workflowError, SyncText.sendingNow)
        XCTAssertTrue(model.visits.contains { $0.id == draft.id })

        remote.holdDrafts = false
        let sent = await eventually { model.fieldHandoff == .ready }
        XCTAssertTrue(sent)
        XCTAssertEqual(model.removal(for: draft.id), .serverHasCopy)
        XCTAssertTrue(model.deleteVisit(draft.id))
        XCTAssertFalse(model.visits.contains { $0.id == draft.id })
    }

    @MainActor
    func testAVisitWhoseSendDroppedSaysACopyMayHaveArrived() async throws {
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
        XCTAssertEqual(model.removal(for: draft.id), .mayHaveArrived)
        XCTAssertTrue(VisitRemoval.mayHaveArrived.message.contains("Collector"))
    }

    /// The rules treat a visit with the desktop lock, web_owned or science_editors as desk-owned and
    /// refuse every phone write; a paused profile is refused too.
    @MainActor
    func testTheRulesDeskOwnedAndPausedFieldsAreReadTheSameWay() {
        XCTAssertFalse(ServerOwnership.deskOwned([:]))
        XCTAssertFalse(ServerOwnership.deskOwned(["desktop_revision_id": NSNull(), "web_owned": false, "science_editors": NSNull()]))
        XCTAssertTrue(ServerOwnership.deskOwned(["desktop_revision_id": "rev-desk"]))
        XCTAssertTrue(ServerOwnership.deskOwned(["web_owned": true]))
        XCTAssertTrue(ServerOwnership.deskOwned(["science_editors": ["editor-1"]]))
        XCTAssertTrue(ServerOwnership.deskOwned(["science_editors": [String]()]), "an empty list is still set")

        XCTAssertFalse(ServerOwnership.paused(nil), "no profile yet")
        XCTAssertFalse(ServerOwnership.paused([:]))
        XCTAssertFalse(ServerOwnership.paused(["active": true]))
        XCTAssertTrue(ServerOwnership.paused(["active": false]))
    }

    /// A paused account: the visit says why, nothing else is sent in the background, and sending by hand
    /// tries again once the lab restores access.
    @MainActor
    func testAPausedAccountStopsSendingWithAClearMessage() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.draftFailures = [SyncFailure.paused]
        let model = Self.model(container, remote)
        model.startNewObservation()
        let first = try XCTUnwrap(model.draft)
        Self.fill(first)
        model.saveFieldCollection()
        let stopped = await eventually { model.fieldHandoff == .failed }
        XCTAssertTrue(stopped)
        XCTAssertEqual(model.fieldMessage, SyncText.paused)
        XCTAssertTrue(model.accountPaused)

        model.resumeSending()
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(remote.draftAttempts, 1, "nothing is retried in the background while paused")

        // A submission made while paused waits for the collector too.
        model.startNewObservation()
        Self.fill(try XCTUnwrap(model.draft))
        model.submitDraft()
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(remote.syncCalls, 0)

        // Access restored. Sending by hand clears the pause.
        model.openVisit(first.id)
        model.synchronizeFieldDraft()
        let sent = await eventually { model.fieldHandoff == .ready }
        XCTAssertTrue(sent)
        XCTAssertFalse(model.accountPaused)
    }

    @MainActor
    func testAPausedSubmissionIsHeldAndNotRetriedInTheBackground() async throws {
        let container = try MobileModelContainer.make(inMemory: true)
        let remote = FakeFieldRemote()
        remote.syncFailures = [SyncFailure.paused]
        let model = Self.model(container, remote)
        model.startNewObservation()
        Self.fill(try XCTUnwrap(model.draft))
        model.submitDraft()
        let stopped = await eventually { model.records.first?.sync == .failed }
        XCTAssertTrue(stopped)
        XCTAssertEqual(model.records.first?.syncMessage, SyncText.paused)
        XCTAssertTrue(model.accountPaused)
        model.resumeSending()
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(remote.syncCalls, 1)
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
    private static func temporaryFolder(_ name: String) throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("\(name)-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    /// Writes a store with the model set of the previous release, which had no LocalDraftDeliveryEntity.
    @MainActor
    private static func writePreviousReleaseStore(at url: URL, draft: ObservationDraft, submittedID: UUID, revisionID: UUID) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try autoreleasepool {
            let previous = Schema([
                LocalDraftEntity.self, LocalObservationEntity.self, LocalRevisionEntity.self, LocalSyncQueueEntity.self,
                LocalSiteEntity.self, LocalValidationFlagEntity.self, LocalAttachmentEntity.self,
            ])
            let container = try ModelContainer(for: previous, configurations: ModelConfiguration(MobileModelContainer.name, schema: previous, url: url))
            let context = ModelContext(container)
            let store = LocalMobileStore(context: context)
            try store.replaceSites([site])
            try store.save(draft)
            context.insert(LocalSyncQueueEntity(submissionID: submittedID.uuidString.lowercased(), revisionID: revisionID.uuidString.lowercased(), ownerUID: "collector-a"))
            try context.save()
        }
    }

    @MainActor
    private static func attachment(for draft: ObservationDraft, contentType: String, at url: URL = URL(fileURLWithPath: "/tmp/fixture")) -> AttachmentRecord {
        AttachmentRecord(
            id: UUID(), ownerUID: draft.ownerUID, submissionID: draft.id, revisionID: draft.revisionID, localURL: url,
            contentType: contentType, sizeBytes: 3, kind: .sitePhoto, caption: nil, createdAt: Date(timeIntervalSince1970: 1_754_684_200),
            transferState: .localOnly, remoteStoragePath: nil, lastError: nil
        )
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
    /// Holds draft writes in flight until set back to false.
    var holdDrafts = false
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
        while holdDrafts { try await Task.sleep(nanoseconds: 10_000_000) }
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
