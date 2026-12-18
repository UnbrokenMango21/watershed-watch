package org.watershed.pawatershedwatch

import java.util.Locale

/** How a visit's position was obtained. Stored by name in Room. */
enum class LocationSource {
    Device, Typed, Map;

    val isManual: Boolean get() = this != Device
}

/** A hand-entered position has no device accuracy, so the collector says how close it is. */
internal val MANUAL_UNCERTAINTY_M = listOf(10.0, 50.0, 100.0, 500.0)

/**
 * gps_accuracy_m must be a number under the current rules and there is no field for where a position came
 * from. A hand-entered position therefore carries the collector's own estimate there, and this line in
 * the field notes says so. iOS writes exactly the same text (docs/decisions/0002-offline-field-apps.md).
 */
internal object PositionNote {
    private val line = Regex("""\[Position (typed in|placed on a map) by the collector, not read by GPS\. Within about (\d+) m by their estimate\.]""")

    fun text(source: LocationSource, uncertaintyM: Double): String? = when (source) {
        LocationSource.Device -> null
        LocationSource.Typed -> "typed in"
        LocationSource.Map -> "placed on a map"
    }?.let { "[Position $it by the collector, not read by GPS. Within about ${Math.round(uncertaintyM)} m by their estimate.]" }

    fun append(notes: String, source: LocationSource, uncertaintyM: Double): String {
        val own = strip(notes)
        return listOfNotNull(own.ifEmpty { null }, text(source, uncertaintyM)).joinToString("\n")
    }

    fun strip(notes: String): String = notes.replace(line, "").trim()

    fun source(notes: String): LocationSource = when (line.find(notes)?.groupValues?.get(1)) {
        "typed in" -> LocationSource.Typed
        "placed on a map" -> LocationSource.Map
        else -> LocationSource.Device
    }
}

internal sealed interface CoordinateEntry {
    data class Valid(val latitude: Double, val longitude: Double) : CoordinateEntry
    data class Invalid(val message: String) : CoordinateEntry
}

/** Reads typed decimal degrees, with an optional degree sign and N/S/E/W letter. */
internal fun parseCoordinates(latitude: String, longitude: String): CoordinateEntry {
    val lat = decimalDegrees(latitude, 'N', 'S') ?: return CoordinateEntry.Invalid("Enter latitude in decimal degrees, like 40.79340.")
    val lon = decimalDegrees(longitude, 'E', 'W') ?: return CoordinateEntry.Invalid("Enter longitude in decimal degrees, like -77.86000.")
    return when {
        lat !in -90.0..90.0 -> CoordinateEntry.Invalid("Latitude must be between -90 and 90.")
        lon !in -180.0..180.0 -> CoordinateEntry.Invalid("Longitude must be between -180 and 180.")
        lat == 0.0 && lon == 0.0 -> CoordinateEntry.Invalid("Enter the position of the sampling point.")
        else -> CoordinateEntry.Valid(lat, lon)
    }
}

/** Splits "40.7934, -77.8600" pasted into one field, or returns null. */
internal fun splitPastedCoordinates(text: String): Pair<String, String>? =
    text.split(',').map(String::trim).takeIf { it.size == 2 && it.all { part -> part.any(Char::isDigit) } && it[0].contains('.') }?.let { it[0] to it[1] }

private fun decimalDegrees(text: String, positive: Char, negative: Char): Double? {
    var value = text.trim().replace('\u2212', '-').uppercase(Locale.US).replace("°", "").trim()
    val letter = value.lastOrNull()?.takeIf { it == positive || it == negative }
    if (letter != null) value = value.dropLast(1).trim()
    if (!Regex("[+-]?\\d{1,3}(\\.\\d+)?").matches(value)) return null
    val number = value.toDouble()
    if (letter != null && value.first() in "+-") return null
    return if (letter == negative) -number else number
}

/** "±8 m" for a device reading, "within about 50 m" for a position entered by hand. */
internal fun accuracyText(source: LocationSource, meters: Double?): String = when {
    meters == null -> ""
    source.isManual -> "within about ${Math.round(meters)} m"
    else -> "±${kotlin.math.ceil(meters).toInt()} m"
}

private const val RECENT_FIX_MS = 2 * 60_000L

/** A search that restarts (after the screen turns off, say) must not swap a good recent reading for a worse one. */
internal fun keepsEarlierFix(draft: ObservationDraft, newAccuracyM: Double, now: Long): Boolean {
    val at = draft.locationAt ?: return false
    val accuracy = draft.accuracyMeters ?: return false
    return draft.locationSource == LocationSource.Device && now - at in 0..RECENT_FIX_MS && accuracy < newAccuracyM
}
