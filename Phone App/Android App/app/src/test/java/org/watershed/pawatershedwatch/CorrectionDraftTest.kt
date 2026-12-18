package org.watershed.pawatershedwatch

import com.google.firebase.Timestamp
import java.util.Date
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Reusing the collector's own correction draft N+1 from the server, explaining desk-owned and paused
 * refusals, and keeping a visit with content from being removed as untouched. JVM unit tests only: the
 * Firestore query itself and the screens need an emulator or a device.
 */
class CorrectionDraftTest {
    private val site = Site("SITE-TEST-001", "Fixture Creek at Test Road", "Test County", "Fixture Run", 40.79, -77.86, true, "")
    private val sampled = 1_754_684_200_000L

    private fun record() = ObservationRecord(
        id = SubmissionId.new().value, ownerUid = "collector-a", site = site, collectedAt = sampled,
        collector = "Test Collector", testType = TestType.FieldInstrument, method = "Calibrated field meter", instrument = "Fixture meter",
        measurements = listOf(
            MeasurementValue(MeasurementKind.Ph, "7.2", Units.Ph.id),
            MeasurementValue(MeasurementKind.Nitrate, "1.2", Units.MgNL.id, AnalysisProvenance(AnalysisStage.LAB, "Ion chromatography", "IC-2", sampled + 86_400_000)),
        ),
        notes = "", attachments = emptyList(), workflow = WorkflowState.NeedsCorrection, sync = SyncState.Synced, revision = 1,
        correctionReason = "Check the pH reading", revisions = emptyList(), latitude = 40.7934, longitude = -77.86, accuracyMeters = 4.2,
        weatherCondition = "Unknown", flowCondition = "Unknown", waterClarity = "Unknown", precipitation = "Unknown",
    )

    private fun serverDraft(id: RevisionId = RevisionId.new(), number: Int = 2) = RemoteCorrectionDraft(
        revisionId = id, revisionNo = number, createdAt = 1_754_690_000_000L, collectedAt = sampled,
        latitude = 40.7934, longitude = -77.86, accuracyMeters = 4.2, collector = "Test Collector",
        testType = TestType.FieldInstrument.label, method = "Calibrated field meter", instrument = "Fixture meter",
        notes = "Rechecked the meter against the buffer.",
        weatherCondition = "Unknown", flowCondition = "Unknown", waterClarity = "Unknown", precipitation = "Unknown",
        collectionStage = "FIELD_COLLECTED", temperatureEnteredValue = 68.0, temperatureEnteredUnit = "F",
        readings = listOf(
            RemoteCorrectionDraft.Reading("PH", 7.6, Units.Ph.id, "FIELD", "Calibrated field meter"),
            RemoteCorrectionDraft.Reading("NITRATE_MG_L", 1.25, Units.MgNL.id, "LAB", "Ion chromatography", "IC-2", sampled + 90_000_000),
        ),
        serverSavedAt = 1_754_700_000_000L,
    )

    @Test fun aCorrectionWithNoLocalCopyContinuesTheServerDraftWithItsIdAndValues() {
        val record = record()
        val serverId = RevisionId.new()
        val draft = requireNotNull(record.correctionDraft(serverDraft(serverId)))
        assertEquals("the server draft's ID is reused, not a new one", serverId, draft.revisionId)
        assertEquals(1_754_690_000_000L, draft.createdAt)
        assertEquals(2, draft.revisionNo)
        assertEquals(SubmissionId(record.id), draft.submissionId)
        assertEquals(record.eventId, draft.eventId)
        assertTrue(draft.isCorrection)
        assertEquals(1, draft.baseRevision)
        assertEquals("Check the pH reading", draft.correctionReason)
        assertEquals("the server copy's edit, not revision 1's 7.2", "7.6", draft.values[MeasurementKind.Ph])
        assertEquals("68", draft.values[MeasurementKind.Temperature])
        assertEquals(Units.Fahrenheit.id, draft.unitIds[MeasurementKind.Temperature])
        assertEquals("1.25", draft.values[MeasurementKind.Nitrate])
        assertEquals(sampled + 90_000_000, draft.analysisDetails[MeasurementKind.Nitrate]?.analyzedAt)
        assertNull("a field parameter's provenance follows from the test type", draft.analysisDetails[MeasurementKind.Ph])
        assertEquals("Rechecked the meter against the buffer.", draft.notes)
        assertEquals(site.id, draft.siteId)
        // It is a saved field collection that already matches the server, so nothing is sent until an edit.
        assertEquals(1_754_700_000_000L, draft.fieldCollectedAt)
        assertEquals(1_754_700_000_000L, draft.lastSavedAt)
        val delivery = DraftDelivery(draft.id, Delivery.Received, null, draft.lastSavedAt, draft.lastSavedAt, draft.siteId)
        assertFalse(needsSending(draft, delivery))
        assertTrue(needsSending(draft.copy(lastSavedAt = draft.lastSavedAt + 1), delivery))
        assertNull(draft.sendBlocker)

        // The next save goes to the same revision on the server.
        val snapshot = draft.toCanonicalSnapshot("collector-a", "1.0.0", forDraft = true)
        assertEquals(serverId, snapshot.revisionId)
        assertTrue(snapshot.correction)
        assertEquals(7.6, snapshot.measurements.first { it.parameterCode == "PH" }.enteredValue, 0.0)
    }

    @Test fun aServerDraftForAnotherRevisionIsNeverOpened() {
        assertNull(record().correctionDraft(serverDraft(number = 5)))
    }

    @Test fun theNewestServerDraftIsChosenAsTheLabChoosesIt() {
        assertEquals("b", RemoteCorrectionDraft.newest(listOf("a" to 1_000L, "b" to 2_000L, "c" to null)))
        assertEquals("equal times pick the same one everywhere", "b", RemoteCorrectionDraft.newest(listOf("b" to 2_000L, "a" to 2_000L)))
        assertNull(RemoteCorrectionDraft.newest(emptyList()))
    }

    @Test fun onlyADraftRevisionIsRead() {
        val id = RevisionId.new().value
        val revision = mapOf<String, Any?>(
            "revision_status" to "DRAFT", "revision_no" to 3L, "created_at" to Timestamp(Date(1_000)), "collected_at" to Timestamp(Date(1_000)),
            "latitude" to 40.79, "longitude" to -77.86, "gps_accuracy_m" to 5L, "data_collected_by" to "Test Collector",
            "test_type" to "Penn State Lab", "method_name" to "Lab method", "instrument_name" to null,
            "temp_entered_value" to 18.5, "temp_entered_unit" to "C", "air_temp_entered_value" to null, "collection_stage" to "LAB_COMPLETED",
        )
        val rows = listOf(mapOf<String, Any?>(
            "parameter_code" to "CHLORIDE_MG_L", "entered_value" to 30L, "entered_unit_code" to "mg-l",
            "analysis_stage" to "LAB", "method_name" to "Titration", "instrument_name" to null, "analyzed_at" to Timestamp(Date(2_000)),
            "field_exception_reason" to null,
        ))
        val parsed = requireNotNull(RemoteCorrectionDraft.parse(id, revision, rows, 3_000))
        assertEquals(RevisionId(id), parsed.revisionId)
        assertEquals(3, parsed.revisionNo)
        assertEquals(1_000L, parsed.createdAt)
        assertEquals(5.0, requireNotNull(parsed.accuracyMeters), 0.0)
        assertNull(parsed.instrument)
        assertEquals(18.5, requireNotNull(parsed.temperatureEnteredValue), 0.0)
        assertEquals(30.0, parsed.readings.single().enteredValue, 0.0)
        assertEquals(2_000L, parsed.readings.single().analyzedAt)
        assertEquals(3_000L, parsed.serverSavedAt)

        assertNull("a submitted revision is never reopened", RemoteCorrectionDraft.parse(id, revision + ("revision_status" to "SUBMITTED"), rows, 3_000))
        assertNull(RemoteCorrectionDraft.parse("not-an-id", revision, rows, 3_000))
        assertNull(RemoteCorrectionDraft.parse(id, revision - "created_at", rows, 3_000))
    }

    @Test fun deskOwnedMatchesTheRules() {
        assertFalse(deskOwned(null))
        assertFalse(deskOwned(emptyMap()))
        assertFalse(deskOwned(mapOf("desktop_revision_id" to null, "web_owned" to false, "science_editors" to null)))
        assertTrue(deskOwned(mapOf("desktop_revision_id" to "rev-desk")))
        assertTrue("a web edit stays desk-owned after the desktop lock clears", deskOwned(mapOf("desktop_revision_id" to null, "web_owned" to true)))
        assertTrue(deskOwned(mapOf("science_editors" to listOf("editor-1"))))
    }

    @Test fun aRefusalIsExplainedByWhatTheServerHolds() {
        val refused = SyncFailure(SyncProblem.Refused, SyncText.REFUSED)
        assertEquals(SyncProblem.LabEdited, explainRefusal(refused, true, mapOf("web_owned" to true), mapOf("active" to false), false).problem)
        assertEquals(SyncProblem.LabEdited, explainRefusal(refused, true, mapOf("science_editors" to listOf("editor-1")), null, false).problem)
        val paused = explainRefusal(refused, true, mapOf("status" to "DRAFT"), mapOf("active" to false), false)
        assertEquals(SyncProblem.Paused, paused.problem)
        assertEquals(SyncText.PAUSED, paused.message)
        assertEquals(SyncText.SITE_INACTIVE, explainRefusal(refused, false, null, mapOf("active" to true), true).message)
        assertEquals("a missing profile is not paused", refused, explainRefusal(refused, true, emptyMap(), null, false))
        assertFalse(accountPaused(mapOf("active" to true)))
        assertFalse(accountPaused(emptyMap()))
        assertTrue(accountPaused(mapOf("active" to false)))
    }

    @Test fun aPausedAccountIsNotRetriedInTheBackground() {
        assertEquals(QueueState.REFUSED, QueueState.after(SyncProblem.Paused))
        assertTrue(QueueState.after(SyncProblem.Paused) in QueueState.stopped)
        assertEquals(QueueState.WAITING, QueueState.after(SyncProblem.Connection))
        // A paused draft send is held as needing attention and not repeated until it changes or the person asks.
        val draft = ObservationDraft(ownerUid = "collector-a", siteId = site.id, latitude = 40.79, longitude = -77.86, accuracyMeters = 4.0,
            testType = TestType.FieldInstrument, weatherCondition = "Unknown", flowCondition = "Unknown", waterClarity = "Unknown",
            precipitation = "Unknown", fieldCollectedAt = sampled, lastSavedAt = 5_000)
        val held = DraftDelivery(draft.id, Delivery.Attention, SyncText.PAUSED, triedSavedAt = 5_000)
        assertFalse(needsSending(draft, held))
    }

    @Test fun aVisitWithAnyContentIsNeverRemovedAsUntouched() {
        val empty = ObservationDraft(ownerUid = "collector-a", collector = "Test Collector")
        assertTrue(empty.isUntouched)
        val photo = ObservationAttachment(ownerUid = "collector-a", submissionId = empty.submissionId, revisionId = empty.revisionId,
            localPath = "/fixtures/photo.jpg", contentType = "image/jpeg", sizeBytes = 10, kind = AttachmentKind.SITE_PHOTO)
        val withContent = listOf(
            "photo" to empty.copy(attachments = listOf(photo)),
            "recording" to empty.copy(attachments = listOf(photo.copy(contentType = "audio/mp4", kind = AttachmentKind.OTHER))),
            "analysis detail" to empty.copy(analysisDetails = mapOf(MeasurementKind.Nitrate to AnalysisProvenance(method = "Ion chromatography"))),
            "other test type" to empty.copy(testTypeOther = "Hand-held refractometer"),
            "method" to empty.copy(method = "Grab sample"),
            "instrument" to empty.copy(instrument = "Fixture meter"),
            "lab completed" to empty.copy(labCompletedAt = sampled),
            "lab results pending" to empty.copy(labResultsPending = true),
            "position accuracy" to empty.copy(accuracyMeters = 30.0),
            "revision note" to empty.copy(revisionNote = "Rechecked"),
            "water color" to empty.copy(waterColor = "Clear"),
        )
        for ((label, draft) in withContent) assertFalse(label, draft.isUntouched)
        assertNotNull(empty.copy(isCorrection = true).takeIf { !it.isUntouched })
    }
}
