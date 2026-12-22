package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.identity.FollowerRules.Caller;

/**
 * Suiveurs, annuaire et demandes de suivi (vague 4) contre une vraie base (toutes les migrations appliquées), dans une
 * transaction annulée à la fin : invitation sans énumération des adresses, quatrième lien refusé, lien imposé, accord
 * avec déclaration de majorité, activation qui rattache les liens, état servi aux autres services, expiration,
 * effacement ; annuaire filtré, seconde demande refusée, acceptation (rattachement, correcteur clos, relais rejoué
 * une seule fois), expiration et retrait d'office ; testeurs (EVO-058) : suiveurs invités par un testeur, annuaire et
 * demande de suivi vers un professeur de test. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class FollowerDatabaseTest {
    private static final String BIO = "Professeure d’allemand depuis douze ans, j’accompagne des adultes vers le B2 "
            + "avec des séances courtes et régulières.";

    /** Relais vers Apprentissage simulé : statuts renvoyés dans l'ordre, appels comptés. */
    static final class Relay extends TeacherRequestStore {
        final List<Integer> statuses = new ArrayList<>();
        final List<UUID> calls = new ArrayList<>();

        @Override int relay(UUID actorId, Handover handover, String requestId) {
            calls.add(handover.requestId());
            return statuses.isEmpty() ? 200 : statuses.remove(0);
        }
    }

    private Connection connection;
    private IdentityStore identities;
    private FollowerStore followers;
    private Relay requests;
    private DeletionStore deletions;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        IdentityDatabaseTest.OneConnection db = new IdentityDatabaseTest.OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        followers = new FollowerStore();
        followers.db = db;
        followers.identities = identities;
        requests = new Relay();
        requests.db = db;
        requests.identities = identities;
        deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = new ObjectMapper();
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    // ---- Outils ----

    private void execute(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private int number(String sql, Object... parameters) throws SQLException {
        return Integer.parseInt(text(sql, parameters));
    }

    private int events(String type, UUID subject) throws SQLException {
        return number("select count(*) from identity.outbox_events where type = ? and subject_id = ?", type,
                subject.toString());
    }

    private String eventData(String type, UUID subject, String field) throws SQLException {
        return text("""
                select data->>? from identity.outbox_events where type = ? and subject_id = ?
                order by occurred_at desc limit 1
                """, field, type, subject.toString());
    }

    private UUID profile(String role, String status, UUID teacherId) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into identity.profiles (id, display_name, role, teacher_id, status, email, language_id)
                values (?, ?, ?, ?, ?, ?, ?)
                """, id, "Test " + role, role, teacherId, status, id.toString().substring(0, 8) + "@test.example.org",
                "learner".equals(role) ? "de" : null);
        return id;
    }

    private UUID learner() throws SQLException {
        return profile("learner", "active", null);
    }

    /** Professeur accueilli, disponible pour l'allemand (A1 à B1), avec sa capacité et sa présentation. */
    private UUID teacher(Integer maxLearners, String bio, boolean accepting) throws SQLException {
        UUID id = profile("teacher", "active", null);
        execute("update identity.profiles set bio = ? where id = ?", bio, id);
        execute("""
                insert into identity.teacher_profiles
                    (profile_id, languages, levels, max_learners, grading_delay_hours, bio, onboarded_at,
                     accepting_new_students, course_creation_mode)
                values (?, array['de'], array['A1', 'A2', 'B1'], ?, 48, ?, now(), ?, 'self')
                """, id, maxLearners, bio, accepting);
        return id;
    }

    private Account account(UUID id) {
        return identities.findAccount(id);
    }

    private static Caller caller(Account account) {
        return new Caller(account.id(), account.role(), account.tester());
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private UUID linkOf(UUID learnerId, String email) throws SQLException {
        String id = text("select id from identity.follower_links where learner_id = ? and email_hash = ?", learnerId,
                FollowerRules.emailHash(email));
        return id == null ? null : UUID.fromString(id);
    }

    private int openLinks(UUID learnerId) throws SQLException {
        return number("""
                select count(*) from identity.follower_links
                where learner_id = ? and status in ('invited', 'pending_learner', 'active')
                """, learnerId);
    }

    /**
     * Première connexion du suiveur invité : son compte est créé, ses liens lui sont rattachés, et account_activated
     * (rôle follower) le projette chez Suivi comme tout autre compte.
     */
    private UUID activate(String email) throws SQLException {
        UUID id = UUID.randomUUID();
        Account follower = identities.activate(id, email, "");
        // EVO-134 : suiveur invité par un élève ou un professeur, validé par l'administration avant d'ouvrir.
        InvitationReviewDatabaseTest.approveInvited(identities, id);
        assertNotNull(follower);
        assertEquals("follower", follower.role());
        assertEquals(1, events("identity.account_activated", id));
        assertEquals("follower", eventData("identity.account_activated", id, "role"));
        return id;
    }

    // ---- Suiveurs ----

    @Test
    void lEleveInviteSesSuiveursSansQueLAdresseSoitReveleeEtPasPlusDeTrois() throws SQLException {
        Account learner = account(learner());
        Caller self = caller(learner);
        FollowerStore.Delivery first = followers.invite(self, learner.id(), "maman@test.example.org", "Maman",
                "parent", "");
        assertNotNull(first);
        assertEquals("follower", text("select role from identity.invitations where id = ?", first.invitationId()));
        assertEquals(learner.id().toString(),
                text("select follow_learner_id from identity.invitations where id = ?", first.invitationId()));
        UUID link = linkOf(learner.id(), "maman@test.example.org");
        assertEquals("invited", text("select status from identity.follower_links where id = ?", link));
        assertEquals(1, events("identity.follower_invited", link));
        assertEquals("learner", eventData("identity.follower_invited", link, "actorRole"));

        // Même adresse : aucun second lien, aucune nouvelle invitation (la route répond toujours le même message).
        followers.invite(self, learner.id(), "maman@test.example.org", "Maman bis", "parent", "");
        assertEquals(1, openLinks(learner.id()));
        assertEquals(1, number("select count(*) from identity.invitations where email = 'maman@test.example.org'"));

        // Adresse d'un compte d'un autre rôle : un lien qui n'aboutira pas, rien d'envoyé, le compte n'est pas touché.
        UUID teacherId = profile("teacher", "active", null);
        String teacherEmail = text("select email from identity.profiles where id = ?", teacherId);
        assertNull(followers.invite(self, learner.id(), teacherEmail, "Prof", "other", ""));
        UUID dead = linkOf(learner.id(), teacherEmail);
        assertNull(text("select coalesce(follower_id, invitation_id) from identity.follower_links where id = ?", dead));
        assertEquals(0, number("select count(*) from identity.invitations where email = ?", teacherEmail));
        assertEquals("teacher", text("select role from identity.profiles where id = ?", teacherId));

        followers.invite(self, learner.id(), "tuteur@test.example.org", "Tuteur", "tutor", "");
        assertEquals(3, openLinks(learner.id()));
        assertEquals(409, status(() -> followers.invite(self, learner.id(), "oncle@test.example.org", "Oncle", "other",
                "")));
        // Un autre élève, un suiveur ou un professeur sans lien n'invitent pas pour cet élève.
        Account other = account(learner());
        assertEquals(403, status(() -> followers.invite(caller(other), learner.id(), "x@test.example.org", "X",
                "other", "")));
        assertEquals(403, status(() -> followers.invite(caller(account(teacherId)), learner.id(), "x@test.example.org",
                "X", "other", "")));

        // Le retrait libère une place ; un lien retiré peut être réinvité.
        followers.learnerDecision(learner, dead, "revoke", "");
        assertEquals(2, openLinks(learner.id()));
        assertEquals("learner", text("select ended_reason from identity.follower_links where id = ?", dead));
    }

    @Test
    void unLienImposeExigeLaMajoriteEtNeSeRetirePasParLEleveNiLeSuiveur() throws SQLException {
        Account teacher = account(profile("teacher", "active", null));
        Account learner = account(profile("learner", "active", teacher.id()));
        // Moins de 15 ans : l'accord d'un parent confirmé par l'auteur est exigé (EVO-089), puis gardé à l'historique.
        assertEquals(400, status(() -> followers.setUnder15(caller(teacher), learner.id(), true, null, "")));
        assertEquals(0, events("identity.learner_under_fifteen_changed", learner.id()));
        assertTrue(followers.setUnder15(caller(teacher), learner.id(), true, true, ""));
        assertFalse(followers.setUnder15(caller(teacher), learner.id(), true, null, ""));
        assertEquals(1, events("identity.learner_under_fifteen_changed", learner.id()));
        assertEquals("true", eventData("identity.learner_under_fifteen_changed", learner.id(), "parentalConsent"));
        Account stranger = account(profile("teacher", "active", null));
        assertEquals(403, status(() -> followers.setUnder15(caller(stranger), learner.id(), false, null, "")));

        followers.invite(caller(teacher), learner.id(), "papa@test.example.org", "Papa", "parent", "");
        UUID link = linkOf(learner.id(), "papa@test.example.org");
        assertEquals("true", text("select imposed::text from identity.follower_links where id = ?", link));

        // Activation du compte : le lien lui est rattaché ; le suiveur n'est pas du personnel.
        UUID followerId = activate("papa@test.example.org");
        Account follower = account(followerId);
        assertEquals(followerId.toString(), text("select follower_id from identity.follower_links where id = ?", link));
        assertTrue(follower.permissions().isEmpty());
        assertEquals(403, status(() -> AccountRules.checkLearnerView(follower, learner)));
        assertEquals(403, status(() -> followers.invite(caller(follower), learner.id(), "y@test.example.org", "Y",
                "other", "")));
        assertEquals(403, status(() -> followers.staffRevoke(caller(follower), learner.id(), link, "")));
        // Avant son accord, le suiveur n'a pas accès : l'état servi reste « invited ».
        assertEquals("invited", followers.latest(followerId, learner.id()).internal().status());

        assertEquals(400, status(() -> followers.followerAccept(follower, link, null, "")));
        assertEquals(400, status(() -> followers.followerAccept(follower, link, false, "")));
        FollowerStore.LinkRow accepted = followers.followerAccept(follower, link, true, "");
        assertEquals("active", accepted.status());
        assertNotNull(text("select adult_declared_at from identity.profiles where id = ?", followerId));
        assertEquals(1, events("identity.follower_linked", link));
        // Un autre compte ne décide pas de ce lien.
        Account otherLearner = account(learner());
        assertEquals(404, status(() -> followers.followerLeave(otherLearner, link, "")));

        assertEquals(403, status(() -> followers.learnerDecision(learner, link, "revoke", "")));
        assertEquals(403, status(() -> followers.followerLeave(follower, link, "")));

        // État servi à Suivi et Apprentissage : actif, puis suspendu si un compte est désactivé.
        FollowInternalResource.FollowLink internal = followers.latest(followerId, learner.id()).internal();
        assertEquals("active", internal.status());
        assertTrue(internal.imposed());
        assertEquals("de", internal.learnerLanguageId());
        execute("update identity.profiles set status = 'disabled', disabled_at = now() where id = ?", followerId);
        assertEquals(FollowerRules.SUSPENDED, followers.latest(followerId, learner.id()).internal().status());
        execute("update identity.profiles set status = 'active', disabled_at = null where id = ?", followerId);

        // Le référent retire le lien imposé.
        FollowerStore.LinkRow revoked = followers.staffRevoke(caller(teacher), learner.id(), link, "");
        assertEquals("revoked", revoked.status());
        assertEquals("staff", revoked.endedReason());
        assertEquals("teacher", eventData("identity.follower_unlinked", link, "actorRole"));
        // Rejeu : rien de plus.
        followers.staffRevoke(caller(teacher), learner.id(), link, "");
        assertEquals(1, events("identity.follower_unlinked", link));
    }

    @Test
    void unSuiveurProposeAttendLAccordDeLEleveEtUnCompteExistantEstRattache() throws SQLException {
        Account admin = account(profile("admin", "active", null));
        Account learner = account(learner());
        followers.invite(caller(admin), learner.id(), "marraine@test.example.org", "Marraine", "other", "");
        UUID link = linkOf(learner.id(), "marraine@test.example.org");
        assertEquals("false", text("select imposed::text from identity.follower_links where id = ?", link));
        UUID followerId = activate("marraine@test.example.org");
        Account follower = account(followerId);
        assertEquals("pending_learner", followers.followerAccept(follower, link, true, "").status());
        assertEquals(0, events("identity.follower_linked", link));
        FollowerStore.LinkRow agreed = followers.learnerDecision(learner, link, "accept", "");
        assertEquals("active", agreed.status());
        assertEquals(1, events("identity.follower_linked", link));

        // Un second élève invite la même personne : son compte suiveur reçoit le lien, sans nouvelle invitation.
        Account brother = account(learner());
        assertNull(followers.invite(caller(brother), brother.id(), "marraine@test.example.org", "Marraine", "other", ""));
        UUID second = linkOf(brother.id(), "marraine@test.example.org");
        assertEquals(followerId.toString(), text("select follower_id from identity.follower_links where id = ?", second));
        // Déclaration de majorité déjà faite : l'accord suffit.
        assertEquals("active", followers.followerAccept(follower, second, null, "").status());
        assertEquals(2, followers.ofFollower(followerId).size());
        assertEquals(1, number("select count(*) from identity.invitations where email = 'marraine@test.example.org'"));
    }

    @Test
    void lesLiensEchusExpirentEtLEffacementEstComplet() throws SQLException {
        Account learner = account(learner());
        Account sister = account(learner());
        followers.invite(caller(learner), learner.id(), "parent@test.example.org", "Parent", "parent", "");
        followers.invite(caller(sister), sister.id(), "parent@test.example.org", "Parent", "parent", "");
        followers.invite(caller(learner), learner.id(), "voisin@test.example.org", "Voisin", "other", "");
        UUID stale = linkOf(learner.id(), "voisin@test.example.org");
        execute("update identity.follower_links set expires_at = now() - interval '1 minute' where id = ?", stale);
        assertEquals("expired", followers.find(stale).liveStatus());
        assertEquals(1, followers.expire(""));
        assertEquals("expired", text("select status from identity.follower_links where id = ?", stale));
        assertEquals("expired", eventData("identity.follower_unlinked", stale, "reason"));
        assertEquals(0, followers.expire(""));

        // Effacement de l'élève : ses liens et ses invitations de suiveur partent ; l'invitation partagée avec sa sœur
        // lui est confiée et reste utilisable.
        execute("update identity.profiles set under_15 = true where id = ?", learner.id());
        UUID shared = UUID.fromString(text("select id from identity.invitations where email = 'parent@test.example.org'"));
        var counts = deletions.anonymize(learner.id(), learner.id(), "");
        assertEquals(1, counts.get("followerInvitationsReassigned"));
        assertEquals(0, number("select count(*) from identity.follower_links where learner_id = ?", learner.id()));
        assertEquals(sister.id().toString(),
                text("select follow_learner_id from identity.invitations where id = ?", shared));
        assertEquals(1, openLinks(sister.id()));
        assertEquals(0, number("select count(*) from identity.invitations where follow_learner_id = ?", learner.id()));
        assertEquals("false", text("select under_15::text from identity.profiles where id = ?", learner.id()));

        // Effacement du suiveur : son lien actif se ferme (événement « erasure » pour l'élève), plus aucune trace.
        UUID followerId = activate("parent@test.example.org");
        UUID link = linkOf(sister.id(), "parent@test.example.org");
        followers.followerAccept(account(followerId), link, true, "");
        deletions.anonymize(followerId, followerId, "");
        assertEquals("erasure", eventData("identity.follower_unlinked", link, "reason"));
        assertEquals(0, number("select count(*) from identity.follower_links where follower_id = ? or learner_id = ?",
                followerId, sister.id()));
        assertNull(text("select adult_declared_at from identity.profiles where id = ?", followerId));
        assertEquals(0, number("select count(*) from identity.invitations where email = 'parent@test.example.org'"));
        assertNull(followers.latest(followerId, sister.id()));
    }

    // ---- Annuaire et demandes de suivi ----

    @Test
    void lAnnuaireNeListeQueLesFichesCompletesAvecDesPlaces() throws SQLException {
        UUID open = teacher(10, BIO, true);
        UUID few = teacher(2, BIO, true);
        UUID full = teacher(1, BIO, true);
        profile("learner", "active", full);
        UUID shortBio = teacher(10, "Bonjour.", true);
        UUID notAccepting = teacher(10, BIO, false);
        UUID hidden = teacher(10, BIO, true);
        Account admin = account(profile("admin", "active", null));
        requests.setHidden(admin.id(), hidden, true, "Présentation à revoir", "");
        assertEquals(1, events("identity.directory_visibility_changed", hidden));
        Set<UUID> mine = Set.of(open, few, full, shortBio, notAccepting, hidden);

        List<UUID> listed = TeacherRequestRules.directory(requests.activeTeachers(), "de", null,
                        java.time.LocalDate.now(), UUID.randomUUID()).stream()
                .map(TeacherRequestRules.TeacherFacts::id).filter(mine::contains).toList();
        assertEquals(List.of(open, few), listed);
        assertEquals("few", TeacherRequestRules.availability(requests.teacher(few)));
        assertEquals(List.of("full"), TeacherRequestRules.reasons(requests.teacher(full)));
        assertEquals(List.of("short_bio"), TeacherRequestRules.reasons(requests.teacher(shortBio)));
        assertEquals(List.of("not_accepting"), TeacherRequestRules.reasons(requests.teacher(notAccepting)));
        assertEquals(List.of("hidden"), TeacherRequestRules.reasons(requests.teacher(hidden)));
        assertEquals("Présentation à revoir", requests.teacher(hidden).hiddenReason());

        requests.setHidden(admin.id(), hidden, false, null, "");
        assertTrue(TeacherRequestRules.reasons(requests.teacher(hidden)).isEmpty());
        assertNull(requests.teacher(learner()));
    }

    @Test
    void uneDemandeAcceptéeRattacheLEleveEtLeRelaisEstRejoueUneSeuleFois() throws SQLException {
        UUID teacherId = teacher(10, BIO, true);
        UUID otherTeacher = teacher(10, BIO, true);
        Account learner = account(learner());
        UUID reviewer = profile("staff", "active", null);
        execute("insert into identity.reviewer_assignments (learner_id, reviewer_id, assigned_by) values (?, ?, ?)",
                learner.id(), reviewer, reviewer);

        TeacherRequestStore.RequestRow request = requests.create(learner, teacherId, "Bonjour, je vise le B1.", "");
        assertEquals("pending", request.status());
        assertEquals("de", request.languageId());
        assertEquals(1, events("identity.teacher_request_created", request.id()));
        assertEquals(409, status(() -> requests.create(learner, otherTeacher, "", "")));
        assertEquals(1, requests.counts(teacherId).pending());
        assertEquals(0, requests.counts(teacherId).overdue());
        execute("update identity.teacher_requests set created_at = now() - interval '6 days' where id = ?", request.id());
        assertEquals(1, requests.counts(teacherId).overdue());
        // Ni un autre professeur, ni l'élève ne décident de la demande d'un autre.
        assertEquals(404, status(() -> requests.accept(account(otherTeacher), request.id(), "")));

        // Le relais vers Apprentissage échoue une première fois (503) : l'acceptation reste faite, le relais attend.
        requests.statuses.add(503);
        TeacherRequestStore.RequestRow accepted = requests.accept(account(teacherId), request.id(), "");
        assertEquals("accepted", accepted.status());
        assertFalse(requests.handover(teacherId, new TeacherRequestStore.Handover(accepted.id(), learner.id(),
                teacherId), ""));
        assertEquals(teacherId.toString(), text("select teacher_id from identity.profiles where id = ?", learner.id()));
        assertNotNull(text("select ended_at from identity.reviewer_assignments where learner_id = ?", learner.id()));
        assertEquals("request", eventData("identity.teacher_assigned", learner.id(), "source"));
        assertEquals(1, events("identity.teacher_request_accepted", request.id()));
        assertEquals(409, status(() -> requests.accept(account(teacherId), request.id(), "")));

        // Rejeu du traitement quotidien : une fois, puis plus rien à relayer.
        List<TeacherRequestStore.Handover> pending = requests.pendingHandovers(10);
        assertEquals(List.of(request.id()), pending.stream().map(TeacherRequestStore.Handover::requestId)
                .filter(request.id()::equals).toList());
        assertTrue(requests.handover(teacherId, pending.stream().filter(h -> h.requestId().equals(request.id()))
                .findFirst().orElseThrow(), ""));
        assertNotNull(text("select handover_at from identity.teacher_requests where id = ?", request.id()));
        assertTrue(requests.pendingHandovers(10).stream().noneMatch(h -> h.requestId().equals(request.id())));
        assertEquals(2, requests.calls.stream().filter(request.id()::equals).count());

        // L'élève accompagné ne voit plus l'annuaire et ne demande plus de suivi.
        Account accompanied = account(learner.id());
        assertEquals(403, status(() -> TeacherRequestRules.checkDirectoryReader(accompanied)));
        assertEquals(409, status(() -> requests.create(accompanied, otherTeacher, "", "")));
    }

    @Test
    void uneDemandeExpireEstRefuseeOuRetireeDOffice() throws SQLException {
        UUID teacherId = teacher(10, BIO, true);
        Account learner = account(learner());
        TeacherRequestStore.RequestRow first = requests.create(learner, teacherId, "", "");
        execute("update identity.teacher_requests set expires_at = now() - interval '1 minute' where id = ?", first.id());
        assertEquals("expired", requests.find(first.id()).liveStatus());
        assertEquals(0, requests.counts(teacherId).pending());
        assertEquals(409, status(() -> requests.accept(account(teacherId), first.id(), "")));
        assertEquals(1, requests.expire(""));
        assertEquals(1, events("identity.teacher_request_expired", first.id()));

        TeacherRequestStore.RequestRow second = requests.create(learner, teacherId, "", "");
        TeacherRequestStore.RequestRow declined = requests.decline(account(teacherId), second.id(), "levels",
                "Je n’enseigne pas encore ce niveau.", "");
        assertEquals("declined", declined.status());
        assertEquals("levels", eventData("identity.teacher_request_declined", second.id(), "reason"));

        // Troisième demande en 30 jours : permise ; l'administration rattache l'élève, la demande est retirée.
        TeacherRequestStore.RequestRow third = requests.create(learner, teacherId, "", "");
        assertEquals(409, status(() -> requests.create(learner, teacherId, "", "")));
        Account admin = account(profile("admin", "active", null));
        identities.assignTeacher(admin.id(), learner.id(), teacher(10, BIO, true), "");
        assertEquals("withdrawn", requests.find(third.id()).status());
        assertEquals("assigned", eventData("identity.teacher_request_withdrawn", third.id(), "reason"));
        assertEquals("admin", eventData("identity.teacher_assigned", learner.id(), "source"));

        // Un autre élève demande à ce professeur, qui est supprimé : la demande est retirée puis effacée.
        Account other = account(learner());
        TeacherRequestStore.RequestRow pending = requests.create(other, teacherId, "Merci !", "");
        requests.setHidden(admin.id(), teacherId, true, "Motif interne", "");
        deletions.anonymize(teacherId, admin.id(), "");
        assertEquals("erasure", eventData("identity.teacher_request_withdrawn", pending.id(), "reason"));
        assertEquals(0, number("select count(*) from identity.teacher_requests where teacher_id = ? or learner_id = ?",
                teacherId, teacherId));
        assertNull(text("select directory_hidden_reason from identity.teacher_profiles where profile_id = ?", teacherId));
        // Effacement de l'élève : ses demandes partent aussi.
        deletions.anonymize(learner.id(), learner.id(), "");
        assertEquals(0, number("select count(*) from identity.teacher_requests where learner_id = ?", learner.id()));
    }

    @Test
    void lExportNeContientNiAdresseNiMessageDeLEleveChezLeProfesseur() throws SQLException {
        // Contrôle de la requête d'export : les colonnes lues existent et le message reste chez l'élève.
        UUID teacherId = teacher(10, BIO, true);
        Account learner = account(learner());
        requests.create(learner, teacherId, "Message privé", "");
        followers.invite(caller(learner), learner.id(), "mamie@test.example.org", "Mamie", "parent", "");
        PersonalExport export = new PersonalExport();
        export.db = identities.db;
        export.json = new ObjectMapper();
        var learnerPart = export.json.createObjectNode();
        var teacherPart = export.json.createObjectNode();
        identities.db.read("export", c -> {
            invokeIdentityPart(export, c, learner, learnerPart);
            invokeIdentityPart(export, c, account(teacherId), teacherPart);
            return null;
        });
        assertEquals("Mamie", learnerPart.path("followers").path(0).path("displayName").asText());
        assertEquals("Message privé", learnerPart.path("teacherRequests").path(0).path("message").asText());
        assertFalse(learnerPart.path("account").path("under15").asBoolean());
        String learnerText = learnerPart.toString();
        assertFalse(learnerText.contains("mamie@test.example.org"));
        assertFalse(learnerText.contains("/storage/v1/object/"));
        assertTrue(teacherPart.path("teacherRequests").path(0).path("message").isMissingNode());
        assertFalse(teacherPart.toString().contains("Message privé"));
        assertEquals(learner.displayName(), teacherPart.path("teacherRequests").path(0).path("learnerName").asText());
    }

    private static void invokeIdentityPart(PersonalExport export, Connection connection, Account account,
                                           com.fasterxml.jackson.databind.node.ObjectNode target) throws SQLException {
        export.identityPart(connection, account, target);
    }

    // ---- Testeurs et comptes de test (EVO-058) ----

    @Test
    void lesSuiveursInvitesParUnTesteurSontDesComptesDeTestEtUneLiaisonNeChangeAucunDrapeau() throws SQLException {
        Account admin = account(profile("admin", "active", null));
        UUID testerId = learner();
        identities.updateTesting(admin.id(), testerId, true, true, "");
        Account tester = account(testerId);
        FollowerStore.Delivery delivery = followers.invite(caller(tester), testerId, "papi@test.example.org", "Papi",
                "parent", "");
        assertNotNull(delivery);
        assertEquals("true", text("select test_account::text from identity.invitations where id = ?",
                delivery.invitationId()));
        Account papi = account(activate("papi@test.example.org"));
        assertTrue(papi.tester());
        assertTrue(papi.testAccount());

        // Un vrai élève invite un vrai suiveur ; le testeur qui l'invite ensuite ne fait que s'y lier.
        Account real = account(learner());
        FollowerStore.Delivery realDelivery = followers.invite(caller(real), real.id(), "mamie@test.example.org",
                "Mamie", "parent", "");
        assertEquals("false", text("select test_account::text from identity.invitations where id = ?",
                realDelivery.invitationId()));
        UUID mamie = activate("mamie@test.example.org");
        assertNull(followers.invite(caller(tester), testerId, "mamie@test.example.org", "Mamie", "parent", ""));
        Account linked = account(mamie);
        assertFalse(linked.tester());
        assertFalse(linked.testAccount());

        // Invitation close d'un autre rôle reprise par le testeur : recalculée avec lui.
        String reused = "reprise@test.example.org";
        execute("""
                insert into identity.invitations (id, email, display_name, role, invited_by, expires_at, test_account)
                values (?, ?, 'Ancien', 'learner', ?, now() - interval '1 day', false)
                """, UUID.randomUUID(), reused, admin.id());
        FollowerStore.Delivery taken = followers.invite(caller(tester), testerId, reused, "Tonton", "other", "");
        assertEquals("true", text("select test_account::text from identity.invitations where id = ?",
                taken.invitationId()));
    }

    @Test
    void unProfesseurDeTestNEstVuQueDesTesteursEtUnVraiCompteNeLuiDemandePasDeSuivi() throws SQLException {
        Account admin = account(profile("admin", "active", null));
        UUID real = teacher(10, BIO, true);
        UUID test = teacher(10, BIO, true);
        identities.updateTesting(admin.id(), test, true, true, "");
        Set<UUID> mine = Set.of(real, test);
        assertTrue(requests.teacher(test).testAccount());
        assertFalse(requests.teacher(real).testAccount());
        assertTrue(TeacherRequestRules.card(requests.teacher(test)).testAccount());

        Account learner = account(learner());
        UUID testLearnerId = learner();
        identities.updateTesting(admin.id(), testLearnerId, false, true, "");
        Account testLearner = account(testLearnerId);
        java.time.LocalDate today = java.time.LocalDate.now();
        assertEquals(Set.of(real), Set.copyOf(TeacherRequestRules.directory(requests.activeTeachers(), "de", null, today,
                learner.id(), learner.seesTestAccounts()).stream().map(TeacherRequestRules.TeacherFacts::id)
                .filter(mine::contains).toList()));
        assertEquals(mine, Set.copyOf(TeacherRequestRules.directory(requests.activeTeachers(), "de", null, today,
                testLearner.id(), testLearner.seesTestAccounts()).stream().map(TeacherRequestRules.TeacherFacts::id)
                .filter(mine::contains).toList()));
        assertEquals(mine, Set.copyOf(TeacherRequestRules.directory(requests.activeTeachers(), "de", null, today,
                admin.id(), admin.seesTestAccounts()).stream().map(TeacherRequestRules.TeacherFacts::id)
                .filter(mine::contains).toList()));

        // Vrai compte : même refus qu'un professeur non listé ; compte de test : demande enregistrée.
        assertEquals(409, status(() -> requests.create(learner, test, "", "")));
        assertEquals(0, number("select count(*) from identity.teacher_requests where learner_id = ?", learner.id()));
        assertEquals("pending", requests.create(testLearner, test, "", "").status());
        assertEquals("pending", requests.create(learner, real, "", "").status());
    }

    @Test
    void lExportPorteLeMarquageTesteur() throws SQLException {
        Account admin = account(profile("admin", "active", null));
        UUID learnerId = learner();
        identities.updateTesting(admin.id(), learnerId, true, true, "");
        PersonalExport export = new PersonalExport();
        export.db = identities.db;
        export.json = new ObjectMapper();
        var part = export.json.createObjectNode();
        identities.db.read("export", c -> {
            invokeIdentityPart(export, c, account(learnerId), part);
            return null;
        });
        assertTrue(part.path("account").path("tester").asBoolean());
        assertTrue(part.path("account").path("testAccount").asBoolean());
        assertTrue(part.path("account").path("testerSince").isTextual());
    }
}
