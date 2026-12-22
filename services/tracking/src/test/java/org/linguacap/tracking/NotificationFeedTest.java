package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
        assertEquals("Votre planning a été mis à jour par l’équipe LinguaKlar", byAdmin.get(0).title());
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
        // EVO-146 : le retrait prévient aussi l'élève.
        List<Avis> removed = NotificationFeed.avis(event("learning.path_addition_removed", data), ACCOMPANIED, LOOKUP);
        assertEquals(1, removed.size());
        assertEquals("path_course_removed", removed.get(0).kind());
        assertEquals("Votre professeur a retiré un cours de votre parcours", removed.get(0).title());
        wellFormed(avis);
        wellFormed(removed);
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

    @Test
    void laFinDeLAccompagnementPrévientLAutrePersonne() {
        // L'élève quitte son professeur : seul le professeur est prévenu (l'élève est l'auteur).
        ObjectNode left = JSON.createObjectNode().putNull("teacherId").put("previousTeacherId", WEBER.toString())
                .put("source", "learner_left").put("by", AWA.toString());
        List<Avis> byLearner = NotificationFeed.avis(event("identity.teacher_assigned", left), Contacts.NONE, LOOKUP);
        assertEquals(1, byLearner.size());
        assertEquals(WEBER, byLearner.get(0).recipientId());
        assertEquals("Awa Diallo a quitté votre accompagnement", byLearner.get(0).title());
        // Le professeur laisse l'élève : seul l'élève est prévenu, invité à choisir un autre professeur.
        ObjectNode released = JSON.createObjectNode().putNull("teacherId").put("previousTeacherId", WEBER.toString())
                .put("source", "teacher_left").put("by", WEBER.toString());
        List<Avis> byTeacher = NotificationFeed.avis(event("identity.teacher_assigned", released), Contacts.NONE, LOOKUP);
        assertEquals(1, byTeacher.size());
        assertEquals(AWA, byTeacher.get(0).recipientId());
        assertEquals("Marie Weber ne vous accompagne plus", byTeacher.get(0).title());
        assertEquals("/espace/professeurs", byTeacher.get(0).link());
        // Retour à l'autonomie par l'administration : toujours sans avis.
        ObjectNode admin = JSON.createObjectNode().putNull("teacherId").put("previousTeacherId", WEBER.toString())
                .put("source", "admin");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.teacher_assigned", admin), Contacts.NONE, LOOKUP));
        wellFormed(byLearner);
        wellFormed(byTeacher);
    }

    @Test
    void lesAvisSurLeProfesseurPréviennentLÉlèveSolliciteEtLeProfesseurNoté() {
        // Demande d'avis du professeur : l'élève est invité à noter, depuis son contrat.
        ObjectNode asked = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("actorId", WEBER.toString());
        List<Avis> request = NotificationFeed.avis(event("identity.review_requested", asked), Contacts.NONE, LOOKUP);
        assertEquals(1, request.size());
        assertEquals(AWA, request.get(0).recipientId());
        assertEquals("directory_review_requested", request.get(0).kind());
        assertEquals("Marie Weber aimerait votre avis", request.get(0).title());
        assertEquals("/espace/contrat?avis=1", request.get(0).link());
        // Avis donné, puis modifié : le professeur est prévenu, sans la note ni le commentaire.
        ObjectNode given = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("rating", 4).put("created", true)
                .put("actorId", AWA.toString());
        List<Avis> received = NotificationFeed.avis(event("identity.teacher_reviewed", given), Contacts.NONE, LOOKUP);
        assertEquals(1, received.size());
        assertEquals(WEBER, received.get(0).recipientId());
        assertEquals("directory_review_received", received.get(0).kind());
        assertEquals("Awa Diallo vous a donné son avis", received.get(0).title());
        assertFalse(received.get(0).body().contains("4"), "La note n’est pas dans l’avis");
        given.put("created", false);
        assertEquals("Awa Diallo a modifié son avis", NotificationFeed.avis(event("identity.teacher_reviewed", given),
                Contacts.NONE, LOOKUP).get(0).title());
        // Masquage par l'administration (EVO-146) : l'élève auteur de l'avis est prévenu, sans le motif.
        ObjectNode hidden = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("by", ADMIN.toString())
                .put("actorId", ADMIN.toString());
        List<Avis> masked = NotificationFeed.avis(event("identity.teacher_review_hidden", hidden), Contacts.NONE, LOOKUP);
        assertEquals(1, masked.size());
        assertEquals(AWA, masked.get(0).recipientId());
        assertEquals("directory_review_hidden", masked.get(0).kind());
        assertEquals("Votre avis sur Marie Weber a été masqué", masked.get(0).title());
        assertEquals("directory_review_shown", NotificationFeed.avis(event("identity.teacher_review_shown", hidden),
                Contacts.NONE, LOOKUP).get(0).kind());
        wellFormed(masked);
        wellFormed(request);
        wellFormed(received);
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
        assertEquals("L’équipe LinguaKlar a déplacé votre séance du 14 décembre 2026 au 16 décembre 2026",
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
        assertEquals("L’équipe LinguaKlar a ajouté « Se présenter » à une de vos séances",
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

    // --- Suiveurs (EVO-022), certificat (EVO-021), annuaire (EVO-023), examens blancs --------------------------------

    private static final UUID CLAIRE = UUID.fromString("51111111-2222-4333-8444-555555555555");
    private static final UUID PAUL = UUID.fromString("61111111-2222-4333-8444-555555555555");
    private static final Contacts FOLLOWED = new Contacts(WEBER, null, List.of(CLAIRE, PAUL));

    private static final Lookup FOLLOW_LOOKUP = new Lookup() {
        private final Map<UUID, String> names = Map.of(AWA, "Awa Diallo", WEBER, "Marie Weber", CLAIRE, "Claire Diallo");

        @Override
        public String name(UUID id) {
            return names.get(id);
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }

        @Override
        public String level(UUID enrollmentId) {
            return "B1";
        }

        @Override
        public java.util.Optional<String> previousCertificate(UUID pathId, int number) {
            return number == 3 ? java.util.Optional.of("") : number == 4 ? java.util.Optional.of("telc")
                    : java.util.Optional.empty();
        }
    };

    private static ObjectNode link(UUID actor, String actorRole) {
        ObjectNode data = JSON.createObjectNode().put("linkId", UUID.randomUUID().toString()).put("learnerId", AWA.toString())
                .put("followerId", CLAIRE.toString()).put("relation", "parent").put("imposed", false)
                .put("actorRole", actorRole);
        if (actor == null) data.putNull("actorId");
        else data.put("actorId", actor.toString());
        return data;
    }

    @Test
    void unNouveauLienPrévientLÉlèveEtLeSuiveurSaufLAuteur() {
        List<Avis> accepted = NotificationFeed.avis(event("identity.follower_linked", link(AWA, "learner")), FOLLOWED,
                FOLLOW_LOOKUP);
        assertEquals(1, accepted.size(), "L’élève qui accepte n’est pas prévenu de son propre geste");
        assertEquals(CLAIRE, accepted.get(0).recipientId());
        assertEquals("follow_linked", accepted.get(0).kind());
        assertEquals("Vous suivez désormais les progrès de Awa Diallo", accepted.get(0).title());
        assertEquals("/espace/suivi", accepted.get(0).link());
        List<Avis> byFollower = NotificationFeed.avis(event("identity.follower_linked", link(CLAIRE, "follower")), FOLLOWED,
                FOLLOW_LOOKUP);
        assertEquals(1, byFollower.size());
        assertEquals(AWA, byFollower.get(0).recipientId());
        assertEquals("Claire Diallo suit désormais vos progrès", byFollower.get(0).title());
        assertEquals("/espace/profil?onglet=suiveurs", byFollower.get(0).link());
        wellFormed(accepted);
        wellFormed(byFollower);
    }

    @Test
    void laFinDUnSuiviActifPrévientMaisPasUnEffacementNiUneInvitationRefusée() {
        List<Avis> revoked = NotificationFeed.avis(event("identity.follower_unlinked",
                link(AWA, "learner").put("reason", "learner").put("previousStatus", "active")), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(1, revoked.size());
        assertEquals(CLAIRE, revoked.get(0).recipientId());
        assertEquals("follow_unlinked", revoked.get(0).kind());
        assertEquals("Vous ne suivez plus les progrès de Awa Diallo", revoked.get(0).title());
        List<Avis> byStaff = NotificationFeed.avis(event("identity.follower_unlinked",
                link(ADMIN, "admin").put("reason", "staff").put("previousStatus", "active")), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(2, byStaff.size(), "Retrait par l’administration : l’élève et le suiveur");
        assertEquals("Claire Diallo ne suit plus vos progrès", byStaff.get(0).title());
        assertEquals(List.of(), NotificationFeed.avis(event("identity.follower_unlinked",
                link(null, "system").put("reason", "erasure").put("previousStatus", "active")), FOLLOWED, FOLLOW_LOOKUP),
                "Effacement d’un compte : aucun avis");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.follower_unlinked",
                link(AWA, "learner").put("reason", "learner").put("previousStatus", "pending_learner")), FOLLOWED,
                FOLLOW_LOOKUP), "Une invitation refusée n’est pas un suivi qui s’arrête");
        wellFormed(byStaff);
    }

    @Test
    void unSuiveurProposéParLeProfesseurEstAnnoncéÀLÉlève() {
        List<Avis> proposed = NotificationFeed.avis(event("identity.follower_invited", link(WEBER, "teacher")), FOLLOWED,
                FOLLOW_LOOKUP);
        assertEquals(2, proposed.size(), "L’élève, et le suiveur qui a déjà un compte");
        assertEquals(AWA, proposed.get(0).recipientId());
        assertEquals("follow_invited", proposed.get(0).kind());
        assertEquals("Votre professeur propose Claire Diallo comme suiveur", proposed.get(0).title());
        assertEquals(CLAIRE, proposed.get(1).recipientId());
        assertEquals("/espace/suivi", proposed.get(1).link());
        ObjectNode imposed = link(WEBER, "teacher").put("imposed", true);
        imposed.putNull("followerId");
        List<Avis> under15 = NotificationFeed.avis(event("identity.follower_invited", imposed), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(1, under15.size(), "Suiveur sans compte : l’élève seul");
        assertEquals("Votre professeur a désigné un suiveur pour suivre vos progrès", under15.get(0).title());
        List<Avis> byLearner = NotificationFeed.avis(event("identity.follower_invited", link(AWA, "learner")), FOLLOWED,
                FOLLOW_LOOKUP);
        assertEquals(1, byLearner.size(), "Invitation de l’élève : le suiveur existant seulement");
        assertEquals(CLAIRE, byLearner.get(0).recipientId());
        wellFormed(proposed);
        wellFormed(under15);
    }

    @Test
    void lesJalonsVontAuxSuiveursActifs() {
        ObjectNode validated = JSON.createObjectNode().put("enrollmentId", UUID.randomUUID().toString()).put("kind", "final")
                .put("rule", "passage").put("decision", "validated").put("wasPending", false).put("percent", 82);
        List<Avis> level = NotificationFeed.avis(event("assessment.attempt_graded", validated), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(2, level.size(), "Claire et Paul ; examen corrigé automatiquement : pas d’avis à l’élève");
        assertEquals("follow_milestone", level.get(0).kind());
        assertEquals("Awa Diallo a validé le niveau B1", level.get(0).title());
        assertEquals("/espace/suivi", level.get(0).link());
        ObjectNode consolidate = validated.deepCopy().put("decision", "to_consolidate");
        assertEquals(List.of(), NotificationFeed.avis(event("assessment.attempt_graded", consolidate), FOLLOWED, FOLLOW_LOOKUP));
        ObjectNode midterm = validated.deepCopy().put("kind", "midterm").put("rule", "standard");
        assertEquals(List.of(), NotificationFeed.avis(event("assessment.attempt_graded", midterm), FOLLOWED, FOLLOW_LOOKUP),
                "Un bilan intermédiaire n’est pas un niveau validé");
        assertEquals(List.of(), NotificationFeed.avis(event("assessment.attempt_graded", validated), ACCOMPANIED,
                FOLLOW_LOOKUP), "Sans suiveur : aucun jalon");
        List<Avis> completed = NotificationFeed.avis(event("learning.path_completed",
                JSON.createObjectNode().put("pathId", UUID.randomUUID().toString()).put("targetLevel", "B2")), FOLLOWED,
                FOLLOW_LOOKUP);
        assertEquals(2, completed.size());
        assertEquals("Awa Diallo a atteint son objectif : niveau B2", completed.get(0).title());
        ObjectNode mock = JSON.createObjectNode().put("attemptId", UUID.randomUUID().toString()).put("learnerId", AWA.toString())
                .put("levelCode", "B1").put("family", "osd");
        mock.putArray("sections").addObject().put("section", "lesen").put("percent", 70);
        List<Avis> mocks = NotificationFeed.avis(event("assessment.mock_submitted", mock), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(2, mocks.size());
        assertEquals("Awa Diallo a passé un examen blanc", mocks.get(0).title());
        assertTrue(mocks.get(0).body().startsWith("Format ÖSD"));
        wellFormed(level);
        wellFormed(completed);
        wellFormed(mocks);
    }

    @Test
    void unExamenBlancCorrigéParUnHumainPrévientLÉlève() {
        ObjectNode graded = JSON.createObjectNode().put("attemptId", UUID.randomUUID().toString()).put("levelCode", "B1")
                .put("family", "goethe").put("rule", "goethe").put("passed", true).put("graderRole", "teacher");
        List<Avis> avis = NotificationFeed.avis(event("assessment.mock_graded", graded), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(1, avis.size(), "Les suiveurs ne reçoivent que la remise (jalon), pas la correction");
        assertEquals(AWA, avis.get(0).recipientId());
        assertEquals("grading_mock", avis.get(0).kind());
        assertEquals("/espace/exercices", avis.get(0).link());
        assertEquals(List.of(), NotificationFeed.avis(event("assessment.mock_graded", graded.deepCopy().put("graderRole",
                "self")), FOLLOWED, FOLLOW_LOOKUP), "Auto-évaluation : aucun avis");
        wellFormed(avis);
    }

    private static ObjectNode contract(int number, String proposedBy, UUID decidedBy, String format) {
        ObjectNode data = JSON.createObjectNode().put("pathId", UUID.randomUUID().toString()).put("number", number)
                .put("status", "accepted").put("proposedBy", proposedBy).put("targetLevel", "B1")
                .put("decidedBy", decidedBy.toString()).put("proposerId", "learner".equals(proposedBy) ? AWA.toString()
                        : WEBER.toString());
        if (format == null) data.putNull("targetCertificateFormat");
        else data.put("targetCertificateFormat", format);
        return data;
    }

    @Test
    void unAvenantQuiChangeLeCertificatPrévientLÉlève() {
        List<Avis> learnerProposal = NotificationFeed.avis(event("learning.contract_accepted",
                contract(3, "learner", WEBER, "telc")), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(1, learnerProposal.size(), "Un seul avis par destinataire et par événement");
        assertEquals("contract_certificate", learnerProposal.get(0).kind());
        assertEquals("Votre objectif vise maintenant un certificat telc B1", learnerProposal.get(0).title());
        assertTrue(learnerProposal.get(0).body().contains("proposition a été acceptée"));
        List<Avis> removed = NotificationFeed.avis(event("learning.contract_accepted", contract(4, "system", ADMIN, null)),
                FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(1, removed.size(), "Avenant appliqué par l’équipe");
        assertEquals("Votre objectif ne vise plus de certificat", removed.get(0).title());
        List<Avis> learnerDecided = NotificationFeed.avis(event("learning.contract_accepted",
                contract(3, "teacher", AWA, "telc")), FOLLOWED, FOLLOW_LOOKUP);
        assertEquals(1, learnerDecided.size(), "L’élève qui accepte n’est pas prévenu ; le professeur l’est, comme avant");
        assertEquals(WEBER, learnerDecided.get(0).recipientId());
        assertEquals("contract_accepted", learnerDecided.get(0).kind());
        List<Avis> same = NotificationFeed.avis(event("learning.contract_accepted", contract(4, "learner", WEBER, "telc")),
                FOLLOWED, FOLLOW_LOOKUP);
        assertEquals("contract_accepted", same.get(0).kind(), "Certificat inchangé : avis habituel");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.contract_accepted", contract(5, "system", ADMIN,
                "goethe")), FOLLOWED, FOLLOW_LOOKUP), "Contrat précédent inconnu : aucun avis");
        wellFormed(learnerProposal);
        wellFormed(removed);
    }

    private static ObjectNode request(String reason) {
        ObjectNode data = JSON.createObjectNode().put("requestId", UUID.randomUUID().toString())
                .put("learnerId", AWA.toString()).put("teacherId", WEBER.toString());
        if (reason != null) data.put("reason", reason);
        return data;
    }

    @Test
    void lesDemandesDeLAnnuairePréviennentLÉlève() {
        List<Avis> accepted = NotificationFeed.avis(event("identity.teacher_request_accepted",
                request(null).put("actorId", WEBER.toString())), ACCOMPANIED, FOLLOW_LOOKUP);
        assertEquals(1, accepted.size());
        assertEquals("directory_request_accepted", accepted.get(0).kind());
        assertEquals("Marie Weber a accepté de vous accompagner", accepted.get(0).title());
        List<Avis> declined = NotificationFeed.avis(event("identity.teacher_request_declined", request("full")),
                ACCOMPANIED, FOLLOW_LOOKUP);
        assertEquals("directory_request_declined", declined.get(0).kind());
        assertTrue(declined.get(0).body().startsWith("Motif : il n’a plus de place"), "Motif en clair");
        assertEquals("/espace/professeurs", declined.get(0).link());
        assertEquals("directory_request_expired", NotificationFeed.avis(event("identity.teacher_request_expired",
                request(null)), ACCOMPANIED, FOLLOW_LOOKUP).get(0).kind());
        assertEquals("directory_request_withdrawn", NotificationFeed.avis(event("identity.teacher_request_withdrawn",
                request(null)), ACCOMPANIED, FOLLOW_LOOKUP).get(0).kind());
        assertEquals(List.of(), NotificationFeed.avis(event("identity.teacher_request_cancelled", request(null)),
                ACCOMPANIED, FOLLOW_LOOKUP), "Demande annulée par l’élève : aucun avis");
        ObjectNode assigned = JSON.createObjectNode().put("teacherId", WEBER.toString()).put("source", "request")
                .put("actorId", WEBER.toString());
        assertEquals(List.of(), NotificationFeed.avis(event("identity.teacher_assigned", assigned), ACCOMPANIED, FOLLOW_LOOKUP),
                "Rattachement par une demande : l’avis de la demande suffit à l’élève, le professeur en est l’auteur");
        wellFormed(accepted);
        wellFormed(declined);
    }

    @Test
    void leContratDeRelaisVaAuProfesseurEtJamaisÀLÉlève() {
        ObjectNode handover = JSON.createObjectNode().put("pathId", UUID.randomUUID().toString()).put("number", 2)
                .put("status", "pending_teacher").put("proposedBy", "system").put("targetLevel", "B1");
        handover.putNull("decidedBy");
        handover.putNull("proposerId");
        List<Avis> avis = NotificationFeed.avis(event("learning.contract_proposed", handover), ACCOMPANIED, FOLLOW_LOOKUP);
        assertEquals(1, avis.size());
        assertEquals(WEBER, avis.get(0).recipientId(), "Le nouveau professeur référent seul");
        assertEquals("contract_handover", avis.get(0).kind());
        assertEquals("Contrat de Awa Diallo à valider", avis.get(0).title());
        assertEquals("/espace/contrats", avis.get(0).link());
        assertEquals(List.of(), NotificationFeed.avis(event("learning.contract_proposed",
                handover.deepCopy().put("proposedBy", "learner").put("status", "pending_teacher")), ACCOMPANIED, FOLLOW_LOOKUP),
                "Proposition de l’élève : le compte « À traiter » suffit, comme avant");
        assertEquals(List.of(), NotificationFeed.avis(event("learning.contract_proposed", handover), Contacts.NONE,
                FOLLOW_LOOKUP), "Sans professeur connu : aucun avis");
        wellFormed(avis);
    }

    @Test
    void laSynthèseDuLundiNommeLÉlèveEtSaSemaine() {
        Avis digest = NotificationFeed.digest(AWA, "Awa Diallo", 95, 3);
        assertEquals("follow_digest", digest.kind());
        assertEquals("La semaine de Awa Diallo", digest.title());
        assertEquals("95 min de pratique et 3 séances faites la semaine dernière.", digest.body());
        assertEquals("/espace/suivi", digest.link());
        assertTrue(NotificationFeed.digest(AWA, null, 0, 0).body().startsWith("Pas d’activité"));
        assertEquals("1 min de pratique et 1 séance faite la semaine dernière.",
                NotificationFeed.digest(AWA, "Awa", 1, 1).body());
        wellFormed(List.of(new Avis(CLAIRE, digest.kind(), digest.title(), digest.body(), digest.link(), AWA)));
    }

    // --- Testeurs (EVO-058) ---------------------------------------------------------------------------------------------

    @Test
    void unCompteMarquéTesteurEstPrévenuQuelQueSoitSonRôle() throws Exception {
        UUID teacher = WEBER;
        ObjectNode envelope = JSON.createObjectNode().put("eventId", UUID.randomUUID().toString())
                .put("type", "identity.tester_granted").put("occurredAt", "2026-12-12T09:00:00Z");
        envelope.putObject("subject").put("kind", "account").put("id", teacher.toString());
        envelope.putObject("data").put("by", "admin");
        TrackingSync.Event event = NotificationFeed.event(envelope);
        assertNull(event.learnerId(), "Aucun élève : le sujet est le compte");
        assertEquals(teacher, event.subjectId());
        List<Avis> avis = NotificationFeed.avis(event, Contacts.NONE, LOOKUP);
        assertEquals(1, avis.size());
        Avis granted = avis.get(0);
        assertEquals(teacher, granted.recipientId());
        assertEquals("tester_granted", granted.kind());
        assertEquals("Vous êtes testeur de LinguaKlar", granted.title());
        assertEquals("Un espace « Tests » s’ajoute à votre menu : vérifiez chaque fonctionnalité et donnez votre avis.",
                granted.body());
        assertEquals("/espace/tests", granted.link());
        assertNull(granted.learnerId());
        assertTrue(granted.kind().matches("^[a-z_]{3,40}$") && LINK.matcher(granted.link()).matches());
        assertTrue(granted.body().length() <= 300 && granted.title().length() <= 120);

        // Compte activé depuis l'invitation d'un testeur : même avis.
        ObjectNode invited = envelope.deepCopy().put("eventId", UUID.randomUUID().toString());
        invited.putObject("data").put("by", "invitation");
        invited.putObject("subject").put("kind", "account").put("id", AWA.toString());
        assertEquals(AWA, NotificationFeed.avis(NotificationFeed.event(invited), Contacts.NONE, LOOKUP).get(0).recipientId());
    }

    @Test
    void unMarquageSansCompteLisibleOuUnChangementDAuditNeCréeAucunAvis() throws Exception {
        TrackingSync.Event noSubject = new TrackingSync.Event(UUID.randomUUID(), "identity.tester_granted",
                OffsetDateTime.parse("2026-12-12T09:00:00Z"), null, JSON.createObjectNode().put("by", "admin"));
        assertEquals(List.of(), NotificationFeed.avis(noSubject, Contacts.NONE, LOOKUP));
        ObjectNode envelope = JSON.createObjectNode().put("eventId", UUID.randomUUID().toString())
                .put("type", "identity.testing_changed").put("occurredAt", "2026-12-12T09:00:00Z");
        envelope.putObject("subject").put("kind", "account").put("id", AWA.toString());
        envelope.putObject("data").put("tester", true).put("testAccount", false).put("by", "admin");
        assertEquals(List.of(), NotificationFeed.avis(NotificationFeed.event(envelope), Contacts.NONE, LOOKUP),
                "Événement d’audit ignoré sans erreur");
        ObjectNode other = JSON.createObjectNode().put("eventId", UUID.randomUUID().toString())
                .put("type", "learning.plan_validated").put("occurredAt", "2026-12-12T09:00:00Z");
        other.putObject("subject").put("kind", "enrollment").put("id", "pas-un-uuid");
        other.putObject("data");
        assertNull(NotificationFeed.event(other).subjectId(), "Sujet qui n’est pas un UUID : ignoré");
    }
}
