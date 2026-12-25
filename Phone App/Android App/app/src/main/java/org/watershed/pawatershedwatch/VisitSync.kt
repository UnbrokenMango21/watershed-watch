package org.watershed.pawatershedwatch

import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.FirebaseFirestoreException.Code

/** Where an unsubmitted visit stands between this phone and the server. Stored by name in Room. */
enum class Delivery(val label: String) {
    OnPhone("On this phone"),
    Waiting("Waiting for connection"),
    Sending("Sending"),
    Received("Received"),
    OnWeb("Continued on the web"),
    Attention("Needs attention"),
}

/**
 * Why a send did not finish. Only [Connection] is worth retrying without the person doing something.
 * [Paused]: the lab paused this account, and the rules refuse every write until it is restored.
 */
enum class SyncProblem { Connection, SignIn, LabEdited, Refused, Paused }

/** A failure the app raised itself, with words for the person holding the phone. */
class VisitSyncException(val problem: SyncProblem, message: String) : Exception(message)

data class SyncFailure(val problem: SyncProblem, val message: String)

internal object SyncText {
    const val CONNECTION = "The connection dropped. The app will try again by itself."
    const val SIGN_IN = "Sign in to send this visit."
    const val LAB_EDITED = "The lab is continuing this visit on the web, so this copy was not sent. It stays here for reference."
    const val REFUSED = "The server did not accept this visit. Your copy is safe on this phone. Try again, or show this to the lab."
    const val SITE_INACTIVE = "This site is no longer in the catalog. Edit the visit and choose another site."
    const val PAUSED = "Your account is paused, so nothing was sent. Your visits stay on this phone. Ask the lab to restore your access, then send again."
}

/**
 * Mirrors deskOwned() in firebase/firestore.rules. Once the lab has saved, imported or edited a visit on
 * the web, the phone never writes it again, even after the temporary desktop lock clears.
 */
internal fun deskOwned(data: Map<String, Any?>?): Boolean =
    data?.get("desktop_revision_id") != null || data?.get("web_owned") == true || data?.get("science_editors") != null

/**
 * Explains a refused write from what the server holds now: a desk-owned visit first (final), then a paused
 * account (waits for the lab), then an inactive site for a visit that never reached the server.
 */
internal fun explainRefusal(failure: SyncFailure, parentExists: Boolean, parent: Map<String, Any?>?, profile: Map<String, Any?>?, siteInactive: Boolean): SyncFailure = when {
    parentExists && deskOwned(parent) -> SyncFailure(SyncProblem.LabEdited, SyncText.LAB_EDITED)
    accountPaused(profile) -> SyncFailure(SyncProblem.Paused, SyncText.PAUSED)
    !parentExists && siteInactive -> SyncFailure(SyncProblem.Refused, SyncText.SITE_INACTIVE)
    else -> failure
}

/** Mirrors notPaused() in firebase/firestore.rules: users/{uid}.active == false. A missing profile or field is not paused. */
internal fun accountPaused(profile: Map<String, Any?>?): Boolean = profile?.get("active") == false

/**
 * Turns any error from a send into one of the four problems. An error nobody expected counts as a
 * connection problem: retrying is safe because every ID is fixed, while giving up could strand a visit.
 */
internal fun classifySyncFailure(error: Throwable): SyncFailure = when (error) {
    is VisitSyncException -> SyncFailure(error.problem, error.message.orEmpty())
    is FirebaseFirestoreException -> when (error.code) {
        Code.UNAUTHENTICATED -> SyncFailure(SyncProblem.SignIn, SyncText.SIGN_IN)
        Code.PERMISSION_DENIED, Code.INVALID_ARGUMENT, Code.NOT_FOUND, Code.ALREADY_EXISTS, Code.FAILED_PRECONDITION, Code.OUT_OF_RANGE ->
            SyncFailure(SyncProblem.Refused, SyncText.REFUSED)
        else -> SyncFailure(SyncProblem.Connection, SyncText.CONNECTION)
    }
    is IllegalArgumentException, is IllegalStateException -> SyncFailure(SyncProblem.Refused, error.message ?: SyncText.REFUSED)
    else -> SyncFailure(SyncProblem.Connection, SyncText.CONNECTION)
}

/** sync_queue.state values. FAILED is written only by earlier builds and is retried like WAITING. */
internal object QueueState {
    const val WAITING = "WAITING"
    const val SYNCING = "SYNCING"
    const val CONFIRMED = "CONFIRMED"
    const val REFUSED = "REFUSED"
    const val LAB_EDITED = "LAB_EDITED"

    /** Stopped until the person acts, so a refused write is never repeated in the background forever. */
    val stopped = setOf(REFUSED, LAB_EDITED)

    fun after(problem: SyncProblem): String = when (problem) {
        SyncProblem.Connection, SyncProblem.SignIn -> WAITING
        // A paused account is not retried in the background; it waits for the person to send again.
        SyncProblem.Refused, SyncProblem.Paused -> REFUSED
        SyncProblem.LabEdited -> LAB_EDITED
    }
}

/** What the phone knows about the cloud copy of an unsubmitted visit. */
data class DraftDelivery(
    val submissionId: String,
    val state: Delivery,
    val message: String? = null,
    /** lastSavedAt of the version the server confirmed, and of the version last tried. */
    val receivedSavedAt: Long? = null,
    val triedSavedAt: Long? = null,
    /** The rules fix a visit's site once its cloud draft exists. */
    val remoteSiteId: String? = null,
)

/** Why a saved field visit cannot go to the server yet, or null. It stays a normal visit on the phone. */
internal val ObservationDraft.sendBlocker: String?
    get() = when {
        siteId == null -> "Choose a site to send this visit."
        latitude == null || longitude == null || accuracyMeters == null -> "Add a position to send this visit."
        testType == null -> "Choose how you tested to send this visit."
        !visualObservationsComplete -> "Finish the visual inspection to send this visit."
        else -> null
    }

/** Whether the automatic sender should pick this visit up. */
internal fun needsSending(draft: ObservationDraft, delivery: DraftDelivery?): Boolean = when {
    draft.fieldCollectedAt == null || draft.sendBlocker != null -> false
    delivery == null -> true
    delivery.state == Delivery.OnWeb -> false
    delivery.receivedSavedAt == draft.lastSavedAt -> false
    // A refused version is not repeated until it changes or the person asks.
    delivery.state == Delivery.Attention && delivery.triedSavedAt == draft.lastSavedAt -> false
    else -> true
}

/** The state shown for an unsubmitted visit, given its newest saved version. */
internal fun shownDelivery(fieldCollected: Boolean, lastSavedAt: Long, delivery: DraftDelivery?): Delivery = when {
    delivery?.state == Delivery.OnWeb -> Delivery.OnWeb
    !fieldCollected || delivery == null -> Delivery.OnPhone
    delivery.state == Delivery.Received && delivery.receivedSavedAt != lastSavedAt -> Delivery.OnPhone
    delivery.state == Delivery.Attention && delivery.triedSavedAt != null && delivery.triedSavedAt != lastSavedAt -> Delivery.OnPhone
    else -> delivery.state
}

/**
 * True for a visit started and left without entering anything, which is not worth keeping. Anything the
 * collector added (a photo, a recording, a lab analysis detail, a method for "Other") keeps it, because
 * an untouched visit is removed without asking.
 */
internal val ObservationDraft.isUntouched: Boolean
    get() = !isCorrection && fieldCollectedAt == null && labCompletedAt == null &&
        siteId == null && latitude == null && longitude == null && accuracyMeters == null &&
        testType == null && testTypeOther.isBlank() && method.isBlank() && instrument.isBlank() &&
        values.values.all(String::isBlank) && attachments.isEmpty() &&
        analysisDetails.values.all { it == AnalysisProvenance() } && !labResultsPending &&
        notes.isBlank() && airTemperature.isBlank() && organization.isBlank() && revisionNote.isBlank() &&
        listOf(weatherCondition, waterColor, waterClarity, flowCondition, precipitation, riparianBuffer).all(String::isBlank)
