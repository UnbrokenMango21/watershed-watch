package org.watershed.pawatershedwatch

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.auth.FirebaseAuthException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/** Server-owned profile (users/{uid}) as seen by this phone. */
enum class ProfileStatus { Unknown, NeedsVerification, NeedsName, Initializing, Ready, Failed }

class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val graph = (application as PAWatershedApplication).graph
    private val drafts: DraftRepository = graph.local
    private val observations: ObservationRepository = graph.local
    private val saveMutex = Mutex()
    /** Every unsubmitted visit on this phone, newest first, including the one being worked on. */
    var visits by mutableStateOf<List<SavedVisit>>(emptyList())
        private set
    private var deliveries by mutableStateOf<Map<String, DraftDelivery>>(emptyMap())
    private var draftSend: kotlinx.coroutines.Job? = null
    private var visitUpdates: kotlinx.coroutines.Job? = null
    private var account: AuthAccount? = null
    private var recordUpdates: kotlinx.coroutines.Job? = null

    /** Where the open visit stands with the server. */
    val delivery: Delivery get() = draft?.let { shownDelivery(it.fieldCollectedAt != null, it.lastSavedAt, deliveries[it.id]) } ?: Delivery.OnPhone
    fun delivery(visit: SavedVisit): Delivery = shownDelivery(visit.fieldCollected, visit.lastSavedAt, deliveries[visit.submissionId.value])
    /** Why a visit has not been sent, or what to do next. */
    fun deliveryMessage(id: String): String? = deliveries[id]?.takeIf { it.state != Delivery.OnWeb }?.message
    /** Review state of a visit the lab took over, as the web last reported it. */
    fun webWorkflow(id: String): WorkflowState =
        deliveries[id]?.takeIf { it.state == Delivery.OnWeb }?.message?.enumOr(WorkflowState.Draft) ?: WorkflowState.Draft
    private var remoteListener: AutoCloseable? = null
    /** True while a correction is being opened, including asking the server for one this account already started. */
    var preparingCorrection by mutableStateOf(false)
        private set
    private var discussionListener: AutoCloseable? = null
    private var proposalListener: AutoCloseable? = null
    private var initializedProfileUid: String? = null
    private val preferences = application.getSharedPreferences("pa_watershed_watch", android.content.Context.MODE_PRIVATE)
    private val connectivity = application.getSystemService(ConnectivityManager::class.java)
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refreshConnection()
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = refreshConnection()
        override fun onLost(network: Network) = refreshConnection()
    }

    var isSignedIn by mutableStateOf(false)
        private set
    var authLoading by mutableStateOf(true)
        private set
    var email by mutableStateOf("")
    var password by mutableStateOf("")
    var fullName by mutableStateOf("")
    var creatingAccount by mutableStateOf(false)
        private set
    var authWorking by mutableStateOf(false)
        private set
    var authNotice by mutableStateOf<String?>(null)
        private set
    var authError by mutableStateOf<String?>(null)
        private set
    var connection by mutableStateOf(ConnectionState.Online)
        private set
    var draft by mutableStateOf<ObservationDraft?>(null)
        private set
    var records by mutableStateOf<List<ObservationRecord>>(emptyList())
        private set
    var sites by mutableStateOf<List<Site>>(emptyList())
        private set
    var sitesLoading by mutableStateOf(false)
        private set
    var siteLoadError by mutableStateOf<String?>(null)
        private set
    /** Why the site of the open visit could not change. */
    var siteChangeProblem by mutableStateOf<String?>(null)
        private set
    var reopenError by mutableStateOf<String?>(null)
        private set
    var lastSubmittedId by mutableStateOf<String?>(null)
        private set
    var localStoreError by mutableStateOf<String?>(null)
        private set
    var submitting by mutableStateOf(false)
        private set
    var measurementFocusTarget by mutableStateOf<MeasurementKind?>(null)
        private set
    val signedInName: String get() = account?.displayName?.ifBlank { "Watershed researcher" } ?: "Watershed researcher"
    val signedInEmail: String get() = account?.email.orEmpty()
    val signedInUid: String? get() = account?.uid

    // Onboarding: shown once on first launch, reopened on request from Account.
    var onboardingVisible by mutableStateOf(!readOnboardingComplete())
        private set
    var onboardingRevisit by mutableStateOf(false)
        private set

    // Server-owned profile.
    var profileStatus by mutableStateOf(ProfileStatus.Unknown)
        private set
    var profileMessage by mutableStateOf<String?>(null)
        private set
    var profileBusy by mutableStateOf(false)
        private set
    val profileName: String? get() = account?.profileName

    // Submission discussion (one record at a time).
    var discussionFor by mutableStateOf<String?>(null)
        private set
    var discussion by mutableStateOf<List<SubmissionMessage>>(emptyList())
        private set
    var discussionLoading by mutableStateOf(false)
        private set
    var discussionError by mutableStateOf<String?>(null)
        private set
    var sendingMessage by mutableStateOf(false)
        private set
    var messageError by mutableStateOf<String?>(null)
        private set
    private var outgoingMessage: OutgoingMessage? = null

    // Coordinate proposals.
    var proposals by mutableStateOf<List<CoordinateProposal>>(emptyList())
        private set
    var proposalsLoading by mutableStateOf(false)
        private set
    var proposalsError by mutableStateOf<String?>(null)
        private set
    var submittingProposal by mutableStateOf(false)
        private set
    var proposalError by mutableStateOf<String?>(null)
        private set
    var proposalConfirmation by mutableStateOf<String?>(null)
        private set
    private var pendingProposal: CoordinateProposalRequest? = null

    init {
        connectivity.registerDefaultNetworkCallback(networkCallback)
        refreshConnection()
        viewModelScope.launch {
            graph.auth.account.collectLatest { restored ->
                account = restored
                authLoading = false
                isSignedIn = restored != null
                if (restored == null) clearVisibleAccountData() else loadAccount(restored)
            }
        }
    }

    fun signIn() {
        if (authWorking) return
        if (email.isBlank() || password.isBlank()) {
            authError = "Enter your email and password."
            return
        }
        if (connection != ConnectionState.Online) { authError = "Reconnect to sign in. Local field work stays on this device."; return }
        authWorking = true
        authError = null; authNotice = null
        viewModelScope.launch {
            try {
                graph.auth.signIn(email, password).onSuccess { password = "" }.onFailure { authError = it.authMessage() }
            } finally { authWorking = false }
        }
    }

    fun selectAccountCreation(value: Boolean) {
        if (authWorking) return
        creatingAccount = value; authError = null; authNotice = null
    }

    fun createAccount() {
        if (authWorking) return
        val name = runCatching { CollectorName.normalized(fullName) }.getOrElse { authError = it.message; return }
        if (email.isBlank() || !email.contains('@')) { authError = "Enter a valid email address."; return }
        if (password.length < 8) { authError = "Use a password with at least 8 characters."; return }
        if (connection != ConnectionState.Online) { authError = "Reconnect to create your account."; return }
        authWorking = true; authError = null; authNotice = null
        viewModelScope.launch {
            try {
                graph.auth.createAccount(name, email, password).onSuccess { outcome ->
                    password = ""
                    account = outcome.account; isSignedIn = true
                    // The Auth listener owns local loading/listeners; don't start a second load that
                    // could replace a draft or attach a duplicate remote listener.
                    ensureProfile(outcome.account, force = true)
                    if (!outcome.verificationSent) authNotice = "Account created. Use Resend Email here to request your verification link."
                    else if (!outcome.nameSaved) authNotice = "Account created. Verify your email, then save your full name in Account."
                    creatingAccount = false; fullName = ""
                }.onFailure { authError = it.authMessage() }
            } finally { authWorking = false }
        }
    }

    fun sendPasswordReset() {
        if (authWorking) return
        val address = (if (isSignedIn) signedInEmail else email).trim()
        val requestedUid = account?.uid
        if (address.isBlank() || !address.contains('@')) { authError = "Enter the email address you sign in with."; return }
        if (connection != ConnectionState.Online) { authError = "Reconnect to reset your password."; return }
        authWorking = true; authError = null; authNotice = null
        viewModelScope.launch {
            try {
                graph.auth.sendPasswordReset(address).onSuccess {
                    if (account?.uid == requestedUid) authNotice = passwordResetConfirmation(address)
                }.onFailure { if (account?.uid == requestedUid) authError = it.authMessage() }
            } finally { authWorking = false }
        }
    }

    fun finishOnboarding() {
        runCatching { preferences.edit { putBoolean(ONBOARDING_KEY, true) } }
        onboardingVisible = false
        onboardingRevisit = false
    }

    fun reopenOnboarding() {
        onboardingRevisit = true
        onboardingVisible = true
    }

    private fun readOnboardingComplete(): Boolean = runCatching { preferences.getBoolean(ONBOARDING_KEY, false) }.getOrDefault(false)

    /**
     * Creates or refreshes the server-owned profile (users/{uid}) through initializeMyAccount. Field work
     * does not wait for a confirmed email. Shared lab access does, and the server decides that. The phone never writes users/{uid} itself.
     */
    private fun ensureProfile(value: AuthAccount, force: Boolean = false) {
        if (!force && initializedProfileUid == value.uid) return
        when {
            value.profileName == null -> {
                profileStatus = ProfileStatus.NeedsName
                profileMessage = "Add your full name in Account. Reviewers see it beside your submissions and messages."
            }
            connection != ConnectionState.Online -> {
                profileStatus = ProfileStatus.Failed
                profileMessage = "Your account profile will finish setting up when you are back online."
            }
            else -> {
                profileStatus = ProfileStatus.Initializing
                profileMessage = null
                viewModelScope.launch {
                    graph.collaboration.initializeAccount(value.profileName).onSuccess {
                        if (account?.uid != value.uid) return@onSuccess
                        initializedProfileUid = value.uid
                        showProfileReady(value)
                        if (siteLoadError != null) refreshSites()
                    }.onFailure { error ->
                        if (account?.uid != value.uid) return@onFailure
                        profileStatus = ProfileStatus.Failed
                        profileMessage = error.message ?: "Your account profile could not be set up. Try again."
                    }
                }
            }
        }
    }

    /** The account works either way. An unconfirmed email is a reminder, never a lock. */
    private fun showProfileReady(value: AuthAccount, saved: String? = null) {
        profileStatus = if (value.verified) ProfileStatus.Ready else ProfileStatus.NeedsVerification
        profileMessage = if (value.verified) saved
        else "You can collect now. Confirm your email${value.email?.let { " ($it)" }.orEmpty()} when the link arrives, so an administrator can give you shared lab access."
    }

    fun retryProfile() {
        account?.let { ensureProfile(it, force = true) }
    }

    /** Re-reads the Auth account so a verification completed in the email link is recognized. */
    fun checkVerification() {
        if (profileBusy) return
        profileBusy = true
        viewModelScope.launch {
            graph.auth.reload().onSuccess { refreshed ->
                if (refreshed != null) {
                    account = refreshed
                    if (!refreshed.verified) profileMessage = "Your email is not verified yet. Open the link we emailed you, then try again."
                    else ensureProfile(refreshed, force = true)
                }
            }.onFailure { profileMessage = "We couldn't check your verification. Reconnect and try again." }
            profileBusy = false
        }
    }

    fun resendVerification() {
        if (profileBusy) return
        profileBusy = true
        viewModelScope.launch {
            profileMessage = graph.auth.sendEmailVerification().fold(
                onSuccess = { "We sent a new verification link to ${account?.email.orEmpty()}. Open it, then tap I've Verified." },
                onFailure = { "We couldn't send a verification email right now. Wait a minute and try again." },
            )
            profileBusy = false
        }
    }

    /** Saves the collector's full name through the server callables, then refreshes the profile. */
    fun saveProfileName(name: String, onDone: (Boolean) -> Unit) {
        val current = account ?: return onDone(false)
        val trimmed = runCatching { CollectorName.normalized(name) }.getOrElse { profileMessage = it.message; return onDone(false) }
        if (connection != ConnectionState.Online) {
            profileMessage = "Reconnect to change your name."
            return onDone(false)
        }
        if (profileBusy) return onDone(false)
        profileBusy = true
        viewModelScope.launch {
            graph.collaboration.updateDisplayName(trimmed).onSuccess {
                val refreshed = graph.auth.reload().getOrNull() ?: current.copy(displayName = trimmed, profileName = trimmed)
                account = refreshed
                initializedProfileUid = refreshed.uid
                showProfileReady(refreshed, "Name saved.")
                profileBusy = false
                onDone(true)
            }.onFailure { error ->
                profileMessage = error.message ?: "Your name could not be saved. Try again."
                profileBusy = false
                onDone(false)
            }
        }
    }

    /** Live discussion for one submission, ordered by created_at. internalNotes are never requested. */
    fun observeDiscussion(recordId: String) {
        val record = record(recordId) ?: return
        if (discussionFor == recordId && discussionListener != null) return
        stopDiscussion()
        discussionFor = recordId
        messageError = null
        if (record.sync != SyncState.Synced) {
            discussionLoading = false
            return
        }
        discussionLoading = true
        discussionError = null
        discussionListener = graph.collaboration.observeMessages(
            recordId,
            onChange = { messages ->
                if (discussionFor == recordId) {
                    discussion = messages
                    discussionLoading = false
                    discussionError = null
                }
            },
            onError = { message ->
                if (discussionFor == recordId) {
                    discussionLoading = false
                    discussionError = message
                }
            },
        )
    }

    fun observeBottles(submissionId: String, onChange: (List<LabBottle>) -> Unit): AutoCloseable = graph.collaboration.observeBottles(submissionId, onChange)

    fun stopDiscussion() {
        discussionListener?.close()
        discussionListener = null
        discussionFor = null
        discussion = emptyList()
        discussionLoading = false
        discussionError = null
    }

    /** Sends a COLLECTOR_COMMENT; the same text retried reuses its message ID, so retries never duplicate. */
    fun sendReply(recordId: String, text: String, onSent: () -> Unit) {
        val record = record(recordId) ?: return
        messageProblem(text)?.let { messageError = it; return }
        if (sendingMessage) return
        if (connection != ConnectionState.Online) {
            messageError = "Reconnect to send a message. Your text stays in the box."
            return
        }
        val outgoing = OutgoingMessage.next(outgoingMessage, recordId, text)
        outgoingMessage = outgoing
        sendingMessage = true
        messageError = null
        viewModelScope.launch {
            graph.collaboration.sendCollectorComment(recordId, record.currentRevisionId.value, outgoing.messageId, outgoing.text)
                .onSuccess {
                    outgoingMessage = null
                    onSent()
                }
                .onFailure { messageError = it.message ?: "The message was not sent. Try again." }
            sendingMessage = false
        }
    }

    fun observeProposals() {
        val owner = account ?: return
        if (proposalListener != null) return
        proposalsLoading = true
        proposalsError = null
        proposalListener = graph.collaboration.observeProposals(
            owner.uid,
            onChange = { proposals = it; proposalsLoading = false; proposalsError = null },
            onError = { proposalsError = it; proposalsLoading = false },
        )
    }

    fun stopProposals() {
        proposalListener?.close()
        proposalListener = null
    }

    fun clearProposalFeedback() {
        proposalError = null
        proposalConfirmation = null
    }

    /**
     * Sends a NEW_SITE or COORDINATE_CORRECTION proposal. A retry of the same content reuses its
     * proposal ID; the reviewer decides in the QC Console and the site catalog is never edited here.
     */
    fun submitProposal(
        kind: ProposalKind,
        siteId: String?,
        latitude: Double?,
        longitude: Double?,
        gpsAccuracyM: Double?,
        reason: String,
        proposedSiteName: String,
        onSent: () -> Unit,
    ) {
        if (submittingProposal) return
        val problems = coordinateProposalProblems(kind, siteId, latitude, longitude, gpsAccuracyM, reason, proposedSiteName)
        if (problems.isNotEmpty()) {
            proposalError = problems.first()
            return
        }
        if (connection != ConnectionState.Online) {
            proposalError = "Reconnect to send this proposal. Your entries stay on this screen."
            return
        }
        val candidate = CoordinateProposalRequest(
            CoordinateProposalRequest.newId(), kind, siteId.takeIf { kind == ProposalKind.CoordinateCorrection },
            requireNotNull(latitude), requireNotNull(longitude), gpsAccuracyM, ProposalText.normalized(reason),
            ProposalText.normalized(proposedSiteName).takeIf { kind == ProposalKind.NewSite },
        )
        val request = pendingProposal?.takeIf { candidate.sameContent(it) } ?: candidate
        pendingProposal = request
        submittingProposal = true
        proposalError = null
        proposalConfirmation = null
        viewModelScope.launch {
            graph.collaboration.proposeCoordinates(request).onSuccess { status ->
                pendingProposal = null
                proposalConfirmation = "Proposal sent · ${status.label}. A reviewer will decide; approved coordinates change only after review."
                onSent()
            }.onFailure { proposalError = it.message ?: "The proposal was not sent. Try again." }
            submittingProposal = false
        }
    }

    var deletingAccount by mutableStateOf(false)
        private set

    fun deleteAccount() {
        val owner = account ?: return
        if (connection != ConnectionState.Online) { authError = "A network connection is required to delete your account."; return }
        deletingAccount = true
        authError = null
        viewModelScope.launch {
            graph.collaboration.deleteAccount().onSuccess {
                graph.database.dao().purgeOwner(owner.uid)
                draft = null
                signOut()
                authNotice = "Your account was deleted. Observations you submitted stay in the research record without your name."
            }.onFailure { authError = it.message ?: "Your account could not be deleted. Try again." }
            deletingAccount = false
        }
    }

    fun signOut() {
        recordUpdates?.cancel()
        remoteListener?.close()
        remoteListener = null
        stopDiscussion()
        stopProposals()
        password = ""
        authNotice = null; authError = null
        graph.auth.signOut()
    }

    fun startNewObservation(): Boolean {
        val owner = account ?: return false
        val name = owner.profileName?.let { runCatching { CollectorName.normalized(it) }.getOrNull() }
        if (name == null) {
            profileStatus = ProfileStatus.NeedsName
            profileMessage = "Save your full name in Account before starting an observation."
            return false
        }
        val previous = draft
        val next = ObservationDraft(ownerUid = owner.uid, collector = name, gpsState = GpsState.Acquiring)
        siteChangeProblem = null
        draft = next
        viewModelScope.launch {
            saveMutex.withLock {
                // The earlier visit stays in the list. Only one that was opened and left empty is dropped.
                runCatching {
                    if (previous?.isUntouched == true) drafts.deleteDraft(previous.ownerUid, previous.submissionId)
                    drafts.saveDraft(next)
                }.onFailure { localStoreError = LOCAL_SAVE_FAILED }
            }
        }
        return true
    }

    /** Switches to another unsubmitted visit. The current one is already saved and keeps its place in the list. */
    fun openVisit(id: SubmissionId, onReady: () -> Unit) {
        val owner = account ?: return
        siteChangeProblem = null
        if (draft?.submissionId == id) return onReady()
        viewModelScope.launch {
            val opened = saveMutex.withLock {
                draft?.let { runCatching { drafts.saveDraft(it) } }
                runCatching { drafts.loadDraft(owner.uid, id) }.getOrNull()
            } ?: return@launch
            if (account?.uid != owner.uid) return@launch
            draft = opened
            onReady()
        }
    }

    /** Removes one unsubmitted visit from this phone, after the screen has asked. */
    fun deleteVisit(id: SubmissionId) {
        val owner = account ?: return
        if (draft?.submissionId == id) draft = null
        viewModelScope.launch {
            saveMutex.withLock { runCatching { drafts.deleteDraft(owner.uid, id) }.onFailure { localStoreError = LOCAL_SAVE_FAILED } }
            if (draft == null) draft = drafts.loadDraft(owner.uid)
        }
    }

    fun updateDraft(change: (ObservationDraft) -> ObservationDraft) {
        val current = draft ?: return
        if (delivery == Delivery.OnWeb) return
        // Strictly increasing, so a version that was sent is never mistaken for a later edit.
        val next = change(current).copy(lastSavedAt = maxOf(System.currentTimeMillis(), current.lastSavedAt + 1))
        require(next.submissionId == current.submissionId && next.eventId == current.eventId && next.ownerUid == current.ownerUid)
        draft = next
        persistDraft(next)
        if (next.fieldCollectedAt != null) sendDraftSoon(next)
    }

    /** Sends a saved field visit again once typing pauses, so the web copy follows without a button. */
    private fun sendDraftSoon(value: ObservationDraft) {
        draftSend?.cancel()
        draftSend = viewModelScope.launch {
            kotlinx.coroutines.delay(DRAFT_SEND_PAUSE_MS)
            graph.sync.enqueueDraft(value.ownerUid, value.submissionId)
        }
    }

    fun saveFieldCollection() {
        if (delivery == Delivery.OnWeb) return
        updateDraft { it.copy(fieldCollectedAt = System.currentTimeMillis(), collectionStage = if (it.labResultsPending) CollectionStage.LAB_PENDING else CollectionStage.FIELD_COLLECTED) }
        synchronizeFieldDraft()
    }

    /** Sends the open visit now instead of waiting its turn. */
    fun synchronizeFieldDraft() {
        val current = draft ?: return
        if (current.fieldCollectedAt == null || current.ownerUid != account?.uid || delivery == Delivery.OnWeb) return
        draftSend?.cancel()
        viewModelScope.launch {
            saveMutex.withLock { draft?.takeIf { it.submissionId == current.submissionId }?.let { runCatching { drafts.saveDraft(it) } } }
            graph.sync.enqueueDraft(current.ownerUid, current.submissionId, now = true)
        }
    }

    /** Restarts everything waiting. Called when the app comes to the front and after reconnecting. */
    fun resumeSending() {
        val owner = account ?: return
        viewModelScope.launch { runCatching { graph.sync.resume(owner.uid) } }
        if (remoteListener == null) listenForUpdates(owner)
    }

    fun setStep(step: Int) = updateDraft { it.copy(currentStep = step.coerceIn(1, 6)) }
    fun selectSite(site: Site) {
        val online = draft?.let { deliveries[it.id]?.remoteSiteId }
        if (online != null && online != site.id) {
            val name = sites.firstOrNull { it.id == online }?.name ?: "another site"
            siteChangeProblem = "This visit is already online at $name, and its site can't change there. Start a new visit for ${site.name}."
            return
        }
        siteChangeProblem = null
        updateDraft { it.copy(siteId = site.id) }
    }
    fun siteName(visit: SavedVisit): String = sites.firstOrNull { it.id == visit.siteId }?.name ?: visit.siteName ?: if (visit.siteId == null) "Site not chosen" else "Site not in the catalog"
    fun selectedSite(): Site? = sites.firstOrNull { it.id == draft?.siteId }

    fun selectTestType(type: TestType) = updateDraft {
        it.copy(testType = type, method = "", instrument = "", testTypeOther = "")
    }

    fun setLocation(latitude: Double, longitude: Double, accuracy: Float, approximateOnly: Boolean) {
        val current = draft ?: return
        if (keepsEarlierFix(current, accuracy.toDouble(), System.currentTimeMillis())) return
        updateDraft {
            it.copy(
                latitude = latitude,
                longitude = longitude,
                accuracyMeters = accuracy.toDouble(),
                locationSource = LocationSource.Device,
                locationAt = System.currentTimeMillis(),
                gpsState = when {
                    approximateOnly -> GpsState.Approximate
                    accuracy <= TARGET_ACCURACY_M -> GpsState.Good
                    else -> GpsState.Poor
                },
            )
        }
    }

    /** The collector asked for a new reading, so the next fix replaces the saved position whatever its accuracy. */
    fun expectNewPosition() = updateDraft { it.copy(locationAt = null) }

    /** A position entered by hand, with the collector's own estimate of how close it is. */
    fun setManualLocation(latitude: Double, longitude: Double, uncertaintyM: Double, source: LocationSource) = updateDraft {
        require(source.isManual)
        it.copy(latitude = latitude, longitude = longitude, accuracyMeters = uncertaintyM, locationSource = source,
            locationAt = System.currentTimeMillis(), gpsState = GpsState.Manual)
    }

    fun setMeasurement(kind: MeasurementKind, value: String) {
        if (ProductionMeasurementCatalog.spec(kind).support != ProductionSupport.FULLY_SUPPORTED) return
        updateDraft { it.copy(values = it.values + (kind to value)) }
    }

    /** Records analysis provenance for one laboratory-dependent value; field parameters have none. */
    fun updateAnalysis(kind: MeasurementKind, change: (AnalysisProvenance) -> AnalysisProvenance) {
        if (!kind.needsAnalysisProvenance) return
        updateDraft { it.copy(analysisDetails = it.analysisDetails + (kind to change(it.analysis(kind)))) }
    }

    fun changeUnit(kind: MeasurementKind, newUnit: UnitSpec, clearIfNeeded: Boolean = false): Boolean {
        val current = draft ?: return false
        if (ProductionMeasurementCatalog.spec(kind).support != ProductionSupport.FULLY_SUPPORTED) return false
        val oldUnit = current.selectedUnit(kind)
        if (oldUnit == newUnit) return true
        val raw = current.values[kind].orEmpty().trim()
        val newValue = when {
            raw.isEmpty() -> raw
            kind.preservesQuantity -> raw.toDoubleOrNull()?.let { formatEntry(oldUnit.convert(it, newUnit)) } ?: raw
            clearIfNeeded -> ""
            else -> return false
        }
        updateDraft { it.copy(values = it.values + (kind to newValue), unitIds = it.unitIds + (kind to newUnit.id)) }
        return true
    }

    fun reviewIssues(): List<ReviewIssue> {
        val current = draft ?: return listOf(ReviewIssue("Start an observation", WorkflowStep.Site))
        return buildList {
            fun issue(message: String, step: WorkflowStep, kind: MeasurementKind? = null) = add(ReviewIssue(message, step, kind))
            if (delivery == Delivery.OnWeb) issue("Continue this visit on the web", WorkflowStep.Measurements)
            if (current.siteId == null || (!current.isCorrection && selectedSite() == null)) issue("Choose an active sampling site", WorkflowStep.Site)
            if (current.collector.isBlank()) issue("Enter a collector display name", WorkflowStep.VisitDetails)
            if (current.latitude == null || current.longitude == null || current.accuracyMeters == null) issue("Add a position", WorkflowStep.VisitDetails)
            if (current.latitude == 0.0 && current.longitude == 0.0) issue("Add a valid position", WorkflowStep.VisitDetails)
            if (current.testType == null) issue("Choose a test type", WorkflowStep.TestMethod)
            if (current.testType == TestType.Other && current.testTypeOther.isBlank()) issue("Describe the other test type", WorkflowStep.TestMethod)
            if (!current.visualObservationsComplete) issue(VISUAL_OBSERVATIONS_REQUIRED, WorkflowStep.Measurements)
            current.organizationProblem?.let { issue(it, WorkflowStep.TestMethod) }
            current.observationContextProblem?.let { issue(it, WorkflowStep.Measurements) }
            if (current.labResultsPending) issue("Complete laboratory results before submitting for review", WorkflowStep.Measurements)
            current.requiredMeasurements.filterNot(current::isComplete).forEach { issue("Enter ${it.title}", WorkflowStep.Measurements, it) }
            MeasurementKind.entries.forEach { kind ->
                current.measurementProblem(kind)?.let { issue(it, WorkflowStep.Measurements, kind) }
            }
            if (current.isCorrection && current.revisionNote.isBlank()) issue("Explain what was corrected", WorkflowStep.Review)
        }
    }

    fun requestMeasurementFocus(kind: MeasurementKind?) {
        measurementFocusTarget = kind
    }

    fun clearMeasurementFocus() {
        measurementFocusTarget = null
    }

    fun submit(onComplete: (String?) -> Unit) {
        val current = draft ?: return onComplete(null)
        if (submitting) return
        if (reviewIssues().isNotEmpty()) return onComplete(null)
        submitting = true
        viewModelScope.launch {
            runCatching {
                val workflow = if (current.isCorrection) WorkflowState.Resubmitted else WorkflowState.Submitted
                draftSend?.cancel()
                // Waits for any autosave in progress, which could otherwise write the draft back afterwards.
                saveMutex.withLock { observations.persistSubmission(current, workflow, SyncState.Waiting, current.revisionNote.trim()) }
            }.onSuccess { record ->
                records = listOf(record) + records.filterNot { it.id == record.id }
                lastSubmittedId = record.id
                draft = null
                submitting = false
                onComplete(record.id)
                graph.sync.enqueue(record.ownerUid, SubmissionId(record.id), record.currentRevisionId)
            }.onFailure { error ->
                localStoreError = error.message ?: LOCAL_SAVE_FAILED
                submitting = false
                onComplete(null)
            }
        }
    }

    fun startCorrection(recordId: String, onReady: (Boolean) -> Unit) {
        val record = record(recordId) ?: return onReady(false)
        val owner = account ?: return onReady(false)
        if (preparingCorrection || record.ownerUid != owner.uid || record.workflow != WorkflowState.NeedsCorrection || record.sync != SyncState.Synced) return onReady(false)
        if (record.newerOnWeb) return onReady(false)
        preparingCorrection = true
        viewModelScope.launch {
            try {
                val submissionId = SubmissionId(record.id)
                // Reopen a correction already begun on this phone instead of starting over and losing it. Its
                // own revision ID is kept: it never replaces a draft another phone sent.
                suspend fun begun() = saveMutex.withLock {
                    draft?.let { drafts.saveDraft(it) }
                    drafts.loadDraft(owner.uid, submissionId)?.takeIf { it.isCorrection && it.revisionNo == record.revision + 1 }
                }
                // With no copy here (after a reinstall, on a second phone, or after it was removed), continue the
                // collector's own N+1 draft from the server so the visit never gains a second one. Offline, or when
                // the server cannot be reached in time, a new draft is started as before.
                val server = if (begun() == null && connection == ConnectionState.Online) {
                    withTimeoutOrNull(CORRECTION_LOOKUP_MS) {
                        runCatching { graph.sync.openCorrectionDraft(owner.uid, submissionId, record.revision + 1) }
                            .onFailure { if (it is CancellationException) throw it }.getOrNull()
                    }
                } else null
                if (account?.uid != owner.uid) return@launch onReady(false)
                val started = saveMutex.withLock {
                    drafts.loadDraft(owner.uid, submissionId)?.takeIf { it.isCorrection && it.revisionNo == record.revision + 1 }
                        ?: server?.let(record::correctionDraft)?.also { fromServer ->
                            drafts.saveDraft(fromServer)
                            // The phone's copy is the server's copy: nothing to send until the collector edits it.
                            drafts.putDelivery(owner.uid, DraftDelivery(fromServer.id, Delivery.Received, null, fromServer.lastSavedAt, fromServer.lastSavedAt, fromServer.siteId))
                        }
                        ?: record.toDraft(RevisionId.new(), record.revision + 1, correction = true).copy(baseRevision = record.revision).also { drafts.saveDraft(it) }
                }
                draft = started
                onReady(true)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                localStoreError = LOCAL_SAVE_FAILED
                onReady(false)
            } finally { preparingCorrection = false }
        }
    }

    fun resubmitCorrection(onComplete: (String?) -> Unit) = submit(onComplete)
    fun record(id: String?): ObservationRecord? = records.firstOrNull { it.id == id }

    /** Tries one visit again now, including one the server refused earlier. */
    fun retrySync(recordId: String) {
        val record = record(recordId) ?: return
        viewModelScope.launch { graph.sync.enqueue(record.ownerUid, SubmissionId(record.id), record.currentRevisionId, now = true) }
    }

    /** Puts a refused visit back into editing, after checking that the server really does not have it. */
    fun editRefused(recordId: String, onReady: () -> Unit) {
        val record = record(recordId) ?: return
        reopenError = null
        if (connection != ConnectionState.Online) { reopenError = "Reconnect first, so the app can check that the lab doesn't have this visit."; return }
        viewModelScope.launch {
            runCatching { saveMutex.withLock { draft?.let { drafts.saveDraft(it) }; graph.sync.reopen(record.ownerUid, SubmissionId(record.id)) } }
                .onSuccess { if (account?.uid == it.ownerUid) { draft = it; onReady() } }
                .onFailure { reopenError = it.message ?: "This visit could not be opened for editing. Try again." }
        }
    }

    private fun persistDraft(value: ObservationDraft) {
        viewModelScope.launch {
            saveMutex.withLock {
                val latest = draft
                if (latest?.submissionId == value.submissionId && latest.lastSavedAt > value.lastSavedAt) return@withLock
                runCatching { drafts.saveDraft(value) }.onSuccess { localStoreError = null }.onFailure { localStoreError = LOCAL_SAVE_FAILED }
            }
        }
    }

    private suspend fun loadAccount(value: AuthAccount) {
        recordUpdates?.cancel()
        remoteListener?.close()
        sitesLoading = true
        siteLoadError = null
        runCatching {
            draft = drafts.loadDraft(value.uid)
            records = observations.loadRecords(value.uid)
            sites = graph.sites.cached(value.uid)
        }.onFailure { localStoreError = "Saved visits could not be read on this phone. Nothing was deleted." }
        visitUpdates?.cancel()
        visitUpdates = viewModelScope.launch {
            launch { drafts.observeVisits(value.uid).collectLatest { if (account?.uid == value.uid) visits = it } }
            launch { drafts.observeDeliveries(value.uid).collectLatest { if (account?.uid == value.uid) deliveries = it } }
        }
        recordUpdates = viewModelScope.launch {
            graph.database.dao().observeRecords(value.uid).collectLatest {
                val loaded = observations.loadRecords(value.uid)
                if (account?.uid == value.uid) records = loaded
            }
        }
        listenForUpdates(value)
        // Nothing above waits for the network, so saved work and its status are on screen first.
        viewModelScope.launch { runCatching { graph.sync.resume(value.uid) } }
        loadSites(value.uid)
        ensureProfile(value)
    }

    private fun listenForUpdates(value: AuthAccount) {
        remoteListener?.close()
        Reminders.watchReturned(getApplication())
        remoteListener = graph.sync.observe(value.uid, onWeb = { id, number, state ->
            viewModelScope.launch {
                val local = drafts.loadDraft(value.uid, id) ?: return@launch
                if (local.revisionNo > number) return@launch
                val known = drafts.delivery(value.uid, id) ?: DraftDelivery(id.value, Delivery.OnPhone)
                if (known.state != Delivery.OnWeb || known.message != state.name) drafts.putDelivery(value.uid, known.copy(state = Delivery.OnWeb, message = state.name))
            }
        }, onLost = { remoteListener = null }) { remote ->
            viewModelScope.launch {
                val before = record(remote.submissionId.value)?.workflow
                observations.updateRemoteState(
                    value.uid, remote.submissionId, remote.workflow, SyncState.Synced,
                    remote.correctionReason, remote.validation, remote.flags, remote.revisionId,
                )
                // Seen here, so the background check does not say it again.
                if (remote.workflow == WorkflowState.NeedsCorrection) ReturnedVisits.markKnown(getApplication(), remote.submissionId.value, remote.revisionId.value)
                if (before != null && before != WorkflowState.NeedsCorrection && remote.workflow == WorkflowState.NeedsCorrection &&
                    observations.loadRecords(value.uid).any { it.id == remote.submissionId.value && it.workflow == WorkflowState.NeedsCorrection }) {
                    Reminders.returned(getApplication(), remote.submissionId)
                }
            }
        }
    }

    fun refreshSites() {
        val uid = account?.uid ?: return
        if (!sitesLoading) viewModelScope.launch { loadSites(uid) }
    }

    private suspend fun loadSites(uid: String) {
        sitesLoading = true
        val result = graph.sites.refresh(uid)
        if (account?.uid != uid) return
        result.onSuccess { sites = it; siteLoadError = null }
            .onFailure { siteLoadError = "Reconnect to refresh the site catalog." }
        sitesLoading = false
    }

    private fun clearVisibleAccountData() {
        recordUpdates?.cancel()
        remoteListener?.close()
        remoteListener = null
        stopDiscussion()
        stopProposals()
        proposals = emptyList()
        pendingProposal = null
        outgoingMessage = null
        initializedProfileUid = null
        profileStatus = ProfileStatus.Unknown
        profileMessage = null
        visitUpdates?.cancel()
        draftSend?.cancel()
        visits = emptyList()
        deliveries = emptyMap()
        siteChangeProblem = null
        reopenError = null
        draft = null
        records = emptyList()
        sites = emptyList()
        lastSubmittedId = null
        measurementFocusTarget = null
        sitesLoading = false
        siteLoadError = null
    }

    private fun refreshConnection() {
        val capabilities = connectivity.getNetworkCapabilities(connectivity.activeNetwork)
        val next = if (capabilities?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true) ConnectionState.Online else ConnectionState.Offline
        viewModelScope.launch(Dispatchers.Main) {
            val previous = connection
            connection = next
            if (next == ConnectionState.Online && previous != next) {
                resumeSending()
                refreshSites()
                account?.let { if (profileStatus == ProfileStatus.Failed) ensureProfile(it, force = true) }
            }
        }
    }

    override fun onCleared() {
        recordUpdates?.cancel()
        remoteListener?.close()
        discussionListener?.close()
        proposalListener?.close()
        connectivity.unregisterNetworkCallback(networkCallback)
        super.onCleared()
    }

    private companion object {
        const val ONBOARDING_KEY = "onboarding_complete"
        const val DRAFT_SEND_PAUSE_MS = 5_000L
        /** How long opening a correction waits for the server before starting a new draft. */
        const val CORRECTION_LOOKUP_MS = 10_000L
        const val LOCAL_SAVE_FAILED = "The last change could not be saved on this phone. Check free storage, then edit the visit again."
    }

    private fun Throwable.authMessage(): String = when ((this as? FirebaseAuthException)?.errorCode) {
        "ERROR_USER_DISABLED" -> "This account is disabled. Contact your watershed program administrator."
        "ERROR_INVALID_CREDENTIAL", "ERROR_WRONG_PASSWORD", "ERROR_USER_NOT_FOUND" -> "Email or password is incorrect."
        "ERROR_EMAIL_ALREADY_IN_USE", "ERROR_ACCOUNT_EXISTS_WITH_DIFFERENT_CREDENTIAL" -> "An account already uses this email. Sign in using its existing method, or reset your password."
        "ERROR_INVALID_EMAIL" -> "Enter a valid email address."
        "ERROR_WEAK_PASSWORD" -> "Choose a stronger password with at least 8 characters."
        "ERROR_TOO_MANY_REQUESTS" -> "Too many attempts. Wait a few minutes and try again."
        "ERROR_OPERATION_NOT_ALLOWED" -> "Email registration is not enabled. Contact your program administrator."
        "ERROR_NETWORK_REQUEST_FAILED" -> "A network connection is required for sign-in. Saved field records remain on this device."
        else -> "We couldn't complete the account request. Try again or contact your program administrator."
    }
}
