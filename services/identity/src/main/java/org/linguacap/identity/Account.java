package org.linguacap.identity;

import java.time.OffsetDateTime;
import java.util.Set;
import java.util.UUID;
import org.linguacap.identity.IdentityResource.Profile;

/**
 * Compte LinguaCap complet, utilisé par le service. Le profil public n'en expose qu'une partie.
 * languageId : langue apprise par un élève (null tant qu'un élève autonome ne l'a pas choisie, et pour l'équipe).
 * email : copie de l'adresse vérifiée dans Supabase Auth (null avant la première connexion qui la recopie).
 * bio : présentation (vide par défaut) ; photoId et photoUrl : photo réencodée par Médias, ou null.
 */
record Account(UUID id, String displayName, String role, UUID teacherId, String status,
               OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
               String email, String bio, UUID photoId, String photoUrl) {

    Account {
        bio = bio == null ? "" : bio;
    }

    /** Compte sans langue d'apprentissage (équipe, ou élève qui ne l'a pas encore choisie). */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, null);
    }

    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, null, "", null, null);
    }

    boolean active() {
        return "active".equals(status);
    }

    boolean is(String expectedRole) {
        return expectedRole.equals(role);
    }

    boolean has(String permission) {
        return permissions.contains(permission);
    }

    /** Élève accompagné par un professeur référent, dont il reçoit la langue et le contrat à valider. */
    boolean accompanied() {
        return is("learner") && teacherId != null;
    }

    Account withEmail(String verifiedEmail) {
        return new Account(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, verifiedEmail,
                bio, photoId, photoUrl);
    }

    /** Profil vu par ceux qui voient déjà le compte (son professeur, l'administration, lui-même). */
    Profile toProfile() {
        return new Profile(id, displayName, role, teacherId, languageId, bio, photoUrl);
    }
}
