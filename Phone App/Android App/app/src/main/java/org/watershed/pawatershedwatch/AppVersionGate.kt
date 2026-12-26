package org.watershed.pawatershedwatch

import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import kotlinx.coroutines.CancellationException

/**
 * Asks the server which build is the oldest one it still works with. A build below it shows a notice on Home.
 * Nothing is ever blocked or removed: visits are still recorded and kept on the phone, and the security rules
 * remain what refuses an old format. Without a connection or an answer there is no notice.
 */
object AppVersionGate {
    /** Same name in firebase/remoteconfig.template.json. A contract test compares them. */
    const val MINIMUM_BUILD_KEY = "android_minimum_build"

    fun needsUpdate(installed: Long, minimum: Long): Boolean = installed > 0 && minimum > 0 && installed < minimum

    /** The SDK keeps the last answer for 12 hours, so this costs at most two small requests a day. */
    suspend fun check(): Boolean {
        val config = FirebaseRemoteConfig.getInstance()
        try {
            config.fetchAndActivate().awaitResult()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // Offline or not set up. The last answer, if any, still counts.
        }
        return needsUpdate(BuildConfig.VERSION_CODE.toLong(), config.getLong(MINIMUM_BUILD_KEY))
    }
}
