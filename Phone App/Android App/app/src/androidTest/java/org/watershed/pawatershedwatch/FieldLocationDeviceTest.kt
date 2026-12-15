package org.watershed.pawatershedwatch

import android.location.Location
import android.os.Build
import android.os.Bundle
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Assume.assumeNotNull
import org.junit.Test

class FieldLocationDeviceTest {
    @Test
    fun nearestIsRelativeToPickerOnlyAndHiddenForSearch() {
        val west = Site("A", "Western Creek", "Centre", "", 40.0, -80.0, true, "")
        val east = west.copy(id = "B", name = "Eastern Creek", longitude = -76.0)
        val sites = listOf(west, east)
        val reference = Location("ranking-test").apply { latitude = east.latitude; longitude = east.longitude }
        assertEquals(listOf("B", "A"), rankSites(sites, "", reference).map { it.site.id })
        assertEquals(listOf(true, false), rankSites(sites, "", reference).map { it.nearest })
        assertFalse(rankSites(sites, "Eastern", reference).single().nearest)
        assertEquals(sites, rankSites(sites, "", null).map { it.site })
        assertTrue(rankSites(sites, "", null).none { it.nearest })
    }

    /** Explicit field check. Acquires a real provider result using the device's existing settings. */
    @Test
    fun foregroundProviderResult() {
        val expected = InstrumentationRegistry.getArguments().getString("expectLocation")
        assumeNotNull(expected)
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        ActivityScenario.launch(MainActivity::class.java).use {
            val result = runBlocking { captureCurrentLocation(instrumentation.targetContext) }
            instrumentation.sendStatus(0, Bundle().apply {
                putString("fieldResult", "${Build.MODEL} ${result.status} provider=${result.location?.provider} accuracyMeters=${result.location?.accuracy} approximate=${result.approximate}")
            })
            assertEquals(expected, result.status.name)
            if (expected == "Captured") assertTrue(isUsableFieldFix(requireNotNull(result.location)))
        }
    }

    /** Read-only proof using the collector already signed in on the development phone. */
    @Test
    fun signedInCatalogReadback() {
        assumeNotNull(InstrumentationRegistry.getArguments().getString("readCatalog"))
        val current = requireNotNull(FirebaseAuth.getInstance().currentUser) { "Sign in on the phone first." }
        val snapshot = runBlocking {
            FirebaseFirestore.getInstance().collection("siteCatalog").whereEqualTo("active", true).get(Source.SERVER).awaitResult()
        }
        assertFalse(snapshot.metadata.isFromCache)
        InstrumentationRegistry.getInstrumentation().sendStatus(0, Bundle().apply {
            putString("catalogReadback", "authenticated=true verified=${current.isEmailVerified} server=true active=${snapshot.size()}")
        })
    }
}
