package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.common.Actor;
import org.linguacap.identity.AdminSchoolResource.AdminSchool;
import org.linguacap.identity.SchoolResource.SchoolCard;
import org.linguacap.identity.SchoolResource.SchoolCodeView;
import org.linguacap.identity.SchoolResource.SchoolDetail;
import org.linguacap.identity.SchoolRules.Member;
import org.linguacap.identity.SchoolRules.Membership;
import org.linguacap.identity.SchoolRules.Roster;
import org.linguacap.identity.SchoolRules.School;
import org.linguacap.identity.SchoolRules.Settings;

/**
 * Routes des écoles (EVO-098) avec un magasin en mémoire : rôles admis, corps contrôlés avant tout appel, droit
 * « schools.manage » de l'administration, école dans GET /me (couleur et logo), fiche d'un élève vue par un professeur de
 * son école, invitation dans une école, intention d'école à l'inscription.
 */
class SchoolResourceTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String LOGO = "https://cdn.example.org/logos/goethe.png";

    static JsonNode body(String json) {
        try {
            return json == null ? null : JSON.readTree(json);
        } catch (Exception error) {
            throw new IllegalArgumentException(error);
        }
    }

    @SuppressWarnings("unchecked")
    static String refusal(int status, Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        assertEquals(status, error.getResponse().getStatus());
        return String.valueOf(((Map<String, Object>) error.getResponse().getEntity()).get("message"));
    }

    /** Magasin en mémoire : écoles et adhésions, appels d'écriture retenus. */
    static final class FakeSchools extends SchoolStore {
        final Map<UUID, Roster> schools = new LinkedHashMap<>();
        final List<String> calls = new ArrayList<>();

        Roster add(String name, String status, String logoUrl, Member... members) {
            School school = new School(UUID.randomUUID(), name, "", members.length == 0 ? null : members[0].profileId(),
                    status, "K7M2Q9XA", Settings.DEFAULT, SchoolRulesTest.T0, SchoolRulesTest.T0, null, null, "", null, "",
                    "marine", logoUrl);
            Roster roster = new Roster(school, List.of(members));
            schools.put(school.id(), roster);
            return roster;
        }

        @Override Membership membership(UUID profileId) {
            for (Roster roster : schools.values()) {
                Member member = roster.member(profileId);
                if (member != null) {
                    School school = roster.school();
                    return new Membership(school.id(), school.name(), school.status(), member.role(), member.status(),
                            school.color(), school.logoUrl());
                }
            }
            return null;
        }

        @Override Roster roster(UUID schoolId) { return schools.get(schoolId); }

        @Override Context context(UUID callerId, UUID learnerId) {
            UUID learnerSchool = null;
            boolean same = false;
            for (Roster roster : schools.values()) {
                Member learner = roster.member(learnerId);
                if (learner != null && learner.learner() && roster.school().active()) learnerSchool = roster.school().id();
                same |= SchoolRules.sameSchool(roster, callerId, learnerId);
            }
            return new Context(same, learnerSchool);
        }

        @Override List<SchoolCard> search(String query) {
            calls.add("search:" + query);
            return schools.values().stream().map(Roster::school)
                    .filter(school -> school.active() && school.name().toLowerCase().contains(query.toLowerCase()))
                    .map(school -> new SchoolCard(school.id(), school.name(), school.description(), school.color(),
                            school.logo(), 0, 0)).toList();
        }

        @Override SchoolCodeView publicCode(String code) {
            return schools.values().stream().map(Roster::school)
                    .filter(school -> school.active() && school.inviteCode().equals(code))
                    .map(school -> new SchoolCodeView(school.id(), school.name())).findFirst().orElse(null);
        }

        @Override SchoolRules.Intent checkIntent(SchoolRules.Intent intent) {
            calls.add("intent:" + intent.action());
            if ("create".equals(intent.action()) && "École prise".equals(intent.name())) {
                throw org.linguacap.common.HttpError.conflict(SchoolRules.NAME_TAKEN);
            }
            return "code".equals(intent.action()) ? intent.withSchool(schools.keySet().iterator().next()) : intent;
        }

        @Override boolean teachesIn(UUID teacherId, UUID schoolId) {
            Roster roster = schools.get(schoolId);
            return roster != null && roster.school().active() && roster.teaches(teacherId);
        }

        @Override UUID create(Account caller, String name, String description, String requestId) {
            calls.add("create:" + name + "/" + description);
            Roster roster = add(name, "active", null, SchoolRulesTest.member(caller, "principal", "active", 0));
            return roster.school().id();
        }

        @Override void request(Account caller, UUID schoolId, String message, String requestId) {
            calls.add("request:" + message);
        }

        @Override UUID joinByCode(Account caller, String code, String requestId) {
            calls.add("join:" + code);
            return schools.keySet().iterator().next();
        }

        @Override void cancel(Account caller, String requestId) { calls.add("cancel"); }

        @Override void accept(Account caller, UUID schoolId, UUID memberId, String message, String requestId) {
            calls.add("accept:" + message);
        }

        @Override void refuse(Account caller, UUID schoolId, UUID memberId, String message, String requestId) {
            calls.add("refuse:" + message);
        }

        @Override boolean leave(Account caller, UUID schoolId, String requestId) {
            calls.add("leave");
            return true;
        }

        @Override void update(Account caller, UUID schoolId, SchoolResource.Change change, boolean admin, String requestId) {
            calls.add("update:" + change.name() + "/" + change.description() + "/" + change.color() + "/" + admin);
        }

        @Override void settings(Account caller, UUID schoolId, SchoolRules.SettingsChange change, String requestId) {
            calls.add("settings:" + change.wallEnabled());
        }

        @Override void suspend(Account admin, UUID schoolId, String reason, String requestId) {
            calls.add("suspend:" + reason);
        }

        @Override void reactivate(Account admin, UUID schoolId, String requestId) { calls.add("reactivate"); }

        @Override void delete(Account admin, UUID schoolId, String reason, String requestId) {
            calls.add("delete:" + reason);
        }

        @Override void changePrincipal(Account caller, UUID schoolId, UUID memberId, boolean admin, String requestId) {
            calls.add("principal:" + admin);
        }

        @Override void changeReferent(Account caller, UUID schoolId, UUID learnerId, UUID teacherId, String requestId) {
            calls.add("referent");
        }

        @Override List<AdminSchool> adminList(String query, String status) {
            calls.add("list:" + query + "/" + status);
            return List.of();
        }

        @Override void adminRemove(Account admin, UUID schoolId, UUID memberId, String note, String requestId) {
            calls.add("remove:" + note);
        }
    }

    /** Invitations de professeurs (EVO-104) : aucune. */
    static final class NoSchoolInvitations extends SchoolInvitationStore {
        @Override List<SchoolInvitationRules.Invitation> adminList(UUID schoolId) { return List.of(); }
    }

    /** Comptes connus (fausse base d'Identités). */
    static final class FakeIdentities extends IdentityStore {
        final Map<UUID, Account> accounts = new HashMap<>();

        @Override Account findAccount(UUID id) { return accounts.get(id); }
        @Override void touch(UUID id) { }
        @Override void recordEmail(UUID id, String email) { }
        @Override OffsetDateTime signupSubmittedAt(UUID userId) { return null; }
        @Override IdentityResource.TeacherProfile teacherProfile(UUID teacherId) { return null; }
        @Override AdSettings adSettings() { return AdSettings.DEFAULT; }
        @Override List<String> teacherLanguages(UUID teacherId) { return List.of(); }
        @Override AnalyticsConsent analyticsConsent(UUID id) { return new AnalyticsConsent(false, null); }
    }

    /** Une école active (principal, professeur, élève) et une école suspendue ; les deux magasins simulés. */
    static final class World {
        final FakeSchools schools = new FakeSchools();
        final FakeIdentities identities = new FakeIdentities();
        final Account principal = known(SchoolRulesTest.account("teacher", null));
        final Account teacher = known(SchoolRulesTest.account("teacher", null));
        final Account learner = known(SchoolRulesTest.account("learner", teacher.id()));
        final Account personal = known(SchoolRulesTest.account("learner", principal.id()));
        final Account outsider = known(SchoolRulesTest.account("teacher", null));
        final Account loner = known(SchoolRulesTest.account("learner", null));
        final Account admin = known(SchoolRulesTest.admin(null, Map.of()));
        final Account chief = known(SchoolRulesTest.admin(AdminRights.CHIEF, Map.of()));
        final Account delegate = known(SchoolRulesTest.admin(null, Map.of("schools.manage", true)));
        final Account suspendedPrincipal = known(SchoolRulesTest.account("teacher", null));
        final Account suspendedLearner = known(SchoolRulesTest.account("learner", null));
        final Roster school;
        final Roster suspended;

        World() {
            school = schools.add("École Goethe", "active", LOGO, SchoolRulesTest.member(principal, "principal", "active", 0),
                    SchoolRulesTest.member(teacher, "teacher", "active", 1),
                    SchoolRulesTest.member(learner, "learner", "active", 2));
            suspended = schools.add("École Schiller", "suspended", "http://pas-une-adresse-publique",
                    SchoolRulesTest.member(suspendedPrincipal, "principal", "active", 0),
                    SchoolRulesTest.member(suspendedLearner, "learner", "active", 1));
        }

        private Account known(Account account) {
            identities.accounts.put(account.id(), account);
            return account;
        }

        Accounts accounts(Account caller) {
            Accounts accounts = new Accounts();
            accounts.actor = new AccessGuardTest.FixedActor(caller.id());
            accounts.store = identities;
            accounts.invitations = new InvitationStore();
            return accounts;
        }

        SchoolResource resource(Account caller) {
            SchoolResource resource = new SchoolResource();
            resource.actor = new SignupRulesTest.PublicActor();
            resource.accounts = accounts(caller);
            resource.store = schools;
            return resource;
        }

        AdminSchoolResource admin(Account caller) {
            AdminSchoolResource resource = new AdminSchoolResource();
            resource.accounts = accounts(caller);
            resource.store = schools;
            resource.invitations = new NoSchoolInvitations();
            return resource;
        }

        IdentityResource profiles(Account caller) {
            IdentityResource resource = new IdentityResource();
            resource.accounts = accounts(caller);
            resource.store = identities;
            resource.json = JSON;
            resource.termsVersion = "2026-12";
            resource.schools = schools;
            return resource;
        }
    }

    @Test
    void laRechercheEstReserveeAuxElevesEtAuxProfesseursEtOuverteALInscription() {
        World world = new World();
        List<SchoolCard> found = world.resource(world.loner).search(" goethe ");
        assertEquals(1, found.size());
        assertEquals("marine", found.get(0).color());
        assertEquals(LOGO, found.get(0).logoUrl());
        assertEquals(List.of("search:goethe"), world.schools.calls);
        assertEquals(SchoolRules.ONLY_MEMBERS, refusal(403, () -> world.resource(world.admin).search("goethe")));
        assertEquals("Saisissez au moins 2 caractères.", refusal(400, () -> world.resource(world.loner).search("g")));
        // Sans session : mêmes règles ; une école suspendue n'apparaît pas.
        assertEquals(1, world.resource(world.loner).publicSearch("École").size());
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> world.resource(world.loner).publicSearch(null)).getResponse().getStatus());
        assertEquals(world.school.school().id(), world.resource(world.loner).publicCode("k7m2-q9xa").id());
        assertEquals(SchoolRules.UNKNOWN_CODE, refusal(404, () -> world.resource(world.loner).publicCode("ZZZZZZZZ")));
        assertEquals(SchoolRules.UNKNOWN_CODE, refusal(404, () -> world.resource(world.loner).publicCode("abc")));
    }

    @Test
    void creationDemandeEtCodeControlentLeCorpsAvantToutAppel() {
        World world = new World();
        assertEquals("Seul un professeur crée une école.",
                refusal(403, () -> world.resource(world.loner).create(body("{\"name\":\"École Heine\"}"))));
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> world.resource(world.outsider).create(body("{\"name\":\"É\"}"))).getResponse().getStatus());
        assertEquals("Champ inconnu : logoUrl.", refusal(400, () -> world.resource(world.outsider)
                .create(body("{\"name\":\"École Heine\",\"logoUrl\":\"https://x.org/a.png\"}"))));
        assertTrue(world.schools.calls.isEmpty());
        Response created = world.resource(world.outsider).create(body("{\"name\":\" École  Heine \",\"description\":\"Soir.\"}"));
        assertEquals(201, created.getStatus());
        SchoolDetail detail = (SchoolDetail) created.getEntity();
        assertEquals("principal", detail.me().role());
        assertEquals("École Heine", detail.name());
        assertEquals(List.of("create:École Heine/Soir."), world.schools.calls);

        world.schools.calls.clear();
        assertEquals(400, assertThrows(WebApplicationException.class, () -> world.resource(world.loner)
                .request(world.school.school().id(), body("{\"message\":\"" + "m".repeat(301) + "\"}"))).getResponse().getStatus());
        assertEquals(SchoolRules.ONLY_MEMBERS, refusal(403, () -> world.resource(world.admin)
                .request(world.school.school().id(), body("{}"))));
        assertEquals(201, world.resource(world.loner).request(world.school.school().id(), body("{\"message\":\" Bonjour \"}"))
                .getStatus());
        assertEquals(List.of("request:Bonjour"), world.schools.calls);

        world.schools.calls.clear();
        assertEquals(403, assertThrows(WebApplicationException.class, () -> world.resource(world.outsider)
                .join(body("{\"code\":\"K7M2Q9XA\"}"))).getResponse().getStatus());
        assertEquals(SchoolRules.UNKNOWN_CODE, refusal(404, () -> world.resource(world.loner).join(body("{\"code\":\"0O1I\"}"))));
        assertTrue(world.schools.calls.isEmpty(), "code mal formé : aucun appel");
        world.resource(world.loner).join(body("{\"code\":\"k7m2 q9xa\"}"));
        assertEquals(List.of("join:K7M2Q9XA"), world.schools.calls);
        assertEquals(Map.of("cancelled", true), world.resource(world.loner).cancel(body("{}")));
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> world.resource(world.loner).cancel(body("{\"x\":1}"))).getResponse().getStatus());
    }

    @Test
    void monEcoleSelonLAdhesion() {
        World world = new World();
        assertEquals("Vous ne faites partie d’aucune école.", refusal(404, () -> world.resource(world.loner).mine()));
        assertEquals(SchoolRules.SUSPENDED, refusal(409, () -> world.resource(world.suspendedLearner).mine()));
        SchoolDetail mine = world.resource(world.teacher).mine();
        assertEquals("teacher", mine.me().role());
        assertEquals("K7M2Q9XA", mine.inviteCode());
        assertEquals(LOGO, mine.logoUrl());
        assertEquals("marine", mine.color());
        assertEquals(SchoolRules.ONLY_MEMBERS, refusal(403, () -> world.resource(world.admin).mine()));
    }

    @Test
    void reponsesReglagesEtCouleurPassentParLeMagasin() {
        World world = new World();
        UUID id = world.school.school().id();
        SchoolResource principal = world.resource(world.principal);
        principal.accept(id, world.learner.id(), body("{\"message\":\"Bienvenue !\"}"));
        principal.refuse(id, world.learner.id(), null);
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> principal.accept(id, world.learner.id(), body("{\"note\":\"x\"}"))).getResponse().getStatus());
        assertEquals("Couleur inconnue.", refusal(400, () -> principal.update(id, body("{\"color\":\"vert\"}"))));
        assertEquals("Couleur inconnue.", refusal(400, () -> principal.update(id, body("{\"color\":3}"))));
        assertEquals("Indiquez le nom, la description ou la couleur.", refusal(400, () -> principal.update(id, body("{}"))));
        principal.update(id, body("{\"color\":\"marine\"}"));
        principal.update(id, body("{\"name\":\"École Goethe Lyon\",\"description\":\"\"}"));
        principal.settings(id, body("{\"wallEnabled\":false}"));
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> principal.settings(id, body("{}"))).getResponse().getStatus());
        assertEquals("Choisissez le professeur qui devient principal.",
                refusal(400, () -> principal.principal(id, body("{}"))));
        principal.principal(id, body("{\"memberId\":\"" + world.teacher.id() + "\"}"));
        principal.referent(id, world.learner.id(), body("{\"teacherId\":\"" + world.principal.id() + "\"}"));
        assertEquals(Map.of("left", true, "schoolDeleted", true), world.resource(world.learner).leave(id, body("{}")));
        assertEquals(List.of("accept:Bienvenue !", "refuse:", "update:null/null/marine/false",
                "update:École Goethe Lyon//null/false", "settings:false", "principal:false", "referent", "leave"),
                world.schools.calls);
    }

    @Test
    void lAdministrationLitTouteEtGereAvecLeDroit() {
        World world = new World();
        UUID id = world.school.school().id();
        assertEquals("Cette action est réservée à l’administration.",
                refusal(403, () -> world.admin(world.teacher).list(null, null)));
        world.admin(world.admin).list(" goe ", "suspended");
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> world.admin(world.admin).list(null, "open")).getResponse().getStatus());
        AdminSchoolResource.AdminSchoolDetail detail = world.admin(world.admin).detail(id);
        assertEquals(1, detail.learners().size());
        assertEquals("marine", detail.color());
        assertEquals(LOGO, detail.logoUrl());
        assertNull(world.admin(world.admin).detail(world.suspended.school().id()).logoUrl(), "adresse non publique : pas servie");
        assertEquals(SchoolRules.NOT_FOUND, refusal(404, () -> world.admin(world.admin).detail(UUID.randomUUID())));
        // Sans « schools.manage » : 403 pour chaque changement, avant même le corps.
        String denied = "Vous n’avez pas le droit de gérer les écoles.";
        assertEquals(denied, refusal(403, () -> world.admin(world.admin).update(id, body("{\"color\":\"violet\"}"))));
        assertEquals(denied, refusal(403, () -> world.admin(world.admin).suspend(id, body("{}"))));
        assertEquals(denied, refusal(403, () -> world.admin(world.admin).reactivate(id, body("{}"))));
        assertEquals(denied, refusal(403, () -> world.admin(world.admin).delete(id, body("{}"))));
        assertEquals(denied, refusal(403, () -> world.admin(world.admin).principal(id, body("{}"))));
        assertEquals(denied, refusal(403, () -> world.admin(world.admin).remove(id, world.teacher.id(),
                body("{\"reason\":\"Compte ouvert par erreur.\"}"))));
        assertEquals(List.of(), detail.teacherInvitations());
        // Chef d'office ; administrateur à qui le droit est donné.
        assertEquals("Indiquez le motif.", refusal(400, () -> world.admin(world.chief).suspend(id, body("{}"))));
        assertEquals("Indiquez le motif.", refusal(400, () -> world.admin(world.chief).delete(id, body("{\"reason\":\" \"}"))));
        world.admin(world.chief).suspend(id, body("{\"reason\":\"Signalement.\"}"));
        world.admin(world.chief).reactivate(id, body("{}"));
        world.admin(world.delegate).update(id, body("{\"color\":\"violet\"}"));
        world.admin(world.delegate).principal(id, body("{\"memberId\":\"" + world.teacher.id() + "\"}"));
        // Retrait d'un membre (EVO-104) : motif requis.
        assertEquals("Indiquez le motif.", refusal(400, () -> world.admin(world.chief).remove(id, world.teacher.id(),
                body("{}"))));
        world.admin(world.delegate).remove(id, world.learner.id(), body("{\"reason\":\"Compte ouvert par erreur.\"}"));
        world.admin(world.delegate).delete(id, body("{\"reason\":\"Fermeture.\"}"));
        assertEquals(List.of("list:goe/suspended", "suspend:Signalement.", "reactivate", "update:null/null/violet/true",
                "principal:true", "remove:Compte ouvert par erreur.", "delete:Fermeture."), world.schools.calls);
    }

    @Test
    void leProfilPorteLEcoleAvecSaCouleurEtSonLogo() {
        World world = new World();
        IdentityResource.CurrentProfile learner = world.profiles(world.learner).me();
        assertEquals(new SchoolResource.MySchool(world.school.school().id(), "École Goethe", "learner", "active", "marine",
                LOGO), learner.school());
        assertEquals("principal", world.profiles(world.principal).me().school().role());
        assertNull(world.profiles(world.suspendedLearner).me().school().logoUrl(), "adresse non publique : pas servie");
        assertNull(world.profiles(world.loner).me().school());
        assertNull(world.profiles(world.admin).me().school());
        JsonNode served = JSON.valueToTree(world.profiles(world.teacher).me());
        assertEquals("marine", served.path("school").path("color").asText());
        assertEquals(LOGO, served.path("school").path("logoUrl").asText());
    }

    @Test
    void uneFicheDElevePasseParLEcoleActive() {
        World world = new World();
        // Professeur de la même école (non référent) : la fiche porte l'école, teacherId reste le référent.
        IdentityResource.Profile seen = world.profiles(world.principal).learner(world.learner.id());
        assertEquals(world.school.school().id(), seen.schoolId());
        assertEquals(world.teacher.id(), seen.teacherId());
        assertEquals(world.school.school().id(), world.profiles(world.teacher).learner(world.learner.id()).schoolId());
        // Professeur d'ailleurs ; élève personnel du principal vu par l'autre professeur de l'école.
        assertEquals(403, assertThrows(WebApplicationException.class,
                () -> world.profiles(world.outsider).learner(world.learner.id())).getResponse().getStatus());
        assertEquals(403, assertThrows(WebApplicationException.class,
                () -> world.profiles(world.teacher).learner(world.personal.id())).getResponse().getStatus());
        assertNull(world.profiles(world.principal).learner(world.personal.id()).schoolId(), "élève personnel, hors école");
        // École suspendue : le principal (non référent) perd l'accès ; l'administration le garde.
        assertEquals(403, assertThrows(WebApplicationException.class,
                () -> world.profiles(world.suspendedPrincipal).learner(world.suspendedLearner.id())).getResponse().getStatus());
        assertNull(world.profiles(world.admin).learner(world.suspendedLearner.id()).schoolId());
    }

    /** Invitation d'un élève dans l'école de l'inviteur (EVO-098). */
    static final class FakeInvitations extends InvitationStore {
        final List<UUID> schools = new ArrayList<>();

        @Override Row reserve(Account caller, String email, String displayName, String role, UUID teacherId,
                              String languageId, boolean under15, boolean testAccount, UUID schoolId) {
            schools.add(schoolId);
            return new Row(UUID.randomUUID(), email, displayName, role, teacherId, null, languageId, caller.id(), null,
                    null, SchoolRulesTest.T0, null, null, 0, SchoolRulesTest.T0.plusDays(7), null, null, "pending", null,
                    null, false, under15, schoolId);
        }

        @Override Row markSent(UUID id, UUID userId, UUID actorId, boolean reissued, String requestId, boolean signup,
                               boolean parentalConsent) {
            return new Row(id, "eleve@example.org", "Élève", "learner", actorId, null, null, actorId, null, userId,
                    SchoolRulesTest.T0, SchoolRulesTest.T0, SchoolRulesTest.T0, 1, SchoolRulesTest.T0.plusDays(7), null,
                    null, "pending", null, null, false, false, schools.get(schools.size() - 1));
        }
    }

    static final class FakeSupabase extends SupabaseInvites {
        @Override void requireConfigured() { }
        @Override UUID send(String email, String displayName, UUID knownUserId) { return UUID.randomUUID(); }
        @Override UUID send(String email, String displayName, UUID knownUserId, java.util.Map<String, String> brand) {
            return UUID.randomUUID();
        }
    }

    private static InvitationResource invitations(World world, Account caller, FakeInvitations store) {
        InvitationResource resource = new InvitationResource();
        resource.accounts = world.accounts(caller);
        resource.store = world.identities;
        resource.invitations = store;
        resource.supabase = new FakeSupabase();
        resource.schools = world.schools;
        resource.openLanguages = "de";
        return resource;
    }

    @Test
    void unProfesseurInviteUnEleveDansSonEcole() {
        World world = new World();
        UUID id = world.school.school().id();
        FakeInvitations store = new FakeInvitations();
        Response created = invitations(world, world.teacher, store).invite(new InvitationResource.InvitationRequest(
                "eleve@example.org", "Élève", "learner", null, null, null, null, null, id));
        assertEquals(201, created.getStatus());
        assertEquals(id, ((InvitationResource.Invitation) created.getEntity()).schoolId());
        assertEquals(List.of(id), store.schools);
        // Professeur d'une autre école, école suspendue : 403 ; administration ou autre rôle : 400.
        assertEquals(403, assertThrows(WebApplicationException.class, () -> invitations(world, world.outsider, store)
                .invite(new InvitationResource.InvitationRequest("b@example.org", "B", "learner", null, null, null, null,
                        null, id))).getResponse().getStatus());
        assertEquals(403, assertThrows(WebApplicationException.class, () -> invitations(world, world.suspendedPrincipal, store)
                .invite(new InvitationResource.InvitationRequest("c@example.org", "C", "learner", null, null, null, null,
                        null, world.suspended.school().id()))).getResponse().getStatus());
        assertEquals("Seul un professeur d’une école invite un élève dans son école.",
                refusal(400, () -> invitations(world, world.admin, store).invite(new InvitationResource.InvitationRequest(
                        "d@example.org", "D", "learner", null, null, null, null, null, id))));
        assertEquals(1, store.schools.size(), "aucune invitation refusée n'est enregistrée");
    }

    /** Demandes d'inscription retenues avec leur formulaire. */
    static final class CapturingSignups extends SignupStore {
        final List<SignupRules.SignupForm> forms = new ArrayList<>();

        @Override int recentGlobal() { return 0; }

        @Override Outcome prepare(SignupRules.SignupForm form, String requestId) {
            forms.add(form);
            return new Prepared(UUID.randomUUID(), UUID.randomUUID(), true, null, form.email(), form.displayName());
        }

        @Override void delivered(Prepared prepared, UUID userId, String requestId) { }

        @Override Account complete(UUID userId, SignupRules.SignupForm form, boolean immediate, String requestId) {
            forms.add(form);
            return null;
        }
    }

    private static SignupResource signups(World world, CapturingSignups store, Actor actor) {
        SignupResource resource = new SignupResource();
        resource.actor = actor;
        resource.json = JSON;
        resource.open = true;
        resource.termsVersion = "2026-12";
        resource.openLanguages = "de";
        Turnstile turnstile = new Turnstile();
        turnstile.json = JSON;
        turnstile.secret = Optional.empty();
        turnstile.cloudRun = false;
        resource.turnstile = turnstile;
        resource.store = store;
        resource.supabase = new SignupRulesTest.FakeSupabase();
        resource.identities = new SignupRulesTest.FakeIdentities();
        resource.mailer = new SignupRulesTest.FakeMails();
        resource.schools = world.schools;
        return resource;
    }

    private static ObjectNode request(String role, String school) {
        ObjectNode body = JSON.createObjectNode();
        body.put("role", role).put("displayName", "Personne Test").put("termsVersion", "2026-12")
                .put("privacyVersion", "2026-12").put("adult", true);
        if ("learner".equals(role)) {
            body.put("languageId", "de");
        } else {
            body.put("motivation", "Professeur d’allemand depuis dix ans, en lycée puis en formation adulte.");
            body.putArray("languages").add("de");
        }
        body.set("school", body(school));
        return body;
    }

    @Test
    void lIntentionDEcoleEstControleeEtGardeeALInscription() {
        World world = new World();
        CapturingSignups store = new CapturingSignups();
        ObjectNode learner = request("learner", "{\"action\":\"code\",\"code\":\"k7m2q9xa\"}");
        learner.put("email", "lea@example.org").put("captchaToken", Turnstile.DUMMY_TOKEN);
        assertEquals(202, signups(world, store, new SignupRulesTest.PublicActor()).signup(learner).getStatus());
        SchoolRules.Intent kept = store.forms.get(0).school();
        assertEquals(world.school.school().id(), kept.schoolId(), "école du code résolue à la demande");
        assertTrue(store.forms.get(0).schoolIntent().contains(world.school.school().id().toString()));

        // Nom pris : 409 avant tout envoi ; action réservée à l'autre rôle : 400.
        ObjectNode taken = request("teacher", "{\"action\":\"create\",\"name\":\"École prise\"}");
        taken.put("email", "jonas@example.org").put("captchaToken", Turnstile.DUMMY_TOKEN);
        assertEquals(SchoolRules.NAME_TAKEN, refusal(409, () -> signups(world, store, new SignupRulesTest.PublicActor()).signup(taken)));
        ObjectNode wrong = request("learner", "{\"action\":\"create\",\"name\":\"École Heine\"}");
        wrong.put("email", "zoe@example.org").put("captchaToken", Turnstile.DUMMY_TOKEN);
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> signups(world, store, new SignupRulesTest.PublicActor()).signup(wrong)).getResponse().getStatus());
        assertEquals(1, store.forms.size());

        // Inscription terminée par une session (EVO-097) : même intention, contrôlée de même.
        ObjectNode session = request("teacher", "{\"action\":\"join\",\"schoolId\":\"" + world.school.school().id() + "\"}");
        assertEquals(204, signups(world, store, new SignupRulesTest.SessionActor("prof@example.org", true))
                .complete(session).getStatus());
        assertEquals("join", store.forms.get(1).school().action());
        assertEquals(List.of("intent:code", "intent:create", "intent:join"), world.schools.calls);
    }
}
