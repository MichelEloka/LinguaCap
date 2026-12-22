package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.ExchangeDirectory.FollowLink;
import org.linguacap.tracking.FollowerResource.FollowerView;
import org.linguacap.tracking.FollowerStore.Facts;
import org.linguacap.tracking.FollowerStore.Goal;
import org.linguacap.tracking.FollowerStore.MilestoneRow;

class FollowerRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID FOLLOWER = UUID.fromString("51111111-2222-4333-8444-555555555555");
    /** Mercredi 9 décembre 2026, 11 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-09T10:00:00Z");

    /** Seuls champs servis au suiveur (contrat 1.16.0, FollowerView) ; « [] » : élément d'une liste. */
    private static final Set<String> WHITELIST = Set.of(
            "learner", "learner.id", "learner.displayName", "learner.photoUrl", "learner.languageId",
            "objective", "objective.startLevel", "objective.targetLevel", "objective.targetDate",
            "objective.targetCertificate", "objective.targetCertificate.name", "objective.targetCertificate.issuer",
            "objective.targetCertificate.format", "objective.targetCertificate.levelCode", "objective.examDate",
            "level", "level.code", "level.title", "level.progressPercent", "level.status",
            "week", "week.minutes", "week.sessionsDone", "week.sessionsPlanned", "week.days", "week.days[].date",
            "week.days[].minutes", "weeks", "weeks[].weekStart", "weeks[].minutes", "lateSessions", "nextDueDate",
            "competences", "competences[].competence", "competences[].percent",
            "mockExams", "mockExams.count", "mockExams.last", "mockExams.last.family", "mockExams.last.levelCode",
            "mockExams.last.sections", "mockExams.last.sections[].section", "mockExams.last.sections[].percent",
            "milestones", "milestones[].kind", "milestones[].date", "milestones[].label",
            "teacher", "teacher.displayName", "teacher.certificatePending",
            "thread", "thread.unread", "thread.lastMessageAt",
            "freshness", "freshness.syncedAt", "streak", "streak.current", "streak.best",
            // EVO-137 : rencontres en ligne, pour le suiveur d'un élève de moins de 15 ans seulement (null sinon).
            "meetings");

    private static JsonNode json(String text) {
        try {
            return JSON.readTree(text.replace('\'', '"'));
        } catch (java.io.IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private static FollowLink link() {
        return new FollowLink(UUID.randomUUID(), LEARNER, FOLLOWER, "active", "parent", false, "2026-11-01T10:00:00Z", null,
                "Léa Martin", "https://cdn.example/lea.png", "de", "Claire Martin", null);
    }

    /** Synthèse d'Apprentissage chargée de champs qui ne doivent jamais passer (contrat, notes, adresse…). */
    private static JsonNode summary() {
        return json("""
                {'languageId':'de','startLevel':'A2','targetLevel':'B2','targetDate':'2027-06-30',
                 'targetCertificate':{'name':'Goethe-Zertifikat B2','issuer':'Goethe-Institut','format':'goethe',
                   'levelCode':'B2','retired':false,'catalogueId':'x-1','price':'250 €'},
                 'currentLevel':'B1','activitiesDone':12,'activitiesPlanned':48,'status':'active',
                 'streakDays':5,'bestStreak':12,
                 'contract':{'weeklyMinutes':180,'notes':'Note privée du professeur'},'email':'lea@example.org',
                 'teacherNotes':'Ne pas montrer','answers':[{'q':'1','a':'Hallo'}]}
                """);
    }

    private static Facts facts() {
        List<OffsetDateTime> activity = new ArrayList<>();
        // Mardi 8 décembre, 18 h à Paris : 10 minutes ; lundi 1er décembre : 8 minutes ; puis une pause de 2 h.
        for (int minute = 0; minute <= 10; minute += 5) activity.add(OffsetDateTime.parse("2026-12-08T17:00:00Z").plusMinutes(minute));
        activity.add(OffsetDateTime.parse("2026-12-01T08:00:00Z"));
        activity.add(OffsetDateTime.parse("2026-12-01T08:08:00Z"));
        activity.add(OffsetDateTime.parse("2026-12-01T10:08:00Z"));
        JsonNode results = json("""
                {'midterm':{'attemptId':'a','percent':71,'decision':'validated','gradedAt':'2026-11-20T10:00:00Z',
                  'scores':{'reading':{'points':7,'max':10,'percent':70},'listening':{'points':8,'max':10,'percent':80}},
                  'answers':[{'q':'1','a':'secret'}]},
                 'final':{'attemptId':'b','percent':90,'decision':'validated','gradedAt':'2026-12-02T10:00:00Z',
                  'scores':{'reading':{'points':9,'max':10,'percent':90},'writing':{'points':3,'max':4,'percent':75},
                            'Bad Key':{'points':1,'max':1}}}}
                """);
        JsonNode mock = json("""
                {'attemptId':'m','learnerId':'x','levelCode':'B1','family':'goethe','subjectKey':'b1-goethe-2',
                 'sections':[{'section':'lesen','percent':64,'answers':['x']},{'section':'hoeren','percent':81},
                             {'section':'inconnue','percent':10},{'section':'schreiben'}],'text':'Ma production'}
                """);
        List<MilestoneRow> milestones = List.of(
                new MilestoneRow("learning.path_started", OffsetDateTime.parse("2026-09-01T08:00:00Z"), json("{}"), null),
                new MilestoneRow("learning.path_step_activated", OffsetDateTime.parse("2026-12-03T08:00:00Z"),
                        json("{'levelCode':'B1','trackVersionId':'t'}"), null),
                new MilestoneRow("assessment.attempt_graded", OffsetDateTime.parse("2026-12-02T23:30:00Z"),
                        json("{'decision':'validated','kind':'final','scores':{}}"), "A2"),
                new MilestoneRow("assessment.mock_submitted", OffsetDateTime.parse("2026-12-05T09:00:00Z"),
                        json("{'family':'telc','levelCode':'B1','sections':[]}"), null));
        Goal goal = new Goal(UUID.randomUUID(), "B1", "active", 20, 5, 2, OffsetDateTime.parse("2026-12-10T23:30:00Z"));
        return new Facts(goal, activity, 3, 1, List.of(results), 2, mock, milestones, true, "M. Weber", 1,
                OffsetDateTime.parse("2026-12-08T18:00:00Z"), OffsetDateTime.parse("2026-12-09T09:55:00Z"));
    }

    private static void collect(JsonNode node, String path, Set<String> keys) {
        if (node.isObject()) {
            node.fields().forEachRemaining(entry -> {
                String key = path.isEmpty() ? entry.getKey() : path + "." + entry.getKey();
                keys.add(key);
                collect(entry.getValue(), key, keys);
            });
        } else if (node.isArray()) {
            for (JsonNode item : node) collect(item, path + "[]", keys);
        }
    }

    @Test
    void aucunChampHorsDeLaListeBlanche() {
        FollowerView view = FollowerRules.view(link(), summary(), facts(), NOW);
        Set<String> keys = new TreeSet<>();
        collect(JSON.valueToTree(view), "", keys);
        Set<String> extra = new TreeSet<>(keys);
        extra.removeAll(WHITELIST);
        assertTrue(extra.isEmpty(), "Champs hors liste blanche : " + extra);
        String served = JSON.valueToTree(view).toString();
        for (String secret : List.of("Note privée", "lea@example.org", "Ne pas montrer", "secret", "Ma production",
                "b1-goethe-2", "250 €", "catalogueId", "retired", "Claire", "parent")) {
            assertFalse(served.contains(secret), "Jamais servi : " + secret);
        }
    }

    @Test
    void laSynthèseRecopieLObjectifLeNiveauEtLaSemaine() {
        FollowerView view = FollowerRules.view(link(), summary(), facts(), NOW);
        assertEquals("Léa Martin", view.learner().displayName());
        assertEquals("de", view.learner().languageId());
        assertEquals("B2", view.objective().targetLevel());
        assertEquals("2027-06-30", view.objective().targetDate());
        assertEquals("Goethe-Zertifikat B2", view.objective().targetCertificate().name());
        assertEquals("goethe", view.objective().targetCertificate().format());
        assertNull(view.objective().examDate(), "Date de session non servie par Apprentissage");
        assertEquals("B1", view.level().code());
        assertEquals("B1 · Seuil", view.level().title());
        assertEquals(25, view.level().progressPercent(), "12 activités sur 48");
        assertEquals("late", view.level().status(), "Niveau actif avec 2 séances en retard");
        assertEquals(2, view.lateSessions());
        assertEquals("2026-12-11", view.nextDueDate(), "Échéance du jeudi 23 h 30 UTC : vendredi à Paris");
        assertEquals(10, view.week().minutes(), "Semaine du lundi 7 décembre (Paris)");
        assertEquals(1, view.week().sessionsDone());
        assertEquals(3, view.week().sessionsPlanned());
        assertEquals(7, view.week().days().size());
        assertEquals("2026-12-03", view.week().days().get(0).date());
        assertEquals("2026-12-09", view.week().days().get(6).date());
        assertEquals(10, view.week().days().get(5).minutes());
        assertEquals(4, view.weeks().size());
        assertEquals("2026-11-09", view.weeks().get(0).weekStart(), "La plus ancienne d’abord");
        assertEquals("2026-11-30", view.weeks().get(3).weekStart());
        assertEquals(8, view.weeks().get(3).minutes(), "Une pause de plus de dix minutes ne compte pas");
        assertEquals("M. Weber", view.teacher().displayName());
        assertEquals(false, view.teacher().certificatePending());
        // EVO-142 : professeur sans titre, mention « Professeur en attente de certificat » pour le suiveur aussi.
        FollowLink pending = ExchangeDirectory.link(json("{'linkId':'" + UUID.randomUUID() + "','learnerId':'" + LEARNER
                + "','followerId':'" + FOLLOWER + "','status':'active','teacherCertificatePending':true}"), null, null);
        assertEquals(true, FollowerRules.view(pending, summary(), facts(), NOW).teacher().certificatePending());
        assertEquals(false, ExchangeDirectory.link(json("{'linkId':'" + UUID.randomUUID() + "','learnerId':'" + LEARNER
                + "','followerId':'" + FOLLOWER + "','status':'active'}"), null, null).teacherCertificatePending(),
                "Identités pas encore déployé : pas de mention");
        assertEquals(1, view.thread().unread());
        assertEquals("2026-12-08T18:00:00Z", view.thread().lastMessageAt());
        assertEquals("2026-12-09T09:55:00Z", view.freshness().syncedAt());
        assertEquals(5, view.streak().current(), "Série de jours prévus tenus (EVO-066)");
        assertEquals(12, view.streak().best());
    }

    @Test
    void compétencesExamensBlancsEtJalonsSansContenu() {
        FollowerView view = FollowerRules.view(link(), summary(), facts(), NOW);
        assertEquals(2, view.competences().size(), "Résultat le plus récent, clés valides seulement");
        assertEquals("reading", view.competences().get(0).competence());
        assertEquals(90, view.competences().get(0).percent());
        assertEquals("writing", view.competences().get(1).competence());
        assertEquals(75, view.competences().get(1).percent());
        assertEquals(2, view.mockExams().count());
        assertEquals("goethe", view.mockExams().last().family());
        assertEquals(2, view.mockExams().last().sections().size(), "Épreuves connues avec un pourcentage seulement");
        assertEquals(64, view.mockExams().last().sections().get(0).percent());
        assertEquals(List.of("mock_exam", "level_started", "level_validated", "path_started"),
                view.milestones().stream().map(FollowerResource.Milestone::kind).toList(), "Le plus récent d’abord");
        assertEquals("Examen blanc telc B1", view.milestones().get(0).label());
        assertEquals("Niveau A2 validé", view.milestones().get(2).label());
        assertEquals("2026-12-03", view.milestones().get(2).date(), "Date du jour à Paris");
    }

    @Test
    void sansApprentissageLaSynthèseSeDégradeSansÉchouer() {
        FollowerView view = FollowerRules.view(link(), null, facts(), NOW);
        assertNull(view.objective());
        assertEquals("B1", view.level().code(), "Niveau tiré de l’objectif de Suivi");
        assertEquals(25, view.level().progressPercent(), "5 séances faites sur 20");
        assertEquals("late", view.level().status());
        assertNull(FollowerRules.objective(json("{'status':'none','startLevel':null,'targetLevel':null,'targetDate':null,"
                + "'targetCertificate':null,'currentLevel':null,'activitiesDone':0,'activitiesPlanned':0}")),
                "Sans parcours : aucun objectif");
        Facts empty = new Facts(null, List.of(), 0, 0, List.of(), 0, null, List.of(), false, null, 0, null, null);
        FollowerView bare = FollowerRules.view(link(), null, empty, NOW);
        assertNull(bare.level());
        assertNull(bare.streak(), "Série inconnue sans Apprentissage");
        assertNull(bare.teacher(), "Élève autonome");
        assertNull(bare.mockExams().last());
        assertNull(bare.nextDueDate());
        assertTrue(bare.competences().isEmpty());
    }

    @Test
    void lÉtatDuNiveauSuitLeParcoursPuisLObjectif() {
        assertEquals("completed", FollowerRules.levelStatus("completed", "active", 3));
        assertEquals("paused", FollowerRules.levelStatus("paused", null, 3));
        assertEquals("paused", FollowerRules.levelStatus("withdrawn", null, 0));
        assertEquals("not_started", FollowerRules.levelStatus("draft", null, 0));
        assertEquals("not_started", FollowerRules.levelStatus("none", null, 0));
        assertEquals("on_track", FollowerRules.levelStatus("active", "active", 0));
        assertEquals("late", FollowerRules.levelStatus("active", "active", 1));
        assertEquals("paused", FollowerRules.levelStatus(null, "paused", 4));
        assertEquals("not_started", FollowerRules.levelStatus(null, "preparing", 0));
        assertEquals("not_started", FollowerRules.levelStatus(null, null, 0));
        for (String status : List.of("completed", "paused", "not_started", "on_track", "late")) {
            assertTrue(FollowerRules.LEVEL_STATUSES.contains(status));
        }
    }

    /** EVO-137 : ligne « Rencontres » pour le suiveur d'un élève de moins de 15 ans seulement, jamais le lien de visio. */
    @Test
    void lesRencontresNeSontServiesQuAuSuiveurDUnEleveDeMoinsDe15Ans() {
        JsonNode withMeetings = json("""
                {'status':'active','startLevel':'A1','targetLevel':'A2','targetDate':'2027-06-30',
                 'meetings':{'held':3,'lastHeldAt':'2026-12-15T17:00:00Z','lastReport':'Points travaillés : le datif.',
                   'lastReportAt':'2026-12-15T17:00:00Z','link':'https://meet.google.com/abc'}}
                """);
        FollowerView minor = FollowerRules.view(link(), withMeetings, facts(), NOW, true);
        assertEquals(3, minor.meetings().held());
        assertEquals("Points travaillés : le datif.", minor.meetings().lastReport());
        assertEquals("2026-12-15T17:00:00Z", minor.meetings().lastHeldAt());
        assertFalse(JSON.valueToTree(minor).toString().contains("meet.google.com"), "Jamais le lien de visio");
        assertNull(FollowerRules.view(link(), withMeetings, facts(), NOW, false).meetings(), "Élève de 15 ans ou plus : rien");
        assertNull(FollowerRules.view(link(), summary(), facts(), NOW, true).meetings(), "Sans rencontre : rien");
    }
}
