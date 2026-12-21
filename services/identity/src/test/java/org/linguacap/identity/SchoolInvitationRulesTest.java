package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.SchoolInvitationRules.Invitation;
import org.linguacap.identity.SchoolInvitationRules.Target;
import org.linguacap.identity.SchoolResource.SchoolTeacherInvitation;

/** Invitations de professeurs par le principal (EVO-104) : genre, limite, réponses, renvoi, annulation, rappels. */
class SchoolInvitationRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-16T10:00:00Z");

    private static Invitation invitation(String kind, String status, UUID teacherId, OffsetDateTime invitedAt,
                                         OffsetDateTime lastSentAt, int reminders) {
        return new Invitation(UUID.randomUUID(), UUID.randomUUID(), "anna@example.org", "Anna", kind, status, teacherId,
                teacherId == null ? null : "Anna Weber", null, null, UUID.randomUUID(), invitedAt,
                invitedAt.plus(SchoolInvitationRules.VALIDITY), lastSentAt, lastSentAt == null ? 0 : 1, reminders,
                "pending".equals(status) ? null : invitedAt.plusDays(1));
    }

    private static Invitation pending(UUID teacherId, OffsetDateTime invitedAt) {
        return invitation(SchoolInvitationRules.EXISTING_TEACHER, "pending", teacherId, invitedAt, invitedAt, 0);
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @SuppressWarnings("unchecked")
    private static String message(Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        return String.valueOf(((Map<String, Object>) error.getResponse().getEntity()).get("message"));
    }

    @Test
    void leGenreDependDuCompteDeLAdresse() {
        assertEquals("new_account", SchoolInvitationRules.kind(null));
        assertEquals("existing_teacher",
                SchoolInvitationRules.kind(new Target(UUID.randomUUID(), "teacher", "active", false)));
        assertEquals(SchoolInvitationRules.ALREADY_IN_SCHOOL, message(() ->
                SchoolInvitationRules.kind(new Target(UUID.randomUUID(), "teacher", "active", true))));
        assertEquals(SchoolInvitationRules.NOT_A_TEACHER, message(() ->
                SchoolInvitationRules.kind(new Target(UUID.randomUUID(), "learner", "active", false))));
        assertEquals(SchoolInvitationRules.NOT_A_TEACHER, message(() ->
                SchoolInvitationRules.kind(new Target(UUID.randomUUID(), "admin", "active", false))));
        assertEquals(SchoolInvitationRules.INACTIVE, message(() ->
                SchoolInvitationRules.kind(new Target(UUID.randomUUID(), "teacher", "disabled", false))));
    }

    @Test
    void vingtInvitationsParJourAuPlus() {
        assertDoesNotThrow(() -> SchoolInvitationRules.checkDailyLimit(19));
        assertEquals(409, status(() -> SchoolInvitationRules.checkDailyLimit(20)));
        assertTrue(message(() -> SchoolInvitationRules.checkDailyLimit(25)).contains("20 invitations en 24 heures"));
    }

    @Test
    void laVueDonneLeStatutDuMomentEtLeProfesseur() {
        UUID teacher = UUID.randomUUID();
        Invitation open = pending(teacher, NOW.minusDays(2));
        SchoolTeacherInvitation view = open.view(NOW);
        assertEquals("pending", view.status());
        assertEquals("existing_teacher", view.kind());
        assertNull(view.decidedAt());
        assertEquals(teacher, view.teacher().id());
        assertEquals("Anna Weber", view.teacher().displayName());
        // Échue mais pas encore close par le traitement quotidien : expired, décidée à l'échéance.
        Invitation late = pending(teacher, NOW.minusDays(15));
        assertEquals("expired", late.view(NOW).status());
        assertEquals(IdentityStore.text(late.expiresAt()), late.view(NOW).decidedAt());
        assertFalse(late.open(NOW));
        // Adresse inconnue tant que le compte n'est pas ouvert : pas de professeur.
        Invitation unknown = invitation("new_account", "pending", null, NOW.minusDays(1), NOW.minusDays(1), 0);
        assertNull(unknown.view(NOW).teacher());
    }

    @Test
    void seulLeProfesseurInviteRepondATempsAUneInvitationEnAttente() {
        UUID teacher = UUID.randomUUID();
        Invitation open = pending(teacher, NOW.minusDays(2));
        assertDoesNotThrow(() -> SchoolInvitationRules.checkAnswer(open, teacher, NOW));
        assertEquals(404, status(() -> SchoolInvitationRules.checkAnswer(open, UUID.randomUUID(), NOW)));
        assertEquals(404, status(() -> SchoolInvitationRules.checkAnswer(null, teacher, NOW)));
        assertEquals(SchoolInvitationRules.EXPIRED,
                message(() -> SchoolInvitationRules.checkAnswer(pending(teacher, NOW.minusDays(14)), teacher, NOW)));
        Invitation declined = invitation("existing_teacher", "declined", teacher, NOW.minusDays(2), NOW.minusDays(2), 0);
        assertEquals(SchoolInvitationRules.CLOSED, message(() -> SchoolInvitationRules.checkAnswer(declined, teacher, NOW)));
    }

    @Test
    void lePrincipalRenvoieUneInvitationOuverteOuEchueEtAnnuleUneInvitationOuverte() {
        UUID teacher = UUID.randomUUID();
        assertDoesNotThrow(() -> SchoolInvitationRules.checkResend(pending(teacher, NOW.minusDays(2)), NOW));
        assertDoesNotThrow(() -> SchoolInvitationRules.checkResend(pending(teacher, NOW.minusDays(20)), NOW));
        assertDoesNotThrow(() -> SchoolInvitationRules.checkResend(
                invitation("new_account", "expired", null, NOW.minusDays(20), NOW.minusDays(20), 0), NOW));
        for (String closed : new String[] {"accepted", "declined", "cancelled"}) {
            Invitation done = invitation("existing_teacher", closed, teacher, NOW.minusDays(2), NOW.minusDays(2), 0);
            assertEquals(409, status(() -> SchoolInvitationRules.checkResend(done, NOW)));
            assertEquals(409, status(() -> SchoolInvitationRules.checkCancel(done, NOW)));
        }
        assertDoesNotThrow(() -> SchoolInvitationRules.checkCancel(pending(teacher, NOW.minusDays(2)), NOW));
        assertEquals(409, status(() -> SchoolInvitationRules.checkCancel(pending(teacher, NOW.minusDays(20)), NOW)));
    }

    @Test
    void lesRappelsTombentAJ3EtJ7UneFoisChacun() {
        UUID teacher = UUID.randomUUID();
        assertEquals(0, SchoolInvitationRules.reminderDue(pending(teacher, NOW.minusDays(2)), NOW));
        assertEquals(1, SchoolInvitationRules.reminderDue(pending(teacher, NOW.minusDays(3)), NOW));
        Invitation once = invitation("existing_teacher", "pending", teacher, NOW.minusDays(5), NOW.minusDays(5), 1);
        assertEquals(0, SchoolInvitationRules.reminderDue(once, NOW));
        Invitation week = invitation("existing_teacher", "pending", teacher, NOW.minusDays(7), NOW.minusDays(7), 1);
        assertEquals(2, SchoolInvitationRules.reminderDue(week, NOW));
        // Traitement arrêté quelques jours : seul le second rappel part, pas de rattrapage du premier.
        assertEquals(2, SchoolInvitationRules.reminderDue(pending(teacher, NOW.minusDays(8)), NOW));
        Invitation twice = invitation("existing_teacher", "pending", teacher, NOW.minusDays(10), NOW.minusDays(10), 2);
        assertEquals(0, SchoolInvitationRules.reminderDue(twice, NOW));
        // Renvoi : le décompte repart du dernier envoi.
        Invitation resent = invitation("existing_teacher", "pending", teacher, NOW.minusDays(10), NOW.minusDays(1), 0);
        assertEquals(0, SchoolInvitationRules.reminderDue(resent, NOW));
        // Adresse inconnue, invitation échue ou close : jamais de rappel.
        assertEquals(0, SchoolInvitationRules.reminderDue(
                invitation("new_account", "pending", null, NOW.minusDays(4), NOW.minusDays(4), 0), NOW));
        assertEquals(0, SchoolInvitationRules.reminderDue(pending(teacher, NOW.minusDays(15)), NOW));
        assertEquals(0, SchoolInvitationRules.reminderDue(
                invitation("existing_teacher", "declined", teacher, NOW.minusDays(4), NOW.minusDays(4), 0), NOW));
        assertEquals(3, SchoolInvitationRules.reminderDay(1));
        assertEquals(7, SchoolInvitationRules.reminderDay(2));
    }
}
