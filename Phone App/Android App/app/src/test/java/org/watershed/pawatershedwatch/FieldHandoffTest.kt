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
}
