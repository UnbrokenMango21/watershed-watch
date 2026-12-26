package org.watershed.pawatershedwatch

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.HelpOutline
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.EditLocationAlt
import androidx.compose.material.icons.automirrored.rounded.FactCheck
import androidx.compose.material.icons.rounded.MarkEmailRead
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.Cached
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.WaterDrop
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

/**
 * One concise first-run page (supervisor feedback): the six steps of a record, then Get Started.
 * Shown once; Account → How the app works reopens it.
 */
@Composable
fun OnboardingScreen(revisit: Boolean, onDone: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp),
    ) {
        Column(
            modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = 24.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            BrandMark(modifier = Modifier.size(64.dp))
            Text("Watershed Watch", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() })
            Text(
                "Monitor local water quality and support Penn State watershed research. Every record follows the same path:",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyLarge,
            )
            FieldSurface {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    OnboardingStep(1, Icons.Rounded.LocationOn, "Choose a site", "Select your monitoring site. The phone records the sampling time and position.")
                    OnboardingStep(2, Icons.Rounded.Visibility, "Collect field observations", "Record weather, water clarity, flow and precipitation. Unknown is an honest answer.")
                    OnboardingStep(3, Icons.Rounded.WaterDrop, "Record measurements and notes", "Every number is optional. Leave a value blank if it was not measured; it is never stored as zero.")
                    OnboardingStep(4, Icons.Rounded.Science, "Complete lab analysis if needed", "Save the field collection, then reopen the same record to enter laboratory results with their method and analysis time.")
                    OnboardingStep(5, Icons.AutoMirrored.Rounded.FactCheck, "Submit for review", "Review the record and submit it yourself. Nothing is submitted automatically.")
                    OnboardingStep(6, Icons.AutoMirrored.Rounded.Chat, "Respond to corrections", "If a reviewer asks for a correction, reply or create a new revision. Earlier revisions stay unchanged.")
                }
            }
        }
        PrimaryAction(if (revisit) "Done" else "Get Started", onClick = onDone, modifier = Modifier.padding(vertical = 12.dp))
    }
}

@Composable
private fun OnboardingStep(number: Int, icon: ImageVector, title: String, detail: String) {
    Row(
        modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = "Step $number. $title. $detail" },
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(Modifier.size(44.dp).background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        }
        Column(modifier = Modifier.weight(1f).clearAndSetSemantics { }, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("$number. $title", style = MaterialTheme.typography.titleMedium)
            Text(detail, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

/** Account setup state (verification, missing name, server profile) with the action that resolves it. */
@Composable
fun ProfileStatusPanel(model: AppViewModel, onOpenAccount: (() -> Unit)? = null) {
    val message = model.profileMessage
    when (model.profileStatus) {
        ProfileStatus.NeedsVerification -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            StatusPanel("Confirm your email", message ?: "Confirm your email so an administrator can give you shared lab access.", Goldenrod, Icons.Rounded.MarkEmailRead)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = model::checkVerification, enabled = !model.profileBusy, modifier = Modifier.heightIn(min = 48.dp)) { Text("I've Verified") }
                TextButton(onClick = model::resendVerification, enabled = !model.profileBusy, modifier = Modifier.heightIn(min = 48.dp)) { Text("Resend Email") }
            }
        }
        ProfileStatus.NeedsName -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            StatusPanel("Add your full name", message ?: "Add your full name in Account.", Goldenrod, Icons.Rounded.Person)
            onOpenAccount?.let { TextButton(onClick = it, modifier = Modifier.heightIn(min = 48.dp)) { Text("Open Account") } }
        }
        ProfileStatus.Failed -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            StatusPanel("Account setup not finished", message ?: "Your account profile could not be set up.", MaterialTheme.colorScheme.error, Icons.Rounded.ErrorOutline)
            TextButton(onClick = model::retryProfile, modifier = Modifier.heightIn(min = 48.dp)) {
                Icon(Icons.Rounded.Refresh, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Try Again")
            }
        }
        ProfileStatus.Initializing -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
            Text("Setting up your account profile…", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ProfileStatus.Ready, ProfileStatus.Unknown -> Unit
    }
}

@Composable
fun SignInScreen(model: AppViewModel) {
    val focus = LocalFocusManager.current
    val passwordFocus = remember { FocusRequester() }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .verticalScroll(rememberScrollState())
            .imePadding()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        BrandMark()
        Spacer(Modifier.height(24.dp))
        Text("Watershed Watch", style = MaterialTheme.typography.displaySmall)
        Text(
            "Field observations for Pennsylvania watersheds",
            modifier = Modifier.padding(top = 8.dp, bottom = 32.dp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyLarge,
        )
        // A real selection control: the old pair disabled the selected button, which made it look unavailable.
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            SegmentedButton(
                selected = !model.creatingAccount,
                onClick = { model.selectAccountCreation(false) },
                shape = SegmentedButtonDefaults.itemShape(index = 0, count = 2),
            ) { Text("Sign In") }
            SegmentedButton(
                selected = model.creatingAccount,
                onClick = { model.selectAccountCreation(true) },
                shape = SegmentedButtonDefaults.itemShape(index = 1, count = 2),
            ) { Text("Create Account") }
        }
        Spacer(Modifier.height(16.dp))
        if (model.creatingAccount) {
            OutlinedTextField(
                value = model.fullName,
                onValueChange = { model.fullName = it },
                label = { Text("Full name") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                shape = RoundedCornerShape(16.dp),
            )
            Spacer(Modifier.height(14.dp))
        }
        OutlinedTextField(
            value = model.email,
            onValueChange = { model.email = it },
            label = { Text("Email") },
            leadingIcon = { Icon(Icons.Rounded.Person, contentDescription = null) },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            keyboardActions = KeyboardActions(onNext = { passwordFocus.requestFocus() }),
            shape = RoundedCornerShape(16.dp),
        )
        Spacer(Modifier.height(14.dp))
        OutlinedTextField(
            value = model.password,
            onValueChange = { model.password = it },
            label = { Text("Password") },
            leadingIcon = { Icon(Icons.Rounded.Lock, contentDescription = null) },
            modifier = Modifier.fillMaxWidth().focusRequester(passwordFocus),
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = {
                focus.clearFocus()
                if (model.creatingAccount) model.createAccount() else model.signIn()
            }),
            shape = RoundedCornerShape(16.dp),
        )
        model.authError?.let {
            StatusPanel("Authentication error", it, MaterialTheme.colorScheme.error, Icons.Rounded.ErrorOutline)
            Spacer(Modifier.height(14.dp))
        }
        model.authNotice?.let { StatusPanel("Account", it, Fern, Icons.Rounded.Check) }
        Spacer(Modifier.height(22.dp))
        PrimaryAction(if (model.creatingAccount) "Create Account" else "Sign In", onClick = {
            focus.clearFocus()
            if (model.creatingAccount) model.createAccount() else model.signIn()
        })
        if (!model.creatingAccount) {
            TextButton(onClick = { focus.clearFocus(); model.sendPasswordReset() }, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("Forgot Password?")
            }
        } else {
            Text("Your account starts as a collector. Supervisor access requires separate administrator approval.", modifier = Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodyMedium)
        }
        Text(
            "Your unfinished field work remains on this device until it can sync.",
            modifier = Modifier.padding(top = 18.dp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
fun HomeScreen(
    model: AppViewModel,
    onStart: () -> Unit,
    onResume: (SubmissionId) -> Unit,
    onRecord: (String) -> Unit,
    onOpenAccount: () -> Unit = {},
) {
    val attention = model.records.filter { it.sync == SyncState.Failed || it.sync == SyncState.Waiting || it.workflow == WorkflowState.NeedsCorrection }
    val updateNeeded by produceState(false) { value = !model.usingEmulators && AppVersionGate.check() }
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Row(modifier = Modifier.padding(top = 22.dp), verticalAlignment = Alignment.CenterVertically) {
            BrandMark(modifier = Modifier.size(42.dp))
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text("Watershed Watch", style = MaterialTheme.typography.titleLarge)
                Text(
                    when (model.connection) {
                        ConnectionState.Online -> "Ready for field work"
                        ConnectionState.Offline -> "Offline · cached field data"
                        ConnectionState.ServerUnavailable -> "Archive unavailable · local work continues"
                    },
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        if (updateNeeded) {
            StatusPanel(
                "Update Watershed Watch",
                "This version is too old for the lab's server, so some changes may be refused. Your visits are safe on this phone. Update the app in Google Play. Do not delete it first.",
                MaterialTheme.colorScheme.error,
                Icons.Rounded.CloudOff,
            )
        }
        ProfileStatusPanel(model, onOpenAccount)
        model.authNotice?.let { StatusPanel("Account", it, Fern, Icons.Rounded.Check) }

        Surface(
            modifier = Modifier.fillMaxWidth().clickable(onClick = onStart),
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.primary,
        ) {
            Column(modifier = Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(46.dp).background(Color.White.copy(alpha = .15f), CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Rounded.WaterDrop, contentDescription = null, tint = Color.White)
                }
                Text("Start New Observation", color = Color.White, style = MaterialTheme.typography.headlineMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Begin with a sampling site", color = Color.White.copy(alpha = .84f), modifier = Modifier.weight(1f))
                    Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = null, tint = Color.White)
                }
            }
        }

        model.localStoreError?.let { StatusPanel("Check this phone", it, MaterialTheme.colorScheme.error, Icons.Rounded.CloudOff) }
        SavedVisits(model, onResume)

        if (attention.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SectionHeading("Needs attention", trailing = "${attention.size}")
                attention.take(2).forEach { record -> ObservationHomeRow(record) { onRecord(record.id) } }
            }
        }

        if (model.records.isNotEmpty() || model.visits.isEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SectionHeading("Recent submissions")
                if (model.records.isEmpty()) {
                    Text(
                        "Visits submitted from this phone appear here with their review status.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                model.records.take(2).forEach { record -> ObservationHomeRow(record) { onRecord(record.id) } }
            }
        }
    }
}

@Composable
private fun ObservationHomeRow(record: ObservationRecord, onClick: () -> Unit) {
    Surface(modifier = Modifier.fillMaxWidth().clickable(onClick = onClick), shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Text(record.site.name, style = MaterialTheme.typography.titleMedium)
            Text(formatDateTime(record.collectedAt), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                WorkflowPill(record.workflow)
                SyncPill(record.sync)
            }
        }
    }
}

@Composable
fun SelectSiteScreen(model: AppViewModel, onBack: () -> Unit, onProposals: () -> Unit = {}, onNext: () -> Unit) {
    var search by rememberSaveable { mutableStateOf("") }
    val focus = LocalFocusManager.current
    val request = if (model.sites.isNotEmpty()) rememberLocationRequest(autoStart = true, refreshOnResume = true) else null
    val here = request?.result?.location
    val available = remember(model.sites, model.connection) {
        model.sites.filter { model.connection != ConnectionState.Offline || it.cached }
    }
    val visible = remember(available, search, here) { rankSites(available, search, here) }
    // Use the fix to suggest a site only. The visit records a separate sampling position.
    LaunchedEffect(here, available) {
        if (here != null && search.isBlank() && model.draft?.siteId == null) {
            siteToPreselect(available, here.latitude, here.longitude, here.accuracy)?.let(model::selectSite)
        }
    }
    Scaffold(
        topBar = { FieldTopBar("Select Site", onBack) },
        bottomBar = {
            val chosen = model.selectedSite() != null
            WorkflowFooter(1, if (chosen) "Visit Details" else "Choose Site Later", onNext = { model.setStep(2); onNext() })
        },
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            FieldLabel("Choose one sampling site", required = true, style = MaterialTheme.typography.titleMedium)
            if (model.selectedSite() == null) Text("Not sure yet? Start the visit now and choose the site before you send it.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            model.siteChangeProblem?.let { StatusPanel("Site not changed", it, MaterialTheme.colorScheme.error, Icons.Rounded.LocationOn) }
            TextButton(onClick = onProposals, modifier = Modifier.heightIn(min = 48.dp)) {
                Icon(Icons.Rounded.EditLocationAlt, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Propose a new site or a coordinate correction")
            }
            if (model.connection == ConnectionState.Offline && model.sites.isNotEmpty()) {
                StatusPanel("Cached sites", "You can keep working. Site details were saved on this phone.", Goldenrod, Icons.Rounded.Cached)
            }
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                modifier = Modifier.fillMaxWidth(),
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                label = { Text("Search sites, counties, watersheds") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
            )
            when {
                model.sitesLoading && visible.isEmpty() -> Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                model.sites.isEmpty() && (model.siteLoadError != null || model.connection == ConnectionState.Offline) -> {
                    StatusPanel("Site catalog unavailable", "Reconnect to load the approved sites for your account.", Water, Icons.Rounded.CloudOff)
                    TextButton(onClick = model::refreshSites) { Text("Retry catalog") }
                }
                model.sites.isEmpty() -> StatusPanel("No active sampling sites", "Contact your program coordinator for an approved sampling site.", Water, Icons.Rounded.LocationOn)
                visible.isEmpty() -> StatusPanel("No matching sites", "Try another name, code, county or watershed.", Water, Icons.Rounded.Search)
                else -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (request != null && here == null) {
                        val status = request.result.status
                        if (status == LocationStatus.Searching) Text("Finding nearby sites…")
                        else if (status != LocationStatus.Idle) {
                            Text(status.title + ". Choose a site from the list or try location again.")
                            if (status == LocationStatus.Denied || status == LocationStatus.Disabled) {
                                TextButton(onClick = request.settings) { Text("Location settings") }
                            } else TextButton(onClick = request.retry) { Text("Retry location") }
                        }
                    }
                    visible.forEach { row ->
                        SiteRow(row, selected = model.draft?.siteId == row.site.id) {
                            focus.clearFocus()
                            model.selectSite(row.site)
                        }
                    }
                    Spacer(Modifier.height(128.dp))
                }
            }
        }
    }
}

@Composable
private fun SiteRow(row: RankedSite, selected: Boolean, onClick: () -> Unit) {
    val site = row.site
    Surface(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick),
        shape = RoundedCornerShape(18.dp),
        color = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
    ) {
        Row(modifier = Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            Box(Modifier.size(38.dp).background(MaterialTheme.colorScheme.secondaryContainer, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.LocationOn, contentDescription = null, tint = MaterialTheme.colorScheme.secondary)
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(site.name, style = MaterialTheme.typography.titleMedium)
                // Only show the parts the catalog actually provides; never an orphan separator or blank line.
                val distance = row.meters?.let { distanceText(it.toDouble()) }
                listOfNotNull(if (row.nearest) "Nearest" else null, site.county, distance).filter(String::isNotBlank).joinToString(" · ").takeIf(String::isNotEmpty)?.let {
                    Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (site.watershed.isNotBlank()) {
                    Text(site.watershed, color = MaterialTheme.colorScheme.secondary, style = MaterialTheme.typography.labelLarge)
                }
                if (site.cached) Text("Available offline", color = Fern, style = MaterialTheme.typography.labelLarge)
            }
            if (selected) Icon(Icons.Rounded.Check, contentDescription = "Selected", tint = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
fun AccountScreen(model: AppViewModel, onProposals: () -> Unit = {}) {
    val context = LocalContext.current
    var editingName by rememberSaveable { mutableStateOf(false) }
    var nameDraft by rememberSaveable { mutableStateOf("") }
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        ScreenIntro("Account", model.signedInName, "Watershed Watch field account")
        ProfileStatusPanel(model)
        SectionHeading("Your name", "Shown to reviewers with your submissions and messages")
        FieldSurface {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (editingName) {
                    OutlinedTextField(
                        value = nameDraft,
                        onValueChange = { if (it.length <= 80) nameDraft = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { FieldLabel("Full name", required = true) },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { model.saveProfileName(nameDraft) { saved -> if (saved) editingName = false } },
                            enabled = !model.profileBusy && nameDraft.isNotBlank(),
                            modifier = Modifier.heightIn(min = 48.dp),
                        ) { Text(if (model.profileBusy) "Saving…" else "Save Name") }
                        TextButton(onClick = { editingName = false }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Cancel") }
                    }
                    if (model.profileStatus != ProfileStatus.NeedsVerification) model.profileMessage?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                } else {
                    KeyValueRow("Full name", model.profileName ?: "Not set")
                    TextButton(
                        onClick = { nameDraft = model.profileName.orEmpty(); editingName = true },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) { Text(if (model.profileName == null) "Add Full Name" else "Change Name") }
                }
            }
        }
        FieldSurface {
            Column {
                KeyValueRow("Signed in as", model.signedInEmail)
                KeyValueRow("Local field work", "${model.records.count { it.sync != SyncState.Synced } + model.visits.size} on this phone")
                if (model.visits.isNotEmpty() || model.records.any { it.sync != SyncState.Synced }) Text(
                    "If you sign out, they stay here and send after you sign in again.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(onClick = model::sendPasswordReset, enabled = !model.authWorking, modifier = Modifier.heightIn(min = 48.dp)) { Text("Send Password Reset Email") }
                model.authNotice?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                model.authError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                TextButton(onClick = model::signOut, enabled = !model.authWorking) {
                    Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Sign Out")
                }
                var confirmDelete by remember { mutableStateOf(false) }
                TextButton(
                    onClick = { confirmDelete = true },
                    enabled = !model.authWorking && !model.deletingAccount,
                    modifier = Modifier.heightIn(min = 48.dp),
                ) { Text(if (model.deletingAccount) "Deleting account…" else "Delete Account", color = MaterialTheme.colorScheme.error) }
                Text(
                    "Deletes your sign-in, profile and unsent drafts. Observations you already submitted stay in the research record, shown as \"Former volunteer\".",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (confirmDelete) {
                    AlertDialog(
                        onDismissRequest = { confirmDelete = false },
                        title = { Text("Delete your account?") },
                        text = { Text("This can't be undone. Your sign-in, profile and unsent drafts are removed. Submitted observations stay in the research record without your name.") },
                        confirmButton = { TextButton(onClick = { confirmDelete = false; model.deleteAccount() }) { Text("Delete Account", color = MaterialTheme.colorScheme.error) } },
                        dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
                    )
                }
            }
        }
        SectionHeading("Connection", "Workflow state stays separate from sync state")
        StatusPanel(
            model.connection.label,
            if (model.connection == ConnectionState.Online) "New submissions can sync when the archive is available."
            else "Cached sites and unfinished field work remain available on this phone.",
            if (model.connection == ConnectionState.Online) Fern else Goldenrod,
            if (model.connection == ConnectionState.Online) Icons.Rounded.Check else Icons.Rounded.CloudOff,
        )
        SectionHeading("Device access")
        FieldSurface {
            Column {
                KeyValueRow("Location", "Requested when capturing a sampling position")
                TextButton(onClick = { openAppSettings(context) }) {
                    Icon(Icons.Rounded.Settings, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Open App Settings")
                }
            }
        }
        SectionHeading("Sites and help")
        FieldSurface {
            Column {
                TextButton(onClick = onProposals, modifier = Modifier.heightIn(min = 48.dp)) {
                    Icon(Icons.Rounded.EditLocationAlt, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("My coordinate proposals")
                }
                TextButton(onClick = { openCollector(context, COLLECTOR_WEB) }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Collector on the web")
                }
                TextButton(onClick = model::reopenOnboarding, modifier = Modifier.heightIn(min = 48.dp)) {
                    Icon(Icons.AutoMirrored.Rounded.HelpOutline, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("How the app works")
                }
            }
        }
        Text("Watershed Watch · Native field application", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
