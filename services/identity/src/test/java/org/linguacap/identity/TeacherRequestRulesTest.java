package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.TeacherRequestRules.TeacherFacts;

/** Annuaire des professeurs et demandes de suivi (EVO-023) : fiche listée, ordre, accès, demande, acceptation. */
class TeacherRequestRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-11T10:00:00Z");
    private static final String BIO = "Professeure d’allemand depuis douze ans, j’accompagne des adultes vers le B2 "
            + "avec des séances courtes et régulières.";

    private static TeacherFacts teacher(Integer maxLearners, int activeLearners) {
        return new TeacherFacts(UUID.randomUUID(), "Anna", null, BIO, "active", false, NOW.minusDays(30), true, "self",
                List.of("de"), List.of("A1", "A2", "B1"), maxLearners, 48, activeLearners, 0, null, null,
                NOW.minusDays(60));
    }

    private static TeacherFacts with(TeacherFacts t, String bio, String status, boolean deletionOpen,
                                     OffsetDateTime onboardedAt, Boolean accepting, List<String> languages,
                                     int pendingRequests, OffsetDateTime hiddenAt) {
        return new TeacherFacts(t.id(), t.displayName(), t.photoUrl(), bio, status, deletionOpen, onboardedAt, accepting,
                t.courseCreationMode(), languages, t.levels(), t.maxLearners(), t.gradingDelayHours(), t.activeLearners(),
                pendingRequests, hiddenAt, hiddenAt == null ? null : "Présentation à revoir", t.createdAt());
    }

    /** Même professeur, membre d'une école et présent ou non dans la recherche (EVO-105). */
    private static TeacherFacts school(TeacherFacts t, DirectoryResource.DirectorySchool school, boolean listed) {
        return new TeacherFacts(t.id(), t.displayName(), t.photoUrl(), t.bio(), t.status(), t.deletionOpen(),
                t.onboardedAt(), t.acceptingNewStudents(), t.courseCreationMode(), t.languages(), t.levels(),
                t.maxLearners(), t.gradingDelayHours(), t.activeLearners(), t.pendingRequests(), t.hiddenAt(),
                t.hiddenReason(), t.createdAt(), t.testAccount(), t.reviewCount(), t.reviewTotal(), school, listed);
    }

    private static Account learner(UUID teacherId, String languageId) {
        return new Account(UUID.randomUUID(), "Léa", "learner", teacherId, "active", null, Set.of(), languageId);
    }

    private static Account account(String role) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of());
    }

    private static void assertRefused(int status, Executable rule) {
        var error = assertThrows(WebApplicationException.class, rule);
        assertEquals(status, error.getResponse().getStatus());
        assertTrue(((Map<?, ?>) error.getResponse().getEntity()).get("message").toString().length() > 5);
    }

    @Test
    void uneFicheCompleteEstListee() {
        TeacherFacts listed = teacher(10, 3);
        assertEquals(List.of(), TeacherRequestRules.reasons(listed));
        assertTrue(TeacherRequestRules.listedFor(listed, "de", null));
        assertTrue(TeacherRequestRules.listedFor(listed, "de", "B1"));
        assertFalse(TeacherRequestRules.listedFor(listed, "de", "C1"));
        assertFalse(TeacherRequestRules.listedFor(listed, "es", null));
        var card = TeacherRequestRules.card(listed);
        assertEquals("open", card.availability());
        assertEquals(BIO, card.bio());
        assertEquals(List.of("de"), card.languages());
        // Annuaire enrichi (EVO-073) : élèves suivis, sans avis.
        assertEquals(3, card.learners());
        assertNull(card.average());
        assertEquals(0, card.reviewCount());
    }

    @Test
    void laFicheDonneLaMoyenneDesAvisVisiblesAuDixieme() {
        TeacherFacts t = teacher(10, 3);
        TeacherFacts reviewed = new TeacherFacts(t.id(), t.displayName(), t.photoUrl(), t.bio(), t.status(), false,
                t.onboardedAt(), true, t.courseCreationMode(), t.languages(), t.levels(), t.maxLearners(),
                t.gradingDelayHours(), 3, 0, null, null, t.createdAt(), false, 3, 14);
        var card = TeacherRequestRules.card(reviewed);
        assertEquals(new BigDecimal("4.7"), card.average());
        assertEquals(3, card.reviewCount());
        assertEquals(3, card.learners());
    }

    @Test
    void lesRaisonsDAbsenceSuiventLOrdreDuContrat() {
        TeacherFacts base = teacher(4, 4);
        TeacherFacts all = school(with(base, "Trop court", "disabled", true, null, false, List.of(), 20, NOW),
                null, false);
        // EVO-110 : délai des professeurs déjà inscrits passé, sans certificat vérifié.
        TeacherFacts everything = new TeacherFacts(all.id(), all.displayName(), all.photoUrl(), all.bio(), all.status(),
                all.deletionOpen(), all.onboardedAt(), all.acceptingNewStudents(), all.courseCreationMode(),
                all.languages(), all.levels(), all.maxLearners(), all.gradingDelayHours(), all.activeLearners(),
                all.pendingRequests(), all.hiddenAt(), all.hiddenReason(), all.createdAt(), all.testAccount(),
                all.reviewCount(), all.reviewTotal(), all.school(), all.directoryListed(),
                CertificateRules.qualification("teacher", null, null, false, NOW.minusDays(1), NOW));
        assertEquals(TeacherRequestRules.REASONS, TeacherRequestRules.reasons(everything));
        assertEquals(List.of("full"), TeacherRequestRules.reasons(base));
        assertEquals(List.of("short_bio"), TeacherRequestRules.reasons(with(teacher(null, 0), "x".repeat(79), "active",
                false, NOW, true, List.of("de"), 0, null)));
        assertEquals(List.of(), TeacherRequestRules.reasons(with(teacher(null, 0), "é".repeat(80), "active", false, NOW,
                true, List.of("de"), 19, null)));
        assertEquals(List.of("too_many_requests"), TeacherRequestRules.reasons(with(teacher(null, 0), BIO, "active",
                false, NOW, true, List.of("de"), 20, null)));
        assertEquals(List.of("hidden"), TeacherRequestRules.reasons(with(teacher(null, 0), BIO, "active", false, NOW,
                true, List.of("de"), 0, NOW)));
    }

    @Test
    void leProfesseurRetireDeLaRechercheNEstPlusListeEtSaFicheMontreSonEcole() {
        // EVO-105 : retiré de la recherche, il garde sa fiche (raison not_listed) ; membre d'une école, la fiche donne
        // le nom (compatibilité) et l'école avec son logo et sa couleur.
        DirectoryResource.DirectorySchool ecole = new DirectoryResource.DirectorySchool(UUID.randomUUID(),
                "École Goethe", "https://media.linguacap.org/logo.png", "#1d4ed8");
        TeacherFacts unlisted = school(teacher(10, 3), ecole, false);
        assertEquals(List.of("not_listed"), TeacherRequestRules.reasons(unlisted));
        assertFalse(TeacherRequestRules.listedFor(unlisted, "de", null));

        var card = TeacherRequestRules.card(school(teacher(10, 3), ecole, true));
        assertEquals("École Goethe", card.schoolName());
        assertEquals(ecole, card.school());
        assertTrue(TeacherRequestRules.reasons(school(teacher(10, 3), ecole, true)).isEmpty());

        var alone = TeacherRequestRules.card(teacher(10, 3));
        assertNull(alone.schoolName());
        assertNull(alone.school());
    }

    @Test
    void laDisponibiliteDependDesPlacesRestantes() {
        assertEquals("open", TeacherRequestRules.availability(teacher(null, 40)));
        assertEquals("open", TeacherRequestRules.availability(teacher(10, 7)));
        assertEquals("few", TeacherRequestRules.availability(teacher(10, 8)));
        assertEquals("few", TeacherRequestRules.availability(teacher(10, 9)));
        assertNull(teacher(null, 3).places());
        assertEquals(0, teacher(3, 5).places());
    }

    @Test
    void lAnnuaireEstFiltreEtOrdonneDeFaconStable() {
        TeacherFacts open1 = teacher(10, 0);
        TeacherFacts open2 = teacher(null, 0);
        TeacherFacts open3 = teacher(20, 2);
        TeacherFacts few = teacher(3, 2);
        TeacherFacts full = teacher(3, 3);
        TeacherFacts hidden = with(teacher(10, 0), BIO, "active", false, NOW, true, List.of("de"), 0, NOW);
        TeacherFacts notAccepting = with(teacher(10, 0), BIO, "active", false, NOW, false, List.of("de"), 0, null);
        TeacherFacts otherLanguage = with(teacher(10, 0), BIO, "active", false, NOW, true, List.of("es"), 0, null);
        List<TeacherFacts> all = List.of(few, full, hidden, open1, notAccepting, open2, otherLanguage, open3);
        UUID viewer = UUID.randomUUID();
        LocalDate day = LocalDate.of(2026, 12, 11);
        List<TeacherFacts> listed = TeacherRequestRules.directory(all, "de", null, day, viewer);
        assertEquals(4, listed.size());
        assertEquals(Set.of(open1, open2, open3), Set.copyOf(listed.subList(0, 3)));
        assertEquals(few, listed.get(3));
        // Même ordre pour la même personne le même jour, quel que soit l'ordre de lecture.
        assertEquals(listed, TeacherRequestRules.directory(List.of(open3, open2, open1, few), "de", null, day, viewer));
        assertEquals(TeacherRequestRules.rank(day, viewer, open1.id()), TeacherRequestRules.rank(day, viewer, open1.id()));
        assertTrue(TeacherRequestRules.directory(all, "de", "C2", day, viewer).isEmpty());
    }

    @Test
    void lAnnuaireEstReserveAuxElevesAutonomesEtALAdministration() {
        assertDoesNotThrow(() -> TeacherRequestRules.checkDirectoryReader(learner(null, "de")));
        assertDoesNotThrow(() -> TeacherRequestRules.checkDirectoryReader(account("admin")));
        assertRefused(403, () -> TeacherRequestRules.checkDirectoryReader(learner(UUID.randomUUID(), "de")));
        assertRefused(403, () -> TeacherRequestRules.checkDirectoryReader(account("follower")));
        assertRefused(403, () -> TeacherRequestRules.checkDirectoryReader(account("teacher")));
        assertRefused(403, () -> TeacherRequestRules.checkDirectoryReader(account("staff")));
        assertEquals("de", TeacherRequestRules.learnerLanguage(learner(null, "de")));
        assertRefused(409, () -> TeacherRequestRules.learnerLanguage(learner(null, null)));
        assertEquals("B1", TeacherRequestRules.checkLevel(" b1 "));
        assertNull(TeacherRequestRules.checkLevel(""));
        assertRefused(400, () -> TeacherRequestRules.checkLevel("D1"));
    }

    @Test
    void uneDemandeALaFoisEtTroisParMois() {
        Account learner = learner(null, "de");
        TeacherFacts listed = teacher(10, 0);
        assertDoesNotThrow(() -> TeacherRequestRules.checkCreate(learner, false, 2, listed, "de"));
        assertRefused(409, () -> TeacherRequestRules.checkCreate(learner, true, 0, listed, "de"));
        assertRefused(409, () -> TeacherRequestRules.checkCreate(learner, false, 3, listed, "de"));
        assertRefused(409, () -> TeacherRequestRules.checkCreate(learner(UUID.randomUUID(), "de"), false, 0, listed,
                "de"));
        assertRefused(409, () -> TeacherRequestRules.checkCreate(learner, false, 0, teacher(2, 2), "de"));
        assertRefused(409, () -> TeacherRequestRules.checkCreate(learner, false, 0, listed, "es"));
        assertRefused(409, () -> TeacherRequestRules.checkCreate(learner, false, 0, null, "de"));
        assertRefused(403, () -> TeacherRequestRules.checkCreate(account("follower"), false, 0, listed, "de"));
    }

    @Test
    void lesTextesSontBornesEtNettoyes() {
        assertEquals("", TeacherRequestRules.checkText(null, 500, "Le message"));
        assertEquals("Bonjour\nmerci", TeacherRequestRules.checkText("  Bonjour\r\nmerci ", 500, "Le message"));
        assertRefused(400, () -> TeacherRequestRules.checkText("x".repeat(501), 500, "Le message"));
        assertRefused(400, () -> TeacherRequestRules.checkText("a\u0007b", 500, "Le message"));
        assertEquals("full", TeacherRequestRules.checkDeclineReason("full"));
        assertRefused(400, () -> TeacherRequestRules.checkDeclineReason("trop cher"));
        assertRefused(400, () -> TeacherRequestRules.checkDeclineReason(null));
        assertNull(TeacherRequestRules.checkStatusFilter(null));
        assertEquals("pending", TeacherRequestRules.checkStatusFilter("pending"));
        assertRefused(400, () -> TeacherRequestRules.checkStatusFilter("open"));
    }

    @Test
    void laReponseArriveSousSeptJours() {
        assertEquals("pending", TeacherRequestRules.live("pending", NOW.plusSeconds(1), NOW));
        assertEquals("expired", TeacherRequestRules.live("pending", NOW, NOW));
        assertEquals("accepted", TeacherRequestRules.live("accepted", NOW.minusDays(9), NOW));
        assertDoesNotThrow(() -> TeacherRequestRules.checkPending("pending"));
        assertRefused(409, () -> TeacherRequestRules.checkPending("expired"));
        assertRefused(409, () -> TeacherRequestRules.checkPending("accepted"));
    }

    @Test
    void lAcceptationDemandeUnePlaceEtUnEleveAutonome() {
        Account learner = learner(null, "de");
        assertDoesNotThrow(() -> TeacherRequestRules.checkAccept(teacher(10, 9), learner));
        // Plus disponible mais encore une place : la demande reste décidable.
        TeacherFacts notAccepting = with(teacher(10, 0), BIO, "active", false, NOW, false, List.of("de"), 0, null);
        assertDoesNotThrow(() -> TeacherRequestRules.checkAccept(notAccepting, learner));
        assertRefused(409, () -> TeacherRequestRules.checkAccept(teacher(10, 10), learner));
        assertRefused(409, () -> TeacherRequestRules.checkAccept(teacher(10, 0), learner(UUID.randomUUID(), "de")));
        assertRefused(409, () -> TeacherRequestRules.checkAccept(
                with(teacher(10, 0), BIO, "disabled", false, NOW, true, List.of("de"), 0, null), learner));
        assertRefused(409, () -> TeacherRequestRules.checkAccept(
                with(teacher(10, 0), BIO, "active", true, NOW, true, List.of("de"), 0, null), learner));
        assertRefused(409, () -> TeacherRequestRules.checkAccept(teacher(10, 0),
                new Account(UUID.randomUUID(), "Léa", "learner", null, "disabled", null, Set.of(), "de")));
    }
}
