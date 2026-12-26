package org.watershed.pawatershedwatch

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
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.HelpOutline
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.ReportProblem
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.util.Locale

private enum class RecentFilter(val label: String) { All("All"), Attention("Needs attention"), OnDevice("On device") }

@Composable
fun RecentScreen(model: AppViewModel, onRecord: (String) -> Unit) {
    var search by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf(RecentFilter.All) }
    val webVisits = model.visits.filter { visit ->
        model.delivery(visit) == Delivery.OnWeb &&
            (filter == RecentFilter.All || (filter == RecentFilter.Attention && model.webWorkflow(visit.submissionId.value) == WorkflowState.NeedsCorrection)) &&
            (search.isBlank() || model.siteName(visit).contains(search, true))
    }
    val onWeb = model.visits.filter { model.delivery(it) == Delivery.OnWeb }.map { it.submissionId.value }.toSet()
    val visible = model.records.filter { record ->
        if (record.id in onWeb) return@filter false
        val filterMatch = when (filter) {
            RecentFilter.All -> true
            RecentFilter.Attention -> record.workflow == WorkflowState.NeedsCorrection || record.sync == SyncState.Failed
            RecentFilter.OnDevice -> record.sync != SyncState.Synced
        }
        val searchMatch = search.isBlank() || record.site.name.contains(search, true) || record.site.county.contains(search, true)
        filterMatch && searchMatch
    }
    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp).padding(top = 20.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        val context = LocalContext.current
        Text("Recent Observations", style = MaterialTheme.typography.headlineSmall)
        TextButton(onClick = { openCollector(context, COLLECTOR_WEB) }) { Text("All visits on the web") }
        OutlinedTextField(
            value = search,
            onValueChange = { search = it },
            modifier = Modifier.fillMaxWidth(),
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
            label = { Text("Search site or county") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RecentFilter.entries.forEach { option ->
                FilterChip(selected = filter == option, onClick = { filter = option }, label = { Text(option.label) })
            }
        }
        if (visible.isEmpty() && webVisits.isEmpty()) {
            if (model.records.isEmpty() && onWeb.isEmpty()) {
                StatusPanel("No submissions on this phone", "Open Collector to see visits completed on the web.", Water, Icons.Rounded.Search)
            } else {
                StatusPanel("No matching observations", "Check the search and filter.", Water, Icons.Rounded.Search)
            }
        } else {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                webVisits.forEach { visit ->
                    FieldSurface {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(model.siteName(visit), style = MaterialTheme.typography.titleLarge)
                            DeliveryStatus(model, visit.submissionId, Delivery.OnWeb)
                        }
                    }
                }
                visible.forEach { record -> RecordRow(record) { onRecord(record.id) } }
                Spacer(Modifier.height(80.dp))
            }
        }
    }
}

@Composable
private fun RecordRow(record: ObservationRecord, onClick: () -> Unit) {
    Surface(modifier = Modifier.fillMaxWidth().clickable(onClick = onClick), shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface) {
        Row(modifier = Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            Box(Modifier.size(42.dp).background(MaterialTheme.colorScheme.secondaryContainer, CircleShape), contentAlignment = Alignment.Center) {
                Text(record.revision.toString(), color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold)
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                Text(record.site.name, style = MaterialTheme.typography.titleMedium)
                Text("${formatDateTime(record.collectedAt)} · ${record.testType.label}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    WorkflowPill(record.workflow)
                    SyncPill(record.sync)
                }
            }
        }
    }
}

@Composable
fun ObservationDetailScreen(model: AppViewModel, recordId: String, onBack: () -> Unit, onEdit: () -> Unit, onCorrection: () -> Unit) {
    val record = model.record(recordId) ?: return
    Scaffold(
        topBar = { FieldTopBar("Observation Detail", onBack) },
        bottomBar = {
            if (record.workflow == WorkflowState.NeedsCorrection && record.sync == SyncState.Synced && !record.newerOnWeb) {
                Surface(shadowElevation = 10.dp) {
                    Column(modifier = Modifier.fillMaxWidth().padding(16.dp)) {
                        PrimaryAction(
                            if (model.preparingCorrection) "Checking for a started correction" else "Create Correction Revision",
                            onClick = { model.startCorrection(record.id) { ready -> if (ready) onCorrection() } },
                            enabled = !model.preparingCorrection,
                        )
                        Row(modifier = Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.Lock, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Revision ${record.revision} remains unchanged", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Text(record.site.name, style = MaterialTheme.typography.headlineMedium)
            Text("Revision ${record.revision} · ${formatDateTime(record.collectedAt)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                WorkflowPill(record.workflow)
                SyncPill(record.sync)
            }
            record.correctionReason?.takeIf { record.workflow == WorkflowState.NeedsCorrection }?.let {
                StatusPanel("Correction requested", it, Goldenrod, Icons.Rounded.ErrorOutline)
            }
            if (record.workflow == WorkflowState.Validating) {
                StatusPanel("Validation in progress", "The archive confirmed this revision. Automated scientific checks are running.", Water, Icons.Rounded.Schedule)
            }
            record.validation?.let { validation ->
                DetailSection("Validation") {
                    KeyValueRow("Errors", validation.errorCount.toString())
                    KeyValueRow("Warnings", validation.warningCount.toString())
                    KeyValueRow("Information", validation.infoCount.toString())
                    validation.overallQualityScore?.let { KeyValueRow("Data confidence score", String.format(Locale.US, "%.0f / 100", it)) }
                    record.validationFlags.forEach { flag ->
                        Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                            Text(flag.severity.replace('_', ' '), color = if (flag.severity == "ERROR") MaterialTheme.colorScheme.error else Goldenrod, style = MaterialTheme.typography.labelLarge)
                            Text(flag.message)
                        }
                    }
                }
            }
            if (record.newerOnWeb) {
                StatusPanel("A later revision is on the web", "The lab changed this visit after you sent it. The values below are the ones from this phone.", Water, Icons.Rounded.CloudDone)
                WebVisitButton(record)
            }
            UnsentPanel(model, record)
            if (record.sync == SyncState.Failed && !record.labEdited) {
                TextButton(onClick = { model.editRefused(record.id, onEdit) }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Edit visit") }
                model.reopenError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
            LabBottles(model, record.id)
            DiscussionSection(model, record)
            DetailSection("Measurements") {
                record.measurements.forEach { value ->
                    KeyValueRow(value.kind.title, displayMeasurement(value))
                    value.analysis?.let { KeyValueRow("${value.kind.title} analysis", analysisSummary(it)) }
                }
                if (record.measurements.isEmpty()) Text("No measurements entered", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            DetailSection("Visual inspection") {
                // Shows only what this revision recorded, under the labels of its own contract.
                listOf(
                    "Weather Conditions" to record.weatherCondition, "Water Color" to record.waterColor,
                    "Water Clarity" to record.waterClarity, "Flow Condition" to record.flowCondition,
                    "Precipitation" to record.precipitation, "Riparian Buffer" to record.riparianBuffer,
                    "Air temperature" to if (record.airTemperature.isBlank()) "" else "${record.airTemperature} ${(Units.byId(record.airTemperatureUnitId) ?: Units.Celsius).inlineSymbol}",
                ).filter { it.second.isNotBlank() }.forEach { (label, value) -> KeyValueRow(label, value) }
                if (listOf(record.weatherCondition, record.waterColor, record.waterClarity, record.flowCondition, record.precipitation).all(String::isBlank)) {
                    Text("Not recorded", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            DetailSection("Instruments/Methods") {
                KeyValueRow("Test type", record.testType.label)
                if (record.organization.isNotBlank()) KeyValueRow("Organization", record.organization)
                KeyValueRow("Method", record.method)
                if (record.instrument.isNotBlank()) KeyValueRow("Instrument or lab", record.instrument)
                if (record.testType in setOf(TestType.PennStateLab, TestType.ExternalLab, TestType.Mixed)) {
                    KeyValueRow("Lab results", if (record.labResultsPending) "Pending" else "Entered")
                    if (record.requestedAnalytes.isNotEmpty()) KeyValueRow("Requested analyses", record.requestedAnalytes.joinToString { it.title })
                }
            }
            DetailSection("Visit") {
                val position = if (record.latitude != null && record.longitude != null) {
                    String.format(Locale.US, "%.5f, %.5f%s", record.latitude, record.longitude, record.accuracyMeters?.let { " · " + accuracyText(PositionNote.source(record.notes), it) }.orEmpty())
                } else "Not captured"
                KeyValueRow("Position", position)
                KeyValueRow("Collected", formatDateTime(record.collectedAt))
                KeyValueRow("Collector", record.collector)
            }
            DetailSection("Notes") {
                KeyValueRow("Notes", record.notes.ifBlank { "None" })
            }
            DetailSection("Revision history") {
                record.revisions.asReversed().forEach { revision ->
                    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                        Icon(if (revision.number == record.revision) Icons.Rounded.CheckCircle else Icons.Rounded.History, contentDescription = null, tint = if (revision.number == record.revision) Fern else MaterialTheme.colorScheme.outline)
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Revision ${revision.number}${if (revision.number == record.revision) " · Current" else ""}", style = MaterialTheme.typography.titleMedium)
                            Text("${revision.state.label} · ${formatDateTime(revision.createdAt)}", color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(revision.note, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            Spacer(Modifier.height(120.dp))
        }
    }
}

private data class MessageStyle(val icon: ImageVector, val color: Color, val prominent: Boolean)

@Composable
private fun MessageKind.style(): MessageStyle = when (this) {
    MessageKind.CollectorComment -> MessageStyle(Icons.AutoMirrored.Rounded.Chat, Water, false)
    MessageKind.ReviewerQuestion -> MessageStyle(Icons.AutoMirrored.Rounded.HelpOutline, MaterialTheme.colorScheme.secondary, false)
    MessageKind.CorrectionRequest -> MessageStyle(Icons.Rounded.ReportProblem, Goldenrod, true)
    MessageKind.ReviewDecision -> MessageStyle(Icons.Rounded.Gavel, Fern, false)
}

/**
 * Live submission discussion (submissions/{id}/messages, ordered by created_at). Kinds are told
 * apart by icon and text label, not color alone; reviewer-only internal notes are never requested.
 */
@Composable
private fun DiscussionSection(model: AppViewModel, record: ObservationRecord) {
    LaunchedEffect(record.id, record.sync) { model.observeDiscussion(record.id) }
    DisposableEffect(record.id) { onDispose { model.stopDiscussion() } }
    var reply by rememberSaveable(record.id) { mutableStateOf("") }
    val revisionNumbers = remember(record.revisions) { record.revisions.mapNotNull { revision -> revision.id?.let { it to revision.number } }.toMap() }
    val available = record.sync == SyncState.Synced
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionHeading("Discussion", "Messages with reviewers about this submission")
        when {
            !available -> StatusPanel("Discussion opens after sync", "Messages become available once the archive confirms this record.", Water, Icons.Rounded.CloudOff)
            model.discussionLoading -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                Text("Loading discussion…", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            model.discussionError != null -> StatusPanel("Discussion unavailable", model.discussionError.orEmpty(), MaterialTheme.colorScheme.error, Icons.Rounded.ErrorOutline)
            model.discussion.isEmpty() -> StatusPanel("No messages yet", "Reviewer questions, correction requests and decisions will appear here.", Water, Icons.AutoMirrored.Rounded.Chat)
            else -> model.discussion.forEach { message ->
                val revisionLabel = when {
                    message.revisionId == record.currentRevisionId.value -> "Revision ${record.revision} (current)"
                    else -> revisionNumbers[message.revisionId]?.let { "Revision $it" } ?: "Earlier revision"
                }
                MessageRow(message, revisionLabel)
            }
        }
        if (available && model.discussionError == null) {
            val online = model.connection == ConnectionState.Online
            OutlinedTextField(
                value = reply,
                onValueChange = { if (it.length <= MESSAGE_MAX_CHARS) reply = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Reply to reviewers") },
                placeholder = { Text("Answer a question or explain a value") },
                minLines = 3,
                supportingText = { Text("${reply.length} / $MESSAGE_MAX_CHARS") },
                shape = RoundedCornerShape(16.dp),
            )
            model.messageError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (!online) Text("Reconnect to send a message. Your text stays here.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Button(
                onClick = { model.sendReply(record.id, reply) { reply = "" } },
                enabled = online && reply.isNotBlank() && !model.sendingMessage,
                modifier = Modifier.heightIn(min = 48.dp),
            ) {
                Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(if (model.sendingMessage) "Sending…" else "Send Reply")
            }
        }
    }
}

@Composable
private fun MessageRow(message: SubmissionMessage, revisionLabel: String) {
    val style = message.kind.style()
    val sent = message.createdAt?.let(::formatDateTime) ?: "Sending…"
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (style.prominent) Modifier.border(2.dp, style.color, RoundedCornerShape(18.dp)) else Modifier)
            .semantics(mergeDescendants = true) {
                contentDescription = "${message.kind.label} from ${message.senderName}, ${senderRoleLabel(message.senderRole)}, $revisionLabel, $sent. ${message.text}"
            },
        shape = RoundedCornerShape(18.dp),
        color = style.color.copy(alpha = if (style.prominent) .16f else .08f),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(style.icon, contentDescription = null, tint = style.color, modifier = Modifier.size(20.dp))
                Text(
                    message.kind.label,
                    color = style.color,
                    style = if (style.prominent) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelLarge,
                    fontWeight = if (style.prominent) FontWeight.Bold else null,
                )
            }
            Text(
                "${message.senderName} · ${senderRoleLabel(message.senderRole)} · $revisionLabel · $sent",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall,
            )
            Text(message.text, style = MaterialTheme.typography.bodyLarge)
            message.decision?.let { Text("Decision: ${it.replace('_', ' ').lowercase().replaceFirstChar(Char::uppercase)}", style = MaterialTheme.typography.labelLarge) }
        }
    }
}

@Composable
private fun DetailSection(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionHeading(title)
        FieldSurface { Column { content() } }
    }
}

@Composable
fun CorrectionRevisionScreen(model: AppViewModel, recordId: String, onBack: () -> Unit, onResubmitted: (String) -> Unit) {
    val draft = model.draft ?: return
    val source = model.record(recordId) ?: return
    var confirm by remember { mutableStateOf(false) }
    val canSubmit = model.reviewIssues().isEmpty()
    val correctionKinds = remember(source.measurements) { source.measurements.map(MeasurementValue::kind) }
    val correctionFocus = rememberMeasurementFocusChain(correctionKinds)
    Scaffold(
        topBar = { FieldTopBar("Correction Revision", onBack) },
        bottomBar = {
            Surface(shadowElevation = 10.dp) {
                Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryAction("Resubmit Revision ${source.revision + 1}", enabled = canSubmit, onClick = { confirm = true })
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Lock, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Revision ${source.revision} retained", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            ScreenIntro("Revision ${source.revision + 1}", "Correct the scientific record", "This creates a new revision based on Revision ${source.revision}; the submitted source is never overwritten.")
            draft.correctionReason?.let { StatusPanel("Correction request", it, Goldenrod, Icons.Rounded.ErrorOutline) }
            DetailSection("Original value retained") {
                source.measurements.firstOrNull { it.kind == MeasurementKind.DissolvedOxygen }?.let {
                    KeyValueRow("Revision ${source.revision} · Dissolved Oxygen", displayMeasurement(it))
                }
            }
            SectionHeading("Corrected measurements", "Edit only what the source check confirms")
            source.measurements.forEachIndexed { index, original ->
                MeasurementEntry(
                    draft = draft,
                    kind = original.kind,
                    required = original.kind in draft.requiredMeasurements,
                    focusRequester = correctionFocus[original.kind],
                    nextFocusRequester = correctionKinds.getOrNull(index + 1)?.let(correctionFocus::get),
                    onValueChange = { model.setMeasurement(original.kind, it) },
                    onUnitChange = { unit, clear -> model.changeUnit(original.kind, unit, clear) },
                )
                if (original.kind.needsAnalysisProvenance && draft.values[original.kind].orEmpty().isNotBlank()) {
                    AnalysisProvenanceFields(draft, original.kind) { change -> model.updateAnalysis(original.kind, change) }
                }
            }
            OutlinedTextField(
                value = draft.revisionNote,
                onValueChange = { value -> model.updateDraft { it.copy(revisionNote = value) } },
                modifier = Modifier.fillMaxWidth(),
                label = { FieldLabel("Source-check note", required = true) },
                placeholder = { Text("What changed, and what source did you verify?") },
                minLines = 4,
                isError = draft.revisionNote.isBlank(),
                supportingText = { if (draft.revisionNote.isBlank()) Text("Explain the correction before resubmitting.") },
                shape = RoundedCornerShape(16.dp),
            )
            Spacer(Modifier.height(120.dp))
        }
    }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Resubmit Revision ${source.revision + 1}?") },
            text = { Text("Revision ${source.revision} remains in the record history. The new revision will have its own workflow and sync status.") },
            confirmButton = {
                TextButton(onClick = {
                    confirm = false
                    model.resubmitCorrection { id -> id?.let(onResubmitted) }
                }) { Text("Resubmit") }
            },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Keep Editing") } },
        )
    }
}

/** Why a submitted visit has not been received, and what to do about it. */
@Composable
private fun UnsentPanel(model: AppViewModel, record: ObservationRecord) {
    if (record.sync != SyncState.Failed && record.sync != SyncState.Waiting) return
    val stopped = record.sync == SyncState.Failed
    StatusPanel(
        record.sync.label,
        record.syncMessage ?: if (stopped) SyncText.REFUSED else "It is safe on this phone and sends by itself when there is a connection.",
        if (stopped) MaterialTheme.colorScheme.error else Goldenrod,
        if (stopped) Icons.Rounded.ErrorOutline else Icons.Rounded.Schedule,
    )
    if (record.labEdited) WebVisitButton(record)
    else PrimaryAction(if (stopped) "Try Again" else "Send Now", onClick = { model.retrySync(record.id) }, icon = Icons.Rounded.Refresh, enabled = model.connection == ConnectionState.Online)
    if (!stopped) ReminderOffer(onEnabled = model::resumeSending)
}

@Composable
private fun WebVisitButton(record: ObservationRecord) {
    val context = LocalContext.current
    TextButton(onClick = { openCollector(context, collectorLink(SubmissionId(record.id)) ?: COLLECTOR_WEB) }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Open on the web") }
}

@Composable
fun SubmissionStatusScreen(model: AppViewModel, recordId: String, onHome: () -> Unit, onDetail: () -> Unit) {
    val record = model.record(recordId) ?: return
    val (title, body) = when (record.sync) {
        SyncState.Synced -> "Received" to "The server has this revision. Automated checks run next."
        SyncState.Syncing -> "Sending" to "The server has not confirmed it yet. You can leave this screen."
        SyncState.Waiting, SyncState.SavedLocally -> "Saved on This Phone" to "It sends by itself when there is a connection. You can close the app."
        SyncState.Failed -> "Needs Attention" to "Your copy is safe on this phone."
    }
    val icon = when (record.sync) {
        SyncState.Synced -> Icons.Rounded.CloudDone
        SyncState.Syncing -> Icons.Rounded.Sync
        SyncState.Waiting, SyncState.SavedLocally -> Icons.Rounded.Schedule
        SyncState.Failed -> Icons.Rounded.CloudOff
    }
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Box(Modifier.size(88.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape), contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(44.dp))
        }
        Text(title, style = MaterialTheme.typography.headlineMedium)
        Text(body, color = MaterialTheme.colorScheme.onSurfaceVariant)
        FieldSurface {
            Column {
                KeyValueRow("Sampling site", record.site.name)
                KeyValueRow("Record state", record.workflow.label)
                KeyValueRow("Revision", record.revision.toString())
                KeyValueRow("Saved on device", "Confirmed")
                KeyValueRow("Server", if (record.sync == SyncState.Synced) "Confirmed" else "Not confirmed")
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            WorkflowPill(record.workflow)
            SyncPill(record.sync)
        }
        UnsentPanel(model, record)
        PrimaryAction("View Observation", onClick = onDetail)
        TextButton(onClick = onHome) { Text("Return Home") }
    }
}
