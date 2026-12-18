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
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.net.toUri
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.withTimeoutOrNull

internal const val TARGET_ACCURACY_M = 20f
private const val LOCATION_WINDOW_MS = 25_000L
private const val MAX_LOCATION_AGE_NANOS = 15_000_000_000L

internal enum class LocationStatus(val title: String, val detail: String) {
    Idle("Use current location", "Stand at the sampling site before capturing its position."),
    Searching("Finding your location", "Looking for a recent position…"),
    Denied("Location permission needed", "Allow location in app settings, or enter the position yourself."),
    Disabled("Location is turned off", "Turn on Location in device settings, or enter the position yourself."),
    Unavailable("No current position", "Move to open sky and try again, enter the position yourself, or add it later."),
    Captured("Position captured", ""),
}

internal data class LocationResult(val status: LocationStatus, val location: Location? = null, val approximate: Boolean = false)

internal fun Context.locationGranted(permission: String) =
    ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

/** Use the platform fused, satellite and network providers available on this device. Prefer a
 * field-quality fix, retaining the best recent lower-accuracy result until the deadline. */
@SuppressLint("MissingPermission")
internal suspend fun captureCurrentLocation(context: Context, onBetter: (Location) -> Unit = {}): LocationResult {
    val precise = context.locationGranted(Manifest.permission.ACCESS_FINE_LOCATION)
    if (!precise && !context.locationGranted(Manifest.permission.ACCESS_COARSE_LOCATION)) return LocationResult(LocationStatus.Denied)
    val manager = context.getSystemService(LocationManager::class.java) ?: return LocationResult(LocationStatus.Unavailable)
    if (!LocationManagerCompat.isLocationEnabled(manager)) return LocationResult(LocationStatus.Disabled)
    var best: Location? = null
    try {
        val providers = listOfNotNull("fused", LocationManager.GPS_PROVIDER.takeIf { precise }, LocationManager.NETWORK_PROVIDER)
            .filter { it in manager.allProviders && manager.isProviderEnabled(it) }
        if (providers.isEmpty()) return LocationResult(LocationStatus.Unavailable)
        withTimeoutOrNull(LOCATION_WINDOW_MS) {
            callbackFlow {
                val listener = object : LocationListener {
                    override fun onLocationChanged(location: Location) { trySend(location) }
                    override fun onProviderDisabled(provider: String) {
                        if (providers.none(manager::isProviderEnabled)) close()
                    }
                    override fun onProviderEnabled(provider: String) = Unit
                    @Deprecated("Legacy callback")
                    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                }
                try {
                    var registered = false
                    for (provider in providers) {
                        try {
                            manager.getLastKnownLocation(provider)?.let { trySend(it) }
                            manager.requestLocationUpdates(provider, 1_000L, 0f, listener, Looper.getMainLooper())
                            registered = true
                        } catch (_: IllegalArgumentException) {
                            // The provider can disappear between enumeration and registration.
                        } catch (_: SecurityException) {
                            // An OEM can restrict individual providers for approximate permission.
                        }
                    }
                    if (!registered) close()
                    awaitClose()
                } finally {
                    manager.removeUpdates(listener)
                }
            }.firstOrNull { fix ->
                if (!isUsableFieldFix(fix)) return@firstOrNull false
                val previous = best?.takeIf(::isUsableFieldFix)
                if (previous == null || fix.accuracy <= previous.accuracy) {
                    best = fix
                    onBetter(fix)
                }
                !precise || fix.accuracy <= TARGET_ACCURACY_M
            }
        }
    } catch (_: SecurityException) {
        return LocationResult(LocationStatus.Denied)
    }
    if (!context.locationGranted(Manifest.permission.ACCESS_COARSE_LOCATION)) return LocationResult(LocationStatus.Denied)
    if (!LocationManagerCompat.isLocationEnabled(manager)) return LocationResult(LocationStatus.Disabled)
    // Every fix was fresh when it arrived. Do not throw away the best one because the signal then dropped.
    val fix = best ?: return LocationResult(LocationStatus.Unavailable)
    return LocationResult(LocationStatus.Captured, fix, !precise)
}

internal fun isUsableFieldFix(location: Location): Boolean =
    location.latitude in -90.0..90.0 && location.longitude in -180.0..180.0 &&
        !(location.latitude == 0.0 && location.longitude == 0.0) &&
        location.hasAccuracy() && location.accuracy.isFinite() && location.accuracy >= 0 &&
        location.elapsedRealtimeNanos > 0 &&
        SystemClock.elapsedRealtimeNanos() - location.elapsedRealtimeNanos in 0L..MAX_LOCATION_AGE_NANOS

fun openAppSettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
}
