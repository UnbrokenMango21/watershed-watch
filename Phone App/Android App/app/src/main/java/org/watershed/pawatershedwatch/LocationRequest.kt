package org.watershed.pawatershedwatch

import android.Manifest
import android.content.Intent
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState

internal data class LocationRequest(val result: LocationResult, val retry: () -> Unit, val settings: () -> Unit)

/** A screen owns one foreground request. Leaving the screen or backgrounding cancels its listeners. */
@Composable
internal fun rememberLocationRequest(autoStart: Boolean, refreshOnResume: Boolean = false, onFix: (LocationResult) -> Unit = {}): LocationRequest {
    val context = LocalContext.current
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    val deliver by rememberUpdatedState(onFix)
    var requested by rememberSaveable { mutableStateOf(autoStart) }
    var prompted by rememberSaveable { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    var result by remember { mutableStateOf(LocationResult(LocationStatus.Idle)) }
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        attempt++
    }
    fun ask() {
        prompted = true
        permissions.launch(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION))
    }
    LaunchedEffect(lifecycle, requested, attempt) {
        if (lifecycle != Lifecycle.State.RESUMED || !requested) return@LaunchedEffect
        if (!context.locationGranted(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            result = LocationResult(LocationStatus.Denied)
            if (!prompted) ask()
        } else {
            result = LocationResult(LocationStatus.Searching)
            val captured = captureCurrentLocation(context)
            result = captured
            if (captured.location != null) {
                requested = refreshOnResume
                deliver(captured)
            }
        }
    }
    return LocationRequest(result, retry = {
        requested = true
        if (!context.locationGranted(Manifest.permission.ACCESS_COARSE_LOCATION)) ask()
        else attempt++
    }, settings = {
        requested = true
        if (result.status == LocationStatus.Disabled) context.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
        else openAppSettings(context)
    })
}
