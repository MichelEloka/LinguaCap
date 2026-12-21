package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.FeedbackRules.Shown;

/**
 * Avis et notes (EVO-091) : qui note quoi, formes des avis, des notes et des motifs, filtres de l'administration,
 * invitations à noter et note de recommandation (fréquence décidée par le serveur), contenus en alerte.
 */
class FeedbackRulesTest {
    private static final UUID LEA = UUID.fromString("3f1c8a2e-5b7d-4e90-a1b2-c3d4e5f60718");
    /** Mercredi 16 décembre 2026, 10 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-16T10:00:00+01:00");

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static String message(Executable action) {
        Object entity = assertThrows(WebApplicationException.class, action).getResponse().getEntity();
        return String.valueOf(((Map<?, ?>) entity).get("message"));
    }

    private static Shown shown(String key, long hoursAgo, boolean answered) {
        OffsetDateTime at = NOW.minusHours(hoursAgo);
        return new Shown(key, at, answered ? at.plusMinutes(5) : null);
    }

    // --- Accès ------------------------------------------------------------------------------------------------------

    @Test
    void lesAvisSontRéservésÀLAdministration() {
        FeedbackRules.requireAdmin("admin");
        assertEquals(403, status(() -> FeedbackRules.requireAdmin("staff")), "Aucun droit délégable");
        assertEquals(403, status(() -> FeedbackRules.requireAdmin("learner")));
        assertEquals(403, status(() -> FeedbackRules.requireAdmin(null)));
        assertEquals("Les avis et les notes sont réservés à l’administration.",
                message(() -> FeedbackRules.requireAdmin("teacher")));
        assertEquals("learner", FeedbackRules.authorRole("learner"));
        assertEquals(403, status(() -> FeedbackRules.authorRole("")));
        assertEquals(403, status(() -> FeedbackRules.authorRole("super")));
    }

    @Test
    void chaqueRôleNoteSesContenusEtLesRubriquesDeSonProfil() {
        for (String kind : List.of("module", "course", "exercise", "exam")) {
            assertTrue(FeedbackRules.canRate("learner", kind, "de-b1"), "Élève : " + kind);
        }
        assertTrue(FeedbackRules.canRate("learner", "feature", "learner.cartes"));
        assertTrue(FeedbackRules.canRate("learner", "feature", "common.messages"));
        assertFalse(FeedbackRules.canRate("learner", "feature", "teacher.planning"));
        assertTrue(FeedbackRules.canRate("teacher", "course", "de-b1"));
        assertFalse(FeedbackRules.canRate("teacher", "module", "m1"));
        assertFalse(FeedbackRules.canRate("teacher", "exam", "passage-b1-final"));
        assertTrue(FeedbackRules.canRate("teacher", "feature", "teacher.planning"));
        assertFalse(FeedbackRules.canRate("teacher", "feature", "learner.cartes"));
        assertTrue(FeedbackRules.canRate("follower", "feature", "follower.suivi"));
        assertFalse(FeedbackRules.canRate("follower", "course", "de-b1"));
        assertTrue(FeedbackRules.canRate("staff", "feature", "admin.catalogue"), "Équipe : rubriques admin.*");
        assertTrue(FeedbackRules.canRate("admin", "feature", "common.messages"));
        assertFalse(FeedbackRules.canRate("admin", "module", "m1"));
        assertFalse(FeedbackRules.canRate("staff", "feature", "learner.cartes"));
        assertFalse(FeedbackRules.canRate("", "feature", "common.messages"), "Rôle inconnu : rien");
        assertFalse(FeedbackRules.canRate(null, "module", "m1"));
        assertEquals("Vous ne pouvez pas noter ce contenu.",
                message(() -> FeedbackRules.requireRate("teacher", "module", "m1")));
    }

    // --- Avis -------------------------------------------------------------------------------------------------------

    @Test
    void unAvisPorteSurLinguaKlarOuUneFonctionnalitéDeSonEspace() {
        assertEquals("app", FeedbackRules.requestKind("app"));
        assertEquals("feature", FeedbackRules.requestKind("feature"));
        assertEquals(400, status(() -> FeedbackRules.requestKind("rating")), "Les notes passent par PUT /ratings");
        assertEquals(400, status(() -> FeedbackRules.requestKind("nps")));
        assertEquals(400, status(() -> FeedbackRules.requestKind(null)));
        assertNull(FeedbackRules.areaFor("app", "learner", "learner.cartes"), "Rubrique ignorée pour app");
        assertEquals("learner.cartes", FeedbackRules.areaFor("feature", "learner", "learner.cartes"));
        assertEquals("admin.catalogue", FeedbackRules.areaFor("feature", "staff", "admin.catalogue"));
        assertEquals("Choisissez la fonctionnalité concernée.",
                message(() -> FeedbackRules.areaFor("feature", "learner", null)));
        assertEquals(400, status(() -> FeedbackRules.areaFor("feature", "learner", "cartes")));
        assertEquals(400, status(() -> FeedbackRules.areaFor("feature", "learner", "super.cartes")));
        assertEquals(400, status(() -> FeedbackRules.areaFor("feature", "learner", "learner.Cartes")));
        assertEquals(403, status(() -> FeedbackRules.areaFor("feature", "learner", "teacher.planning")));
        assertEquals(403, status(() -> FeedbackRules.areaFor("feature", "follower", "admin.catalogue")));
    }

    @Test
    void leTexteDUnAvisCompteDe1À1000Caractères() {
        assertEquals("Très clair", FeedbackRules.text("  Très clair \n"));
        assertEquals("Ligne 1\nLigne 2", FeedbackRules.text("Ligne 1\nLigne 2"));
        assertEquals(1000, FeedbackRules.text("é".repeat(1000)).length());
        assertEquals("Écrivez votre avis (1 000 caractères au plus).", message(() -> FeedbackRules.text("   ")));
        assertEquals(400, status(() -> FeedbackRules.text(null)));
        assertEquals(400, status(() -> FeedbackRules.text("x".repeat(1001))));
        assertEquals(400, status(() -> FeedbackRules.text("a\u0000b")), "Caractère de contrôle");
        assertNull(FeedbackRules.comment("  "), "Commentaire vide : rien");
        assertNull(FeedbackRules.comment(null));
        assertEquals(400, status(() -> FeedbackRules.comment("x".repeat(1001))));
        assertEquals("Merci", FeedbackRules.replyText(" Merci "));
        assertEquals(400, status(() -> FeedbackRules.replyText("")));
        assertEquals(400, status(() -> FeedbackRules.replyText("x".repeat(2001))));
        assertNull(FeedbackRules.handleText(""), "Note de « traité » facultative");
        assertEquals(400, status(() -> FeedbackRules.handleText("x".repeat(2001))));
        assertNull(FeedbackRules.screen(null));
        assertEquals("/espace/cartes", FeedbackRules.screen("/espace/cartes"));
    }

    // --- Notes ------------------------------------------------------------------------------------------------------

    @Test
    void lIdentifiantDuContenuNotéSuitSonGenre() {
        assertEquals("passage-b1-final", FeedbackRules.targetRef("exam", "passage-b1-final"));
        assertEquals("passage-a2-midterm", FeedbackRules.targetRef("exam", "passage-a2-midterm"));
        assertEquals("blanc-3", FeedbackRules.targetRef("exam", "blanc-3"));
        assertEquals("entrainement-b2", FeedbackRules.targetRef("exam", "entrainement-b2"));
        assertEquals(400, status(() -> FeedbackRules.targetRef("exam", "final-b1")));
        assertEquals("de-b1", FeedbackRules.targetRef("course", "de-b1"));
        assertEquals("learner.cartes", FeedbackRules.targetRef("feature", "learner.cartes"));
        assertEquals(400, status(() -> FeedbackRules.targetRef("feature", "cartes")));
        assertEquals(400, status(() -> FeedbackRules.targetRef("module", "a--b")), "Tirets isolés");
        assertEquals(400, status(() -> FeedbackRules.targetRef("module", "A1")));
        assertEquals(400, status(() -> FeedbackRules.targetRef("module", "m".repeat(81))));
        assertEquals("Indiquez le contenu concerné.", message(() -> FeedbackRules.targetRef("module", " ")));
        assertEquals(400, status(() -> FeedbackRules.targetKind("lesson")));
        assertEquals(400, status(() -> FeedbackRules.targetKind("nps")));
    }

    @Test
    void uneNoteSeContrôleContenuPuisDroitPuisRequête() {
        assertEquals(400, status(() -> FeedbackRules.newRating(LEA, "teacher", false, "lesson", "x", null, null, null, null,
                null, null, null)), "Contenu inconnu avant le droit");
        assertEquals(403, status(() -> FeedbackRules.newRating(LEA, "teacher", false, "module", "m1", null, null, null,
                null, null, null, null)), "Droit avant la requête");
        assertEquals("Choisissez une note de 1 à 5.", message(() -> FeedbackRules.newRating(LEA, "learner", false,
                "module", "m1", "Module 1", null, null, null, null, null, null)));
        assertEquals(400, status(() -> FeedbackRules.newRating(LEA, "learner", false, "module", "m1", "Module 1", null,
                null, null, 6, null, null)));
        assertEquals(400, status(() -> FeedbackRules.newRating(LEA, "learner", false, "module", "m1", " ", null, null,
                null, 4, null, null)), "Titre exigé");
        assertEquals(400, status(() -> FeedbackRules.newRating(LEA, "learner", false, "module", "m1", "M", "B3", null,
                null, 4, null, null)));
        assertEquals(400, status(() -> FeedbackRules.newRating(LEA, "learner", false, "module", "m1", "M", null, "deu",
                null, 4, null, null)));
        assertEquals(400, status(() -> FeedbackRules.newRating(LEA, "learner", false, "module", "m1", "M", null, null,
                "pas-un-uuid", 4, null, null)));

        FeedbackStore.NewRating rating = FeedbackRules.newRating(LEA, "learner", true, "module", "m1", " Module 1 ", "B1",
                "de", "b1000000-0000-4000-8000-0000000000a1", 2, List.of("audio", "too_hard"), "  ");
        assertEquals("Module 1", rating.title());
        assertEquals(List.of("too_hard", "audio"), rating.reasons(), "Motifs dans l'ordre du contrat");
        assertNull(rating.comment(), "Commentaire vide : l'avis lié reste tel quel");
        assertTrue(rating.testAccount());
        assertEquals(UUID.fromString("b1000000-0000-4000-8000-0000000000a1"), rating.trackVersionId());
        assertEquals(List.of(), FeedbackRules.newRating(LEA, "learner", false, "exam", "blanc-1", "Blanc 1", null, null,
                null, 5, null, "Parfait").reasons());
    }

    @Test
    void lesMotifsAccompagnentUneNoteDe3OuMoins() {
        assertEquals(List.of(), FeedbackRules.reasons(null, 5));
        assertEquals(List.of(), FeedbackRules.reasons(List.of(), 1));
        assertEquals(List.of("unclear"), FeedbackRules.reasons(List.of("unclear"), 3));
        assertEquals("Les motifs accompagnent une note de 3 ou moins.",
                message(() -> FeedbackRules.reasons(List.of("too_easy"), 4)));
        assertEquals(400, status(() -> FeedbackRules.reasons(List.of("boring"), 1)));
        assertEquals("Chaque motif ne se donne qu’une fois.", message(() -> FeedbackRules.reasons(List.of("bug", "bug"), 1)));
        List<String> withNull = new ArrayList<>();
        withNull.add(null);
        assertEquals(400, status(() -> FeedbackRules.reasons(withNull, 1)));
        assertEquals(FeedbackRules.REASONS, FeedbackRules.reasons(List.of("too_easy", "too_long", "audio", "bug",
                "unclear", "too_hard"), 1));
    }

    @Test
    void laNoteDeRecommandationVaDe0À10() {
        assertEquals(0, FeedbackRules.npsScore(0));
        assertEquals(10, FeedbackRules.npsScore(10));
        assertEquals("Choisissez une note de 0 à 10.", message(() -> FeedbackRules.npsScore(11)));
        assertEquals(400, status(() -> FeedbackRules.npsScore(-1)));
        assertEquals(400, status(() -> FeedbackRules.npsScore(null)));
        FeedbackRules.requireNps("learner");
        FeedbackRules.requireNps("teacher");
        FeedbackRules.requireNps("follower");
        assertEquals(403, status(() -> FeedbackRules.requireNps("staff")));
        assertEquals(403, status(() -> FeedbackRules.requireNps("admin")));
    }

    // --- Filtres ----------------------------------------------------------------------------------------------------

    @Test
    void lesFiltresDeLAdministrationSontConnus() {
        assertNull(FeedbackRules.statusFilter(null));
        assertEquals("handled", FeedbackRules.statusFilter("handled"));
        assertEquals(400, status(() -> FeedbackRules.statusFilter("open")));
        assertEquals("rating", FeedbackRules.kindFilter("rating"));
        assertEquals(400, status(() -> FeedbackRules.kindFilter("idea")));
        assertEquals("staff", FeedbackRules.roleFilter("staff"));
        assertEquals(400, status(() -> FeedbackRules.roleFilter("super")));
        assertEquals("common.messages", FeedbackRules.areaFilter("common.messages"));
        assertEquals(400, status(() -> FeedbackRules.areaFilter("messages")));
        assertEquals("exam", FeedbackRules.targetKindFilter("exam"));
        assertNull(FeedbackRules.targetKindFilter(""));
        assertEquals(400, status(() -> FeedbackRules.targetKindFilter("nps")));
        assertEquals("C2", FeedbackRules.levelFilter("C2"));
        assertEquals(400, status(() -> FeedbackRules.levelFilter("A0")));
    }

    @Test
    void laPériodeDesIndicateursVaut90JoursParDéfautEtDeuxAnsAuPlus() {
        LocalDate today = LocalDate.of(2026, 12, 16);
        LocalDate[] period = FeedbackRules.period(null, null, today);
        assertEquals(LocalDate.of(2026, 9, 18), period[0], "90 jours, aujourd'hui compris");
        assertEquals(today, period[1]);
        LocalDate[] chosen = FeedbackRules.period("2026-01-01", "2026-06-30", today);
        assertEquals(LocalDate.of(2026, 1, 1), chosen[0]);
        assertEquals(LocalDate.of(2026, 6, 30), chosen[1]);
        assertEquals(LocalDate.of(2026, 3, 2), FeedbackRules.period(null, "2026-05-30", today)[0]);
        assertEquals(400, status(() -> FeedbackRules.period("2024-01-01", "2026-06-30", today)));
        assertEquals(400, status(() -> FeedbackRules.period("2026-07-01", "2026-06-30", today)));
        assertEquals("Date invalide : utilisez le format AAAA-MM-JJ.",
                message(() -> FeedbackRules.period("16/12/2026", null, today)));
    }

    // --- Invitations à noter ----------------------------------------------------------------------------------------

    @Test
    void lInvitationÀNoterSuitLesRèglesDeFréquence() {
        assertEquals("module:m1", FeedbackRules.promptKey("module", "m1"));
        assertEquals("nps", FeedbackRules.promptKind("nps"));
        assertEquals("exam", FeedbackRules.promptKind("exam"));
        assertEquals(400, status(() -> FeedbackRules.promptKind("lesson")));
        assertEquals(400, status(() -> FeedbackRules.promptKind(null)));

        assertTrue(FeedbackRules.decide(List.of(), "module", "m1", "learner", false, NOW), "Première invitation");
        assertFalse(FeedbackRules.decide(List.of(), "course", "de-b1", "learner", false, NOW),
                "Jamais un cours : bouton « Noter ce cours » seulement");
        assertFalse(FeedbackRules.decide(List.of(), "module", "m1", "learner", true, NOW), "Déjà noté");
        assertFalse(FeedbackRules.decide(List.of(), "module", "m1", "teacher", false, NOW), "Ne peut pas noter");
        assertFalse(FeedbackRules.decide(List.of(shown("module:m1", 500, false)), "module", "m1", "learner", false, NOW),
                "Une fois par contenu");
        assertFalse(FeedbackRules.decide(List.of(shown("module:m2", 19, true)), "module", "m1", "learner", false, NOW),
                "Une invitation par 20 h");
        assertTrue(FeedbackRules.decide(List.of(shown("module:m2", 21, true)), "module", "m1", "learner", false, NOW));
        assertFalse(FeedbackRules.decide(List.of(shown("exam:blanc-1", 19, true)), "exam", "blanc-2", "learner", false,
                NOW), "Examens : 20 h aussi");
    }

    @Test
    void auPlusTroisInvitationsParSemaineHorsExamens() {
        List<Shown> week = List.of(shown("module:m2", 30, true), shown("module:m3", 60, true), shown("module:m4", 100, true));
        assertFalse(FeedbackRules.decide(week, "module", "m1", "learner", false, NOW));
        assertTrue(FeedbackRules.decide(week, "exam", "passage-b1-final", "learner", false, NOW), "Examens : 20 h seulement");
        List<Shown> older = List.of(shown("module:m2", 30, true), shown("module:m3", 60, true),
                shown("module:m4", 24 * 8, true));
        assertTrue(FeedbackRules.decide(older, "module", "m1", "learner", false, NOW));
    }

    @Test
    void troisInvitationsSansRéponseMettentEnPausePour30Jours() {
        List<Shown> ignored = List.of(shown("module:m2", 24 * 10, false), shown("module:m3", 24 * 12, false),
                shown("module:m4", 24 * 14, false));
        assertTrue(FeedbackRules.paused(ignored, NOW));
        assertFalse(FeedbackRules.decide(ignored, "module", "m1", "learner", false, NOW));
        assertTrue(FeedbackRules.decide(ignored, "exam", "blanc-1", "learner", false, NOW), "Pas de pause pour les examens");
        List<Shown> stale = List.of(shown("module:m2", 24 * 31, false), shown("module:m3", 24 * 32, false),
                shown("module:m4", 24 * 33, false));
        assertFalse(FeedbackRules.paused(stale, NOW), "Pause finie après 30 jours");
        assertTrue(FeedbackRules.decide(stale, "module", "m1", "learner", false, NOW));
        List<Shown> answered = List.of(shown("module:m2", 24 * 10, false), shown("module:m3", 24 * 12, true),
                shown("module:m4", 24 * 14, false));
        assertFalse(FeedbackRules.paused(answered, NOW), "Une réponse interrompt la série");
    }

    @Test
    void unExerciceAuPlusParSeptJours() {
        List<Shown> exercise = List.of(shown("exercise:ex-1", 24 * 3, true));
        assertFalse(FeedbackRules.decide(exercise, "exercise", "ex-2", "learner", false, NOW));
        assertTrue(FeedbackRules.decide(exercise, "module", "m1", "learner", false, NOW));
        assertTrue(FeedbackRules.decide(List.of(shown("exercise:ex-1", 24 * 8, true)), "exercise", "ex-2", "learner",
                false, NOW));
    }

    @Test
    void laNoteDeRecommandationEstPoséeDeLoinEnLoin() {
        OffsetDateTime due = NOW.minusDays(1);
        assertTrue(FeedbackRules.decideNps(List.of(), "learner", due, null, NOW));
        assertTrue(FeedbackRules.decideNps(List.of(), "follower", due, null, NOW));
        assertFalse(FeedbackRules.decideNps(List.of(), "staff", due, null, NOW), "Élève, professeur, suiveur");
        assertFalse(FeedbackRules.decideNps(List.of(), "admin", due, null, NOW));
        assertFalse(FeedbackRules.decideNps(List.of(), "learner", NOW.plusHours(1), null, NOW), "Date pas atteinte");
        assertFalse(FeedbackRules.decideNps(List.of(), "learner", null, null, NOW));
        assertFalse(FeedbackRules.decideNps(List.of(), "learner", due, NOW.minusDays(79), NOW), "80 jours de calme");
        assertTrue(FeedbackRules.decideNps(List.of(), "learner", due, NOW.minusDays(81), NOW));
        // 00 h 30 à Paris le 16 : même jour de Paris qu'il est 10 h.
        List<Shown> sameDay = List.of(new Shown("module:m1", OffsetDateTime.parse("2026-12-15T23:30:00Z"), null));
        assertFalse(FeedbackRules.decideNps(sameDay, "learner", due, null, NOW), "Jamais le jour d'une autre invitation");
        List<Shown> yesterday = List.of(new Shown("module:m1", OffsetDateTime.parse("2026-12-15T22:30:00Z"), null));
        assertTrue(FeedbackRules.decideNps(yesterday, "learner", due, null, NOW));
        assertEquals("nps:2026-12-16", FeedbackRules.npsKey(OffsetDateTime.parse("2026-12-15T23:30:00Z")),
                "Jour de Paris");
        assertEquals("nps", new Shown("nps:2026-12-16", NOW, null).kind());
    }

    // --- Alerte, avis à l'auteur ------------------------------------------------------------------------------------

    @Test
    void unContenuEstEnAlerteSousTroisAvecCinqNotesAuMoins() {
        assertTrue(FeedbackRules.lowRated(5, 2.99));
        assertFalse(FeedbackRules.lowRated(5, 3.0), "Strictement inférieure à 3");
        assertFalse(FeedbackRules.lowRated(4, 1.0), "5 notes au moins");
        assertTrue(FeedbackRules.lowRated(40, 1.0));
    }

    @Test
    void lesAvisÀLAuteurMènentÀMesRetours() {
        UUID id = UUID.fromString("0f0e0d0c-0b0a-4098-8765-432101234567");
        assertEquals("/espace/mes-retours?retour=" + id, FeedbackRules.link(id));
        assertTrue(FeedbackRules.link(id).matches("^/espace(/[A-Za-z0-9._?=&#/-]*)?$"), "Lien d'avis du contrat");
        assertEquals(FeedbackRules.HANDLED_BODY, FeedbackRules.handledBody(null));
        assertEquals("Corrigé dans la version 1.32.", FeedbackRules.handledBody("Corrigé dans la version 1.32."));
        assertTrue(FeedbackRules.handledBody("x".repeat(500)).length() <= 300);
        assertTrue(FeedbackRules.ANSWERED_TITLE.length() <= 120);
        assertTrue(FeedbackRules.HANDLED_TITLE.length() <= 120);
        assertTrue(FeedbackRules.ANSWERED.matches("^[a-z_]{3,40}$"));
        assertTrue(FeedbackRules.HANDLED_NOTICE.matches("^[a-z_]{3,40}$"));
        assertTrue(ExchangeRules.AVIS_KINDS.contains(FeedbackRules.ANSWERED.split("_")[0]), "Catégorie masquable");
        FeedbackRules.requireNew("new");
        assertEquals("Cet avis est déjà traité.", message(() -> FeedbackRules.requireNew("handled")));
        FeedbackRules.requireHandled("handled");
        assertEquals(409, status(() -> FeedbackRules.requireHandled("new")));
    }
}
