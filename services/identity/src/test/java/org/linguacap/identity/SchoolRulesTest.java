package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.SchoolResource.SchoolDetail;
import org.linguacap.identity.SchoolRules.Member;
import org.linguacap.identity.SchoolRules.Membership;
import org.linguacap.identity.SchoolRules.Roster;
import org.linguacap.identity.SchoolRules.School;
import org.linguacap.identity.SchoolRules.Settings;

/**
 * Règles des écoles (EVO-098), sans base : textes, code, intention d'inscription, matrice d'accès aux élèves (référent,
 * professeur de la même école, d'une autre école, élève personnel d'un professeur de l'école, école suspendue,
 * administration), réponses aux demandes, départs et retraits, principal et référents, vues selon le rôle, droit
 * « schools.manage ».
 */
class SchoolRulesTest {
    static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-16T10:00:00Z");
    private static final ObjectMapper JSON = new ObjectMapper();

    static Account account(String role, UUID teacherId) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, teacherId, "active", null, Set.of(),
                "learner".equals(role) ? "de" : null);
    }

    static Member member(Account account, String role, String status, int day) {
        return new Member(account.id(), role, status, T0.plusDays(day), "active".equals(status) ? T0.plusDays(day) : null,
                null, "pending".equals(status) ? "Bonjour !" : "", account.displayName(), null, "active",
                account.teacherId());
    }

    static Member hidden(Member member) {
        return new Member(member.profileId(), member.role(), member.status(), member.requestedAt(), member.joinedAt(),
                member.decidedBy(), member.message(), member.displayName(), member.photoUrl(), "disabled",
                member.teacherId());
    }

    static School school(String status, Settings settings, boolean deleted) {
        return new School(UUID.randomUUID(), "École Goethe", "Cours du soir.", null, status, "K7M2Q9XA", settings, T0, T0,
                null, null, "", deleted ? T0 : null, "", "sapin", null);
    }

    static Roster roster(School school, Member... members) {
        return new Roster(school, List.of(members));
    }

    static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @SuppressWarnings("unchecked")
    static String message(Executable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action);
        return String.valueOf(((Map<String, Object>) error.getResponse().getEntity()).get("message"));
    }

    /** Une école active : principal P, professeur T, élève L (référent T), demandes d'un élève et d'un professeur. */
    static final class World {
        final Account principal = account("teacher", null);
        final Account teacher = account("teacher", null);
        final Account learner;
        final Account applicant = account("learner", null);
        final Account applicantTeacher = account("teacher", null);
        final School school;
        final Roster roster;

        World(String status, Settings settings) {
            learner = account("learner", teacher.id());
            school = school(status, settings, false);
            roster = roster(school, member(principal, "principal", "active", 0), member(teacher, "teacher", "active", 1),
                    member(learner, "learner", "active", 2), member(applicant, "learner", "pending", 3),
                    member(applicantTeacher, "teacher", "pending", 3));
        }

        World() {
            this("active", Settings.DEFAULT);
        }
    }

    // ---- Textes ----

    @Test
    void leNomLaDescriptionLeMessageEtLaRechercheSontControles() {
        assertEquals("École Goethe de Lyon", SchoolRules.checkName("  École   Goethe\tde Lyon "));
        assertEquals(400, status(() -> SchoolRules.checkName("Éc")));
        assertEquals(400, status(() -> SchoolRules.checkName("x".repeat(81))));
        assertEquals(400, status(() -> SchoolRules.checkName("2026")));
        assertEquals(400, status(() -> SchoolRules.checkName("École‮evil")));
        assertEquals(400, status(() -> SchoolRules.checkName(null)));
        assertEquals("", SchoolRules.checkDescription(null));
        assertEquals("Ligne 1\n\nLigne 2", SchoolRules.checkDescription("Ligne 1\r\n\r\n\r\n\r\nLigne 2  "));
        assertEquals(400, status(() -> SchoolRules.checkDescription("é".repeat(1001))));
        assertEquals("é".repeat(1000), SchoolRules.checkDescription("é".repeat(1000)));
        assertEquals("", SchoolRules.checkMessage(null));
        assertEquals(400, status(() -> SchoolRules.checkMessage("m".repeat(301))));
        assertEquals("Goethe", SchoolRules.checkQuery("  Goethe "));
        assertEquals("Saisissez au moins 2 caractères.", message(() -> SchoolRules.checkQuery(" a ")));
        assertEquals(400, status(() -> SchoolRules.checkQuery(null)));
        assertEquals(400, status(() -> SchoolRules.checkQuery("q".repeat(81))));
        assertNull(SchoolRules.checkAdminQuery(" "));
        assertEquals("suspended", SchoolRules.checkAdminStatus("suspended"));
        assertNull(SchoolRules.checkAdminStatus(null));
        assertEquals(400, status(() -> SchoolRules.checkAdminStatus("open")));
        assertEquals("", SchoolRules.checkReason(null, false));
        assertEquals("Indiquez le motif.", message(() -> SchoolRules.checkReason("  ", true)));
    }

    @Test
    void laCouleurEstUneCleDeLaPalette() {
        assertEquals(List.of("sapin", "marine", "petrole", "violet", "bordeaux", "framboise", "terracotta", "ardoise"),
                SchoolRules.COLORS);
        for (String color : SchoolRules.COLORS) assertEquals(color, SchoolRules.checkColor(color));
        assertEquals("Couleur inconnue.", message(() -> SchoolRules.checkColor("pétrole")));
        assertEquals("Couleur inconnue.", message(() -> SchoolRules.checkColor("vert")));
        assertEquals("Couleur inconnue.", message(() -> SchoolRules.checkColor(null)));
        assertEquals("sapin", SchoolRules.DEFAULT_COLOR);
    }

    @Test
    void leCodeSeNormaliseEtSeTireDansLAlphabet() {
        assertEquals("K7M2Q9XA", SchoolRules.normalizeCode(" k7m2-q9xa "));
        assertEquals("K7M2Q9XA", SchoolRules.normalizeCode("K7M2 Q9XA"));
        assertNull(SchoolRules.normalizeCode("K7M2Q9X0"), "0 n'est pas dans l'alphabet");
        assertNull(SchoolRules.normalizeCode("K7M2Q9XI"), "I n'est pas dans l'alphabet");
        assertNull(SchoolRules.normalizeCode("ABC"));
        assertNull(SchoolRules.normalizeCode(null));
        Set<String> codes = new HashSet<>();
        for (int index = 0; index < 50; index++) {
            String code = SchoolRules.newCode();
            assertEquals(code, SchoolRules.normalizeCode(code));
            codes.add(code);
        }
        assertTrue(codes.size() > 45, "codes tirés au hasard");
    }

    // ---- Intention d'école à l'inscription ----

    private static JsonNode intent(String json) {
        try {
            return JSON.readTree(json);
        } catch (Exception error) {
            throw new IllegalArgumentException(error);
        }
    }

    @Test
    void lIntentionDEcoleSeControleALaDemande() {
        SchoolRules.Intent create = SchoolRules.checkIntent(intent("{\"action\":\"create\",\"name\":\" École  Goethe \"}"), "teacher");
        assertEquals("create", create.action());
        assertEquals("École Goethe", create.name());
        assertEquals("", create.description());
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"create\",\"name\":\"École\"}"), "learner")));
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"create\",\"name\":\"É\"}"), "teacher")));
        UUID school = UUID.randomUUID();
        assertEquals(school, SchoolRules.checkIntent(intent("{\"action\":\"join\",\"schoolId\":\"" + school + "\"}"), "learner").schoolId());
        assertEquals(school, SchoolRules.checkIntent(intent("{\"action\":\"join\",\"schoolId\":\"" + school + "\"}"), "teacher").schoolId());
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"join\"}"), "learner")));
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"join\",\"schoolId\":\"abc\"}"), "learner")));
        assertEquals("K7M2Q9XA", SchoolRules.checkIntent(intent("{\"action\":\"code\",\"code\":\"k7m2-q9xa\"}"), "learner").code());
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"code\",\"code\":\"K7M2Q9XA\"}"), "teacher")));
        assertEquals(409, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"code\",\"code\":\"000\"}"), "learner")));
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"invent\"}"), "learner")));
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("{\"action\":\"join\",\"schoolId\":\"" + school
                + "\",\"name\":\"x\"}"), "learner")));
        assertEquals(400, status(() -> SchoolRules.checkIntent(intent("\"create\""), "teacher")));
        assertNull(SchoolRules.checkIntent(null, "learner"));
        assertNull(SchoolRules.checkIntent(intent("null"), "learner"));

        // Forme gardée sur la demande, relue à l'ouverture du compte.
        SchoolRules.Intent code = SchoolRules.checkIntent(intent("{\"action\":\"code\",\"code\":\"K7M2Q9XA\"}"), "learner")
                .withSchool(school);
        SchoolRules.Intent stored = SchoolRules.Intent.of(JSON.valueToTree(code.data()));
        assertEquals(code, stored);
        assertNull(SchoolRules.Intent.of(intent("{\"action\":\"other\"}")));
    }

    @Test
    void laDemandeDInscriptionAccepteLEcole() {
        ObjectNode body = JSON.createObjectNode();
        body.put("role", "learner").put("displayName", "Léa Martin").put("email", "lea@example.org").put("languageId", "de")
                .put("termsVersion", "2026-12").put("privacyVersion", "2026-12").put("adult", true)
                .put("captchaToken", Turnstile.DUMMY_TOKEN);
        body.putObject("school").put("action", "code").put("code", "K7M2Q9XA");
        SignupRules.SignupForm form = SignupRules.check(body, Set.of("de"), "2026-12");
        assertEquals("code", form.school().action());
        assertTrue(form.schoolIntent().contains("\"code\":\"K7M2Q9XA\""));
        body.putObject("school").put("action", "create").put("name", "École Goethe");
        assertEquals(400, status(() -> SignupRules.check(body, Set.of("de"), "2026-12")));
        body.remove("school");
        assertNull(SignupRules.check(body, Set.of("de"), "2026-12").schoolIntent());
    }

    // ---- Matrice d'accès (§2) ----

    @Test
    void matriceDAccesAuxEleves() {
        World world = new World();
        Account sameSchool = world.principal;
        Account referent = world.teacher;
        Account learner = world.learner;
        // Autre école : un professeur y enseigne, l'élève n'en est pas membre.
        Account otherTeacher = account("teacher", null);
        Roster other = roster(school("active", Settings.DEFAULT, false), member(otherTeacher, "principal", "active", 0));
        // Élève personnel du principal, hors école : invisible des autres professeurs de l'école.
        Account personal = account("learner", world.principal.id());
        Account admin = account("admin", null);
        Account follower = account("follower", null);

        assertTrue(SchoolRules.sameSchool(world.roster, sameSchool.id(), learner.id()));
        assertTrue(SchoolRules.sameSchool(world.roster, referent.id(), learner.id()));
        assertFalse(SchoolRules.sameSchool(other, otherTeacher.id(), learner.id()));
        assertFalse(SchoolRules.sameSchool(world.roster, referent.id(), personal.id()));
        assertFalse(SchoolRules.sameSchool(world.roster, world.applicantTeacher.id(), learner.id()), "demande en attente");
        assertFalse(SchoolRules.sameSchool(world.roster, world.principal.id(), world.applicant.id()), "élève en attente");

        // Référent (comme avant), professeur de la même école active, administration, l'élève lui-même.
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(referent, learner, false));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(sameSchool, learner,
                SchoolRules.sameSchool(world.roster, sameSchool.id(), learner.id())));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(admin, learner, false));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(learner, learner, false));
        // Professeur d'une autre école ; élève personnel d'un professeur de l'école vu par un autre professeur de l'école.
        assertEquals(403, status(() -> AccountRules.checkLearnerView(otherTeacher, learner,
                SchoolRules.sameSchool(other, otherTeacher.id(), learner.id()))));
        assertEquals(403, status(() -> AccountRules.checkLearnerView(referent, personal,
                SchoolRules.sameSchool(world.roster, referent.id(), personal.id()))));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(world.principal, personal, false), "son référent le voit");
        // Le suiveur et un autre élève ne passent jamais par l'école.
        assertEquals(403, status(() -> AccountRules.checkLearnerView(follower, learner, true)));
        assertEquals(403, status(() -> AccountRules.checkLearnerView(world.applicant, learner, true)));
        // École suspendue : l'accès élargi cesse, seul le référent garde l'accès.
        World suspended = new World("suspended", Settings.DEFAULT);
        assertFalse(SchoolRules.sameSchool(suspended.roster, suspended.principal.id(), suspended.learner.id()));
        assertEquals(403, status(() -> AccountRules.checkLearnerView(suspended.principal, suspended.learner,
                SchoolRules.sameSchool(suspended.roster, suspended.principal.id(), suspended.learner.id()))));
        assertDoesNotThrow(() -> AccountRules.checkLearnerView(suspended.teacher, suspended.learner, false));
        // Inscription en attente ou compte supprimé : 404 pour tous.
        Account pending = new Account(UUID.randomUUID(), "En attente", "learner", null, "pending", null, Set.of());
        assertEquals(404, status(() -> AccountRules.checkLearnerView(sameSchool, pending, true)));
        assertTrue(SchoolRules.teacherSees(sameSchool, learner, true));
        assertFalse(SchoolRules.teacherSees(admin, learner, true), "l'administration passe par sa propre règle");
    }

    // ---- Adhésions ----

    @Test
    void creationEtDemandesDAdhesion() {
        World world = new World();
        Account teacher = account("teacher", null);
        SchoolRules.checkCreate(teacher, null);
        assertEquals(403, status(() -> SchoolRules.checkCreate(account("learner", null), null)));
        Membership active = new Membership(world.school.id(), "École Goethe", "active", "teacher", "active", "sapin", null);
        Membership pending = new Membership(world.school.id(), "École Goethe", "active", "teacher", "pending", "sapin", null);
        assertEquals(SchoolRules.ALREADY_MEMBER, message(() -> SchoolRules.checkCreate(teacher, active)));
        assertEquals(SchoolRules.ALREADY_PENDING, message(() -> SchoolRules.checkCreate(teacher, pending)));

        SchoolRules.checkRequest(teacher, null, world.roster);
        SchoolRules.checkRequest(account("learner", null), null, world.roster);
        // Élève dont le référent enseigne dans l'école : il peut demander ; hors de l'école : 409.
        SchoolRules.checkRequest(account("learner", world.teacher.id()), null, world.roster);
        assertEquals(SchoolRules.REFERENT_OUTSIDE,
                message(() -> SchoolRules.checkRequest(account("learner", UUID.randomUUID()), null, world.roster)));
        assertEquals(403, status(() -> SchoolRules.checkRequest(account("admin", null), null, world.roster)));
        assertEquals(403, status(() -> SchoolRules.checkRequest(account("follower", null), null, world.roster)));
        assertEquals(409, status(() -> SchoolRules.checkRequest(teacher, active, world.roster)));
        assertEquals(SchoolRules.SUSPENDED, message(() -> SchoolRules.checkRequest(teacher, null,
                new World("suspended", Settings.DEFAULT).roster)));
        assertEquals(404, status(() -> SchoolRules.checkRequest(teacher, null, null)));
        assertEquals(404, status(() -> SchoolRules.checkRequest(teacher, null,
                roster(school("active", Settings.DEFAULT, true)))));
    }

    @Test
    void entreeParLeCodeEtReferentALEntree() {
        World world = new World();
        Account learner = account("learner", null);
        SchoolRules.checkJoinByCode(learner, null, world.roster);
        assertEquals(403, status(() -> SchoolRules.checkJoinByCode(account("teacher", null), null, world.roster)));
        assertEquals(SchoolRules.UNKNOWN_CODE, message(() -> SchoolRules.checkJoinByCode(learner, null, null)));
        assertEquals(404, status(() -> SchoolRules.checkJoinByCode(learner, null, roster(school("active", Settings.DEFAULT, true)))));
        assertEquals(409, status(() -> SchoolRules.checkJoinByCode(learner, null, new World("suspended", Settings.DEFAULT).roster)));
        // Demande en attente auprès de la même école : convertie ; ailleurs : 409.
        SchoolRules.checkJoinByCode(world.applicant,
                new Membership(world.school.id(), "École Goethe", "active", "learner", "pending", "sapin", null), world.roster);
        assertEquals(SchoolRules.ALREADY_PENDING, message(() -> SchoolRules.checkJoinByCode(learner,
                new Membership(UUID.randomUUID(), "Autre", "active", "learner", "pending", "sapin", null), world.roster)));
        assertEquals(409, status(() -> SchoolRules.checkJoinByCode(account("learner", UUID.randomUUID()), null, world.roster)));

        UUID decider = world.teacher.id();
        assertEquals(decider, SchoolRules.referentOnEntry(null, world.roster, decider), "sans référent : celui qui fait entrer");
        assertNull(SchoolRules.referentOnEntry(world.principal.id(), world.roster, decider), "référent de l'école gardé");
        assertEquals(SchoolRules.REFERENT_OUTSIDE,
                message(() -> SchoolRules.referentOnEntry(UUID.randomUUID(), world.roster, decider)));
    }

    @Test
    void lesDemandesSeDecidentSelonLeRoleEtLeReglage() {
        World world = new World();
        // Principal : toutes les demandes.
        assertEquals(world.applicant.id(), SchoolRules.checkDecide(world.principal, world.roster, world.applicant.id()).profileId());
        assertEquals("teacher", SchoolRules.checkDecide(world.principal, world.roster, world.applicantTeacher.id()).role());
        // Professeur : demandes d'élèves (any_teacher), jamais celles des professeurs.
        SchoolRules.checkDecide(world.teacher, world.roster, world.applicant.id());
        assertEquals("Seul le principal répond aux demandes des professeurs.",
                message(() -> SchoolRules.checkDecide(world.teacher, world.roster, world.applicantTeacher.id())));
        // Réglage « principal » : le professeur ne répond plus aux élèves.
        World strict = new World("active", new Settings("principal", true, true, true, true, true));
        assertEquals("Dans cette école, seul le principal répond aux demandes des élèves.",
                message(() -> SchoolRules.checkDecide(strict.teacher, strict.roster, strict.applicant.id())));
        SchoolRules.checkDecide(strict.principal, strict.roster, strict.applicant.id());
        // Élève de l'école, inconnu, demande inconnue, membre actif (pas une demande), école suspendue.
        assertEquals(403, status(() -> SchoolRules.checkDecide(world.learner, world.roster, world.applicant.id())));
        assertEquals(403, status(() -> SchoolRules.checkDecide(account("teacher", null), world.roster, world.applicant.id())));
        assertEquals(404, status(() -> SchoolRules.checkDecide(world.principal, world.roster, UUID.randomUUID())));
        assertEquals(404, status(() -> SchoolRules.checkDecide(world.principal, world.roster, world.learner.id())));
        World suspended = new World("suspended", Settings.DEFAULT);
        assertEquals(409, status(() -> SchoolRules.checkDecide(suspended.principal, suspended.roster, suspended.applicant.id())));
    }

    @Test
    void departsRetraitsEtReprisesDesEleves() {
        World world = new World();
        // Un professeur part : ses élèves de l'école passent au principal ; l'élève qui part devient autonome.
        assertFalse(SchoolRules.checkLeave(world.teacher, world.roster));
        assertEquals(world.principal.id(), SchoolRules.heir(world.roster, world.teacher.id()).profileId());
        assertEquals(List.of(world.learner.id()), SchoolRules.learnersOf(world.roster, world.teacher.id()));
        assertTrue(SchoolRules.becomesAutonomous(world.roster, world.roster.member(world.learner.id())));
        // EVO-103 : l'élève dont le référent enseigne dans l'école part en mettant fin à l'accompagnement ; l'élève
        // autonome (ou dont le référent n'est pas de l'école) part librement.
        assertEquals(SchoolRules.LEAVE_WITH_TEACHER, message(() -> SchoolRules.checkLeave(world.learner, world.roster)));
        Account free = account("learner", null);
        Account outsider = account("learner", UUID.randomUUID());
        Roster open = roster(world.school, member(world.principal, "principal", "active", 0),
                member(free, "learner", "active", 1), member(outsider, "learner", "active", 2));
        assertFalse(SchoolRules.checkLeave(free, open));
        assertFalse(SchoolRules.checkLeave(outsider, open));
        // Le principal : 409 tant qu'un professeur peut reprendre son rôle.
        assertEquals(SchoolRules.TRANSMIT_FIRST, message(() -> SchoolRules.checkLeave(world.principal, world.roster)));
        // Seul professeur (des élèves restent) : son départ supprime l'école.
        Account alone = account("teacher", null);
        Account pupil = account("learner", alone.id());
        Roster solo = roster(school("active", Settings.DEFAULT, false), member(alone, "principal", "active", 0),
                member(pupil, "learner", "active", 1));
        assertTrue(SchoolRules.checkLeave(alone, solo));
        // Une école suspendue se quitte ; une demande en attente se retire (404 ici) ; école supprimée : 404.
        World suspended = new World("suspended", Settings.DEFAULT);
        assertFalse(SchoolRules.checkLeave(suspended.teacher, suspended.roster));
        assertEquals(409, status(() -> SchoolRules.checkLeave(suspended.learner, suspended.roster)));
        assertEquals(404, status(() -> SchoolRules.checkLeave(world.applicant, world.roster)));
        assertEquals(404, status(() -> SchoolRules.checkLeave(alone, roster(school("active", Settings.DEFAULT, true)))));

        // Retrait par le principal seulement, jamais de lui-même, d'un membre actif.
        assertEquals(world.teacher.id(), SchoolRules.checkRemove(world.principal, world.roster, world.teacher.id()).profileId());
        assertEquals(SchoolRules.PRINCIPAL_ONLY, message(() -> SchoolRules.checkRemove(world.teacher, world.roster, world.learner.id())));
        assertEquals(409, status(() -> SchoolRules.checkRemove(world.principal, world.roster, world.principal.id())));
        assertEquals(404, status(() -> SchoolRules.checkRemove(world.principal, world.roster, world.applicant.id())));

        // Héritier : le principal ; s'il part (effacement) ou si son compte est fermé, le professeur le plus ancien.
        assertEquals(world.teacher.id(), SchoolRules.successor(world.roster, world.principal.id()).profileId());
        assertEquals(world.teacher.id(), SchoolRules.heir(world.roster, world.principal.id()).profileId());
        Account younger = account("teacher", null);
        Roster closedPrincipal = roster(world.school, hidden(member(world.principal, "principal", "active", 0)),
                member(younger, "teacher", "active", 5), member(world.teacher, "teacher", "active", 1));
        assertEquals(world.teacher.id(), SchoolRules.heir(closedPrincipal, younger.id()).profileId());
        assertNull(SchoolRules.successor(solo, alone.id()), "personne pour reprendre l'école");
        // Élève dont le référent n'est pas de l'école (rattaché par l'administration) : il garde ce référent en partant.
        Account outside = account("learner", UUID.randomUUID());
        Roster mixed = roster(world.school, member(world.principal, "principal", "active", 0), member(outside, "learner", "active", 1));
        assertFalse(SchoolRules.becomesAutonomous(mixed, mixed.member(outside.id())));
    }

    @Test
    void lAdministrationRetireUnMembreSaufLePrincipal() {
        // EVO-104 : professeur ou élève, école même suspendue ; jamais le principal ni une demande ; école supprimée.
        World world = new World();
        assertEquals(world.teacher.id(), SchoolRules.checkAdminRemove(world.roster, world.teacher.id()).profileId());
        assertEquals(world.learner.id(), SchoolRules.checkAdminRemove(world.roster, world.learner.id()).profileId());
        World suspended = new World("suspended", Settings.DEFAULT);
        assertEquals(suspended.teacher.id(),
                SchoolRules.checkAdminRemove(suspended.roster, suspended.teacher.id()).profileId());
        assertTrue(message(() -> SchoolRules.checkAdminRemove(world.roster, world.principal.id()))
                .startsWith("Le principal ne peut pas être retiré"));
        assertEquals(404, status(() -> SchoolRules.checkAdminRemove(world.roster, world.applicant.id())));
        assertEquals(404, status(() -> SchoolRules.checkAdminRemove(world.roster, UUID.randomUUID())));
        assertEquals(404, status(() -> SchoolRules.checkAdminRemove(null, world.teacher.id())));
        Roster deleted = roster(school("active", Settings.DEFAULT, true), member(world.teacher, "teacher", "active", 0));
        assertEquals(409, status(() -> SchoolRules.checkAdminRemove(deleted, world.teacher.id())));
    }

    @Test
    void lEleveSuitSonReferent() {
        // EVO-103 : l'élève est dans l'école de son référent ; sans référent d'école, il ne part que s'il y était avec
        // son ancien référent.
        UUID school = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        Membership active = new Membership(school, "École Goethe", "active", "learner", "active", "sapin", null);
        Membership pending = new Membership(other, "École Schiller", "active", "learner", "pending", "sapin", null);
        assertEquals(SchoolRules.Follow.JOIN, SchoolRules.follow(null, school, false));
        assertEquals(SchoolRules.Follow.JOIN, SchoolRules.follow(pending, school, false));
        assertEquals(SchoolRules.Follow.NONE, SchoolRules.follow(active, school, true));
        assertEquals(SchoolRules.Follow.MOVE, SchoolRules.follow(active, other, true));
        assertEquals(SchoolRules.Follow.MOVE, SchoolRules.follow(active, other, false));
        assertEquals(SchoolRules.Follow.LEAVE, SchoolRules.follow(active, null, true));
        assertEquals(SchoolRules.Follow.NONE, SchoolRules.follow(active, null, false));
        assertEquals(SchoolRules.Follow.NONE, SchoolRules.follow(pending, null, false));
        assertEquals(SchoolRules.Follow.NONE, SchoolRules.follow(null, null, false));
        assertEquals("accompaniment_ended", SchoolRules.leaveReason(null));
        assertEquals("referent_changed", SchoolRules.leaveReason(UUID.randomUUID()));
    }

    @Test
    void principalEtReferentsChangentDansLEcole() {
        World world = new World();
        assertEquals(world.teacher.id(),
                SchoolRules.checkPrincipalChange(world.principal, world.roster, world.teacher.id(), false).profileId());
        assertEquals(403, status(() -> SchoolRules.checkPrincipalChange(world.teacher, world.roster, world.teacher.id(), false)));
        assertEquals(409, status(() -> SchoolRules.checkPrincipalChange(world.principal, world.roster, world.learner.id(), false)));
        assertEquals(409, status(() -> SchoolRules.checkPrincipalChange(world.principal, world.roster, world.applicantTeacher.id(), false)));
        assertEquals("Ce professeur est déjà le principal de l’école.",
                message(() -> SchoolRules.checkPrincipalChange(world.principal, world.roster, world.principal.id(), false)));
        // L'administration agit aussi sur une école suspendue, jamais sur une école supprimée.
        World suspended = new World("suspended", Settings.DEFAULT);
        Account admin = account("admin", null);
        SchoolRules.checkPrincipalChange(admin, suspended.roster, suspended.teacher.id(), true);
        assertEquals(409, status(() -> SchoolRules.checkPrincipalChange(suspended.principal, suspended.roster,
                suspended.teacher.id(), false)));
        School deleted = school("active", Settings.DEFAULT, true);
        assertEquals(SchoolRules.DELETED, message(() -> SchoolRules.checkPrincipalChange(admin, roster(deleted), UUID.randomUUID(), true)));

        assertEquals(world.learner.id(), SchoolRules.checkReferentChange(world.principal, world.roster, world.learner.id(),
                world.principal.id()).profileId());
        assertEquals(403, status(() -> SchoolRules.checkReferentChange(world.teacher, world.roster, world.learner.id(),
                world.teacher.id())));
        assertEquals(404, status(() -> SchoolRules.checkReferentChange(world.principal, world.roster, world.applicant.id(),
                world.teacher.id())));
        assertEquals(409, status(() -> SchoolRules.checkReferentChange(world.principal, world.roster, world.learner.id(),
                UUID.randomUUID())));
        assertEquals(409, status(() -> SchoolRules.checkReferentChange(world.principal, world.roster, world.learner.id(),
                world.applicantTeacher.id())));
    }

    @Test
    void lesReglagesSeChangentUnParUn() {
        assertEquals(400, status(() -> SchoolRules.checkSettings(JSON.createObjectNode())));
        assertEquals(400, status(() -> SchoolRules.checkSettings(intent("{\"learnerApproval\":\"anyone\"}"))));
        assertEquals(400, status(() -> SchoolRules.checkSettings(intent("{\"listed\":\"non\"}"))));
        assertEquals(400, status(() -> SchoolRules.checkSettings(intent("{\"color\":\"marine\"}"))));
        SchoolRules.SettingsChange change = SchoolRules.checkSettings(intent("{\"wallEnabled\":false,\"learnerApproval\":\"principal\"}"));
        Settings next = Settings.DEFAULT.with(change);
        assertEquals(new Settings("principal", true, false, true, true, true), next);
        assertEquals(Set.of("learnerApproval", "codeEnabled", "wallEnabled", "peerMessages", "rankingEnabled", "listed"),
                next.data().keySet());
        assertEquals(Settings.DEFAULT, Settings.DEFAULT.with(SchoolRules.checkSettings(intent("{\"listed\":true}"))));
    }

    // ---- Vues ----

    @Test
    void chacunVoitLEcoleSelonSonRole() {
        World world = new World();
        Roster roster = world.roster;
        Account closed = account("learner", world.teacher.id());
        List<Member> members = new ArrayList<>(roster.members());
        members.add(hidden(member(closed, "learner", "active", 4)));
        Roster withClosed = new Roster(world.school, members);

        SchoolDetail pending = SchoolRules.detail(withClosed, withClosed.member(world.applicant.id()));
        assertEquals("pending", pending.me().status());
        assertEquals("Bonjour !", pending.me().message());
        assertNull(pending.settings());
        assertNull(pending.teachers());
        assertNull(pending.learners());
        assertNull(pending.requests());
        assertNull(pending.inviteCode());
        assertEquals("sapin", pending.color());
        assertEquals(2, pending.teacherCount());
        assertEquals(1, pending.learnerCount(), "compte fermé non compté");

        SchoolDetail learner = SchoolRules.detail(withClosed, withClosed.member(world.learner.id()));
        assertNotNull(learner.settings());
        assertEquals(2, learner.teachers().size());
        assertNull(learner.learners());
        assertNull(learner.requests());
        assertNull(learner.inviteCode());

        SchoolDetail teacher = SchoolRules.detail(withClosed, withClosed.member(world.teacher.id()));
        assertEquals("K7M2Q9XA", teacher.inviteCode());
        assertEquals(List.of(world.learner.id()), teacher.learners().stream().map(SchoolResource.SchoolMember::id).toList());
        assertEquals(world.teacher.id(), teacher.learners().get(0).referentId());
        assertEquals(List.of(world.applicant.id()), teacher.requests().stream().map(SchoolResource.SchoolRequest::memberId).toList());

        SchoolDetail principal = SchoolRules.detail(withClosed, withClosed.member(world.principal.id()));
        assertEquals(2, principal.requests().size());
        assertEquals(world.principal.id(), principal.principal().id());
        assertNull(principal.teachers().get(0).referentId(), "pas de référent pour un professeur");

        World strict = new World("active", new Settings("principal", true, true, true, true, true));
        assertTrue(SchoolRules.detail(strict.roster, strict.roster.member(strict.teacher.id())).requests().isEmpty());

        SchoolDetail outsider = SchoolRules.detail(roster, null);
        assertNull(outsider.me());
        assertNull(outsider.settings());
    }

    static Account admin(String rank, Map<String, Boolean> overrides) {
        return new Account(UUID.randomUUID(), "Admin", "admin", null, "active", null, Set.of(), null, null, "",
                null, null, null, Set.of(), false, false, rank, overrides);
    }

    @Test
    void leDroitDeGererLesEcolesEstDelegable() {
        Account plain = admin(null, Map.of());
        Account chief = admin(AdminRights.CHIEF, Map.of());
        Account supra = admin(AdminRights.SUPER, Map.of());
        Account delegate = admin(null, Map.of("schools.manage", true));
        assertTrue(AdminRights.ALL.contains("schools.manage"));
        assertTrue(AdminRights.can(chief, AdminRights.SCHOOLS_MANAGE));
        assertTrue(AdminRights.can(supra, AdminRights.SCHOOLS_MANAGE));
        assertFalse(AdminRights.can(plain, AdminRights.SCHOOLS_MANAGE));
        assertTrue(AdminRights.can(delegate, AdminRights.SCHOOLS_MANAGE));
        assertFalse(AdminRights.can(chief.withRank(AdminRights.CHIEF, Map.of("schools.manage", false)), AdminRights.SCHOOLS_MANAGE));
        assertEquals("Vous n’avez pas le droit de gérer les écoles.",
                message(() -> AdminRights.require(plain, AdminRights.SCHOOLS_MANAGE)));
        // Le chef le donne à un administrateur (il ne donne que ce qu'il a).
        assertEquals(Map.of("schools.manage", true), AdminRights.checkRightsChange(chief, plain,
                List.of("invite", "invite.revoke", "accounts.edit", "accounts.role", "accounts.disable", "accounts.delete",
                        "signups.decide", "schools.manage")));
        assertEquals(403, status(() -> AdminRights.checkRightsChange(delegate.withRank(null,
                        Map.of("schools.manage", true, "rights.manage", true)), plain,
                List.of("invite", "invite.revoke", "accounts.edit", "accounts.role", "accounts.disable", "accounts.delete",
                        "signups.decide", "schools.manage", "ads.manage"))));
        // Sans objet hors de l'administration.
        Account teacher = account("teacher", null).withRank(null, Map.of("schools.manage", true));
        assertFalse(AdminRights.effective(teacher).contains("schools.manage"));
    }
}
