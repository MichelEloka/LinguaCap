package org.linguacap.identity;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import org.linguacap.common.HttpError;

/**
 * Rangs et droits de l'administration (EVO-069), sans accès à la base : testés unitairement.
 *
 * <p>Le rôle reste « admin » pour tous les administrateurs (les autres services le reconnaissent tel quel) ; le rang
 * les distingue : « super » (supra administrateur : un seul, transférable, invisible des autres comptes, jamais
 * supprimable ni désactivable, tous les droits sans retrait possible), « chief » (chef administrateur : facultatif, un
 * seul, nommé et destitué par le supra administrateur, tous les droits par défaut, que seul le supra peut lui retirer),
 * ou aucun (administrateur). Chaque compte a des droits par défaut selon son rôle et son rang ; les écarts (droit donné
 * ou retiré) sont gardés dans identity.account_rights.
 */
final class AdminRights {
    static final String SUPER = "super";
    static final String CHIEF = "chief";

    static final String INVITE = "invite";
    static final String INVITE_REVOKE = "invite.revoke";
    static final String ACCOUNTS_EDIT = "accounts.edit";
    static final String ACCOUNTS_ROLE = "accounts.role";
    static final String ACCOUNTS_DISABLE = "accounts.disable";
    static final String ACCOUNTS_DELETE = "accounts.delete";
    static final String SIGNUPS_DECIDE = "signups.decide";
    static final String ADMINS_APPOINT = "admins.appoint";
    static final String ADMINS_DISABLE = "admins.disable";
    static final String ADMINS_DELETE = "admins.delete";
    static final String RIGHTS_MANAGE = "rights.manage";
    /** Régler les publicités (EVO-085) : celles d'un compte et le réglage général de la plateforme. */
    static final String ADS_MANAGE = "ads.manage";
    /** Ouvrir ou fermer les inscriptions des élèves et des professeurs (EVO-092). */
    static final String SIGNUPS_OPEN = "signups.open";
    /** Régler l'accès immédiat à l'inscription (EVO-095) : compte ouvert dès l'adresse vérifiée, ou après validation. */
    static final String SIGNUPS_IMMEDIATE = "signups.immediate";
    /**
     * Gérer les écoles (EVO-098) : nom et description, suspension et réactivation, suppression, changement de
     * principal. Toute l'administration lit les écoles.
     */
    static final String SCHOOLS_MANAGE = "schools.manage";
    /**
     * Vérifier les pièces d'identité des suiveurs (EVO-102) : lire la pièce par une adresse signée de courte durée, la
     * valider ou la refuser avec un motif. Délégable comme la gestion des écoles.
     */
    static final String IDENTITIES_VERIFY = "identities.verify";
    /**
     * Vérifier les certificats de langue externes des professeurs (EVO-109) : lire le scan par une adresse signée de
     * courte durée, le valider ou le refuser avec un motif, retirer un certificat LinguaKlar. Délégable.
     */
    static final String CERTIFICATES_VERIFY = "certificates.verify";
    /**
     * Corriger l'expression écrite et orale des examens de passage comme correcteur indépendant (EVO-108). Délégable.
     */
    static final String CERTIFICATES_GRADE = "certificates.grade";
    /**
     * Exempter un professeur du certificat de langue (EVO-142) : son titre de professeur est acquis, il enseigne de A1
     * jusqu'au niveau choisi. Délégable ; seul le chef ou le supra administrateur retire une exemption.
     */
    static final String CERTIFICATES_EXEMPT = "certificates.exempt";
    /**
     * Programmer et annuler les quiz « LinguaKlar » ouverts à tout un niveau (EVO-140), au nom de LinguaKlar (jamais au
     * nom de l'administrateur) ; EVO-156 : banques de questions de ces quiz ; EVO-161 : envoyer aussi des défis LinguaKlar
     * (un jeu ou un quiz court) aux élèves d'un niveau ; EVO-160 : tenir le lexique LinguaKlar des jeux (ajouter, modifier,
     * masquer, rétablir un mot) et accepter ou refuser les mots signalés « ce mot existe » par les élèves. Délégable.
     */
    static final String QUIZZES_LINGUAKLAR = "quizzes.linguaklar";
    /**
     * Écrire aux utilisateurs au nom de l'équipe (EVO-144) : écrire à n'importe quel compte (élève, professeur, école,
     * suiveur, équipe) dans sa conversation « L'équipe LinguaKlar » et y répondre. Sans ce droit, un administrateur lit
     * ces conversations sans y écrire. Délégable.
     */
    static final String MESSAGES_TEAM = "messages.team";

    /** Tous les droits, dans l'ordre de présentation. */
    static final List<String> ALL = List.of(INVITE, INVITE_REVOKE, ACCOUNTS_EDIT, ACCOUNTS_ROLE, ACCOUNTS_DISABLE,
            ACCOUNTS_DELETE, SIGNUPS_DECIDE, ADMINS_APPOINT, ADMINS_DISABLE, ADMINS_DELETE, RIGHTS_MANAGE, ADS_MANAGE,
            SIGNUPS_OPEN, SIGNUPS_IMMEDIATE, SCHOOLS_MANAGE, IDENTITIES_VERIFY, CERTIFICATES_VERIFY, CERTIFICATES_GRADE,
            CERTIFICATES_EXEMPT, QUIZZES_LINGUAKLAR, MESSAGES_TEAM);
    /**
     * Droits d'un administrateur sans rang : tout, sauf agir sur les autres administrateurs, sur les droits, sur les
     * publicités, sur l'ouverture des inscriptions, sur leur accès immédiat, sur les écoles, sur les pièces d'identité
     * des suiveurs, sur les certificats de langue, sur la correction des examens de passage, sur l'exemption du
     * certificat des professeurs, sur les quiz LinguaKlar et sur les messages au nom de l'équipe (que le supra ou le chef
     * administrateur peut lui donner).
     */
    static final Set<String> ADMIN_DEFAULTS = Set.of(INVITE, INVITE_REVOKE, ACCOUNTS_EDIT, ACCOUNTS_ROLE,
            ACCOUNTS_DISABLE, ACCOUNTS_DELETE, SIGNUPS_DECIDE);
    /** Rôles qui invitent par défaut : l'administration, le professeur (ses élèves) et l'élève (ses suiveurs). */
    static final Set<String> INVITING_ROLES = Set.of("admin", "teacher", "learner");

    private AdminRights() {}

    static boolean superAdmin(Account account) {
        return account.is("admin") && SUPER.equals(account.adminRank());
    }

    static boolean chief(Account account) {
        return account.is("admin") && CHIEF.equals(account.adminRank());
    }

    /** Le chef ou le supra administrateur, actif : seul à retirer une exemption du certificat (EVO-142). */
    static boolean chiefOrSuper(Account account) {
        return account.active() && (superAdmin(account) || chief(account));
    }

    /** Droits par défaut d'un compte, selon son rôle et son rang. */
    static Set<String> defaults(String role, String rank) {
        if ("admin".equals(role)) return SUPER.equals(rank) || CHIEF.equals(rank) ? Set.copyOf(ALL) : ADMIN_DEFAULTS;
        return INVITING_ROLES.contains(role) ? Set.of(INVITE) : Set.of();
    }

    /** Droits qu'un compte peut recevoir ou perdre : tous pour un administrateur, « inviter » pour élève et professeur. */
    static Set<String> adjustable(String role) {
        if ("admin".equals(role)) return Set.copyOf(ALL);
        return INVITING_ROLES.contains(role) ? Set.of(INVITE) : Set.of();
    }

    /** Droits effectifs : ceux par défaut, corrigés par les écarts ; le supra administrateur les a tous. */
    static Set<String> effective(String role, String rank, Map<String, Boolean> overrides) {
        if ("admin".equals(role) && SUPER.equals(rank)) return new TreeSet<>(ALL);
        Set<String> rights = new TreeSet<>(defaults(role, rank));
        Set<String> adjustable = adjustable(role);
        if (overrides != null) {
            overrides.forEach((right, granted) -> {
                if (!adjustable.contains(right)) return;
                if (Boolean.TRUE.equals(granted)) rights.add(right);
                else rights.remove(right);
            });
        }
        return rights;
    }

    static Set<String> effective(Account account) {
        return effective(account.role(), account.adminRank(), account.rightOverrides());
    }

    static boolean can(Account account, String right) {
        return account.active() && effective(account).contains(right);
    }

    /** 403 si l'appelant n'a pas le droit. */
    static void require(Account caller, String right) {
        if (!can(caller, right)) throw HttpError.forbidden(denied(right));
    }

    private static String denied(String right) {
        return switch (right) {
            case INVITE -> "Votre droit d’inviter a été retiré. Contactez l’administration de LinguaKlar.";
            case SIGNUPS_DECIDE -> "Vous n’avez pas le droit de décider des inscriptions.";
            case ADMINS_APPOINT -> "Vous n’avez pas le droit de nommer ou de destituer des administrateurs.";
            case ADMINS_DISABLE -> "Vous n’avez pas le droit de désactiver des administrateurs.";
            case ADMINS_DELETE -> "Vous n’avez pas le droit de supprimer des administrateurs.";
            case RIGHTS_MANAGE, INVITE_REVOKE -> "Vous n’avez pas le droit de modifier les droits de ce compte.";
            case ACCOUNTS_DISABLE -> "Vous n’avez pas le droit de désactiver des comptes.";
            case ACCOUNTS_DELETE -> "Vous n’avez pas le droit de supprimer des comptes.";
            case ACCOUNTS_ROLE -> "Vous n’avez pas le droit de changer le rôle des comptes.";
            case ADS_MANAGE -> "Vous n’avez pas le droit de régler les publicités.";
            case SIGNUPS_OPEN -> "Vous n’avez pas le droit d’ouvrir ou de fermer les inscriptions.";
            case SIGNUPS_IMMEDIATE -> "Vous n’avez pas le droit de régler l’accès immédiat à l’inscription.";
            case SCHOOLS_MANAGE -> "Vous n’avez pas le droit de gérer les écoles.";
            case IDENTITIES_VERIFY -> "Vous n’avez pas le droit de vérifier les pièces d’identité.";
            case CERTIFICATES_VERIFY -> "Vous n’avez pas le droit de vérifier les certificats de langue.";
            case CERTIFICATES_GRADE -> "Vous n’avez pas le droit de corriger les examens de passage.";
            case CERTIFICATES_EXEMPT -> "Vous n’avez pas le droit d’exempter un professeur du certificat de langue.";
            case MESSAGES_TEAM -> "Vous n’avez pas le droit d’écrire aux utilisateurs au nom de l’équipe LinguaKlar.";
            default -> "Vous n’avez pas le droit de modifier ce compte.";
        };
    }

    /**
     * Le supra administrateur n'est vu que de lui-même : pour tout autre compte, il n'existe pas (404 sur sa fiche,
     * absent des listes).
     */
    static boolean sees(Account caller, Account target) {
        return !superAdmin(target) || caller.id().equals(target.id());
    }

    /**
     * Agir sur un compte (statut, rôle, suppression, fiche) : jamais sur le supra administrateur (409) ; sur le chef
     * administrateur, le supra seulement ; sur un administrateur, avec le droit « admins » demandé, sinon le droit
     * « accounts » demandé. Sur soi-même : les règles du compte refusent de se désactiver, de changer son rôle ou de se
     * supprimer (409, adminsRight donné) ; modifier sa propre fiche demande le droit « accounts » (adminsRight null).
     */
    static void checkActOn(Account caller, Account target, String accountsRight, String adminsRight) {
        if (caller.id().equals(target.id())) {
            if (adminsRight == null) require(caller, accountsRight);
            return;
        }
        if (superAdmin(target)) {
            throw HttpError.conflict("Le supra administrateur ne peut être ni modifié, ni désactivé, ni supprimé.");
        }
        if (chief(target) && !superAdmin(caller)) {
            throw HttpError.forbidden("Seul le supra administrateur peut agir sur le chef administrateur.");
        }
        require(caller, target.is("admin") && adminsRight != null ? adminsRight : accountsRight);
    }

    /**
     * Nouveaux droits d'un compte (liste complète des droits voulus parmi ceux qu'il peut avoir) : renvoie les écarts à
     * garder par rapport aux droits par défaut. Jamais sur soi ni sur le supra ; sur le chef, le supra seulement ; sur
     * un administrateur, avec « rights.manage » ; sur un élève ou un professeur (droit d'inviter), avec « invite.revoke ».
     * On ne donne jamais un droit qu'on n'a pas soi-même.
     */
    static Map<String, Boolean> checkRightsChange(Account caller, Account target, Collection<String> requested) {
        if (requested == null) throw HttpError.badRequest("rights est obligatoire (liste, éventuellement vide).");
        if (caller.id().equals(target.id())) throw HttpError.conflict("Vous ne pouvez pas modifier vos propres droits.");
        if (superAdmin(target)) throw HttpError.conflict("Les droits du supra administrateur ne se retirent pas.");
        if (!target.active()) throw HttpError.conflict("Les droits ne se modifient que sur un compte actif.");
        if (chief(target) && !superAdmin(caller)) {
            throw HttpError.forbidden("Seul le supra administrateur modifie les droits du chef administrateur.");
        }
        Set<String> adjustable = adjustable(target.role());
        if (adjustable.isEmpty()) throw HttpError.conflict("Ce compte n’a aucun droit réglable.");
        Set<String> wanted = new LinkedHashSet<>();
        for (String right : requested) {
            if (right == null || !ALL.contains(right)) throw HttpError.badRequest("Droit inconnu : " + right + ".");
            if (!adjustable.contains(right)) throw HttpError.badRequest("Ce compte ne peut pas recevoir le droit " + right + ".");
            wanted.add(right);
        }
        require(caller, target.is("admin") ? RIGHTS_MANAGE : INVITE_REVOKE);
        Set<String> current = effective(target);
        Set<String> callerRights = effective(caller);
        for (String right : adjustable) {
            boolean changed = wanted.contains(right) != current.contains(right);
            if (changed && !callerRights.contains(right)) {
                throw HttpError.forbidden("Vous ne pouvez pas donner ou retirer un droit que vous n’avez pas vous-même.");
            }
        }
        Set<String> defaults = defaults(target.role(), target.adminRank());
        Map<String, Boolean> overrides = new TreeMap<>();
        for (String right : adjustable) {
            boolean want = wanted.contains(right);
            if (want != defaults.contains(right)) overrides.put(right, want);
        }
        return overrides;
    }

    /**
     * Rang donné par le supra administrateur (chief : nommer le chef administrateur, admin : le destituer) à un
     * administrateur actif autre que lui.
     */
    static String checkRankChange(Account caller, Account target, String rank) {
        if (!superAdmin(caller)) throw HttpError.forbidden("Seul le supra administrateur nomme ou destitue le chef administrateur.");
        if (!CHIEF.equals(rank) && !"admin".equals(rank)) throw HttpError.badRequest("Rang inconnu : chief ou admin.");
        if (caller.id().equals(target.id())) throw HttpError.conflict("Transférez le rôle de supra administrateur pour changer de rang.");
        if (!target.is("admin")) throw HttpError.conflict("Seul un administrateur peut être nommé chef administrateur.");
        if (!target.active() || target.deletion() != null) {
            throw HttpError.conflict("Seul un administrateur actif, sans suppression en cours, peut être nommé.");
        }
        if (target.testAccount()) throw HttpError.conflict("Un compte de test ne peut pas être nommé chef administrateur.");
        return CHIEF.equals(rank) ? CHIEF : null;
    }

    /**
     * Transfert du rôle de supra administrateur : par lui seul, à un administrateur actif (vrai compte, sans suppression
     * en cours), après confirmation par sa propre adresse.
     */
    static void checkTransfer(Account caller, Account target, String confirmEmail) {
        if (!superAdmin(caller)) throw HttpError.forbidden("Seul le supra administrateur peut transférer son rôle.");
        if (caller.id().equals(target.id())) throw HttpError.conflict("Vous êtes déjà le supra administrateur.");
        if (!target.is("admin") || !target.active() || target.deletion() != null || target.testAccount()) {
            throw HttpError.conflict("Le rôle se transfère à un administrateur actif, sans suppression en cours.");
        }
        String expected = AccountRules.normalizeEmail(caller.email());
        if (expected.isEmpty() || !expected.equals(AccountRules.normalizeEmail(confirmEmail))) {
            throw HttpError.badRequest("Saisissez votre adresse électronique pour confirmer le transfert.");
        }
    }
}
