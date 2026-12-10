package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.linguacap.common.Outbox;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.NotificationFeed.Lookup;

class NotificationFeedTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID AWA = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID WEBER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");
    private static final UUID REVIEWER = UUID.fromString("31111111-2222-4333-8444-555555555555");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-0000000000a1");
    private static final Contacts ACCOMPANIED = new Contacts(WEBER, null);
    private static final Pattern LINK = Pattern.compile("^/espace(/[A-Za-z0-9._?=&#/-]*)?$");

    private static final Lookup LOOKUP = new Lookup() {
        private final Map<UUID, String> names = Map.of(AWA, "Awa Diallo", WEBER, "Marie Weber");

        @Override
        public String name(UUID id) {
            return names.get(id);
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return VERSION.equals(versionId) && "se-presenter".equals(activityId) ? "Se présenter" : null;
        }
    };

    private static final Lookup UNKNOWN = new Lookup() {
        @Override
        public String name(UUID id) {
            return null;
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }
    };

    private static TrackingSync.Event event(String type, ObjectNode data) {
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-01T09:00:00Z"), AWA, data);
    }

    private static ObjectNode plan(int revision, UUID actor) {
        ObjectNode data = JSON.createObjectNode().put("enrollmentId", UUID.randomUUID().toString()).put("revision", revision);
        if (actor != null) data.put("actorId", actor.toString());
        return data;
    }

    private static void wellFormed(List<Avis> avis) {
        for (Avis item : avis) {
            assertTrue(item.kind().matches("^[a-z_]{3,40}$"), item.kind());
            assertTrue(ExchangeRules.AVIS_KINDS.contains(item.kind().split("_")[0]), "Catégorie connue : " + item.kind());
            assertTrue(item.title().length() <= 120, item.title());
            assertTrue(item.body().length() <= 300, item.body());
            assertTrue(LINK.matcher(item.link()).matches(), item.link());
        }
    }

    @Test
    void unPlanningModifiéParLeProfesseurPrévientLÉlèveEtPasLInverse() {
        List<Avis> byTeacher = NotificationFeed.avis(event("learning.plan_validated", plan(3, WEBER)), ACCOMPANIED, LOOKUP);
        assertEquals(1, byTeacher.size());
        assertEquals(AWA, byTeacher.get(0).recipientId(), "L’élève est prévenu");
        assertEquals("planning_updated", byTeacher.get(0).kind());
        assertEquals("Votre planning a été mis à jour par votre professeur", byTeacher.get(0).title());
        assertEquals("/espace/planning", byTeacher.get(0).link());

        List<Avis> byLearner = NotificationFeed.avis(event("learning.plan_validated", plan(3, AWA)), ACCOMPANIED, LOOKUP);
        assertEquals(1, byLearner.size());
        assertEquals(WEBER, byLearner.get(0).recipientId(), "Le professeur est prévenu, pas l’élève");
        assertEquals("Awa Diallo a modifié son planning", byLearner.get(0).title());
        assertEquals("/espace/eleves/" + AWA, byLearner.get(0).link());
        wellFormed(byTeacher);
        wellFormed(byLearner);
    }

    @Test
    void unPlanningRecalculéParLaDécisionSurUnContratNeCréePasDAvis() {
        ObjectNode afterContract = plan(3, WEBER).put("cause", "contract");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.plan_validated", afterContract), ACCOMPANIED, LOOKUP),
                "L’avis du contrat suffit");
        assertEquals(1, NotificationFeed.avis(event("learning.plan_validated", plan(4, WEBER)), ACCOMPANIED, LOOKUP).size(),
                "Un changement du professeur juste après reste signalé");
    }

    @Test
    void unPlanningRecalculéAprèsUneActionDeLÉquipeSurLeParcoursNeCréePasDAvis() {
        ObjectNode afterAdjustment = plan(3, WEBER).put("cause", "adjustment");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.plan_validated", afterAdjustment), ACCOMPANIED, LOOKUP),
                "L’avis de séance modifiée ou d’ajout suffit");
        assertEquals(1, NotificationFeed.avis(event("learning.plan_validated", plan(4, WEBER).put("cause", "other")),
                ACCOMPANIED, LOOKUP).size(), "Une autre cause reste signalée");
    }

    @Test
    void aucunAvisSansAuteurPourLePremierPlanningOuPourLÉlèveAutonome() {
        assertEquals(List.of(), NotificationFeed.avis(event("learning.plan_validated", plan(3, null)), ACCOMPANIED, LOOKUP),
                "Événement antérieur à 1.14.0 (sans actorId)");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.plan_validated", plan(1, WEBER)), ACCOMPANIED, LOOKUP),
                "Premier planning (révision 1)");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.plan_validated", plan(2, AWA)), Contacts.NONE, LOOKUP),
                "Élève autonome : personne à prévenir");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.plan_validated", plan(2, new UUID(0, 1))), ACCOMPANIED,
                LOOKUP), "Acteur technique");
        List<Avis> byAdmin = NotificationFeed.avis(event("learning.plan_validated", plan(2, ADMIN)), ACCOMPANIED, LOOKUP);
        assertEquals("Votre planning a été mis à jour par l’équipe LinguaCap", byAdmin.get(0).title());
    }

    @Test
    void pauseEtReprisePréviennentLAutrePartieAvecLaDate() {
        ObjectNode resumed = plan(0, AWA).put("resumeDate", "2027-01-01");
        List<Avis> teacher = NotificationFeed.avis(event("learning.goal_resumed", resumed), ACCOMPANIED, LOOKUP);
        assertEquals(WEBER, teacher.get(0).recipientId());
        assertEquals("Awa Diallo reprendra son parcours le 1er janvier 2027", teacher.get(0).title());
        assertEquals("planning_resumed", teacher.get(0).kind());
        List<Avis> paused = NotificationFeed.avis(event("learning.goal_paused", plan(0, WEBER)), ACCOMPANIED, LOOKUP);
        assertEquals(AWA, paused.get(0).recipientId());
        assertEquals("planning_paused", paused.get(0).kind());
        List<Avis> unnamed = NotificationFeed.avis(event("learning.goal_paused", plan(0, AWA)), ACCOMPANIED, UNKNOWN);
        assertEquals("Un de vos élèves a mis son parcours en pause", unnamed.get(0).title());
        assertEquals("14 décembre 2026", NotificationFeed.date(JSON.getNodeFactory().textNode("2026-12-14")));
    }

    @Test
    void unCoursAjoutéParLeProfesseurPrévientLÉlève() {
        ObjectNode data = JSON.createObjectNode().put("actorId", WEBER.toString()).put("sourceVersionId", VERSION.toString())
                .put("activityId", "se-presenter").put("minutes", 25).put("stepLevel", "A2");
        List<Avis> avis = NotificationFeed.avis(event("learning.path_addition_created", data), ACCOMPANIED, LOOKUP);
        assertEquals(1, avis.size());
        assertEquals("Votre professeur a ajouté « Se présenter » à votre parcours", avis.get(0).title());
        assertEquals("Ce cours de 25 min s’ajoute à votre niveau A2.", avis.get(0).body());
        assertEquals("path_course_added", avis.get(0).kind());
        assertEquals(List.of(), NotificationFeed.avis(event("learning.path_addition_removed", data), ACCOMPANIED, LOOKUP));
        wellFormed(avis);
    }

    @Test
    void lAuteurDUnePropositionDeContratApprendLaDécisionDeLAutrePartie() {
        ObjectNode learnerProposal = JSON.createObjectNode().put("proposedBy", "learner").put("decidedBy", WEBER.toString())
                .put("proposerId", AWA.toString());
        List<Avis> accepted = NotificationFeed.avis(event("learning.contract_accepted", learnerProposal), ACCOMPANIED, LOOKUP);
        assertEquals(AWA, accepted.get(0).recipientId());
        assertEquals("contract_accepted", accepted.get(0).kind());
        assertEquals("/espace/contrat", accepted.get(0).link());

        ObjectNode teacherProposal = JSON.createObjectNode().put("proposedBy", "teacher").put("decidedBy", AWA.toString());
        List<Avis> rejected = NotificationFeed.avis(event("learning.contract_rejected", teacherProposal), ACCOMPANIED, LOOKUP);
        assertEquals(WEBER, rejected.get(0).recipientId(), "Sans proposerId : le professeur référent");
        assertEquals("Awa Diallo a refusé votre proposition de contrat", rejected.get(0).title());
        ObjectNode adminProposal = JSON.createObjectNode().put("proposedBy", "admin").put("decidedBy", AWA.toString())
                .put("proposerId", ADMIN.toString());
        assertEquals(ADMIN, NotificationFeed.avis(event("learning.contract_accepted", adminProposal), ACCOMPANIED, LOOKUP)
                .get(0).recipientId());

        ObjectNode own = JSON.createObjectNode().put("proposedBy", "learner").put("decidedBy", AWA.toString());
        assertEquals(List.of(), NotificationFeed.avis(event("learning.contract_accepted", own), Contacts.NONE, LOOKUP),
                "Proposition de l’élève autonome acceptée d’office");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.contract_withdrawn", own), ACCOMPANIED, LOOKUP),
                "Retrait par son auteur");
        wellFormed(accepted);
        wellFormed(rejected);
    }

    @Test
    void uneMissionOuUneCopieCorrigéeParUnHumainPrévientLÉlève() {
        ObjectNode mission = JSON.createObjectNode().put("trackVersionId", VERSION.toString()).put("activityId", "se-presenter")
                .put("decision", "validated").put("reviewedAt", "2026-12-01T09:00:00Z").put("score", 16).put("maxScore", 20)
                .putNull("sessionId");
        List<Avis> avis = NotificationFeed.avis(event("assessment.mission_reviewed", mission), ACCOMPANIED, LOOKUP);
        assertEquals("Votre mission « Se présenter » a été corrigée", avis.get(0).title());
        assertTrue(avis.get(0).body().startsWith("Mission validée · 16/20"));
        assertEquals("/espace/bibliotheque/" + VERSION + "/se-presenter", avis.get(0).link());
        assertEquals("grading_mission", avis.get(0).kind());
        assertEquals(List.of(), NotificationFeed.avis(event("assessment.mission_submitted", mission), ACCOMPANIED, LOOKUP));

        UUID enrollment = UUID.randomUUID();
        ObjectNode graded = JSON.createObjectNode().put("enrollmentId", enrollment.toString()).put("kind", "final")
                .put("percent", 72).put("wasPending", true);
        List<Avis> exam = NotificationFeed.avis(event("assessment.attempt_graded", graded), ACCOMPANIED, LOOKUP);
        assertEquals("Votre examen blanc a été corrigé", exam.get(0).title());
        assertEquals("/espace/evaluation/" + enrollment + "/final", exam.get(0).link());
        assertEquals(List.of(), NotificationFeed.avis(event("assessment.attempt_graded", graded.deepCopy().put("wasPending", false)),
                ACCOMPANIED, LOOKUP), "Correction automatique à la remise : l’élève voit déjà son résultat");
        List<Avis> passage = NotificationFeed.avis(event("assessment.attempt_graded", graded.deepCopy().put("rule", "passage")),
                ACCOMPANIED, LOOKUP);
        assertEquals("Votre examen de passage a été corrigé", passage.get(0).title());
        assertEquals("Consultez le résultat de chaque épreuve.", passage.get(0).body());
        wellFormed(avis);
        wellFormed(exam);
        wellFormed(passage);
    }

    @Test
    void unNouveauTitulairePrévientLÉlèveEtLeTitulaire() {
        ObjectNode teacher = JSON.createObjectNode().put("teacherId", WEBER.toString()).putNull("previousTeacherId");
        List<Avis> avis = NotificationFeed.avis(event("identity.teacher_assigned", teacher), Contacts.NONE, LOOKUP);
        assertEquals(2, avis.size());
        assertEquals("Marie Weber vous accompagne désormais", avis.get(0).title());
        assertEquals(AWA, avis.get(0).recipientId());
        assertEquals("Nouvel élève : Awa Diallo", avis.get(1).title());
        assertEquals(WEBER, avis.get(1).recipientId());
        ObjectNode reviewer = JSON.createObjectNode().put("reviewerId", REVIEWER.toString());
        List<Avis> review = NotificationFeed.avis(event("identity.reviewer_assigned", reviewer), Contacts.NONE, UNKNOWN);
        assertEquals("Un correcteur suit désormais vos productions", review.get(0).title());
        assertEquals(REVIEWER, review.get(1).recipientId());
        assertEquals(List.of(), NotificationFeed.avis(event("identity.teacher_assigned",
                JSON.createObjectNode().putNull("teacherId")), ACCOMPANIED, LOOKUP), "Professeur retiré : aucun avis");
        wellFormed(avis);
        wellFormed(review);
    }

    // --- EVO-014 : séance modifiée, ressource ajoutée, cours proposé ; EVO-016 : inscription validée ---------------

    private static ObjectNode adjusted(String kind, UUID actor) {
        ObjectNode data = JSON.createObjectNode().put("pathId", UUID.randomUUID().toString()).put("kind", kind)
                .put("date", "2026-12-14").put("activityId", "se-presenter");
        data.putArray("adjustmentIds").add(UUID.randomUUID().toString());
        if (actor != null) data.put("actorId", actor.toString());
        return data;
    }

    @Test
    void uneSéanceModifiéeParLÉquipePrévientLÉlèveSansCiterLaNote() {
        List<Avis> note = NotificationFeed.avis(event("learning.path_adjusted", adjusted("note", WEBER)), ACCOMPANIED, LOOKUP);
        assertEquals(1, note.size());
        assertEquals(AWA, note.get(0).recipientId());
        assertEquals("planning_session", note.get(0).kind());
        assertEquals("Votre professeur a ajouté une note à votre séance du 14 décembre 2026", note.get(0).title());
        assertEquals("/espace/planning", note.get(0).link());
        ObjectNode move = adjusted("move_session", ADMIN).put("toDate", "2026-12-16");
        List<Avis> moved = NotificationFeed.avis(event("learning.path_adjusted", move), ACCOMPANIED, LOOKUP);
        assertEquals("L’équipe LinguaCap a déplacé votre séance du 14 décembre 2026 au 16 décembre 2026",
                moved.get(0).title());
        assertEquals("Votre professeur a retiré une activité de votre séance du 14 décembre 2026",
                NotificationFeed.avis(event("learning.path_adjusted", adjusted("skip", WEBER)), ACCOMPANIED, LOOKUP)
                        .get(0).title());
        assertEquals(List.of(), NotificationFeed.avis(event("learning.path_adjusted", adjusted("note", AWA)),
                ACCOMPANIED, LOOKUP), "Jamais d’avis à l’auteur");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.path_adjusted", adjusted("note", null)),
                ACCOMPANIED, LOOKUP), "Sans auteur : aucun avis");
        wellFormed(note);
        wellFormed(moved);
    }

    @Test
    void uneRessourceOuUnCoursPlacéDansUneSéancePrévientLÉlève() {
        ObjectNode resource = JSON.createObjectNode().put("actorId", WEBER.toString()).put("resource", true)
                .put("resourceId", UUID.randomUUID().toString()).put("placement", "before").put("minutes", 15)
                .put("stepLevel", "A1").put("beforeActivityId", "se-presenter");
        List<Avis> avis = NotificationFeed.avis(event("learning.path_addition_created", resource), ACCOMPANIED, LOOKUP);
        assertEquals("Votre professeur a ajouté une ressource à une de vos séances", avis.get(0).title());
        assertEquals("Cette ressource de 15 min est placée au début de cette séance.", avis.get(0).body());
        assertEquals("path_course_added", avis.get(0).kind());
        ObjectNode course = JSON.createObjectNode().put("actorId", ADMIN.toString()).put("resource", false)
                .put("sourceVersionId", VERSION.toString()).put("activityId", "se-presenter").put("placement", "before")
                .put("minutes", 25);
        assertEquals("L’équipe LinguaCap a ajouté « Se présenter » à une de vos séances",
                NotificationFeed.avis(event("learning.path_addition_created", course), ACCOMPANIED, LOOKUP).get(0).title());
        wellFormed(avis);
    }

    @Test
    void unCoursProposéHorsPlanningPrévientLÉlève() {
        ObjectNode data = JSON.createObjectNode().put("recommendationId", UUID.randomUUID().toString()).put("levelCode", "A1")
                .put("targetKind", "activity").put("title", "Se  présenter").put("actorId", WEBER.toString());
        List<Avis> avis = NotificationFeed.avis(event("learning.course_recommended", data), ACCOMPANIED, LOOKUP);
        assertEquals(1, avis.size());
        assertEquals("path_proposed", avis.get(0).kind());
        assertEquals("Votre professeur vous propose « Se présenter »", avis.get(0).title());
        assertEquals("/espace", avis.get(0).link());
        ObjectNode untitled = data.deepCopy().put("targetKind", "resource");
        untitled.remove("title");
        assertEquals("Votre professeur vous propose une ressource",
                NotificationFeed.avis(event("learning.course_recommended", untitled), ACCOMPANIED, LOOKUP).get(0).title());
        assertEquals(List.of(), NotificationFeed.avis(event("learning.course_recommended",
                data.deepCopy().put("actorId", AWA.toString())), ACCOMPANIED, LOOKUP));
        wellFormed(avis);
    }

    @Test
    void uneInscriptionValidéeAvecUnProfesseurPrévientLÉlèveEtLeProfesseur() {
        ObjectNode signup = JSON.createObjectNode().put("role", "learner").put("teacherId", WEBER.toString())
                .put("source", "signup").put("by", ADMIN.toString());
        List<Avis> avis = NotificationFeed.avis(event("identity.account_activated", signup), Contacts.NONE, LOOKUP);
        assertEquals(2, avis.size());
        assertEquals(AWA, avis.get(0).recipientId());
        assertEquals(WEBER, avis.get(1).recipientId());
        assertEquals("assignment_teacher", avis.get(0).kind());
        assertEquals(List.of(), NotificationFeed.avis(event("identity.account_activated",
                signup.deepCopy().put("source", "invitation")), Contacts.NONE, LOOKUP), "Invitation : rien de nouveau");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.account_activated",
                signup.deepCopy().putNull("teacherId")), Contacts.NONE, LOOKUP), "Élève autonome");
        wellFormed(avis);
    }

    @Test
    void unAvisNestJamaisAdresséÀLAuteurDeLAction() {
        ObjectNode teacher = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("actorId", WEBER.toString());
        List<Avis> avis = NotificationFeed.avis(event("identity.teacher_assigned", teacher), Contacts.NONE, LOOKUP);
        assertEquals(1, avis.size());
        assertEquals(AWA, avis.get(0).recipientId());
    }

    @Test
    void lesActeursEtLesDatesIllisiblesSontIgnorés() throws Exception {
        assertNull(NotificationFeed.actor(JSON.readTree("{\"actorId\":\"pas-un-uuid\"}")));
        assertNull(NotificationFeed.actor(JSON.readTree("{\"actorId\":42}")));
        assertNull(NotificationFeed.date(JSON.getNodeFactory().textNode("bientôt")));
        JsonNode envelope = JSON.readTree("""
                {"eventId":"0b1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b","type":"learning.goal_paused",
                 "occurredAt":"2026-12-01T09:00:00.123456Z","learnerId":"7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b","data":{}}
                """);
        assertEquals(AWA, NotificationFeed.event(envelope).learnerId());
    }

    @Test
    void lImportDemandeDesLotsDe200AvecSonPropreCurseur() {
        assertEquals("/v1/internal/learning/events?cursor=1042:97&after=97&limit=200",
                NotificationFeed.pagePath("/v1/internal/learning/events", new Outbox.Cursor(1042, 97), NotificationFeed.PAGE));
    }
}
