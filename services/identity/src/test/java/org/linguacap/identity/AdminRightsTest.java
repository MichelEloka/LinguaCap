package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/**
 * Supra administrateur, chef administrateur et droits par compte (EVO-069) : droits par défaut et effectifs, actions
 * protégées, réglage des droits, rang, transfert, amorçage par empreinte de l'adresse.
 */
class AdminRightsTest {
    private static Account account(String role, String rank, Map<String, Boolean> overrides) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, overrides);
    }

    private static Account admin() {
        return account("admin", null, Map.of());
    }

    private static Account supra() {
        return account("admin", AdminRights.SUPER, Map.of());
    }

    private static Account chief() {
        return account("admin", AdminRights.CHIEF, Map.of());
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void defaultsAndEffectiveRights() {
        assertEquals(Set.copyOf(AdminRights.ALL), AdminRights.effective(supra()));
        assertEquals(Set.copyOf(AdminRights.ALL), AdminRights.effective(chief()));
        Set<String> plain = AdminRights.effective(admin());
        assertTrue(plain.containsAll(List.of("invite", "accounts.disable", "accounts.delete", "signups.decide", "invite.revoke")));
        assertFalse(plain.contains("admins.delete"));
        assertFalse(plain.contains("rights.manage"));
        assertEquals(Set.of("invite"), AdminRights.effective(account("learner", null, Map.of())));
        assertEquals(Set.of("invite"), AdminRights.effective(account("teacher", null, Map.of())));
        assertEquals(Set.of(), AdminRights.effective(account("staff", null, Map.of())));
        assertEquals(Set.of(), AdminRights.effective(account("follower", null, Map.of())));
        // Écarts : droit retiré à un élève, droit donné à un administrateur ; le supra garde tout.
        assertEquals(Set.of(), AdminRights.effective(account("learner", null, Map.of("invite", false))));
        assertTrue(AdminRights.effective(account("admin", null, Map.of("admins.delete", true))).contains("admins.delete"));
        assertEquals(Set.copyOf(AdminRights.ALL), AdminRights.effective(account("admin", AdminRights.SUPER, Map.of("invite", false))));
        assertFalse(AdminRights.effective(account("admin", AdminRights.CHIEF, Map.of("admins.delete", false))).contains("admins.delete"));
        // Un droit sans objet pour le rôle est ignoré.
        assertEquals(Set.of("invite"), AdminRights.effective(account("learner", null, Map.of("admins.delete", true))));
    }

    @Test
    void nobodyActsOnTheSuperAdmin() {
        Account supra = supra();
        for (Account caller : List.of(admin(), chief(), account("admin", null, Map.of("admins.delete", true, "admins.disable", true)))) {
            assertEquals(409, status(() -> AdminRights.checkActOn(caller, supra, AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE)));
            assertEquals(409, status(() -> AdminRights.checkActOn(caller, supra, AdminRights.ACCOUNTS_DISABLE, AdminRights.ADMINS_DISABLE)));
            assertEquals(409, status(() -> AdminRights.checkRightsChange(caller, supra, List.of())));
            assertFalse(AdminRights.sees(caller, supra));
        }
        assertTrue(AdminRights.sees(supra, supra));
        assertEquals(409, status(() -> AccountRules.checkSelfDeletion(supra, supra.email())));
    }

    @Test
    void protectedActions() {
        Account admin = admin();
        Account other = admin();
        Account learner = account("learner", null, Map.of());
        // Administrateur sans rang : agit sur les comptes, pas sur les autres administrateurs.
        assertDoesNotThrow(() -> AdminRights.checkActOn(admin, learner, AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE));
        assertEquals(403, status(() -> AdminRights.checkActOn(admin, other, AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE)));
        assertEquals(403, status(() -> AdminRights.checkActOn(admin, other, AdminRights.ACCOUNTS_DISABLE, AdminRights.ADMINS_DISABLE)));
        // Le droit donné par le supra le permet ; le chef, lui, n'est touché que par le supra.
        Account deleter = account("admin", null, Map.of("admins.delete", true));
        assertDoesNotThrow(() -> AdminRights.checkActOn(deleter, other, AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE));
        assertEquals(403, status(() -> AdminRights.checkActOn(deleter, chief(), AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE)));
        assertDoesNotThrow(() -> AdminRights.checkActOn(supra(), chief(), AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE));
        assertDoesNotThrow(() -> AdminRights.checkActOn(chief(), other, AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE));
        // Droit retiré : refus.
        Account limited = account("admin", null, Map.of("accounts.delete", false));
        assertEquals(403, status(() -> AdminRights.checkActOn(limited, learner, AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE)));
        assertEquals(403, status(() -> AdminRights.require(account("learner", null, Map.of("invite", false)), AdminRights.INVITE)));
        assertDoesNotThrow(() -> AdminRights.require(learner, AdminRights.INVITE));
    }

    @Test
    void actingOnOneselfIsLeftToTheAccountRules() {
        // Se désactiver, changer son rôle ou se supprimer : refusés ensuite par les règles du compte (409), pas par un droit.
        for (Account self : List.of(admin(), supra(), chief())) {
            assertDoesNotThrow(() -> AdminRights.checkActOn(self, self, AdminRights.ACCOUNTS_DISABLE, AdminRights.ADMINS_DISABLE));
            assertDoesNotThrow(() -> AdminRights.checkActOn(self, self, AdminRights.ADMINS_APPOINT, AdminRights.ADMINS_APPOINT));
            assertDoesNotThrow(() -> AdminRights.checkActOn(self, self, AdminRights.ACCOUNTS_EDIT, null));
            assertEquals(409, status(() -> AccountRules.checkStatusChange(self.id(), self, "disabled", 3)));
        }
        // Modifier sa propre fiche demande le droit sur les comptes.
        Account limited = account("admin", null, Map.of("accounts.edit", false));
        assertEquals(403, status(() -> AdminRights.checkActOn(limited, limited, AdminRights.ACCOUNTS_EDIT, null)));
    }

    @Test
    void rightsChanges() {
        Account admin = admin();
        Account learner = account("learner", null, Map.of());
        // Un administrateur retire et rend le droit d'inviter d'un élève.
        assertEquals(Map.of("invite", false), AdminRights.checkRightsChange(admin, learner, List.of()));
        assertEquals(Map.of(), AdminRights.checkRightsChange(admin, learner, List.of("invite")));
        assertEquals(400, status(() -> AdminRights.checkRightsChange(admin, learner, List.of("accounts.delete"))));
        assertEquals(400, status(() -> AdminRights.checkRightsChange(admin, learner, List.of("inconnu"))));
        assertEquals(400, status(() -> AdminRights.checkRightsChange(admin, learner, null)));
        // Pas sur un autre administrateur sans « rights.manage », jamais sur soi.
        Account other = admin();
        assertEquals(403, status(() -> AdminRights.checkRightsChange(admin, other, List.of())));
        assertEquals(409, status(() -> AdminRights.checkRightsChange(admin, admin, List.of())));
        assertEquals(409, status(() -> AdminRights.checkRightsChange(admin, account("staff", null, Map.of()), List.of())));
        // Le supra retire le droit d'inviter à un administrateur et lui donne celui de supprimer des administrateurs.
        List<String> wanted = new java.util.ArrayList<>(AdminRights.ADMIN_DEFAULTS);
        wanted.remove("invite");
        wanted.add("admins.delete");
        assertEquals(Map.of("invite", false, "admins.delete", true), AdminRights.checkRightsChange(supra(), other, wanted));
        // Le chef règle les droits d'un administrateur, pas ceux d'un autre chef ; le supra règle ceux du chef.
        assertDoesNotThrow(() -> AdminRights.checkRightsChange(chief(), other, wanted));
        assertEquals(403, status(() -> AdminRights.checkRightsChange(chief(), chief(), List.of())));
        assertEquals(Map.of("rights.manage", false), AdminRights.checkRightsChange(supra(), chief(),
                AdminRights.ALL.stream().filter(right -> !right.equals("rights.manage")).toList()));
        // On ne donne pas un droit qu'on n'a pas.
        Account manager = account("admin", null, Map.of("rights.manage", true));
        assertEquals(403, status(() -> AdminRights.checkRightsChange(manager, other, List.of("admins.delete"))));
        // Compte inactif : rien ne se règle.
        Account disabled = new Account(UUID.randomUUID(), "Off", "learner", null, "disabled", null, Set.of(), "de",
                "off@example.org", "", null, null, null, Set.of(), false, false, null, Map.of());
        assertEquals(409, status(() -> AdminRights.checkRightsChange(admin, disabled, List.of())));
    }

    @Test
    void linguaKlarQuizRightIsForSupraAndChiefAndDelegable() {
        // EVO-140 : programmer et annuler les quiz LinguaKlar ouverts à tout un niveau.
        assertTrue(AdminRights.ALL.contains("quizzes.linguaklar"));
        assertFalse(AdminRights.can(admin(), AdminRights.QUIZZES_LINGUAKLAR));
        assertTrue(AdminRights.can(chief(), AdminRights.QUIZZES_LINGUAKLAR));
        assertTrue(AdminRights.can(supra(), AdminRights.QUIZZES_LINGUAKLAR));
        assertTrue(AdminRights.can(account("admin", null, Map.of("quizzes.linguaklar", true)), AdminRights.QUIZZES_LINGUAKLAR));
        assertFalse(AdminRights.can(account("teacher", null, Map.of("quizzes.linguaklar", true)), AdminRights.QUIZZES_LINGUAKLAR));
        assertFalse(AdminRights.adjustable("learner").contains("quizzes.linguaklar"));
    }

    @Test
    void teamMessagesRightIsForSupraAndChiefAndDelegable() {
        // EVO-144 : écrire aux utilisateurs au nom de l'équipe LinguaKlar.
        assertTrue(AdminRights.ALL.contains("messages.team"));
        assertFalse(AdminRights.can(admin(), AdminRights.MESSAGES_TEAM), "Un administrateur simple ne l’a pas d’office");
        assertTrue(AdminRights.can(chief(), AdminRights.MESSAGES_TEAM));
        assertTrue(AdminRights.can(supra(), AdminRights.MESSAGES_TEAM));
        assertTrue(AdminRights.can(account("admin", null, Map.of("messages.team", true)), AdminRights.MESSAGES_TEAM));
        assertFalse(AdminRights.can(account("teacher", null, Map.of("messages.team", true)), AdminRights.MESSAGES_TEAM));
        assertFalse(AdminRights.adjustable("learner").contains("messages.team"));
        assertEquals(403, status(() -> AdminRights.require(admin(), AdminRights.MESSAGES_TEAM)));
        // Le chef le donne à un administrateur (écart gardé), puis le retire (retour aux droits par défaut).
        Account plain = admin();
        List<String> defaults = List.copyOf(AdminRights.ADMIN_DEFAULTS);
        List<String> withTeam = new java.util.ArrayList<>(defaults);
        withTeam.add("messages.team");
        assertEquals(Map.of("messages.team", true), AdminRights.checkRightsChange(chief(), plain, withTeam));
        Account delegated = account("admin", null, Map.of("messages.team", true));
        assertEquals(Map.of(), AdminRights.checkRightsChange(chief(), delegated, defaults));
        // Un administrateur qui ne l'a pas ne le donne pas.
        Account manager = account("admin", null, Map.of("rights.manage", true));
        assertEquals(403, status(() -> AdminRights.checkRightsChange(manager, plain, withTeam)));
    }

    @Test
    void rankAndTransfer() {
        Account supra = supra();
        Account admin = admin();
        assertEquals(AdminRights.CHIEF, AdminRights.checkRankChange(supra, admin, "chief"));
        assertNull(AdminRights.checkRankChange(supra, chief(), "admin"));
        assertEquals(403, status(() -> AdminRights.checkRankChange(chief(), admin, "chief")));
        assertEquals(403, status(() -> AdminRights.checkRankChange(admin, admin(), "chief")));
        assertEquals(400, status(() -> AdminRights.checkRankChange(supra, admin, "super")));
        assertEquals(409, status(() -> AdminRights.checkRankChange(supra, supra, "admin")));
        assertEquals(409, status(() -> AdminRights.checkRankChange(supra, account("teacher", null, Map.of()), "chief")));

        assertDoesNotThrow(() -> AdminRights.checkTransfer(supra, admin, " ADMIN@example.org "));
        assertEquals(400, status(() -> AdminRights.checkTransfer(supra, admin, "autre@example.org")));
        assertEquals(403, status(() -> AdminRights.checkTransfer(chief(), admin, "admin@example.org")));
        assertEquals(409, status(() -> AdminRights.checkTransfer(supra, supra, "admin@example.org")));
        assertEquals(409, status(() -> AdminRights.checkTransfer(supra, account("learner", null, Map.of()), "admin@example.org")));
    }

    @Test
    void bootstrapByEmailFingerprint() {
        String fingerprint = "7b2f3a3c7a6d1c0d4a6ab1d1c6d2e8ad4a1b2b5f1fbc5a4c5d7a4e6b3c2d1e0f";
        assertFalse(AccountRules.matchesSha256("someone@example.org", fingerprint));
        // Empreinte SHA-256 de « owner@example.org ».
        String owner = java.util.HexFormat.of().formatHex(sha256("owner@example.org"));
        assertTrue(AccountRules.matchesSha256("owner@example.org", owner));
        assertTrue(AccountRules.matchesSha256("owner@example.org", " " + owner.toUpperCase() + " "));
        assertFalse(AccountRules.matchesSha256("owner@example.org", ""));
        assertFalse(AccountRules.matchesSha256("", owner));
    }

    private static byte[] sha256(String value) {
        try {
            return java.security.MessageDigest.getInstance("SHA-256").digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
