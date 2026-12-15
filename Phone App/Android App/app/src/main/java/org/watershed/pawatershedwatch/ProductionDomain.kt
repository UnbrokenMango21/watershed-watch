package org.watershed.pawatershedwatch

import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.GeoPoint
import java.security.MessageDigest
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Date
import java.util.UUID

@JvmInline value class SubmissionId(val value: String) { companion object { fun new() = SubmissionId(UUID.randomUUID().toString()) } }
@JvmInline value class EventId(val value: String) { companion object { fun new() = EventId(UUID.randomUUID().toString()) } }
@JvmInline value class RevisionId(val value: String) { companion object { fun new() = RevisionId(UUID.randomUUID().toString()) } }
internal const val COLLECTOR_WEB = "https://review.watershedwatch.app/collect"

internal fun collectorLink(id: SubmissionId): String? {
    val uuid = runCatching { UUID.fromString(id.value) }.getOrNull() ?: return null
    if (!uuid.toString().equals(id.value, ignoreCase = true)) return null
    return "$COLLECTOR_WEB#$uuid"
}

enum class FieldHandoff { Local, Sending, Ready, OnWeb, Failed }

@JvmInline value class MeasurementId(val value: String)
@JvmInline value class AttachmentId(val value: String) { companion object { fun new() = AttachmentId(UUID.randomUUID().toString()) } }
@JvmInline value class SiteId(val value: String)

enum class ProductionSupport { FULLY_SUPPORTED, FEATURE_GATED }

data class ProductionMeasurementSpec(
    val kind: MeasurementKind,
    val parameterCode: String?,
    val canonicalUnit: String?,
    val target: String?,
    val support: ProductionSupport,
)

object ProductionMeasurementCatalog {
    val entries = MeasurementKind.entries.map { kind ->
        when (kind) {
            MeasurementKind.Temperature -> ProductionMeasurementSpec(kind, "WATER_TEMP_C", "degC", "revision_temperature", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Ph -> ProductionMeasurementSpec(kind, "PH", "pH", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.DissolvedOxygen -> ProductionMeasurementSpec(kind, "DO_MG_L", "mg/L", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.DissolvedOxygenSaturation -> ProductionMeasurementSpec(kind, "DO_PERCENT", "percent", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Conductivity -> ProductionMeasurementSpec(kind, "CONDUCTIVITY_US_CM", "uS/cm", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Tds -> ProductionMeasurementSpec(kind, "TDS_MG_L", "mg/L", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Orp -> ProductionMeasurementSpec(kind, "ORP_MV", "mV", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Chloride -> ProductionMeasurementSpec(kind, "CHLORIDE_MG_L", "mg/L", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Sulfate -> ProductionMeasurementSpec(kind, "SULFATE_MG_L", "mg/L", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Nitrate -> ProductionMeasurementSpec(kind, "NITRATE_MG_L", "mg/L as N", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Phosphate -> ProductionMeasurementSpec(kind, "PHOSPHATE_MG_L", "mg/L as P", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.WaterDepth -> ProductionMeasurementSpec(kind, "WATER_DEPTH_M", "m", "measurement", ProductionSupport.FULLY_SUPPORTED)
            MeasurementKind.Flow -> ProductionMeasurementSpec(kind, "DISCHARGE_M3_S", "m3/s", "measurement", ProductionSupport.FULLY_SUPPORTED)
            else -> ProductionMeasurementSpec(kind, null, null, null, ProductionSupport.FEATURE_GATED)
        }
    }
    private val byKind = entries.associateBy(ProductionMeasurementSpec::kind)
    fun spec(kind: MeasurementKind) = requireNotNull(byKind[kind])
}

// Dormant historical Room/serialization compatibility only; Phase 11 sync ignores attachments.
enum class AttachmentKind { SITE_PHOTO, INSTRUMENT_PHOTO, TEST_RESULT, OTHER }
enum class AttachmentTransferState { LOCAL_ONLY, WAITING, UPLOADING, UPLOADED, FAILED }

data class ObservationAttachment(
    val id: AttachmentId = AttachmentId.new(),
    val ownerUid: String,
    val submissionId: SubmissionId,
    val revisionId: RevisionId,
    val localPath: String,
    val contentType: String,
    val sizeBytes: Long,
    val kind: AttachmentKind,
    val caption: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
    val transferState: AttachmentTransferState = AttachmentTransferState.LOCAL_ONLY,
    val remoteStoragePath: String? = null,
    val lastError: String? = null,
) {
    val isPhoto: Boolean get() = contentType.startsWith("image/")
    val isAudio: Boolean get() = contentType.startsWith("audio/")
}

data class CanonicalMeasurement(
    val id: MeasurementId,
    val kind: MeasurementKind,
    val parameterCode: String,
    val displayName: String,
    val enteredValue: Double,
    val enteredUnitId: String,
    val enteredUnit: String,
    val value: Double,
    val unitCode: String,
    /**
     * "FIELD" or "LAB" for a laboratory-dependent parameter (as recorded). Any other parameter is FIELD
     * only when the test type is a field method category, and null (unknown) otherwise.
     */
    val analysisStage: String?,
    val analysisMethod: String,
    val analysisInstrument: String?,
    /**
     * Laboratory-dependent parameters: the recorded analysis time. Other parameters: the sampling time
     * when [analysisStage] is FIELD, and null when the stage is unknown.
     */
    val analyzedAt: Long?,
    /** Only a laboratory-dependent parameter analyzed in the field carries a documented exception. */
    val fieldExceptionReason: String?,
)

data class CanonicalObservationSnapshot(
    val submissionId: SubmissionId,
    val eventId: EventId,
    val revisionId: RevisionId,
    val revisionNo: Int,
    val ownerUid: String,
    val siteId: SiteId,
    val createdAt: Long,
    val collectedAt: Long,
    val submittedAt: Long,
    val latitude: Double,
    val longitude: Double,
    val gpsAccuracyM: Double,
    val collectorDisplayName: String,
    val testType: String,
    val testTypeOther: String?,
    val methodName: String,
    val instrumentName: String,
    val fieldNotes: String?,
    val temperatureEnteredValue: Double?,
    val temperatureEnteredUnit: String?,
    val tempC: Double?,
    val tempF: Double?,
    val measurements: List<CanonicalMeasurement>,
    val attachments: List<ObservationAttachment>,
    val appVersion: String,
    val correction: Boolean,
    val weatherCondition: String = "",
    val waterColor: String = "",
    val flowCondition: String = "",
    val collectionStage: String = "READY_FOR_REVIEW",
    /** Schema 0.3.0 visual inspection and optional site context; null when not recorded. */
    val waterClarity: String? = null,
    val precipitation: String? = null,
    val riparianBuffer: String? = null,
    val airTemperatureEnteredValue: Double? = null,
    val airTemperatureEnteredUnit: String? = null,
    val airTempC: Double? = null,
    val collectorOrganization: String? = null,
    /**
     * The contract this revision was recorded under. New revisions use the current contract; a revision
     * queued by an installed 0.1.0 build before upgrade keeps 0.1.0 so its replay still satisfies the rules.
     */
    val schemaVersion: String = FirestoreObservationMapper.SCHEMA_VERSION,
)

object CanonicalIds {
    fun measurement(revisionId: RevisionId, parameterCode: String): MeasurementId {
        val bytes = MessageDigest.getInstance("SHA-256")
            .digest("${revisionId.value}|$parameterCode".toByteArray(Charsets.UTF_8))
            .copyOfRange(0, 16)
        bytes[6] = ((bytes[6].toInt() and 0x0f) or 0x50).toByte()
        bytes[8] = ((bytes[8].toInt() and 0x3f) or 0x80).toByte()
        return MeasurementId(UUID(
            bytes.take(8).fold(0L) { acc, byte -> (acc shl 8) or (byte.toLong() and 0xff) },
            bytes.drop(8).fold(0L) { acc, byte -> (acc shl 8) or (byte.toLong() and 0xff) },
        ).toString())
    }
}

object EasternTime {
    val zone: ZoneId = ZoneId.of("America/New_York")
    fun display(epochMillis: Long): ZonedDateTime = Instant.ofEpochMilli(epochMillis).atZone(zone)
    fun replaceDate(epochMillis: Long, year: Int, monthOneBased: Int, day: Int): Long =
        display(epochMillis).withYear(year).withMonth(monthOneBased).withDayOfMonth(day).toInstant().toEpochMilli()
    fun replaceTime(epochMillis: Long, hour: Int, minute: Int): Long =
        display(epochMillis).withHour(hour).withMinute(minute).withSecond(0).withNano(0).toInstant().toEpochMilli()
    fun offsetString(epochMillis: Long): String = display(epochMillis).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
}

fun ObservationDraft.toCanonicalSnapshot(ownerUid: String, appVersion: String, submittedAt: Long = System.currentTimeMillis(), forDraft: Boolean = false): CanonicalObservationSnapshot {
    require(this.ownerUid == ownerUid) { "Draft owner does not match authenticated user" }
    require(ownerUid.isNotBlank()) { "Authenticated owner is required" }
    require(revisionNo >= 1) { "Revision number must be positive" }
    val siteId = requireNotNull(siteId) { "Sampling site is required" }
    val latitude = requireNotNull(latitude) { "GPS latitude is required" }
    val longitude = requireNotNull(longitude) { "GPS longitude is required" }
    val accuracy = requireNotNull(accuracyMeters) { "GPS accuracy is required" }
    require(latitude in -90.0..90.0 && longitude in -180.0..180.0 && !(latitude == 0.0 && longitude == 0.0)) { "Valid field GPS is required" }
    require(accuracy.isFinite() && accuracy >= 0) { "GPS accuracy must be finite and non-negative" }
    val test = requireNotNull(testType) { "Test type is required" }
    require(test != TestType.Other || testTypeOther.isNotBlank()) { "Other test type requires a description" }
    require(collector.isNotBlank()) { "Collector display name is required" }
    require(visualObservationsComplete) { VISUAL_OBSERVATIONS_REQUIRED }
    siteContextProblem?.let { throw IllegalArgumentException(it) }
    require(forDraft || !labResultsPending) { "Complete laboratory results before submitting for review" }
    require(requiredComplete) { "Measurements do not meet the production validation profile" }
    attachments.forEach { attachment ->
        require(attachment.ownerUid == ownerUid && attachment.submissionId == submissionId && attachment.revisionId == revisionId) { "Attachment identity does not match this revision" }
        require(attachment.sizeBytes in 1..50L * 1024 * 1024) { "Attachment size is invalid" }
        require(attachment.contentType in setOf("image/jpeg", "image/png", "image/heic", "audio/mp4", "audio/m4a", "application/pdf")) { "Attachment type is not allowed" }
    }
    val now = System.currentTimeMillis()
    val problems = MeasurementKind.entries.mapNotNull { kind -> measurementProblem(kind, now)?.let { kind to it } }
    if (!forDraft) problems.firstOrNull()?.let { (_, message) -> throw IllegalArgumentException(message) }
    // A cloud draft carries only values that are already complete. Anything still unusable (a lab
    // result without its analysis time, say) stays in the local draft until it is finished, so one
    // incomplete entry never blocks synchronizing the rest of the field record.
    val incomplete = if (forDraft) problems.map { it.first }.toSet() else emptySet()
    val temperatureText = if (MeasurementKind.Temperature in incomplete) "" else values[MeasurementKind.Temperature].orEmpty().trim()
    val temperatureRaw = temperatureText.takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    val temperatureUnit = selectedUnit(MeasurementKind.Temperature)
    val tempC = temperatureRaw?.let { temperatureUnit.convert(it, Units.Celsius) }
    val tempF = tempC?.let { Units.Celsius.convert(it, Units.Fahrenheit) }
    val methodName = canonicalMethod
    val instrumentName = canonicalInstrument
    val airRaw = airTemperature.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    val airC = airRaw?.let { BigDecimal.valueOf(airTemperatureUnit.convert(it, Units.Celsius)).setScale(12, RoundingMode.HALF_EVEN).stripTrailingZeros().toDouble() }
    val canonicalMeasurements = values.mapNotNull { (kind, raw) ->
        if (kind == MeasurementKind.Temperature || raw.isBlank() || kind in incomplete) return@mapNotNull null
        val spec = ProductionMeasurementCatalog.spec(kind)
        require(spec.support == ProductionSupport.FULLY_SUPPORTED) { "${kind.title} is not enabled by the production contract" }
        val entered = requireNotNull(raw.toDoubleOrNull()) { "${kind.title} must be numeric" }
        require(entered.isFinite()) { "${kind.title} must be finite" }
        val selected = selectedUnit(kind)
        val canonicalUnit = kind.units.first()
        val canonical = BigDecimal.valueOf(selected.convert(entered, canonicalUnit)).setScale(12, RoundingMode.HALF_EVEN).stripTrailingZeros().toDouble()
        val analysis = if (kind.needsAnalysisProvenance) requireNotNull(analysisDetails[kind]) { "Record the analysis method and time for ${kind.title}." } else null
        // Without recorded provenance, only a field method category establishes stage and time.
        val fieldAtSampling = analysis == null && test.establishesFieldAnalysis
        CanonicalMeasurement(
            id = CanonicalIds.measurement(revisionId, requireNotNull(spec.parameterCode)),
            kind = kind,
            parameterCode = spec.parameterCode,
            displayName = kind.title,
            enteredValue = entered,
            enteredUnitId = selected.id,
            enteredUnit = selected.menuTitle,
            value = canonical,
            unitCode = requireNotNull(spec.canonicalUnit),
            analysisStage = analysis?.stage?.name ?: AnalysisStage.FIELD.name.takeIf { fieldAtSampling },
            analysisMethod = analysis?.method?.trim() ?: methodName,
            analysisInstrument = (analysis?.instrument ?: instrumentName).trim().ifEmpty { null },
            analyzedAt = analysis?.let { requireNotNull(it.analyzedAt) } ?: collectedAt.takeIf { fieldAtSampling },
            fieldExceptionReason = fieldExceptionReason(kind),
        )
    }.sortedBy { it.kind.ordinal }

    return CanonicalObservationSnapshot(
        submissionId, eventId, revisionId, revisionNo, ownerUid, SiteId(siteId), createdAt, collectedAt,
        submittedAt, latitude, longitude, accuracy, collector.trim(), test.label, testTypeOther.trim().ifBlank { null },
        methodName, instrumentName, notes.trim().ifBlank { null }, temperatureRaw,
        if (temperatureRaw == null) null else if (temperatureUnit == Units.Celsius) "C" else "F", tempC, tempF, canonicalMeasurements,
        attachments, appVersion, isCorrection, weatherCondition, waterColor, flowCondition,
        if (forDraft) collectionStage.name else if (collectionStage == CollectionStage.LAB_COMPLETED) "LAB_COMPLETED" else "READY_FOR_REVIEW",
        waterClarity = waterClarity, precipitation = precipitation,
        riparianBuffer = riparianBuffer.ifBlank { null },
        airTemperatureEnteredValue = airRaw,
        airTemperatureEnteredUnit = airRaw?.let { if (airTemperatureUnit == Units.Celsius) "C" else "F" },
        airTempC = airC,
        collectorOrganization = organization.trim().ifBlank { null },
    )
}

const val VISUAL_OBSERVATIONS_REQUIRED = "Choose weather, water clarity, flow condition, and precipitation. Unknown is allowed."

object FirestoreObservationMapper {
    /** Schema 0.3.0: supervisor email 2026-10-20 visual inspection, optional site context, ORP retired. */
    const val SCHEMA_VERSION = "0.3.0"
    /** Contract of installed 0.2.0 builds; only replayed for revisions they queued before upgrading. */
    const val PREVIOUS_SCHEMA_VERSION = "0.2.0"
    /** Original contract of installed 0.1.0 builds; only replayed for revisions they queued offline. */
    const val LEGACY_SCHEMA_VERSION = "0.1.0"

    private fun schemaVersion(snapshot: CanonicalObservationSnapshot): String = snapshot.schemaVersion.also {
        require(it == SCHEMA_VERSION || it == PREVIOUS_SCHEMA_VERSION || it == LEGACY_SCHEMA_VERSION) { "Unsupported schema version $it" }
    }

    /**
     * firebase/firestore.rules requires `submitted_at == request.time` on every collector-authored
     * submission and revision write, so the value has to be the trusted server sentinel rather than a
     * client clock reading. Drafts keep writing null until the record is actually submitted.
     */
    private fun submittedAt(status: String): Any? = if (status == "DRAFT") null else FieldValue.serverTimestamp()

    fun submission(snapshot: CanonicalObservationSnapshot, status: String): Map<String, Any?> = mapOf(
        "submission_id" to snapshot.submissionId.value,
        "event_id" to snapshot.eventId.value,
        "collector_user_id" to snapshot.ownerUid,
        "site_id" to snapshot.siteId.value,
        "status" to status,
        "current_revision_id" to snapshot.revisionId.value,
        "current_revision_no" to snapshot.revisionNo,
        "latest_collected_at" to Timestamp(Date(snapshot.collectedAt)),
        "created_at" to Timestamp(Date(snapshot.createdAt)),
        "updated_at" to Timestamp(Date(snapshot.submittedAt)),
        "submitted_at" to submittedAt(status),
        "schema_version" to schemaVersion(snapshot),
        "mobile_app_version" to snapshot.appVersion,
    )

    fun revision(snapshot: CanonicalObservationSnapshot, status: String): Map<String, Any?> {
        val legacy = schemaVersion(snapshot) == LEGACY_SCHEMA_VERSION
        val current = schemaVersion(snapshot) == SCHEMA_VERSION
        // A 0.1.0 revision predates the collection stage and may predate the visual observations: an
        // observation the old build never recorded is written as null, not as a placeholder (as on iOS).
        fun observed(value: String): String? = if (legacy) value.ifBlank { null } else value
        val fields = linkedMapOf<String, Any?>(
            "revision_id" to snapshot.revisionId.value,
            "revision_no" to snapshot.revisionNo,
            "submission_id" to snapshot.submissionId.value,
            "event_id" to snapshot.eventId.value,
            "collector_user_id" to snapshot.ownerUid,
            "site_id" to snapshot.siteId.value,
            "revision_status" to status,
            "created_at" to Timestamp(Date(snapshot.createdAt)),
            "submitted_at" to submittedAt(status),
            "collected_at" to Timestamp(Date(snapshot.collectedAt)),
            "time_known" to true,
            "time_imputed" to false,
            "latitude" to snapshot.latitude,
            "longitude" to snapshot.longitude,
            "location" to GeoPoint(snapshot.latitude, snapshot.longitude),
            "gps_accuracy_m" to snapshot.gpsAccuracyM,
            "site_distance_m" to null,
            "weather_condition" to observed(snapshot.weatherCondition),
            // 0.3.0 no longer records Water Color; the key stays as an explicit null.
            "water_color" to if (current) null else observed(snapshot.waterColor),
            "flow_condition" to observed(snapshot.flowCondition),
            "collection_stage" to snapshot.collectionStage,
            "data_collected_by" to snapshot.collectorDisplayName,
            "test_type" to snapshot.testType,
            "test_type_other" to snapshot.testTypeOther,
            "method_name" to snapshot.methodName,
            "instrument_name" to snapshot.instrumentName.ifBlank { null },
            "instrument_other" to null,
            "temp_entered_value" to snapshot.temperatureEnteredValue,
            "temp_entered_unit" to snapshot.temperatureEnteredUnit,
            "temp_c" to snapshot.tempC,
            "temp_f" to snapshot.tempF,
            "field_notes_original" to snapshot.fieldNotes,
            "schema_version" to schemaVersion(snapshot),
            "mobile_app_version" to snapshot.appVersion,
        )
        if (legacy) fields.remove("collection_stage")
        // 0.3.0 visual inspection and optional site context. Earlier contracts never carry these keys.
        if (current) {
            fields["water_clarity"] = snapshot.waterClarity
            fields["precipitation"] = snapshot.precipitation
            fields["riparian_buffer"] = snapshot.riparianBuffer
            fields["air_temp_entered_value"] = snapshot.airTemperatureEnteredValue
            fields["air_temp_entered_unit"] = snapshot.airTemperatureEnteredUnit
            fields["air_temp_c"] = snapshot.airTempC
            fields["collector_organization"] = snapshot.collectorOrganization
        }
        return fields
    }

    fun measurement(snapshot: CanonicalObservationSnapshot, value: CanonicalMeasurement): Map<String, Any?> =
        if (schemaVersion(snapshot) == LEGACY_SCHEMA_VERSION) legacyMeasurement(snapshot, value) else mapOf(
        "measurement_id" to value.id.value,
        "parameter_code" to value.parameterCode,
        "display_name" to value.displayName,
        "value" to value.value,
        "unit_code" to value.unitCode,
        "entered_value" to value.enteredValue,
        "entered_unit_code" to value.enteredUnitId,
        "method_name" to value.analysisMethod,
        "instrument_name" to value.analysisInstrument?.ifBlank { null },
        "qualifier" to null,
        "notes" to null,
        // entered_at stays the sampling time on both platforms; analyzed_at carries the analysis time
        // (null with a null stage when the method category does not establish where it was analyzed).
        "entered_at" to Timestamp(Date(snapshot.collectedAt)),
        "analysis_stage" to value.analysisStage,
        "analyzed_at" to value.analyzedAt?.let { Timestamp(Date(it)) },
        "field_exception_reason" to value.fieldExceptionReason,
    )

    // The 0.1.0 measurement shape: the revision's recorded method and (required) instrument, and none of
    // the analysis provenance fields, which the rules reject on a 0.1.0 revision.
    private fun legacyMeasurement(snapshot: CanonicalObservationSnapshot, value: CanonicalMeasurement): Map<String, Any?> = mapOf(
        "measurement_id" to value.id.value,
        "parameter_code" to value.parameterCode,
        "display_name" to value.displayName,
        "value" to value.value,
        "unit_code" to value.unitCode,
        "entered_value" to value.enteredValue,
        "entered_unit_code" to value.enteredUnitId,
        "method_name" to snapshot.methodName,
        "instrument_name" to snapshot.instrumentName,
        "qualifier" to null,
        "notes" to null,
        "entered_at" to Timestamp(Date(snapshot.collectedAt)),
    )

    fun attachment(snapshot: CanonicalObservationSnapshot, value: ObservationAttachment, storagePath: String): Map<String, Any?> = mapOf(
        "attachment_id" to value.id.value,
        "storage_path" to storagePath,
        "content_type" to value.contentType,
        "size_bytes" to value.sizeBytes,
        "kind" to value.kind.name,
        "caption" to value.caption,
        "created_at" to Timestamp(Date(value.createdAt)),
    )
}

fun Timestamp.isoInstant(): String = toDate().toInstant().toString()
