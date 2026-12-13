package org.watershed.pawatershedwatch

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import kotlin.math.abs

/**
 * Field GPS, matching the iPhone app (build 20). Listens to the GPS and network providers for a short
 * window and keeps the best fresh fix, instead of taking one reading: the first fix Android returns is
 * often coarse (Wi-Fi or cell) or cached and a single request never improves on it. Every better fix is
 * passed to [onFix] so the collector sees accuracy improve; listening stops at the target accuracy, when
 * only approximate location is allowed, or when the window ends. [onFinished] is called once, with true
 * when at least one fix arrived. Close the returned handle when the screen goes away.
 */
@SuppressLint("MissingPermission")
@Suppress("DEPRECATION")
fun startFieldLocation(
    context: Context,
    onFix: (Location) -> Unit,
    onFinished: (gotFix: Boolean) -> Unit,
): AutoCloseable {
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val manager = context.getSystemService(LocationManager::class.java)
    val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
        .filter { (it != LocationManager.GPS_PROVIDER || fine) && runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
    if (!coarse || providers.isEmpty()) {
        onFinished(false)
        return AutoCloseable {}
    }
    val handler = Handler(Looper.getMainLooper())
    val started = System.currentTimeMillis()
    var best: Location? = null
    var done = false
    lateinit var listener: LocationListener

    fun finish() {
        if (done) return
        done = true
        handler.removeCallbacksAndMessages(null)
        runCatching { manager.removeUpdates(listener) }
        onFinished(best != null)
    }

    listener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            if (done || !isFreshFieldFix(location, started)) return
            val current = best
            if (current != null && current.accuracy <= location.accuracy) return
            best = location
            onFix(location)
            // Approximate location can never reach the target, so take the first fix it offers.
            if (location.accuracy <= TARGET_ACCURACY_M || !fine) finish()
        }
        override fun onProviderDisabled(provider: String) = Unit
        override fun onProviderEnabled(provider: String) = Unit
        @Deprecated("Legacy callback")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
    }

    // A recent fix the system already holds shows a position at once; the listener keeps improving it.
    providers.mapNotNull { runCatching { manager.getLastKnownLocation(it) }.getOrNull() }
        .filter { isFreshFieldFix(it, started) }
        .minByOrNull { it.accuracy }
        ?.let { listener.onLocationChanged(it) }
    if (!done) {
        providers.forEach { provider ->
            manager.requestLocationUpdates(provider, UPDATE_INTERVAL_MS, 0f, listener, Looper.getMainLooper())
        }
        handler.postDelayed(::finish, LOCATION_WINDOW_MS)
    }
    return AutoCloseable { handler.post(::finish) }
}

/** Accuracy that counts as a good field fix, in meters (the ±20 m target shown in the app). */
const val TARGET_ACCURACY_M = 20f
private const val LOCATION_WINDOW_MS = 25_000L
private const val UPDATE_INTERVAL_MS = 1_000L
private const val MAX_LOCATION_AGE_MS = 15_000L

internal fun isFreshFieldFix(location: Location, sessionStart: Long, now: Long = System.currentTimeMillis()): Boolean =
    isUsableFieldFix(location, now) && location.time >= sessionStart - MAX_LOCATION_AGE_MS

internal fun isUsableFieldFix(location: Location, now: Long = System.currentTimeMillis()): Boolean =
    location.latitude in -90.0..90.0 && location.longitude in -180.0..180.0 &&
        !(location.latitude == 0.0 && location.longitude == 0.0) &&
        location.hasAccuracy() && location.accuracy.isFinite() && location.accuracy >= 0 &&
        abs(now - location.time) <= MAX_LOCATION_AGE_MS

fun openAppSettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
}
