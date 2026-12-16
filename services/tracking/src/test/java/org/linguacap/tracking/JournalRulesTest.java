package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/**
 * Journal « qui a fait quoi » (EVO-099), sans base : événements retenus (auteur réel, jamais un traitement planifié ni
 * l'acteur technique, jamais les actions propres du supra administrateur), phrases françaises par type (sans texte de
 * message, phrase générique pour un type inconnu), personnes concernées, curseur et bornes de dates.
 */
class JournalRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID LEARNER = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000001");

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static ObjectNode data() {
        return JSON.createObjectNode();
    }

    @Test
    void seulesLesActionsDUnAuteurRéelFigurentAuJournal() {
        assertTrue(JournalRules.recorded("assessment.mission_reviewed", TEACHER, LEARNER, data()));
        assertFalse(JournalRules.recorded("assessment.mission_reviewed", null, LEARNER, data()), "Traitement planifié");
        assertFalse(JournalRules.recorded("learning.plan_validated", TrackingSync.SYSTEM, LEARNER, data()), "Acteur technique");
        assertFalse(JournalRules.recorded("learning.activity_progressed", LEARNER, LEARNER, data()), "Progression au fil de l’eau");
        assertFalse(JournalRules.recorded("identity.data_exported", LEARNER, LEARNER, data()), "Consultation : jamais");
        assertFalse(JournalRules.recorded("identity.super_admin_transferred", TEACHER, null, data()),
                "Actions propres du supra administrateur : jamais");
        assertFalse(JournalRules.recorded("identity.super_admin_claimed", TEACHER, null, data()));
        assertFalse(JournalRules.recorded("assessment.attempt_graded", LEARNER, LEARNER, data()),
                "Correction automatique (auteur : l’élève)");
        assertTrue(JournalRules.recorded("assessment.attempt_graded", TEACHER, LEARNER, data()), "Correction humaine");
        assertFalse(JournalRules.recorded("identity.school_member_left", null, LEARNER,
                data().put("reason", "account_deleted")));
        assertFalse(JournalRules.recorded("Identity.Bizarre-Type", TEACHER, null, data()), "Type de forme inconnue");
        assertTrue(JournalRules.recorded("learning.something_new", TEACHER, LEARNER, data()), "Type inconnu : phrase générique");
    }

    @Test
    void chaqueTypeReçoitUnePhraseFrançaiseCourteSansTexteDeMessage() {
        assertEquals("a corrigé la mission : validée", JournalRules.summary("assessment.mission_reviewed",
                data().put("decision", "validated"), TEACHER, null));
        assertEquals("a corrigé la mission : à refaire", JournalRules.summary("assessment.mission_reviewed",
                data().put("decision", "to_redo"), TEACHER, null));
        assertEquals("a validé le contrat", JournalRules.summary("learning.contract_accepted", data(), TEACHER, null));
        assertEquals("a envoyé un message", JournalRules.summary(JournalRules.MESSAGE_SENT, data(), TEACHER, null));
        assertEquals("a rejoint l’école", JournalRules.summary("identity.school_member_joined",
                data().put("role", "learner").put("via", "request"), LEARNER, LEARNER));
        assertEquals("a rejoint l’école avec le code d’invitation", JournalRules.summary("identity.school_member_joined",
                data().put("role", "learner").put("via", "code"), LEARNER, LEARNER));
        assertEquals("a accepté un élève dans l’école", JournalRules.summary("identity.school_member_joined",
                data().put("role", "learner"), TEACHER, LEARNER));
        assertEquals("a accepté un professeur dans l’école", JournalRules.summary("identity.school_member_joined",
                data().put("role", "teacher"), TEACHER, UUID.randomUUID()));
        assertEquals("a quitté l’école", JournalRules.summary("identity.school_member_left",
                data().put("reason", "left"), LEARNER, LEARNER));
        assertEquals("a retiré un membre de l’école", JournalRules.summary("identity.school_member_left",
                data().put("reason", "removed"), TEACHER, LEARNER));
        assertEquals("a modifié son profil", JournalRules.summary("identity.profile_updated", data(), LEARNER, LEARNER));
        assertEquals("a modifié le profil d’un compte", JournalRules.summary("identity.profile_updated", data(), TEACHER,
                LEARNER));
        assertEquals("a publié sur le fil de l’école", JournalRules.summary(JournalRules.WALL_POSTED, data(), LEARNER, null));
        assertEquals(JournalRules.GENERIC, JournalRules.summary("learning.something_new", data(), TEACHER, null));
        for (String summary : JournalRules.SUMMARIES.values()) {
            assertTrue(summary.length() <= 200 && !summary.contains("'"), "Phrase courte, apostrophe typographique : " + summary);
        }
    }

    @Test
    void lÉlèveEtLAutreCompteConcernésSontTirésDeLÉvénement() {
        ObjectNode joined = data().put("schoolId", SCHOOL.toString()).put("memberId", LEARNER.toString()).put("role", "learner");
        assertEquals(LEARNER, JournalRules.learner("identity.school_member_joined", joined, null));
        assertNull(JournalRules.target("identity.school_member_joined", joined, LEARNER, SCHOOL), "Élève : pas en double");
        ObjectNode teacher = data().put("memberId", TEACHER.toString()).put("role", "teacher");
        assertNull(JournalRules.learner("identity.school_member_joined", teacher, null));
        assertEquals(TEACHER, JournalRules.target("identity.school_member_joined", teacher, null, SCHOOL));
        assertEquals(TEACHER, JournalRules.target("identity.school_principal_changed",
                data().put("from", UUID.randomUUID().toString()).put("to", TEACHER.toString()), null, SCHOOL));
        assertEquals(TEACHER, JournalRules.target("identity.rights_changed", data(), null, TEACHER), "Compte visé");
        assertNull(JournalRules.target("assessment.mission_reviewed", data(), LEARNER, UUID.randomUUID()));
    }

    @Test
    void leCurseurEtLesDatesSontStrictsEtRéversibles() {
        OffsetDateTime at = OffsetDateTime.parse("2026-12-16T10:15:30.123456Z");
        JournalRules.Cursor cursor = new JournalRules.Cursor(at, LEARNER);
        JournalRules.Cursor read = JournalRules.cursor(cursor.encode());
        assertEquals(at.toInstant(), read.at().toInstant());
        assertEquals(LEARNER, read.id());
        assertNull(JournalRules.cursor(null));
        assertEquals(400, status(() -> JournalRules.cursor("abc")));
        assertEquals(400, status(() -> JournalRules.cursor("12_" + LEARNER.toString().toUpperCase())));
        assertEquals(OffsetDateTime.parse("2026-11-30T23:00:00Z").toInstant(), JournalRules.from("2026-12-01").toInstant(),
                "Début du jour à Paris");
        assertEquals(OffsetDateTime.parse("2026-12-16T23:00:00Z").toInstant(), JournalRules.to("2026-12-16").toInstant(),
                "Fin exclusive : lendemain à minuit, Paris");
        assertEquals(400, status(() -> JournalRules.from("16/12/2026")));
        assertEquals("identity", JournalRules.typeFilter("identity"));
        assertEquals("assessment.mission_reviewed", JournalRules.typeFilter("assessment.mission_reviewed"));
        assertEquals(400, status(() -> JournalRules.typeFilter("Identity")));
        assertEquals(400, status(() -> JournalRules.optionalId("abc", "learnerId")));
        assertNull(JournalRules.optionalId("", "learnerId"));
    }
}
