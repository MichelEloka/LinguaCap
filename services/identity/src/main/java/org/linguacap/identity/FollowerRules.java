package org.linguacap.identity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Règles des suiveurs (EVO-022, décisions Q1 = C et Q2 = C), sans accès à la base : testées unitairement.
 * <p>
 * Un lien élève ↔ suiveur passe par invited (en attente du suiveur), puis, pour un suiveur proposé par le professeur
 * ou l'administration à un élève de 15 ans ou plus, par pending_learner (en attente de l'élève), avant active.
 * L'élève invite seul (son accord est donné), et le lien posé par le référent ou l'administration pour un élève de
 * moins de 15 ans est « imposé » : actif dès l'accord du suiveur, retiré par eux seuls. Le suiveur n'est jamais du
 * personnel : aucune de ces règles ne lui ouvre une donnée d'élève hors de son lien.
 */
final class FollowerRules {
    static final Set<String> RELATIONS = Set.of("parent", "tutor", "other");
    static final Set<String> OPEN = Set.of("invited", "pending_learner", "active");
    /** Suiveurs d'un élève : liens ouverts (invités, en attente, actifs) au plus. */
    static final int MAX_OPEN_LINKS = 3;
    /** Élèves suivis par un même suiveur (liens actifs ou en attente de l'élève). */
    static final int MAX_FOLLOWED = 5;
    /** Invitations envoyées par un élève sur 24 heures. */
    static final int INVITES_PER_DAY = 5;
    static final Duration LINK_VALIDITY = Duration.ofDays(7);
    /** État servi aux autres services quand un lien actif touche un compte désactivé ou supprimé. */
    static final String SUSPENDED = "suspended";
    /** Réponse identique quelle que soit l'adresse (aucune énumération des comptes). */
    static final String INVITE_MESSAGE = "Invitation enregistrée : si cette adresse peut être utilisée pour suivre "
            + "des progrès sur LinguaKarl, la personne recevra une invitation valable 7 jours.";

    private FollowerRules() {}

    /**
     * Appelant d'une route de suivi : rôle et identifiant ; tester : testeur, dont les invitations créent des comptes de
     * test (EVO-058).
     */
    record Caller(UUID id, String role, boolean tester) {
        Caller(UUID id, String role) {
            this(id, role, false);
        }

        boolean admin() { return "admin".equals(role); }
        boolean teacher() { return "teacher".equals(role); }
        boolean learner() { return "learner".equals(role); }
        boolean follower() { return "follower".equals(role); }
    }

    /** Lien tel que les règles le voient. */
    record Link(UUID id, UUID learnerId, UUID followerId, String status, String invitedByRole, UUID invitedBy,
                boolean imposed, OffsetDateTime expiresAt) {

        /** État au moment de la lecture : un lien invité ou en attente échu est expiré, même avant le traitement quotidien. */
        String liveStatus(OffsetDateTime now) {
            return live(status, expiresAt, now);
        }

        boolean proposedByStaff() {
            return !"learner".equals(invitedByRole);
        }
    }

    static String live(String status, OffsetDateTime expiresAt, OffsetDateTime now) {
        if (("invited".equals(status) || "pending_learner".equals(status)) && expiresAt != null && !expiresAt.isAfter(now)) {
            return "expired";
        }
        return status;
    }

    /**
     * État servi aux autres services (Suivi, Apprentissage) : « active » seulement si le lien est actif et les deux
     * comptes sont actifs ; un compte désactivé, en attente ou supprimé donne « suspended » (aucun accès du suiveur,
     * fil en lecture seule pour l'élève).
     */
    static String serviceStatus(String liveStatus, String learnerStatus, String followerStatus) {
        if ("active".equals(liveStatus) && !("active".equals(learnerStatus) && "active".equals(followerStatus))) {
            return SUSPENDED;
        }
        return liveStatus;
    }

    static String checkRelation(String relation) {
        if (relation == null || !RELATIONS.contains(relation)) {
            throw HttpError.badRequest("Indiquez le lien avec l’élève : parent, tutor ou other.");
        }
        return relation;
    }

    /** Nom affiché proposé par l'auteur de l'invitation (mêmes règles que le nom d'un compte). */
    static String checkDisplayName(String displayName) {
        return AccountRules.checkDisplayName(displayName);
    }

    /** Empreinte de l'adresse normalisée : deux invitations de la même adresse ne créent pas deux liens ouverts. */
    static String emailHash(String normalizedEmail) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(normalizedEmail.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /**
     * Qui peut inviter un suiveur pour cet élève : l'élève lui-même, son professeur référent, l'administration. Un
     * suiveur, un membre de l'équipe ou un autre professeur ne le peuvent jamais (403).
     */
    static String inviterRole(Caller caller, Account learner) {
        if (caller.learner() && caller.id().equals(learner.id())) return "learner";
        if (caller.admin()) return "admin";
        if (caller.teacher() && caller.id().equals(learner.teacherId())) return "teacher";
        throw HttpError.forbidden("Seuls l’élève, son professeur référent et l’administration invitent un suiveur.");
    }

    /** Référent ou administration : fiche « Suiveurs » de l'élève (403 pour tout autre compte, suiveur compris). */
    static void checkStaffAccess(Caller caller, Account learner) {
        if (caller.admin() || caller.teacher() && caller.id().equals(learner.teacherId())) return;
        throw HttpError.forbidden("Les suiveurs d’un élève sont gérés par son professeur référent et l’administration.");
    }

    /** Élève suivi : compte élève connu, ni supprimé ni en attente d'inscription (404 sinon). */
    static void checkLearner(Account learner) {
        if (learner == null || !learner.is("learner") || learner.erased() || learner.pending()) {
            throw HttpError.notFound("Élève introuvable.");
        }
    }

    /** Invitation : l'élève doit être actif, avoir moins de 3 liens ouverts ; un élève n'envoie pas plus de 5 invitations par jour. */
    static void checkInvite(Account learner, String inviterRole, int openLinks, int invitesToday) {
        if (!learner.active()) {
            throw HttpError.conflict("Ce compte élève est désactivé : aucun suiveur ne peut être invité.");
        }
        if (openLinks >= MAX_OPEN_LINKS) {
            throw HttpError.conflict("Un élève a " + MAX_OPEN_LINKS + " suiveurs au plus : retirez d’abord un suiveur "
                    + "ou une invitation en cours.");
        }
        if ("learner".equals(inviterRole) && invitesToday >= INVITES_PER_DAY) {
            throw HttpError.conflict("Vous avez envoyé " + INVITES_PER_DAY + " invitations aujourd’hui : réessayez demain.");
        }
    }

    /** Lien imposé : élève de moins de 15 ans et suiveur invité par le référent ou l'administration. */
    static boolean imposed(String inviterRole, boolean under15) {
        return under15 && !"learner".equals(inviterRole);
    }

    /**
     * Accord du suiveur (avec la déclaration de majorité si elle manque) : renvoie l'état suivant, active (invité par
     * l'élève, ou lien imposé) ou pending_learner (proposé par le professeur ou l'administration). Rejoué sur un lien
     * déjà accepté : son état est renvoyé tel quel.
     */
    static String followerAccept(Link link, OffsetDateTime now, Boolean adultDeclared, boolean alreadyDeclared,
                                 boolean learnerActive, int followed) {
        String status = link.liveStatus(now);
        if ("active".equals(status) || "pending_learner".equals(status)) return status;
        if ("expired".equals(status)) {
            throw HttpError.conflict("Cette invitation a expiré : demandez à la personne de vous inviter de nouveau.");
        }
        if (!"invited".equals(status)) throw HttpError.conflict("Cette invitation n’est plus valable.");
        if (Boolean.FALSE.equals(adultDeclared) || adultDeclared == null && !alreadyDeclared) {
            throw HttpError.badRequest("Confirmez que vous avez 18 ans ou plus pour suivre les progrès d’un élève.");
        }
        if (!learnerActive) throw HttpError.conflict("Ce compte élève n’est plus disponible.");
        if (followed >= MAX_FOLLOWED) {
            throw HttpError.conflict("Vous suivez déjà " + MAX_FOLLOWED + " élèves : cessez d’en suivre un avant "
                    + "d’accepter cette invitation.");
        }
        return link.imposed() || !link.proposedByStaff() ? "active" : "pending_learner";
    }

    /**
     * « Ne plus suivre » ou refus d'une invitation par le suiveur : renvoie l'état final (declined pour une invitation,
     * revoked sinon), ou null si le lien est déjà clos. Un lien imposé à un élève de moins de 15 ans se retire par
     * l'administration (403).
     */
    static String followerLeave(Link link, OffsetDateTime now) {
        String status = link.liveStatus(now);
        if (!OPEN.contains(status)) return null;
        if (link.imposed() && !"invited".equals(status)) {
            throw HttpError.forbidden("Ce suivi a été mis en place par le professeur de l’élève : demandez à "
                    + "l’administration de LinguaKarl d’y mettre fin.");
        }
        return "invited".equals(status) ? "declined" : "revoked";
    }

    /** Retrait par l'élève : tout lien ouvert sauf un lien imposé (403) ; null si déjà clos. */
    static String learnerRevoke(Link link, OffsetDateTime now) {
        String status = link.liveStatus(now);
        if (!OPEN.contains(status)) return null;
        if (link.imposed()) {
            throw HttpError.forbidden("Ce suivi a été mis en place par votre professeur : lui seul ou l’administration "
                    + "peuvent y mettre fin.");
        }
        return "revoked";
    }

    /** Accord de l'élève à un suiveur proposé : seulement quand le suiveur a accepté (pending_learner). */
    static boolean learnerAccept(Link link, OffsetDateTime now) {
        String status = link.liveStatus(now);
        if ("active".equals(status)) return false;
        if (!link.proposedByStaff()) throw HttpError.conflict("Vous avez vous-même invité ce suiveur.");
        if ("invited".equals(status)) {
            throw HttpError.conflict("Ce suiveur n’a pas encore accepté l’invitation : vous pourrez donner votre accord "
                    + "ensuite.");
        }
        if (!"pending_learner".equals(status)) throw HttpError.conflict("Cette proposition n’est plus valable.");
        return true;
    }

    /** Refus par l'élève d'un suiveur proposé (invité ou en attente de son accord) ; null si déjà clos. */
    static String learnerDecline(Link link, OffsetDateTime now) {
        String status = link.liveStatus(now);
        if (!OPEN.contains(status)) return null;
        if (!link.proposedByStaff()) throw HttpError.conflict("Retirez plutôt ce suiveur.");
        if (link.imposed()) {
            throw HttpError.forbidden("Ce suivi a été mis en place par votre professeur : lui seul ou l’administration "
                    + "peuvent y mettre fin.");
        }
        if ("active".equals(status)) throw HttpError.conflict("Ce suiveur est déjà actif : retirez-le.");
        return "declined";
    }

    /**
     * Retrait par le personnel : l'administration retire tout lien ; le référent retire un lien imposé ou une
     * proposition qu'il a faite ; null si déjà clos.
     */
    static String staffRevoke(Caller caller, Account learner, Link link, OffsetDateTime now) {
        checkStaffAccess(caller, learner);
        String status = link.liveStatus(now);
        if (!OPEN.contains(status)) return null;
        if (caller.admin() || link.imposed() || caller.id().equals(link.invitedBy())) return "revoked";
        throw HttpError.forbidden("Seule l’administration retire ce suiveur ; l’élève peut aussi le retirer lui-même.");
    }
}
