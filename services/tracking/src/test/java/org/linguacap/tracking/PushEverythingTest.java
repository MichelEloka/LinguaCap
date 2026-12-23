package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.PushRules.Grouped;
import org.linguacap.tracking.PushRules.Item;
import org.linguacap.tracking.PushRules.Todo;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * EVO-138 : tout ce qui s'affiche dans l'appli part aussi sur l'appareil hors connexion. Messages des groupes (rafale de
 * messages, lien du groupe), début d'un quiz en direct (gardé 30 minutes), catégories masquées, contrats à décider,
 * demandes pour rejoindre une école, exercices et Ciné-club proposés, et « À traiter » suivis (comptes de la cloche :
 * chaque hausse annoncée une fois, rien de ce qui attendait déjà).
 */
class PushEverythingTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2027-01-05T10:00:00Z");
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID TEACHER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID SCHOOL = UUID.fromString("22222222-3333-4444-8555-666666666666");

    private static Event event(String type, UUID learner, JsonNode data) {
        return new Event(UUID.randomUUID(), type, NOW, learner, data);
    }

    @Test
    void lesMessagesDUnGroupeFontUneRafaleDeMessagesQuiOuvreLeGroupe() {
        String link = "/espace/messages?groupe=" + SCHOOL;
        Item first = PushRules.direct(1, "group_message", "Nouveau message dans « Les 3e B »", "Nora a écrit", link);
        Item second = PushRules.direct(2, "group_message", "Nouveau message dans « Les 3e B »", "Léa a écrit", link);
        assertTrue(first.message(), "Un message de groupe compte comme un message");
        assertTrue(first.urgent());
        Grouped grouped = PushRules.group(List.of(first, second), null, NOW);
        assertEquals("2 nouveaux messages", grouped.payload().title());
        assertEquals(link, grouped.payload().link(), "Même groupe : la notification ouvre le groupe");
        Item other = PushRules.direct(3, "group_message", "Nouveau message dans « Club »", "Ana a écrit",
                "/espace/messages?groupe=" + TEACHER);
        assertEquals("/espace/messages", PushRules.group(List.of(first, other), null, NOW).payload().link(),
                "Groupes différents : la messagerie");
        assertTrue(PushRules.direct(4, "peer_message", "Nouveau message de Nora", "", "/espace/ecole?onglet=messages").message());
        assertFalse(PushRules.direct(5, "question", "Réponse à votre question", "", "/espace/questions").message());
    }

    @Test
    void leDebutDUnQuizEnDirectNestGardeQueTrenteMinutes() {
        Item live = PushRules.direct(7, "game_live", "Un quiz commence : Les couleurs", "Classe 3e B : rejoignez la partie maintenant.",
                "/espace/quiz/rejoindre?code=123456");
        assertEquals(PushRules.LIVE_TTL, live.ttl());
        Grouped alone = PushRules.group(List.of(live), null, NOW);
        assertEquals(PushRules.LIVE_TTL, alone.payload().keep());
        assertEquals("/espace/quiz/rejoindre?code=123456", alone.payload().link());
        Item avis = PushRules.notification(UUID.randomUUID(), "contract_proposed", "Contrat", "", "/espace/contrat");
        assertEquals(PushRules.TTL, PushRules.group(List.of(live, avis), null, NOW).payload().keep(),
                "Avec un avis : la garde habituelle de 12 heures");
        assertEquals(PushRules.TTL, new PushRules.Payload("T", "B", "/espace", "lc", true).keep());
    }

    @Test
    void lesCategoriesMasqueesSAppliquentAuxElementsSansAvis() {
        assertTrue(PushRules.muted("game_live", Set.of("game")), "« Jeux et défis » masqué : pas de quiz en direct");
        assertTrue(PushRules.muted("path_recommended", List.of("path", "reminder")));
        assertFalse(PushRules.muted("game_live", Set.of("path")));
        assertFalse(PushRules.muted("todo_corrections", Set.of("grading", "report", "game")), "Les « À traiter » ne se masquent pas");
        assertFalse(PushRules.muted("group_message", Set.of("class", "school")), "Les messages non plus");
        assertFalse(PushRules.muted("game_live", null));
        assertFalse(PushRules.muted(null, Set.of("game")));
    }

    @Test
    void unContratProposeEstAnnonceACeluiQuiDoitDecider() {
        ObjectNode toLearner = JSON.createObjectNode().put("status", "pending_learner").put("proposedBy", "teacher")
                .put("proposerId", TEACHER.toString()).put("actorId", TEACHER.toString());
        List<Todo> learner = PushRules.todo(event("learning.contract_proposed", LEARNER, toLearner),
                new NotificationFeed.Contacts(TEACHER, null), "Léa Martin");
        assertEquals(1, learner.size());
        assertEquals(LEARNER, learner.get(0).recipient());
        assertEquals("todo_contracts", learner.get(0).kind());
        assertEquals("/espace/contrat", learner.get(0).link());

        ObjectNode toTeacher = JSON.createObjectNode().put("status", "pending_teacher").put("proposedBy", "learner")
                .put("proposerId", LEARNER.toString()).put("actorId", LEARNER.toString());
        Todo teacher = PushRules.todo(event("learning.contract_proposed", LEARNER, toTeacher),
                new NotificationFeed.Contacts(TEACHER, null), "Léa Martin").get(0);
        assertEquals(TEACHER, teacher.recipient());
        assertEquals("Contrat proposé par Léa Martin", teacher.title());
        assertEquals("/espace/contrats", teacher.link());

        Todo admins = PushRules.todo(event("learning.contract_proposed", LEARNER, toTeacher), NotificationFeed.Contacts.NONE,
                null).get(0);
        assertTrue(admins.admins(), "Élève sans professeur référent : l’administration");
        assertEquals(LEARNER, admins.exclude(), "Jamais à l’auteur");
        assertEquals("Contrat proposé par votre élève", admins.title());

        ObjectNode handover = toTeacher.deepCopy().put("proposedBy", "system");
        assertTrue(PushRules.todo(event("learning.contract_proposed", LEARNER, handover),
                new NotificationFeed.Contacts(TEACHER, null), null).isEmpty(), "Contrat soumis par le système : son avis suffit");
        ObjectNode accepted = toTeacher.deepCopy().put("status", "accepted");
        assertTrue(PushRules.todo(event("learning.contract_proposed", LEARNER, accepted),
                new NotificationFeed.Contacts(TEACHER, null), null).isEmpty(), "Accepté d’office : rien à décider");
    }

    @Test
    void uneDemandePourRejoindreLEcoleVaAuPrincipal() {
        ObjectNode data = JSON.createObjectNode().put("schoolId", SCHOOL.toString()).put("memberId", LEARNER.toString())
                .put("role", "learner").put("by", LEARNER.toString());
        Todo request = PushRules.todo(event("identity.school_request_created", LEARNER, data), NotificationFeed.Contacts.NONE,
                null).get(0);
        assertEquals(SCHOOL, request.school());
        assertNull(request.recipient());
        assertFalse(request.admins());
        assertEquals(LEARNER, request.exclude());
        assertEquals("Un élève demande à rejoindre votre école", request.title());
        assertEquals("/espace/ecole?onglet=demandes", request.link());
        Todo teacher = PushRules.todo(event("identity.school_request_created", null, data.deepCopy().put("role", "teacher")),
                NotificationFeed.Contacts.NONE, null).get(0);
        assertEquals("Un professeur demande à rejoindre votre école", teacher.title());
    }

    @Test
    void exercicesEtCineClubProposesArriventALEleve() {
        // EVO-146 : un avis dans la cloche (vignette, appareil) au lieu d'une annonce sur l'appareil seulement.
        NotificationFeed.Lookup none = new NotificationFeed.Lookup() {
            @Override
            public String name(UUID id) {
                return null;
            }

            @Override
            public String title(UUID versionId, String activityId) {
                return null;
            }
        };
        ObjectNode practice = JSON.createObjectNode().put("levelCode", "B1").put("activityId", "b1-m3")
                .put("recommendedByRole", "teacher").put("actorId", TEACHER.toString());
        assertTrue(PushRules.todo(event("learning.practice_recommended", LEARNER, practice), NotificationFeed.Contacts.NONE,
                null).isEmpty(), "Plus d’annonce sans avis");
        NotificationFeed.Avis series = NotificationFeed.avis(event("learning.practice_recommended", LEARNER, practice),
                NotificationFeed.Contacts.NONE, none).get(0);
        assertEquals(LEARNER, series.recipientId());
        assertEquals("path_practice_proposed", series.kind(), "Catégorie « Parcours », masquable");
        assertEquals("Votre professeur vous propose une série d’exercices", series.title());
        assertEquals("/espace/exercices/b1", series.link());

        ObjectNode film = JSON.createObjectNode().put("filmId", "das-boot").put("sequenceId", "s1")
                .put("recommendedByRole", "admin");
        NotificationFeed.Avis cine = NotificationFeed.avis(event("learning.film_recommended", LEARNER, film),
                NotificationFeed.Contacts.NONE, none).get(0);
        assertEquals("path_film_proposed", cine.kind());
        assertEquals("L’équipe LinguaKlar vous propose une séquence du Ciné-club", cine.title());
        assertEquals("/espace/cine/das-boot/s1", cine.link());
        ObjectNode odd = film.deepCopy().put("filmId", "../x?");
        assertEquals("/espace/bibliotheque?vue=cine", NotificationFeed.avis(event("learning.film_recommended", LEARNER, odd),
                NotificationFeed.Contacts.NONE, none).get(0).link());

        ObjectNode self = practice.deepCopy().put("actorId", LEARNER.toString());
        assertTrue(NotificationFeed.avis(event("learning.practice_recommended", LEARNER, self), NotificationFeed.Contacts.NONE,
                none).isEmpty(), "Jamais à l’auteur");
    }

    @Test
    void lesAnnoncesDEVO135Restent() {
        assertTrue(PushRules.todo(event("identity.signup_verified", null, JSON.createObjectNode()), NotificationFeed.Contacts.NONE,
                null).get(0).admins());
        assertTrue(PushRules.todo(event("learning.plan_validated", LEARNER, JSON.createObjectNode()),
                NotificationFeed.Contacts.NONE, null).isEmpty());
        assertTrue(PushRules.todo(null, NotificationFeed.Contacts.NONE, null).isEmpty());
    }

    @Test
    void lesComptesSuivisViennentDesMemesSourcesQueLaCloche() {
        ObjectNode corrections = JSON.createObjectNode().put("copies", 2).put("missions", 1).put("oral", 0).put("certification", 3);
        ObjectNode accounts = JSON.createObjectNode().put("signupsToReview", 4).put("deletionsWaiting", 1).put("minorsDue", 0)
                .put("identityChecks", 2).put("teacherApplications", 1);
        Map<String, Integer> counts = PushRules.watched(corrections, accounts, 5, 6, 7, 1);
        assertEquals(3, counts.get("corrections"));
        assertEquals(3, counts.get("certification_grading"));
        assertEquals(1, counts.get("deletions"));
        assertEquals(0, counts.get("minors"));
        assertEquals(2, counts.get("identity_checks"));
        assertFalse(counts.containsKey("language_certificates"), "Champ absent : pas le droit « certificates.verify »");
        assertEquals(1, counts.get("teacher_applications"));
        assertEquals(5, counts.get("reports"));
        assertEquals(6, counts.get("tests"));
        assertEquals(7, counts.get("feedback"));
        assertEquals(1, counts.get("feedback_low"));
        assertFalse(counts.containsKey("signups"), "Les inscriptions ont leur propre annonce (événement)");
        assertTrue(PushRules.WATCHED.containsAll(counts.keySet()));

        ObjectNode teacher = JSON.createObjectNode().put("copies", 1).put("missions", -1).put("oral", 0);
        Map<String, Integer> partial = PushRules.watched(teacher, null, null, null, null, null);
        assertTrue(partial.isEmpty(), "Compte illisible : laissé de côté, jamais 0");
        assertTrue(PushRules.watched(null, JSON.createObjectNode(), null, null, null, null).isEmpty());

        // EVO-160 : mots signalés à relire (Apprentissage, droit « Quiz LinguaKlar » : champ absent sans lui).
        assertEquals(4, PushRules.watched(null, null, null, null, null, null,
                PushRules.wordReports(JSON.createObjectNode().put("contractsToDecide", 0).put("wordReports", 4)))
                .get("word_reports"));
        assertNull(PushRules.wordReports(JSON.createObjectNode().put("contractsToDecide", 2)), "pas le droit");
        assertNull(PushRules.wordReports(null), "Apprentissage indisponible");
        assertFalse(PushRules.watched(null, null, null, null, null, null, null).containsKey("word_reports"));
        Todo words = PushRules.attention(TEACHER, "word_reports", 3);
        assertEquals("todo_word_reports", words.kind());
        assertEquals("3 nouveaux mots signalés à relire", words.title());
        assertEquals("/espace/quiz-linguaklar/lexique?onglet=signalements", words.link());
        assertEquals("Nouveau mot signalé à relire", PushRules.attention(TEACHER, "word_reports", 1).title());
    }

    @Test
    void chaqueHausseEstAnnonceeUneFoisEtRienDeCeQuiAttendaitDeja() {
        Map<String, Integer> current = new LinkedHashMap<>(Map.of("corrections", 3, "reports", 1, "identity_checks", 2));
        assertTrue(PushRules.added(null, current).isEmpty(), "Premier relevé : point de départ, rien d’annoncé");
        Map<String, Integer> previous = Map.of("corrections", 1, "reports", 2);
        Map<String, Integer> added = PushRules.added(previous, current);
        assertEquals(Map.of("corrections", 2), added, "Hausse annoncée ; baisse et genre nouveau (droit reçu) : rien");
        assertTrue(PushRules.added(current, current).isEmpty());
    }

    @Test
    void lAnnonceDitCeQuiAttendEtOuvreLeBonEcran() {
        Todo one = PushRules.attention(TEACHER, "corrections", 1);
        assertEquals("todo_corrections", one.kind());
        assertEquals("Nouvelle remise à corriger", one.title());
        assertEquals("/espace/corrections", one.link());
        assertEquals(TEACHER, one.recipient());
        assertEquals("3 pièces d’identité à vérifier", PushRules.attention(TEACHER, "identity_checks", 3).title());
        assertEquals("/espace/utilisateurs?onglet=identites", PushRules.attention(TEACHER, "identity_checks", 3).link());
        assertEquals("/espace/corrections?onglet=certification", PushRules.attention(TEACHER, "certification_grading", 1).link());
        assertEquals("/espace/avis?onglet=contenus", PushRules.attention(TEACHER, "feedback_low", 2).link());
        for (String kind : PushRules.WATCHED) {
            Todo todo = PushRules.attention(TEACHER, kind, 2);
            assertTrue(todo.link().startsWith("/espace"), kind);
            assertTrue(todo.kind().matches("^[a-z_]{1,40}$"), kind);
            assertTrue(todo.title().length() <= 120, kind);
            assertFalse(PushRules.muted(todo.kind(), List.of("planning", "path", "contract", "grading", "assignment", "report",
                    "follow", "directory", "reminder", "feedback", "school", "class", "game")), kind + " jamais masqué");
        }
        assertNull(PushRules.attention(TEACHER, "inconnu", 1));
        assertNull(PushRules.attention(TEACHER, "reports", 0));
        assertNull(PushRules.attention(null, "reports", 1));
    }

    @Test
    void lesComptesSeGardentEnJson() {
        Map<String, Integer> counts = new LinkedHashMap<>(Map.of("corrections", 2));
        assertEquals(counts, AttentionWatch.parse(AttentionWatch.json(counts)));
        assertTrue(AttentionWatch.parse("pas du json").isEmpty());
        assertTrue(AttentionWatch.parse(null).isEmpty());
    }
}
