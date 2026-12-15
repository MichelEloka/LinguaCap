package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/**
 * Publicités (EVO-085) : montrées à tout compte sauf au supra et au chef administrateur, réglées compte par compte par
 * eux seuls ; un élève de moins de 15 ans est signalé pour le traitement des enfants.
 */
class AdsRulesTest {
    private static Account account(String role, String rank, String status, boolean adsEnabled, boolean under15) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, status, null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, Map.of(), null, "fr", adsEnabled, under15);
    }

    private static Account account(String role, String rank) {
        return account(role, rank, "active", true, false);
    }

    private static void assertRefused(int status, Executable rule) {
        var error = assertThrows(WebApplicationException.class, rule);
        assertEquals(status, error.getResponse().getStatus());
        assertTrue(((Map<?, ?>) error.getResponse().getEntity()).get("message").toString().length() > 5);
    }

    @Test
    void lesPublicitesSontMontreesATousSaufAuSupraEtAuChefAdministrateur() {
        for (String role : new String[] {"learner", "teacher", "follower", "admin"}) {
            assertTrue(AccountRules.adsShown(account(role, null)), role);
        }
        assertFalse(AccountRules.adsShown(account("admin", AdminRights.SUPER)));
        assertFalse(AccountRules.adsShown(account("admin", AdminRights.CHIEF)));
        // Réglage coupé : plus de publicité ; un réglage activé ne les rend jamais au supra ni au chef.
        assertFalse(AccountRules.adsShown(account("learner", null, "active", false, false)));
        assertFalse(AccountRules.adsShown(account("admin", AdminRights.SUPER, "active", true, false)));
        // Compte créé avant EVO-085 (constructeur sans réglage) : publicités activées par défaut.
        Account legacy = new Account(UUID.randomUUID(), "Léa", "learner", null, "active", null, Set.of(), "de");
        assertTrue(legacy.adsEnabled());
        assertFalse(legacy.under15());
    }

    @Test
    void seulsLeSupraEtLeChefAdministrateurReglentLesPublicites() {
        Account learner = account("learner", null);
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(account("admin", AdminRights.SUPER), learner, false));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(account("admin", AdminRights.CHIEF), learner, true));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(account("admin", AdminRights.CHIEF),
                account("admin", null), false));
        assertRefused(403, () -> AccountRules.checkAdsChange(account("admin", null), learner, false));
        assertRefused(403, () -> AccountRules.checkAdsChange(account("teacher", null), learner, false));
        assertRefused(400, () -> AccountRules.checkAdsChange(account("admin", AdminRights.SUPER), learner, null));
    }

    @Test
    void niLeSupraNiLeChefNiUnCompteEffaceOuEnAttenteNeSeReglent() {
        Account supra = account("admin", AdminRights.SUPER);
        Account chief = account("admin", AdminRights.CHIEF);
        assertRefused(409, () -> AccountRules.checkAdsChange(supra, chief, true));
        assertRefused(409, () -> AccountRules.checkAdsChange(supra, supra, true));
        assertRefused(409, () -> AccountRules.checkAdsChange(chief, chief, false));
        assertRefused(409, () -> AccountRules.checkAdsChange(supra, account("learner", null, "erased", true, false), false));
        assertRefused(409, () -> AccountRules.checkAdsChange(supra, account("teacher", null, "pending", true, false), false));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(supra, account("learner", null, "disabled", true, true), false));
    }
}
