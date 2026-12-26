package org.watershed.pawatershedwatch

import android.app.Application
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.android.gms.tasks.Task
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.UserProfileChangeRequest
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Source
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Optional
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Callable functions are deployed in this region (functions/index.mjs). */
internal const val FUNCTIONS_REGION = "us-east4"

class PAWatershedApplication : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        installAppCheckProvider()
        val usingEmulators = configureFirebaseEmulatorsIfRequested(this)
        val database = WatershedDatabase.open(this)
        graph = AppGraph(this, database, usingEmulators)
    }
}

class AppGraph(application: Application, val database: WatershedDatabase, val usingEmulators: Boolean) {
    val auth: AuthRepository = FirebaseAuthRepository(FirebaseAuth.getInstance())
    val local = RoomMobileRepository(database)
    val sites: SiteRepository = FirebaseSiteRepository(FirebaseFirestore.getInstance(), database.dao(), usingEmulators)
    val sync: SyncRepository = FirebaseSyncRepository(
        application, FirebaseAuth.getInstance(), FirebaseFirestore.getInstance(), database.dao(), local,
    )
    // Callables are deployed in us-east4 (functions/index.mjs).
    val collaboration: CollaborationRepository = FirebaseCollaborationRepository(
        FirebaseFirestore.getInstance(), FirebaseFunctions.getInstance(FUNCTIONS_REGION),
    )
}

private fun FirebaseUser.toAccount() = AuthAccount(
    uid = uid,
    email = email,
    displayName = displayName?.takeIf(String::isNotBlank).orEmpty(),
    emailVerified = isEmailVerified,
    profileName = displayName?.trim()?.takeIf(String::isNotEmpty),
    hasVerifiedPhone = !phoneNumber.isNullOrBlank(),
)

internal suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { continuation ->
    addOnSuccessListener { if (continuation.isActive) continuation.resume(it) }
    addOnFailureListener { if (continuation.isActive) continuation.resumeWithException(it) }
    addOnCanceledListener { continuation.cancel() }
}

class FirebaseAuthRepository(private val auth: FirebaseAuth) : AuthRepository {
    override val account: Flow<AuthAccount?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { current ->
            val user = current.currentUser
            trySend(user?.toAccount())
        }
        auth.addAuthStateListener(listener)
        awaitClose { auth.removeAuthStateListener(listener) }
    }

    override suspend fun signIn(email: String, password: String): Result<AuthAccount> = runCatching {
        val user = auth.signInWithEmailAndPassword(email.trim(), password).awaitResult().user
            ?: error("Authentication did not return an account")
        user.toAccount()
    }

    override suspend fun reload(): Result<AuthAccount?> = runCatching {
        val user = auth.currentUser ?: return@runCatching null
        user.reload().awaitResult()
        user.getIdToken(true).awaitResult()
        auth.currentUser?.toAccount()
    }

    override suspend fun createAccount(name: String, email: String, password: String): Result<RegistrationOutcome> = runCatching {
        val fullName = CollectorName.normalized(name)
        val user = requireNotNull(auth.createUserWithEmailAndPassword(email.trim(), password).awaitResult().user)
        // An account already exists after creation succeeds. Secondary failures need recovery, never
        // account recreation/deletion or a misleading claim that signup had no effect.
        val nameSaved = runCatching {
            user.updateProfile(UserProfileChangeRequest.Builder().setDisplayName(fullName).build()).awaitResult()
        }.isSuccess
        val verificationSent = runCatching { user.sendEmailVerification().awaitResult() }.isSuccess
        RegistrationOutcome(user.toAccount(), nameSaved, verificationSent)
    }

    override suspend fun sendPasswordReset(email: String): Result<Unit> = runCatching {
        try { auth.sendPasswordResetEmail(email.trim()).awaitResult() }
        catch (error: FirebaseAuthException) {
            if (error.errorCode != "ERROR_USER_NOT_FOUND") throw error
        }
        Unit
    }

    override suspend fun sendEmailVerification(): Result<Unit> = runCatching {
        requireNotNull(auth.currentUser) { "Sign in first." }.sendEmailVerification().awaitResult()
        Unit
    }

    override fun signOut() = auth.signOut()
}

class FirebaseSiteRepository(
    private val firestore: FirebaseFirestore,
    private val dao: MobileDao,
    private val usingEmulators: Boolean,
) : SiteRepository {
    private fun scope(ownerUid: String) = (if (usingEmulators) "emulator/" else "live/") + ownerUid

    override suspend fun cached(ownerUid: String): List<Site> {
        require(ownerUid.isNotBlank())
        return dao.sites(scope(ownerUid)).map { Site(it.siteId, it.name, it.county, it.watershed, it.latitude, it.longitude, true, "") }
    }

    override suspend fun refresh(ownerUid: String): Result<List<Site>> = runCatching {
        require(ownerUid.isNotBlank())
        val snapshot = firestore.collection("siteCatalog").whereEqualTo("active", true).get(Source.SERVER).awaitResult()
        val sites = snapshot.documents.mapNotNull { it.toSafeSite() }
        dao.replaceActiveSites(sites.map {
            CachedSiteEntity(it.id, it.name, it.county, it.watershed, it.latitude, it.longitude, true, System.currentTimeMillis(), scope(ownerUid))
        })
        cached(ownerUid)
    }

    private fun DocumentSnapshot.toSafeSite(): Site? {
        val fields = data.orEmpty()
        val location = fields["location"] as? com.google.firebase.firestore.GeoPoint
        return decodeCatalogSite(id, fields, location?.latitude, location?.longitude, allowFixtures = usingEmulators)
    }
}

class FirebaseSyncRepository(
    private val application: Application,
    private val auth: FirebaseAuth,
    private val firestore: FirebaseFirestore,
    private val dao: MobileDao,
    private val local: RoomMobileRepository,
) : SyncRepository {
    /** One send at a time, so a draft write can never land between the two halves of a submission. */
    private val gate = Mutex()

    override suspend fun saveFieldDraft(snapshot: CanonicalObservationSnapshot) {
        if (auth.currentUser?.uid != snapshot.ownerUid) throw VisitSyncException(SyncProblem.SignIn, SyncText.SIGN_IN)
        val parent = firestore.collection("submissions").document(snapshot.submissionId.value)
        val revision = parent.collection("revisions").document(snapshot.revisionId.value)
        val existing = parent.get(Source.SERVER).awaitResult()
        val batch = firestore.batch()
        if (existing.exists()) {
            require(existing.getString("collector_user_id") == snapshot.ownerUid &&
                existing.getString("event_id") == snapshot.eventId.value) { "This visit belongs to another account or event." }
            // The desktop lock: once the lab saves, imports or edits the visit on the web, the phone never
            // writes it again. The rules refuse it too (deskOwned in firestore.rules).
            if (deskOwned(existing.data)) throw VisitSyncException(SyncProblem.LabEdited, SyncText.LAB_EDITED)
            if (existing.getString("status") != if (snapshot.correction) "NEEDS_CORRECTION" else "DRAFT") {
                throw VisitSyncException(SyncProblem.LabEdited, SyncText.LAB_EDITED)
            }
            if (existing.getString("site_id") != snapshot.siteId.value) {
                val site = existing.getString("site_id")?.let { dao.site(it)?.name } ?: "another site"
                throw VisitSyncException(SyncProblem.Refused, "This visit is already online at $site, and its site can't change there. Switch it back to $site, or start a new visit.")
            }
            if (snapshot.correction) {
                if (existing.getLong("current_revision_no")?.plus(1) != snapshot.revisionNo.toLong()) {
                    throw VisitSyncException(SyncProblem.LabEdited, "The lab already has a later revision of this visit. This copy stays here for reference.")
                }
            } else {
                require(existing.getString("current_revision_id") == snapshot.revisionId.value) { "Another revision of this visit is already online." }
                batch.update(parent, "latest_collected_at", com.google.firebase.Timestamp(java.util.Date(snapshot.collectedAt)))
            }
            batch.update(parent, "updated_at", FieldValue.serverTimestamp())
            val previous = revision.get(Source.SERVER).awaitResult()
            require(!previous.exists() || previous.getString("revision_status") == "DRAFT") {
                "Submitted scientific revisions are immutable"
            }
            val desired = snapshot.measurements.map { it.id.value }.toSet()
            revision.collection("measurements").get(Source.SERVER).awaitResult().documents
                .filter { it.id !in desired }.forEach { batch.delete(it.reference) }
        } else {
            require(!snapshot.correction) { "The visit this corrects is not on the server." }
            batch.set(parent, FirestoreObservationMapper.submission(snapshot, "DRAFT"))
        }
        // A desktop listener must see either the previous complete visit or this one.
        batch.set(revision, FirestoreObservationMapper.revision(snapshot, "DRAFT"))
        for (measurement in snapshot.measurements) {
            batch.set(revision.collection("measurements").document(measurement.id.value),
                FirestoreObservationMapper.measurement(snapshot, measurement))
        }
        batch.commit().awaitResult()
    }

    override suspend fun enqueue(ownerUid: String, submissionId: SubmissionId, revisionId: RevisionId, now: Boolean) {
        val queued = dao.queue(ownerUid, submissionId.value)
        if (queued?.revisionId == revisionId.value) {
            if (queued.state == QueueState.CONFIRMED || (queued.state in QueueState.stopped && !now)) return
            if (queued.state in QueueState.stopped) {
                dao.updateQueue(ownerUid, submissionId.value, QueueState.WAITING, queued.attempts, 0, null)
                dao.updateSyncState(ownerUid, submissionId.value, SyncState.Waiting.name)
            }
        } else dao.putQueue(SyncQueueEntity(submissionId.value, revisionId.value, ownerUid, QueueState.WAITING, 0, 0, null))
        val started = start<ObservationSyncWorker>("sync-$ownerUid-${submissionId.value}", "observation-sync", ownerUid, submissionId, again = false)
        // Work that is not running has been interrupted, so the record is waiting rather than sending.
        if (started) dao.updateSyncState(ownerUid, submissionId.value, SyncState.Waiting.name)
        Reminders.schedule(application, ownerUid)
    }

    override suspend fun enqueueDraft(ownerUid: String, submissionId: SubmissionId, now: Boolean) {
        val draft = local.loadDraft(ownerUid, submissionId) ?: return
        val delivery = local.delivery(ownerUid, submissionId)
        if (draft.fieldCollectedAt == null || delivery?.state == Delivery.OnWeb) return
        val base = delivery ?: DraftDelivery(draft.id, Delivery.OnPhone)
        draft.sendBlocker?.let { return local.putDelivery(ownerUid, base.copy(state = Delivery.OnPhone, message = it, triedSavedAt = null)) }
        if (!needsSending(draft, delivery) && !(now && delivery?.state == Delivery.Attention)) return
        val started = start<FieldDraftSyncWorker>("draft-$ownerUid-${draft.id}", "draft-sync", ownerUid, submissionId, again = true)
        if (started) local.putDelivery(ownerUid, base.copy(state = Delivery.Waiting, message = null))
        Reminders.schedule(application, ownerUid)
    }

    override suspend fun resume(ownerUid: String) {
        dao.pendingQueue(ownerUid).filter { it.state !in QueueState.stopped }
            .forEach { enqueue(ownerUid, SubmissionId(it.submissionId), RevisionId(it.revisionId)) }
        local.loadDrafts(ownerUid).forEach { enqueueDraft(ownerUid, it.submissionId) }
    }

    /**
     * Schedules one visit under a stable name. Work that is only waiting out its backoff is replaced so it
     * runs at the next connection; work already running is left alone, or followed by one more pass when
     * [again]. Returns false when a send was already running.
     */
    private suspend inline fun <reified W : CoroutineWorker> start(name: String, tag: String, ownerUid: String, submissionId: SubmissionId, again: Boolean): Boolean {
        val manager = WorkManager.getInstance(application)
        val running = manager.getWorkInfosForUniqueWorkFlow(name).first().any { it.state == WorkInfo.State.RUNNING }
        if (running && !again) return false
        val request = OneTimeWorkRequestBuilder<W>()
            .setInputData(workDataOf("ownerUid" to ownerUid, "submissionId" to submissionId.value))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .addTag(tag)
            .build()
        manager.enqueueUniqueWork(name, if (running) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.REPLACE, request)
        return !running
    }

    override suspend fun sendDraft(ownerUid: String, submissionId: SubmissionId): SyncAttempt = gate.withLock {
        val draft = local.loadDraft(ownerUid, submissionId) ?: return@withLock SyncAttempt(true, false)
        val before = local.delivery(ownerUid, submissionId) ?: DraftDelivery(draft.id, Delivery.OnPhone)
        // Submitted while this waited, or taken over by the lab: the draft must not be written again.
        if (draft.fieldCollectedAt == null || before.state == Delivery.OnWeb || dao.revision(ownerUid, draft.revisionId.value) != null) {
            return@withLock SyncAttempt(true, false)
        }
        if (before.receivedSavedAt == draft.lastSavedAt) return@withLock SyncAttempt(true, false)
        suspend fun put(value: DraftDelivery) {
            // The listener can report a web save while this is still finishing. That answer is final.
            if (local.delivery(ownerUid, submissionId)?.state != Delivery.OnWeb) local.putDelivery(ownerUid, value)
        }
        suspend fun record(state: Delivery, message: String?) = put(before.copy(state = state, message = message, triedSavedAt = draft.lastSavedAt))
        draft.sendBlocker?.let { record(Delivery.OnPhone, it); return@withLock SyncAttempt(false, false, it) }
        if (auth.currentUser?.uid != ownerUid) {
            record(Delivery.Waiting, SyncText.SIGN_IN)
            return@withLock SyncAttempt(false, false, SyncText.SIGN_IN, SyncProblem.SignIn)
        }
        try {
            record(Delivery.Sending, null)
            val snapshot = draft.toCanonicalSnapshot(ownerUid, BuildConfig.VERSION_NAME, forDraft = true)
            timed { saveFieldDraft(snapshot) }
            put(DraftDelivery(draft.id, Delivery.Received, null, draft.lastSavedAt, draft.lastSavedAt, snapshot.siteId.value))
            SyncAttempt(true, false)
        } catch (error: CancellationException) {
            withContext(NonCancellable) { record(Delivery.Waiting, null) }
            throw error
        } catch (error: Exception) {
            val failure = explain(error, submissionId, draft.siteId)
            record(
                when (failure.problem) {
                    SyncProblem.Connection, SyncProblem.SignIn -> Delivery.Waiting
                    SyncProblem.LabEdited -> Delivery.OnWeb
                    SyncProblem.Refused, SyncProblem.Paused -> Delivery.Attention
                },
                failure.message.takeIf { failure.problem != SyncProblem.LabEdited },
            )
            SyncAttempt(false, failure.problem == SyncProblem.Connection, failure.message, failure.problem)
        }
    }

    override suspend fun sync(ownerUid: String, submissionId: SubmissionId): SyncAttempt = gate.withLock {
        val id = submissionId.value
        val parent = dao.observation(ownerUid, id) ?: return@withLock SyncAttempt(false, false, "Local submission is missing")
        val revision = dao.revision(ownerUid, parent.currentRevisionId) ?: return@withLock SyncAttempt(false, false, "Local revision is missing")
        val queue = dao.queue(ownerUid, id) ?: return@withLock SyncAttempt(false, false, "Sync queue item is missing")
        if (queue.state == QueueState.CONFIRMED && queue.revisionId == revision.revisionId) return@withLock SyncAttempt(true, false)
        val attempts = queue.attempts + 1
        suspend fun record(state: String, sync: SyncState, message: String?) {
            dao.updateQueue(ownerUid, id, state, attempts, 0, message)
            dao.updateSyncState(ownerUid, id, sync.name)
        }
        if (auth.currentUser?.uid != ownerUid) {
            record(QueueState.WAITING, SyncState.Waiting, SyncText.SIGN_IN)
            return@withLock SyncAttempt(false, false, SyncText.SIGN_IN, SyncProblem.SignIn)
        }
        val snapshot = revision.snapshot(dao.measurements(ownerUid, revision.revisionId))
        try {
            record(QueueState.SYNCING, SyncState.Syncing, null)
            val acknowledged = try {
                timed { submit(snapshot) }
            } catch (error: FirebaseFirestoreException) {
                if (classifySyncFailure(error).problem != SyncProblem.Refused) throw error
                // A write left over from a dropped connection can land between the read and this one. The
                // second pass reads the server again and either finds the visit received or is refused for good.
                timed { submit(snapshot) }
            }
            confirm(ownerUid, submissionId, acknowledged.getString("status"), acknowledged.getString("review_comment"))
        } catch (error: CancellationException) {
            withContext(NonCancellable) { record(QueueState.WAITING, SyncState.Waiting, null) }
            throw error
        } catch (error: Exception) {
            val failure = explain(error, submissionId, snapshot.siteId.value.takeIf { !snapshot.correction })
            val state = QueueState.after(failure.problem)
            record(state, if (state in QueueState.stopped) SyncState.Failed else SyncState.Waiting, failure.message)
            SyncAttempt(false, failure.problem == SyncProblem.Connection, failure.message, failure.problem)
        }
    }

    override suspend fun reopen(ownerUid: String, submissionId: SubmissionId): ObservationDraft = gate.withLock {
        val remote = timed { firestore.collection("submissions").document(submissionId.value).get(Source.SERVER).awaitResult() }
        check(!remote.metadata.hasPendingWrites()) { "This visit is still being sent. Try again in a minute." }
        if (remote.exists()) {
            check(!deskOwned(remote.data)) { SyncText.LAB_EDITED }
            val local = requireNotNull(dao.observation(ownerUid, submissionId.value))
            check(remote.getString("current_revision_id") != local.currentRevisionId || remote.getString("status") == "DRAFT") {
                "The server already has this visit. Try sending again to confirm it."
            }
        }
        local.reopenUnsent(ownerUid, submissionId)
    }

    /** Writes one submitted revision, or returns the server's acknowledgement when it already has it. */
    private suspend fun submit(snapshot: CanonicalObservationSnapshot): DocumentSnapshot {
        val parentRef = firestore.collection("submissions").document(snapshot.submissionId.value)
        val revisionRef = parentRef.collection("revisions").document(snapshot.revisionId.value)
        val remoteParent = parentRef.get(Source.SERVER).awaitResult()
        if (remoteParent.exists()) {
            require(remoteParent.getString("collector_user_id") == snapshot.ownerUid &&
                remoteParent.getString("event_id") == snapshot.eventId.value) { "This visit belongs to another account or event." }
            if (!remoteParent.metadata.hasPendingWrites() && remoteParent.getString("current_revision_id") == snapshot.revisionId.value &&
                remoteParent.getString("status") in SERVER_ACK_STATES) return remoteParent
        } else {
            require(!snapshot.correction) { "The visit this corrects is not on the server." }
        }
        val remoteRevision = if (remoteParent.exists()) revisionRef.get(Source.SERVER).awaitResult() else null
        val final = firestore.batch()
        if (remoteRevision?.getString("revision_status") != "SUBMITTED") {
            saveFieldDraft(snapshot)
            final.update(revisionRef, mapOf("revision_status" to "SUBMITTED", "submitted_at" to FieldValue.serverTimestamp()))
        }
        final.update(parentRef,
            mapOf(
                "status" to if (snapshot.correction) "RESUBMITTED" else "SUBMITTED",
                "current_revision_id" to snapshot.revisionId.value,
                "current_revision_no" to snapshot.revisionNo,
                "latest_collected_at" to com.google.firebase.Timestamp(java.util.Date(snapshot.collectedAt)),
                "updated_at" to FieldValue.serverTimestamp(),
                "submitted_at" to FieldValue.serverTimestamp(),
                "mobile_app_version" to snapshot.appVersion,
            ),
        )
        final.commit().awaitResult()
        val acknowledged = parentRef.get(Source.SERVER).awaitResult()
        if (acknowledged.metadata.hasPendingWrites() || acknowledged.getString("current_revision_id") != snapshot.revisionId.value ||
            acknowledged.getString("status") !in SERVER_ACK_STATES) throw VisitSyncException(SyncProblem.Connection, SyncText.CONNECTION)
        return acknowledged
    }

    /**
     * Firestore holds a write until it can be delivered, so without a limit a dropped signal would leave a
     * visit "Sending" forever. Every write uses fixed IDs, so one that still arrives later is harmless.
     */
    private suspend fun <T : Any> timed(block: suspend () -> T): T =
        withTimeoutOrNull(ATTEMPT_LIMIT_MS) { block() } ?: throw VisitSyncException(SyncProblem.Connection, SyncText.CONNECTION)

    /**
     * A refusal is explained by reading what the server has now; the rules give no reason themselves. A visit
     * the lab owns on the web is final, and a paused account stops sending until it is restored.
     */
    private suspend fun explain(error: Exception, submissionId: SubmissionId, siteId: String?): SyncFailure {
        val failure = classifySyncFailure(error)
        if (error !is FirebaseFirestoreException || failure.problem != SyncProblem.Refused) return failure
        return runCatching {
            timed {
                val parent = firestore.collection("submissions").document(submissionId.value).get(Source.SERVER).awaitResult()
                val profile = auth.currentUser?.uid?.let { firestore.collection("users").document(it).get(Source.SERVER).awaitResult() }
                val site = siteId?.let { firestore.collection("siteCatalog").document(it).get(Source.SERVER).awaitResult() }
                explainRefusal(
                    failure, parentExists = parent.exists(), parent = parent.data, profile = profile?.data,
                    siteInactive = site != null && site.getBoolean("active") != true,
                )
            }
        }.getOrElse { if (it is CancellationException) throw it else failure }
    }

    override suspend fun openCorrectionDraft(ownerUid: String, submissionId: SubmissionId, revisionNo: Int): RemoteCorrectionDraft? {
        if (auth.currentUser?.uid != ownerUid) throw VisitSyncException(SyncProblem.SignIn, SyncText.SIGN_IN)
        return timed<Optional<RemoteCorrectionDraft>> {
            val parentRef = firestore.collection("submissions").document(submissionId.value)
            val parent = parentRef.get(Source.SERVER).awaitResult()
            if (!parent.exists() || parent.getString("collector_user_id") != ownerUid || parent.getString("status") != "NEEDS_CORRECTION" ||
                parent.getLong("current_revision_no")?.plus(1) != revisionNo.toLong() || deskOwned(parent.data)) {
                return@timed Optional.empty<RemoteCorrectionDraft>()
            }
            // Equality filters only, so no composite index is needed; the newest is chosen here.
            val drafts = parentRef.collection("revisions")
                .whereEqualTo("collector_user_id", ownerUid)
                .whereEqualTo("revision_status", "DRAFT")
                .whereEqualTo("revision_no", revisionNo)
                .get(Source.SERVER).awaitResult().documents
            val newestId = RemoteCorrectionDraft.newest(drafts.map { it.id to it.getTimestamp("created_at")?.toDate()?.time })
            val newest = drafts.firstOrNull { it.id == newestId } ?: return@timed Optional.empty<RemoteCorrectionDraft>()
            val measurements = newest.reference.collection("measurements").get(Source.SERVER).awaitResult().documents.map { it.data.orEmpty() }
            Optional.ofNullable(RemoteCorrectionDraft.parse(newest.id, newest.data.orEmpty(), measurements, parent.getTimestamp("updated_at")?.toDate()?.time))
        }.orElse(null)
    }

    override fun observe(ownerUid: String, onWeb: (SubmissionId, Int, WorkflowState) -> Unit, onLost: () -> Unit, onChange: (RemoteSubmissionState) -> Unit): AutoCloseable {
        val pending = mutableMapOf<String, Any>()
        val registration = firestore.collection("submissions")
            .whereEqualTo("collector_user_id", ownerUid)
            .addSnapshotListener(MetadataChanges.INCLUDE) { snapshot, error ->
                // Firestore ends a listener after an error such as an expired sign-in.
                if (error != null) onLost()
                if (snapshot == null || snapshot.metadata.isFromCache) return@addSnapshotListener
                // A cached query can become server-confirmed with only query-level metadata changes.
                snapshot.documents.forEach { document ->
                    val token = Any()
                    pending[document.id] = token
                    if (document.metadata.hasPendingWrites()) return@forEach
                    val rawStatus = document.getString("status").orEmpty()
                    // Desk-owned visits (desktop lock, web edit or import) are read-only on the phone.
                    val locked = deskOwned(document.data)
                    val deskDraft = document.getString("desktop_revision_id") != null
                    if (locked || document.getString("mobile_app_version")?.startsWith("collector-web-") == true) {
                        val number = document.getLong("current_revision_no")?.toInt() ?: 0
                        val state = if (deskDraft) WorkflowState.Draft else WorkflowState.fromBackend(rawStatus) ?: WorkflowState.Draft
                        onWeb(SubmissionId(document.id), number + (if (locked && rawStatus != "DRAFT") 1 else 0), state)
                    }
                    if (rawStatus !in SERVER_ACK_STATES) return@forEach
                    val status = WorkflowState.fromBackend(rawStatus) ?: return@forEach
                    val validation = document.getLong("error_flag_count")?.let {
                        ValidationSummary(
                            it.toInt(), document.getLong("warning_flag_count")?.toInt() ?: 0,
                            document.getLong("info_flag_count")?.toInt() ?: 0, document.getDouble("overall_quality_score"),
                        )
                    }
                    val revisionId = document.getString("current_revision_id")?.takeIf(String::isNotBlank) ?: return@forEach
                    val base = RemoteSubmissionState(SubmissionId(document.id), RevisionId(revisionId), status, document.getString("review_comment"), validation)
                    document.reference.collection("revisions").document(revisionId).collection("validationFlags")
                        .get(Source.SERVER)
                        .addOnSuccessListener { flags ->
                            if (pending[document.id] !== token) return@addOnSuccessListener
                            onChange(base.copy(flags = flags.documents.mapNotNull { flag ->
                                val severity = flag.getString("severity") ?: return@mapNotNull null
                                ValidationFlag(flag.id, severity, flag.getString("rule_code").orEmpty(), flag.getString("message").orEmpty())
                            }))
                        }
                        .addOnFailureListener { if (pending[document.id] === token) onChange(base) }
                }
            }
        return AutoCloseable {
            registration.remove()
            pending.clear()
        }
    }

    private suspend fun confirm(ownerUid: String, submissionId: SubmissionId, remoteStatus: String?, reason: String?): SyncAttempt {
        val workflow = requireNotNull(WorkflowState.fromBackend(remoteStatus.orEmpty())) { "Unknown server workflow state" }
        dao.updateQueue(ownerUid, submissionId.value, QueueState.CONFIRMED, dao.queue(ownerUid, submissionId.value)?.attempts ?: 1, 0, null)
        local.updateRemoteState(ownerUid, submissionId, workflow, SyncState.Synced, reason)
        return SyncAttempt(true, false)
    }

    companion object {
        private const val ATTEMPT_LIMIT_MS = 60_000L
        private val SERVER_ACK_STATES = setOf(
            "SUBMITTED", "VALIDATING", "PENDING_REVIEW", "NEEDS_CORRECTION", "RESUBMITTED", "APPROVED", "REJECTED", "PUBLISHING", "PUBLISH_FAILED", "PUBLISHED",
        )
    }
}

class ObservationSyncWorker(application: android.content.Context, params: WorkerParameters) : CoroutineWorker(application, params) {
    override suspend fun doWork(): Result {
        val ownerUid = inputData.getString("ownerUid") ?: return Result.failure()
        val submissionId = inputData.getString("submissionId") ?: return Result.failure()
        val graph = (applicationContext as PAWatershedApplication).graph
        val attempt = graph.sync.sync(ownerUid, SubmissionId(submissionId))
        return when {
            attempt.confirmed -> Result.success()
            attempt.retryable -> Result.retry()
            else -> Result.failure(workDataOf("error" to attempt.message))
        }
    }
}

class FieldDraftSyncWorker(application: android.content.Context, params: WorkerParameters) : CoroutineWorker(application, params) {
    override suspend fun doWork(): Result {
        val ownerUid = inputData.getString("ownerUid") ?: return Result.failure()
        val submissionId = inputData.getString("submissionId") ?: return Result.failure()
        val attempt = (applicationContext as PAWatershedApplication).graph.sync.sendDraft(ownerUid, SubmissionId(submissionId))
        // A stopped visit keeps its reason in Room; success here only means there is nothing to repeat.
        return if (attempt.retryable) Result.retry() else Result.success()
    }
}

internal fun RevisionEntity.snapshot(measurements: List<LocalMeasurementEntity>): CanonicalObservationSnapshot {
    val canonicalMeasurements = measurements.mapNotNull { entity ->
        val kind = MeasurementKind.entries.firstOrNull { it.name == entity.kind } ?: return@mapNotNull null
        if (kind == MeasurementKind.Temperature || entity.parameterCode == null || entity.canonicalValue == null || entity.canonicalUnit == null) return@mapNotNull null
        // Provenance is replayed exactly as it was persisted at submission, including a null stage and
        // time for a value whose method category did not establish them. Nothing is defaulted: a
        // laboratory parameter without provenance is rejected by the rules rather than being given an
        // invented analysis. Rows written before Room v5 have no analysis method either and replay
        // under 0.1.0, which ignores these fields.
        CanonicalMeasurement(
            MeasurementId(entity.measurementId), kind, entity.parameterCode, kind.title,
            entity.rawValue.toDouble(), entity.rawUnitId, Units.byId(entity.rawUnitId)?.menuTitle.orEmpty(), entity.canonicalValue, entity.canonicalUnit,
            analysisStage = entity.analysisStage,
            analysisMethod = entity.analysisMethod?.takeIf(String::isNotBlank) ?: method,
            analysisInstrument = if (entity.analysisMethod != null) entity.analysisInstrument else instrument.ifBlank { null },
            analyzedAt = entity.analyzedAt,
            fieldExceptionReason = entity.fieldExceptionReason,
        )
    }
    return CanonicalObservationSnapshot(
        SubmissionId(submissionId), EventId(eventId), RevisionId(revisionId), revisionNo, ownerUid, SiteId(siteId), createdAt,
        collectedAt, submittedAt, latitude, longitude, accuracyM, collector, testType, testTypeOther, method, instrument, notes,
        tempEnteredValue, tempEnteredUnit, tempC, tempF, canonicalMeasurements, emptyList(), appVersion, revisionNo > 1,
        weatherCondition, waterColor, flowCondition, collectionStage,
        waterClarity = waterClarity, precipitation = precipitation, riparianBuffer = riparianBuffer,
        airTemperatureEnteredValue = airTempEnteredValue, airTemperatureEnteredUnit = airTempEnteredUnit, airTempC = airTempC,
        collectorOrganization = collectorOrganization, schemaVersion = schemaVersion,
    )
}
