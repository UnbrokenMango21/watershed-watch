package org.watershed.pawatershedwatch

import kotlinx.coroutines.flow.Flow

data class AuthAccount(
    val uid: String,
    val email: String?,
    val displayName: String,
    val emailVerified: Boolean = false,
    /** The name on the Firebase Auth profile, mirrored by the server; null when none was ever set. */
    val profileName: String? = null,
    val hasVerifiedPhone: Boolean = false,
) {
    /** The server requires a verified email (or phone) before it creates or updates the profile. */
    val verified: Boolean get() = (emailVerified && !email.isNullOrBlank()) || hasVerifiedPhone
}

interface AuthRepository {
    val account: Flow<AuthAccount?>
    suspend fun signIn(email: String, password: String): Result<AuthAccount>
    suspend fun createAccount(name: String, email: String, password: String): Result<RegistrationOutcome>
    suspend fun sendPasswordReset(email: String): Result<Unit>
    /** Reloads the signed-in account so a just-confirmed email verification is seen. */
    suspend fun reload(): Result<AuthAccount?>
    suspend fun sendEmailVerification(): Result<Unit>
    fun signOut()
}

data class RegistrationOutcome(val account: AuthAccount, val nameSaved: Boolean, val verificationSent: Boolean)

interface SiteRepository {
    suspend fun cached(ownerUid: String): List<Site>
    suspend fun refresh(ownerUid: String): Result<List<Site>>
}

/** One unsubmitted visit, as listed on Home. */
data class SavedVisit(
    val submissionId: SubmissionId,
    val siteId: String?,
    val siteName: String?,
    val collectedAt: Long,
    val currentStep: Int,
    val isCorrection: Boolean,
    val hasPosition: Boolean,
    val fieldCollected: Boolean,
    val lastSavedAt: Long,
)

interface DraftRepository {
    /** The visit worked on most recently. */
    suspend fun loadDraft(ownerUid: String): ObservationDraft?
    suspend fun loadDraft(ownerUid: String, submissionId: SubmissionId): ObservationDraft?
    suspend fun loadDrafts(ownerUid: String): List<ObservationDraft>
    /** Every unsubmitted visit on this phone, newest first. */
    fun observeVisits(ownerUid: String): Flow<List<SavedVisit>>
    fun observeDeliveries(ownerUid: String): Flow<Map<String, DraftDelivery>>
    suspend fun delivery(ownerUid: String, submissionId: SubmissionId): DraftDelivery?
    suspend fun putDelivery(ownerUid: String, value: DraftDelivery)
    suspend fun reopenUnsent(ownerUid: String, submissionId: SubmissionId): ObservationDraft
    suspend fun saveDraft(draft: ObservationDraft)
    suspend fun deleteDraft(ownerUid: String, submissionId: SubmissionId)
}

interface ObservationRepository {
    suspend fun loadRecords(ownerUid: String): List<ObservationRecord>
    suspend fun persistSubmission(draft: ObservationDraft, workflow: WorkflowState, sync: SyncState, revisionNote: String): ObservationRecord
    suspend fun updateRemoteState(
        ownerUid: String,
        submissionId: SubmissionId,
        workflow: WorkflowState,
        sync: SyncState,
        correctionReason: String? = null,
        validation: ValidationSummary? = null,
        flags: List<ValidationFlag>? = null,
        revisionId: RevisionId? = null,
    )
}

interface SyncRepository {
    suspend fun saveFieldDraft(snapshot: CanonicalObservationSnapshot)
    /** Sends a submitted visit when there is a connection. [now] also restarts one that is waiting its turn or was stopped. */
    suspend fun enqueue(ownerUid: String, submissionId: SubmissionId, revisionId: RevisionId, now: Boolean = false)
    /** Sends a saved field visit to the web as a draft when there is a connection. [now] retries a refused version. */
    suspend fun enqueueDraft(ownerUid: String, submissionId: SubmissionId, now: Boolean = false)
    /** Restarts everything unsent: after sign-in, on reconnecting, and when the app comes to the front. */
    suspend fun resume(ownerUid: String)
    /** Sends one saved field visit now. Safe to repeat. */
    suspend fun sendDraft(ownerUid: String, submissionId: SubmissionId): SyncAttempt
    /** Checks the server, then returns a refused submission to the editable visits. */
    suspend fun reopen(ownerUid: String, submissionId: SubmissionId): ObservationDraft
    suspend fun sync(ownerUid: String, submissionId: SubmissionId): SyncAttempt
    fun observe(ownerUid: String, onWeb: (SubmissionId, Int, WorkflowState) -> Unit, onLost: () -> Unit, onChange: (RemoteSubmissionState) -> Unit): AutoCloseable
    /**
     * The collector's own newest DRAFT revision [revisionNo] of a visit that waits for a correction, or null
     * when there is none (or the visit is no longer the phone's to write).
     */
    suspend fun openCorrectionDraft(ownerUid: String, submissionId: SubmissionId, revisionNo: Int): RemoteCorrectionDraft? = null
}

data class SyncAttempt(val confirmed: Boolean, val retryable: Boolean, val message: String? = null, val problem: SyncProblem? = null)
data class RemoteSubmissionState(
    val submissionId: SubmissionId,
    val revisionId: RevisionId,
    val workflow: WorkflowState,
    val correctionReason: String?,
    val validation: ValidationSummary? = null,
    val flags: List<ValidationFlag>? = null,
)
