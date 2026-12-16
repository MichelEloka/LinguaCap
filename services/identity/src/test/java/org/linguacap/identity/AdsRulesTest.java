package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/**
 * Publicités (EVO-085) : montrées à tout compte sauf au supra et au chef administrateur ; réglées compte par compte et
 * pour toute la plateforme (interrupteur général, emplacements) avec le droit « ads.manage », que le supra et le chef
 * administrateur ont d'office et peuvent donner à un administrateur ; un élève de moins de 15 ans est signalé pour le
 * traitement des enfants.
 */
class AdsRulesTest {
    private static final AdSettings ON = AdSettings.DEFAULT;

    private static Account account(String role, String rank, String status, boolean adsEnabled, boolean under15,
                                   Map<String, Boolean> rights) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, status, null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, rights, null, "fr", adsEnabled, under15);
    }

    private static Account account(String role, String rank, String status, boolean adsEnabled, boolean under15) {
        return account(role, rank, status, adsEnabled, under15, Map.of());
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
            assertTrue(AccountRules.adsShown(account(role, null), ON), role);
        }
        assertFalse(AccountRules.adsShown(account("admin", AdminRights.SUPER), ON));
        assertFalse(AccountRules.adsShown(account("admin", AdminRights.CHIEF), ON));
        // Réglage coupé : plus de publicité ; un réglage activé ne les rend jamais au supra ni au chef.
        assertFalse(AccountRules.adsShown(account("learner", null, "active", false, false), ON));
        assertFalse(AccountRules.adsShown(account("admin", AdminRights.SUPER, "active", true, false), ON));
        // Compte créé avant EVO-085 (constructeur sans réglage) : publicités activées par défaut.
        Account legacy = new Account(UUID.randomUUID(), "Léa", "learner", null, "active", null, Set.of(), "de");
        assertTrue(legacy.adsEnabled());
        assertFalse(legacy.under15());
    }

    @Test
    void leDroitDeReglerLesPublicitesSeDonneAUnAdministrateur() {
        assertTrue(AdminRights.can(account("admin", AdminRights.SUPER), AdminRights.ADS_MANAGE));
        assertTrue(AdminRights.can(account("admin", AdminRights.CHIEF), AdminRights.ADS_MANAGE));
        assertFalse(AdminRights.can(account("admin", null), AdminRights.ADS_MANAGE));
        assertFalse(AdminRights.can(account("learner", null), AdminRights.ADS_MANAGE));
        // Le supra ou le chef le donne à un administrateur ; le supra seul le retire au chef.
        Account admin = account("admin", null);
        List<String> withAds = new java.util.ArrayList<>(AdminRights.ADMIN_DEFAULTS);
        withAds.add(AdminRights.ADS_MANAGE);
        assertEquals(Map.of("ads.manage", true),
                AdminRights.checkRightsChange(account("admin", AdminRights.CHIEF), admin, withAds));
        assertEquals(Map.of("ads.manage", true),
                AdminRights.checkRightsChange(account("admin", AdminRights.SUPER), admin, withAds));
        List<String> chiefWithoutAds = AdminRights.ALL.stream().filter(right -> !right.equals("ads.manage")).toList();
        assertEquals(Map.of("ads.manage", false),
                AdminRights.checkRightsChange(account("admin", AdminRights.SUPER), account("admin", AdminRights.CHIEF),
                        chiefWithoutAds));
        assertRefused(403, () -> AdminRights.checkRightsChange(account("admin", AdminRights.CHIEF),
                account("admin", AdminRights.CHIEF), chiefWithoutAds));
        // Un élève ou un professeur ne peut pas le recevoir.
        assertRefused(400, () -> AdminRights.checkRightsChange(account("admin", AdminRights.SUPER),
                account("teacher", null), List.of("invite", "ads.manage")));
    }

    @Test
    void seulUnCompteAvecLeDroitRegleLesPublicitesDUnCompte() {
        Account learner = account("learner", null);
        Account delegated = account("admin", null, "active", true, false, Map.of("ads.manage", true));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(account("admin", AdminRights.SUPER), learner, false));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(account("admin", AdminRights.CHIEF), learner, true));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(account("admin", AdminRights.CHIEF),
                account("admin", null), false));
        assertDoesNotThrow(() -> AccountRules.checkAdsChange(delegated, learner, false));
        assertRefused(403, () -> AccountRules.checkAdsChange(account("admin", null), learner, false));
        assertRefused(403, () -> AccountRules.checkAdsChange(account("teacher", null), learner, false));
        // Droit retiré au chef par le supra : plus rien.
        assertRefused(403, () -> AccountRules.checkAdsChange(
                account("admin", AdminRights.CHIEF, "active", false, false, Map.of("ads.manage", false)), learner, false));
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

    @Test
    void leReglageGeneralCoupeLaPlateformeOuDesEmplacements() {
        Account learner = account("learner", null);
        // Les emplacements des espaces seulement : celui des fiches publiques ne concerne que les visiteurs (EVO-090).
        assertEquals(List.of("accueil", "bibliotheque", "module", "examens", "cartes"), AccountRules.adPlacements(learner, ON));
        AdSettings sansCartes = ON.with(null, Map.of("cartes", false, "module", false));
        assertEquals(List.of("accueil", "bibliotheque", "examens"), AccountRules.adPlacements(learner, sansCartes));
        assertTrue(AccountRules.adsShown(learner, sansCartes));
        // Interrupteur général coupé : plus rien, mais l'état des emplacements est gardé pour la remise en route.
        AdSettings coupe = sansCartes.with(false, null);
        assertEquals(List.of(), AccountRules.adPlacements(learner, coupe));
        assertFalse(AccountRules.adsShown(learner, coupe));
        assertFalse(coupe.placements().get("cartes"));
        assertTrue(coupe.placements().get("accueil"));
        assertEquals(sansCartes.activePlacements(), coupe.with(true, null).activePlacements());
        // Tous les emplacements coupés : aucune annonce.
        AdSettings aucun = ON.with(null, Map.of("accueil", false, "bibliotheque", false, "module", false,
                "examens", false, "cartes", false));
        assertFalse(AccountRules.adsShown(learner, aucun));
        // Le réglage général ne rend jamais les annonces au supra, au chef ni à un compte coupé.
        assertEquals(List.of(), AccountRules.adPlacements(account("admin", AdminRights.CHIEF), ON));
        assertEquals(List.of(), AccountRules.adPlacements(account("learner", null, "active", false, false), ON));
        assertTrue(ON.with(null, Map.of("cartes", true)).sameAs(ON));
        assertFalse(ON.with(false, null).sameAs(ON));
    }

    @Test
    void lesFichesPubliquesSuiventLeReglageGeneralSansCompte() {
        assertTrue(AdSettings.PLACEMENTS.contains("fiches"));
        assertEquals(List.of("fiches"), ON.publicPlacements());
        assertFalse(ON.accountPlacements().contains("fiches"));
        assertEquals(List.of(), ON.with(null, Map.of("fiches", false)).publicPlacements());
        assertEquals(List.of(), ON.with(false, null).publicPlacements());
        // Couper les fiches ne touche pas aux espaces, et inversement.
        assertEquals(ON.accountPlacements(), ON.with(null, Map.of("fiches", false)).accountPlacements());
        assertEquals(List.of("fiches"), ON.with(null, Map.of("accueil", false)).publicPlacements());
        assertTrue(ON.placements().containsKey("fiches"));
        assertDoesNotThrow(() -> AccountRules.checkAdSettingsChange(account("admin", AdminRights.SUPER), null, Map.of("fiches", false)));
    }

    @Test
    void seulUnCompteAvecLeDroitTientLeReglageGeneral() {
        Account supra = account("admin", AdminRights.SUPER);
        Account chief = account("admin", AdminRights.CHIEF);
        Account delegated = account("admin", null, "active", true, false, Map.of("ads.manage", true));
        assertDoesNotThrow(() -> AccountRules.checkAdSettingsReader(supra));
        assertDoesNotThrow(() -> AccountRules.checkAdSettingsReader(delegated));
        assertDoesNotThrow(() -> AccountRules.checkAdSettingsChange(chief, false, null));
        assertDoesNotThrow(() -> AccountRules.checkAdSettingsChange(delegated, null, Map.of("module", false)));
        assertDoesNotThrow(() -> AccountRules.checkAdSettingsChange(supra, true, Map.of("accueil", true, "examens", false)));
        assertRefused(403, () -> AccountRules.checkAdSettingsReader(account("admin", null)));
        assertRefused(403, () -> AccountRules.checkAdSettingsChange(account("admin", null), false, null));
        assertRefused(403, () -> AccountRules.checkAdSettingsChange(account("learner", null), true, null));
        assertRefused(400, () -> AccountRules.checkAdSettingsChange(supra, null, null));
        assertRefused(400, () -> AccountRules.checkAdSettingsChange(supra, null, Map.of()));
        assertRefused(400, () -> AccountRules.checkAdSettingsChange(supra, null, Map.of("vitrine", true)));
        Map<String, Boolean> sansValeur = new HashMap<>();
        sansValeur.put("cartes", null);
        assertRefused(400, () -> AccountRules.checkAdSettingsChange(chief, null, sansValeur));
    }
}
