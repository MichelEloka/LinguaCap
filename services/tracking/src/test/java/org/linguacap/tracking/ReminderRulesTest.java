package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.ReminderRules.Todo;

class ReminderRulesTest {
    private static final UUID LEA = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID WEBER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID TODAY_SESSION = UUID.fromString("a1000000-0000-4000-8000-000000000001");
    private static final UUID LATE_SESSION = UUID.fromString("a1000000-0000-4000-8000-000000000002");
    private static final Pattern LINK = Pattern.compile("^/espace(/[A-Za-z0-9._?=&#/-]*)?$");
    private static final Pattern KIND = Pattern.compile("^[a-z_]{3,40}$");
    /** Mardi 15 décembre 2026. */
    private static final LocalDate TUESDAY = LocalDate.of(2026, 12, 15);

    private static ZonedDateTime paris(String dateTime) {
        return java.time.LocalDateTime.parse(dateTime).atZone(SummaryRules.PILOT_ZONE);
    }

    @Test
    void lesRappelsPartentAuxHeuresDeParis() {
        assertFalse(ReminderRules.sessionWindow(paris("2026-12-15T07:59")));
        assertTrue(ReminderRules.sessionWindow(paris("2026-12-15T08:00")));
        assertTrue(ReminderRules.sessionWindow(paris("2026-12-15T19:59")));
        assertFalse(ReminderRules.sessionWindow(paris("2026-12-15T20:00")), "Séances dues à 20 h");
        assertFalse(ReminderRules.cardsWindow(paris("2026-12-15T17:59")));
        assertTrue(ReminderRules.cardsWindow(paris("2026-12-15T18:00")));
        assertTrue(ReminderRules.cardsWindow(paris("2026-12-15T20:59")));
        assertFalse(ReminderRules.cardsWindow(paris("2026-12-15T21:00")), "Rien la nuit");
        assertTrue(ReminderRules.staffWindow(paris("2026-12-14T08:00")), "Lundi matin");
        assertFalse(ReminderRules.staffWindow(paris("2026-12-18T18:00")), "Vendredi après 18 h");
        assertFalse(ReminderRules.staffWindow(paris("2026-12-19T09:00")), "Samedi");
        assertFalse(ReminderRules.staffWindow(paris("2026-12-20T09:00")), "Dimanche");
        // 7 h UTC en hiver : 8 h à Paris.
        assertTrue(ReminderRules.sessionWindow(OffsetDateTime.parse("2026-12-15T07:00:00Z")
                .atZoneSameInstant(SummaryRules.PILOT_ZONE)));
    }

    @Test
    void laSéanceDuJourPasseAvantLesRetards() {
        Avis today = ReminderRules.session(LEA, 1, TODAY_SESSION, 0, null);
        assertEquals("reminder_session", today.kind());
        assertEquals("Votre séance du jour vous attend", today.title());
        assertEquals("/espace/seance/" + TODAY_SESSION, today.link());
        assertEquals(LEA, today.recipientId());
        assertEquals(LEA, today.learnerId());

        Avis both = ReminderRules.session(LEA, 1, TODAY_SESSION, 2, LATE_SESSION);
        assertEquals("/espace/seance/" + TODAY_SESSION, both.link());
        assertTrue(both.body().endsWith("2 séances en retard sont aussi à rattraper."), both.body());

        Avis two = ReminderRules.session(LEA, 2, TODAY_SESSION, 1, LATE_SESSION);
        assertEquals("2 séances vous attendent aujourd’hui", two.title());
        assertTrue(two.body().endsWith("1 séance en retard est aussi à rattraper."), two.body());

        Avis late = ReminderRules.session(LEA, 0, null, 3, LATE_SESSION);
        assertEquals("3 séances à rattraper", late.title());
        assertEquals("/espace/seance/" + LATE_SESSION, late.link(), "La plus ancienne en retard");
        assertEquals("Une séance à rattraper", ReminderRules.session(LEA, 0, null, 1, LATE_SESSION).title());

        assertNull(ReminderRules.session(LEA, 0, null, 0, null), "Rien à faire : pas de rappel");
    }

    @Test
    void unBilanEstAnnoncéDansLesTroisJours() {
        Avis midterm = ReminderRules.milestone(LEA, "midterm", TUESDAY.plusDays(3), TUESDAY);
        assertEquals("reminder_milestone", midterm.kind());
        assertEquals("Votre bilan intermédiaire dans 3 jours", midterm.title());
        assertTrue(midterm.body().startsWith("Prévu le vendredi 18 décembre avant 20 h."), midterm.body());
        assertEquals("/espace/planning", midterm.link());
        assertEquals("Votre examen final demain", ReminderRules.milestone(LEA, "final", TUESDAY.plusDays(1), TUESDAY).title());
        Avis sameDay = ReminderRules.milestone(LEA, "final", TUESDAY, TUESDAY);
        assertEquals("Votre examen final aujourd’hui", sameDay.title());
        assertTrue(sameDay.body().startsWith("Prévu aujourd’hui avant 20 h."), sameDay.body());

        assertNull(ReminderRules.milestone(LEA, "midterm", TUESDAY.plusDays(4), TUESDAY), "Trop tôt");
        assertNull(ReminderRules.milestone(LEA, "midterm", TUESDAY.minusDays(1), TUESDAY), "Déjà passé");
        assertNull(ReminderRules.milestone(LEA, "placement", TUESDAY, TUESDAY), "Bilan inconnu");
    }

    @Test
    void lesCartesDuSoirSeulementSansRévisionDuJour() {
        Avis due = ReminderRules.cards(LEA, 12, 5, 0, 4);
        assertEquals("reminder_cards", due.kind());
        assertEquals("12 cartes à revoir aujourd’hui", due.title());
        assertEquals("Révisez avant minuit pour prolonger votre série de 4 jours.", due.body());
        assertEquals("/espace/cartes", due.link());
        assertEquals("Une carte à revoir aujourd’hui", ReminderRules.cards(LEA, 1, 0, 0, 0).title());
        assertEquals("Révisez avant minuit pour garder votre série.", ReminderRules.cards(LEA, 1, 0, 0, 1).body());
        assertEquals("De nouvelles cartes vous attendent", ReminderRules.cards(LEA, 0, 5, 0, 0).title());

        assertNull(ReminderRules.cards(LEA, 12, 5, 3, 4), "Déjà révisé aujourd’hui");
        assertNull(ReminderRules.cards(LEA, 0, 0, 0, 2), "Rien à réviser");
        assertNull(ReminderRules.cards(LEA, -1, -1, -1, 0), "Réponse vide (pas élève, route absente)");
    }

    @Test
    void lePointDuJourListeCeQuiAttendLePersonnel() {
        assertNull(ReminderRules.daily(WEBER, Map.of()), "Rien à traiter : pas d’avis");
        Map<Todo, Integer> zeros = new EnumMap<>(Todo.class);
        for (Todo todo : Todo.values()) zeros.put(todo, 0);
        assertNull(ReminderRules.daily(WEBER, zeros));

        Map<Todo, Integer> counts = new EnumMap<>(Todo.class);
        counts.put(Todo.MESSAGES, 1);
        counts.put(Todo.CORRECTIONS, 3);
        Avis two = ReminderRules.daily(WEBER, counts);
        assertEquals("reminder_daily", two.kind());
        assertEquals("Votre point du jour : 4 éléments à traiter", two.title());
        assertEquals("Aujourd’hui : 3 corrections à faire et 1 message non lu.", two.body());
        assertEquals("/espace/corrections", two.link(), "Lien du premier élément");
        assertEquals(WEBER, two.recipientId());
        assertNull(two.learnerId());

        counts.put(Todo.ALERTS, 2);
        counts.put(Todo.CONTRACTS, 1);
        assertEquals("Aujourd’hui : 3 corrections à faire, 1 contrat à décider, 2 élèves à relancer et 1 message non lu.",
                ReminderRules.daily(WEBER, counts).body());

        Avis one = ReminderRules.daily(WEBER, Map.of(Todo.SIGNUPS, 1));
        assertEquals("Votre point du jour : un élément à traiter", one.title());
        assertEquals("/espace/utilisateurs?onglet=demandes", one.link());

        Map<Todo, Integer> admin = new EnumMap<>(Todo.class);
        admin.put(Todo.TEACHER_REQUESTS, 2);
        admin.put(Todo.SIGNUPS, 3);
        admin.put(Todo.REPORTS, 1);
        admin.put(Todo.TESTS, 4);
        Map<Todo, Integer> overdue = Map.of(Todo.SIGNUPS, 2, Todo.TEACHER_REQUESTS, 0, Todo.REPORTS, 5);
        assertEquals("Aujourd’hui : 2 demandes d’élèves à examiner, 3 inscriptions à examiner (dont 2 en retard),"
                + " 1 signalement à traiter (dont 1 en retard) et 4 retours de testeurs à lire.",
                ReminderRules.daily(WEBER, admin, overdue).body(), "Retard borné au nombre d’éléments");

        Avis feedback = ReminderRules.daily(WEBER, Map.of(Todo.FEEDBACK, 2));
        assertEquals("Aujourd’hui : 2 avis à traiter.", feedback.body(), "Avis et notes (EVO-091)");
        assertEquals("/espace/avis?onglet=boite", feedback.link());
        assertEquals("Aujourd’hui : 1 avis à traiter.", ReminderRules.daily(WEBER, Map.of(Todo.FEEDBACK, 1)).body());
    }

    @Test
    void lesPaliersNeSeDéclenchentQuUneFois() {
        assertEquals(0, ReminderRules.step(2, ReminderRules.INACTIVE_DAYS));
        assertEquals(3, ReminderRules.step(3, ReminderRules.INACTIVE_DAYS));
        assertEquals(3, ReminderRules.step(6, ReminderRules.INACTIVE_DAYS));
        assertEquals(7, ReminderRules.step(7, ReminderRules.INACTIVE_DAYS));
        assertEquals(14, ReminderRules.step(29, ReminderRules.INACTIVE_DAYS));
        assertEquals(30, ReminderRules.step(400, ReminderRules.INACTIVE_DAYS));
        assertEquals(0, ReminderRules.step(1, ReminderRules.CONTRACT_DAYS));
        assertEquals(5, ReminderRules.step(9, ReminderRules.CONTRACT_DAYS));
    }

    @Test
    void lesRelancesDInactivitéSuiventLesPaliers() {
        Avis three = ReminderRules.inactive(LEA, 3, TODAY_SESSION);
        assertEquals("reminder_inactive", three.kind());
        assertEquals("Trois jours sans avancer dans votre parcours", three.title());
        assertEquals("/espace/seance/" + TODAY_SESSION, three.link(), "Lien : la prochaine séance");
        assertEquals(LEA, three.learnerId());
        assertEquals("Une semaine sans avancer dans votre parcours", ReminderRules.inactive(LEA, 7, null).title());
        assertEquals("/espace/planning", ReminderRules.inactive(LEA, 7, null).link(), "Sans séance due : le planning");
        assertTrue(ReminderRules.inactive(LEA, 14, null).body().contains("pause"), "Proposer la pause");
        assertEquals("Un mois sans avancer dans votre parcours", ReminderRules.inactive(LEA, 30, null).title());
        assertNull(ReminderRules.inactive(LEA, 0, null));
        assertNull(ReminderRules.inactive(LEA, 5, null));
    }

    @Test
    void lÉlèveEstGuidéHorsDesSéances() {
        Avis start = ReminderRules.onboarding(LEA, false);
        assertEquals("reminder_onboarding", start.kind());
        assertEquals("/espace/accueil", start.link());
        assertTrue(start.body().startsWith("Encore quelques étapes"), start.body());
        assertTrue(ReminderRules.onboarding(LEA, true).body().contains("valider"), "Planning à valider");

        Avis resume = ReminderRules.resume(LEA, TUESDAY.plusDays(1));
        assertEquals("reminder_resume", resume.kind());
        assertTrue(resume.body().startsWith("Fin de votre pause le mercredi 16 décembre"), resume.body());

        assertEquals("Message non lu de Mme Weber", ReminderRules.message(LEA, "teacher", "Mme Weber").title());
        assertEquals("Message non lu de votre correcteur", ReminderRules.message(LEA, "reviewer", null).title());
        assertEquals("Message non lu de l’équipe LinguaKarl", ReminderRules.message(LEA, "team", "Admin").title());
        assertEquals("/espace/messages", ReminderRules.message(LEA, "teacher", null).link());

        Avis week = ReminderRules.weekly(LEA, 95, 3, 4);
        assertEquals("reminder_weekly", week.kind());
        assertEquals("Votre semaine : 95 min, 3 séances", week.title());
        assertEquals("La semaine dernière : 95 min de pratique et 3 séances faites. Cette semaine : 4 séances prévues.",
                week.body());
        Avis idle = ReminderRules.weekly(LEA, 0, 0, 1);
        assertEquals("Votre semaine : on repart ?", idle.title());
        assertEquals("Pas de pratique la semaine dernière. Cette semaine : 1 séance prévue.", idle.body());

        Avis contract = ReminderRules.contract(LEA, 1, 2);
        assertEquals("reminder_contract", contract.kind());
        assertEquals("Votre contrat attend votre réponse", contract.title());
        assertEquals("/espace/contrat", contract.link());
        assertEquals("2 propositions de contrat attendent votre réponse", ReminderRules.contract(LEA, 2, 5).title());
    }

    @Test
    void leSoirDeLÉlèveSeLitDansLaRéponseDApprentissage() throws Exception {
        ObjectMapper json = new ObjectMapper();
        var both = json.readTree("""
                {"due": 6, "newAvailable": 0, "reviewedToday": 0, "streakDays": 2, "total": 40,
                 "contractsAwaiting": 1, "contractsWaitingSince": "2026-12-13T10:15:00+01:00"}
                """);
        List<Reminders.Pending> pending = Reminders.evening(LEA, both, TUESDAY);
        assertEquals(List.of("reminder_cards", "reminder_contract"), pending.stream().map(p -> p.avis().kind()).toList());
        assertEquals(ReminderRules.source("contract", LEA.toString(), "2026-12-13", "2"), pending.get(1).source());
        assertTrue(pending.get(1).avis().body().startsWith("Proposée il y a 2 jours"), pending.get(1).avis().body());

        var fresh = json.readTree("""
                {"due": 0, "newAvailable": 0, "reviewedToday": 0, "streakDays": 0, "total": 0,
                 "contractsAwaiting": 1, "contractsWaitingSince": "2026-12-14T18:00:00Z"}
                """);
        assertTrue(Reminders.evening(LEA, fresh, TUESDAY).isEmpty(), "Proposition d’hier : pas encore de rappel");
        assertTrue(Reminders.evening(LEA, json.readTree("{}"), TUESDAY).isEmpty(), "Réponse vide (pas élève)");
        var broken = json.readTree("""
                {"due": 0, "newAvailable": 0, "reviewedToday": 0, "contractsAwaiting": 1, "contractsWaitingSince": "hier"}
                """);
        assertTrue(Reminders.evening(LEA, broken, TUESDAY).isEmpty(), "Date illisible");

        var stake = json.readTree("""
                {"due": 0, "newAvailable": 0, "reviewedToday": 0, "streakDays": 0, "total": 0,
                 "contractsAwaiting": 0, "planStreak": 12, "planToday": "pending"}
                """);
        List<Reminders.Pending> streak = Reminders.evening(LEA, stake, TUESDAY);
        assertEquals(List.of("reminder_streak"), streak.stream().map(p -> p.avis().kind()).toList());
        assertEquals("Votre série de 12 jours est en jeu", streak.get(0).avis().title());
        assertEquals(ReminderRules.source("streak", LEA.toString(), TUESDAY.toString()), streak.get(0).source());
    }

    @Test
    void laSérieEnJeuSeulementSiLaSéanceDuJourAttend() {
        assertNull(ReminderRules.streak(LEA, 2, "pending"), "Moins de 3 jours : pas d'enjeu");
        assertNull(ReminderRules.streak(LEA, 12, "kept"), "Séance du jour faite");
        assertNull(ReminderRules.streak(LEA, 12, "rest"), "Pas de séance aujourd'hui");
        Avis avis = ReminderRules.streak(LEA, 3, "pending");
        assertEquals("/espace", avis.link());
        assertEquals(LEA, avis.learnerId());
    }

    @Test
    void leProfesseurEstPrévenuDesAlertesEtDeSaFiche() {
        UUID learner = TODAY_SESSION;
        Avis alert = ReminderRules.alert(WEBER, learner, "Léa Martin", "3 séances en retard depuis 4 jours");
        assertEquals("reminder_alert", alert.kind());
        assertEquals(WEBER, alert.recipientId());
        assertEquals(learner, alert.learnerId());
        assertEquals("Léa Martin a besoin d’une relance", alert.title());
        assertTrue(alert.body().startsWith("3 séances en retard depuis 4 jours. "), alert.body());
        assertEquals("/espace/eleves/" + learner, alert.link());
        assertEquals("Un de vos élèves a besoin d’une relance", ReminderRules.alert(WEBER, learner, null, null).title());

        Avis bio = ReminderRules.directory(WEBER, List.of("short_bio"));
        assertEquals("reminder_directory", bio.kind());
        assertEquals("/espace/profil", bio.link());
        assertTrue(bio.body().contains(ReminderRules.MIN_BIO + " caractères"), bio.body());
        assertEquals("/espace", ReminderRules.directory(WEBER, List.of("short_bio", "not_onboarded")).link(),
                "L’accueil d’abord");
        assertTrue(ReminderRules.directory(WEBER, List.of("no_language", "too_many_requests")).body().contains("langue"));
        assertNull(ReminderRules.directory(WEBER, List.of()), "Listé");
        assertNull(ReminderRules.directory(WEBER, List.of("not_accepting")), "Son choix");
        assertNull(ReminderRules.directory(WEBER, List.of("short_bio", "hidden")), "Masqué par l’administration");
        assertNull(ReminderRules.directory(WEBER, List.of("too_many_requests")), "Rien à corriger dans la fiche");
    }

    @Test
    void lesRappelsRespectentLeContratDesAvis() {
        List<Avis> all = new ArrayList<>();
        all.add(ReminderRules.session(LEA, 3, TODAY_SESSION, 99, LATE_SESSION));
        all.add(ReminderRules.session(LEA, 0, null, 99, LATE_SESSION));
        all.add(ReminderRules.milestone(LEA, "midterm", TUESDAY.plusDays(2), TUESDAY));
        all.add(ReminderRules.cards(LEA, 999, 20, 0, 365));
        Map<Todo, Integer> everything = new EnumMap<>(Todo.class);
        for (Todo todo : Todo.values()) everything.put(todo, 999);
        all.add(ReminderRules.daily(WEBER, everything));
        all.add(ReminderRules.daily(WEBER, everything, everything));
        for (Todo todo : Todo.values()) all.add(ReminderRules.daily(WEBER, Map.of(todo, 1)));
        for (int step : ReminderRules.INACTIVE_DAYS) all.add(ReminderRules.inactive(LEA, step, TODAY_SESSION));
        all.add(ReminderRules.onboarding(LEA, true));
        all.add(ReminderRules.onboarding(LEA, false));
        all.add(ReminderRules.resume(LEA, TUESDAY.plusDays(1)));
        String longName = "N".repeat(160);
        all.add(ReminderRules.message(LEA, "teacher", longName));
        all.add(ReminderRules.weekly(LEA, 99_999, 999, 999));
        all.add(ReminderRules.contract(LEA, 99, 999));
        all.add(ReminderRules.streak(LEA, 99_999, "pending"));
        all.add(ReminderRules.alert(WEBER, LEA, longName, "x".repeat(400)));
        for (String reason : ReminderRules.DIRECTORY_FIXABLE) all.add(ReminderRules.directory(WEBER, List.of(reason)));
        for (Avis avis : all) {
            assertTrue(KIND.matcher(avis.kind()).matches(), avis.kind());
            assertEquals(ReminderRules.CATEGORY, avis.kind().split("_")[0]);
            assertTrue(ExchangeRules.AVIS_KINDS.contains(ReminderRules.CATEGORY), "Catégorie masquable");
            assertTrue(LINK.matcher(avis.link()).matches(), avis.link());
            assertTrue(avis.title().length() <= 120, avis.title());
            assertTrue(avis.body().length() <= 300, avis.body());
        }
    }

    @Test
    void lIdentifiantDeSourceÉviteLesDoublons() {
        assertEquals(ReminderRules.source("session", LEA.toString(), "2026-12-15"),
                ReminderRules.source("session", LEA.toString(), "2026-12-15"));
        assertNotEquals(ReminderRules.source("session", LEA.toString(), "2026-12-15"),
                ReminderRules.source("session", LEA.toString(), "2026-12-16"));
        assertNotEquals(ReminderRules.source("cards", LEA.toString(), "2026-12-15"),
                ReminderRules.source("session", LEA.toString(), "2026-12-15"));
    }
}
