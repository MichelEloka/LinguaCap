package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.FollowerRules.Caller;
import org.linguacap.identity.FollowerRules.Link;

/** Règles des suiveurs (EVO-022) : invitation, accords, retraits, lien imposé, état servi aux autres services. */
class FollowerRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-11T10:00:00Z");
    private static final OffsetDateTime LATER = NOW.plusDays(7);

    private static Account account(String role, String status, UUID teacherId) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, teacherId, status, null, Set.of());
    }

    private static Caller caller(Account account) {
        return new Caller(account.id(), account.role());
    }

    private static Link link(String status, String invitedByRole, boolean imposed, OffsetDateTime expiresAt) {
        return new Link(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), status, invitedByRole, UUID.randomUUID(),
                imposed, expiresAt);
    }

    private static void assertRefused(int status, Executable rule) {
        var error = assertThrows(WebApplicationException.class, rule);
        assertEquals(status, error.getResponse().getStatus());
        assertTrue(((Map<?, ?>) error.getResponse().getEntity()).get("message").toString().length() > 5);
    }

    @Test
    void seulsLEleveSonReferentEtLAdministrationInvitentUnSuiveur() {
        Account teacher = account("teacher", "active", null);
        Account learner = account("learner", "active", teacher.id());
        assertEquals("learner", FollowerRules.inviterRole(caller(learner), learner));
        assertEquals("teacher", FollowerRules.inviterRole(caller(teacher), learner));
        assertEquals("admin", FollowerRules.inviterRole(caller(account("admin", "active", null)), learner));
        // Le suiveur n'est jamais du personnel ; ni un autre élève, ni l'équipe, ni un autre professeur.
        assertRefused(403, () -> FollowerRules.inviterRole(caller(account("follower", "active", null)), learner));
        assertRefused(403, () -> FollowerRules.inviterRole(caller(account("staff", "active", null)), learner));
        assertRefused(403, () -> FollowerRules.inviterRole(caller(account("teacher", "active", null)), learner));
        assertRefused(403, () -> FollowerRules.inviterRole(caller(account("learner", "active", null)), learner));
        assertRefused(403, () -> FollowerRules.checkStaffAccess(caller(account("follower", "active", null)), learner));
        assertRefused(403, () -> FollowerRules.checkStaffAccess(caller(learner), learner));
        assertDoesNotThrow(() -> FollowerRules.checkStaffAccess(caller(teacher), learner));
    }

    @Test
    void lEleveSuiviEstUnEleveConsultable() {
        assertRefused(404, () -> FollowerRules.checkLearner(null));
        assertRefused(404, () -> FollowerRules.checkLearner(account("follower", "active", null)));
        assertRefused(404, () -> FollowerRules.checkLearner(account("learner", "pending", null)));
        assertRefused(404, () -> FollowerRules.checkLearner(account("learner", "erased", null)));
        assertDoesNotThrow(() -> FollowerRules.checkLearner(account("learner", "disabled", null)));
    }

    @Test
    void troisSuiveursAuPlusEtCinqInvitationsParJour() {
        Account learner = account("learner", "active", null);
        assertDoesNotThrow(() -> FollowerRules.checkInvite(learner, "learner", 2, 4));
        assertRefused(409, () -> FollowerRules.checkInvite(learner, "learner", 3, 0));
        assertRefused(409, () -> FollowerRules.checkInvite(learner, "admin", 3, 0));
        assertRefused(409, () -> FollowerRules.checkInvite(learner, "learner", 0, 5));
        // Le débit ne vaut que pour l'élève.
        assertDoesNotThrow(() -> FollowerRules.checkInvite(learner, "teacher", 0, 9));
        assertRefused(409, () -> FollowerRules.checkInvite(account("learner", "disabled", null), "admin", 0, 0));
    }

    @Test
    void lesChampsDeLInvitationSontVerifies() {
        assertEquals("parent", FollowerRules.checkRelation("parent"));
        assertRefused(400, () -> FollowerRules.checkRelation("ami"));
        assertRefused(400, () -> FollowerRules.checkRelation(null));
        assertRefused(400, () -> FollowerRules.checkDisplayName("  "));
        assertEquals("Maman", FollowerRules.checkDisplayName(" Maman "));
        String hash = FollowerRules.emailHash("parent@exemple.fr");
        assertEquals(64, hash.length());
        assertEquals(hash, FollowerRules.emailHash("parent@exemple.fr"));
        assertNotEquals(hash, FollowerRules.emailHash("autre@exemple.fr"));
    }

    @Test
    void leLienEstImposeSeulementPourUnEleveDeMoinsDe15AnsParLePersonnel() {
        assertTrue(FollowerRules.imposed("teacher", true));
        assertTrue(FollowerRules.imposed("admin", true));
        assertFalse(FollowerRules.imposed("learner", true));
        assertFalse(FollowerRules.imposed("teacher", false));
    }

    @Test
    void lAccordDuSuiveurExigeLaDeclarationDeMajorite() {
        Link byLearner = link("invited", "learner", false, LATER);
        assertRefused(400, () -> FollowerRules.followerAccept(byLearner, NOW, null, false, true, 0));
        assertRefused(400, () -> FollowerRules.followerAccept(byLearner, NOW, false, true, true, 0));
        assertEquals("active", FollowerRules.followerAccept(byLearner, NOW, true, false, true, 0));
        // Déclaration déjà faite à une acceptation précédente.
        assertEquals("active", FollowerRules.followerAccept(byLearner, NOW, null, true, true, 0));
        // Proposé par le référent à un élève de 15 ans ou plus : en attente de l'élève ; imposé : actif.
        assertEquals("pending_learner",
                FollowerRules.followerAccept(link("invited", "teacher", false, LATER), NOW, true, false, true, 0));
        assertEquals("active",
                FollowerRules.followerAccept(link("invited", "admin", true, LATER), NOW, true, false, true, 0));
        // Rejeu : l'état est renvoyé tel quel.
        assertEquals("active", FollowerRules.followerAccept(link("active", "learner", false, null), NOW, null, false,
                true, 0));
        assertRefused(409, () -> FollowerRules.followerAccept(link("invited", "learner", false, NOW), NOW, true, false,
                true, 0));
        assertRefused(409, () -> FollowerRules.followerAccept(link("revoked", "learner", false, null), NOW, true,
                false, true, 0));
        assertRefused(409, () -> FollowerRules.followerAccept(byLearner, NOW, true, false, false, 0));
        assertRefused(409, () -> FollowerRules.followerAccept(byLearner, NOW, true, false, true, 5));
    }

    @Test
    void unLienImposeNeSeRetirePasParLEleveNiParLeSuiveur() {
        Link imposed = link("active", "teacher", true, null);
        assertRefused(403, () -> FollowerRules.learnerRevoke(imposed, NOW));
        assertRefused(403, () -> FollowerRules.followerLeave(imposed, NOW));
        assertRefused(403, () -> FollowerRules.learnerDecline(link("invited", "teacher", true, LATER), NOW));
        // Le suiveur peut refuser une invitation, même imposée, tant qu'il ne l'a pas acceptée.
        assertEquals("declined", FollowerRules.followerLeave(link("invited", "teacher", true, LATER), NOW));
        Account teacher = account("teacher", "active", null);
        Account learner = account("learner", "active", teacher.id());
        assertEquals("revoked", FollowerRules.staffRevoke(caller(teacher), learner, imposed, NOW));
        assertEquals("revoked",
                FollowerRules.staffRevoke(caller(account("admin", "active", null)), learner, imposed, NOW));
    }

    @Test
    void lesRetraitsOrdinairesEtLeursRejeux() {
        Link active = link("active", "learner", false, null);
        assertEquals("revoked", FollowerRules.learnerRevoke(active, NOW));
        assertEquals("revoked", FollowerRules.followerLeave(active, NOW));
        assertEquals("declined", FollowerRules.followerLeave(link("invited", "learner", false, LATER), NOW));
        assertNull(FollowerRules.learnerRevoke(link("revoked", "learner", false, null), NOW));
        assertNull(FollowerRules.followerLeave(link("invited", "learner", false, NOW.minusMinutes(1)), NOW));
        // Le référent ne retire pas un suiveur invité par l'élève ; l'administration le peut.
        Account teacher = account("teacher", "active", null);
        Account learner = account("learner", "active", teacher.id());
        assertRefused(403, () -> FollowerRules.staffRevoke(caller(teacher), learner, active, NOW));
        Link proposed = new Link(UUID.randomUUID(), learner.id(), null, "invited", "teacher", teacher.id(), false, LATER);
        assertEquals("revoked", FollowerRules.staffRevoke(caller(teacher), learner, proposed, NOW));
        assertRefused(403, () -> FollowerRules.staffRevoke(caller(account("follower", "active", null)), learner, active,
                NOW));
    }

    @Test
    void lEleveDonneSonAccordAUnSuiveurPropose() {
        Link pending = link("pending_learner", "teacher", false, LATER);
        assertTrue(FollowerRules.learnerAccept(pending, NOW));
        assertFalse(FollowerRules.learnerAccept(link("active", "teacher", false, null), NOW));
        assertRefused(409, () -> FollowerRules.learnerAccept(link("invited", "teacher", false, LATER), NOW));
        assertRefused(409, () -> FollowerRules.learnerAccept(link("pending_learner", "learner", false, LATER), NOW));
        assertRefused(409, () -> FollowerRules.learnerAccept(link("pending_learner", "teacher", false, NOW), NOW));
        assertEquals("declined", FollowerRules.learnerDecline(pending, NOW));
        assertEquals("declined", FollowerRules.learnerDecline(link("invited", "admin", false, LATER), NOW));
        assertRefused(409, () -> FollowerRules.learnerDecline(link("invited", "learner", false, LATER), NOW));
        assertRefused(409, () -> FollowerRules.learnerDecline(link("active", "teacher", false, null), NOW));
    }

    @Test
    void lEtatServiAuxAutresServicesSuspendUnCompteInactif() {
        assertEquals("expired", FollowerRules.live("invited", NOW, NOW));
        assertEquals("expired", FollowerRules.live("pending_learner", NOW.minusDays(1), NOW));
        assertEquals("invited", FollowerRules.live("invited", LATER, NOW));
        assertEquals("active", FollowerRules.live("active", null, NOW));
        assertEquals("active", FollowerRules.serviceStatus("active", "active", "active"));
        assertEquals(FollowerRules.SUSPENDED, FollowerRules.serviceStatus("active", "disabled", "active"));
        assertEquals(FollowerRules.SUSPENDED, FollowerRules.serviceStatus("active", "active", "erased"));
        assertEquals("revoked", FollowerRules.serviceStatus("revoked", "disabled", "active"));
    }
}
