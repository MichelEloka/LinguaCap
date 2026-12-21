package org.linguacap.identity;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.identity.IdentityResource.Profile;

/**
 * Compte LinguaKlar complet, utilisé par le service. Le profil public n'en expose qu'une partie.
 * status : active, disabled, pending (inscription publique en attente de validation) ou erased (pierre tombale).
 * languageId : langue apprise par un élève (null tant qu'un élève autonome ne l'a pas choisie, et pour l'équipe).
 * email : copie de l'adresse vérifiée dans Supabase Auth (null avant la première connexion qui la recopie).
 * bio : présentation (vide par défaut) ; photoId et photoUrl : photo réencodée par Médias, ou null.
 * deletion : demande de suppression ouverte (programmée, en attente, en cours ou en échec), ou null.
 * acceptances : textes juridiques acceptés, sous la forme « document:version » (terms:2026-12, privacy:2026-12).
 * tester : testeur (EVO-058), marqué par l'administration ou hérité d'une invitation de testeur, indépendant du rôle ;
 * testAccount : compte de test, créé par l'invitation d'un testeur, masqué des vrais comptes.
 * adminRank : rang d'un administrateur (EVO-069) : super (supra administrateur), chief (chef administrateur) ou null ;
 * rightOverrides : écarts aux droits par défaut du compte (droit → donné ou retiré), voir {@link AdminRights}.
 * selfDeactivatedAt : date à laquelle la personne a elle-même désactivé son compte (EVO-071), ou null.
 * nativeLanguage : langue maternelle (EVO-070), fr ou en ; null tant que la personne ne l'a pas choisie.
 * adsEnabled : publicités activées sur le compte (EVO-085), vrai par défaut ; under15 : élève marqué « moins de 15 ans »
 * (EVO-022), dont les publicités sont demandées avec le traitement des enfants.
 * phone : numéro de téléphone du compte et sa vérification par SMS (EVO-096), jamais null.
 */
record Account(UUID id, String displayName, String role, UUID teacherId, String status,
               OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
               String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
               Set<String> acceptances, boolean tester, boolean testAccount, String adminRank,
               Map<String, Boolean> rightOverrides, OffsetDateTime selfDeactivatedAt, String nativeLanguage,
               boolean adsEnabled, boolean under15, Phone phone) {

    /**
     * Téléphone du compte (EVO-096). number : numéro vérifié (E.164) ; pending : numéro auquel un code a été demandé et
     * qui attend sa vérification ; verifiedAt : date de la vérification. Tout est null tant que rien n'a été demandé.
     */
    record Phone(String number, String pending, OffsetDateTime verifiedAt) {
        static final Phone NONE = new Phone(null, null, null);

        boolean verified() {
            return number != null && verifiedAt != null;
        }
    }

    /** Demande de suppression ouverte : statut, date d'exécution et origine (self ou admin). */
    record OpenDeletion(UUID id, String status, OffsetDateTime scheduledFor, String requestedBy) {
        /** Le titulaire peut l'annuler : demandée par lui-même et pas encore commencée. */
        boolean cancellableBySelf() {
            return "self".equals(requestedBy) && ("scheduled".equals(status) || "waiting".equals(status));
        }
    }

    Account {
        bio = bio == null ? "" : bio;
        acceptances = acceptances == null ? Set.of() : Set.copyOf(acceptances);
        rightOverrides = rightOverrides == null ? Map.of() : Map.copyOf(rightOverrides);
        phone = phone == null ? Phone.NONE : phone;
    }

    /** Compte sans numéro de téléphone (EVO-096). */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
            Set<String> acceptances, boolean tester, boolean testAccount, String adminRank,
            Map<String, Boolean> rightOverrides, OffsetDateTime selfDeactivatedAt, String nativeLanguage,
            boolean adsEnabled, boolean under15) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, acceptances, tester, testAccount, adminRank, rightOverrides, selfDeactivatedAt, nativeLanguage,
                adsEnabled, under15, Phone.NONE);
    }

    /** Compte aux publicités activées par défaut, qui n'est pas marqué « moins de 15 ans ». */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
            Set<String> acceptances, boolean tester, boolean testAccount, String adminRank,
            Map<String, Boolean> rightOverrides, OffsetDateTime selfDeactivatedAt, String nativeLanguage) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, acceptances, tester, testAccount, adminRank, rightOverrides, selfDeactivatedAt, nativeLanguage,
                true, false);
    }

    /** Compte qui n'a pas encore choisi sa langue maternelle. */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
            Set<String> acceptances, boolean tester, boolean testAccount, String adminRank,
            Map<String, Boolean> rightOverrides, OffsetDateTime selfDeactivatedAt) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, acceptances, tester, testAccount, adminRank, rightOverrides, selfDeactivatedAt, null);
    }

    /** Compte qui ne s'est pas désactivé lui-même. */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
            Set<String> acceptances, boolean tester, boolean testAccount, String adminRank,
            Map<String, Boolean> rightOverrides) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, acceptances, tester, testAccount, adminRank, rightOverrides, null);
    }

    /** Compte sans rang ni écart de droits. */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
            Set<String> acceptances, boolean tester, boolean testAccount) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, acceptances, tester, testAccount, null, Map.of());
    }

    /** Compte qui n'est ni testeur ni compte de test. */
    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion,
            Set<String> acceptances) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, acceptances, false, false);
    }

    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl, OpenDeletion deletion) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                deletion, Set.of());
    }

    Account(UUID id, String displayName, String role, UUID teacherId, String status,
            OffsetDateTime lastSeenAt, Set<String> permissions, String languageId,
            String email, String bio, UUID photoId, String photoUrl) {
        this(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email, bio, photoId, photoUrl,
                null);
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

    /** Compte désactivé par la personne elle-même (EVO-071) : elle le réactive en se reconnectant. */
    boolean selfDeactivated() {
        return "disabled".equals(status) && selfDeactivatedAt != null;
    }

    boolean pending() {
        return "pending".equals(status);
    }

    boolean erased() {
        return "erased".equals(status);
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
                bio, photoId, photoUrl, deletion, acceptances, tester, testAccount, adminRank, rightOverrides, selfDeactivatedAt,
                nativeLanguage, adsEnabled, under15, phone);
    }

    /** Rang et écarts de droits (EVO-069). */
    Account withRank(String rank, Map<String, Boolean> overrides) {
        return new Account(id, displayName, role, teacherId, status, lastSeenAt, permissions, languageId, email,
                bio, photoId, photoUrl, deletion, acceptances, tester, testAccount, rank, overrides, selfDeactivatedAt,
                nativeLanguage, adsEnabled, under15, phone);
    }

    /** Voit les comptes de test (annuaire, EVO-058) : testeur, compte de test ou administration. */
    boolean seesTestAccounts() {
        return tester || testAccount || is("admin");
    }

    /** Conditions d'utilisation et politique de confidentialité acceptées dans cette version. */
    boolean accepted(String version) {
        return acceptances.contains("terms:" + version) && acceptances.contains("privacy:" + version);
    }

    /**
     * Profil vu par ceux qui voient déjà le compte (son professeur, un professeur de son école, l'administration,
     * lui-même) ; schoolId : école active de l'élève (EVO-098), ou null.
     */
    Profile toProfile(UUID schoolId) {
        return new Profile(id, displayName, role, teacherId, languageId, bio, photoUrl, schoolId);
    }

    /** Profil d'un compte hors école. */
    Profile toProfile() {
        return toProfile(null);
    }
}
