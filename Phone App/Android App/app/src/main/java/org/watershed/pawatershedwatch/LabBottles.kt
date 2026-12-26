package org.watershed.pawatershedwatch

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** One bottle from this visit, as the lab last recorded it. It carries no result. */
data class LabBottle(val label: String, val status: String, val receivedAt: Long? = null) {
    /** Where it is, in words. A status this version does not know says nothing about the bottle. */
    val place: String
        get() = when (status) {
            "EXPECTED" -> "Not at the lab yet"
            "RECEIVED" -> "Received by the lab"
            "IN_ANALYSIS" -> "Being analyzed"
            "DONE" -> "Analysis finished"
            "CANCELLED" -> "Not being analyzed"
            else -> "At the lab"
        }
    val line: String
        get() = listOfNotNull(place, receivedAt?.takeIf { status != "EXPECTED" }?.let { "arrived ${formatDateTime(it)}" }).joinToString(" · ")
}

/** Where the bottles from one visit are. Shows nothing for a visit without any, which is most of them. */
@Composable
internal fun LabBottles(model: AppViewModel, submissionId: String) {
    var bottles by remember(submissionId) { mutableStateOf(emptyList<LabBottle>()) }
    DisposableEffect(submissionId) {
        val listener = model.observeBottles(submissionId) { bottles = it }
        onDispose { listener.close() }
    }
    if (bottles.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Lab samples", style = MaterialTheme.typography.titleMedium)
        bottles.forEach { bottle ->
            Column(Modifier.semantics(mergeDescendants = true) { }) {
                Text(bottle.label, style = MaterialTheme.typography.bodyMedium)
                Text(bottle.line, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
