package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.GroupRules.Party;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Règles des groupes de discussion et des réactions (EVO-129), sans base : un groupe ne contourne jamais les règles de la
 * messagerie (professeur et ses élèves, membres d'une même école, élèves entre eux si l'école l'ouvre), jamais
 * l'administration ni un suiveur, moins de 15 ans comme les autres ; droit d'écrire d'un membre ; types, noms, rôles ;
 * émoji d'une réaction.
 */
class GroupRulesTest {
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000001");
    private static final UUID OTHER_SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000002");
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000001");
    private static final UUID COLLEAGUE = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID LEA = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID NORA = UUID.fromString("c0000000-0000-4000-8000-000000000002");
    private static final SchoolRow OPEN = new SchoolRow(SCHOOL, "École", "active", TEACHER, true, true, true);
    private static final SchoolRow CLOSED_PEERS = new SchoolRow(SCHOOL, "École", "active", TEACHER, true, false, true);
    private static final SchoolRow SUSPENDED = new SchoolRow(SCHOOL, "École", "suspended", TEACHER, true, true, true);

    private static MemberRow member(UUID school, UUID id, String role) {
        return new MemberRow(school, id, role, "active");
    }

    private static Party learner(UUID id, UUID school, UUID teacherId) {
        return new Party(id, "learner", school == null ? null : member(school, id, "learner"), teacherId, null);
    }

    private static Party teacher(UUID id, UUID school) {
        return new Party(id, "teacher", school == null ? null : member(school, id, "teacher"), null, null);
    }

    private static int status(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void unProfesseurEtSesÉlèvesSeParlentMêmeHorsDÉcole() {
        assertTrue(GroupRules.canTalk(teacher(TEACHER, null), learner(LEA, null, TEACHER), null));
        assertTrue(GroupRules.canTalk(learner(LEA, null, TEACHER), teacher(TEACHER, null), null));
        assertFalse(GroupRules.canTalk(teacher(COLLEAGUE, null), learner(LEA, null, TEACHER), null), "Un autre professeur");
        Party reviewed = new Party(LEA, "learner", null, null, COLLEAGUE);
        assertTrue(GroupRules.canTalk(new Party(COLLEAGUE, "staff", null, null, null), reviewed, null), "Correcteur désigné");
    }

    @Test
    void lesMembresDUneMêmeÉcoleSeParlentLesÉlèvesSiLÉcoleLOuvre() {
        assertTrue(GroupRules.canTalk(teacher(COLLEAGUE, SCHOOL), learner(LEA, SCHOOL, TEACHER), OPEN), "Professeur de l’école");
        assertTrue(GroupRules.canTalk(teacher(COLLEAGUE, SCHOOL), teacher(TEACHER, SCHOOL), OPEN), "Deux professeurs de l’école");
        assertTrue(GroupRules.canTalk(learner(LEA, SCHOOL, null), learner(NORA, SCHOOL, null), OPEN), "Deux élèves");
        assertFalse(GroupRules.canTalk(learner(LEA, SCHOOL, null), learner(NORA, SCHOOL, null), CLOSED_PEERS), "Messages coupés");
        assertTrue(GroupRules.canTalk(learner(LEA, SCHOOL, null), teacher(TEACHER, SCHOOL), CLOSED_PEERS), "Professeur toujours");
        assertFalse(GroupRules.canTalk(learner(LEA, SCHOOL, null), learner(NORA, SCHOOL, null), SUSPENDED), "École suspendue");
        assertFalse(GroupRules.canTalk(learner(LEA, SCHOOL, null), learner(NORA, OTHER_SCHOOL, null), OPEN), "Autre école");
        assertFalse(GroupRules.canTalk(learner(LEA, null, null), learner(NORA, null, null), null), "Sans école");
    }

    @Test
    void jamaisLAdministrationNiUnSuiveurNiSoiMême() {
        Party follower = new Party(NORA, "follower", null, null, null);
        Party admin = new Party(COLLEAGUE, "admin", member(SCHOOL, COLLEAGUE, "teacher"), null, null);
        assertFalse(GroupRules.canTalk(follower, learner(LEA, null, null), null));
        assertFalse(GroupRules.canTalk(admin, learner(LEA, SCHOOL, null), OPEN));
        assertFalse(GroupRules.canTalk(learner(LEA, SCHOOL, null), learner(LEA, SCHOOL, null), OPEN));
        assertEquals(403, status(() -> GroupRules.checkCreator(new Caller(COLLEAGUE, "admin", false))));
        assertEquals(403, status(() -> GroupRules.checkCreator(new Caller(NORA, "follower", false))));
        GroupRules.checkCreator(new Caller(LEA, "learner", false));
        GroupRules.checkCreator(new Caller(TEACHER, "teacher", false));
    }

    @Test
    void droitDÉcrireDUnMembre() {
        Party lea = learner(LEA, SCHOOL, TEACHER);
        assertEquals(GroupRules.CLOSED, GroupRules.writeRefusal(true, false, GroupRules.GROUP, lea, null, null));
        assertNull(GroupRules.writeRefusal(false, true, GroupRules.CLASS, lea, null, null), "Groupe tenu : la liste fait foi");
        assertNull(GroupRules.writeRefusal(false, false, GroupRules.GROUP, lea, teacher(TEACHER, null), null));
        assertEquals(GroupRules.NO_LONGER, GroupRules.writeRefusal(false, false, GroupRules.GROUP, learner(LEA, null, null),
                teacher(TEACHER, null), null), "Plus de professeur référent : lecture seule");
        assertNull(GroupRules.writeRefusal(false, false, GroupRules.SCHOOL, lea, null, OPEN));
        assertEquals(GroupRules.SCHOOL_LEFT, GroupRules.writeRefusal(false, false, GroupRules.SCHOOL, learner(LEA, null, null), null, OPEN));
        assertEquals(GroupRules.SCHOOL_PAUSED, GroupRules.writeRefusal(false, false, GroupRules.SCHOOL, lea, null, SUSPENDED));
    }

    @Test
    void typeNomEtRôle() {
        assertEquals(GroupRules.GROUP, GroupRules.kind(null));
        assertEquals(GroupRules.SCHOOL, GroupRules.kind("school"));
        assertEquals(400, status(() -> GroupRules.kind("class")), "Groupe de classe : route interne seulement");
        assertEquals(400, status(() -> GroupRules.kind("famille")));
        assertEquals("Révisions du jeudi", GroupRules.name("  Révisions   du jeudi "));
        assertEquals(400, status(() -> GroupRules.name("   ")));
        assertEquals(400, status(() -> GroupRules.name("x".repeat(81))));
        assertEquals("admin", GroupRules.role("admin"));
        assertEquals(400, status(() -> GroupRules.role("chef")));
        assertTrue(GroupRules.manages("owner") && GroupRules.manages("admin") && !GroupRules.manages("member"));
        assertEquals("group:" + LEA, GroupRules.conversation(LEA));
    }

    @Test
    void uneRéactionEstUnSeulÉmoji() {
        for (String emoji : new String[] {"👍", "❤️", "😂", "👍🏽", "🇫🇷", "1️⃣", "👩‍🏫", "🎉"}) {
            assertEquals(emoji, ExchangeRules.emoji(emoji), emoji);
        }
        for (String text : new String[] {"", "abc", "1", "👍 bravo", "x".repeat(20), "🇫"}) {
            assertEquals(400, status(() -> ExchangeRules.emoji(text)), text);
        }
    }

    @Test
    void piècesJointesDUnEnvoiEtTexteFacultatif() {
        assertEquals(0, ExchangeRules.attachments(null).size());
        UUID file = UUID.randomUUID();
        assertEquals(1, ExchangeRules.attachments(java.util.List.of(file.toString(), file.toString())).size(), "Sans doublon");
        assertEquals(400, status(() -> ExchangeRules.attachments(java.util.Collections.nCopies(6, UUID.randomUUID().toString()))));
        assertEquals("", ExchangeRules.text("  ", ExchangeRules.MESSAGE_MAX, "Le message", true));
        assertEquals(400, status(() -> ExchangeRules.text("  ", ExchangeRules.MESSAGE_MAX, "Le message", false)));
    }
}
