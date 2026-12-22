package org.linguacap.tracking;

import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Règles des groupes de discussion (EVO-129), sans accès à la base ni aux services.
 *
 * <p>Un groupe a un type ({@code group} : groupe libre ; {@code school} : groupe d'une école ; {@code class} : groupe
 * d'une classe, réservé aux groupes tenus par un autre service), un nom, une image facultative, une référence
 * facultative (identifiant de l'école ou de la classe) et des membres avec un rôle (owner : propriétaire, un seul ; admin :
 * administrateur du groupe ; member : membre). Un groupe <b>tenu</b> ({@code managed}) suit sa classe ou son école : ses
 * membres et son nom ne se règlent que par la route interne (ni ajout, ni retrait, ni départ par l'interface).
 *
 * <p>Un groupe ne contourne jamais les règles de la messagerie : on n'y ajoute que des personnes à qui l'on peut déjà
 * écrire (professeur et ses élèves, correcteur et élèves corrigés, membres d'une même école, élèves d'une même école
 * quand les messages entre élèves y sont ouverts) ; dans un groupe libre, chaque membre doit le rester vis-à-vis du
 * propriétaire pour écrire. L'administration ne crée ni ne lit de groupe : elle lit un message signalé. Les élèves de
 * moins de 15 ans ont les mêmes droits que les autres (décision du 22/12/2026). Un suiveur n'entre dans aucun groupe.
 */
final class GroupRules {
    static final String GROUP = "group";
    static final String SCHOOL = "school";
    static final String CLASS = "class";
    static final Set<String> KINDS = Set.of(GROUP, SCHOOL, CLASS);

    static final String OWNER = "owner";
    static final String ADMIN = "admin";
    static final String MEMBER = "member";
    static final Set<String> ROLES = Set.of(OWNER, ADMIN, MEMBER);

    /** Membres d'un groupe, son propriétaire compris. */
    static final int MAX_MEMBERS = 60;
    /** Membres ajoutés en une fois par l'interface. */
    static final int MAX_ADDED = 59;
    static final int NAME_MAX = 80;
    /** Groupes créés par personne et par jour. */
    static final int CREATED_PER_DAY = 20;
    /** Groupe tenu par la route interne : membres envoyés en une fois. */
    static final int MAX_SYNCED = 500;

    static final String NOT_FOUND = "Groupe introuvable.";
    static final String NO_GROUPS = "Votre compte ne participe à aucun groupe.";
    static final String ADMINS_NO_GROUPS = "L’administration ne crée pas de groupe : elle lit les messages qui lui sont signalés.";
    static final String CLASS_ONLY = "Les groupes de classe se créent avec la classe.";
    static final String MANAGED = "Ce groupe suit sa classe ou son école : ses membres et son nom se règlent avec elle.";
    static final String MANAGED_LEAVE = "Ce groupe suit sa classe ou son école : vous le quittez en la quittant.";
    static final String MANAGERS = "Seuls le propriétaire et les administrateurs du groupe peuvent faire cela.";
    static final String OWNER_ONLY = "Seul le propriétaire du groupe change les rôles.";
    static final String NOT_CONTACT = "Vous ne pouvez ajouter que des personnes à qui vous pouvez déjà écrire.";
    static final String SCHOOL_ONLY = "Seuls les membres de l’école peuvent rejoindre ce groupe.";
    static final String SCHOOL_TEACHERS = "Seuls le principal et les professeurs de l’école créent un groupe de l’école.";
    static final String CLOSED = "Ce groupe est fermé : ses messages restent consultables.";
    static final String NO_LONGER = "Vous ne pouvez plus écrire dans ce groupe : vous n’êtes plus en lien avec son propriétaire.";
    static final String SCHOOL_LEFT = "Vous ne pouvez plus écrire dans ce groupe : vous n’êtes plus membre de l’école.";
    static final String SCHOOL_PAUSED = "Les échanges de cette école sont suspendus.";
    static final String TOO_MANY = "Un groupe compte au plus 60 membres.";
    static final String TOO_MANY_CREATED = "Vous avez déjà créé 20 groupes aujourd’hui : réessayez demain.";
    static final String NOBODY = "Choisissez au moins une personne.";
    static final String SELF = "Vous faites déjà partie du groupe.";
    static final String OWNER_STAYS = "Le propriétaire ne peut pas être retiré : il quitte le groupe ou transmet son rôle.";
    static final String ADMINS_ONLY_MEMBERS = "Un administrateur du groupe ne retire que des membres.";

    private GroupRules() {}

    /** Type demandé à la création (group par défaut) ; class refusé (groupe tenu par le service des classes). */
    static String kind(String value) {
        if (value == null || value.isBlank()) return GROUP;
        if (!KINDS.contains(value)) throw HttpError.badRequest("Type de groupe inconnu : group, school ou class.");
        if (CLASS.equals(value)) throw HttpError.badRequest(CLASS_ONLY);
        return value;
    }

    /** Nom d'un groupe : 1 à 80 caractères, sans caractère de contrôle, espaces réduites. */
    static String name(String value) {
        String name = value == null ? "" : value.strip().replaceAll("\\s+", " ");
        if (name.isEmpty() || name.codePointCount(0, name.length()) > NAME_MAX
                || name.codePoints().anyMatch(Character::isISOControl)) {
            throw HttpError.badRequest("Le nom du groupe doit contenir entre 1 et 80 caractères.");
        }
        return name;
    }

    /** Rôle reçu pour un membre : admin ou member (owner : transmission par le propriétaire). */
    static String role(String value) {
        if (value == null || !ROLES.contains(value)) {
            throw HttpError.badRequest("Rôle inconnu : owner, admin ou member.");
        }
        return value;
    }

    /** Création permise à ce compte : élève ou personnel enseignant, jamais l'administration ni un suiveur. */
    static void checkCreator(Caller caller) {
        if (caller.admin()) throw HttpError.forbidden(ADMINS_NO_GROUPS);
        if (caller.follower()) throw HttpError.forbidden("Un suiveur ne crée pas de groupe.");
        if (!caller.learner() && !caller.staff()) throw HttpError.forbidden(NO_GROUPS);
    }

    static boolean manages(String role) {
        return OWNER.equals(role) || ADMIN.equals(role);
    }

    /**
     * Une personne vue pour les règles de contact : rôle chez Identités, adhésion projetée à une école (ou null) et, pour
     * un élève, son professeur référent et son correcteur désigné (lus chez Identités).
     */
    record Party(UUID id, String role, MemberRow membership, UUID teacherId, UUID reviewerId) {
        boolean learner() {
            return ExchangeRules.LEARNER.equals(role);
        }

        boolean educator() {
            return ExchangeRules.TEACHER.equals(role) || "staff".equals(role);
        }

        /** Membre actif (élève, professeur ou principal) de l'école {@code school}. */
        boolean activeIn(SchoolRow school) {
            return school != null && membership != null && membership.active() && membership.schoolId().equals(school.id());
        }
    }

    /**
     * Deux personnes peuvent-elles se parler, d'après les règles de la messagerie ? Élève et son professeur référent ou
     * son correcteur désigné (dans les deux sens) ; membres actifs d'une même école active (élève et professeur, deux
     * professeurs), et deux élèves d'une même école active où les messages entre élèves sont ouverts. Jamais un suiveur
     * ni l'administration (elle passe par le fil de l'équipe). {@code school} : l'école commune, si les deux en ont une.
     */
    static boolean canTalk(Party a, Party b, SchoolRow school) {
        if (a == null || b == null || a.id().equals(b.id())) return false;
        if (!(a.learner() || a.educator()) || !(b.learner() || b.educator())) return false;
        if (a.learner() && b.educator() && (b.id().equals(a.teacherId()) || b.id().equals(a.reviewerId()))) return true;
        if (b.learner() && a.educator() && (a.id().equals(b.teacherId()) || a.id().equals(b.reviewerId()))) return true;
        if (school == null || !school.active() || !a.activeIn(school) || !b.activeIn(school)) return false;
        if (a.learner() && b.learner()) return school.peerMessages();
        return true;
    }

    /** Droit d'écrire d'un membre (null : permis ; sinon la raison de la lecture seule). */
    static String writeRefusal(boolean closed, boolean managed, String kind, Party member, Party owner, SchoolRow school) {
        if (closed) return CLOSED;
        if (managed) return null;
        if (SCHOOL.equals(kind)) {
            if (school == null || !member.activeIn(school)) return SCHOOL_LEFT;
            if (!school.active()) return SCHOOL_PAUSED;
            return null;
        }
        if (owner == null || owner.id().equals(member.id())) return null;
        return canTalk(member, owner, school) ? null : NO_LONGER;
    }

    /** Clé d'une conversation de groupe dans les signaux « en train d'écrire ». */
    static String conversation(UUID groupId) {
        return "group:" + groupId;
    }
}
