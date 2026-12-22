package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * Avis et journal des classes (EVO-120, plan §2.4) : class_added au nouveau membre, class_level_changed aux membres,
 * class_archived aux élèves, jamais à l'auteur, aucun avis à un retrait ; catégorie class masquable ; phrases du journal
 * (création, ajout, retrait, archivage, changement de responsable), effacement absent du journal.
 */
class ClassNoticesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID CLASS = UUID.fromString("c1a55000-0000-4000-8000-000000000001");
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID LEARNER = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID MATE = UUID.fromString("c0000000-0000-4000-8000-000000000002");

    private static TrackingSync.Event event(String type, ObjectNode data, UUID actor) {
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-28T09:00:00Z"), null, data,
                CLASS, actor);
    }

    private static ObjectNode data(UUID by) {
        ObjectNode data = JSON.createObjectNode().put("classId", CLASS.toString()).put("className", "B1 · objectif");
        if (by == null) data.putNull("by");
        else data.put("by", by.toString());
        return data;
    }

    @Test
    void nouveauMembrePrevenuSaufSIlEstLAuteur() {
        ObjectNode added = data(TEACHER).put("memberId", LEARNER.toString()).put("role", "learner");
        List<Avis> avis = ClassNotices.avis(event("identity.class_member_added", added, TEACHER));
        assertEquals(1, avis.size());
        Avis notice = avis.get(0);
        assertEquals(LEARNER, notice.recipientId());
        assertEquals("class_added", notice.kind());
        assertEquals("Vous faites partie de la classe « B1 · objectif »", notice.title());
        assertEquals("/espace/classes/" + CLASS, notice.link());
        assertEquals(LEARNER, notice.learnerId());
        assertTrue(ExchangeRules.AVIS_KINDS.contains(notice.kind().split("_")[0]), "catégorie class masquable");
        ObjectNode self = data(TEACHER).put("memberId", TEACHER.toString()).put("role", "teacher");
        assertTrue(ClassNotices.avis(event("identity.class_member_added", self, TEACHER)).isEmpty(),
                "le responsable qui crée sa classe ne reçoit rien");
        ObjectNode colleague = data(LEARNER).put("memberId", TEACHER.toString()).put("role", "teacher");
        Avis teacher = ClassNotices.avis(event("identity.class_member_added", colleague, null)).get(0);
        assertNull(teacher.learnerId());
        assertTrue(teacher.body().startsWith("Vous enseignez désormais"));
    }

    @Test
    void niveauChangeAuxMembresEtArchivageAuxElevesSansLAuteur() {
        ObjectNode level = data(null).put("to", "A2").put("from", "A1").put("mode", "reached");
        level.putArray("memberIds").add(TEACHER.toString()).add(LEARNER.toString()).add(MATE.toString());
        List<Avis> changed = ClassNotices.avis(event("identity.class_level_changed", level, null));
        assertEquals(3, changed.size(), "traitement quotidien : tous les membres");
        assertEquals("La classe « B1 · objectif » passe au niveau A2", changed.get(0).title());
        assertTrue(changed.get(0).body().contains("majorité"));
        ObjectNode byTeacher = data(TEACHER).put("to", "B2").put("mode", "target");
        byTeacher.putArray("memberIds").add(TEACHER.toString()).add(LEARNER.toString());
        assertEquals(List.of(LEARNER), ClassNotices.avis(event("identity.class_level_changed", byTeacher, TEACHER)).stream()
                .map(Avis::recipientId).toList());
        ObjectNode archived = data(TEACHER).put("reason", "manual");
        archived.putArray("learnerIds").add(LEARNER.toString()).add(MATE.toString());
        List<Avis> gone = ClassNotices.avis(event("identity.class_archived", archived, TEACHER));
        assertEquals(List.of(LEARNER, MATE), gone.stream().map(Avis::recipientId).toList());
        assertEquals("class_archived", gone.get(0).kind());
        assertEquals("/espace/classes", gone.get(0).link());
    }

    @Test
    void aucunAvisAUnRetraitNiSansClasse() {
        ObjectNode removed = data(TEACHER).put("memberId", LEARNER.toString()).put("role", "learner").put("reason", "removed");
        assertTrue(ClassNotices.avis(event("identity.class_member_removed", removed, TEACHER)).isEmpty());
        assertTrue(ClassNotices.avis(event("identity.class_member_added", JSON.createObjectNode(), TEACHER)).isEmpty());
        ObjectNode longName = data(TEACHER).put("className", "x".repeat(80));
        assertTrue(ClassNotices.label(longName).length() <= 64, "nom tronqué");
        assertEquals("sans nom", ClassNotices.label(JSON.createObjectNode()));
    }

    @Test
    void lesAvisDesClassesPassentParLaRepartitionDuFil() {
        ObjectNode added = data(TEACHER).put("memberId", LEARNER.toString()).put("role", "learner");
        List<Avis> avis = NotificationFeed.avis(event("identity.class_member_added", added, TEACHER),
                NotificationFeed.Contacts.NONE, new NotificationFeed.Lookup() {
                    @Override public String name(UUID id) { return null; }
                    @Override public String title(UUID versionId, String activityId) { return null; }
                });
        assertEquals(1, avis.size());
        assertEquals("class_added", avis.get(0).kind());
    }

    @Test
    void phrasesDuJournal() {
        ObjectNode created = data(TEACHER).put("name", "B1 · objectif");
        assertEquals("a créé la classe « B1 · objectif »", JournalRules.summary("identity.class_created", created, TEACHER, CLASS));
        ObjectNode added = data(TEACHER).put("memberId", LEARNER.toString()).put("role", "learner");
        assertEquals("a ajouté un élève à la classe « B1 · objectif »",
                JournalRules.summary("identity.class_member_added", added, TEACHER, LEARNER));
        assertEquals(LEARNER, JournalRules.learner("identity.class_member_added", added, null));
        assertEquals(LEARNER, JournalRules.target("identity.class_member_added", added, null, CLASS));
        assertNull(JournalRules.target("identity.class_created", created, null, CLASS), "jamais l'identifiant de la classe");
        ObjectNode removed = data(TEACHER).put("memberId", LEARNER.toString()).put("role", "learner").put("reason", "left_school");
        assertTrue(JournalRules.summary("identity.class_member_removed", removed, TEACHER, LEARNER).contains("parti de l’école"));
        ObjectNode owner = data(TEACHER).put("ownerId", MATE.toString());
        owner.putArray("fields").add("ownerId");
        assertEquals("a confié la classe « B1 · objectif » à un autre professeur",
                JournalRules.summary("identity.class_updated", owner, TEACHER, CLASS));
        assertEquals("a archivé la classe « B1 · objectif »", JournalRules.summary("identity.class_archived", data(TEACHER),
                TEACHER, CLASS));
        ObjectNode erased = data(TEACHER).put("memberId", LEARNER.toString()).put("reason", "account_erased");
        assertFalse(JournalRules.recorded("identity.class_member_removed", TEACHER, LEARNER, erased), "effacement : traitement");
        ObjectNode self = data(TEACHER).put("memberId", TEACHER.toString()).put("role", "teacher");
        assertFalse(JournalRules.recorded("identity.class_member_added", TEACHER, null, self), "le responsable dans sa classe");
        assertTrue(JournalRules.recorded("identity.class_member_added", TEACHER, LEARNER, added));
        assertTrue(JournalRules.summary("identity.class_created", created, TEACHER, CLASS).length() <= 200);
    }
}
