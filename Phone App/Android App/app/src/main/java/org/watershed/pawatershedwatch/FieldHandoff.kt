package org.watershed.pawatershedwatch

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri

internal fun openCollector(context: Context, url: String, share: Boolean = false) {
    val intent = if (share) Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, url)
    }, "Share visit link") else Intent(Intent.ACTION_VIEW, url.toUri())
    try {
        context.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(context, "Lab members can open it on a computer at watershedwatch.app/collect.", Toast.LENGTH_LONG).show()
    }
}

/** Unsubmitted visits on this phone. Each one says where it is and can be opened or removed. */
@Composable
internal fun SavedVisits(model: AppViewModel, onOpen: (SubmissionId) -> Unit) {
    val visits = model.visits
    if (visits.isEmpty()) return
    var removing by remember { mutableStateOf<SavedVisit?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionHeading("Visits on this phone", trailing = "${visits.size}")
        visits.forEach { visit ->
            val state = model.delivery(visit)
            FieldSurface {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(model.siteName(visit), style = MaterialTheme.typography.titleLarge)
                    Text(
                        listOfNotNull(formatDateTime(visit.collectedAt), "Correction".takeIf { visit.isCorrection }, "No position yet".takeIf { !visit.hasPosition }).joinToString(" · "),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (visit.fieldCollected || state == Delivery.OnWeb) DeliveryStatus(model, visit.submissionId, state)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (state != Delivery.OnWeb) TextButton(onClick = { onOpen(visit.submissionId) }, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text("Resume · Step ${visit.currentStep} of 6")
                        }
                        TextButton(onClick = { removing = visit }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Remove") }
                    }
                }
            }
        }
        if (visits.any { model.delivery(it) == Delivery.Waiting }) ReminderOffer(onEnabled = model::resumeSending)
    }
    removing?.let { visit ->
        val online = model.delivery(visit) == Delivery.Received || model.delivery(visit) == Delivery.OnWeb
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text("Remove this visit?") },
            text = {
                Text(if (online) "This removes the copy on your phone. The visit stays in Collector."
                else "This visit has not been sent. Removing it deletes the only copy, and that can't be undone.")
            },
            confirmButton = { TextButton(onClick = { removing = null; model.deleteVisit(visit.submissionId) }) { Text(if (online) "Remove from Phone" else "Delete Visit") } },
            dismissButton = { TextButton(onClick = { removing = null }) { Text("Keep") } },
        )
    }
}

/** One visit's delivery state in words, with the action that fits it. */
@Composable
internal fun DeliveryStatus(model: AppViewModel, id: SubmissionId, state: Delivery) {
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        when (state) {
            Delivery.Received, Delivery.OnWeb -> {
                val link = collectorLink(id)
                val review = model.webWorkflow(id.value)
                if (state == Delivery.OnWeb && review != WorkflowState.Draft) WorkflowPill(review)
                else Text(if (state == Delivery.Received) "Received" else "Continued on the web",
                    style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                Text(if (state == Delivery.Received)
                    "It's ready on the web for the lab. Once someone saves it there, it is finished there."
                else "The lab is working on this visit on the web, so this phone won't change it. Your copy stays here to read.",
                    style = MaterialTheme.typography.bodyMedium)
                LabBottles(model, id.value)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    TextButton(onClick = { openCollector(context, link ?: COLLECTOR_WEB) }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(if (link == null) "Open Collector" else "Open on the web")
                    }
                    if (link != null) TextButton(onClick = { openCollector(context, link, share = true) }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Share link") }
                }
            }
            Delivery.Sending -> Text("Sending…")
            Delivery.Waiting -> {
                Text("Waiting for connection", style = MaterialTheme.typography.titleMedium, color = Goldenrod)
                Text(model.deliveryMessage(id.value) ?: "It sends by itself when there is a connection.", style = MaterialTheme.typography.bodyMedium)
            }
            Delivery.Attention -> {
                Text("Needs attention", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.error)
                Text(model.deliveryMessage(id.value) ?: SyncText.REFUSED, style = MaterialTheme.typography.bodyMedium)
            }
            Delivery.OnPhone -> Text(model.deliveryMessage(id.value) ?: "On this phone. It sends a few seconds after your last change.", style = MaterialTheme.typography.bodyMedium)
        }
        if (model.draft?.submissionId == id && model.connection == ConnectionState.Online && state in setOf(Delivery.OnPhone, Delivery.Waiting, Delivery.Attention)) {
            TextButton(onClick = model::synchronizeFieldDraft, modifier = Modifier.heightIn(min = 48.dp)) { Text("Send now") }
        }
    }
}
