package org.linguacap.identity;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SchoolResource.SchoolPerson;
import org.linguacap.identity.SchoolResource.SchoolTeacherInvitation;

/**
 * Invitations de professeurs par le principal d'une école (EVO-104), sans accès à la base : testées unitairement. Une
 * adresse inconnue reçoit un lien d'activation (new_account : compte professeur ouvert directement membre de l'école) ;
 * un professeur inscrit sans école reçoit une invitation qu'il accepte ou refuse dans l'application (existing_teacher).
 * Validité : 14 jours ; rappels au professeur à J+3 et J+7 après le dernier envoi ; 20 invitations par jour et par
 * école au plus.
 */
final class SchoolInvitationRules {
    static final Duration VALIDITY = Duration.ofDays(14);
    static final int DAILY_LIMIT = 20;
    /** Invitations servies dans la fiche de l'administration (les plus récentes). */
    static final int ADMIN_LIMIT = 50;
    /** Invitations servies au principal (les plus récentes). */
    static final int LIST_LIMIT = 200;
    static final int FIRST_REMINDER_DAYS = 3;
    static final int SECOND_REMINDER_DAYS = 7;

    static final String NEW_ACCOUNT = "new_account";
    static final String EXISTING_TEACHER = "existing_teacher";

    static final String ALREADY_IN_SCHOOL = "Ce professeur fait déjà partie d’une école.";
    static final String NOT_A_TEACHER = "Cette adresse n’est pas celle d’un professeur.";
    static final String INACTIVE = "Ce compte professeur n’est pas ouvert : il ne peut pas être invité pour le moment.";
    static final String ALREADY_INVITED = "Une invitation est déjà en attente pour cette adresse.";
    static final String LIMIT_REACHED = "Votre école a déjà envoyé " + DAILY_LIMIT + " invitations en 24 heures : "
            + "réessayez demain.";
    static final String NOT_FOUND = "Invitation introuvable.";
    static final String EXPIRED = "Cette invitation a expiré : demandez au principal de vous la renvoyer.";
    static final String CLOSED = "Cette invitation n’est plus en attente.";

    private SchoolInvitationRules() {}

    /**
     * Compte qui porte l'adresse invitée : role et status du profil, inSchool : membre actif d'une école non supprimée.
     */
    record Target(UUID id, String role, String status, boolean inSchool) {}

    /**
     * Genre de l'invitation selon le compte de l'adresse : aucun → new_account ; professeur ouvert sans école →
     * existing_teacher ; 409 pour un professeur déjà dans une école, un autre rôle ou un compte qui n'est pas ouvert.
     */
    static String kind(Target target) {
        if (target == null) return NEW_ACCOUNT;
        if (!"teacher".equals(target.role())) throw HttpError.conflict(NOT_A_TEACHER);
        if (target.inSchool()) throw HttpError.conflict(ALREADY_IN_SCHOOL);
        if (!"active".equals(target.status())) throw HttpError.conflict(INACTIVE);
        return EXISTING_TEACHER;
    }

    /** 409 au-delà de 20 invitations créées par l'école en 24 heures. */
    static void checkDailyLimit(int sentLastDay) {
        if (sentLastDay >= DAILY_LIMIT) throw HttpError.conflict(LIMIT_REACHED);
    }

    /** Invitation lue : statut enregistré, une invitation en attente échue valant « expired ». */
    record Invitation(UUID id, UUID schoolId, String email, String displayName, String kind, String status,
                      UUID teacherId, String teacherName, String teacherPhotoUrl, UUID invitationId, UUID invitedBy,
                      OffsetDateTime invitedAt, OffsetDateTime expiresAt, OffsetDateTime lastSentAt, int sendCount,
                      int reminders, OffsetDateTime decidedAt) {

        /** Statut au moment de la lecture (now). */
        String status(OffsetDateTime now) {
            return "pending".equals(status) && !expiresAt.isAfter(now) ? "expired" : status;
        }

        boolean open(OffsetDateTime now) {
            return "pending".equals(status(now));
        }

        SchoolTeacherInvitation view(OffsetDateTime now) {
            String live = status(now);
            OffsetDateTime decided = decidedAt != null ? decidedAt : "expired".equals(live) ? expiresAt : null;
            SchoolPerson teacher = teacherId == null || teacherName == null ? null
                    : new SchoolPerson(teacherId, teacherName, teacherPhotoUrl);
            return new SchoolTeacherInvitation(id, email, displayName, kind, live, IdentityStore.text(invitedAt),
                    IdentityStore.text(expiresAt), IdentityStore.text(decided), teacher);
        }
    }

    /** L'invitation est adressée à ce professeur (compte invité, ou compte ouvert par son lien). */
    static boolean addressedTo(Invitation invitation, UUID teacherId) {
        return invitation != null && teacherId != null && teacherId.equals(invitation.teacherId());
    }

    /**
     * Réponse du professeur : 404 si l'invitation ne lui est pas adressée ; 409 si elle a expiré ou n'est plus en
     * attente.
     */
    static void checkAnswer(Invitation invitation, UUID teacherId, OffsetDateTime now) {
        if (!addressedTo(invitation, teacherId)) throw HttpError.notFound(NOT_FOUND);
        String status = invitation.status(now);
        if ("expired".equals(status)) throw HttpError.conflict(EXPIRED);
        if (!"pending".equals(status)) throw HttpError.conflict(CLOSED);
    }

    /** Renvoi par le principal : invitation en attente ou expirée (409 sinon). */
    static void checkResend(Invitation invitation, OffsetDateTime now) {
        String status = invitation.status(now);
        if (!"pending".equals(status) && !"expired".equals(status)) {
            throw HttpError.conflict("Cette invitation est close : invitez de nouveau cette adresse.");
        }
    }

    /** Annulation par le principal : invitation en attente (une invitation close reste telle quelle, 409). */
    static void checkCancel(Invitation invitation, OffsetDateTime now) {
        if (!invitation.open(now)) throw HttpError.conflict(CLOSED);
    }

    /**
     * Rappel dû au professeur invité (existing_teacher, en attente et valable) : 1 à J+3, 2 à J+7 après le dernier
     * envoi, chacun une fois ; 0 sinon. Un rappel manqué (traitement arrêté) n'est pas rattrapé après le suivant.
     */
    static int reminderDue(Invitation invitation, OffsetDateTime now) {
        if (!EXISTING_TEACHER.equals(invitation.kind()) || !invitation.open(now)) return 0;
        OffsetDateTime base = invitation.lastSentAt() != null ? invitation.lastSentAt() : invitation.invitedAt();
        if (invitation.reminders() < 2 && !base.plusDays(SECOND_REMINDER_DAYS).isAfter(now)) return 2;
        if (invitation.reminders() < 1 && !base.plusDays(FIRST_REMINDER_DAYS).isAfter(now)) return 1;
        return 0;
    }

    /** Jour du rappel (3 ou 7) porté par l'événement, d'après le rang du rappel. */
    static int reminderDay(int reminder) {
        return reminder >= 2 ? SECOND_REMINDER_DAYS : FIRST_REMINDER_DAYS;
    }
}
