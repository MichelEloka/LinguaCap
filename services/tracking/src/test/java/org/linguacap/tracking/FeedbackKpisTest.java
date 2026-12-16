package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.FeedbackKpis.FeedbackFact;
import org.linguacap.tracking.FeedbackKpis.Filters;
import org.linguacap.tracking.FeedbackKpis.Kpis;
import org.linguacap.tracking.FeedbackKpis.LowRated;
import org.linguacap.tracking.FeedbackKpis.NpsFact;
import org.linguacap.tracking.FeedbackKpis.PromptFact;
import org.linguacap.tracking.FeedbackKpis.RatingFact;

/**
 * Indicateurs des avis et des notes (EVO-091) : notes par genre, tendance, invitations suivies, motifs, contenus en
 * alerte, note de recommandation, rubriques, rôles et boîte de réception, sans les comptes de test.
 */
class FeedbackKpisTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    /** Du lundi 2 au dimanche 15 novembre 2026. */
    private static final Filters PERIOD = new Filters(LocalDate.of(2026, 11, 2), LocalDate.of(2026, 11, 15), null, null,
            null);
    private static final OffsetDateTime IN = OffsetDateTime.parse("2026-11-04T10:00:00+01:00");
    private static final OffsetDateTime BEFORE = OffsetDateTime.parse("2026-10-01T10:00:00+02:00");

    private static UUID id(int n) {
        return UUID.fromString(String.format("00000000-0000-4000-8000-%012d", n));
    }

    private static RatingFact rating(int rater, String role, String kind, String ref, int value, OffsetDateTime at,
                                     String... reasons) {
        return new RatingFact(id(rater), role, false, kind, ref, "Titre " + ref, "B1", value, List.of(reasons), at);
    }

    @Test
    void lesNotesSontRésuméesParGenreSansLesComptesDeTest() {
        List<RatingFact> ratings = new ArrayList<>();
        ratings.add(rating(1, "learner", "module", "m1", 5, IN));
        ratings.add(rating(2, "learner", "module", "m1", 4, IN));
        ratings.add(rating(3, "learner", "module", "m2", 4, IN.plusDays(7)));
        ratings.add(rating(4, "teacher", "course", "de-b1", 2, IN, "unclear"));
        ratings.add(rating(5, "learner", "module", "m1", 1, BEFORE, "bug"));
        ratings.add(new RatingFact(id(90), "learner", true, "module", "m1", "Titre", "B1", 1, List.of(), IN));
        ratings.add(rating(91, "learner", "module", "m1", 1, IN));
        ratings.add(new RatingFact(null, "learner", true, "module", "m1", "Titre", "B1", 1, List.of(), IN));

        Kpis kpis = FeedbackKpis.compute(PERIOD, ratings, List.of(), List.of(), List.of(), Set.of(id(91)));
        assertEquals("2026-11-02", kpis.from());
        assertEquals("2026-11-15", kpis.to());
        assertEquals(2, kpis.testAccountsExcluded(), "Drapeau ou identifiant d'Identités ; anonymisée : sans compte");
        assertEquals(List.of("module", "course", "exercise", "exam", "feature"),
                kpis.ratingsByKind().stream().map(FeedbackKpis.KindStats::targetKind).toList());
        FeedbackKpis.KindStats modules = kpis.ratingsByKind().get(0);
        assertEquals(3, modules.count(), "Période seulement, comptes de test exclus");
        assertEquals(4.33, modules.average());
        assertEquals(List.of(0, 0, 0, 2, 1), modules.distribution());
        assertNull(kpis.ratingsByKind().get(2).average(), "Sans note : moyenne nulle");
        assertEquals(List.of(0, 0, 0, 0, 0), kpis.ratingsByKind().get(2).distribution());

        assertEquals(2, kpis.ratingTrend().size(), "Deux semaines, du lundi");
        assertEquals("2026-11-02", kpis.ratingTrend().get(0).weekStart());
        assertEquals(3, kpis.ratingTrend().get(0).count());
        assertEquals(3.67, kpis.ratingTrend().get(0).average());
        assertEquals(1, kpis.ratingTrend().get(1).count());

        assertEquals("unclear", kpis.reasons().get(1).reason());
        assertEquals(1, kpis.reasons().get(1).count());
        assertEquals(1.0, kpis.reasons().get(1).share(), "Part des notes de 3 ou moins de la période");
        assertEquals(0.0, kpis.reasons().get(0).share());
        assertEquals(6, kpis.reasons().size());

        Kpis teachers = FeedbackKpis.compute(new Filters(PERIOD.from(), PERIOD.to(), "teacher", null, null), ratings,
                List.of(), List.of(), List.of(), Set.of());
        assertEquals(1, teachers.ratingsByKind().get(1).count());
        assertEquals(0, teachers.ratingsByKind().get(0).count());
        Kpis levelled = FeedbackKpis.compute(new Filters(PERIOD.from(), PERIOD.to(), null, "A2", null), ratings,
                List.of(), List.of(), List.of(), null);
        assertEquals(0, levelled.ratingsByKind().get(0).count(), "Filtre de niveau");
        assertEquals(1, levelled.testAccountsExcluded(), "Identités indisponible : drapeau seulement");
        assertEquals(4, FeedbackKpis.compute(PERIOD, ratings, List.of(), List.of(), List.of(), null)
                .ratingsByKind().get(0).count(), "Identités indisponible : la note du compte 91 reste comptée");
    }

    @Test
    void lesContenusEnAlerteSontCalculésSurToutesLesPériodes() {
        List<RatingFact> ratings = new ArrayList<>();
        for (int n = 1; n <= 5; n++) {
            ratings.add(rating(n, "learner", "module", "m1", n <= 3 ? 2 : 4, n == 1 ? BEFORE : IN,
                    n <= 2 ? new String[] {"audio", "unclear"} : n == 3 ? new String[] {"audio"} : new String[0]));
        }
        for (int n = 1; n <= 6; n++) ratings.add(rating(10 + n, "learner", "exam", "blanc-1", 1, BEFORE, "too_hard"));
        for (int n = 1; n <= 4; n++) ratings.add(rating(20 + n, "learner", "module", "m2", 1, IN));
        ratings.add(new RatingFact(id(30), "learner", true, "module", "m3", "Titre", "B1", 1, List.of(), IN));
        for (int n = 1; n <= 4; n++) ratings.add(rating(30 + n, "learner", "module", "m3", 2, IN));

        Kpis kpis = FeedbackKpis.compute(PERIOD, ratings, List.of(), List.of(), List.of(), Set.of());
        List<LowRated> low = kpis.lowRated();
        assertEquals(List.of("blanc-1", "m1"), low.stream().map(LowRated::targetRef).toList(),
                "Plus mal notés d'abord ; m2 : 4 notes ; m3 : la 5e est d'un compte de test");
        assertEquals(1.0, low.get(0).average());
        assertEquals(6, low.get(0).count());
        assertEquals(List.of("too_hard"), low.get(0).topReasons());
        assertEquals(2.8, low.get(1).average());
        assertEquals(5, low.get(1).count(), "Toutes périodes");
        assertEquals(List.of("audio", "unclear"), low.get(1).topReasons());
        assertEquals("B1", low.get(1).levelCode());
        assertEquals(3.0, kpis.alertRule().below());
        assertEquals(5, kpis.alertRule().minCount());

        Kpis exams = FeedbackKpis.compute(new Filters(PERIOD.from(), PERIOD.to(), null, null, "exam"), ratings, List.of(),
                List.of(), List.of(), Set.of());
        assertEquals(List.of("blanc-1"), exams.lowRated().stream().map(LowRated::targetRef).toList());
    }

    @Test
    void lesInvitationsSuiviesDUneNoteFormentLEntonnoir() {
        UUID tester = id(99);
        List<PromptFact> prompts = List.of(new PromptFact(id(1), "module:m1", IN, IN.plusMinutes(3)),
                new PromptFact(id(1), "exam:blanc-1", IN.plusDays(1), null),
                new PromptFact(id(2), "module:m2", IN, null),
                new PromptFact(id(2), "nps:2026-11-05", IN.plusDays(1), IN.plusDays(1).plusMinutes(1)),
                new PromptFact(id(3), "module:m1", BEFORE, BEFORE.plusMinutes(1)),
                new PromptFact(tester, "module:m1", IN, IN.plusMinutes(1)));
        Kpis kpis = FeedbackKpis.compute(PERIOD, List.of(), List.of(), List.of(), prompts, Set.of(tester));
        assertEquals(4, kpis.promptFunnel().shown());
        assertEquals(2, kpis.promptFunnel().answered());
        assertEquals(0.5, kpis.promptFunnel().rate());
        Kpis modules = FeedbackKpis.compute(new Filters(PERIOD.from(), PERIOD.to(), null, null, "module"), List.of(),
                List.of(), List.of(), prompts, Set.of(tester));
        assertEquals(2, modules.promptFunnel().shown());
        assertEquals(1, modules.promptFunnel().answered());
        assertNull(FeedbackKpis.compute(PERIOD, List.of(), List.of(), List.of(), List.of(), Set.of()).promptFunnel().rate());
    }

    @Test
    void laNoteDeRecommandationRetireLesDétracteursDesPromoteurs() {
        List<NpsFact> responses = new ArrayList<>();
        int[] scores = {10, 9, 8, 6, 0, 10, 10, 7};
        for (int n = 0; n < scores.length; n++) {
            responses.add(new NpsFact(id(n + 1), n < 6 ? "learner" : "teacher", false, scores[n], IN));
        }
        responses.add(new NpsFact(id(50), "learner", true, 0, IN));
        responses.add(new NpsFact(id(51), "learner", false, 10, OffsetDateTime.parse("2026-05-10T10:00:00+02:00")));
        Kpis kpis = FeedbackKpis.compute(PERIOD, List.of(), List.of(), responses, List.of(), Set.of());
        assertEquals(8, kpis.nps().responses());
        assertEquals(4, kpis.nps().promoters());
        assertEquals(2, kpis.nps().passives());
        assertEquals(2, kpis.nps().detractors());
        assertEquals(25, kpis.nps().score(), "50 % de promoteurs moins 25 % de détracteurs");
        assertEquals(12, kpis.nps().trend().size());
        assertEquals("2025-12", kpis.nps().trend().get(0).month());
        assertEquals("2026-11", kpis.nps().trend().get(11).month());
        assertEquals(8, kpis.nps().trend().get(11).responses());
        assertEquals("2026-05", kpis.nps().trend().get(5).month());
        assertEquals(100, kpis.nps().trend().get(5).score(), "Tendance : 12 mois, hors période comprise");
        assertNull(kpis.nps().trend().get(0).score());

        Kpis teachers = FeedbackKpis.compute(new Filters(PERIOD.from(), PERIOD.to(), "teacher", null, null), List.of(),
                List.of(), responses, List.of(), Set.of());
        assertEquals(2, teachers.nps().responses());
        assertEquals(50, teachers.nps().score());
        assertNull(FeedbackKpis.score(List.of()));
        assertEquals(-12, FeedbackKpis.score(List.of(new NpsFact(null, "learner", false, 10, IN),
                new NpsFact(null, "learner", false, 0, IN), new NpsFact(null, "learner", false, 0, IN),
                new NpsFact(null, "learner", false, 8, IN), new NpsFact(null, "learner", false, 8, IN),
                new NpsFact(null, "learner", false, 8, IN), new NpsFact(null, "learner", false, 8, IN),
                new NpsFact(null, "learner", false, 8, IN))), "-12,5 arrondi par Math.round");
    }

    @Test
    void lesAvisSontComptésParRubriqueParRôleEtDansLaBoîte() {
        List<FeedbackFact> feedback = List.of(
                new FeedbackFact(id(1), "learner", false, "feature", "learner.cartes", "new", IN, null),
                new FeedbackFact(id(2), "learner", false, "feature", "learner.cartes", "handled", IN, IN.plusHours(2)),
                new FeedbackFact(id(3), "teacher", false, "app", null, "handled", IN, IN.plusHours(4)),
                new FeedbackFact(id(4), "follower", false, "rating", null, "new", IN, IN.plusHours(10)),
                new FeedbackFact(id(5), "learner", true, "app", null, "new", IN, null));
        List<RatingFact> ratings = List.of(rating(6, "learner", "feature", "learner.cartes", 3, IN),
                rating(7, "staff", "feature", "admin.catalogue", 5, IN));
        Kpis kpis = FeedbackKpis.compute(PERIOD, ratings, feedback, List.of(), List.of(), Set.of());
        assertEquals(List.of("admin.catalogue", "learner.cartes"), kpis.byArea().stream()
                .map(FeedbackKpis.AreaStats::area).toList(), "Triées par rubrique");
        assertEquals(2, kpis.byArea().get(1).feedback());
        assertEquals(1, kpis.byArea().get(1).ratings());
        assertEquals(3.0, kpis.byArea().get(1).average());
        assertEquals(List.of("learner", "teacher", "follower", "staff", "admin"),
                kpis.byRole().stream().map(FeedbackKpis.RoleStats::role).toList());
        assertEquals(2, kpis.byRole().get(0).feedback(), "Compte de test exclu");
        assertEquals(1, kpis.byRole().get(3).ratings());
        assertEquals(2, kpis.inbox().fresh());
        assertEquals(2, kpis.inbox().handled());
        assertEquals(4.0, kpis.inbox().medianHoursToFirstReply(), "Médiane de 2, 4 et 10 h");
        assertEquals(1, kpis.testAccountsExcluded());

        JsonNode served = JSON.valueToTree(kpis);
        assertEquals(2, served.path("inbox").path("new").asInt(), "Champ « new » du contrat");
        assertTrue(served.path("inbox").path("fresh").isMissingNode());
        for (String field : List.of("from", "to", "testAccountsExcluded", "ratingsByKind", "ratingTrend", "promptFunnel",
                "reasons", "lowRated", "alertRule", "nps", "byArea", "byRole", "inbox")) {
            assertTrue(served.has(field), field);
        }
    }

    @Test
    void laSynthèseDUnContenuÉcarteLesComptesDeTest() {
        List<RatingFact> ratings = List.of(rating(1, "learner", "module", "m1", 2, IN, "audio", "bug"),
                rating(2, "learner", "module", "m1", 5, IN),
                new RatingFact(id(3), "learner", true, "module", "m1", "Titre", "B1", 1, List.of("bug"), IN),
                rating(4, "learner", "module", "m1", 1, IN, "bug"),
                new RatingFact(null, "learner", false, "module", "m1", "Titre", "B1", 4, List.of(), IN));
        FeedbackKpis.Summary summary = FeedbackKpis.summary(ratings, Set.of(id(4)));
        assertEquals(3, summary.count(), "Anonymisée gardée, comptes de test exclus");
        assertEquals(3.67, summary.average());
        assertEquals(List.of(0, 1, 0, 1, 1), summary.distribution());
        assertEquals(6, summary.reasons().size());
        assertEquals("bug", summary.reasons().get(2).reason());
        assertEquals(1, summary.reasons().get(2).count());
        assertEquals(1, summary.reasons().get(3).count(), "audio");
        FeedbackKpis.Summary empty = FeedbackKpis.summary(List.of(), null);
        assertEquals(0, empty.count());
        assertNull(empty.average());
    }
}
