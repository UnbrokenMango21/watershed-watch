package org.watershed.pawatershedwatch

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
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
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException

/**
 * Notifications made on this phone only; there is no push service. They start when the collector turns
 * them on beside a waiting visit, and never name a site or a person on the lock screen.
 */
internal object Reminders {
    const val UNSENT_AFTER_HOURS = 4L
    private const val CHANNEL = "visits"
    private const val ENABLED = "visit_reminders"
    private const val UNSENT_ID = 1
    private const val RETURNED_WORK = "returned-visits"
    private const val RETURNED_EVERY_HOURS = 6L

    internal fun preferences(context: Context) = context.getSharedPreferences("pa_watershed_watch", Context.MODE_PRIVATE)

    fun allowed(context: Context): Boolean =
        (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || context.locationGranted(Manifest.permission.POST_NOTIFICATIONS)) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun enabled(context: Context): Boolean = preferences(context).getBoolean(ENABLED, false) && allowed(context)

    fun enable(context: Context) {
        preferences(context).edit { putBoolean(ENABLED, true) }
        watchReturned(context)
    }

    /** Looks for returned visits a few times a day while the app is closed. Android chooses the moment. */
    fun watchReturned(context: Context) {
        val manager = WorkManager.getInstance(context)
        if (!enabled(context)) { manager.cancelUniqueWork(RETURNED_WORK); return }
        val request = PeriodicWorkRequestBuilder<ReturnedVisitsWorker>(RETURNED_EVERY_HOURS, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        manager.enqueueUniquePeriodicWork(RETURNED_WORK, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    /** Checks once, hours from now. An earlier check that is already planned is kept. */
    fun schedule(context: Context, ownerUid: String) {
        if (!enabled(context)) return
        val request = OneTimeWorkRequestBuilder<UnsentReminderWorker>()
            .setInputData(workDataOf("ownerUid" to ownerUid))
            .setInitialDelay(UNSENT_AFTER_HOURS, TimeUnit.HOURS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("unsent-reminder", ExistingWorkPolicy.KEEP, request)
    }

    fun unsent(context: Context, count: Int) = post(
        context, UNSENT_ID,
        if (count == 1) "A visit is still on this phone" else "$count visits are still on this phone",
        "Open Watershed Watch where you have a connection to send ${if (count == 1) "it" else "them"}.",
    )

    fun returned(context: Context, submissionId: SubmissionId) = post(
        context, submissionId.value.hashCode(), "A visit needs a correction", "Open Watershed Watch to see what the reviewer asked.",
    )

    @SuppressLint("MissingPermission") // enabled() checks the permission.
    private fun post(context: Context, id: Int, title: String, text: String) {
        if (!enabled(context)) return
        context.getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "Visits", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE,
        )
        NotificationManagerCompat.from(context).notify(
            id,
            NotificationCompat.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(title).setContentText(text).setContentIntent(open).setAutoCancel(true).build(),
        )
    }
}

class UnsentReminderWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val ownerUid = inputData.getString("ownerUid") ?: return Result.failure()
        val count = (applicationContext as PAWatershedApplication).graph.local.unsentCount(ownerUid)
        if (count > 0) Reminders.unsent(applicationContext, count)
        return Result.success()
    }
}

/** Which returned visits this phone has already told its collector about. */
internal object ReturnedVisits {
    private const val KNOWN = "returned_visits_known"

    /** One return of one revision. The same visit returned again later is a new key. */
    fun key(submissionId: String, revisionId: String) = "$submissionId|$revisionId"

    /** What to announce. The first look has nothing to compare with, so it only takes note. */
    fun fresh(found: Set<String>, known: Set<String>?): Set<String> = if (known == null) emptySet() else found - known

    fun known(context: Context): Set<String>? = Reminders.preferences(context).getStringSet(KNOWN, null)?.toSet()

    fun remember(context: Context, keys: Set<String>) = Reminders.preferences(context).edit { putStringSet(KNOWN, keys) }

    fun markKnown(context: Context, submissionId: String, revisionId: String) = remember(context, known(context).orEmpty() + key(submissionId, revisionId))
}

class ReturnedVisitsWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        // Signed out, or notifications off since this was planned: nothing to look for.
        val uid = FirebaseAuth.getInstance().currentUser?.uid ?: return Result.success()
        if (!Reminders.enabled(applicationContext)) return Result.success()
        val returned = try {
            FirebaseFirestore.getInstance().collection("submissions").whereEqualTo("collector_user_id", uid).whereEqualTo("status", "NEEDS_CORRECTION")
                .get(Source.SERVER).awaitResult().documents
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            return Result.success() // The next planned look tries again.
        }
        val keys = returned.associateBy { ReturnedVisits.key(it.id, it.getString("current_revision_id").orEmpty()) }
        ReturnedVisits.fresh(keys.keys, ReturnedVisits.known(applicationContext)).forEach { key -> Reminders.returned(applicationContext, SubmissionId(keys.getValue(key).id)) }
        ReturnedVisits.remember(applicationContext, keys.keys)
        return Result.success()
    }
}

/** Offered beside a waiting visit, so the permission question arrives with its reason. */
@Composable
internal fun ReminderOffer(onEnabled: () -> Unit) {
    val context = LocalContext.current
    var on by remember { mutableStateOf(Reminders.enabled(context)) }
    var refused by remember { mutableStateOf(false) }
    fun enable() {
        Reminders.enable(context)
        on = Reminders.enabled(context)
        refused = !on
        if (on) onEnabled()
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { enable() }
    if (on) return
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            if (refused) "Notifications are off for Watershed Watch in this phone's settings."
            else "Get a reminder if a visit hasn't been sent after ${Reminders.UNSENT_AFTER_HOURS} hours, or if a reviewer returns one.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        TextButton(
            onClick = {
                if (refused) openAppSettings(context)
                else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Reminders.allowed(context)) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                else enable()
            },
            modifier = Modifier.heightIn(min = 48.dp),
        ) { Text(if (refused) "Open Settings" else "Remind me") }
    }
}
