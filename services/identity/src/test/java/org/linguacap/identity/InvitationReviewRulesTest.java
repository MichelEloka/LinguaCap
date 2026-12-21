package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** EVO-134 : quels comptes invités attendent la validation de l'administration, et comment l'invitant est présenté. */
class InvitationReviewRulesTest {
    private static final UUID SCHOOL = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");

    @Test
    void invitationsOfTeachersSchoolsLearnersAndTestersWaitForTheAdministration() {
        assertEquals("teacher", InvitationReviewRules.kind(false, "learner", "teacher", false, null));
        assertEquals("school", InvitationReviewRules.kind(false, "learner", "teacher", false, SCHOOL));
        assertEquals("school", InvitationReviewRules.kind(false, "teacher", "teacher", false, SCHOOL));
        assertEquals("follower", InvitationReviewRules.kind(false, "follower", "learner", false, null));
        assertEquals("follower", InvitationReviewRules.kind(false, "follower", "teacher", true, null));
        assertEquals("tester", InvitationReviewRules.kind(false, "learner", "teacher", true, null));
        assertEquals("tester", InvitationReviewRules.kind(false, "learner", "staff", true, null));
    }

    @Test
    void administrationAdminsPublicSignupsAndTheFirstAdministratorOpenAtOnce() {
        // L'administration a déjà décidé en invitant, testeuse ou non.
        assertNull(InvitationReviewRules.kind(false, "learner", "admin", false, null));
        assertNull(InvitationReviewRules.kind(false, "teacher", "admin", true, null));
        assertNull(InvitationReviewRules.kind(false, "follower", "admin", false, null));
        // Administrateurs et équipe : jamais de validation ; premier administrateur : invitation sans auteur.
        assertNull(InvitationReviewRules.kind(false, "admin", "admin", false, null));
        assertNull(InvitationReviewRules.kind(false, "admin", null, false, null));
        assertNull(InvitationReviewRules.kind(false, "staff", "teacher", false, null));
        assertNull(InvitationReviewRules.kind(false, "learner", null, false, null));
        // Inscription publique : ses propres demandes (EVO-016).
        assertNull(InvitationReviewRules.kind(true, "learner", null, false, null));
    }

    @Test
    void theWaitingPageSaysWhoInvited() {
        assertEquals("Invité par le professeur Marc Petit",
                InvitationReviewRules.invitedByText("teacher", "teacher", "Marc Petit", null));
        assertEquals("Invité par l’école « Lycée Rabelais » (Marc Petit)",
                InvitationReviewRules.invitedByText("school", "teacher", "Marc Petit", "Lycée Rabelais"));
        assertEquals("Invité par l’élève Léa Martin",
                InvitationReviewRules.invitedByText("follower", "learner", "Léa Martin", null));
        assertEquals("Compte de test invité par Nora Haddad",
                InvitationReviewRules.invitedByText("tester", "teacher", "Nora Haddad", null));
        assertEquals("Invité par le professeur", InvitationReviewRules.invitedByText("teacher", "teacher", " ", null));
    }

    @Test
    void aReviewIsLateAfterFourteenDays() {
        OffsetDateTime now = OffsetDateTime.parse("2026-12-28T10:00:00Z");
        assertTrue(InvitationReviewRules.overdue("awaiting_approval", now.minusDays(15), now));
        assertFalse(InvitationReviewRules.overdue("awaiting_approval", now.minusDays(13), now));
        assertFalse(InvitationReviewRules.overdue("approved", now.minusDays(30), now));
    }
}
