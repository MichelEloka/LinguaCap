package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/** Avis des élèves sur leur professeur (EVO-073, EVO-074). */
class ReviewRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-15T10:00:00Z");

    private static Account account(String role, String status, boolean tester, boolean testAccount) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, status, null, Set.of(), null, null, null,
                null, null, null, Set.of(), tester, testAccount, null, Map.of(), null);
    }

    private static Account active(String role) {
        return account(role, "active", false, false);
    }

    private static void assertStatus(int status, Executable rule) {
        var error = assertThrows(WebApplicationException.class, rule);
        assertEquals(status, error.getResponse().getStatus());
    }

    @Test
    void lesAvisDUnProfesseurSeLisentParLesElevesLuiMemeEtLAdministration() {
        Account teacher = active("teacher");
        assertDoesNotThrow(() -> ReviewRules.checkRead(active("learner"), teacher));
        assertDoesNotThrow(() -> ReviewRules.checkRead(teacher, teacher));
        assertDoesNotThrow(() -> ReviewRules.checkRead(active("admin"), teacher));
        assertStatus(403, () -> ReviewRules.checkRead(active("teacher"), teacher));
        assertStatus(403, () -> ReviewRules.checkRead(active("follower"), teacher));
        assertStatus(404, () -> ReviewRules.checkRead(active("learner"), active("learner")));
        assertStatus(404, () -> ReviewRules.checkRead(active("learner"), null));
        // Professeur désactivé : caché aux élèves, visible de l'administration.
        Account disabled = account("teacher", "disabled", false, false);
        assertStatus(404, () -> ReviewRules.checkRead(active("learner"), disabled));
        assertDoesNotThrow(() -> ReviewRules.checkRead(active("admin"), disabled));
        assertStatus(404, () -> ReviewRules.checkRead(active("admin"), account("teacher", "erased", false, false)));
        // Professeur compte de test : seulement pour un testeur ou un compte de test.
        Account testTeacher = account("teacher", "active", false, true);
        assertStatus(404, () -> ReviewRules.checkRead(active("learner"), testTeacher));
        assertDoesNotThrow(() -> ReviewRules.checkRead(account("learner", "active", true, false), testTeacher));
    }

    @Test
    void seulUnEleveDonneUnAvis() {
        Account teacher = active("teacher");
        assertDoesNotThrow(() -> ReviewRules.checkWrite(active("learner"), teacher));
        assertStatus(403, () -> ReviewRules.checkWrite(active("teacher"), teacher));
        assertStatus(403, () -> ReviewRules.checkWrite(active("admin"), teacher));
        assertStatus(404, () -> ReviewRules.checkWrite(active("learner"), active("follower")));
        assertStatus(404, () -> ReviewRules.checkWrite(active("learner"), account("teacher", "active", false, true)));
    }

    @Test
    void laNoteVaDeUnACinqEtLeCommentaireEstFacultatif() {
        assertEquals("", ReviewRules.checkReview(5, null));
        assertEquals("Très clair.", ReviewRules.checkReview(4, "  Très clair. "));
        assertStatus(400, () -> ReviewRules.checkReview(0, ""));
        assertStatus(400, () -> ReviewRules.checkReview(6, ""));
        assertStatus(400, () -> ReviewRules.checkReview(null, "Bien"));
        assertEquals(1000, ReviewRules.checkReview(3, "é".repeat(1000)).length());
        assertStatus(400, () -> ReviewRules.checkReview(3, "a".repeat(1001)));
        assertEquals("Langage déplacé", ReviewRules.checkHideReason(" Langage déplacé "));
        assertStatus(400, () -> ReviewRules.checkHideReason("  "));
        assertStatus(400, () -> ReviewRules.checkHideReason("a".repeat(501)));
    }

    @Test
    void lAuteurEstAfficheAvecSonPrenomEtUneInitiale() {
        assertEquals("Léa D.", ReviewRules.authorName("Léa Dupont"));
        assertEquals("Awa D.", ReviewRules.authorName("  Awa   diallo "));
        assertEquals("Jean-Paul L.", ReviewRules.authorName("Jean-Paul de la Fontaine Lefèvre"));
        assertEquals("Nora", ReviewRules.authorName("Nora"));
        assertEquals("Un élève", ReviewRules.authorName(" "));
        assertEquals("Un élève", ReviewRules.authorName(null));
    }

    @Test
    void laMoyenneEstArrondieAuDixieme() {
        assertNull(ReviewRules.average(0, 0));
        assertEquals(new BigDecimal("4.7"), ReviewRules.average(14, 3));
        assertEquals(new BigDecimal("5.0"), ReviewRules.average(5, 1));
        assertEquals(new BigDecimal("3.5"), ReviewRules.average(7, 2));
    }

    @Test
    void unProfesseurRedemandeUnAvisAuBoutDeTrenteJours() {
        assertTrue(ReviewRules.canRequest(null, NOW));
        assertFalse(ReviewRules.canRequest(NOW.minusDays(29), NOW));
        assertTrue(ReviewRules.canRequest(NOW.minusDays(30), NOW));
        // La demande reste ouverte tant que l'élève n'a pas donné ou modifié son avis depuis.
        assertFalse(ReviewRules.requestPending(null, null));
        assertTrue(ReviewRules.requestPending(NOW, null));
        assertTrue(ReviewRules.requestPending(NOW, NOW.minusDays(3)));
        assertFalse(ReviewRules.requestPending(NOW.minusDays(3), NOW));
    }
}
