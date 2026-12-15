package org.watershed.pawatershedwatch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SiteCatalogTest {
    private val current = mapOf(
        "site_id" to "site-1", "active" to true, "site_name_display" to "Spring Creek",
        "latitude" to 40.7934, "longitude" to -77.86,
        "county" to "Centre", "watershed_name" to "Spring Creek watershed",
        "county_display" to "Legacy county", "watershed_display" to "Legacy watershed",
    )

    @Test
    fun fixturesRequireTheIsolatedEmulatorCatalog() {
        for (marker in listOf(mapOf("site_code" to "test_01"), mapOf("synthetic" to true), mapOf("is_test" to true), mapOf("fixture" to true))) {
            assertNull(decodeCatalogSite("site-1", current + marker))
            requireNotNull(decodeCatalogSite("site-1", current + marker, allowFixtures = true))
        }
        assertNull(decodeCatalogSite("site-test-001", current + ("site_id" to "site-test-001")))
        requireNotNull(decodeCatalogSite("site-1", current + ("site_name_display" to "Test Creek")))
    }

    @Test
    fun currentNamesTakePrecedenceAndLegacyNamesStillLoad() {
        val site = requireNotNull(decodeCatalogSite("site-1", current))
        assertEquals("Centre", site.county)
        assertEquals("Spring Creek watershed", site.watershed)
        val legacy = requireNotNull(decodeCatalogSite("site-1", current - "county" - "watershed_name"))
        assertEquals("Legacy county", legacy.county)
        assertEquals("Legacy watershed", legacy.watershed)
        val blank = requireNotNull(decodeCatalogSite("site-1", current + ("county" to " ")))
        assertEquals("Legacy county", blank.county)
    }

    @Test
    fun inactiveMismatchedUnnamedAndInvalidCoordinateRecordsAreNeverSelectable() {
        for (change in listOf(
            mapOf("active" to false), mapOf("site_id" to "other"), mapOf("site_name_display" to " "),
            mapOf("latitude" to 0.0, "longitude" to 0.0), mapOf("latitude" to Double.NaN),
            mapOf("longitude" to Double.POSITIVE_INFINITY), mapOf("latitude" to 91), mapOf("longitude" to -181),
        )) assertNull(decodeCatalogSite("site-1", current + change))
        assertNull(decodeCatalogSite("site-1", current - "latitude"))
        assertEquals(40.7934, requireNotNull(decodeCatalogSite("site-1", current - "latitude" - "longitude", 40.7934, -77.86)).latitude, 0.0)
    }
}
