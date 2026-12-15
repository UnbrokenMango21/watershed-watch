package org.watershed.pawatershedwatch

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
        Toast.makeText(context, "Sign in at watershedwatch.app/collect on your computer.", Toast.LENGTH_LONG).show()
    }
}

@Composable
internal fun FieldHandoffActions(model: AppViewModel, draft: ObservationDraft) {
    val context = LocalContext.current
    val phase = model.fieldHandoff
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        when (phase) {
            FieldHandoff.Ready, FieldHandoff.OnWeb -> {
                val link = collectorLink(draft.submissionId)
                if (phase == FieldHandoff.OnWeb && model.webWorkflow != WorkflowState.Draft) {
                    WorkflowPill(model.webWorkflow)
                } else {
                    Text(if (phase == FieldHandoff.Ready) "Ready on the web" else "Continue on the web",
                        style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                }
                Text(if (phase == FieldHandoff.Ready)
                    "On your computer, sign in at watershedwatch.app/collect. After the first web save, finish editing there."
                else "This copy is read-only. Open the visit on the web for the latest details.",
                    style = MaterialTheme.typography.bodyMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    TextButton(onClick = { openCollector(context, link ?: COLLECTOR_WEB) }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(if (link == null) "Open Collector" else "Open visit")
                    }
                    if (link != null) {
                        TextButton(onClick = { openCollector(context, link, share = true) }, modifier = Modifier.heightIn(min = 48.dp)) {
                            Text("Share link")
                        }
                    }
                }
            }
            FieldHandoff.Sending -> Text("Syncing fieldwork…")
            FieldHandoff.Failed, FieldHandoff.Local -> {
                if (model.connection == ConnectionState.Online) {
                    Text(if (phase == FieldHandoff.Failed)
                        "Sync failed. Check your visit details and connection, then try again."
                    else "Sync your latest changes before opening this visit on a computer.")
                    TextButton(onClick = model::synchronizeFieldDraft, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Sync fieldwork")
                    }
                } else Text("Saved on this phone. Reconnect to sync before switching devices.")
            }
        }
    }
}
