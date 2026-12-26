package org.watershed.pawatershedwatch

import java.net.URI
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FieldHandoffTest {
    @Test fun linksContainOnlyTheObservationIdInTheFragment() {
        val id = SubmissionId.new()
        val link = URI(requireNotNull(collectorLink(id)))
        assertEquals("https", link.scheme)
        assertEquals("review.watershedwatch.app", link.host)
        assertEquals("/collect", link.path)
        assertEquals(id.value, link.fragment)
        assertNull(link.query)
    }

    @Test fun doNotShareFreeTextOrParametersAsIdentifiers() {
        assertNull(collectorLink(SubmissionId("private-field-note")))
        assertNull(collectorLink(SubmissionId(SubmissionId.new().value + "?name=example")))
    }

    @Test fun aReturnIsAnnouncedOnce_andAgainOnlyForALaterRevision() {
        val first = ReturnedVisits.key("visit", "revision-1")
        assertEquals(emptySet<String>(), ReturnedVisits.fresh(setOf(first), null))
        assertEquals(setOf(first), ReturnedVisits.fresh(setOf(first), emptySet()))
        assertEquals(emptySet<String>(), ReturnedVisits.fresh(setOf(first), setOf(first)))
        assertEquals(setOf(ReturnedVisits.key("visit", "revision-2")), ReturnedVisits.fresh(setOf(ReturnedVisits.key("visit", "revision-2")), setOf(first)))
    }

    @Test fun aBottleSaysWhereItIs_withoutAResult() {
        assertEquals("Not at the lab yet", LabBottle("W01-1", "EXPECTED").line)
        assertEquals("Analysis finished", LabBottle("W01-1", "DONE").line)
        assertEquals("At the lab", LabBottle("W01-1", "SOMETHING_NEW").line)
        assertEquals("Being analyzed · arrived ${formatDateTime(0)}", LabBottle("W01-1", "IN_ANALYSIS", 0).line)
        assertEquals("Not at the lab yet", LabBottle("W01-1", "EXPECTED", 0).line)
    }
}
