package org.watershed.pawatershedwatch

import com.google.firebase.Timestamp
import java.util.Date

/**
 * The collector's own correction draft N+1 as the server holds it. A phone with no local copy of a
 * correction it began (after a reinstall, on a second phone, or after the local copy was removed) opens
 * this one and keeps its revision ID, instead of starting another draft beside it.
 */
data class RemoteCorrectionDraft(
    val revisionId: RevisionId,
    val revisionNo: Int,
    val createdAt: Long,
    val collectedAt: Long,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val accuracyMeters: Double? = null,
    val collector: String = "",
    val testType: String = "",
    val testTypeOther: String? = null,
    val method: String = "",
    val instrument: String? = null,
    val notes: String? = null,
    val weatherCondition: String? = null,
    val flowCondition: String? = null,
    val waterClarity: String? = null,
    val precipitation: String? = null,
    val riparianBuffer: String? = null,
    val airTemperatureEnteredValue: Double? = null,
    val airTemperatureEnteredUnit: String? = null,
    val organization: String? = null,
    val collectionStage: String? = null,
    val temperatureEnteredValue: Double? = null,
    val temperatureEnteredUnit: String? = null,
    val readings: List<Reading> = emptyList(),
    /** When the server last stored a write to the visit (the parent's updated_at). */
    val serverSavedAt: Long? = null,
) {
    data class Reading(
        val parameterCode: String,
        val enteredValue: Double,
        val enteredUnitId: String,
        val analysisStage: String? = null,
        val analysisMethod: String? = null,
        val analysisInstrument: String? = null,
        val analyzedAt: Long? = null,
        val fieldExceptionReason: String? = null,
    )

    companion object {
        /**
         * The newest of several N+1 drafts by created_at, as the lab picks it. Equal times fall back to the
         * revision ID so every reader picks the same one.
         */
        fun newest(candidates: List<Pair<String, Long?>>): String? =
            candidates.maxWithOrNull(compareBy<Pair<String, Long?>> { it.second ?: Long.MIN_VALUE }.thenBy { it.first })?.first

        /** Reads a revision document and its measurements, or null when it is not a usable draft. */
        fun parse(id: String, revision: Map<String, Any?>, measurements: List<Map<String, Any?>>, serverSavedAt: Long?): RemoteCorrectionDraft? {
            if (runCatching { java.util.UUID.fromString(id) }.isFailure) return null
            if (revision["revision_status"] != "DRAFT") return null
            val number = (revision["revision_no"] as? Number)?.toInt() ?: return null
            val created = millis(revision["created_at"]) ?: return null
            val collected = millis(revision["collected_at"]) ?: return null
            return RemoteCorrectionDraft(
                revisionId = RevisionId(id), revisionNo = number, createdAt = created, collectedAt = collected,
                latitude = double(revision["latitude"]), longitude = double(revision["longitude"]),
                accuracyMeters = double(revision["gps_accuracy_m"]),
                collector = revision["data_collected_by"] as? String ?: "",
                testType = revision["test_type"] as? String ?: "",
                testTypeOther = revision["test_type_other"] as? String,
                method = revision["method_name"] as? String ?: "",
                instrument = revision["instrument_name"] as? String,
                notes = revision["field_notes_original"] as? String,
                weatherCondition = revision["weather_condition"] as? String,
                flowCondition = revision["flow_condition"] as? String,
                waterClarity = revision["water_clarity"] as? String,
                precipitation = revision["precipitation"] as? String,
                riparianBuffer = revision["riparian_buffer"] as? String,
                airTemperatureEnteredValue = double(revision["air_temp_entered_value"]),
                airTemperatureEnteredUnit = revision["air_temp_entered_unit"] as? String,
                organization = revision["collector_organization"] as? String,
                collectionStage = revision["collection_stage"] as? String,
                temperatureEnteredValue = double(revision["temp_entered_value"]),
                temperatureEnteredUnit = revision["temp_entered_unit"] as? String,
                readings = measurements.mapNotNull { row ->
                    val code = row["parameter_code"] as? String ?: return@mapNotNull null
                    val entered = double(row["entered_value"]) ?: return@mapNotNull null
                    Reading(
                        code, entered, row["entered_unit_code"] as? String ?: "",
                        analysisStage = row["analysis_stage"] as? String,
                        analysisMethod = row["method_name"] as? String,
                        analysisInstrument = row["instrument_name"] as? String,
                        analyzedAt = millis(row["analyzed_at"]),
                        fieldExceptionReason = row["field_exception_reason"] as? String,
                    )
                },
                serverSavedAt = serverSavedAt,
            )
        }

        private fun millis(value: Any?): Long? = when (value) {
            is Timestamp -> value.toDate().time
            is Date -> value.time
            else -> null
        }

        private fun double(value: Any?): Double? = (value as? Number)?.toDouble()
    }
}

/**
 * The collector's own N+1 draft from the server, opened with its revision ID and creation time so later
 * saves update that draft. Values come from the server copy, not from revision N, so an edit made on
 * another phone or before a reinstall is never replaced by the older submitted values. Null when the
 * server draft is not this record's next revision.
 */
internal fun ObservationRecord.correctionDraft(server: RemoteCorrectionDraft): ObservationDraft? {
    if (server.revisionNo != revision + 1) return null
    val base = toDraft(server.revisionId, revision + 1, correction = true)
    val test = TestType.entries.firstOrNull { it.label == server.testType } ?: testType
    val values = mutableMapOf<MeasurementKind, String>()
    val units = mutableMapOf<MeasurementKind, String>()
    val analysis = mutableMapOf<MeasurementKind, AnalysisProvenance>()
    server.temperatureEnteredValue?.let {
        values[MeasurementKind.Temperature] = formatEntry(it)
        units[MeasurementKind.Temperature] = if (server.temperatureEnteredUnit == "F") Units.Fahrenheit.id else Units.Celsius.id
    }
    for (reading in server.readings) {
        val kind = ProductionMeasurementCatalog.entries.firstOrNull { it.parameterCode == reading.parameterCode }?.kind ?: continue
        if (kind == MeasurementKind.Temperature) continue
        values[kind] = formatEntry(reading.enteredValue)
        units[kind] = kind.units.firstOrNull { it.id == reading.enteredUnitId }?.id ?: kind.units.first().id
        val stage = reading.analysisStage?.let { name -> AnalysisStage.entries.firstOrNull { it.name == name } }
        if (kind.needsAnalysisProvenance && stage != null) {
            analysis[kind] = AnalysisProvenance(
                stage, reading.analysisMethod.orEmpty(), reading.analysisInstrument.orEmpty(), reading.analyzedAt, reading.fieldExceptionReason.orEmpty(),
            )
        }
    }
    val stage = server.collectionStage?.let { name -> CollectionStage.entries.firstOrNull { it.name == name } } ?: CollectionStage.FIELD_COLLECTED
    // The server holds it because the field collection was saved; a lab-completed copy says so too.
    val saved = server.serverSavedAt ?: server.createdAt
    val notes = server.notes.orEmpty()
    val source = PositionNote.source(notes)
    return base.copy(
        createdAt = server.createdAt,
        collectedAt = server.collectedAt,
        collector = server.collector.ifBlank { collector },
        weatherCondition = server.weatherCondition.orEmpty(),
        flowCondition = server.flowCondition.orEmpty(),
        waterClarity = server.waterClarity.orEmpty(),
        precipitation = server.precipitation.orEmpty(),
        riparianBuffer = server.riparianBuffer.orEmpty(),
        airTemperature = server.airTemperatureEnteredValue?.let(::formatEntry).orEmpty(),
        airTemperatureUnitId = if (server.airTemperatureEnteredUnit == "F") Units.Fahrenheit.id else Units.Celsius.id,
        organization = server.organization.orEmpty(),
        latitude = server.latitude,
        longitude = server.longitude,
        accuracyMeters = server.accuracyMeters,
        gpsState = when {
            server.accuracyMeters == null -> GpsState.Unavailable
            source.isManual -> GpsState.Manual
            server.accuracyMeters <= TARGET_ACCURACY_M -> GpsState.Good
            else -> GpsState.Poor
        },
        locationSource = source,
        testType = test,
        testTypeOther = server.testTypeOther ?: if (test == TestType.Other) server.method else "",
        method = server.method,
        instrument = server.instrument.orEmpty(),
        values = values,
        unitIds = units,
        analysisDetails = analysis,
        notes = PositionNote.strip(notes),
        collectionStage = stage,
        fieldCollectedAt = saved,
        labCompletedAt = saved.takeIf { stage == CollectionStage.LAB_COMPLETED },
        baseRevision = revision,
        lastSavedAt = saved,
    )
}
