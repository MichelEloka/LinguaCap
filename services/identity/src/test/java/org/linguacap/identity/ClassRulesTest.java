package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.ClassRules.Access;
import org.linguacap.identity.ClassRules.Candidate;
import org.linguacap.identity.ClassRules.ClassRow;
import org.linguacap.identity.ClassRules.Member;
import org.linguacap.identity.ClassRules.Roster;
import org.linguacap.identity.ClassRules.SchoolPlace;

/**
 * Règles des classes (EVO-120, plan §2.2), sans base : qui lit et gère une classe (membres, principal et professeurs de
 * l'école, administration, école suspendue, élève d'une classe archivée), qui crée et dans quelle école, élèves
 * possibles, plafonds, niveau qui suit la majorité stricte, saisie, noms proposés et « Prénom I. ».
 */
class ClassRulesTest {
    static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-22T10:00:00Z");
    static final UUID SCHOOL = UUID.fromString("5c000000-0000-4000-8000-000000000001");
    static final UUID OTHER_SCHOOL = UUID.fromString("5c000000-0000-4000-8000-000000000002");
    private static final ObjectMapper JSON = new ObjectMapper();

    static Account account(String role) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of(),
                "learner".equals(role) ? "de" : null);
    }

    static ClassRow clazz(UUID schoolId, UUID ownerId, String mode, String schoolStatus, boolean archived) {
        return new ClassRow(UUID.randomUUID(), "B1 · objectif", "", schoolId, schoolId == null ? null : "École des Tilleuls",
                schoolId == null ? null : schoolStatus, null, ownerId, "Marie Weber", mode, "B1", T0, "de",
                archived ? T0 : null, archived ? "manual" : null, ownerId, T0, T0);
    }

    static Member member(Account account, String role) {
        return new Member(account.id(), role, null, T0, account.displayName(), null, "active", null);
    }

    static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void lesMembresLisentLaClasseEtSesProfesseursLaGerent() {
        Account owner = account("teacher");
        Account colleague = account("teacher");
        Account learner = account("learner");
        Roster roster = new Roster(clazz(SCHOOL, owner.id(), "target", "active", false),
                List.of(member(owner, "teacher"), member(colleague, "teacher"), member(learner, "learner")));
        SchoolPlace teaching = new SchoolPlace(SCHOOL, "École des Tilleuls", "teacher", true);
        assertEquals(new Access("teacher", true), ClassRules.access(owner, roster, teaching));
        assertEquals(new Access("teacher", true), ClassRules.access(colleague, roster, teaching), "co-professeur");
        assertEquals(new Access("learner", false), ClassRules.access(learner,
                roster, new SchoolPlace(SCHOOL, "École des Tilleuls", "learner", true)));
        assertEquals(403, status(() -> ClassRules.requireManage(learner, roster, SchoolPlace.NONE)),
                "un élève ne gère pas sa classe (il ne la quitte pas non plus)");
    }

    @Test
    void principalEtProfesseursDeLEcoleLisentUneClasseDEcoleSeulLePrincipalLaGere() {
        Account owner = account("teacher");
        Roster roster = new Roster(clazz(SCHOOL, owner.id(), "target", "active", false), List.of(member(owner, "teacher")));
        Account principal = account("teacher");
        Account colleague = account("teacher");
        assertEquals(new Access("principal", true),
                ClassRules.access(principal, roster, new SchoolPlace(SCHOOL, "É", "principal", true)));
        assertEquals(new Access("school_teacher", false),
                ClassRules.access(colleague, roster, new SchoolPlace(SCHOOL, "É", "teacher", true)));
        assertEquals(403, status(() -> ClassRules.requireManage(colleague, roster, new SchoolPlace(SCHOOL, "É", "teacher", true))));
        assertEquals(403, status(() -> ClassRules.access(account("teacher"), roster,
                new SchoolPlace(OTHER_SCHOOL, "Autre", "principal", true))), "le principal d'une autre école ne lit rien");
        assertEquals(403, status(() -> ClassRules.access(account("learner"), roster,
                new SchoolPlace(SCHOOL, "É", "learner", true))), "un élève de l'école hors de la classe ne la lit pas");
    }

    @Test
    void uneClassePersonnelleNEstVueQueDeSesMembresEtDeLAdministration() {
        Account owner = account("teacher");
        Roster roster = new Roster(clazz(null, owner.id(), "reached", null, false), List.of(member(owner, "teacher")));
        assertEquals(403, status(() -> ClassRules.access(account("teacher"), roster, new SchoolPlace(SCHOOL, "É", "principal", true))));
        assertEquals(new Access("admin", true), ClassRules.access(account("admin"), roster, SchoolPlace.NONE));
        assertEquals(404, status(() -> ClassRules.access(owner, null, SchoolPlace.NONE)));
    }

    @Test
    void ecoleSuspendueEtClasseArchivee() {
        Account owner = account("teacher");
        Account learner = account("learner");
        Roster suspended = new Roster(clazz(SCHOOL, owner.id(), "target", "suspended", false),
                List.of(member(owner, "teacher"), member(learner, "learner")));
        assertEquals(409, status(() -> ClassRules.access(owner, suspended, SchoolPlace.NONE)));
        assertEquals("admin", ClassRules.access(account("admin"), suspended, SchoolPlace.NONE).role(),
                "l'administration lit une classe d'une école suspendue");
        Roster archived = new Roster(clazz(null, owner.id(), "target", null, true),
                List.of(member(owner, "teacher"), member(learner, "learner")));
        assertEquals(404, status(() -> ClassRules.access(learner, archived, SchoolPlace.NONE)),
                "une classe archivée disparaît pour ses élèves");
        assertTrue(ClassRules.access(owner, archived, SchoolPlace.NONE).canManage(), "son professeur peut la rétablir");
    }

    @Test
    void seulUnProfesseurCreeEtLaClasseAppartientASonEcoleActive() {
        assertEquals(403, status(() -> ClassRules.checkCreator(account("learner"))));
        assertEquals(403, status(() -> ClassRules.checkCreator(account("admin"))));
        ClassRules.checkCreator(account("teacher"));
        assertEquals(SCHOOL, ClassRules.schoolOfNewClass(new SchoolPlace(SCHOOL, "É", "teacher", true)));
        assertEquals(SCHOOL, ClassRules.schoolOfNewClass(new SchoolPlace(SCHOOL, "É", "principal", true)));
        assertNull(ClassRules.schoolOfNewClass(SchoolPlace.NONE), "professeur seul : classe personnelle");
        assertEquals(409, status(() -> ClassRules.schoolOfNewClass(new SchoolPlace(SCHOOL, "É", "teacher", false))),
                "école suspendue : pas de nouvelle classe");
    }

    @Test
    void elevesPossiblesEcoleOuElevesSuivisParLeProfesseurSeul() {
        UUID owner = UUID.randomUUID();
        Candidate schoolLearner = new Candidate(UUID.randomUUID(), "Chloé Martin", null, UUID.randomUUID(), true);
        Candidate followed = new Candidate(UUID.randomUUID(), "Léa Dubois", null, owner, false);
        Candidate stranger = new Candidate(UUID.randomUUID(), "Hugo Petit", null, UUID.randomUUID(), false);
        assertTrue(ClassRules.eligibleLearner(schoolLearner, SCHOOL, owner), "tout élève actif de l'école");
        assertTrue(ClassRules.eligibleLearner(followed, null, owner), "élève dont il est le référent");
        assertFalse(ClassRules.eligibleLearner(stranger, null, owner));
        assertFalse(ClassRules.eligibleLearner(null, SCHOOL, owner), "absent de la liste : refusé");
    }

    @Test
    void plafondsDesClasses() {
        ClassRules.checkLearnerRoom(60);
        assertEquals(409, status(() -> ClassRules.checkLearnerRoom(61)));
        ClassRules.checkTeacherRoom(5);
        assertEquals(409, status(() -> ClassRules.checkTeacherRoom(6)));
        ClassRules.checkOwnerRoom(29);
        assertEquals(409, status(() -> ClassRules.checkOwnerRoom(30)));
        ClassRules.checkSchoolRoom(199);
        assertEquals(409, status(() -> ClassRules.checkSchoolRoom(200)));
        ClassRules.checkLearnerClasses("Chloé Martin", 9);
        WebApplicationException full = assertThrows(WebApplicationException.class,
                () -> ClassRules.checkLearnerClasses("Chloé Martin", 10));
        assertEquals(409, full.getResponse().getStatus());
        assertTrue(full.getResponse().getEntity().toString().contains("Chloé Martin fait déjà partie de 10 classes"));
    }

    @Test
    void leNiveauSuitLaMajoriteStricteDesEleves() {
        assertEquals("A2", ClassRules.majority(List.of("A2", "A2", "B1"), "B1"));
        assertEquals("B1", ClassRules.majority(List.of("A2", "B1"), "B1"), "moitié exacte : pas de majorité");
        assertEquals("A1", ClassRules.majority(Arrays.asList("A2", "A2", null, null), "A1"),
                "les élèves sans parcours comptent dans l'effectif");
        assertEquals("B2", ClassRules.majority(Arrays.asList("B2", "B2", "B2", null, "A1"), "A1"));
        assertEquals("A2", ClassRules.majority(List.of(), "A2"), "sans élève, le niveau ne change pas");
        assertEquals("A2", ClassRules.majority(List.of("Z9", "Z9", "Z9"), "A2"), "un niveau illisible ne compte pas");
    }

    @Test
    void correspondanceAuCritereEtTriDesPropositions() {
        assertTrue(ClassRules.matches("target", "B1", "B1", "A2"));
        assertFalse(ClassRules.matches("target", "B1", "A2", "B1"));
        assertTrue(ClassRules.matches("reached", "A2", "B1", "A2"));
        assertFalse(ClassRules.matches("reached", "A2", "A2", null));
        record Row(UUID id, String name, boolean ok) {}
        List<Row> rows = new ArrayList<>(List.of(new Row(UUID.randomUUID(), "zoé", false), new Row(UUID.randomUUID(), "Yann", true),
                new Row(UUID.randomUUID(), "Anna", false), new Row(UUID.randomUUID(), "Bruno", true)));
        List<String> sorted = ClassRules.sortCandidates(rows, Row::ok, Row::name, Row::id).stream().map(Row::name).toList();
        assertEquals(List.of("Bruno", "Yann", "Anna", "zoé"), sorted, "ceux qui correspondent d'abord, puis par nom");
    }

    @Test
    void saisieDuNomDeLaDescriptionDuCritereEtDesListes() {
        assertEquals("B1 · objectif", ClassRules.checkName("  B1   ·  objectif "));
        assertEquals(400, status(() -> ClassRules.checkName("B")));
        assertEquals(400, status(() -> ClassRules.checkName("x".repeat(61))));
        assertEquals(400, status(() -> ClassRules.checkName(null)));
        assertEquals("", ClassRules.checkDescription(null));
        assertEquals(400, status(() -> ClassRules.checkDescription("x".repeat(501))));
        assertEquals("reached", ClassRules.checkMode("reached"));
        assertEquals(400, status(() -> ClassRules.checkMode("random")));
        assertEquals("C2", ClassRules.checkLevel("C2"));
        assertEquals(400, status(() -> ClassRules.checkLevel("b1")));
        ObjectNode body = JSON.createObjectNode();
        UUID first = UUID.randomUUID();
        body.putArray("learnerIds").add(first.toString()).add(first.toString());
        assertEquals(List.of(first), ClassRules.ids(body, "learnerIds", 60, "Trop d’élèves."), "doublons retirés");
        assertEquals(List.of(), ClassRules.ids(body, "teacherIds", 4, "Trop de professeurs."));
        body.putArray("teacherIds").add("pas-un-identifiant");
        assertEquals(400, status(() -> ClassRules.ids(body, "teacherIds", 4, "Trop de professeurs.")));
        ObjectNode many = JSON.createObjectNode();
        var array = many.putArray("teacherIds");
        for (int index = 0; index < 5; index++) array.add(UUID.randomUUID().toString());
        assertEquals(400, status(() -> ClassRules.ids(many, "teacherIds", 4, "Trop de professeurs.")));
    }

    @Test
    void nomsProposesNomsLibresEtNomsCourts() {
        assertEquals("B1 · objectif", ClassRules.suggestedName("target", "B1"));
        assertEquals("Niveau A2", ClassRules.suggestedName("reached", "A2"));
        Set<String> taken = Set.of("Niveau A2", "Niveau A2 (2)");
        assertEquals("Niveau A2 (3)", ClassRules.freeName("Niveau A2", taken::contains));
        assertEquals("Libre", ClassRules.freeName("Libre", taken::contains));
        String long60 = "x".repeat(60);
        String renamed = ClassRules.freeName(long60, name -> name.equals(long60));
        assertEquals(60, renamed.length());
        assertTrue(renamed.endsWith(" (2)"));
        assertEquals("Chloé M.", ClassRules.shortName("Chloé Martin"));
        assertEquals("Jean D.", ClassRules.shortName("Jean de Dupont"));
        assertEquals("Lina", ClassRules.shortName(" Lina "));
        assertEquals("Élise É.", ClassRules.shortName("Élise émile"));
        assertEquals("", ClassRules.shortName(null));
    }

    @Test
    void unEleveVoitLeNomCourtDeSesCamaradesEtLeNomCompletDesProfesseurs() {
        Account learner = account("learner");
        Member mate = new Member(UUID.randomUUID(), "learner", null, T0, "Chloé Martin", null, "active", null);
        Member teacher = new Member(UUID.randomUUID(), "teacher", null, T0, "Marie Weber", null, "active", null);
        Member self = new Member(learner.id(), "learner", null, T0, "Nora Lefèvre", null, "active", null);
        Access asLearner = new Access("learner", false);
        assertEquals("Chloé M.", ClassRules.nameFor(asLearner, learner.id(), mate));
        assertEquals("Marie Weber", ClassRules.nameFor(asLearner, learner.id(), teacher));
        assertEquals("Nora Lefèvre", ClassRules.nameFor(asLearner, learner.id(), self));
        assertEquals("Chloé Martin", ClassRules.nameFor(new Access("teacher", true), UUID.randomUUID(), mate));
    }

    @Test
    void champsModifies() {
        ClassRow row = clazz(SCHOOL, UUID.randomUUID(), "target", "active", false);
        assertEquals(List.of(), ClassRules.changedFields(row, row.name(), row.description(), row.levelCode(), row.ownerId()));
        UUID other = UUID.randomUUID();
        assertEquals(List.of("name", "levelCode", "ownerId"), ClassRules.changedFields(row, "Groupe du soir", null, "B2", other));
    }
}
