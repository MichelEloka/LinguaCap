package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/**
 * Ouverture des inscriptions par rôle (EVO-092) : toute l'administration lit le réglage ; le droit « signups.open »
 * (supra et chef administrateur d'office, délégable comme « ads.manage ») le change rôle par rôle ; la route publique
 * ne dit un rôle ouvert que si SIGNUP_OPEN est actif.
 */
class SignupSettingsTest {
    private static final OffsetDateTime CHANGED = OffsetDateTime.parse("2026-12-16T09:00:00Z");

    private static Account account(String role, String rank, Map<String, Boolean> overrides) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, overrides);
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    /** Store en mémoire : réglage courant et changements enregistrés. */
    static final class FakeStore extends IdentityStore {
        final Account caller;
        SignupSettings settings = SignupSettings.DEFAULT;
        final List<String> changes = new ArrayList<>();

        FakeStore(Account caller) {
            this.caller = caller;
        }

        @Override Account findAccount(UUID id) { return caller.id().equals(id) ? caller : null; }
        @Override void touch(UUID id) { }
        @Override void recordEmail(UUID id, String email) { }
        @Override AdSettings adSettings() { return AdSettings.DEFAULT; }
        @Override SignupSettings signupSettings() { return settings; }

        @Override SignupSettings updateSignupSettings(UUID callerId, Boolean learner, Boolean teacher, String requestId) {
            SignupSettings next = settings.with(learner, teacher);
            if (next.sameAs(settings)) return settings;
            changes.add(callerId + ":" + next.learnerOpen() + "/" + next.teacherOpen());
            settings = new SignupSettings(next.learnerOpen(), next.teacherOpen(), callerId, CHANGED);
            return settings;
        }
    }

    private static SignupSettingsResource resource(Account caller, boolean available) {
        FakeStore store = new FakeStore(caller);
        Accounts accounts = new Accounts();
        accounts.actor = new AccessGuardTest.FixedActor(caller.id());
        accounts.store = store;
        accounts.invitations = new InvitationStore();
        SignupSettingsResource resource = new SignupSettingsResource();
        resource.actor = new SignupRulesTest.PublicActor();
        resource.accounts = accounts;
        resource.store = store;
        resource.available = available;
        return resource;
    }

    @Test
    void leDroitEstAuSupraEtAuChefEtSeDonneAUnAdministrateur() {
        assertTrue(AdminRights.ALL.contains(AdminRights.SIGNUPS_OPEN));
        assertTrue(AdminRights.effective(account("admin", AdminRights.SUPER, Map.of())).contains("signups.open"));
        assertTrue(AdminRights.effective(account("admin", AdminRights.CHIEF, Map.of())).contains("signups.open"));
        assertFalse(AdminRights.effective(account("admin", null, Map.of())).contains("signups.open"));
        assertTrue(AdminRights.effective(account("admin", null, Map.of("signups.open", true))).contains("signups.open"));
        // Sans objet hors de l'administration.
        assertFalse(AdminRights.effective(account("teacher", null, Map.of("signups.open", true))).contains("signups.open"));
    }

    @Test
    void leChangementDemandeLeDroitEtUnRoleAuMoins() {
        Account chief = account("admin", AdminRights.CHIEF, Map.of());
        assertEquals(403, status(() -> AccountRules.checkSignupSettingsChange(account("admin", null, Map.of()), false, null)));
        assertEquals(400, status(() -> AccountRules.checkSignupSettingsChange(chief, null, null)));
        AccountRules.checkSignupSettingsChange(chief, false, null);
        AccountRules.checkSignupSettingsChange(account("admin", null, Map.of("signups.open", true)), null, true);
    }

    @Test
    void unChangementPartielGardeLAutreRole() {
        SignupSettings open = SignupSettings.DEFAULT;
        assertTrue(open.open("learner") && open.open("teacher"));
        assertFalse(open.open("follower"));
        assertFalse(open.open(null));
        SignupSettings teachersClosed = open.with(null, false);
        assertTrue(teachersClosed.learnerOpen());
        assertFalse(teachersClosed.teacherOpen());
        assertTrue(open.with(true, null).sameAs(open));
        assertEquals("Les inscriptions des professeurs sont fermées pour le moment.", SignupSettings.closedMessage("teacher"));
        assertEquals("Les inscriptions des élèves sont fermées pour le moment.", SignupSettings.closedMessage("learner"));
    }

    @Test
    void toutAdministrateurLitLeReglageSeulLeDroitLeChange() {
        SignupSettingsResource plain = resource(account("admin", null, Map.of()), true);
        SignupSettingsResource.SignupSettingsView view = plain.settings();
        assertTrue(view.learner() && view.teacher() && view.available());
        assertNull(view.updatedAt());
        assertEquals(403, status(() -> plain.update(new SignupSettingsResource.SignupSettingsChange(null, false))));

        assertEquals(403, status(() -> resource(account("teacher", null, Map.of()), true).settings()));

        Account chief = account("admin", AdminRights.CHIEF, Map.of());
        SignupSettingsResource chiefs = resource(chief, true);
        SignupSettingsResource.SignupSettingsView closed = chiefs.update(new SignupSettingsResource.SignupSettingsChange(null, false));
        assertTrue(closed.learner());
        assertFalse(closed.teacher());
        assertEquals(CHANGED, closed.updatedAt());
        assertEquals(List.of(chief.id() + ":true/false"), ((FakeStore) chiefs.store).changes);
        // Même état : rien n'est enregistré.
        chiefs.update(new SignupSettingsResource.SignupSettingsChange(true, false));
        assertEquals(1, ((FakeStore) chiefs.store).changes.size());
        assertEquals(400, status(() -> chiefs.update(new SignupSettingsResource.SignupSettingsChange(null, null))));
        assertEquals(400, status(() -> chiefs.update(null)));
    }

    @Test
    void laRoutePubliqueSuitSignupOpenEtLeReglage() {
        SignupSettingsResource open = resource(account("admin", AdminRights.CHIEF, Map.of()), true);
        ((FakeStore) open.store).settings = new SignupSettings(true, false, null, null);
        assertEquals(new SignupSettingsResource.PublicSignupSettings(true, false), open.publicSettings());

        SignupSettingsResource notYet = resource(account("admin", AdminRights.CHIEF, Map.of()), false);
        assertEquals(new SignupSettingsResource.PublicSignupSettings(false, false), notYet.publicSettings());
        assertFalse(notYet.settings().available());
    }
}
