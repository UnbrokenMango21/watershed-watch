package org.watershed.pawatershedwatch

import android.app.Application
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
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
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Source
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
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

class AppGraph(application: Application, val database: WatershedDatabase, usingEmulators: Boolean) {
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
    private val local: ObservationRepository,
) : SyncRepository {
    override suspend fun saveFieldDraft(snapshot: CanonicalObservationSnapshot) {
        require(auth.currentUser?.uid == snapshot.ownerUid) { "Authenticated account does not own this draft" }
        val parent = firestore.collection("submissions").document(snapshot.submissionId.value)
        val revision = parent.collection("revisions").document(snapshot.revisionId.value)
        val existing = parent.get(Source.SERVER).awaitResult()
        val batch = firestore.batch()
        if (existing.exists()) {
            require(existing.getString("collector_user_id") == snapshot.ownerUid &&
                existing.getString("event_id") == snapshot.eventId.value &&
                existing.getString("site_id") == snapshot.siteId.value) { "Remote draft identity mismatch" }
            check(existing.getString("desktop_revision_id") == null) { "Continue this observation on the web." }
            require(existing.getString("status") == if (snapshot.correction) "NEEDS_CORRECTION" else "DRAFT") {
                "Remote record is no longer an editable draft"
            }
            if (snapshot.correction) {
                require(existing.getLong("current_revision_no")?.plus(1) == snapshot.revisionNo.toLong()) {
                    "This correction is out of date."
                }
            } else {
                require(existing.getString("current_revision_id") == snapshot.revisionId.value) {
                    "Another revision is current."
                }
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
            require(!snapshot.correction) { "Correction parent is missing" }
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

    override suspend fun enqueue(ownerUid: String, submissionId: SubmissionId, revisionId: RevisionId) {
        dao.putQueue(SyncQueueEntity(submissionId.value, revisionId.value, ownerUid, "WAITING", 0, 0, null))
        val request = OneTimeWorkRequestBuilder<ObservationSyncWorker>()
            .setInputData(workDataOf("ownerUid" to ownerUid, "submissionId" to submissionId.value))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .addTag("observation-sync")
            .build()
        WorkManager.getInstance(application).enqueueUniqueWork("sync-$ownerUid-${submissionId.value}", ExistingWorkPolicy.KEEP, request)
    }

    override suspend fun sync(ownerUid: String, submissionId: SubmissionId): SyncAttempt {
        if (auth.currentUser?.uid != ownerUid) return SyncAttempt(false, true, "Authenticated account does not own this queue item")
        val parent = dao.observation(ownerUid, submissionId.value) ?: return SyncAttempt(false, false, "Local submission is missing")
        val revision = dao.revision(ownerUid, parent.currentRevisionId) ?: return SyncAttempt(false, false, "Local revision is missing")
        val queue = dao.queue(ownerUid, submissionId.value) ?: return SyncAttempt(false, false, "Sync queue item is missing")
        val snapshot = revision.snapshot(dao.measurements(ownerUid, revision.revisionId))
        val parentRef = firestore.collection("submissions").document(submissionId.value)
        val revisionRef = parentRef.collection("revisions").document(snapshot.revisionId.value)
        return try {
            dao.updateQueue(ownerUid, submissionId.value, "SYNCING", queue.attempts + 1, 0, null)
            local.updateRemoteState(ownerUid, submissionId, parent.workflowState.enumOr(WorkflowState.Submitted), SyncState.Syncing)
            val remoteParent = parentRef.get(Source.SERVER).awaitResult()
            if (remoteParent.exists()) {
                require(remoteParent.getString("collector_user_id") == ownerUid) { "Remote ownership mismatch" }
                require(remoteParent.getString("event_id") == snapshot.eventId.value) { "Remote event identity mismatch" }
                val remoteStatus = remoteParent.getString("status")
                val remoteRevision = remoteParent.getString("current_revision_id")
                if (!remoteParent.metadata.hasPendingWrites() && remoteRevision == snapshot.revisionId.value && remoteStatus in SERVER_ACK_STATES) {
                    return confirm(ownerUid, submissionId, remoteStatus, remoteParent.getString("review_comment"))
                }
                if (snapshot.correction) require(remoteStatus == "NEEDS_CORRECTION") { "Correction parent is not awaiting correction" }
            } else {
                require(!snapshot.correction) { "Correction parent does not exist" }
            }

            val remoteRevision = if (remoteParent.exists()) revisionRef.get(Source.SERVER).awaitResult() else null
            val final = firestore.batch()
            if (remoteRevision?.getString("revision_status") != "SUBMITTED") {
                saveFieldDraft(snapshot)
                final.update(revisionRef, mapOf("revision_status" to "SUBMITTED", "submitted_at" to FieldValue.serverTimestamp()))
            }
            val target = if (snapshot.correction) "RESUBMITTED" else "SUBMITTED"
            final.update(parentRef,
                mapOf(
                    "status" to target,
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
            val status = acknowledged.getString("status")
            require(!acknowledged.metadata.hasPendingWrites() && acknowledged.getString("current_revision_id") == snapshot.revisionId.value && status in SERVER_ACK_STATES) { "Server did not acknowledge submission" }
            confirm(ownerUid, submissionId, status, acknowledged.getString("review_comment"))
        } catch (error: Exception) {
            val attempts = queue.attempts + 1
            val message = error.message?.take(300)
            dao.updateQueue(ownerUid, submissionId.value, "FAILED", attempts, System.currentTimeMillis() + 30_000, message)
            local.updateRemoteState(ownerUid, submissionId, parent.workflowState.enumOr(WorkflowState.Submitted), SyncState.Failed)
            SyncAttempt(false, error !is IllegalArgumentException && error !is IllegalStateException, message)
        }
    }

    override fun observe(ownerUid: String, onWeb: (SubmissionId, Int, WorkflowState) -> Unit, onChange: (RemoteSubmissionState) -> Unit): AutoCloseable {
        val pending = mutableMapOf<String, Any>()
        val registration = firestore.collection("submissions")
            .whereEqualTo("collector_user_id", ownerUid)
            .addSnapshotListener(MetadataChanges.INCLUDE) { snapshot, _ ->
                if (snapshot == null || snapshot.metadata.isFromCache) return@addSnapshotListener
                // A cached query can become server-confirmed with only query-level metadata changes.
                snapshot.documents.forEach { document ->
                    val token = Any()
                    pending[document.id] = token
                    if (document.metadata.hasPendingWrites()) return@forEach
                    val rawStatus = document.getString("status").orEmpty()
                    val locked = document.getString("desktop_revision_id") != null
                    if (locked || document.getString("mobile_app_version")?.startsWith("collector-web-") == true) {
                        val number = document.getLong("current_revision_no")?.toInt() ?: 0
                        val state = if (locked) WorkflowState.Draft else WorkflowState.fromBackend(rawStatus) ?: WorkflowState.Draft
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
        dao.updateQueue(ownerUid, submissionId.value, "CONFIRMED", dao.queue(ownerUid, submissionId.value)?.attempts ?: 1, 0, null)
        local.updateRemoteState(ownerUid, submissionId, workflow, SyncState.Synced, reason)
        return SyncAttempt(true, false)
    }

    companion object {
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
