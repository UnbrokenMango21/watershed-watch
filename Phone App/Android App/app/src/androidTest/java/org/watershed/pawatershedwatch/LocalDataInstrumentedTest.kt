package org.watershed.pawatershedwatch

import androidx.room.Room
import androidx.room.testing.MigrationTestHelper
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LocalDataInstrumentedTest {
    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()
    private val db = Room.inMemoryDatabaseBuilder(context, WatershedDatabase::class.java).allowMainThreadQueries().build()
    private val repository = RoomMobileRepository(db)

    @get:Rule
    val migration = MigrationTestHelper(InstrumentationRegistry.getInstrumentation(), WatershedDatabase::class.java)

    @After
    fun close() = db.close()

    @Test
    fun migrationSixToSevenPreservesSiteHistoryButRequiresCatalogVerification() {
        val name = "catalog-migration-${System.nanoTime()}"
        migration.createDatabase(name, 6).use {
            it.execSQL("INSERT INTO sites VALUES ('OLD','Historic Creek','County','Creek',40,-77,1,1)")
        }
        migration.runMigrationsAndValidate(name, 7, true, WatershedDatabase.MIGRATION_6_7).use {
            it.query("SELECT name, selection_scope FROM sites WHERE site_id='OLD'").use { row ->
                assertTrue(row.moveToFirst())
                assertEquals("Historic Creek", row.getString(0))
                assertTrue(row.isNull(1))
            }
        }
    }

    @Test
    fun refreshedCatalogRemovesSelectionWithoutDeletingHistoricalSiteNames() = runBlocking {
        val old = CachedSiteEntity("OLD", "Historical sampling site", "Centre", "Spring Creek", 40.8, -77.8, true, 1)
        val current = CachedSiteEntity("CURRENT", "Current sampling site", "Centre", "Spring Creek", 40.81, -77.81, true, 2, "live/user")
        db.dao().putSites(listOf(old))
        db.dao().replaceActiveSites(listOf(current))
        assertEquals(listOf("CURRENT"), db.dao().sites("live/user").map { it.siteId })
        assertEquals("Historical sampling site", db.dao().site("OLD")?.name)
        assertFalse(requireNotNull(db.dao().site("OLD")).active)
        db.dao().replaceActiveSites(emptyList())
        assertTrue(db.dao().sites("live/user").isEmpty())
        assertNotNull(db.dao().site("CURRENT"))
    }

    @Test
    fun ownerIsolationRetryIdentityAndCorrectionHistorySurviveRoom() = runBlocking {
        db.dao().putSites(listOf(CachedSiteEntity("SITE-1", "Spring Creek at Houserville Road Bridge", "Centre County", "Spring Creek", 40.8, -77.8, true, 1)))
        val original = validDraft("owner-a")
        repository.saveDraft(original)

        assertEquals(original, repository.loadDraft("owner-a"))
        assertNull(repository.loadDraft("owner-b"))
        val submitted = repository.persistSubmission(original, WorkflowState.Submitted, SyncState.Waiting, "Original field record")
        assertEquals(original.eventId, submitted.eventId)
        assertEquals(original.revisionId, submitted.currentRevisionId)
        assertEquals(CanonicalIds.measurement(original.revisionId, "DO_MG_L").value, db.dao().measurements("owner-a", original.revisionId.value).first { it.parameterCode == "DO_MG_L" }.measurementId)
        assertEquals(original.revisionId.value, db.dao().queue("owner-a", original.submissionId.value)?.revisionId)
        assertEquals(FirestoreObservationMapper.SCHEMA_VERSION, db.dao().revision("owner-a", original.revisionId.value)?.schemaVersion)
        assertEquals(0, repository.loadRecords("owner-b").size)

        repository.updateRemoteState("owner-a", original.submissionId, WorkflowState.NeedsCorrection, SyncState.Synced, "Verify dissolved oxygen transcription")
        val revision2 = original.copy(
            revisionId = RevisionId.new(), revisionNo = 2, isCorrection = true, baseRevision = 1,
            sourceRecordId = original.submissionId.value, correctionReason = "Verify dissolved oxygen transcription",
            revisionNote = "Checked original instrument export", values = original.values + (MeasurementKind.DissolvedOxygen to "9.1"),
        )
        repository.saveDraft(revision2)
        val corrected = repository.persistSubmission(revision2, WorkflowState.Resubmitted, SyncState.Waiting, revision2.revisionNote)

        repository.updateRemoteState("owner-a", original.submissionId, WorkflowState.NeedsCorrection, SyncState.Synced,
            correctionReason = "Late response for the original", revisionId = original.revisionId)
        val pendingCorrection = repository.loadRecords("owner-a").single()
        assertEquals(SyncState.Waiting, pendingCorrection.sync)
        assertEquals(WorkflowState.Resubmitted, pendingCorrection.workflow)
        assertEquals(original.submissionId.value, corrected.id)
        assertEquals(original.eventId, corrected.eventId)
        assertEquals(2, corrected.revision)
        assertEquals(listOf(1, 2), db.dao().revisions("owner-a", original.submissionId.value).map(RevisionEntity::revisionNo))
        assertEquals("corrections use the current contract", FirestoreObservationMapper.SCHEMA_VERSION, db.dao().revision("owner-a", revision2.revisionId.value)?.schemaVersion)
        assertEquals(9.0, db.dao().measurements("owner-a", original.revisionId.value).first { it.parameterCode == "DO_MG_L" }.rawValue.toDouble(), 0.0)
        assertEquals(9.1, db.dao().measurements("owner-a", revision2.revisionId.value).first { it.parameterCode == "DO_MG_L" }.rawValue.toDouble(), 0.0)
    }

    @Test
    fun migrationTwoToFourPreservesRowsAndAddsAttachmentAndValidationContracts() {
        val name = "migration-${System.nanoTime()}"
        migration.createDatabase(name, 2).apply {
            execSQL("INSERT INTO attachments (attachment_id, owner_uid, revision_id, local_path, content_type, kind, caption, created_at, transfer_state) VALUES ('a1','owner-a','r1','/tmp/a.jpg','image/jpeg','SITE_PHOTO',NULL,1,'LOCAL_ONLY')")
            close()
        }
        migration.runMigrationsAndValidate(name, 4, true, WatershedDatabase.MIGRATION_2_3, WatershedDatabase.MIGRATION_3_4).use { migrated ->
            migrated.query("SELECT submission_id, size_bytes, remote_storage_path, last_error FROM attachments WHERE attachment_id='a1'").use { cursor ->
                assertNotNull(cursor)
                cursor.moveToFirst()
                assertEquals("", cursor.getString(0))
                assertEquals(0L, cursor.getLong(1))
                assertNull(cursor.getString(2))
                assertNull(cursor.getString(3))
            }
        }
        context.deleteDatabase(name)
    }

    @Test
    fun migrationFourToFivePreservesHistoricalTemperatureAndAllowsMissingNewValues() {
        val name = "science-migration-${System.nanoTime()}"
        migration.createDatabase(name, 4).apply {
            execSQL("INSERT INTO revisions (revision_id, submission_id, event_id, revision_no, owner_uid, site_id, created_at, collected_at, submitted_at, collector, latitude, longitude, accuracy_m, test_type, test_type_other, method, instrument, notes, temp_entered_value, temp_entered_unit, temp_c, temp_f, workflow_state, revision_note, app_version) VALUES ('r1','s1','e1',1,'owner-a','site1',1,2,3,'Historical Collector',40.8,-77.8,4,'Penn State Lab',NULL,'Grab sample','Lab',NULL,20,'C',20,68,'Submitted','Original','1.0.0')")
            execSQL("INSERT INTO measurements (revision_id, kind, measurement_id, owner_uid, parameter_code, raw_value, raw_unit_id, canonical_value, canonical_unit) VALUES ('r1','Nitrate','m1','owner-a','NITRATE_MG_L','1.2','mg-n-l',1.2,'mg/L as N')")
            close()
        }
        migration.runMigrationsAndValidate(name, 5, true, WatershedDatabase.MIGRATION_4_5).use { migrated ->
            migrated.query("SELECT collector, temp_c, weather_condition, schema_version FROM revisions WHERE revision_id='r1'").use { cursor ->
                assertTrue(cursor.moveToFirst()); assertEquals("Historical Collector", cursor.getString(0)); assertEquals(20.0, cursor.getDouble(1), 0.0); assertEquals("", cursor.getString(2))
                // Queued by an installed 0.1.0 build, so it replays under the original contract.
                assertEquals("0.1.0", cursor.getString(3))
            }
            migrated.execSQL("UPDATE revisions SET temp_entered_value=NULL,temp_entered_unit=NULL,temp_c=NULL,temp_f=NULL WHERE revision_id='r1'")
            migrated.query("SELECT temp_c FROM revisions WHERE revision_id='r1'").use { cursor -> cursor.moveToFirst(); assertTrue(cursor.isNull(0)) }
            // Historical measurements survive with provenance left missing, never invented.
            migrated.query("SELECT raw_value, canonical_value, analysis_stage, analysis_method, analysis_instrument, analyzed_at, field_exception_reason FROM measurements WHERE revision_id='r1' AND kind='Nitrate'").use { cursor ->
                assertTrue(cursor.moveToFirst())
                assertEquals("1.2", cursor.getString(0)); assertEquals(1.2, cursor.getDouble(1), 0.0)
                (2..6).forEach { column -> assertTrue("column $column should be NULL", cursor.isNull(column)) }
            }
            migrated.execSQL("UPDATE measurements SET analysis_stage='LAB', analysis_method='EPA 353.2', analyzed_at=5 WHERE revision_id='r1'")
            migrated.query("SELECT analysis_stage, analyzed_at FROM measurements WHERE revision_id='r1'").use { cursor ->
                assertTrue(cursor.moveToFirst()); assertEquals("LAB", cursor.getString(0)); assertEquals(5L, cursor.getLong(1))
            }
        }
        context.deleteDatabase(name)
    }

    @Test
    fun pendingLabDraftAndVisualOnlySubmissionPersistWithoutInventedTemperature() = runBlocking {
        db.dao().putSites(listOf(CachedSiteEntity("SITE-1", "Test site", "Centre", "Spring Creek", 40.8, -77.8, true, 1)))
        // Room keeps a unit choice on its value row, and the app never holds a unit without a value
        // (changeUnit always writes the value too), so a draft with no values has no unit choices.
        val pending = validDraft("owner-a").copy(values = emptyMap(), unitIds = emptyMap(), labResultsPending = true, collectionStage = CollectionStage.LAB_PENDING, fieldCollectedAt = 123)
        repository.saveDraft(pending)
        assertEquals(pending, repository.loadDraft("owner-a"))
        val ready = pending.copy(labResultsPending = false, collectionStage = CollectionStage.LAB_COMPLETED, labCompletedAt = 456)
        val record = repository.persistSubmission(ready, WorkflowState.Submitted, SyncState.Waiting, "Completed")
        assertEquals(pending.submissionId.value, record.id); assertTrue(record.measurements.isEmpty())
        assertNull(db.dao().revision("owner-a", ready.revisionId.value)?.tempC)
        assertEquals("Unknown", record.waterClarity)
        assertEquals("Unknown", record.precipitation)
    }

    @Test
    fun migrationFiveToSixKeepsEarlierRecordsAndAddsBlankSchemaThreeFields() {
        val name = "schema-three-migration-${System.nanoTime()}"
        migration.createDatabase(name, 5).apply {
            execSQL("INSERT INTO revisions (revision_id, submission_id, event_id, revision_no, owner_uid, site_id, created_at, collected_at, submitted_at, collector, latitude, longitude, accuracy_m, test_type, test_type_other, method, instrument, notes, temp_entered_value, temp_entered_unit, temp_c, temp_f, workflow_state, revision_note, app_version, weather_condition, water_color, flow_condition, collection_stage, schema_version) VALUES ('r1','s1','e1',1,'owner-a','site1',1,2,3,'Collector',40.8,-77.8,4,'In-situ / Field Instrument',NULL,'Meter','',NULL,NULL,NULL,NULL,NULL,'Submitted','Original','1.0.0','Overcast','Light Brown','Moderate','READY_FOR_REVIEW','0.2.0')")
            close()
        }
        migration.runMigrationsAndValidate(name, 6, true, WatershedDatabase.MIGRATION_5_6).use { migrated ->
            migrated.query("SELECT weather_condition, water_color, flow_condition, schema_version, water_clarity, precipitation, riparian_buffer, air_temp_entered_value, air_temp_entered_unit, air_temp_c, collector_organization FROM revisions WHERE revision_id='r1'").use { cursor ->
                assertTrue(cursor.moveToFirst())
                // A revision queued by a 0.2.0 build keeps its own observations and replays as 0.2.0.
                assertEquals(listOf("Overcast", "Light Brown", "Moderate", "0.2.0"), (0..3).map(cursor::getString))
                (4..10).forEach { column -> assertTrue("column $column should be NULL", cursor.isNull(column)) }
            }
        }
        context.deleteDatabase(name)
    }

    @Test
    fun visualInspectionAndOptionalContextSurviveDraftReopenAndSubmission() = runBlocking {
        db.dao().putSites(listOf(CachedSiteEntity("SITE-1", "Test site", "Centre", "Spring Creek", 40.8, -77.8, true, 1)))
        val draft = validDraft("owner-a").copy(
            weatherCondition = "Light Rain", waterClarity = "Turbid/muddy", flowCondition = "High", precipitation = "Heavy",
            riparianBuffer = "Fair (25-50%)", airTemperature = "41", airTemperatureUnitId = Units.Fahrenheit.id, organization = "Example University",
        )
        repository.saveDraft(draft)
        assertEquals(draft, repository.loadDraft("owner-a"))
        val record = repository.persistSubmission(draft, WorkflowState.Submitted, SyncState.Waiting, "Submitted")
        assertEquals(listOf("Light Rain", "Turbid/muddy", "High", "Heavy", "Fair (25-50%)", "41", Units.Fahrenheit.id, "Example University"),
            listOf(record.weatherCondition, record.waterClarity, record.flowCondition, record.precipitation, record.riparianBuffer, record.airTemperature, record.airTemperatureUnitId, record.organization))
        val revision = requireNotNull(db.dao().revision("owner-a", draft.revisionId.value))
        assertEquals("0.3.0", revision.schemaVersion)
        assertEquals(5.0, revision.airTempC!!, 1e-9)
    }

    @Test
    fun laboratoryProvenanceSurvivesDraftReopenSubmissionAndCorrectionReadback() = runBlocking {
        db.dao().putSites(listOf(CachedSiteEntity("SITE-1", "Test site", "Centre", "Spring Creek", 40.8, -77.8, true, 1)))
        val sampled = System.currentTimeMillis() - 2 * 86_400_000L
        val analyzed = sampled + 26 * 3_600_000L
        val pending = validDraft("owner-a").copy(
            collectedAt = sampled, labResultsPending = true, collectionStage = CollectionStage.LAB_PENDING,
            values = validDraft("owner-a").values + (MeasurementKind.Nitrate to "1.2") + (MeasurementKind.Phosphate to "0.4"),
            unitIds = validDraft("owner-a").unitIds + (MeasurementKind.Nitrate to Units.MgNL.id) + (MeasurementKind.Phosphate to Units.MgPL.id),
            analysisDetails = mapOf(
                MeasurementKind.Nitrate to AnalysisProvenance(AnalysisStage.LAB, "EPA 353.2", "Penn State AASL", analyzed),
                MeasurementKind.Phosphate to AnalysisProvenance(AnalysisStage.FIELD, "Colorimetric kit", "", null, "Courier unavailable"),
            ),
        )
        repository.saveDraft(pending)
        // Reopening the same draft returns every provenance field, including the unfinished time.
        assertEquals(pending, repository.loadDraft("owner-a"))

        val ready = pending.copy(
            labResultsPending = false, collectionStage = CollectionStage.LAB_COMPLETED,
            analysisDetails = pending.analysisDetails + (MeasurementKind.Phosphate to pending.analysis(MeasurementKind.Phosphate).copy(analyzedAt = sampled + 60_000)),
        )
        val record = repository.persistSubmission(ready, WorkflowState.Submitted, SyncState.Waiting, "Completed")
        val rows = db.dao().measurements("owner-a", ready.revisionId.value).associateBy { it.kind }
        assertEquals("LAB", rows.getValue("Nitrate").analysisStage)
        assertEquals(analyzed, rows.getValue("Nitrate").analyzedAt)
        assertNull(rows.getValue("Nitrate").fieldExceptionReason)
        assertEquals("FIELD", rows.getValue("Phosphate").analysisStage)
        assertEquals("Courier unavailable", rows.getValue("Phosphate").fieldExceptionReason)
        assertEquals("FIELD", rows.getValue("Ph").analysisStage)
        assertEquals(sampled, rows.getValue("Ph").analyzedAt)
        assertEquals(analyzed, record.measurements.single { it.kind == MeasurementKind.Nitrate }.analysis?.analyzedAt)
        assertNull("field parameters carry no lab provenance", record.measurements.single { it.kind == MeasurementKind.Ph }.analysis)
    }

    @Test
    fun laboratoryTestTypePersistsNoInventedFieldProvenance() = runBlocking {
        db.dao().putSites(listOf(CachedSiteEntity("SITE-1", "Test site", "Centre", "Spring Creek", 40.8, -77.8, true, 1)))
        val ready = validDraft("owner-a").copy(testType = TestType.PennStateLab)
        repository.persistSubmission(ready, WorkflowState.Submitted, SyncState.Waiting, "Lab sample")
        val ph = db.dao().measurements("owner-a", ready.revisionId.value).associateBy { it.kind }.getValue("Ph")
        assertNull("a Penn State Lab pH has no recorded stage", ph.analysisStage)
        assertNull("a Penn State Lab pH has no recorded analysis time", ph.analyzedAt)
        assertNull(ph.fieldExceptionReason)
    }

    @Test
    fun fieldGpsRejectsStaleAndZeroFallbackCoordinates() {
        val current = android.location.Location("test").apply {
            latitude = 40.7934; longitude = -77.86; accuracy = 4.2f; elapsedRealtimeNanos = android.os.SystemClock.elapsedRealtimeNanos()
        }
        assertTrue(isUsableFieldFix(current))
        assertFalse(isUsableFieldFix(android.location.Location(current).apply { removeAccuracy() }))
        assertFalse(isUsableFieldFix(android.location.Location(current).apply { elapsedRealtimeNanos -= 31_000_000_000L }))
        assertFalse(isUsableFieldFix(android.location.Location(current).apply { latitude = 0.0; longitude = 0.0 }))
    }

    private fun validDraft(owner: String) = ObservationDraft(
        weatherCondition = "Unknown", waterClarity = "Unknown", flowCondition = "Unknown", precipitation = "Unknown",
        ownerUid = owner, siteId = "SITE-1", collector = "Maya Chen", latitude = 40.7934, longitude = -77.86,
        accuracyMeters = 4.2, gpsState = GpsState.Good, testType = TestType.FieldInstrument,
        method = "Calibrated multiparameter field meter", instrument = "YSI ProDSS · Unit 4412",
        values = mapOf(
            MeasurementKind.Temperature to "20", MeasurementKind.Ph to "7.2",
            MeasurementKind.DissolvedOxygen to "9", MeasurementKind.Conductivity to "350",
        ),
        unitIds = mapOf(
            MeasurementKind.Temperature to Units.Celsius.id,
            MeasurementKind.Ph to Units.Ph.id,
            MeasurementKind.DissolvedOxygen to Units.MgO2L.id,
            MeasurementKind.Conductivity to Units.UsCm.id,
        ),
    )
}
