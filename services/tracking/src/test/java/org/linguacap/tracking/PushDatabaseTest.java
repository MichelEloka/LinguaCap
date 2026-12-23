package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.PushRules.Item;

/**
 * Notifications push (EVO-063, EVO-078) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : appareils enregistrés, déplacés d'un compte à l'autre, limités à 10, retirés ; file
 * remplie par la base (comptes avec appareil) et vidée par un passage (non lus, catégories masquées exclues, 12 h au
 * plus, jamais deux fois) ; effacement.
 * Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class PushDatabaseTest {
    private static final String KEY = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";

    @FunctionalInterface
    private interface Work {
        void run(Connection connection) throws Exception;
    }

    private static void rolledBack(Work work) throws Exception {
        try (Connection connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"))) {
            connection.setAutoCommit(false);
            try {
                work.run(connection);
            } finally {
                connection.rollback();
            }
        }
    }

    private static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static String endpoint(UUID user, int index) {
        return "https://fcm.googleapis.com/fcm/send/" + user + "-" + index;
    }

    private static void device(Connection connection, UUID user) throws SQLException {
        Pushes.save(connection, user, new Pushes.Subscription(endpoint(user, 0), KEY, AUTH));
    }

    private static UUID avis(Connection connection, UUID recipient, String kind, OffsetDateTime createdAt, boolean read)
            throws SQLException {
        UUID id = UUID.randomUUID();
        execute(connection, """
                insert into tracking.notifications (id, recipient_id, kind, title, body, link, created_at, read_at)
                values (?, ?, ?, ?, '', '/espace/planning', ?, ?)
                """, id, recipient, kind, "Avis " + kind, createdAt, read ? createdAt.plusMinutes(1) : null);
        return id;
    }

    private static UUID message(Connection connection, UUID learner, UUID author, String role, String channel,
                                OffsetDateTime sentAt) throws SQLException {
        UUID id = UUID.randomUUID();
        execute(connection, """
                insert into tracking.encouragements (id, learner_id, author_id, text, sent_at, channel, author_role)
                values (?, ?, ?, 'Bonjour !', ?, ?, ?)
                """, id, learner, author, sentAt, channel, role);
        return id;
    }

    @Test
    void unAppareilSuitLeDernierCompteEtDixAuPlusParCompte() throws Exception {
        rolledBack(connection -> {
            UUID lea = UUID.randomUUID();
            UUID marc = UUID.randomUUID();
            for (int index = 0; index < 12; index++) {
                Pushes.save(connection, lea, new Pushes.Subscription(endpoint(lea, index), KEY, AUTH));
            }
            assertEquals(PushRules.MAX_DEVICES, count(connection,
                    "select count(*) from tracking.push_subscriptions where user_id = ?", lea));

            String shared = endpoint(lea, 11);
            execute(connection, "update tracking.push_subscriptions set failures = 3 where endpoint = ?", shared);
            Pushes.save(connection, marc, new Pushes.Subscription(shared, KEY, AUTH));
            assertEquals(1, count(connection,
                    "select count(*) from tracking.push_subscriptions where endpoint = ? and user_id = ? and failures = 0",
                    shared, marc), "L’appareil passe au compte connecté, échecs remis à zéro");

            assertEquals(0, Pushes.remove(connection, lea, shared), "Pas l’appareil de Léa");
            assertEquals(1, Pushes.remove(connection, marc, shared));
            assertEquals(0, count(connection, "select count(*) from tracking.push_subscriptions where endpoint = ?", shared));
        });
    }

    @Test
    void laBaseMetEnFileEtUnPassageEnvoieAussitôtLesNouveautésNonLues() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            UUID nobody = UUID.randomUUID();
            UUID other = UUID.randomUUID();
            device(connection, lea);
            device(connection, teacher);
            device(connection, admin);
            execute(connection, """
                    insert into tracking.people (id, display_name, role)
                    values (?, 'Léa Martin', 'learner'), (?, 'Mme Weber', 'teacher'), (?, 'Admin', 'admin')
                    """, lea, teacher, admin);
            // EVO-144 : seuls les administrateurs qui écrivent aux utilisateurs reçoivent les messages écrits à l'équipe.
            execute(connection, "insert into tracking.account_flags (account_id, team_writer) values (?, true)", admin);
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?), (?, ?)",
                    lea, teacher, other, teacher);
            execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{path}')", lea);

            UUID fresh = avis(connection, lea, "reminder_session", now, false);
            avis(connection, lea, "planning_changed", now, true);
            avis(connection, lea, "path_ready", now, false);
            avis(connection, nobody, "reminder_session", now, false);
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", nobody),
                    "Sans appareil : rien n’entre dans la file");
            assertEquals(2, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", lea),
                    "Un avis déjà lu n’entre pas dans la file");

            UUID toLea = message(connection, lea, teacher, "teacher", "teacher", now.minusSeconds(20));
            UUID toTeacher = message(connection, lea, lea, "learner", "teacher", now.minusSeconds(15));
            UUID toTeam = message(connection, lea, lea, "learner", "team", now.minusSeconds(12));
            message(connection, other, other, "learner", "teacher", now.minusSeconds(25));
            execute(connection, """
                    insert into tracking.message_reads (learner_id, channel, reader_id, read_until) values (?, 'teacher', ?, ?)
                    """, other, teacher, now);
            UUID hidden = message(connection, lea, teacher, "teacher", "teacher", now.minusSeconds(10));
            execute(connection, "update tracking.encouragements set hidden_at = ?, hidden_by = ? where id = ?",
                    now, admin, hidden);

            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            List<Item> forLea = batch.items().get(lea);
            assertEquals(List.of(fresh, toLea), forLea.stream().map(Item::id).toList(),
                    "Non lus, catégorie affichée, message masqué exclu ; ordre d’arrivée");
            assertEquals("Nouveau message de Mme Weber", forLea.get(1).title());
            assertFalse(forLea.get(0).urgent(), "Rappel : priorité normale");
            assertTrue(forLea.get(1).urgent(), "Message : priorité haute");
            assertEquals(List.of(toTeacher), batch.items().get(teacher).stream().map(Item::id).toList(),
                    "Le message déjà lu de l’autre élève n’est pas annoncé");
            assertEquals("Nouveau message de Léa Martin", batch.items().get(teacher).get(0).title());
            assertEquals(List.of(toTeam), batch.items().get(admin).stream().map(Item::id).toList());
            assertFalse(batch.items().containsKey(nobody));
            assertEquals(1, batch.devices().get(lea).size());
            assertEquals(endpoint(lea, 0), batch.devices().get(lea).get(0).endpoint());

            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = any(?)",
                    connection.createArrayOf("uuid", new Object[] {lea, teacher, admin})), "File vidée");
            assertFalse(Pushes.collect(connection, now).batch().items().containsKey(lea), "Rien deux fois");
            UUID next = avis(connection, lea, "reminder_weekly", now, false);
            assertEquals(List.of(next), Pushes.collect(connection, now).batch().items().get(lea).stream()
                    .map(Item::id).toList(), "Passage suivant : le nouvel avis seulement");
        });
    }

    @Test
    void lÉquipeÉcritÀUnProfesseurQuiRépondAuxAdministrateursQuiOntLeDroit() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID teacher = UUID.randomUUID();
            UUID writer = UUID.randomUUID();
            UUID reader = UUID.randomUUID();
            for (UUID user : List.of(teacher, writer, reader)) device(connection, user);
            execute(connection, """
                    insert into tracking.people (id, display_name, role)
                    values (?, 'Mme Weber', 'teacher'), (?, 'Chef', 'admin'), (?, 'Admin', 'admin')
                    """, teacher, writer, reader);
            execute(connection, "insert into tracking.account_flags (account_id, team_writer) values (?, true), (?, false)",
                    writer, reader);
            UUID toTeacher = message(connection, teacher, writer, "admin", "team", now.minusSeconds(20));
            UUID reply = message(connection, teacher, teacher, "account", "team", now.minusSeconds(10));
            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            assertEquals(List.of(toTeacher), batch.items().get(teacher).stream().map(Item::id).toList());
            assertEquals("Nouveau message de l’équipe LinguaKlar", batch.items().get(teacher).get(0).title(),
                    "Jamais le nom de l’administrateur au titulaire");
            assertEquals("/espace/messages?fil=" + teacher + "/team", batch.items().get(teacher).get(0).link());
            assertEquals(List.of(reply), batch.items().get(writer).stream().map(Item::id).toList(),
                    "La réponse du professeur part chez qui a le droit messages.team");
            assertEquals("Nouveau message de Mme Weber", batch.items().get(writer).get(0).title());
            assertFalse(batch.items().containsKey(reader), "Sans le droit : rien sur l’appareil");
            assertThrows(SQLException.class, () -> message(connection, teacher, teacher, "account", "teacher", now),
                    "Le rôle account n’existe que dans le fil de l’équipe");
        });
    }

    @Test
    void aprèsUneLongueInterruptionRienDePlusVieuxQueDouzeHeures() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            device(connection, lea);
            UUID old = avis(connection, lea, "reminder_session", now, false);
            execute(connection, "update tracking.push_queue set queued_at = now() - interval '13 hours' where notification_id = ?",
                    old);
            UUID recent = avis(connection, lea, "reminder_cards", now, false);
            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            assertEquals(List.of(recent), batch.items().get(lea).stream().map(Item::id).toList());
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", lea),
                    "Le trop ancien sort aussi de la file");
        });
    }

    @Test
    void lEffacementDuCompteVideSesEnvoisEnAttente() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            device(connection, teacher);
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)", lea, teacher);
            message(connection, lea, lea, "learner", "teacher", now);
            assertEquals(1, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", teacher));
            TrackingErasure.erase(connection, lea);
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", teacher),
                    "Le message effacé de l’élève ne part plus");
        });
    }

    /**
     * EVO-135 : un compte qui se sert de LinguaKlar (battement « active » de moins de 2 minutes) ne reçoit rien sur ses
     * appareils ; ouvert mais inactif, ou parti, il les reçoit. Des envois rapprochés font une rafale : le second résume
     * les deux et remplace le premier en silence.
     */
    @Test
    void lesPushPartentHorsConnexionEtSeRegroupent() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            device(connection, lea);
            device(connection, teacher);
            PresenceResource.beat(connection, teacher, true, true);
            PresenceResource.beat(connection, lea, true, false);
            avis(connection, lea, "contract_proposed", now, false);
            avis(connection, teacher, "grading_mission", now, false);
            Pushes.Batch first = Pushes.collect(connection, now).batch();
            assertFalse(first.items().containsKey(teacher), "Connecté et actif : la cloche suffit");
            assertTrue(first.items().containsKey(lea), "Ouvert sans activité : la notification part");
            assertTrue(first.payloads().get(lea).renotify());
            assertEquals("Avis contract_proposed", first.payloads().get(lea).title());

            avis(connection, lea, "planning_updated", now, false);
            Pushes.Batch second = Pushes.collect(connection, now.plusSeconds(30)).batch();
            PushRules.Payload grouped = second.payloads().get(lea);
            assertEquals("2 nouvelles notifications", grouped.title());
            assertEquals(first.payloads().get(lea).tag(), grouped.tag(), "Même rafale : même notification");
            assertFalse(grouped.renotify(), "Remplacée sans sonner de nouveau");
            avis(connection, lea, "path_ready", now, false);
            PushRules.Payload later = Pushes.collect(connection, now.plusMinutes(5)).batch().payloads().get(lea);
            assertEquals("Avis path_ready", later.title(), "Après 2 minutes : nouvelle rafale");
            assertTrue(later.renotify());
        });
    }

    /** EVO-135 : questions sur le cours, messages entre élèves et « À traiter » entrent aussi dans la file. */
    @Test
    void questionsMessagesEntreElevesEtATraiterPartentAussi() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            UUID nora = UUID.randomUUID();
            for (UUID user : List.of(lea, teacher, admin, nora)) device(connection, user);
            execute(connection, """
                    insert into tracking.people (id, display_name, role)
                    values (?, 'Léa Martin', 'learner'), (?, 'Mme Weber', 'teacher'), (?, 'Admin', 'admin'), (?, 'Nora', 'learner')
                    """, lea, teacher, admin, nora);
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)", lea, teacher);
            UUID question = UUID.randomUUID();
            execute(connection, """
                    insert into tracking.course_questions (id, learner_id, language_id, level_code, track_version_id, activity_id,
                        activity_title, anchor_kind, context, client_id)
                    values (?, ?, 'de', 'A1', ?, 'au-cafe', 'Au café', 'activity', 'library', ?)
                    """, question, lea, UUID.randomUUID(), UUID.randomUUID());
            execute(connection, """
                    insert into tracking.course_question_messages (question_id, author_id, author_role, text) values (?, ?, 'learner', 'Pourquoi ?')
                    """, question, lea);
            execute(connection, """
                    insert into tracking.course_question_messages (question_id, author_id, author_role, text) values (?, ?, 'teacher', 'Parce que.')
                    """, question, teacher);
            execute(connection, """
                    insert into tracking.peer_messages (school_id, sender_id, recipient_id, text, client_id) values (?, ?, ?, 'Salut', ?)
                    """, UUID.randomUUID(), nora, lea, UUID.randomUUID());
            Pushes.queueTodo(connection, PushRules.todo("identity.invitation_review_requested", null));
            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            assertEquals(List.of("Nouvelle question de Léa Martin"), batch.items().get(teacher).stream().map(Item::title).toList());
            assertEquals(List.of("Réponse à votre question", "Nouveau message de Nora"),
                    batch.items().get(lea).stream().map(Item::title).toList());
            assertEquals("/espace/questions", batch.items().get(lea).get(0).link());
            assertEquals("/espace/messages?onglet=personnes&eleve=" + nora, batch.items().get(lea).get(1).link(),
                    "EVO-146 : la conversation avec l’expéditeur");
            assertTrue(batch.items().get(admin).stream().anyMatch(item -> item.title().equals("Nouveau compte invité à valider")),
                    "« À traiter » de l’administration");
            assertFalse(batch.items().containsKey(nora), "Jamais à l’auteur");
        });
    }

    /**
     * EVO-138 : message d'un groupe à chaque membre qui a un appareil (jamais l'auteur, sans le texte), relu avant l'envoi
     * (déjà lu ou masqué : rien) ; début d'un quiz en direct aux élèves de la partie (jamais l'animateur, « Jeux et
     * défis » masqué : rien) ; demande pour rejoindre une école au principal.
     */
    @Test
    void messagesDeGroupeQuizEnDirectEtDemandesDEcolePartentAussi() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID nora = UUID.randomUUID();
            UUID lea = UUID.randomUUID();
            UUID marc = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            for (UUID user : List.of(nora, lea, marc, teacher)) device(connection, user);
            execute(connection, """
                    insert into tracking.people (id, display_name, role)
                    values (?, 'Nora B.', 'learner'), (?, 'Léa M.', 'learner'), (?, 'Marc D.', 'learner'), (?, 'Mme Weber', 'teacher')
                    """, nora, lea, marc, teacher);
            UUID group = UUID.randomUUID();
            execute(connection, "insert into tracking.chat_groups (id, kind, name, created_by) values (?, 'group', 'Les 3e B', ?)",
                    group, nora);
            execute(connection, """
                    insert into tracking.chat_group_members (group_id, member_id, role)
                    values (?, ?, 'owner'), (?, ?, 'member'), (?, ?, 'member')
                    """, group, nora, group, lea, group, marc);
            UUID first = UUID.randomUUID();
            execute(connection, """
                    insert into tracking.chat_group_messages (id, group_id, author_id, text, client_id) values (?, ?, ?, 'Secret', ?)
                    """, first, group, nora, UUID.randomUUID());
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", nora),
                    "Jamais à l’auteur");
            assertEquals(2, count(connection, "select count(*) from tracking.push_queue where kind = 'group_message'"));
            execute(connection, "update tracking.chat_group_members set read_until = now() + interval '1 minute' where member_id = ?",
                    marc);
            execute(connection, """
                    insert into tracking.chat_group_messages (group_id, author_id, text, client_id, hidden_at, hidden_by)
                    values (?, ?, 'Masqué', ?, now(), ?)
                    """, group, nora, UUID.randomUUID(), teacher);
            assertEquals(2, count(connection, "select count(*) from tracking.push_queue where kind = 'group_message'"),
                    "Message masqué : rien en file");

            UUID game = UUID.randomUUID();
            String code = String.format("%06d", new java.util.Random().nextInt(1_000_000));
            execute(connection, """
                    insert into assessment.live_games (id, host_id, scope_kind, scope_id, scope_name, title, level_code, code,
                        questions, roster, expires_at)
                    values (?, ?, 'class', ?, '3e B', 'Les couleurs', 'A1', ?, '[{"prompt": "Rot ?"}]'::jsonb,
                        jsonb_build_array(jsonb_build_object('id', ?::text, 'name', 'Léa M.'),
                                          jsonb_build_object('id', ?::text, 'name', 'Marc D.')),
                        now() + interval '2 hours')
                    """, game, teacher, UUID.randomUUID(), code, lea.toString(), marc.toString());
            execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, array['game'])", marc);
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ? and kind = 'game_live'",
                    teacher), "Jamais à l’animateur");

            UUID school = UUID.randomUUID();
            execute(connection, "insert into tracking.schools (id, name, status, principal_id) values (?, 'École Goethe', 'active', ?)",
                    school, teacher);
            Pushes.queueTodo(connection, List.of(new PushRules.Todo(null, false, school, lea, "todo_school_requests",
                    "Un élève demande à rejoindre votre école", "Ouvrez les demandes.", "/espace/ecole?onglet=demandes")));

            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            List<Item> leaItems = batch.items().get(lea);
            assertEquals(List.of("Nouveau message dans « Les 3e B »", "Un quiz commence : Les couleurs"),
                    leaItems.stream().map(Item::title).toList());
            assertFalse(leaItems.get(0).body().contains("Secret"), "Jamais le texte du message");
            assertEquals("/espace/messages?groupe=" + group, leaItems.get(0).link());
            assertEquals("/espace/quiz/rejoindre?code=" + code, leaItems.get(1).link());
            assertEquals(PushRules.LIVE_TTL, leaItems.get(1).ttl());
            assertFalse(batch.items().containsKey(marc), "Groupe déjà lu, « Jeux et défis » masqué : rien");
            assertEquals(List.of("Un élève demande à rejoindre votre école"),
                    batch.items().get(teacher).stream().map(Item::title).toList(), "Le principal");
        });
    }

    /**
     * EVO-138 : « À traiter » suivis. Premier relevé : point de départ ; hausse : une annonce au compte ; ce que la cloche
     * a montré n'est pas annoncé ; un compte relevé il y a moins de 20 s n'est pas relu.
     */
    @Test
    void chaqueNouvelATraiterEstAnnonceUneFoisHorsConnexion() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID teacher = UUID.randomUUID();
            device(connection, teacher);
            execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Mme Weber', 'teacher')", teacher);
            assertTrue(AttentionWatch.candidates(connection, now).stream().anyMatch(item -> item.id().equals(teacher)));

            assertEquals(0, AttentionWatch.record(connection, java.util.Map.of(teacher, java.util.Map.of("corrections", 1)), now),
                    "Premier relevé : rien d’annoncé");
            assertFalse(AttentionWatch.candidates(connection, now.plusSeconds(5)).stream().anyMatch(item -> item.id().equals(teacher)),
                    "Relevé il y a moins de 20 s");
            assertEquals(1, AttentionWatch.record(connection, java.util.Map.of(teacher, java.util.Map.of("corrections", 3)),
                    now.plusSeconds(30)));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.push_queue where recipient_id = ? and kind = 'todo_corrections'
                      and title = '2 nouvelles remises à corriger' and link = '/espace/corrections'
                    """, teacher));
            AttentionWatch.remember(connection, teacher, java.util.Map.of("corrections", 5));
            assertEquals(0, AttentionWatch.record(connection, java.util.Map.of(teacher, java.util.Map.of("corrections", 5)),
                    now.plusSeconds(60)), "Vu dans la cloche : pas d’annonce");
            assertEquals(0, AttentionWatch.record(connection, java.util.Map.of(teacher, java.util.Map.of("corrections", 4)),
                    now.plusSeconds(90)), "Une baisse n’annonce rien");
            assertEquals(1, AttentionWatch.record(connection, java.util.Map.of(teacher, java.util.Map.of("corrections", 5)),
                    now.plusSeconds(120)), "Puis une nouvelle remise est annoncée");
            TrackingErasure.erase(connection, teacher);
            assertEquals(0, count(connection, "select count(*) from tracking.push_attention where user_id = ?", teacher));
        });
    }
}
