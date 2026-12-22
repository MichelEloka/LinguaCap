package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SignupResource.SignupDetail;
import org.linguacap.identity.SignupResource.SignupSummary;
import org.linguacap.identity.SignupRules.SignupForm;

/**
 * Demandes d'inscription publique (EVO-016). Une demande crée une invitation « inscription » sans auteur : le lien
 * d'activation existant vérifie l'adresse et fait choisir le mot de passe ; l'activation crée alors un compte
 * « pending » (voir {@link IdentityStore#activate}) que l'administration valide ou refuse. Aucune adresse IP n'est
 * stockée ; aucune adresse n'est journalisée.
 */
@ApplicationScoped
class SignupStore {
    private static final Logger LOG = Logger.getLogger(SignupStore.class);
    private static final String VIEW = """
            select r.id, r.email, r.display_name, r.role, r.language_id, r.languages, r.motivation, r.link,
                   r.terms_version, r.privacy_version, r.accepted_at, r.status, r.user_id, r.email_verified_at,
                   r.decided_by, case when d.admin_rank = 'super' then 'L’équipe LinguaKlar' else d.display_name end as decided_by_name, r.decided_at, r.decision_note, r.created_at,
                   r.status = 'awaiting_approval' and r.email_verified_at < now() - make_interval(days => %d) as overdue,
                   r.access_opened_at, r.source
            from identity.signup_requests r
            left join identity.profiles d on d.id = r.decided_by
            """.formatted(SignupRules.OVERDUE_DAYS);

    @Inject Database db;
    @Inject IdentityStore identities;
    @Inject DeletionStore deletions;
    @Inject InvitationStore invitations;

    /**
     * Suite à donner à une demande publique (EVO-094) : personne n'est laissé sans nouvelles, sauf au-delà des débits
     * (null : aucun envoi). La réponse HTTP reste la même dans tous les cas.
     */
    sealed interface Outcome permits Prepared, KnownAccount, PendingLink {}

    /** Demande enregistrée dont le lien reste à envoyer ; knownUserId : utilisateur Auth déjà lié à l'invitation. */
    record Prepared(UUID requestId, UUID invitationId, boolean createdInvitation, UUID knownUserId, String email,
                    String displayName) implements Outcome {}

    /** L'adresse a déjà un compte : rappel « vous avez déjà un compte », un par jour au plus (journal des courriels). */
    record KnownAccount(UUID userId, String email) implements Outcome {}

    /**
     * Lien encore valable pour cette adresse, à renvoyer : demande d'inscription pas encore confirmée (signup), ou
     * invitation en cours d'un professeur ou de l'administration.
     */
    record PendingLink(UUID invitationId, UUID knownUserId, String email, String displayName, boolean signup)
            implements Outcome {}

    /**
     * Décision prise : compte, adresse vérifiée et rôle (pour le courriel) ; opened : la validation vient d'ouvrir le
     * compte (faux pour un compte déjà ouvert par l'accès immédiat, qui n'a rien à apprendre du courriel).
     */
    record Decision(UUID userId, String email, String role, boolean opened) {}

    /** Refus enregistré : suppression immédiate à exécuter, courriel à envoyer, vue de la demande refusée. */
    record Rejection(UUID deletionId, UUID userId, String email, SignupDetail detail) {}

    /** Demande close à purger, avec l'utilisateur Auth jamais activé de son invitation. */
    record Purge(UUID requestId, UUID invitationId, UUID unusedAuthUser, boolean accepted) {}

    /** Demandes enregistrées pendant la dernière heure (plafond global). */
    int recentGlobal() {
        return db.read("count recent signups", connection -> {
            try (PreparedStatement count = connection.prepareStatement(
                    "select count(*) from identity.signup_requests where created_at > now() - interval '1 hour'");
                    ResultSet rows = count.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        });
    }

    /**
     * Enregistre la demande et son invitation, ou renvoie null pour une adresse à ignorer en silence (compte existant,
     * invitation en cours, demande ouverte, trois demandes sur 30 jours). Une invitation expirée ou annulée de cette
     * adresse est reprise par la demande.
     */
    Outcome prepare(SignupForm form, String requestId) {
        return db.transaction("prepare signup", connection -> {
            try (PreparedStatement lock = connection.prepareStatement(
                    "select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
                lock.setString(1, "signup:" + form.email());
                lock.execute();
            }
            UUID accountId;
            boolean openRequest;
            int recent;
            try (PreparedStatement query = connection.prepareStatement("""
                    select (select id from identity.profiles where email = ? order by created_at limit 1),
                           exists (select 1 from identity.signup_requests
                                   where email = ? and status in ('email_pending', 'awaiting_approval')),
                           (select count(*) from identity.signup_requests
                            where email = ? and created_at > now() - interval '30 days')
                    """)) {
                query.setString(1, form.email());
                query.setString(2, form.email());
                query.setString(3, form.email());
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    accountId = rows.getObject(1, UUID.class);
                    openRequest = rows.getBoolean(2);
                    recent = rows.getInt(3);
                }
            }
            UUID invitationId = null;
            UUID knownUserId = null;
            String invitationStatus = null;
            String invitedName = null;
            boolean signupInvitation = false;
            boolean mayResend = false;
            try (PreparedStatement query = connection.prepareStatement("""
                    select id, invited_user_id, signup_request_id, accepted_at, cancelled_at, expires_at, display_name,
                           last_sent_at, send_count, now() as checked_at
                    from identity.invitations where email = ? for update
                    """)) {
                query.setString(1, form.email());
                try (ResultSet rows = query.executeQuery()) {
                    if (rows.next()) {
                        invitationId = rows.getObject("id", UUID.class);
                        knownUserId = rows.getObject("invited_user_id", UUID.class);
                        signupInvitation = rows.getObject("signup_request_id", UUID.class) != null;
                        invitedName = rows.getString("display_name");
                        OffsetDateTime checkedAt = rows.getObject("checked_at", OffsetDateTime.class);
                        invitationStatus = AccountRules.invitationStatus(
                                rows.getObject("accepted_at", OffsetDateTime.class),
                                rows.getObject("cancelled_at", OffsetDateTime.class),
                                rows.getObject("expires_at", OffsetDateTime.class), checkedAt);
                        mayResend = SignupRules.mayResend(rows.getObject("last_sent_at", OffsetDateTime.class),
                                rows.getInt("send_count"), checkedAt);
                    }
                }
            }
            String silent = SignupRules.silentReason(accountId != null, openRequest, recent, invitationStatus,
                    signupInvitation);
            if (silent != null) {
                // EVO-094 : la personne reçoit des nouvelles (rappel de son compte, ou son lien de nouveau), dans la
                // limite des débits ; aucune nouvelle demande n'est créée et la réponse reste la même.
                boolean pendingLink = "pending".equals(invitationStatus)
                        && ("open_request".equals(silent) && signupInvitation || "invitation".equals(silent));
                if ("account".equals(silent) && accountId != null) {
                    LOG.info("Public signup for a known account: reminder instead of a new request");
                    return new KnownAccount(accountId, form.email());
                }
                if (pendingLink && mayResend) {
                    LOG.infof("Public signup for a pending link (%s): link sent again", silent);
                    return new PendingLink(invitationId, knownUserId, form.email(), invitedName, signupInvitation);
                }
                LOG.infof("Public signup ignored without delivery (%s)", silent);
                return null;
            }
            UUID signupId;
            Array languages = connection.createArrayOf("text", form.languages().toArray());
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.signup_requests (email, display_name, role, language_id, languages, motivation,
                        link, terms_version, privacy_version, accepted_at, school_intent, analytics_consent)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, now(), ?::jsonb, ?)
                    returning id
                    """)) {
                insert.setString(1, form.email());
                insert.setString(2, form.displayName());
                insert.setString(3, form.role());
                insert.setString(4, form.languageId());
                insert.setArray(5, languages);
                insert.setString(6, form.motivation());
                insert.setString(7, form.link());
                insert.setString(8, form.termsVersion());
                insert.setString(9, form.privacyVersion());
                insert.setString(10, form.schoolIntent());
                insert.setBoolean(11, form.analyticsConsent());
                try (ResultSet rows = insert.executeQuery()) {
                    rows.next();
                    signupId = rows.getObject(1, UUID.class);
                }
            } finally {
                languages.free();
            }
            boolean created = invitationId == null;
            if (created) {
                invitationId = UUID.randomUUID();
                try (PreparedStatement insert = connection.prepareStatement("""
                        insert into identity.invitations (id, email, display_name, role, teacher_id, invited_by, expires_at,
                            language_id, signup_request_id)
                        values (?, ?, ?, ?, null, null, now() + interval '7 days', ?, ?)
                        """)) {
                    insert.setObject(1, invitationId);
                    insert.setString(2, form.email());
                    insert.setString(3, form.displayName());
                    insert.setString(4, form.role());
                    insert.setString(5, form.languageId());
                    insert.setObject(6, signupId);
                    insert.executeUpdate();
                }
            } else {
                // Invitation expirée ou annulée (ou lien d'une inscription close) : reprise par la nouvelle demande,
                // jamais comme compte de test (EVO-058).
                try (PreparedStatement detach = connection.prepareStatement(
                        "update identity.signup_requests set invitation_id = null, updated_at = now() where invitation_id = ?")) {
                    detach.setObject(1, invitationId);
                    detach.executeUpdate();
                }
                try (PreparedStatement update = connection.prepareStatement("""
                        update identity.invitations
                        set display_name = ?, role = ?, teacher_id = null, invited_by = null, language_id = ?,
                            signup_request_id = ?, cancelled_at = null, expires_at = now() + interval '7 days',
                            test_account = false, school_id = null
                        where id = ?
                        """)) {
                    update.setString(1, form.displayName());
                    update.setString(2, form.role());
                    update.setString(3, form.languageId());
                    update.setObject(4, signupId);
                    update.setObject(5, invitationId);
                    update.executeUpdate();
                }
            }
            try (PreparedStatement link = connection.prepareStatement(
                    "update identity.signup_requests set invitation_id = ? where id = ?")) {
                link.setObject(1, invitationId);
                link.setObject(2, signupId);
                link.executeUpdate();
            }
            db.record(connection, "identity.signup_requested", "signup_request", signupId, null, requestId,
                    Map.of("role", form.role()));
            return new Prepared(signupId, invitationId, created, knownUserId, form.email(), form.displayName());
        });
    }

    /**
     * Inscription à accès immédiat encore à examiner (EVO-149) : le compte s'utilise déjà, mais l'équipe peut encore le
     * refuser (il est alors supprimé avec ses données). Date et origine de la demande, ou null.
     */
    IdentityResource.PendingValidation underReview(UUID userId) {
        return db.read("read signup under review", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select created_at, source from identity.signup_requests
                    where user_id = ? and status = 'awaiting_approval' and access_opened_at is not null
                    order by created_at desc limit 1
                    """)) {
                query.setObject(1, userId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() ? new IdentityResource.PendingValidation(
                            IdentityStore.text(rows.getObject(1, OffsetDateTime.class)), rows.getString(2)) : null;
                }
            }
        });
    }

    /** Lien d'activation envoyé : l'invitation garde l'utilisateur Auth créé par Supabase. */
    void delivered(Prepared prepared, UUID userId, String requestId) {
        invitations.markSent(prepared.invitationId(), userId, null, false, requestId, true);
    }

    /**
     * Inscription terminée par une session reconnue (EVO-097, première connexion avec Google) : l'adresse est déjà
     * vérifiée, aucune invitation ni lien ne sont nécessaires. La demande naît « awaiting_approval » (source google),
     * le compte est créé « pending », ou « active » avec l'accès immédiat (EVO-095), les textes acceptés sont
     * recopiés. 409 si ce compte ou cette adresse a déjà un accès, ou au-delà de trois demandes en 30 jours pour
     * l'adresse. Une demande par e-mail restée sans confirmation pour la même adresse est close : celle-ci la remplace.
     */
    Account complete(UUID userId, SignupForm form, boolean immediate, String requestId) {
        return db.transaction("complete signup", connection -> {
            try (PreparedStatement lock = connection.prepareStatement(
                    "select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
                lock.setString(1, "signup:" + form.email());
                lock.execute();
            }
            int recent;
            try (PreparedStatement query = connection.prepareStatement("""
                    select exists (select 1 from identity.profiles where id = ? or email = ?),
                           (select count(*) from identity.signup_requests
                            where email = ? and created_at > now() - interval '30 days')
                    """)) {
                query.setObject(1, userId);
                query.setString(2, form.email());
                query.setString(3, form.email());
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    if (rows.getBoolean(1)) throw HttpError.conflict("Cette adresse a déjà un compte LinguaKlar.");
                    recent = rows.getInt(2);
                }
            }
            if (recent >= SignupRules.PER_ADDRESS_30_DAYS) {
                throw HttpError.conflict("Trop de demandes d’inscription pour cette adresse : réessayez dans quelques jours.");
            }
            // Demande par e-mail jamais confirmée, ou invitation restée sans suite : closes, la session les remplace.
            try (PreparedStatement close = connection.prepareStatement("""
                    update identity.signup_requests set status = 'expired', updated_at = now()
                    where email = ? and status = 'email_pending'
                    """)) {
                close.setString(1, form.email());
                close.executeUpdate();
            }
            try (PreparedStatement cancel = connection.prepareStatement("""
                    update identity.invitations set cancelled_at = now()
                    where email = ? and accepted_at is null and cancelled_at is null
                    """)) {
                cancel.setString(1, form.email());
                cancel.executeUpdate();
            }
            UUID signupId;
            Array languages = connection.createArrayOf("text", form.languages().toArray());
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.signup_requests (email, display_name, role, language_id, languages, motivation,
                        link, terms_version, privacy_version, accepted_at, status, user_id, email_verified_at, source,
                        access_opened_at, school_intent, analytics_consent)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, now(), 'awaiting_approval', ?, now(), 'google',
                            case when ? then now() end, ?::jsonb, ?)
                    returning id
                    """)) {
                insert.setString(1, form.email());
                insert.setString(2, form.displayName());
                insert.setString(3, form.role());
                insert.setString(4, form.languageId());
                insert.setArray(5, languages);
                insert.setString(6, form.motivation());
                insert.setString(7, form.link());
                insert.setString(8, form.termsVersion());
                insert.setString(9, form.privacyVersion());
                insert.setObject(10, userId);
                insert.setBoolean(11, immediate);
                insert.setString(12, form.schoolIntent());
                insert.setBoolean(13, form.analyticsConsent());
                try (ResultSet rows = insert.executeQuery()) {
                    rows.next();
                    signupId = rows.getObject(1, UUID.class);
                }
            } finally {
                languages.free();
            }
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.profiles (id, display_name, role, language_id, email, status)
                    values (?, ?, ?, ?, ?, ?)
                    """)) {
                insert.setObject(1, userId);
                insert.setString(2, form.displayName());
                insert.setString(3, form.role());
                insert.setString(4, form.languageId());
                insert.setString(5, form.email());
                insert.setString(6, immediate ? "active" : "pending");
                insert.executeUpdate();
            }
            try (PreparedStatement accepted = connection.prepareStatement(
                    "select accepted_at from identity.signup_requests where id = ?")) {
                accepted.setObject(1, signupId);
                try (ResultSet rows = accepted.executeQuery()) {
                    rows.next();
                    OffsetDateTime acceptedAt = rows.getObject(1, OffsetDateTime.class);
                    acceptTerms(connection, userId, form.termsVersion(), form.privacyVersion(), acceptedAt);
                    if (form.analyticsConsent()) IdentityStore.analyticsConsent(connection, userId, true, acceptedAt);
                }
            }
            db.record(connection, "identity.signup_requested", "signup_request", signupId, null, requestId,
                    Map.of("role", form.role(), "source", "google"));
            db.record(connection, "identity.signup_verified", "signup_request", signupId, null, requestId,
                    Map.of("role", form.role(), "source", "google", "immediate", immediate));
            if (immediate) {
                open(connection, db, userId, form.role(), form.languageId(), form.languages(), null, requestId);
                // Intention d'école de l'inscription (EVO-098), appliquée à l'ouverture du compte.
                SchoolStore.applyIntent(connection, db, identities, signupId, userId, requestId);
            }
            return identities.findAccount(connection, userId);
        });
    }

    /** Lien renvoyé à la demande du formulaire (EVO-094) : l'envoi est compté sur l'invitation, sans auteur. */
    void resent(PendingLink link, UUID userId, String requestId) {
        invitations.markSent(link.invitationId(), userId, null, true, requestId, link.signup());
    }

    /**
     * Envoi impossible ou adresse déjà connue de Supabase Auth : la demande est close (expirée, purgée à 30 jours) et
     * son invitation retirée (effacée si la demande l'avait créée, annulée si elle l'avait reprise).
     */
    void abandon(Prepared prepared) {
        db.transaction("abandon signup", connection -> {
            try (PreparedStatement close = connection.prepareStatement("""
                    update identity.signup_requests
                    set status = 'expired', invitation_id = case when ? then null else invitation_id end, updated_at = now()
                    where id = ?
                    """)) {
                close.setBoolean(1, prepared.createdInvitation());
                close.setObject(2, prepared.requestId());
                close.executeUpdate();
            }
            try (PreparedStatement invitation = connection.prepareStatement(prepared.createdInvitation()
                    ? "delete from identity.invitations where id = ? and accepted_at is null"
                    : "update identity.invitations set cancelled_at = now() where id = ? and accepted_at is null and cancelled_at is null")) {
                invitation.setObject(1, prepared.invitationId());
                invitation.executeUpdate();
            }
            return null;
        });
    }

    /**
     * Adresse vérifiée (activation du lien d'une inscription) : la demande passe à awaiting_approval, le compte
     * attend l'administration et les versions acceptées des textes sont recopiées. immediate (EVO-095) : l'accès
     * immédiat ouvre le compte tout de suite (voir {@link #open}) ; la demande reste à examiner et garde la date
     * de cette ouverture. Renvoie les langues enseignées de la demande (professeur).
     */
    static List<String> verified(Connection connection, UUID signupRequestId, UUID userId, boolean immediate)
            throws SQLException {
        String terms;
        String privacy;
        OffsetDateTime acceptedAt;
        List<String> languages;
        boolean consent;
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.signup_requests
                set status = 'awaiting_approval', user_id = ?, email_verified_at = now(), updated_at = now(),
                    access_opened_at = case when ? then now() end
                where id = ? and status = 'email_pending'
                returning terms_version, privacy_version, accepted_at, languages, analytics_consent
                """)) {
            update.setObject(1, userId);
            update.setBoolean(2, immediate);
            update.setObject(3, signupRequestId);
            try (ResultSet rows = update.executeQuery()) {
                if (!rows.next()) throw HttpError.conflict("Cette demande d’inscription n’est plus valable.");
                terms = rows.getString(1);
                privacy = rows.getString(2);
                acceptedAt = rows.getObject(3, OffsetDateTime.class);
                languages = IdentityStore.texts(rows.getArray(4));
                consent = rows.getBoolean(5);
            }
        }
        acceptTerms(connection, userId, terms, privacy, acceptedAt);
        // Accord à l'analyse d'utilisation donné sur le formulaire : daté de l'envoi du formulaire.
        if (consent) IdentityStore.analyticsConsent(connection, userId, true, acceptedAt);
        return languages;
    }

    private static void acceptTerms(Connection connection, UUID userId, String terms, String privacy,
                                    OffsetDateTime acceptedAt) throws SQLException {
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.terms_acceptances (user_id, document, version, accepted_at)
                values (?, 'terms', ?, ?), (?, 'privacy', ?, ?)
                on conflict do nothing
                """)) {
            insert.setObject(1, userId);
            insert.setString(2, terms);
            insert.setObject(3, acceptedAt);
            insert.setObject(4, userId);
            insert.setString(5, privacy);
            insert.setObject(6, acceptedAt);
            insert.executeUpdate();
        }
    }

    /** Questionnaire d'accueil d'un professeur inscrit : prérempli avec les langues de sa demande. */
    static void teacherProfile(Connection connection, UUID profileId, List<String> taught) throws SQLException {
        Array languages = connection.createArrayOf("text", taught.toArray());
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.teacher_profiles (profile_id, languages) values (?, ?)
                on conflict (profile_id) do nothing
                """)) {
            insert.setObject(1, profileId);
            insert.setArray(2, languages);
            insert.executeUpdate();
        } finally {
            languages.free();
        }
    }

    /**
     * Accès immédiat (EVO-095) : le compte, déjà créé « active », reçoit ce qu'une validation lui aurait donné
     * (questionnaire d'accueil du professeur prérempli) et l'événement account_activated part (source signup, sans
     * auteur, immediate vrai). La demande reste à examiner par l'administration.
     */
    static void open(Connection connection, Database db, UUID userId, String role, String languageId,
                     List<String> taught, UUID invitationId, String requestId) throws SQLException {
        if ("teacher".equals(role)) teacherProfile(connection, userId, taught);
        // EVO-110 : un professeur arrivé sans certificat reçoit aussitôt le rappel « Ajoutez votre certificat ».
        if ("teacher".equals(role)) CertificateStore.welcomeTeacher(connection, db, userId, requestId);
        Map<String, Object> data = new HashMap<>();
        data.put("invitationId", invitationId == null ? null : invitationId.toString());
        data.put("role", role);
        data.put("teacherId", null);
        data.put("languageId", languageId);
        data.put("source", "signup");
        data.put("by", null);
        data.put("immediate", true);
        db.record(connection, "identity.account_activated", "account", userId, "learner".equals(role) ? userId : null,
                requestId, data);
    }

    /** Liste de l'administration : demandes ouvertes par défaut (non vérifiées et à examiner), ou un statut. */
    List<SignupSummary> list(String status) {
        String where = status == null ? "where r.status in ('email_pending', 'awaiting_approval')" : "where r.status = ?";
        return db.read("list signups", connection -> {
            try (PreparedStatement query = connection.prepareStatement(VIEW + where
                    + " order by case r.status when 'awaiting_approval' then 0 else 1 end, r.created_at, r.id limit 500")) {
                if (status != null) query.setString(1, status);
                try (ResultSet rows = query.executeQuery()) {
                    List<SignupSummary> list = new ArrayList<>();
                    while (rows.next()) list.add(detail(rows).summary());
                    return list;
                }
            }
        });
    }

    SignupDetail detail(UUID id) {
        return db.read("read signup", connection -> {
            SignupDetail detail = detail(connection, id);
            if (detail == null) throw HttpError.notFound("Demande d’inscription introuvable.");
            return detail;
        });
    }

    /**
     * Valide une demande vérifiée : le compte s'ouvre (élève autonome, ou rattaché au professeur choisi ; professeur
     * dont le questionnaire d'accueil est prérempli avec ses langues), l'événement account_activated (source signup)
     * part. Le professeur validé ne reçoit aucune permission.
     */
    Decision approve(UUID adminId, UUID id, UUID teacherId, String note, String requestId) {
        String decisionNote = SignupRules.checkDecisionNote(note, false);
        return db.transaction("approve signup", connection -> {
            Locked request = lockRequest(connection, id);
            Account profile = identities.lock(connection, request.userId());
            if (request.accessOpened()) return confirmOpened(connection, id, profile, adminId, teacherId, decisionNote, requestId);
            if (!profile.pending() || profile.deletion() != null) {
                throw HttpError.conflict("Ce compte n’attend plus de validation.");
            }
            String languageId = profile.languageId();
            if (teacherId != null) {
                if (!profile.is("learner")) {
                    throw HttpError.badRequest("Le rattachement à un professeur concerne les élèves.");
                }
                Account teacher = identities.findAccount(connection, teacherId);
                if (teacher == null || !teacher.is("teacher") || !teacher.active() || teacher.deletion() != null) {
                    throw HttpError.badRequest("Le professeur sélectionné est introuvable ou désactivé.");
                }
                List<String> taught = identities.teacherLanguages(connection, teacherId);
                // EVO-149 : élève inscrit sans langue (choisie à l'accueil) : il reçoit la première langue de son
                // professeur, comme un élève invité sans langue.
                if (languageId == null && !taught.isEmpty()) languageId = taught.get(0);
                if (!taught.isEmpty() && !taught.contains(languageId)) {
                    throw HttpError.conflict("Le professeur référent n’enseigne pas cette langue.");
                }
            }
            CertificateStore.requireAcceptsNewLearners(connection, teacherId, null, false);
            db.setActor(connection, adminId);
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles set status = 'active', teacher_id = ?, language_id = ?, updated_at = now()
                    where id = ?
                    """)) {
                update.setObject(1, teacherId);
                update.setString(2, languageId);
                update.setObject(3, profile.id());
                update.executeUpdate();
            }
            if (profile.is("teacher")) teacherProfile(connection, profile.id(), request.languages());
            if (profile.is("teacher")) CertificateStore.welcomeTeacher(connection, db, profile.id(), requestId);
            decide(connection, id, "approved", adminId, decisionNote);
            Map<String, Object> data = new HashMap<>();
            data.put("invitationId", request.invitationId() == null ? null : request.invitationId().toString());
            data.put("role", profile.role());
            data.put("teacherId", teacherId == null ? null : teacherId.toString());
            data.put("languageId", languageId);
            data.put("source", "signup");
            data.put("by", adminId.toString());
            db.record(connection, "identity.account_activated", "account", profile.id(),
                    profile.is("learner") ? profile.id() : null, requestId, data);
            approved(connection, db, profile, true, adminId, requestId);
            // EVO-142 : l'élève rattaché à un professeur sans titre est prévenu (« Professeur en attente de certificat »).
            if (teacherId != null && profile.is("learner")) {
                CertificateStore.noticePendingTitle(connection, db, profile.id(), teacherId, requestId);
            }
            // Intention d'école de l'inscription (EVO-098), appliquée à l'ouverture du compte par la validation.
            SchoolStore.applyIntent(connection, db, identities, id, profile.id(), requestId);
            // EVO-103 : élève rattaché à un professeur d'une école, qui y entre avec lui.
            if (teacherId != null && profile.is("learner")) {
                SchoolStore.followReferent(connection, db, identities, profile.id(), null, teacherId, adminId, requestId);
            }
            return new Decision(profile.id(), profile.email(), profile.role(), true);
        });
    }

    /**
     * Valide une demande dont le compte est déjà ouvert par l'accès immédiat (EVO-095) : l'examen est clos, rien ne
     * change pour la personne (aucun courriel). Un élève peut être rattaché au professeur choisi, comme depuis sa
     * fiche. 409 si le compte n'est plus actif ou si sa suppression est programmée.
     */
    private Decision confirmOpened(Connection connection, UUID id, Account profile, UUID adminId, UUID teacherId,
                                   String decisionNote, String requestId) throws SQLException {
        if (!profile.active() || profile.deletion() != null) {
            throw HttpError.conflict("Ce compte n’est plus actif : sa demande ne peut plus être validée.");
        }
        if (teacherId != null) {
            if (!profile.is("learner")) {
                throw HttpError.badRequest("Le rattachement à un professeur concerne les élèves.");
            }
            CertificateStore.requireAcceptsNewLearners(connection, teacherId, profile.teacherId(), false);
            if (identities.assignTeacher(connection, adminId, profile.id(), teacherId, requestId, "admin")) {
                TeacherRequestStore.withdrawPending(connection, db, profile.id(), adminId, "assigned", requestId);
            }
        }
        decide(connection, id, "approved", adminId, decisionNote);
        db.setActor(connection, adminId);
        approved(connection, db, profile, false, adminId, requestId);
        return new Decision(profile.id(), profile.email(), profile.role(), false);
    }

    /** Type de l'événement d'une inscription validée (avis « Votre compte est validé » au titulaire, EVO-149). */
    static final String APPROVED = "identity.signup_approved";

    /**
     * Inscription validée par l'administration (EVO-149, demande du 22/12/2026) : l'événement prévient le titulaire
     * (avis dans l'appli, vignette et notification sur l'appareil). opened : la validation vient d'ouvrir le compte
     * (faux : compte déjà ouvert par l'accès immédiat, que la validation rend définitif). Aucun nom, aucune note.
     */
    static void approved(Connection connection, Database db, Account profile, boolean opened, UUID adminId,
                         String requestId) throws SQLException {
        Map<String, Object> data = new HashMap<>();
        data.put("userId", profile.id().toString());
        data.put("role", profile.role());
        data.put("opened", opened);
        data.put("by", adminId.toString());
        db.record(connection, APPROVED, "account", profile.id(), profile.is("learner") ? profile.id() : null,
                requestId, data);
    }

    /**
     * Refuse une demande vérifiée : demande close, suppression immédiate du compte à exécuter (§5). Un compte déjà
     * ouvert par l'accès immédiat (EVO-095) est supprimé de la même façon, avec ce qu'il a fait depuis ; jamais s'il
     * est devenu administrateur ni si sa suppression est déjà programmée (409 : sa fiche fait foi).
     */
    Rejection reject(UUID adminId, UUID id, String note, String requestId) {
        String decisionNote = SignupRules.checkDecisionNote(note, true);
        return db.transaction("reject signup", connection -> {
            Locked request = lockRequest(connection, id);
            Account profile = identities.lock(connection, request.userId());
            if (request.accessOpened()) {
                if (profile.is("admin")) {
                    throw HttpError.conflict("Ce compte est devenu administrateur : gérez-le depuis sa fiche.");
                }
                if (profile.erased() || profile.deletion() != null) {
                    throw HttpError.conflict("La suppression de ce compte est déjà programmée ou faite.");
                }
            } else if (!profile.pending()) {
                throw HttpError.conflict("Ce compte n’attend plus de validation.");
            }
            decide(connection, id, "rejected", adminId, decisionNote);
            UUID deletionId = deletions.scheduleNow(connection, profile, adminId, "admin", requestId);
            db.record(connection, "identity.signup_rejected", "signup_request", id, null, requestId,
                    Map.of("role", profile.role(), "by", adminId.toString()));
            return new Rejection(deletionId, profile.id(), profile.email(), detail(connection, id));
        });
    }

    /** Retrait par la personne inscrite en attente : demande close, suppression immédiate de son compte. */
    UUID withdraw(Account caller, String requestId) {
        return db.transaction("withdraw signup", connection -> {
            Account profile = identities.lock(connection, caller.id());
            if (!profile.pending()) throw HttpError.conflict("Aucune demande d’inscription n’est en attente pour ce compte.");
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.signup_requests set status = 'withdrawn', updated_at = now()
                    where user_id = ? and status = 'awaiting_approval'
                    """)) {
                update.setObject(1, profile.id());
                update.executeUpdate();
            }
            // EVO-134 : compte invité en attente de validation, retiré par la personne (liens retirés, invitant prévenu).
            InvitationReviewStore.withdraw(connection, db, profile.id(), requestId);
            UUID deletionId = deletions.scheduleNow(connection, profile, profile.id(), "self", requestId);
            db.record(connection, "identity.signup_withdrawn", "account", profile.id(), null, requestId,
                    Map.of("role", profile.role()));
            return deletionId;
        });
    }

    /** Lien non ouvert sous 7 jours : demande expirée (nouvelle demande possible). */
    int expire() {
        return db.read("expire signups", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.signup_requests set status = 'expired', updated_at = now()
                    where status = 'email_pending' and created_at < now() - interval '7 days'
                    """)) {
                return update.executeUpdate();
            }
        });
    }

    /** Demandes closes depuis 30 jours, avec l'utilisateur Auth jamais activé de leur invitation. */
    List<Purge> purgeable(int limit) {
        return db.read("list closed signups", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select r.id, i.id as invitation_id, i.invited_user_id, i.accepted_at is not null as accepted,
                           exists (select 1 from identity.profiles p where p.id = i.invited_user_id) as has_profile
                    from identity.signup_requests r
                    left join identity.invitations i on i.signup_request_id = r.id
                    where r.status in ('expired', 'rejected', 'withdrawn') and r.updated_at < now() - interval '30 days'
                    order by r.updated_at, r.id limit ?
                    """)) {
                query.setInt(1, limit);
                try (ResultSet rows = query.executeQuery()) {
                    List<Purge> list = new ArrayList<>();
                    while (rows.next()) {
                        UUID user = rows.getObject("invited_user_id", UUID.class);
                        list.add(new Purge(rows.getObject("id", UUID.class), rows.getObject("invitation_id", UUID.class),
                                user != null && !rows.getBoolean("has_profile") ? user : null, rows.getBoolean("accepted")));
                    }
                    return list;
                }
            }
        });
    }

    /** Efface une demande close et son invitation jamais acceptée ; une invitation acceptée relève de l'effacement. */
    boolean purge(Purge purge) {
        if (purge.accepted()) return false;
        return db.transaction("purge signup", connection -> {
            try (PreparedStatement detach = connection.prepareStatement(
                    "update identity.signup_requests set invitation_id = null where id = ?")) {
                detach.setObject(1, purge.requestId());
                detach.executeUpdate();
            }
            if (purge.invitationId() != null) {
                try (PreparedStatement delete = connection.prepareStatement(
                        "delete from identity.invitations where id = ? and accepted_at is null")) {
                    delete.setObject(1, purge.invitationId());
                    delete.executeUpdate();
                }
            }
            try (PreparedStatement delete = connection.prepareStatement(
                    "delete from identity.signup_requests where id = ? and status in ('expired', 'rejected', 'withdrawn')")) {
                delete.setObject(1, purge.requestId());
                return delete.executeUpdate() == 1;
            }
        });
    }

    /**
     * Compte « À traiter » de l'administration (cloche) : demandes vérifiées à examiner, dont en retard ; avec les comptes
     * invités en attente de validation (EVO-134).
     */
    record Counts(int toReview, int overdue) {}

    Counts counts() {
        return db.read("count signups", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*), count(*) filter (where waiting_since < now() - make_interval(days => ?))
                    from (select email_verified_at as waiting_since from identity.signup_requests
                          where status = 'awaiting_approval'
                          union all
                          select created_at from identity.invitation_reviews where status = 'awaiting_approval') open
                    """)) {
                query.setInt(1, SignupRules.OVERDUE_DAYS);
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    return new Counts(rows.getInt(1), rows.getInt(2));
                }
            }
        });
    }

    /** accessOpened : compte déjà ouvert par l'accès immédiat (EVO-095), la demande restant à examiner. */
    private record Locked(UUID userId, UUID invitationId, List<String> languages, boolean accessOpened) {}

    private Locked lockRequest(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select status, user_id, invitation_id, languages, access_opened_at is not null as access_opened
                from identity.signup_requests where id = ? for update
                """)) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Demande d’inscription introuvable.");
                String status = rows.getString("status");
                switch (status) {
                    case "awaiting_approval" -> { }
                    case "email_pending" -> throw HttpError.conflict(
                            "L’adresse n’a pas encore été vérifiée : la demande ne peut pas être examinée.");
                    case "approved" -> throw HttpError.conflict("Cette demande a déjà été validée.");
                    default -> throw HttpError.conflict("Cette demande est close.");
                }
                return new Locked(rows.getObject("user_id", UUID.class), rows.getObject("invitation_id", UUID.class),
                        IdentityStore.texts(rows.getArray("languages")), rows.getBoolean("access_opened"));
            }
        }
    }

    private static void decide(Connection connection, UUID id, String status, UUID adminId, String note)
            throws SQLException {
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.signup_requests
                set status = ?, decided_by = ?, decided_at = now(), decision_note = ?, updated_at = now()
                where id = ?
                """)) {
            update.setString(1, status);
            update.setObject(2, adminId);
            update.setString(3, note);
            update.setObject(4, id);
            update.executeUpdate();
        }
    }

    private SignupDetail detail(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(VIEW + "where r.id = ?")) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? detail(rows) : null;
            }
        }
    }

    private static SignupDetail detail(ResultSet rows) throws SQLException {
        OffsetDateTime verifiedAt = rows.getObject("email_verified_at", OffsetDateTime.class);
        return new SignupDetail(rows.getObject("id", UUID.class), rows.getString("display_name"), rows.getString("email"),
                rows.getString("role"), rows.getString("language_id"), IdentityStore.texts(rows.getArray("languages")),
                rows.getString("status"), verifiedAt != null,
                IdentityStore.text(rows.getObject("created_at", OffsetDateTime.class)), IdentityStore.text(verifiedAt),
                IdentityStore.text(rows.getObject("decided_at", OffsetDateTime.class)), rows.getBoolean("overdue"),
                rows.getString("motivation"), rows.getString("link"), rows.getString("terms_version"),
                rows.getString("privacy_version"), IdentityStore.text(rows.getObject("accepted_at", OffsetDateTime.class)),
                rows.getObject("user_id", UUID.class), decidedBy(rows), rows.getString("decision_note"),
                rows.getObject("access_opened_at", OffsetDateTime.class) != null, rows.getString("source"), null);
    }

    private static SignupResource.DecidedBy decidedBy(ResultSet rows) throws SQLException {
        UUID id = rows.getObject("decided_by", UUID.class);
        return id == null ? null : new SignupResource.DecidedBy(id, rows.getString("decided_by_name"));
    }
}
