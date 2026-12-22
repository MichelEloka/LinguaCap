package org.linguacap.identity;

import jakarta.enterprise.context.RequestScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Compte de l'appelant : activation à la première connexion, refus d'un compte désactivé ou supprimé, dernière
 * activité, copie de l'adresse vérifiée (transmise par la passerelle avec /v1/me seulement), état d'accès.
 * <p>
 * Double garde de l'état d'accès (§2.1) : {@link #current()} n'admet que les comptes à l'état « open » ; les seules
 * routes permises à un compte restreint (inscription en attente, suppression programmée) passent par
 * {@link #currentAnyAccess()}. La passerelle applique la même règle à toutes les autres routes.
 */
@RequestScoped
class Accounts {
    @Inject Actor actor;
    @Inject IdentityStore store;
    @Inject InvitationStore invitations;

    /**
     * Supra administrateur (EVO-069) : empreinte SHA-256 (hexadécimale) de son adresse normalisée, jamais l'adresse en
     * clair ; vide : pas d'amorçage.
     */
    @ConfigProperty(name = "lingua.super-admin.email-sha256", defaultValue = "")
    String superAdminEmailSha256;

    /** Un supra administrateur existe (amorçage fait ou inutile) : plus aucune lecture pour le vérifier. */
    private static volatile boolean superAdminSettled;

    private Account resolved;

    /** Compte de l'appelant à l'état « open » ; 403 ACCOUNT_RESTRICTED pour une inscription en attente ou une suppression programmée. */
    Account current() {
        Account account = currentAnyAccess();
        String state = AccountRules.accessState(account);
        if (!AccountRules.ACCESS_OPEN.equals(state)) throw restricted(state);
        return account;
    }

    /**
     * Compte de l'appelant quel que soit son état d'accès (routes permises en état restreint : /me, suppression,
     * export, retrait de l'inscription). Un compte désactivé ou supprimé reste refusé.
     */
    Account currentAnyAccess() {
        if (resolved != null) return resolved;
        UUID id = actor.id();
        Account account = store.findAccount(id);
        String email = AccountRules.normalizeEmail(actor.email());
        if (account == null && actor.emailVerified() && !email.isEmpty()) {
            account = store.activate(id, email, actor.requestId());
            if (account == null) {
                InvitationStore.Status invitation = invitations.statusFor(email);
                if (invitation != null && invitation.signup()) {
                    if ("expired".equals(invitation.status()) || "cancelled".equals(invitation.status())) {
                        throw HttpError.forbidden("Votre lien d’inscription n’est plus valable : faites une nouvelle "
                                + "demande depuis la page d’inscription.");
                    }
                } else if (invitation != null && "expired".equals(invitation.status())) {
                    throw HttpError.forbidden("Votre invitation a expiré. Demandez à la personne qui vous a invité de la renvoyer.");
                } else if (invitation != null && "cancelled".equals(invitation.status())) {
                    throw HttpError.forbidden("Votre invitation a été annulée. Contactez la personne qui vous a invité.");
                }
            }
        }
        if (account == null) {
            // Adresse vérifiée (connexion avec Google, ou mot de passe choisi) sans compte LinguaKlar : l'inscription
            // reste à terminer (EVO-097) ; l'interface présente le formulaire au lieu d'un refus sec.
            if (actor.emailVerified() && AccountRules.validEmail(email)) {
                throw HttpError.signupRequired("Terminez votre inscription pour ouvrir votre espace LinguaKlar.");
            }
            throw HttpError.forbidden("Ce compte ne dispose pas encore d’un accès à LinguaKlar.");
        }
        if (account.erased()) {
            throw HttpError.forbidden("Ce compte a été supprimé.");
        }
        // Adresse changée dans Supabase Auth (double confirmation) : la copie d'Identités suit dès la requête suivante.
        if (actor.emailVerified() && AccountRules.validEmail(email) && !email.equals(account.email())) {
            store.recordEmail(id, email);
            account = account.withEmail(email);
        }
        // Désactivé par la personne elle-même (EVO-071) : admis dans l'état « deactivated », pour se réactiver.
        if ("disabled".equals(account.status()) && !account.selfDeactivated()) {
            throw HttpError.forbidden("Ce compte est désactivé. Contactez l’administration de LinguaKlar.");
        }
        account = claimSuperAdmin(account, email);
        if (AccountRules.lastSeenIsStale(account.lastSeenAt(), OffsetDateTime.now())) {
            store.touch(id);
        }
        resolved = account;
        return account;
    }

    /** Amorçage du supra administrateur : l'administrateur dont l'adresse vérifiée correspond, s'il n'y en a aucun. */
    private Account claimSuperAdmin(Account account, String email) {
        if (superAdminSettled || account.adminRank() != null || !account.is("admin") || !actor.emailVerified()) return account;
        if (!AccountRules.matchesSha256(email, superAdminEmailSha256)) return account;
        Account claimed = store.claimSuperAdmin(account.id(), actor.requestId());
        superAdminSettled = true;
        return claimed == null ? account : claimed;
    }

    Account requireAdmin() {
        Account caller = current();
        if (!caller.is("admin")) {
            throw HttpError.forbidden("Cette action est réservée à l’administration.");
        }
        return caller;
    }

    String requestId() {
        return actor.requestId();
    }

    /** Jeton Supabase de l'utilisateur, s'il a été transmis par la passerelle (sinon vide). */
    String token() {
        return actor.token();
    }

    /** Oublie le compte lu pendant la requête (après une modification de son état par la requête elle-même). */
    void forget() {
        resolved = null;
    }

    /** 403 d'un compte restreint, de même forme que celle de la passerelle : { code: "ACCOUNT_RESTRICTED", state, message }. */
    static WebApplicationException restricted(String state) {
        String message = switch (state) {
            case AccountRules.ACCESS_PENDING -> "Votre demande d’inscription attend la validation de l’équipe LinguaKlar.";
            case AccountRules.ACCESS_DEACTIVATED -> "Vous avez désactivé ce compte : réactivez-le pour retrouver votre espace.";
            default -> "La suppression de ce compte est programmée : annulez-la pour retrouver votre espace.";
        };
        return HttpError.restricted(state, message);
    }
}
