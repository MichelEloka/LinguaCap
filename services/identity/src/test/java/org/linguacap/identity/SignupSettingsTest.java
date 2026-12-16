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

        @Override SignupSettings updateSignupSettings(UUID callerId, SignupSettings.Change change, String requestId) {
            SignupSettings next = settings.with(change);
            if (next.sameAs(settings)) return settings;
            changes.add(callerId + ":" + next.learnerOpen() + "/" + next.teacherOpen()
                    + (next.immediateAccess() ? "" : " validation") + (next.phoneRequired() ? " téléphone" : ""));
            settings = new SignupSettings(next.learnerOpen(), next.teacherOpen(), next.immediateAccess(),
                    next.phoneRequired(), callerId, CHANGED);
            return settings;
        }
    }

    /** Service de SMS configuré ou non, sans lecture de configuration. */
    static final class FakePhone extends PhoneSettings {
        final boolean available;

        FakePhone(boolean available) {
            this.available = available;
        }

        @Override boolean available() { return available; }
    }

    private static SignupSettings.Change change(Boolean learner, Boolean teacher) {
        return new SignupSettings.Change(learner, teacher, null, null);
    }

    private static SignupSettingsResource.SignupSettingsChange roles(Boolean learner, Boolean teacher) {
        return new SignupSettingsResource.SignupSettingsChange(learner, teacher, null, null);
    }

    private static SignupSettingsResource resource(Account caller, boolean available) {
        return resource(caller, available, false);
    }

    private static SignupSettingsResource resource(Account caller, boolean available, boolean phoneAvailable) {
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
        resource.phone = new FakePhone(phoneAvailable);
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
        assertEquals(403, status(() -> AccountRules.checkSignupSettingsChange(account("admin", null, Map.of()), change(false, null), false)));
        assertEquals(400, status(() -> AccountRules.checkSignupSettingsChange(chief, change(null, null), false)));
        assertEquals(400, status(() -> AccountRules.checkSignupSettingsChange(chief, null, false)));
        AccountRules.checkSignupSettingsChange(chief, change(false, null), false);
        AccountRules.checkSignupSettingsChange(account("admin", null, Map.of("signups.open", true)), change(null, true), false);
    }

    /** EVO-095 : l'accès immédiat a son propre droit, délégable comme les autres ; chaque réglage exige le sien. */
    @Test
    void lAccesImmediatASonPropreDroitDelegable() {
        assertTrue(AdminRights.ALL.contains(AdminRights.SIGNUPS_IMMEDIATE));
        assertTrue(AdminRights.effective(account("admin", AdminRights.SUPER, Map.of())).contains("signups.immediate"));
        assertTrue(AdminRights.effective(account("admin", AdminRights.CHIEF, Map.of())).contains("signups.immediate"));
        assertFalse(AdminRights.effective(account("admin", null, Map.of())).contains("signups.immediate"));
        // Le supra peut le retirer au chef, comme tout droit ; un administrateur ne l'a que s'il l'a reçu.
        assertFalse(AdminRights.effective(account("admin", AdminRights.CHIEF, Map.of("signups.immediate", false)))
                .contains("signups.immediate"));
        Account delegate = account("admin", null, Map.of("signups.immediate", true));
        assertTrue(AdminRights.effective(delegate).contains("signups.immediate"));

        SignupSettings.Change immediateOff = new SignupSettings.Change(null, null, false, null);
        AccountRules.checkSignupSettingsChange(delegate, immediateOff, false);
        // Le droit d'ouvrir ou de fermer les inscriptions ne donne pas celui de régler l'accès immédiat, et inversement.
        Account opener = account("admin", null, Map.of("signups.open", true));
        assertEquals(403, status(() -> AccountRules.checkSignupSettingsChange(opener, immediateOff, false)));
        assertEquals(403, status(() -> AccountRules.checkSignupSettingsChange(delegate, change(false, null), false)));
        assertEquals(403, status(() -> AccountRules.checkSignupSettingsChange(delegate,
                new SignupSettings.Change(false, null, false, null), false)));

        // Accès immédiat par défaut ; un changement partiel garde les autres réglages.
        assertTrue(SignupSettings.DEFAULT.immediateAccess());
        SignupSettings validated = SignupSettings.DEFAULT.with(immediateOff);
        assertFalse(validated.immediateAccess());
        assertTrue(validated.learnerOpen() && validated.teacherOpen());
        assertFalse(validated.sameAs(SignupSettings.DEFAULT));
    }

    /** EVO-096 : le téléphone exigé se règle par le supra ou le chef seulement, et jamais sans service de SMS. */
    @Test
    void leTelephoneExigeEstAuSupraEtAuChefEtDemandeLeServiceDeSms() {
        SignupSettings.Change on = new SignupSettings.Change(null, null, null, true);
        Account chief = account("admin", AdminRights.CHIEF, Map.of());
        Account superAdmin = account("admin", AdminRights.SUPER, Map.of());
        Account everyRight = account("admin", null, Map.of("signups.open", true, "signups.immediate", true));
        assertEquals(403, status(() -> AccountRules.checkSignupSettingsChange(everyRight, on, true)));
        assertEquals(409, status(() -> AccountRules.checkSignupSettingsChange(chief, on, false)));
        AccountRules.checkSignupSettingsChange(chief, on, true);
        AccountRules.checkSignupSettingsChange(superAdmin, on, true);
        // Le couper reste possible sans service de SMS (on ne reste jamais bloqué avec l'exigence active).
        AccountRules.checkSignupSettingsChange(chief, new SignupSettings.Change(null, null, null, false), false);
        assertFalse(SignupSettings.DEFAULT.phoneRequired());

        SignupSettingsResource chiefs = resource(chief, true, true);
        SignupSettingsResource.SignupSettingsView view = chiefs.settings();
        assertTrue(view.immediateAccess() && view.phoneAvailable());
        assertFalse(view.phoneRequired());
        SignupSettingsResource.SignupSettingsView changed = chiefs.update(
                new SignupSettingsResource.SignupSettingsChange(null, null, false, true));
        assertFalse(changed.immediateAccess());
        assertTrue(changed.phoneRequired());
        assertTrue(changed.learner() && changed.teacher());
        assertEquals(List.of(chief.id() + ":true/true validation téléphone"), ((FakeStore) chiefs.store).changes);
        assertFalse(resource(chief, true, false).settings().phoneAvailable());
    }

    @Test
    void unChangementPartielGardeLAutreRole() {
        SignupSettings open = SignupSettings.DEFAULT;
        assertTrue(open.open("learner") && open.open("teacher"));
        assertFalse(open.open("follower"));
        assertFalse(open.open(null));
        SignupSettings teachersClosed = open.with(change(null, false));
        assertTrue(teachersClosed.learnerOpen());
        assertFalse(teachersClosed.teacherOpen());
        assertTrue(open.with(change(true, null)).sameAs(open));
        assertEquals("Les inscriptions des professeurs sont fermées pour le moment.", SignupSettings.closedMessage("teacher"));
        assertEquals("Les inscriptions des élèves sont fermées pour le moment.", SignupSettings.closedMessage("learner"));
    }

    @Test
    void toutAdministrateurLitLeReglageSeulLeDroitLeChange() {
        SignupSettingsResource plain = resource(account("admin", null, Map.of()), true);
        SignupSettingsResource.SignupSettingsView view = plain.settings();
        assertTrue(view.learner() && view.teacher() && view.available());
        assertNull(view.updatedAt());
        assertEquals(403, status(() -> plain.update(roles(null, false))));

        assertEquals(403, status(() -> resource(account("teacher", null, Map.of()), true).settings()));

        Account chief = account("admin", AdminRights.CHIEF, Map.of());
        SignupSettingsResource chiefs = resource(chief, true);
        SignupSettingsResource.SignupSettingsView closed = chiefs.update(roles(null, false));
        assertTrue(closed.learner());
        assertFalse(closed.teacher());
        assertEquals(CHANGED, closed.updatedAt());
        assertEquals(List.of(chief.id() + ":true/false"), ((FakeStore) chiefs.store).changes);
        // Même état : rien n'est enregistré.
        chiefs.update(roles(true, false));
        assertEquals(1, ((FakeStore) chiefs.store).changes.size());
        assertEquals(400, status(() -> chiefs.update(roles(null, null))));
        assertEquals(400, status(() -> chiefs.update(null)));
    }

    @Test
    void laRoutePubliqueSuitSignupOpenEtLeReglage() {
        SignupSettingsResource open = resource(account("admin", AdminRights.CHIEF, Map.of()), true);
        ((FakeStore) open.store).settings = new SignupSettings(true, false, true, false, null, null);
        assertEquals(new SignupSettingsResource.PublicSignupSettings(true, false, true), open.publicSettings());
        // Accès immédiat coupé : la page d'inscription annonce la validation par l'équipe.
        ((FakeStore) open.store).settings = new SignupSettings(true, true, false, false, null, null);
        assertEquals(new SignupSettingsResource.PublicSignupSettings(true, true, false), open.publicSettings());

        SignupSettingsResource notYet = resource(account("admin", AdminRights.CHIEF, Map.of()), false);
        assertEquals(new SignupSettingsResource.PublicSignupSettings(false, false, true), notYet.publicSettings());
        assertFalse(notYet.settings().available());
    }
}
