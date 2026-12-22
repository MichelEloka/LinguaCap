package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.Secrets;

/**
 * Traitement quotidien d'Identités (§2.2), appelé par Cloud Scheduler à 3 h (Paris) avec l'identité de service
 * dédiée (jeton OIDC vérifié par Cloud Run, compte contrôlé ici), ou par la recette avec le secret interne :
 * suppressions échues (programmées, en attente d'une réaffectation, en échec), demandes d'inscription non vérifiées
 * expirées à 7 jours, demandes closes purgées à 30 jours (avec l'utilisateur Auth jamais activé), journal des
 * courriels purgé à 90 jours ; vague 4 : liens de suivi et demandes de suivi échus expirés, relais des demandes
 * acceptées vers Apprentissage rejoués ; EVO-096 : journal des codes SMS purgé à 30 jours ; EVO-102 : rappels des
 * élèves de moins de 15 ans sans suiveur accepté (élève, référent, parent invité), suppression de ceux dont l'échéance
 * est passée, pièces d'identité des suiveurs expirées à 30 jours et fichiers des pièces closes effacés ; EVO-104 et
 * EVO-106 : invitations de professeurs par les écoles échues à 14 jours, rappels aux professeurs invités à J+3 et J+7
 * (avis et courriel), rappel aux principaux des demandes d'adhésion en attente depuis 3 jours, invitations closes
 * purgées à 90 jours ; EVO-108 à EVO-111 : rappels et délai des professeurs sans certificat vérifié, scans des
 * certificats clos effacés, parcours des élèves devenus professeurs clos. Idempotent ; un seul passage à la fois
 * (verrou consultatif).
 */
@Path("/v1/internal/identity/jobs")
@Produces(MediaType.APPLICATION_JSON)
public class IdentityJobs {
    private static final Logger LOG = Logger.getLogger(IdentityJobs.class);
    static final String LOCK = "linguacap.identity.daily";
    static final int DELETIONS_PER_RUN = 50;
    static final int PURGES_PER_RUN = 200;
    static final int HANDOVERS_PER_RUN = 100;

    @Context HttpHeaders headers;
    @Inject Database db;
    @Inject AgroalDataSource dataSource;
    @Inject DeletionStore deletions;
    @Inject SignupStore signups;
    @Inject Erasure erasure;
    @Inject Mailer mailer;
    @Inject SupabaseInvites supabase;
    @Inject ObjectMapper json;
    @Inject FollowerStore followers;
    @Inject TeacherRequestStore requests;
    @Inject PhoneStore phones;
    @Inject MinorStore minors;
    @Inject IdentityCheckStore checks;
    @Inject IdentityDocuments documents;
    @Inject InvitationStore invitations;
    @Inject SchoolInvitationStore schoolInvitations;
    @Inject CertificateStore certificates;
    @Inject TeacherApplicationStore teacherApplications;
    @Inject LearnerPaths learnerPaths;
    @Inject InvitationReviewStore reviews;
    @Inject ClassStore classes;

    @ConfigProperty(name = "lingua.internal-secret") Optional<String> secret;
    @ConfigProperty(name = "lingua.cloud-run") boolean cloudRun;
    @ConfigProperty(name = "lingua.scheduler-account") Optional<String> schedulerAccount;

    /**
     * Résumé d'un passage ; ran faux si un autre passage était en cours. EVO-102 : minorReminders (rappels du jour aux
     * élèves et à leur référent), parentReminders (invitations de suivi relancées), minorsDeleted (élèves supprimés
     * faute de suiveur accepté), identityChecksExpired, identityDocumentsErased (fichiers effacés de Storage).
     * EVO-104/106 : schoolInvitationsExpired, schoolInvitationReminders (rappels aux professeurs invités),
     * schoolRequestReminders (principaux relancés), schoolInvitationsPurged. EVO-108 à EVO-111 : certificateReminders
     * (rappels aux professeurs sans certificat vérifié), teacherCertificatesExpired (délais passés), certificateScansErased
     * (scans effacés de Storage), learnerPathsClosed (parcours des élèves devenus professeurs clos chez Apprentissage).
     * EVO-120 : classLevelsChanged (classes « par niveau atteint » dont le niveau a suivi la majorité de leurs élèves).
     * EVO-142 : teacherTitleNotices (élèves prévenus que leur professeur attend son certificat).
     */
    public record Summary(boolean ran, int deletionsDone, int deletionsWaiting, int deletionsFailed,
                          int signupsExpired, int signupsPurged, int authUsersDeleted, int mailsPurged,
                          int followerLinksExpired, int teacherRequestsExpired, int handoversReplayed,
                          int handoversPending, int phoneChecksPurged, int minorReminders, int parentReminders,
                          int minorsDeleted, int identityChecksExpired, int identityDocumentsErased,
                          int schoolInvitationsExpired, int schoolInvitationReminders, int schoolRequestReminders,
                          int schoolInvitationsPurged, int certificateReminders, int teacherCertificatesExpired,
                          int certificateScansErased, int learnerPathsClosed, int classLevelsChanged,
                          int teacherTitleNotices) {}

    @POST
    @Path("/daily")
    public Summary daily() {
        authorize();
        // Verrou de session tenu sur une connexion dédiée pendant tout le passage.
        try (Connection lock = dataSource.getConnection()) {
            if (!tryLock(lock)) {
                LOG.info("Identity daily job already running: skipped");
                return new Summary(false, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
                        0);
            }
            try {
                return run();
            } finally {
                unlock(lock);
            }
        } catch (SQLException error) {
            throw db.failure("daily job lock", error);
        }
    }

    private Summary run() {
        int done = 0;
        int waiting = 0;
        int failed = 0;
        for (UUID id : deletions.due(DELETIONS_PER_RUN)) {
            switch (erasure.run(id)) {
                case DONE -> done++;
                case WAITING -> waiting++;
                case FAILED -> failed++;
                case SKIPPED -> { }
            }
        }
        int expired = signups.expire();
        int purged = 0;
        int authDeleted = 0;
        List<SignupStore.Purge> closed = signups.purgeable(PURGES_PER_RUN);
        for (SignupStore.Purge purge : closed) {
            if (purge.unusedAuthUser() != null) {
                try {
                    supabase.deleteUser(purge.unusedAuthUser());
                    authDeleted++;
                } catch (WebApplicationException error) {
                    // Utilisateur Auth non supprimé : la demande reste, reprise au passage suivant.
                    continue;
                }
            }
            if (signups.purge(purge)) purged++;
        }
        // EVO-134 : demandes de validation des comptes invités closes depuis 30 jours (comptées avec les inscriptions).
        if (reviews != null) purged += reviews.purge();
        int mails = mailer.purge();
        // EVO-102 : avant l'expiration des liens, pour qu'une invitation relancée aujourd'hui ne soit pas close.
        MinorPass minorPass = minors();
        int linksExpired = followers.expire("");
        int requestsExpired = requests.expire("");
        int replayed = 0;
        int stillPending = 0;
        for (TeacherRequestStore.Handover handover : requests.pendingHandovers(HANDOVERS_PER_RUN)) {
            if (requests.handover(handover.teacherId(), handover, "")) replayed++;
            else stillPending++;
        }
        // Journal des envois et des essais de code SMS (EVO-096) : gardé 30 jours.
        int phoneChecks = phones.purge();
        SchoolPass schoolPass = schools();
        CertificatePass certificatePass = certificates();
        // EVO-120 : niveau des classes « par niveau atteint » (majorité stricte de leurs élèves).
        int classLevels = classLevels();
        Summary summary = new Summary(true, done, waiting, failed, expired, purged, authDeleted, mails, linksExpired,
                requestsExpired, replayed, stillPending, phoneChecks, minorPass.reminders(), minorPass.relaunches(),
                minorPass.deleted(), minorPass.checksExpired(), minorPass.documentsErased(), schoolPass.expired(),
                schoolPass.reminders(), schoolPass.principals(), schoolPass.purged(), certificatePass.reminders(),
                certificatePass.expired(), certificatePass.erased(), certificatePass.pathsClosed(), classLevels,
                certificatePass.titleNotices());
        LOG.infof("Identity daily job: %d deletions done, %d waiting, %d failed; %d signups expired, %d purged; "
                + "%d mails purged; %d follower links and %d teacher requests expired; %d handovers replayed, %d pending; "
                + "%d phone checks purged",
                done, waiting, failed, expired, purged, mails, linksExpired, requestsExpired, replayed, stillPending,
                phoneChecks);
        LOG.infof("Identity daily job (minors): %d reminders, %d parent reminders, %d minors deleted; %d identity "
                + "checks expired, %d identity documents erased", minorPass.reminders(), minorPass.relaunches(),
                minorPass.deleted(), minorPass.checksExpired(), minorPass.documentsErased());
        LOG.infof("Identity daily job (schools): %d teacher invitations expired, %d reminders, %d principals reminded, "
                + "%d invitations purged", schoolPass.expired(), schoolPass.reminders(), schoolPass.principals(),
                schoolPass.purged());
        LOG.infof("Identity daily job (certificates): %d reminders, %d teachers past their deadline, %d scans erased, "
                + "%d learner paths closed, %d teacher title notices", certificatePass.reminders(),
                certificatePass.expired(), certificatePass.erased(), certificatePass.pathsClosed(),
                certificatePass.titleNotices());
        LOG.infof("Identity daily job (classes): %d class levels changed", classLevels);
        return summary;
    }

    /** Classes qui suivent le niveau de leurs élèves (EVO-120) ; une erreur est notée et le traitement continue. */
    private int classLevels() {
        try {
            return ClassResource.followAll(classes, learnerPaths, MinorRules.SYSTEM);
        } catch (WebApplicationException error) {
            LOG.warnf("Class levels postponed (HTTP %d)", error.getResponse().getStatus());
            return 0;
        }
    }

    /** Résultat du passage des certificats (EVO-108 à EVO-111). */
    record CertificatePass(int reminders, int expired, int erased, int pathsClosed, int titleNotices) {}

    /**
     * Certificats et professeurs certifiés : rappels aux professeurs sans certificat vérifié (jour 0, J+7, J+14, J+21,
     * J+27, J+29 de leur délai) et délai passé (avis par l'événement), scans des certificats décidés ou retirés effacés,
     * dépôts jamais finalisés retirés, clôture chez Apprentissage des parcours des élèves devenus professeurs rejouée,
     * élèves d'un professeur sans titre prévenus une fois (EVO-142, élèves déjà rattachés à la mise en production
     * compris). Chaque partie est indépendante : une erreur est notée et la suite du traitement continue.
     */
    private CertificatePass certificates() {
        int reminders = 0;
        int expired = 0;
        int erased = 0;
        int closed = 0;
        try {
            CertificateStore.Reminders pass = certificates.remind("");
            reminders = pass.sent();
            expired = pass.expired();
        } catch (WebApplicationException error) {
            LOG.warnf("Certificate reminders postponed (HTTP %d)", error.getResponse().getStatus());
        }
        try {
            List<UUID> scans = certificates.toErase();
            if (!scans.isEmpty()) {
                List<IdentityDocuments.Stored> stored = documents.discard(MinorRules.SYSTEM, scans, false, "");
                List<UUID> removed = IdentityCheckResource.erase(supabase, stored);
                documents.erased(MinorRules.SYSTEM, removed, "");
                certificates.erased(removed);
                erased = removed.size();
            }
        } catch (WebApplicationException error) {
            LOG.warnf("Certificate scans erasure postponed (HTTP %d)", error.getResponse().getStatus());
        }
        try {
            for (Map.Entry<UUID, UUID> pending : teacherApplications.pathsToClose().entrySet()) {
                if (learnerPaths.close(MinorRules.SYSTEM, pending.getValue(), "")) {
                    teacherApplications.pathsClosed(pending.getKey());
                    closed++;
                }
            }
        } catch (WebApplicationException error) {
            LOG.warnf("Learner paths closing postponed (HTTP %d)", error.getResponse().getStatus());
        }
        int titleNotices = 0;
        try {
            titleNotices = certificates.noticePendingTitles("");
        } catch (WebApplicationException error) {
            LOG.warnf("Teacher title notices postponed (HTTP %d)", error.getResponse().getStatus());
        }
        return new CertificatePass(reminders, expired, erased, closed, titleNotices);
    }

    /** Résultat du passage des invitations d'école (EVO-104, EVO-106). */
    record SchoolPass(int expired, int reminders, int principals, int purged) {}

    /**
     * Invitations de professeurs par les écoles : échues, rappels (avis par l'événement, courriel au professeur
     * invité), rappel aux principaux, purge. Une erreur est notée et le traitement continue.
     */
    private SchoolPass schools() {
        try {
            SchoolInvitationStore.Pass pass = schoolInvitations.daily("");
            for (SchoolInvitationStore.Reminder reminder : pass.reminders()) {
                if (reminder.teacherId() == null || reminder.email() == null) continue;
                Map<String, String> params = Map.of("school", reminder.schoolName() == null ? "" : reminder.schoolName(),
                        "expiresAt", Mailer.frenchDate(reminder.expiresAt()));
                mailer.send(Mailer.Kind.SCHOOL_TEACHER_REMINDER, reminder.teacherId(), reminder.email(), params, true);
            }
            return new SchoolPass(pass.expired(), pass.reminders().size(), pass.principals(), pass.purged());
        } catch (WebApplicationException error) {
            LOG.warnf("School invitations pass postponed (HTTP %d)", error.getResponse().getStatus());
            return new SchoolPass(0, 0, 0, 0);
        }
    }

    /** Résultat du passage des mineurs et des pièces d'identité (EVO-102). */
    record MinorPass(int reminders, int relaunches, int deleted, int checksExpired, int documentsErased) {}

    /**
     * Mineurs et pièces d'identité (EVO-102) : rappels du jour (avis par l'événement, courriels à l'élève et au
     * référent, relance du parent invité par un lien d'activation neuf), suppression des élèves dont l'échéance est
     * passée, pièces expirées, fichiers des pièces closes et des dépôts abandonnés effacés. Chaque partie est
     * indépendante : une erreur est notée et la suite du traitement continue.
     */
    private MinorPass minors() {
        int reminders = 0;
        int relaunched = 0;
        int deleted = 0;
        int checksExpired = 0;
        int erased = 0;
        try {
            MinorStore.Pass pass = minors.remind("");
            reminders = pass.reminders().size();
            for (MinorStore.Reminder reminder : pass.reminders()) {
                Map<String, String> params = Map.of("deadline", Mailer.frenchDate(reminder.deadline()),
                        "daysLeft", String.valueOf(reminder.daysLeft()));
                mailer.send(Mailer.Kind.MINOR_REMINDER, reminder.learnerId(), reminder.learnerEmail(), params, true);
                if (reminder.teacherId() != null && reminder.teacherEmail() != null) {
                    mailer.send(Mailer.Kind.MINOR_REMINDER_TEACHER, reminder.teacherId(), reminder.teacherEmail(),
                            params, true);
                }
            }
            for (MinorStore.Relaunch relaunch : pass.relaunches()) {
                try {
                    UUID userId = supabase.sendFollowerReminder(relaunch.email(), relaunch.displayName(),
                            relaunch.invitedUserId(), relaunch.deadline());
                    if (userId != null) invitations.markSent(relaunch.invitationId(), userId, null, true, "");
                    relaunched++;
                } catch (WebApplicationException error) {
                    LOG.warnf("Follower reminder not delivered (HTTP %d)", error.getResponse().getStatus());
                }
            }
        } catch (WebApplicationException error) {
            LOG.warnf("Minor reminders postponed (HTTP %d)", error.getResponse().getStatus());
        }
        try {
            for (UUID learnerId : minors.due()) {
                UUID deletionId = minors.scheduleDeletion(learnerId, "");
                if (deletionId == null) continue;
                deleted++;
                erasure.run(deletionId);
            }
        } catch (WebApplicationException error) {
            LOG.warnf("Minor deletions postponed (HTTP %d)", error.getResponse().getStatus());
        }
        try {
            checksExpired = checks.expire("");
            List<UUID> closed = checks.toErase();
            List<IdentityDocuments.Stored> stored = documents.discard(MinorRules.SYSTEM, closed, true, "");
            List<UUID> removed = IdentityCheckResource.erase(supabase, stored);
            documents.erased(MinorRules.SYSTEM, removed, "");
            checks.erased(removed);
            erased = removed.size();
        } catch (WebApplicationException error) {
            LOG.warnf("Identity documents erasure postponed (HTTP %d)", error.getResponse().getStatus());
        }
        minors.purge();
        return new MinorPass(reminders, relaunched, deleted, checksExpired, erased);
    }

    private static boolean tryLock(Connection connection) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select pg_try_advisory_lock(hashtextextended(?, 0))")) {
            statement.setString(1, LOCK);
            try (ResultSet rows = statement.executeQuery()) {
                rows.next();
                return rows.getBoolean(1);
            }
        }
    }

    private static void unlock(Connection connection) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select pg_advisory_unlock(hashtextextended(?, 0))")) {
            statement.setString(1, LOCK);
            statement.execute();
        }
    }

    private void authorize() {
        if (Secrets.match(secret.orElse(null), headers.getHeaderString(Actor.INTERNAL_SECRET))) return;
        if (cloudRun && schedulerAccount.filter(account -> !account.isBlank()).isPresent()
                && schedulerAccount.get().equals(tokenEmail(headers.getHeaderString(HttpHeaders.AUTHORIZATION)))) {
            return;
        }
        throw HttpError.forbidden("Traitement réservé à la planification d’Identités.");
    }

    /** Compte porté par le jeton OIDC que Cloud Run a déjà vérifié avant de transmettre la requête. */
    private String tokenEmail(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) return null;
        String[] parts = authorization.substring(7).split("\\.");
        if (parts.length != 3) return null;
        try {
            JsonNode claims = json.readTree(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8));
            return claims.path("email_verified").asBoolean(false) ? claims.path("email").asText(null) : null;
        } catch (IllegalArgumentException | java.io.IOException error) {
            return null;
        }
    }
}
