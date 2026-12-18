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
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

/**
 * Notifications made on this phone only; there is no push service. They start when the collector turns
 * them on beside a waiting visit, and never name a site or a person on the lock screen.
 */
internal object Reminders {
    const val UNSENT_AFTER_HOURS = 4L
    private const val CHANNEL = "visits"
    private const val ENABLED = "visit_reminders"
    private const val UNSENT_ID = 1

    private fun preferences(context: Context) = context.getSharedPreferences("pa_watershed_watch", Context.MODE_PRIVATE)

    fun allowed(context: Context): Boolean =
        (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || context.locationGranted(Manifest.permission.POST_NOTIFICATIONS)) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun enabled(context: Context): Boolean = preferences(context).getBoolean(ENABLED, false) && allowed(context)

    fun enable(context: Context) = preferences(context).edit { putBoolean(ENABLED, true) }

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
