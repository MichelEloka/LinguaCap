package org.linguacap.identity;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Export des données personnelles d'un compte (EVO-049, Q3) : document JSON assemblé par Identités, avec sa propre
 * part (profil, profil enseignant, acceptations des textes, invitation, demande d'inscription, rattachements,
 * suppression, courriels envoyés ; vague 4 : suiveurs de l'élève sans adresse, élèves suivis par le suiveur, demandes
 * de suivi, sans le message de l'élève chez le professeur ; EVO-096 : numéro de téléphone et journal des codes SMS,
 * sans les codes ; EVO-098 : adhésion à une école, avec le message de sa demande) et celle de chaque service lue par
 * {@code GET /v1/internal/<service>/personal-data?userId=} (Apprentissage, Évaluations, Suivi, Médias). Aucun fichier
 * n'est joint (sons, images, documents : seulement leur liste). 5 Mo au plus, 3 exports par jour (409). Une part
 * manquante rend l'export indisponible (503) plutôt qu'incomplet. Les notes internes de l'équipe ne sont pas jointes.
 */
@ApplicationScoped
class PersonalExport {
    private static final Logger LOG = Logger.getLogger(PersonalExport.class);
    static final int MAX_BYTES = 5 * 1024 * 1024;
    static final int PER_DAY = 3;

    /** Document prêt à télécharger et son nom de fichier. */
    record Document(JsonNode body, String fileName) {}

    @Inject Database db;
    @Inject ObjectMapper json;
    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;
    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;
    @ConfigProperty(name = "lingua.services.tracking") String trackingUrl;
    @ConfigProperty(name = "lingua.services.media") String mediaUrl;

    Document build(Account account, String requestId) {
        if (exportsToday(account.id()) >= PER_DAY) {
            throw HttpError.conflict("Vous avez déjà téléchargé vos données " + PER_DAY
                    + " fois aujourd’hui : réessayez demain.");
        }
        ObjectNode document = json.createObjectNode();
        document.put("format", "linguacap-personal-data");
        document.put("version", 1);
        document.put("exportedAt", OffsetDateTime.now().toString());
        document.put("userId", account.id().toString());
        document.put("notice", "Données personnelles de votre compte LinguaKlar. Les fichiers (enregistrements, photos, "
                + "documents) sont listés sans être joints.");
        // Part d'Identités sous « profile », puis celle de chaque service sous son nom (contrat PersonalDataExport).
        ObjectNode identity = document.putObject("profile");
        db.read("export identity data", connection -> {
            identityPart(connection, account, identity);
            return null;
        });
        Map<String, String> bases = new LinkedHashMap<>();
        bases.put("learning", learningUrl);
        bases.put("assessments", assessmentUrl);
        bases.put("tracking", trackingUrl);
        bases.put("media", mediaUrl);
        for (var entry : bases.entrySet()) {
            document.set(entry.getKey(), servicePart(entry.getKey(), entry.getValue(), account.id(), requestId));
        }
        byte[] bytes;
        try {
            bytes = json.writeValueAsBytes(document);
        } catch (JsonProcessingException error) {
            throw HttpError.unavailable("L’export de vos données n’a pas pu être préparé.");
        }
        if (bytes.length > MAX_BYTES) {
            LOG.warnf("Personal data export over %d bytes refused", MAX_BYTES);
            throw HttpError.conflict("Vos données dépassent la taille d’un export (5 Mo) : contactez l’administration "
                    + "de LinguaKlar, qui vous les transmettra.");
        }
        db.transaction("record export", connection -> {
            db.record(connection, "identity.data_exported", "account", account.id(),
                    account.is("learner") ? account.id() : null, requestId, Map.of("bytes", bytes.length));
            return null;
        });
        return new Document(document, "linguaklar-mes-donnees-" + LocalDate.now(ZoneId.of("Europe/Paris")) + ".json");
    }

    private JsonNode servicePart(String service, String base, UUID userId, String requestId) {
        try {
            ServiceClient.Result result = services.exchange(base, "/v1/internal/" + service + "/personal-data?userId="
                    + userId, "GET", userId, null, "", "", false, requestId);
            if (result.status() == 200 && result.body() != null && !result.body().isNull()) return result.body();
            LOG.warnf("Personal data of %s unavailable (HTTP %d)", service, result.status());
        } catch (WebApplicationException error) {
            LOG.warnf("Personal data of %s unavailable (HTTP %d)", service, error.getResponse().getStatus());
        }
        throw HttpError.unavailable("Une partie de vos données est momentanément indisponible : réessayez dans "
                + "quelques minutes.");
    }

    private int exportsToday(UUID userId) {
        return db.read("count exports", connection -> {
            try (PreparedStatement count = connection.prepareStatement("""
                    select count(*) from identity.outbox_events
                    where type = 'identity.data_exported' and subject_id = ? and occurred_at > now() - interval '1 day'
                    """)) {
                count.setString(1, userId.toString());
                try (ResultSet rows = count.executeQuery()) {
                    rows.next();
                    return rows.getInt(1);
                }
            }
        });
    }

    /** Part d'Identités (package : vérifiée contre la base par FollowerDatabaseTest). */
    void identityPart(Connection connection, Account account, ObjectNode document) throws SQLException {
        UUID id = account.id();
        ObjectNode profile = document.putObject("account");
        try (PreparedStatement query = connection.prepareStatement("""
                select p.id, p.display_name, p.role, p.status, p.email, p.language_id, p.native_language, p.bio,
                       p.photo_url, p.created_at, p.last_seen_at, p.teacher_id, t.display_name as teacher_name, p.under_15, p.adult_declared_at,
                       p.tester, p.tester_since, p.test_account, p.analytics_consent, p.analytics_consent_at
                from identity.profiles p left join identity.profiles t on t.id = p.teacher_id
                where p.id = ?
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                if (rows.next()) {
                    profile.put("id", id.toString());
                    profile.put("displayName", rows.getString("display_name"));
                    profile.put("role", rows.getString("role"));
                    profile.put("status", rows.getString("status"));
                    profile.put("email", rows.getString("email"));
                    profile.put("languageId", rows.getString("language_id"));
                    profile.put("nativeLanguage", rows.getString("native_language"));
                    profile.put("bio", rows.getString("bio"));
                    // Les fichiers sont listés sans lien : la photo est signalée, son adresse reste hors de l'export.
                    profile.put("photo", rows.getString("photo_url") != null);
                    profile.put("createdAt", text(rows, "created_at"));
                    profile.put("lastSeenAt", text(rows, "last_seen_at"));
                    profile.put("teacherName", rows.getString("teacher_name"));
                    if (account.is("learner")) profile.put("under15", rows.getBoolean("under_15"));
                    if (account.is("follower")) profile.put("adultDeclaredAt", text(rows, "adult_declared_at"));
                    // Testeur et compte de test (EVO-058).
                    profile.put("tester", rows.getBoolean("tester"));
                    profile.put("testerSince", text(rows, "tester_since"));
                    profile.put("testAccount", rows.getBoolean("test_account"));
                    // Accord à l'analyse d'utilisation et date de la dernière décision (plan des écoles §9).
                    profile.put("analyticsConsent", rows.getBoolean("analytics_consent"));
                    profile.put("analyticsConsentAt", text(rows, "analytics_consent_at"));
                }
            }
        }
        profile.putPOJO("permissions", account.permissions().stream().sorted().toList());
        // Droits du compte et rang d'un administrateur (EVO-069).
        profile.putPOJO("rights", List.copyOf(AdminRights.effective(account)));
        profile.put("adminRank", account.adminRank());
        // Publicités montrées au compte (EVO-085).
        profile.put("adsShown", AccountRules.adsShown(account, IdentityStore.adSettings(connection, false)));
        // Téléphone (EVO-096) : numéro vérifié et sa date, numéro qui attend encore son code.
        profile.put("phone", account.phone().number());
        profile.put("phoneVerifiedAt", IdentityStore.text(account.phone().verifiedAt()));
        profile.put("phonePending", account.phone().pending());
        if (account.is("teacher")) {
            try (PreparedStatement query = connection.prepareStatement("""
                    select languages, levels, max_learners, grading_delay_hours, bio, accepting_new_students,
                           course_creation_mode, onboarded_at
                    from identity.teacher_profiles where profile_id = ?
                    """)) {
                query.setObject(1, id);
                try (ResultSet rows = query.executeQuery()) {
                    if (rows.next()) {
                        ObjectNode teaching = document.putObject("teacherProfile");
                        teaching.putPOJO("languages", IdentityStore.texts(rows.getArray("languages")));
                        teaching.putPOJO("levels", IdentityStore.texts(rows.getArray("levels")));
                        teaching.putPOJO("maxLearners", rows.getObject("max_learners"));
                        teaching.putPOJO("gradingDelayHours", rows.getObject("grading_delay_hours"));
                        teaching.put("bio", rows.getString("bio"));
                        teaching.putPOJO("acceptingNewStudents", rows.getObject("accepting_new_students"));
                        teaching.put("courseCreationMode", rows.getString("course_creation_mode"));
                        teaching.put("onboardedAt", text(rows, "onboarded_at"));
                    }
                }
            }
        }
        // Avis donnés à un professeur (élève) ou reçus de ses élèves (professeur), auteur réduit au prénom (EVO-073).
        ArrayNode reviews = document.putArray("teacherReviews");
        try (PreparedStatement query = connection.prepareStatement("""
                select r.teacher_id = ? as received, t.display_name as teacher_name, l.display_name as learner_name,
                       r.rating, r.comment, r.created_at, r.updated_at, r.hidden_at is not null as hidden
                from identity.teacher_reviews r
                join identity.profiles t on t.id = r.teacher_id
                join identity.profiles l on l.id = r.learner_id
                where r.learner_id = ? or r.teacher_id = ? order by r.created_at
                """)) {
            query.setObject(1, id);
            query.setObject(2, id);
            query.setObject(3, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    boolean received = rows.getBoolean("received");
                    ObjectNode review = reviews.addObject();
                    review.put("direction", received ? "received" : "given");
                    review.put(received ? "author" : "teacherName", received
                            ? ReviewRules.authorName(rows.getString("learner_name")) : rows.getString("teacher_name"));
                    review.put("rating", rows.getInt("rating"));
                    review.put("comment", rows.getString("comment"));
                    review.put("createdAt", text(rows, "created_at"));
                    review.put("updatedAt", text(rows, "updated_at"));
                    review.put("hidden", rows.getBoolean("hidden"));
                }
            }
        }
        ArrayNode terms = document.putArray("termsAcceptances");
        try (PreparedStatement query = connection.prepareStatement("""
                select document, version, accepted_at from identity.terms_acceptances where user_id = ?
                order by accepted_at, document
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    terms.addObject().put("document", rows.getString("document")).put("version", rows.getString("version"))
                            .put("acceptedAt", text(rows, "accepted_at"));
                }
            }
        }
        ArrayNode invitations = document.putArray("invitations");
        try (PreparedStatement query = connection.prepareStatement("""
                select role, created_at, accepted_at, signup_request_id is not null as signup
                from identity.invitations where invited_user_id = ?
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    invitations.addObject().put("role", rows.getString("role"))
                            .put("source", rows.getBoolean("signup") ? "signup" : "invitation")
                            .put("createdAt", text(rows, "created_at")).put("acceptedAt", text(rows, "accepted_at"));
                }
            }
        }
        ArrayNode signups = document.putArray("signupRequests");
        try (PreparedStatement query = connection.prepareStatement("""
                select display_name, email, role, language_id, languages, motivation, link, terms_version,
                       privacy_version, accepted_at, status, created_at, email_verified_at, decided_at
                from identity.signup_requests where user_id = ? order by created_at
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode request = signups.addObject();
                    request.put("displayName", rows.getString("display_name"));
                    request.put("email", rows.getString("email"));
                    request.put("role", rows.getString("role"));
                    request.put("languageId", rows.getString("language_id"));
                    request.putPOJO("languages", IdentityStore.texts(rows.getArray("languages")));
                    request.put("motivation", rows.getString("motivation"));
                    request.put("link", rows.getString("link"));
                    request.put("termsVersion", rows.getString("terms_version"));
                    request.put("privacyVersion", rows.getString("privacy_version"));
                    request.put("acceptedAt", text(rows, "accepted_at"));
                    request.put("status", rows.getString("status"));
                    request.put("createdAt", text(rows, "created_at"));
                    request.put("emailVerifiedAt", text(rows, "email_verified_at"));
                    request.put("decidedAt", text(rows, "decided_at"));
                }
            }
        }
        ArrayNode teachers = document.putArray("teacherHistory");
        try (PreparedStatement query = connection.prepareStatement("""
                select t.display_name, a.started_at, a.ended_at from identity.teacher_assignments a
                join identity.profiles t on t.id = a.teacher_id where a.learner_id = ? order by a.started_at
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    teachers.addObject().put("teacherName", rows.getString(1)).put("startedAt", text(rows, "started_at"))
                            .put("endedAt", text(rows, "ended_at"));
                }
            }
        }
        ArrayNode reviewers = document.putArray("reviewerHistory");
        try (PreparedStatement query = connection.prepareStatement("""
                select r.display_name, a.started_at, a.ended_at from identity.reviewer_assignments a
                join identity.profiles r on r.id = a.reviewer_id where a.learner_id = ? order by a.started_at
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    reviewers.addObject().put("reviewerName", rows.getString(1)).put("startedAt", text(rows, "started_at"))
                            .put("endedAt", text(rows, "ended_at"));
                }
            }
        }
        if (account.is("learner")) followers(connection, id, document.putArray("followers"));
        if (account.is("follower")) followed(connection, id, document.putArray("followedLearners"));
        // Mineurs et pièces d'identité (EVO-102) : échéance et rappels de l'élève, vérifications du suiveur.
        if (account.is("learner")) minor(connection, id, document);
        if (account.is("follower")) identityChecks(connection, id, document.putArray("identityChecks"));
        // Certificats de langue, rappels du délai et demandes « Devenir professeur » (EVO-108 à EVO-111), sans le scan.
        certificates(connection, id, document);
        if (account.is("learner") || account.is("teacher")) {
            teacherRequests(connection, id, account.is("learner"), document.putArray("teacherRequests"));
        }
        // École (EVO-098) : adhésion active ou demande en attente, avec le message de la demande ; null sans école.
        try (PreparedStatement query = connection.prepareStatement("""
                select s.name, m.role, m.status, m.requested_at, m.joined_at, m.message
                from identity.school_members m join identity.schools s on s.id = m.school_id
                where m.profile_id = ?
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                if (rows.next()) {
                    ObjectNode school = document.putObject("school");
                    school.put("schoolName", rows.getString("name"));
                    school.put("role", rows.getString("role"));
                    school.put("status", rows.getString("status"));
                    school.put("requestedAt", text(rows, "requested_at"));
                    school.put("joinedAt", text(rows, "joined_at"));
                    school.put("message", rows.getString("message"));
                } else {
                    document.putNull("school");
                }
            }
        }
        // Classes (EVO-120) : classes dont le compte est membre ou responsable (nom, rôle, entrée, archivage).
        if (account.is("learner") || account.is("teacher")) {
            document.set("classes", new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(ClassStore.export(connection, id)));
        }
        // Invitations d'école reçues par le professeur (EVO-104) : adresse et nom donnés par le principal.
        if (account.is("teacher")) {
            ArrayNode received = document.putArray("schoolInvitations");
            try (PreparedStatement query = connection.prepareStatement("""
                    select s.name, i.email, i.display_name, i.kind, i.status, i.invited_at, i.expires_at, i.decided_at
                    from identity.school_teacher_invitations i join identity.schools s on s.id = i.school_id
                    where i.teacher_id = ? order by i.invited_at
                    """)) {
                query.setObject(1, id);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        received.addObject().put("schoolName", rows.getString("name"))
                                .put("email", rows.getString("email")).put("displayName", rows.getString("display_name"))
                                .put("kind", rows.getString("kind")).put("status", rows.getString("status"))
                                .put("invitedAt", text(rows, "invited_at")).put("expiresAt", text(rows, "expires_at"))
                                .put("decidedAt", text(rows, "decided_at"));
                    }
                }
            }
        }
        ArrayNode deletions = document.putArray("deletions");
        try (PreparedStatement query = connection.prepareStatement("""
                select requested_by_role, requested_at, scheduled_for, status, cancelled_at
                from identity.account_deletions where user_id = ? order by requested_at
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    deletions.addObject().put("requestedBy", rows.getString("requested_by_role"))
                            .put("requestedAt", text(rows, "requested_at")).put("scheduledFor", text(rows, "scheduled_for"))
                            .put("status", rows.getString("status")).put("cancelledAt", text(rows, "cancelled_at"));
                }
            }
        }
        ArrayNode mails = document.putArray("emails");
        try (PreparedStatement query = connection.prepareStatement(
                "select kind, sent_at from identity.mail_log where user_id = ? order by sent_at")) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    mails.addObject().put("kind", rows.getString("kind")).put("sentAt", text(rows, "sent_at"));
                }
            }
        }
        // Codes SMS des 30 derniers jours (EVO-096) : envois et essais, avec le numéro visé ; jamais le code.
        ArrayNode phoneChecks = document.putArray("phoneChecks");
        try (PreparedStatement query = connection.prepareStatement(
                "select phone, action, outcome, created_at from identity.phone_checks where user_id = ? order by created_at")) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    phoneChecks.addObject().put("phone", rows.getString("phone")).put("action", rows.getString("action"))
                            .put("outcome", rows.getString("outcome")).put("at", text(rows, "created_at"));
                }
            }
        }
    }

    /** Suiveurs de l'élève (EVO-020) : nom donné, relation, état et dates, sans adresse. */
    private static void followers(Connection connection, UUID learnerId, ArrayNode list) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select display_name, relation, imposed, invited_by_role, created_at, accepted_at, ended_at, ended_reason,
                       case when status in ('invited', 'pending_learner') and expires_at <= now() then 'expired'
                            else status end as status
                from identity.follower_links where learner_id = ? order by created_at
                """)) {
            query.setObject(1, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    list.addObject().put("displayName", rows.getString("display_name"))
                            .put("relation", rows.getString("relation")).put("status", rows.getString("status"))
                            .put("imposed", rows.getBoolean("imposed"))
                            .put("invitedByRole", rows.getString("invited_by_role"))
                            .put("createdAt", text(rows, "created_at")).put("acceptedAt", text(rows, "accepted_at"))
                            .put("endedAt", text(rows, "ended_at")).put("endedReason", rows.getString("ended_reason"));
                }
            }
        }
    }

    /** Élèves suivis par le suiveur (EVO-020) : nom affiché, relation, état et dates. */
    private static void followed(Connection connection, UUID followerId, ArrayNode list) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select p.display_name, l.relation, l.imposed, l.created_at, l.accepted_at, l.ended_at,
                       case when l.status in ('invited', 'pending_learner') and l.expires_at <= now() then 'expired'
                            else l.status end as status
                from identity.follower_links l join identity.profiles p on p.id = l.learner_id
                where l.follower_id = ? order by l.created_at
                """)) {
            query.setObject(1, followerId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    list.addObject().put("learnerName", rows.getString("display_name"))
                            .put("relation", rows.getString("relation")).put("status", rows.getString("status"))
                            .put("imposed", rows.getBoolean("imposed"))
                            .put("createdAt", text(rows, "created_at")).put("acceptedAt", text(rows, "accepted_at"))
                            .put("endedAt", text(rows, "ended_at"));
                }
            }
        }
    }

    /**
     * Demandes de suivi (EVO-023) : celles de l'élève, avec son message ; celles reçues par le professeur, sans le
     * message de l'élève (donnée de l'élève), avec la réponse du professeur.
     */
    private static void teacherRequests(Connection connection, UUID id, boolean learner, ArrayNode list)
            throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select o.display_name as other_name, r.language_id, r.message, r.decline_reason, r.decline_message,
                       r.created_at, r.expires_at, r.decided_at,
                       case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end as status
                from identity.teacher_requests r
                join identity.profiles o on o.id = (case when ? then r.teacher_id else r.learner_id end)
                where (case when ? then r.learner_id else r.teacher_id end) = ? order by r.created_at
                """)) {
            query.setBoolean(1, learner);
            query.setBoolean(2, learner);
            query.setObject(3, id);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode request = list.addObject();
                    request.put(learner ? "teacherName" : "learnerName", rows.getString("other_name"));
                    request.put("languageId", rows.getString("language_id"));
                    if (learner) request.put("message", rows.getString("message"));
                    request.put("status", rows.getString("status"));
                    request.put("declineReason", rows.getString("decline_reason"));
                    request.put("declineMessage", rows.getString("decline_message"));
                    request.put("createdAt", text(rows, "created_at"));
                    request.put("expiresAt", text(rows, "expires_at"));
                    request.put("decidedAt", text(rows, "decided_at"));
                }
            }
        }
    }

    /** Élève de moins de 15 ans : échéance en cours (null sans échéance) et rappels reçus (EVO-102). */
    private static void minor(Connection connection, UUID learnerId, ObjectNode document) throws SQLException {
        MinorStore.Minor minor = MinorStore.minor(connection, learnerId);
        document.put("followerDeadline", minor == null ? null : IdentityStore.text(minor.deadline()));
        ArrayNode reminders = document.putArray("minorReminders");
        try (PreparedStatement query = connection.prepareStatement("""
                select deadline_at, day, sent_at from identity.minor_reminders
                where learner_id = ? and audience = 'learner' order by sent_at
                """)) {
            query.setObject(1, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    reminders.addObject().put("deadline", text(rows, "deadline_at")).put("day", rows.getInt("day"))
                            .put("sentAt", text(rows, "sent_at"));
                }
            }
        }
    }

    /** Vérifications de la pièce d'identité d'un suiveur : décisions et dates, jamais le fichier (EVO-102). */
    private static void identityChecks(Connection connection, UUID followerId, ArrayNode list) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select mime_type, submitted_at, expires_at, decided_at, refusal_reason, file_erased_at,
                       case when status = 'pending' and expires_at <= now() then 'expired' else status end as status
                from identity.identity_checks where follower_id = ? order by submitted_at
                """)) {
            query.setObject(1, followerId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    list.addObject().put("status", rows.getString("status")).put("mimeType", rows.getString("mime_type"))
                            .put("submittedAt", text(rows, "submitted_at")).put("expiresAt", text(rows, "expires_at"))
                            .put("decidedAt", text(rows, "decided_at")).put("refusalReason", rows.getString("refusal_reason"))
                            .put("fileErasedAt", text(rows, "file_erased_at"));
                }
            }
        }
    }

    /**
     * Certificats du compte (LinguaKlar : code, niveau, résultats ; externes : organisme, numéro, dates et décision,
     * jamais le scan), délai et rappels d'un professeur, demandes « Devenir professeur » (EVO-108 à EVO-111).
     */
    private static void certificates(Connection connection, UUID userId, ObjectNode document) throws SQLException {
        ArrayNode certificates = document.putArray("languageCertificates");
        try (PreparedStatement query = connection.prepareStatement("""
                select kind, level_code, status, code, holder_name, exam_title, skills::text as skills, issued_at,
                       revoked_at, revoked_reason, organization, certificate_number, issued_on, submitted_at, decided_at,
                       refusal_reason, file_erased_at
                from identity.language_certificates where user_id = ? and status <> 'uploading'
                order by created_at
                """)) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = certificates.addObject().put("kind", rows.getString("kind"))
                            .put("levelCode", rows.getString("level_code")).put("status", rows.getString("status"));
                    if (CertificateRules.LINGUAKLAR.equals(rows.getString("kind"))) {
                        item.put("code", rows.getString("code")).put("holderName", rows.getString("holder_name"))
                                .put("examTitle", rows.getString("exam_title")).put("issuedAt", text(rows, "issued_at"))
                                .put("revokedAt", text(rows, "revoked_at"))
                                .put("revokedReason", rows.getString("revoked_reason"));
                        ArrayNode skills = item.putArray("skills");
                        for (CertificateRules.Skill skill : CertificateStore.skills(rows.getString("skills"))) {
                            skills.addObject().put("skill", skill.skill()).put("score", skill.score());
                        }
                    } else {
                        java.time.LocalDate issuedOn = rows.getObject("issued_on", java.time.LocalDate.class);
                        item.put("organization", rows.getString("organization"))
                                .put("certificateNumber", rows.getString("certificate_number"))
                                .put("issuedOn", issuedOn == null ? null : issuedOn.toString())
                                .put("submittedAt", text(rows, "submitted_at")).put("decidedAt", text(rows, "decided_at"))
                                .put("refusalReason", rows.getString("refusal_reason"))
                                .put("fileErasedAt", text(rows, "file_erased_at"));
                    }
                }
            }
        }
        try (PreparedStatement query = connection.prepareStatement(
                "select certificate_deadline_at from identity.profiles where id = ?")) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                document.put("certificateDeadline", rows.next() ? text(rows, "certificate_deadline_at") : null);
            }
        }
        ArrayNode reminders = document.putArray("certificateReminders");
        try (PreparedStatement query = connection.prepareStatement("""
                select deadline_at, day, sent_at from identity.certificate_reminders where teacher_id = ? order by sent_at
                """)) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    reminders.addObject().put("deadline", text(rows, "deadline_at")).put("day", rows.getInt("day"))
                            .put("sentAt", text(rows, "sent_at"));
                }
            }
        }
        // Exemptions du certificat du professeur (EVO-142) : niveau, motif, dates (l'auteur reste interne).
        ArrayNode exemptions = document.putArray("certificateExemptions");
        try (PreparedStatement query = connection.prepareStatement("""
                select level_code, reason, granted_at, revoked_at, revoked_reason from identity.certificate_exemptions
                where teacher_id = ? order by granted_at
                """)) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    exemptions.addObject().put("levelCode", rows.getString("level_code"))
                            .put("reason", rows.getString("reason")).put("grantedAt", text(rows, "granted_at"))
                            .put("revokedAt", text(rows, "revoked_at"))
                            .put("revokedReason", rows.getString("revoked_reason"));
                }
            }
        }
        // Avis reçus par l'élève sur le titre de son professeur (EVO-142).
        ArrayNode titleNotices = document.putArray("teacherTitleNotices");
        try (PreparedStatement query = connection.prepareStatement("""
                select p.display_name as teacher_name, n.sent_at from identity.teacher_title_notices n
                left join identity.profiles p on p.id = n.teacher_id and p.status <> 'erased'
                where n.learner_id = ? order by n.sent_at
                """)) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    titleNotices.addObject().put("teacherName", rows.getString("teacher_name"))
                            .put("sentAt", text(rows, "sent_at"));
                }
            }
        }
        ArrayNode applications = document.putArray("teacherApplications");
        try (PreparedStatement query = connection.prepareStatement("""
                select motivation, languages, level_code, status, submitted_at, decided_at, refusal_reason
                from identity.teacher_applications where user_id = ? order by submitted_at
                """)) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = applications.addObject().put("motivation", rows.getString("motivation"))
                            .put("levelCode", rows.getString("level_code")).put("status", rows.getString("status"))
                            .put("submittedAt", text(rows, "submitted_at")).put("decidedAt", text(rows, "decided_at"))
                            .put("refusalReason", rows.getString("refusal_reason"));
                    ArrayNode languages = item.putArray("languages");
                    for (String language : IdentityStore.texts(rows.getArray("languages"))) languages.add(language);
                }
            }
        }
    }

    private static String text(ResultSet rows, String column) throws SQLException {
        return IdentityStore.text(rows.getObject(column, OffsetDateTime.class));
    }
}
