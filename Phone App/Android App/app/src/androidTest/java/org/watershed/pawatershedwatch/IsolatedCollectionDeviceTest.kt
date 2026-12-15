package org.watershed.pawatershedwatch

import android.os.Bundle
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import com.google.firebase.functions.FirebaseFunctions
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.net.URL
import java.util.UUID

/** Opt in with -e isolatedCollection true and reverse the Auth, Firestore and Functions ports.
 * Uses a secondary Firebase app and a separate Room file so the phone keeps its actual session. */
class IsolatedCollectionDeviceTest {
    @Test
    fun registrationOfflineDraftSubmissionAndValidation() {
        val runner = InstrumentationRegistry.getInstrumentation()
        assumeTrue(InstrumentationRegistry.getArguments().getString("isolatedCollection") == "true")
        val context = runner.targetContext.applicationContext as PAWatershedApplication
        val exerciseCorrection = InstrumentationRegistry.getArguments().getString("exerciseCorrection") == "true"
        val project = "central-pa-watershed-dev"
        val name = "field-check-" + UUID.randomUUID()
        val email = "$name@emulator.invalid"
        val password = UUID.randomUUID().toString()
        val options = FirebaseApp.getInstance().options
        require(options.projectId == project)
        val app = FirebaseApp.initializeApp(context, options, name)
        val auth = FirebaseAuth.getInstance(app).apply { useEmulator("127.0.0.1", 9099) }
        val store = FirebaseFirestore.getInstance(app).apply { useEmulator("127.0.0.1", 8080) }
        val functions = FirebaseFunctions.getInstance(app, FUNCTIONS_REGION).apply { useEmulator("127.0.0.1", 5001) }
        val accounts = FirebaseAuthRepository(auth)
        val profiles = FirebaseCollaborationRepository(store, functions)
        fun evidence(message: String) = runner.sendStatus(0, Bundle().apply { putString("fieldCheck", message) })
        fun database() = Room.databaseBuilder(context, WatershedDatabase::class.java, name).build()
        try {
            ActivityScenario.launch(MainActivity::class.java).use {
                runBlocking {
                    withTimeout(150_000) {
                        val registration = accounts.createAccount("Field Check", email, password).getOrThrow()
                        assertTrue(registration.verificationSent)
                        assertFalse(registration.account.verified)
                        val verify = mailboxCode(project, email, "VERIFY_EMAIL")
                        auth.applyActionCode(verify).awaitResult()
                        assertTrue(requireNotNull(accounts.reload().getOrThrow()).verified)
                        val owner = registration.account.uid
                        accounts.signOut()
                        assertNull(auth.currentUser)
                        assertEquals(owner, accounts.signIn(email, password).getOrThrow().uid)
                        profiles.initializeAccount("Field Check").getOrThrow()
                        profiles.updateDisplayName("Field Collector", true).getOrThrow()
                        accounts.sendPasswordReset(email).getOrThrow()
                        val reset = mailboxCode(project, email, "PASSWORD_RESET")
                        assertEquals(email, auth.verifyPasswordResetCode(reset).awaitResult())
                        evidence("Registration, email action, reload, sign-out, sign-in, profile and reset delivery passed")
                        val result = captureCurrentLocation(context)
                        val fix = requireNotNull(result.location) { result.status.title }
                        lateinit var draft: ObservationDraft
                        database().whileOpen { db ->
                            val sites = FirebaseSiteRepository(store, db.dao(), true)
                            val catalog = sites.refresh(owner).getOrThrow()
                            assertTrue(catalog.isNotEmpty())
                            store.disableNetwork().awaitResult()
                            assertTrue(sites.cached(owner).isNotEmpty())
                            draft = ObservationDraft(ownerUid = owner, siteId = catalog.first().id, collector = "Field Collector",
                                latitude = fix.latitude, longitude = fix.longitude, accuracyMeters = fix.accuracy.toDouble(),
                                // The second run deliberately exercises the server's future-time validation rule.
                                collectedAt = System.currentTimeMillis() + if (exerciseCorrection) 172_800_000L else 0L,
                                testType = TestType.FieldInstrument, method = "Isolated instrument check", instrument = "QA meter",
                                weatherCondition = "Unknown", waterClarity = "Unknown", flowCondition = "Unknown", precipitation = "Unknown",
                                values = mapOf(MeasurementKind.Temperature to "68"), unitIds = mapOf(MeasurementKind.Temperature to Units.Fahrenheit.id),
                                collectionStage = CollectionStage.FIELD_COLLECTED, fieldCollectedAt = System.currentTimeMillis())
                            RoomMobileRepository(db).saveDraft(draft)
                        }
                        database().whileOpen { db ->
                            val local = RoomMobileRepository(db)
                            val restored = requireNotNull(local.loadDraft(owner))
                            assertEquals(draft.revisionId, restored.revisionId)
                            assertEquals("68", restored.values[MeasurementKind.Temperature])
                            store.enableNetwork().awaitResult()
                            val sync = FirebaseSyncRepository(context, auth, store, db.dao(), local)
                            sync.saveFieldDraft(restored.toCanonicalSnapshot(owner, "1.0.0", forDraft = true))
                            val parent = store.collection("submissions").document(restored.id)
                            val revision = parent.collection("revisions").document(restored.revisionId.value)
                            val before = revision.get(Source.SERVER).awaitResult()
                            assertEquals("DRAFT", before.getString("revision_status"))
                            assertEquals("0.3.0", before.getString("schema_version"))
                            assertEquals("F", before.getString("temp_entered_unit"))
                            assertEquals(68.0, before.getDouble("temp_entered_value")!!, 0.0)
                            assertEquals(20.0, before.getDouble("temp_c")!!, 0.000001)
                            evidence("Local database reopened offline, entered unit retained, private server draft read back")
                            local.persistSubmission(restored, WorkflowState.Submitted, SyncState.Waiting, "Field check")
                            val attempt = sync.sync(owner, restored.submissionId)
                            assertTrue(attempt.message, attempt.confirmed)
                            assertTrue(sync.sync(owner, restored.submissionId).confirmed)
                            var server = parent.get(Source.SERVER).awaitResult()
                            while (server.getString("status") !in setOf("PENDING_REVIEW", "NEEDS_CORRECTION")) {
                                delay(500)
                                server = parent.get(Source.SERVER).awaitResult()
                            }
                            assertEquals(restored.revisionId.value, server.getString("current_revision_id"))
                            assertEquals("SUBMITTED", revision.get(Source.SERVER).awaitResult().getString("revision_status"))
                            assertNotNull(server.getLong("error_flag_count"))
                            evidence("Server acknowledged the same revision on retry. Validation returned ${server.getString("status")}")
                            if (exerciseCorrection) {
                                assertEquals("NEEDS_CORRECTION", server.getString("status"))
                                val original = revision.get(Source.SERVER).awaitResult().data
                                val source = requireNotNull(original)
                                val correction = restored.copy(revisionId = RevisionId.new(), revisionNo = 2, isCorrection = true,
                                    baseRevision = 1, sourceRecordId = restored.id, revisionNote = "Corrected test collection time",
                                    collectedAt = System.currentTimeMillis())
                                local.updateRemoteState(owner, restored.submissionId, WorkflowState.NeedsCorrection, SyncState.Synced,
                                    revisionId = restored.revisionId)
                                local.persistSubmission(correction, WorkflowState.Resubmitted, SyncState.Waiting, correction.revisionNote)
                                val retry = sync.sync(owner, correction.submissionId)
                                assertTrue(retry.message, retry.confirmed)
                                assertEquals(2L, parent.get(Source.SERVER).awaitResult().getLong("current_revision_no"))
                                assertEquals(source, revision.get(Source.SERVER).awaitResult().data)
                                evidence("Validation-requested correction created revision 2. Revision 1 remained identical on server.")
                            }
                        }
                    }
                }
            }
        } finally {
            auth.signOut()
            app.delete()
            context.deleteDatabase(name)
        }
    }

    private fun mailboxCode(project: String, email: String, type: String): String {
        val response = URL("http://127.0.0.1:9099/emulator/v1/projects/$project/oobCodes").readText()
        val codes = JSONObject(response).getJSONArray("oobCodes")
        return (0 until codes.length()).map(codes::getJSONObject)
            .last { it.optString("email") == email && it.optString("requestType") == type }.getString("oobCode")
    }
}

private inline fun <T> WatershedDatabase.whileOpen(block: (WatershedDatabase) -> T): T =
    try { block(this) } finally { close() }
