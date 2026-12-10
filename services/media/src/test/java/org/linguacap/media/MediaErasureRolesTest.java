package org.linguacap.media;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class MediaErasureRolesTest {
    @Test
    void leSuiveurEstUnCompteEffacableCommeLesAutres() {
        for (String role : new String[] {"admin", "teacher", "learner", "staff", "follower"}) {
            assertTrue(MediaErasure.ROLES.contains(role), role);
        }
        assertFalse(MediaErasure.ROLES.contains("guest"));
    }
}
