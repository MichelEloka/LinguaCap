package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.SchoolStore.JournalQuery;
import org.linguacap.tracking.SchoolStore.JournalRow;
import org.linguacap.tracking.SchoolStore.Scope;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Écoles dans Suivi (EVO-099 à EVO-101) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : projection des événements d'Identités (école, adhésions, principal, suspension,
 * moins de 15 ans d'une invitation), journal (nom et école de l'auteur figés, supra administrateur jamais écrit ni lu,
 * portées école, élève et administration, pages), nom de l'école sur le message d'un professeur, fil et messages entre
 * élèves (rejeu, débit, lecture), points de la semaine, signalement et masquage d'un message entre élèves, effacement.
 * Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class SchoolDatabaseTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static Connection open() throws SQLException {
        return DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
    }

    @FunctionalInterface
    private interface Work {
        void run(Connection connection) throws Exception;
    }

    private static void rolledBack(Work work) throws Exception {
        try (Connection connection = open()) {
            connection.setAutoCommit(false);
            try {
                work.run(connection);
            } finally {
                connection.rollback();
            }
        }
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            SchoolStore.bind(query, parameters);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static String text(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            SchoolStore.bind(query, parameters);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private static void person(Connection connection, UUID id, String name, String role) throws SQLException {
        SchoolStore.execute(connection, """
                insert into tracking.people (id, display_name, role) values (?, ?, ?)
                on conflict (id) do update set display_name = excluded.display_name, role = excluded.role
                """, id, name, role);
    }

    private static OffsetDateTime at = OffsetDateTime.parse("2026-12-14T09:00:00Z");

    /** Événement d'Identités d'une école ; l'enveloppe porte l'auteur. */
    private static void identity(Connection connection, String type, ObjectNode data, UUID subject, UUID learner, UUID actor)
            throws SQLException {
        at = at.plusMinutes(1);
        SchoolStore.apply(connection, new Event(UUID.randomUUID(), type, at, learner, data, subject, actor));
    }

    private static ObjectNode school(UUID school) {
        return JSON.createObjectNode().put("schoolId", school.toString());
    }

    private static ObjectNode member(UUID school, UUID member, String role) {
        return school(school).put("memberId", member.toString()).put("role", role);
    }

    /** École « Lycée Goethe » : principal, professeur, deux élèves actifs. */
    private record World(UUID school, UUID principal, UUID teacher, UUID lea, UUID nora) {}

    private static World world(Connection connection) throws SQLException {
        World world = new World(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        person(connection, world.principal(), "Paula Prinz", "teacher");
        person(connection, world.teacher(), "Marc Lehrer", "teacher");
        person(connection, world.lea(), "Léa Martin", "learner");
        person(connection, world.nora(), "Nora Benali", "learner");
        identity(connection, "identity.school_created", school(world.school()).put("name", "Lycée Goethe")
                .put("principalId", world.principal().toString()), world.school(), null, world.principal());
        identity(connection, "identity.school_member_joined", member(world.school(), world.teacher(), "teacher")
                .put("via", "request"), world.school(), null, world.principal());
        identity(connection, "identity.school_request_created", member(world.school(), world.lea(), "learner"),
                world.school(), world.lea(), world.lea());
        identity(connection, "identity.school_member_joined", member(world.school(), world.lea(), "learner")
                .put("via", "request"), world.school(), world.lea(), world.teacher());
        identity(connection, "identity.school_member_joined", member(world.school(), world.nora(), "learner")
                .put("via", "code"), world.school(), world.nora(), world.nora());
        return world;
    }

    private static List<JournalRow> journal(Connection connection, Scope scope, UUID scopeId) throws SQLException {
        return SchoolStore.journal(connection, new JournalQuery(scope, scopeId, null, null, null, null, null, null), null, 50);
    }

    @Test
    void lesÉvénementsDIdentitésProjettentLÉcoleSesMembresEtSonPrincipal() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            var school = SchoolStore.school(connection, world.school());
            assertEquals("Lycée Goethe", school.name());
            assertTrue(school.active() && school.wallEnabled() && school.peerMessages() && school.rankingEnabled());
            assertEquals("principal", SchoolStore.membership(connection, world.principal()).role());
            assertEquals("active", SchoolStore.membership(connection, world.lea()).status(), "Demande acceptée : membre actif");
            assertEquals(Set.of(world.lea(), world.nora()), SchoolStore.schoolLearnersOf(connection, world.teacher()));
            assertEquals(Set.of(), SchoolStore.schoolLearnersOf(connection, world.lea()), "Un élève n'élargit rien");

            identity(connection, "identity.school_settings_changed", school(world.school()).put("wallEnabled", false)
                    .put("rankingEnabled", false), world.school(), null, world.principal());
            school = SchoolStore.school(connection, world.school());
            assertFalse(school.wallEnabled());
            assertFalse(school.rankingEnabled());
            assertTrue(school.peerMessages(), "Réglage absent : inchangé");

            identity(connection, "identity.school_principal_changed", school(world.school())
                    .put("from", world.principal().toString()).put("to", world.teacher().toString()), world.school(), null,
                    world.principal());
            assertEquals("principal", SchoolStore.membership(connection, world.teacher()).role());
            assertEquals("teacher", SchoolStore.membership(connection, world.principal()).role());
            assertEquals(world.teacher(), SchoolStore.school(connection, world.school()).principalId());

            identity(connection, "identity.school_member_left", member(world.school(), world.nora(), "learner")
                    .put("reason", "left"), world.school(), world.nora(), world.nora());
            assertNull(SchoolStore.membership(connection, world.nora()));
            identity(connection, "identity.school_suspended", school(world.school()), world.school(), null, UUID.randomUUID());
            assertEquals(Set.of(), SchoolStore.schoolLearnersOf(connection, world.teacher()),
                    "École suspendue : l'accès élargi cesse");
            identity(connection, "identity.school_reactivated", school(world.school()), world.school(), null, UUID.randomUUID());
            assertEquals(Set.of(world.lea()), SchoolStore.schoolLearnersOf(connection, world.teacher()));
            identity(connection, "identity.school_deleted", school(world.school()), world.school(), null, UUID.randomUUID());
            assertEquals("deleted", SchoolStore.school(connection, world.school()).status());
            assertNull(SchoolStore.membership(connection, world.lea()), "Adhésions closes");
        });
    }

    @Test
    void laMentionMoinsDeQuinzeAnsVientDeLÉvénementOuDeLInvitation() throws Exception {
        rolledBack(connection -> {
            UUID minor = UUID.randomUUID();
            UUID invited = UUID.randomUUID();
            UUID invitation = UUID.randomUUID();
            identity(connection, "identity.learner_under_fifteen_changed", JSON.createObjectNode().put("under15", true),
                    minor, minor, UUID.randomUUID());
            SchoolStore.execute(connection, """
                    insert into tracking.event_log (event_id, producer, sequence, type, occurred_at, subject_kind, subject_id, data)
                    values (?, 'identity', ?, 'identity.invitation_sent', now(), 'invitation', ?, '{"under15": true}'::jsonb)
                    """, UUID.randomUUID(), -ThreadLocalRandom.current().nextLong(1, Long.MAX_VALUE), invitation.toString());
            identity(connection, "identity.account_activated", JSON.createObjectNode().put("invitationId", invitation.toString())
                    .put("role", "learner"), invited, invited, invited);
            assertEquals(Set.of(minor, invited), SchoolStore.under15(connection, List.of(minor, invited, UUID.randomUUID())));
            identity(connection, "identity.learner_under_fifteen_changed", JSON.createObjectNode().put("under15", false),
                    minor, minor, UUID.randomUUID());
            assertEquals(Set.of(invited), SchoolStore.under15(connection, List.of(minor, invited)));
        });
    }

    @Test
    void leJournalFigeLAuteurEtSonÉcoleEtNÉcritNiNeLitJamaisLeSupraAdministrateur() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            UUID supra = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            UUID outsider = UUID.randomUUID();
            UUID personal = UUID.randomUUID();
            person(connection, supra, "L’équipe LinguaKlar", "admin");
            person(connection, admin, "Alice Admin", "admin");
            person(connection, outsider, "Otto Extern", "teacher");
            person(connection, personal, "Paul Perso", "learner");
            identity(connection, "identity.super_admin_claimed", JSON.createObjectNode(), supra, null, supra);
            // Le professeur de l'école corrige la mission de Léa : nom et école figés.
            at = at.plusMinutes(1);
            SchoolStore.apply(connection, new Event(UUID.randomUUID(), "assessment.mission_reviewed", at, world.lea(),
                    JSON.createObjectNode().put("missionId", UUID.randomUUID().toString()).put("decision", "validated"), null,
                    world.teacher()));
            // Le supra administrateur agit : jamais écrit.
            at = at.plusMinutes(1);
            SchoolStore.apply(connection, new Event(UUID.randomUUID(), "identity.teacher_assigned", at, world.lea(),
                    JSON.createObjectNode().put("teacherId", world.teacher().toString()), world.lea(), supra));
            // Le professeur agit sur un élève personnel, hors école : jamais dans le journal de l'école.
            at = at.plusMinutes(1);
            SchoolStore.apply(connection, new Event(UUID.randomUUID(), "learning.contract_accepted", at, personal,
                    JSON.createObjectNode().put("pathId", UUID.randomUUID().toString()), null, world.teacher()));
            // Un administrateur agit sur Léa, puis devient supra administrateur : son entrée disparaît à la lecture.
            at = at.plusMinutes(1);
            SchoolStore.apply(connection, new Event(UUID.randomUUID(), "identity.reviewer_assigned", at, world.lea(),
                    JSON.createObjectNode(), world.lea(), admin));

            assertEquals(0, count(connection, "select count(*) from tracking.activity_log where actor_id = ?", supra),
                    "Supra administrateur : jamais écrit");
            List<JournalRow> school = journal(connection, Scope.SCHOOL, world.school());
            JournalRow correction = school.stream().filter(row -> row.action().equals("assessment.mission_reviewed"))
                    .findFirst().orElseThrow();
            assertEquals("Marc Lehrer", correction.actorName());
            assertEquals("teacher", correction.actorRole());
            assertEquals(world.school(), correction.actorSchoolId());
            assertEquals("Lycée Goethe", correction.actorSchoolName());
            assertEquals("Léa Martin", correction.learnerName());
            assertEquals("a corrigé la mission : validée", correction.summary());
            assertTrue(school.stream().anyMatch(row -> row.action().equals("identity.school_created")), "Événements de l’école");
            assertTrue(school.stream().anyMatch(row -> row.summary().equals("a rejoint l’école avec le code d’invitation")));
            assertFalse(school.stream().anyMatch(row -> personal.equals(row.learnerId())), "Élève personnel : invisible");
            assertFalse(school.stream().anyMatch(row -> admin.equals(row.actorId())), "Administration : pas un professeur");
            assertTrue(journal(connection, Scope.LEARNER, world.lea()).stream().anyMatch(row -> admin.equals(row.actorId())));

            identity(connection, "identity.super_admin_transferred", JSON.createObjectNode().put("from", supra.toString())
                    .put("to", admin.toString()), admin, null, supra);
            assertFalse(journal(connection, Scope.LEARNER, world.lea()).stream().anyMatch(row -> admin.equals(row.actorId())),
                    "Devenu supra administrateur : ses entrées ne sont plus lues");
            assertTrue(journal(connection, Scope.ADMIN, null).stream().noneMatch(row -> admin.equals(row.actorId())
                    || supra.equals(row.actorId())));

            List<JournalRow> filtered = SchoolStore.journal(connection, new JournalQuery(Scope.ADMIN, null, world.teacher(),
                    null, null, "assessment", null, null), null, 50);
            assertEquals(List.of("assessment.mission_reviewed"), filtered.stream().map(JournalRow::action).toList());
            List<JournalRow> first = SchoolStore.journal(connection, new JournalQuery(Scope.SCHOOL, world.school(), null, null,
                    null, null, null, null), null, 2);
            List<JournalRow> next = SchoolStore.journal(connection, new JournalQuery(Scope.SCHOOL, world.school(), null, null,
                    null, null, null, null), new JournalRules.Cursor(first.get(1).occurredAt(), first.get(1).eventId()), 50);
            assertEquals(school.size(), first.size() + next.size(), "Pages sans doublon ni trou");
            assertTrue(first.get(0).occurredAt().isAfter(first.get(1).occurredAt()), "Plus récents d’abord");
        });
    }

    @Test
    void unMessageDUnProfesseurDeLÉcolePorteLeNomDeLÉcoleEtFigureAuJournal() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            var sent = ExchangeStore.send(connection, world.lea(), "teacher", world.principal(), "teacher", "Bravo Léa !",
                    UUID.randomUUID(), null);
            assertEquals("Lycée Goethe", sent.message().authorSchoolName());
            UUID outsider = UUID.randomUUID();
            assertNull(ExchangeStore.send(connection, world.lea(), "team", outsider, "admin", "Bonjour", UUID.randomUUID(), null)
                    .message().authorSchoolName(), "Hors de l’école : sans nom d’école");
            assertNull(ExchangeStore.send(connection, world.lea(), "teacher", world.lea(), "learner", "Merci", UUID.randomUUID(),
                    null).message().authorSchoolName());
            assertEquals(1, count(connection, """
                    select count(*) from tracking.activity_log
                    where action = 'tracking.message_sent' and actor_id = ? and learner_id = ? and school_id = ?
                      and summary = 'a envoyé un message' and actor_school_id = ?
                    """, world.principal(), world.lea(), world.school(), world.school()));
            assertEquals(0, count(connection, "select count(*) from tracking.activity_log where summary like '%Bravo%'"),
                    "Jamais le texte d’un message");
        });
    }

    @Test
    void uneNouvellePublicationDuFilPrévientLesMembresSansSonTexte() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            UUID client = UUID.randomUUID();
            var posted = SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Qui révise samedi ?", client);
            String sql = "select count(*) from tracking.notifications where kind = 'school_post' and source_event_id = ?";
            assertEquals(3, count(connection, sql, posted.row().id()), "Principal, professeur et Nora ; jamais l'autrice");
            assertEquals(0, count(connection, sql + " and recipient_id = ?", posted.row().id(), world.lea()));
            assertEquals("Nouvelle publication dans « Lycée Goethe »", text(connection, "select title from "
                    + "tracking.notifications where kind = 'school_post' and recipient_id = ?", world.nora()));
            assertEquals("Léa Martin a publié dans le fil de l’école.", text(connection, "select body from "
                    + "tracking.notifications where kind = 'school_post' and recipient_id = ?", world.nora()));
            assertEquals("/espace/messages?onglet=ecole", text(connection, "select link from tracking.notifications "
                    + "where kind = 'school_post' and recipient_id = ?", world.nora()));
            assertEquals(world.nora().toString(), text(connection, "select learner_id::text from tracking.notifications "
                    + "where kind = 'school_post' and recipient_id = ?", world.nora()), "Élève : avis de son suivi");
            assertNull(text(connection, "select learner_id::text from tracking.notifications where kind = 'school_post' "
                    + "and recipient_id = ?", world.teacher()));
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where kind like 'school_post%' "
                    + "and (title like '%samedi%' or body like '%samedi%')"), "Jamais le texte de la publication");
            SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Qui révise samedi ?", client);
            assertEquals(3, count(connection, sql, posted.row().id()), "Rejeu : aucun avis de plus");

            // Nora a lu son avis ; la modération masque : les avis non lus disparaissent, l'autrice est prévenue.
            SchoolStore.execute(connection, "update tracking.notifications set read_at = now() where kind = 'school_post' "
                    + "and recipient_id = ?", world.nora());
            SchoolStore.hideWall(connection, world.school(), posted.row().id(), world.teacher());
            assertEquals(1, count(connection, sql, posted.row().id()), "Seul l'avis déjà lu reste");
            assertEquals(1, count(connection, "select count(*) from tracking.notifications where kind = 'school_post_hidden'"
                    + " and recipient_id = ?", world.lea()));

            // Le professeur publie puis masque lui-même : il ne se prévient pas.
            var own = SchoolStore.postWall(connection, world.school(), world.teacher(), "teacher", "Pas de cours lundi",
                    UUID.randomUUID());
            SchoolStore.hideWall(connection, world.school(), own.row().id(), world.teacher());
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where kind = 'school_post_hidden'"
                    + " and recipient_id = ?", world.teacher()));
        });
    }

    @Test
    void lePrincipalVoitSesDemandesDAdhésionÀTraiter() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            assertEquals(0, SchoolStore.pendingRequests(connection, world.principal()));
            UUID tom = UUID.randomUUID();
            person(connection, tom, "Tom Keller", "learner");
            identity(connection, "identity.school_request_created", member(world.school(), tom, "learner"),
                    world.school(), tom, tom);
            assertEquals(1, SchoolStore.pendingRequests(connection, world.principal()));
            assertEquals(0, SchoolStore.pendingRequests(connection, world.teacher()), "Seulement le principal");
            identity(connection, "identity.school_suspended", school(world.school()), world.school(), null, null);
            assertEquals(0, SchoolStore.pendingRequests(connection, world.principal()), "École suspendue : rien à traiter");
        });
    }

    @Test
    void leFilEtLesMessagesEntreÉlèvesGardentRejeuDébitEtLecture() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            UUID client = UUID.randomUUID();
            var posted = SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Qui révise samedi ?", client);
            assertFalse(posted.replay());
            assertTrue(SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Qui révise samedi ?", client)
                    .replay(), "Rejeu : la même publication");
            assertEquals(409, status(() -> SchoolStore.postWall(connection, UUID.randomUUID(), world.lea(), "learner", "Autre",
                    client)));
            for (int n = 1; n < 20; n++) {
                SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Message " + n, UUID.randomUUID());
            }
            assertEquals(409, status(() -> SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "De trop",
                    UUID.randomUUID())), "20 publications par 10 minutes");
            var page = SchoolStore.wallPage(connection, world.school(), null, 5);
            assertEquals(5, page.size());
            var more = SchoolStore.wallPage(connection, world.school(), new JournalRules.Cursor(page.get(4).createdAt(),
                    page.get(4).id()), 50);
            assertEquals(15, more.size());
            // EVO-145 : non-lus du fil (onglet « École ») depuis l'arrivée dans l'école, sans ses propres publications.
            SchoolStore.execute(connection, "update tracking.school_members set since = now() - interval '1 day'"
                    + " where profile_id = ?", world.nora());
            assertEquals(20, SchoolStore.wallUnread(connection, world.school(), world.nora()));
            assertEquals(0, SchoolStore.wallUnread(connection, world.school(), world.lea()));
            var hidden = SchoolStore.hideWall(connection, world.school(), posted.row().id(), world.teacher());
            assertTrue(hidden.hidden());
            assertEquals(19, SchoolStore.wallUnread(connection, world.school(), world.nora()), "Masquée : plus comptée");
            assertEquals(0, SchoolStore.markWallRead(connection, world.school(), world.nora(), page.get(0).id()));
            assertEquals(404, status(() -> SchoolStore.markWallRead(connection, UUID.randomUUID(), world.nora(),
                    page.get(0).id())), "Publication d’une autre école");
            assertEquals(404, status(() -> SchoolStore.hideWall(connection, UUID.randomUUID(), posted.row().id(), world.teacher())));
            assertEquals(1, count(connection, "select count(*) from tracking.activity_log where action = 'tracking.wall_hidden'"
                    + " and actor_id = ? and target_id = ?", world.teacher(), world.lea()));

            var message = SchoolStore.sendPeer(connection, world.school(), world.lea(), world.nora(), "On révise ensemble ?",
                    UUID.randomUUID());
            SchoolStore.sendPeer(connection, world.school(), world.lea(), world.nora(), "Samedi à 10 h ?", UUID.randomUUID());
            assertEquals(2, SchoolStore.peerUnread(connection, world.nora()));
            var threads = SchoolStore.peerThreads(connection, world.nora());
            assertEquals(1, threads.size());
            assertEquals(world.lea(), threads.get(0).otherId());
            assertEquals(2, threads.get(0).unread());
            assertEquals(1, SchoolStore.markPeerRead(connection, world.nora(), world.lea(), message.row().id()));
            assertEquals(404, status(() -> SchoolStore.markPeerRead(connection, world.principal(), world.lea(),
                    message.row().id())));
            assertEquals(2, SchoolStore.peerPage(connection, world.nora(), world.lea(), null, 10).size());
            assertEquals(2, count(connection, "select count(*) from tracking.activity_log where action = "
                    + "'tracking.peer_message_sent' and admin_only and actor_id = ? and target_id = ?", world.lea(),
                    world.nora()), "Messages entre élèves : journal de l’administration seulement, sans texte");
            assertTrue(journal(connection, Scope.SCHOOL, world.school()).stream()
                    .noneMatch(row -> row.action().equals("tracking.peer_message_sent")));

            // Signalement par Nora, lu en entier et masqué par l'administration.
            var report = ReportStore.create(connection, ReportStore.NewReport.peerMessage(world.nora(), "learner",
                    "inappropriate", message.row().id(), "On révise ensemble ?", null, "{}", "Message déplacé.",
                    UUID.randomUUID()), OffsetDateTime.now()).report();
            assertEquals("On révise ensemble ?", report.targetText());
            var admin = new ReportRules.Viewer(UUID.randomUUID(), "admin", false);
            var closed = ReportStore.hideMessage(connection, report.id(), admin);
            assertEquals("resolved", closed.status());
            assertTrue(SchoolStore.peerMessage(connection, message.row().id()).hidden());
        });
    }

    @Test
    void lesPointsDeLaSemaineComptentSéancesExercicesMissionsEtJours() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID enrollment = UUID.randomUUID();
            OffsetDateTime monday = OffsetDateTime.parse("2026-12-13T23:00:00Z");
            OffsetDateTime next = monday.plusWeeks(1);
            for (OffsetDateTime done : List.of(monday.plusHours(10), monday.plusDays(1), monday.minusHours(1))) {
                SchoolStore.execute(connection, """
                        insert into tracking.sessions (session_id, enrollment_id, learner_id, revision, due_at, completed_at)
                        values (?, ?, ?, 1, ?, ?)
                        """, UUID.randomUUID(), enrollment, learner, done, done);
            }
            UUID session = UUID.randomUUID();
            UUID mission = UUID.randomUUID();
            String[][] events = {
                    {"learning.activity_progressed", "{\"sessionId\":\"" + session + "\",\"activityId\":\"quiz\",\"completed\":true}", "2"},
                    {"learning.activity_progressed", "{\"sessionId\":\"" + session + "\",\"activityId\":\"quiz\",\"completed\":true}", "30"},
                    {"learning.activity_progressed", "{\"sessionId\":\"" + session + "\",\"activityId\":\"lecon\",\"completed\":false}", "31"},
                    {"assessment.attempt_graded", "{\"decision\":\"validated\"}", "40"},
                    {"assessment.attempt_graded", "{\"decision\":\"to_consolidate\"}", "41"},
                    {"assessment.mission_reviewed", "{\"missionId\":\"" + mission + "\",\"decision\":\"validated\"}", "50"},
                    {"assessment.mission_reviewed", "{\"missionId\":\"" + mission + "\",\"decision\":\"validated\"}", "51"},
                    {"assessment.mission_reviewed", "{\"missionId\":\"" + UUID.randomUUID() + "\",\"decision\":\"validated\"}", "-5"},
            };
            for (String[] event : events) {
                UUID id = UUID.randomUUID();
                OffsetDateTime occurred = monday.plusHours(Long.parseLong(event[2]));
                SchoolStore.execute(connection, """
                        insert into tracking.event_log (event_id, producer, sequence, type, occurred_at, learner_id,
                            subject_kind, subject_id, data)
                        values (?, split_part(?, '.', 1), ?, ?, ?, ?, 'test', 'test', ?::jsonb)
                        """, id, event[0], -ThreadLocalRandom.current().nextLong(1, Long.MAX_VALUE), event[0], occurred, learner,
                        event[1]);
                if (event[0].equals("learning.activity_progressed")) {
                    SchoolStore.execute(connection, """
                            insert into tracking.activity (enrollment_id, learner_id, at, event_id) values (?, ?, ?, ?)
                            """, enrollment, learner, occurred, id);
                }
            }
            SchoolRules.Week week = SchoolStore.week(connection, List.of(learner), monday, next).get(learner);
            assertEquals(new SchoolRules.Week(2, 2, 1, 2), week,
                    "2 séances de la semaine, 1 activité terminée + 1 bilan validé, 1 mission, 2 jours de Paris");
            assertEquals(20 + 6 + 5 + 4, week.points());
            assertEquals(SchoolRules.Week.NONE.points(), SchoolStore.week(connection, List.of(learner), next, next.plusWeeks(1))
                    .get(learner).points(), "Remis à zéro le lundi suivant");
        });
    }

    /** Genres des signaux temps réel reçus par ce compte dans la transaction. */
    private static Set<String> signals(Connection connection, UUID account) throws SQLException {
        Set<String> kinds = new java.util.HashSet<>();
        try (var query = connection.prepareStatement(
                "select payload ->> 'kind' from realtime.messages where topic = 'user:' || ?::text")) {
            query.setObject(1, account);
            try (var rows = query.executeQuery()) {
                while (rows.next()) kinds.add(rows.getString(1));
            }
        }
        return kinds;
    }

    @Test
    void lesSignauxTempsRéelVontAuxMembresDeLÉcoleEtAuxDeuxÉlèves() throws Exception {
        rolledBack(connection -> {
            try (var query = connection.prepareStatement(
                    "select to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null");
                 var rows = query.executeQuery()) {
                rows.next();
                org.junit.jupiter.api.Assumptions.assumeTrue(rows.getBoolean(1), "Realtime absent de cette base");
            }
            World world = world(connection);
            UUID outsider = UUID.randomUUID();
            // Signaux des adhésions (préparation) écartés : seuls comptent ceux des écritures qui suivent.
            SchoolStore.execute(connection, "delete from realtime.messages where topic like 'user:%'");
            SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Bonjour", UUID.randomUUID());
            for (UUID member : List.of(world.principal(), world.teacher(), world.lea(), world.nora())) {
                assertTrue(signals(connection, member).contains("school"), "Fil : chaque membre de l’école");
            }
            assertFalse(signals(connection, outsider).contains("school"));
            SchoolStore.sendPeer(connection, world.school(), world.lea(), world.nora(), "Salut", UUID.randomUUID());
            assertTrue(signals(connection, world.nora()).contains("peers"));
            assertTrue(signals(connection, world.lea()).contains("peers"));
            assertFalse(signals(connection, world.teacher()).contains("peers"), "Messages entre élèves : les deux seulement");
            ExchangeStore.send(connection, world.lea(), "teacher", world.lea(), "learner", "Une question", UUID.randomUUID(),
                    null);
            assertTrue(signals(connection, world.teacher()).contains("messages"),
                    "Fil « teacher » : aussi aux professeurs de l’école de l’élève");
        });
    }

    @Test
    void leRetraitDuClassementEstGardéEtTracéPourLAdministration() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            assertTrue(SchoolStore.setHidden(connection, learner, true));
            assertTrue(SchoolStore.setHidden(connection, learner, true));
            assertEquals(Set.of(learner), SchoolStore.hidden(connection, List.of(learner)));
            assertFalse(SchoolStore.setHidden(connection, learner, false));
            assertEquals(2, count(connection, "select count(*) from tracking.activity_log where actor_id = ? and admin_only",
                    learner), "Un changement, une entrée (pas au rejeu)");
        });
    }

    @Test
    void lEffacementAnonymiseLeJournalEtEffaceLeFilEtLesMessagesEntreÉlèves() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            var post = SchoolStore.postWall(connection, world.school(), world.nora(), "learner", "Bonjour à tous",
                    UUID.randomUUID());
            SchoolStore.postWall(connection, world.school(), world.lea(), "learner", "Bonjour à tous", UUID.randomUUID());
            SchoolStore.markWallRead(connection, world.school(), world.lea(), post.row().id());
            SchoolStore.sendPeer(connection, world.school(), world.nora(), world.lea(), "Salut Léa", UUID.randomUUID());
            SchoolStore.setHidden(connection, world.lea(), true);
            Map<String, Integer> counts = TrackingErasure.erase(connection, world.lea());
            assertTrue(counts.get("tracking.activity_log") >= 2, "Ses actions et celles qui la concernent");
            assertEquals(1, counts.get("tracking.wall_posts"));
            assertEquals(1, counts.get("tracking.school_wall_reads"), "Jusqu’où elle a lu le fil (EVO-145)");
            assertEquals(1, counts.get("tracking.peer_messages"), "Messages reçus aussi");
            assertEquals(1, counts.get("tracking.school_members"));
            assertEquals(1, counts.get("tracking.ranking_settings"));
            assertEquals(0, count(connection, "select count(*) from tracking.activity_log where actor_id = ? or learner_id = ?"
                    + " or target_id = ?", world.lea(), world.lea(), world.lea()));
            assertEquals("Compte supprimé", text(connection, """
                    select learner_name from tracking.activity_log
                    where summary = 'a accepté un élève dans l’école' and actor_id = ? and learner_id is null
                    """, world.teacher()));
            assertTrue(TrackingErasure.erase(connection, world.lea()).values().stream().allMatch(value -> value == 0),
                    "Rejouable sans effet");
        });
    }
}
