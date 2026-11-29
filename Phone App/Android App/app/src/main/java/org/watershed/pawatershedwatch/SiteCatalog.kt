package org.watershed.pawatershedwatch

import java.util.Locale
import kotlin.math.roundToLong

/** Decode the private current catalog without inventing a name or accepting an invalid map pin. */
internal fun decodeCatalogSite(
    documentId: String,
    fields: Map<String, Any?>,
    fallbackLatitude: Double? = null,
    fallbackLongitude: Double? = null,
    allowFixtures: Boolean = false,
): Site? {
    fun text(key: String) = (fields[key] as? String)?.trim()?.takeIf(String::isNotEmpty)
    if (fields["active"] != true || fields["site_id"] != documentId) return null
    // Match the strong signals in scripts/audit_site_catalog.mjs, never a display-name guess.
    if (!allowFixtures && (documentId.startsWith("site-test-", ignoreCase = true) ||
            fixtureCode.containsMatchIn(text("site_code").orEmpty()) ||
            listOf("synthetic", "is_test", "fixture").any { fields[it] == true })) return null
    val name = text("site_name_display") ?: return null
    val latitude = (fields["latitude"] as? Number)?.toDouble() ?: fallbackLatitude ?: return null
    val longitude = (fields["longitude"] as? Number)?.toDouble() ?: fallbackLongitude ?: return null
    if (!latitude.isFinite() || !longitude.isFinite() || latitude !in -90.0..90.0 || longitude !in -180.0..180.0 || (latitude == 0.0 && longitude == 0.0)) return null
    return Site(
        documentId, name, text("county") ?: text("county_display").orEmpty(),
        text("watershed_name") ?: text("watershed_display").orEmpty(),
        latitude, longitude, false, "",
    )
}

private val fixtureCode = Regex("^TEST(?:[-_]|$)", RegexOption.IGNORE_CASE)

internal data class RankedSite(val site: Site, val meters: Float?, val nearest: Boolean = false)

internal fun rankSites(sites: List<Site>, query: String, here: android.location.Location?): List<RankedSite> {
    val search = query.trim()
    val matches = sites.filter { site ->
        listOf(site.name, site.id, site.county, site.watershed).any { it.contains(search, ignoreCase = true) }
    }
    if (here == null) return matches.map { RankedSite(it, null) }
    return rankByDistance(matches, here.latitude, here.longitude, search.isEmpty())
}

private fun rankByDistance(sites: List<Site>, latitude: Double, longitude: Double, markNearest: Boolean): List<RankedSite> =
    sites.map { RankedSite(it, distanceMeters(latitude, longitude, it.latitude, it.longitude).toFloat()) }
        .sortedBy { it.meters }
        .mapIndexed { index, row -> row.copy(nearest = markNearest && index == 0) }

/** Great-circle distance in meters (haversine; the spherical error is far below field GPS accuracy). */
internal fun distanceMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
    val dLat = Math.toRadians(lat2 - lat1)
    val dLon = Math.toRadians(lon2 - lon1)
    val a = kotlin.math.sin(dLat / 2).let { it * it } +
        kotlin.math.cos(Math.toRadians(lat1)) * kotlin.math.cos(Math.toRadians(lat2)) * kotlin.math.sin(dLon / 2).let { it * it }
    return 2 * EARTH_RADIUS_M * kotlin.math.asin(kotlin.math.sqrt(a.coerceIn(0.0, 1.0)))
}

internal fun distanceText(meters: Double): String = when {
    meters < 1_000 -> "${(meters / 10).roundToLong() * 10} m away"
    else -> String.format(Locale.US, "%.1f km away", meters / 1_000)
}

/** Sites nearest first, each carrying its distance text, when a position is known; catalog order otherwise. */
internal fun sortSitesByDistance(sites: List<Site>, latitude: Double?, longitude: Double?): List<Site> {
    if (latitude == null || longitude == null) return sites
    return rankByDistance(sites, latitude, longitude, false)
        .map { it.site.copy(distance = distanceText(requireNotNull(it.meters).toDouble())) }
}

/**
 * Standing at a site: the site to select so Continue is one tap away, matching the iPhone app. Only for a
 * fix within [PRESELECT_MAX_ACCURACY_M] and a site within [PRESELECT_RADIUS_M]; the collector still confirms,
 * and the field position is captured on the next step.
 */
internal fun siteToPreselect(sites: List<Site>, latitude: Double, longitude: Double, accuracyMeters: Float): Site? {
    if (!accuracyMeters.isFinite() || accuracyMeters < 0 || accuracyMeters > PRESELECT_MAX_ACCURACY_M) return null
    val nearest = sites.minByOrNull { distanceMeters(latitude, longitude, it.latitude, it.longitude) } ?: return null
    return nearest.takeIf { distanceMeters(latitude, longitude, it.latitude, it.longitude) <= PRESELECT_RADIUS_M }
}

private const val EARTH_RADIUS_M = 6_371_008.8
internal const val PRESELECT_MAX_ACCURACY_M = 100f
internal const val PRESELECT_RADIUS_M = 150.0
