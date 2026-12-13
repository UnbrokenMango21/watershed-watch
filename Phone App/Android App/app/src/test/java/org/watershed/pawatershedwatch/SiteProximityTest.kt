package org.watershed.pawatershedwatch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SiteProximityTest {
    private fun site(id: String, lat: Double, lon: Double) = Site(id, id, "Centre", "", lat, lon, false, "")
    private val near = site("near", 40.7934, -77.8600)
    private val far = site("far", 40.8500, -77.9000)

    @Test
    fun distanceMatchesKnownSpacing() {
        // 0.001° of latitude is about 111 m.
        assertEquals(111.2, distanceMeters(40.0, -77.0, 40.001, -77.0), 0.5)
    }

    @Test
    fun sortsNearestFirstWithDistanceText() {
        val sorted = sortSitesByDistance(listOf(far, near), 40.7935, -77.8600)
        assertEquals(listOf("near", "far"), sorted.map { it.id })
        assertEquals("10 m away", sorted.first().distance)
        assertEquals(listOf("far", "near"), sortSitesByDistance(listOf(far, near), null, null).map { it.id })
    }

    @Test
    fun preselectsOnlyAGoodFixBesideASite() {
        assertEquals("near", siteToPreselect(listOf(far, near), 40.7940, -77.8600, 15f)?.id)
        assertNull(siteToPreselect(listOf(far, near), 40.7940, -77.8600, 250f))
        assertNull(siteToPreselect(listOf(far, near), 40.8100, -77.8600, 10f))
        assertNull(siteToPreselect(emptyList(), 40.7940, -77.8600, 10f))
    }
}
