package org.linguacap.identity;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;
import org.linguacap.identity.IdentityResource.TeacherProfileRequest;

/** Règles métier des comptes, sans accès à la base : testées unitairement. */
final class AccountRules {
    static final Set<String> STAFF_ROLES = Set.of("admin", "teacher", "staff");
    static final Set<String> PERMISSIONS = Set.of("catalogue", "correction");
    /** États qu'un administrateur peut donner par la route de statut (les autres suivent l'inscription et l'effacement). */
    static final Set<String> STATUSES = Set.of("active", "disabled");
    /** Tous les statuts d'un profil : pending (inscription en attente de validation), erased (pierre tombale). */
    static final Set<String> ACCOUNT_STATUSES = Set.of("active", "disabled", "pending", "erased");
    /** États d'accès renvoyés par /v1/me ; la passerelle n'ouvre l'espace qu'à « open ». */
    static final String ACCESS_OPEN = "open";
    static final String ACCESS_PENDING = "pending_approval";
    static final String ACCESS_DELETION = "deletion_scheduled";
    /** Compte désactivé par la personne elle-même (EVO-071) : seule sa réactivation lui est ouverte. */
    static final String ACCESS_DEACTIVATED = "deactivated";
    /** Délai de grâce d'une suppression demandée (Q2) : annulable jusque-là. */
    static final Duration DELETION_GRACE = Duration.ofDays(14);
    static final int MAX_REASON_LENGTH = 500;
    /** Nom affiché d'une pierre tombale après l'effacement (EVO-049). */
    static final String ERASED_NAME = "Compte supprimé";
    static final Duration INVITATION_VALIDITY = Duration.ofDays(7);
    static final Duration LAST_SEEN_PRECISION = Duration.ofMinutes(5);
    /** Langues connues du catalogue (codes ISO 639-1). Seules les langues ouvertes peuvent être choisies. */
    static final Set<String> KNOWN_LANGUAGES = Set.of("de", "en", "es", "it", "pt", "nl", "fr", "ar", "zh", "ja", "ru",
            "ko", "tr", "pl");
    static final Set<Integer> GRADING_DELAYS = Set.of(24, 48, 72, 168);
    static final int MAX_BIO_LENGTH = 500;
    /** Présentation facultative d'un élève, visible de son professeur et de son correcteur (EVO-015). */
    static final int LEARNER_BIO_LENGTH = 300;
    static final int MIN_NAME_LENGTH = 2;
    static final int MAX_NAME_LENGTH = 80;
    /** Modifications du profil (nom, présentation, photo, questionnaire du professeur) par compte et par heure. */
    static final int PROFILE_CHANGES_PER_HOUR = 30;
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
    /** Adresse publique d'une photo servie par Médias (même règle que la contrainte de identity.profiles). */
    private static final Pattern PHOTO_URL = Pattern.compile(
            "https://\\S+|http://(127\\.0\\.0\\.1|localhost)(:[0-9]{1,5})?/\\S*");

    private AccountRules() {}

    static String normalizeEmail(String email) {
        return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    }

    /** Adresse normalisée dont l'empreinte SHA-256 (hexadécimale, casse indifférente) vaut celle attendue. */
    static boolean matchesSha256(String normalizedEmail, String expectedHex) {
        if (normalizedEmail == null || normalizedEmail.isEmpty() || expectedHex == null || expectedHex.isBlank()) return false;
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                    .digest(normalizedEmail.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(digest).equals(expectedHex.strip().toLowerCase(Locale.ROOT));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            return false;
        }
    }

    /** Adresse normalisée valide (forme et longueur), par exemple celle recopiée de Supabase Auth. */
    static boolean validEmail(String normalized) {
        return normalized != null && normalized.length() >= 3 && normalized.length() <= 254
                && EMAIL.matcher(normalized).matches();
    }

    /** Valide les champs d'une invitation et renvoie l'adresse normalisée. */
    static String checkInvitationFields(String email, String displayName) {
        String normalized = normalizeEmail(email);
        if (normalized.length() > 254 || !EMAIL.matcher(normalized).matches()) {
            throw HttpError.badRequest("L’adresse e-mail est invalide.");
        }
        String name = displayName == null ? "" : displayName.strip();
        if (name.isEmpty() || name.length() > 140) {
            throw HttpError.badRequest("Le nom doit contenir entre 1 et 140 caractères.");
        }
        return normalized;
    }

    /**
     * Rôles qu'un compte peut inviter : l'administration invite tout le monde sauf un admin, un professeur ses élèves,
     * et chacun des trois peut inviter un suiveur (EVO-022) ; l'élève n'invite que ses suiveurs. Un suiveur ou un
     * membre de l'équipe n'invite personne. Les suiveurs s'invitent par les routes de suivi, jamais par /invitations.
     */
    static Set<String> invitableRoles(String callerRole) {
        return switch (callerRole) {
            case "admin" -> Set.of("teacher", "learner", "staff", "follower");
            case "teacher" -> Set.of("learner", "follower");
            case "learner" -> Set.of("follower");
            default -> Set.of();
        };
    }

    /** Rôles invitables par la route générale des invitations (sans le suiveur, qui suit toujours un élève). */
    static Set<String> directlyInvitableRoles(String callerRole) {
        if (!"admin".equals(callerRole) && !"teacher".equals(callerRole)) return Set.of();
        Set<String> roles = new TreeSet<>(invitableRoles(callerRole));
        roles.remove("follower");
        return Set.copyOf(roles);
    }

    /**
     * Case « moins de 15 ans » d'une invitation : réservée aux invitations d'élèves (400 sinon) ; le professeur
     * référent ou l'administration la posent. Un élève de moins de 15 ans n'est invité que si l'inviteur confirme avoir
     * l'accord d'un parent ou du représentant légal (parentalConsent, EVO-089 ; 400 sinon).
     */
    static boolean checkInvitationUnder15(String role, Boolean under15, Boolean parentalConsent) {
        if (under15 == null || !under15) return false;
        if (!"learner".equals(role)) {
            throw HttpError.badRequest("La case « moins de 15 ans » concerne uniquement les invitations d’élèves.");
        }
        checkParentalConsent(parentalConsent);
        return true;
    }

    /** Élève de moins de 15 ans : l'accord d'un parent ou du représentant légal est confirmé par l'auteur (EVO-089). */
    static void checkParentalConsent(Boolean parentalConsent) {
        if (!Boolean.TRUE.equals(parentalConsent)) {
            throw HttpError.badRequest(PARENTAL_CONSENT_REQUIRED);
        }
    }

    static final String PARENTAL_CONSENT_REQUIRED =
            "Pour un élève de moins de 15 ans, confirmez avoir l’accord d’un parent ou du représentant légal.";

    static String invitationStatus(OffsetDateTime acceptedAt, OffsetDateTime cancelledAt,
                                   OffsetDateTime expiresAt, OffsetDateTime now) {
        if (acceptedAt != null) return "accepted";
        if (cancelledAt != null) return "cancelled";
        if (!expiresAt.isAfter(now)) return "expired";
        return "pending";
    }

    static boolean lastSeenIsStale(OffsetDateTime lastSeenAt, OffsetDateTime now) {
        return lastSeenAt == null || lastSeenAt.plus(LAST_SEEN_PRECISION).isBefore(now);
    }

    /**
     * État d'accès d'un compte connu et non refusé : une suppression ouverte l'emporte (deletion_scheduled), puis
     * l'inscription en attente (pending_approval), puis la désactivation par la personne (deactivated) ; sinon « open ».
     */
    static String accessState(Account account) {
        if (account.deletion() != null) return ACCESS_DELETION;
        if (account.pending()) return ACCESS_PENDING;
        if (account.selfDeactivated()) return ACCESS_DEACTIVATED;
        return ACCESS_OPEN;
    }

    /**
     * Textes juridiques à accepter (§7.6) : compte ouvert, inscrit ou invité, qui n'a pas accepté la version courante
     * des conditions et de la confidentialité ; l'interface ne lui ouvre son espace qu'après acceptation (décision du
     * 15/12/2026). Un compte inscrit avec la version courante l'a déjà acceptée.
     */
    static boolean termsPending(Account account, String currentVersion) {
        return ACCESS_OPEN.equals(accessState(account)) && !account.accepted(currentVersion);
    }

    /** Acceptation des textes : les deux versions doivent être la version courante (400 sinon). */
    static String checkTermsAcceptance(String termsVersion, String privacyVersion, String currentVersion) {
        if (termsVersion == null || privacyVersion == null) {
            throw HttpError.badRequest("Indiquez les versions des conditions d’utilisation et de la politique de confidentialité.");
        }
        if (!termsVersion.equals(currentVersion) || !privacyVersion.equals(currentVersion)) {
            throw HttpError.badRequest("Les conditions d’utilisation ou la politique de confidentialité ont changé : "
                    + "rechargez la page pour lire la version en vigueur.");
        }
        return currentVersion;
    }

    /**
     * Compte géré par l'administration (statut, rôle, permissions, rattachements) : ni une inscription en attente,
     * qui se valide ou se refuse depuis les demandes, ni une pierre tombale.
     */
    static void checkManageable(Account target) {
        if (target.pending()) {
            throw HttpError.conflict("Ce compte attend la validation de son inscription : validez ou refusez d’abord la demande.");
        }
        if (target.erased()) {
            throw HttpError.conflict("Ce compte a été supprimé.");
        }
    }

    static void checkStatusChange(UUID callerId, Account target, String status, long otherActiveAdmins) {
        if (status != null && STATUSES.contains(status)) checkManageable(target);
        if (!STATUSES.contains(status)) {
            throw HttpError.badRequest("L’état du compte doit être active ou disabled.");
        }
        if ("disabled".equals(status) && callerId.equals(target.id())) {
            throw HttpError.conflict("Vous ne pouvez pas désactiver votre propre compte.");
        }
        if ("disabled".equals(status) && target.is("admin") && target.active() && otherActiveAdmins == 0) {
            throw HttpError.conflict("LinguaKarl doit garder au moins un administrateur actif.");
        }
    }

    static void checkRoleChange(UUID callerId, Account target, String role, long otherActiveAdmins, int activeLearners) {
        if (role == null || !STAFF_ROLES.contains(role)) {
            throw HttpError.badRequest("Le rôle doit être admin, teacher ou staff.");
        }
        checkManageable(target);
        if (target.is("learner")) {
            throw HttpError.conflict("Le rôle d’un élève ne peut pas être modifié : son parcours lui appartient.");
        }
        if (target.is("follower")) {
            throw HttpError.conflict("Le rôle d’un suiveur ne peut pas être modifié : un suiveur ne fait jamais partie "
                    + "de l’équipe.");
        }
        if (callerId.equals(target.id())) {
            throw HttpError.conflict("Vous ne pouvez pas modifier votre propre rôle.");
        }
        if (target.is("admin") && !"admin".equals(role) && target.active() && otherActiveAdmins == 0) {
            throw HttpError.conflict("LinguaKarl doit garder au moins un administrateur actif.");
        }
        if (target.is("teacher") && !"teacher".equals(role) && activeLearners > 0) {
            throw HttpError.conflict("Réaffectez d’abord les " + activeLearners + " élève(s) de ce professeur.");
        }
    }

    /**
     * Marquage testeur et compte de test par l'administration (EVO-058) : les deux valeurs sont attendues (400) ; ni une
     * pierre tombale ni une inscription en attente (409). Tout autre compte, administrateur compris, peut être testeur.
     */
    static void checkTestingChange(Account target, Boolean tester, Boolean testAccount) {
        if (tester == null || testAccount == null) {
            throw HttpError.badRequest("Indiquez tester et testAccount (vrai ou faux).");
        }
        checkManageable(target);
    }

    /**
     * Publicités (EVO-085) : jamais pour le supra administrateur ni pour le chef administrateur ; pour tout autre compte,
     * selon son réglage (activé par défaut), aux emplacements actifs des espaces dans le réglage général (aucun s'il est
     * coupé). Les emplacements des pages publiques (fiches gratuites) ne concernent que les visiteurs sans compte.
     */
    static List<String> adPlacements(Account account, AdSettings settings) {
        if (!account.adsEnabled() || AdminRights.superAdmin(account) || AdminRights.chief(account)) return List.of();
        return settings.accountPlacements();
    }

    static boolean adsShown(Account account, AdSettings settings) {
        return !adPlacements(account, settings).isEmpty();
    }

    /**
     * Lecture du réglage général des publicités (EVO-085) : droit « ads.manage » (supra et chef administrateur par
     * défaut, ou administrateur qui l'a reçu ; 403).
     */
    static void checkAdSettingsReader(Account caller) {
        AdminRights.require(caller, AdminRights.ADS_MANAGE);
    }

    /**
     * Changement du réglage général (EVO-085) : droit « ads.manage » (403) ; l'interrupteur, des
     * emplacements ou les deux sont attendus (400), chaque emplacement connu et réglé à vrai ou faux (400).
     */
    static void checkAdSettingsChange(Account caller, Boolean enabled, Map<String, Boolean> placements) {
        checkAdSettingsReader(caller);
        if (enabled == null && (placements == null || placements.isEmpty())) {
            throw HttpError.badRequest("Indiquez enabled, placements ou les deux.");
        }
        if (placements == null) return;
        for (Map.Entry<String, Boolean> placement : placements.entrySet()) {
            if (!AdSettings.PLACEMENTS.contains(placement.getKey())) {
                throw HttpError.badRequest("Emplacement inconnu : accueil, bibliotheque, module, examens, cartes ou fiches.");
            }
            if (placement.getValue() == null) throw HttpError.badRequest("Indiquez vrai ou faux pour chaque emplacement.");
        }
    }

    /**
     * Réglages des inscriptions : chaque réglage demandé exige son droit (403), au moins un réglage est attendu (400).
     * Ouverture par rôle (EVO-092) : « signups.open » ; accès immédiat (EVO-095) : « signups.immediate » (supra et chef
     * administrateur par défaut, ou administrateur qui a reçu le droit) ; téléphone exigé (EVO-096) : supra ou chef
     * administrateur seulement, et jamais activé tant que le service de SMS n'est pas configuré (409).
     */
    private static final String PHONE_NOT_READY = "La vérification du téléphone n’est pas encore en service : configurez d’abord l’envoi des SMS.";

    static void checkSignupSettingsChange(Account caller, SignupSettings.Change change, boolean phoneAvailable) {
        if (change == null || change.empty()) {
            throw HttpError.badRequest("Indiquez learner, teacher, immediateAccess ou phoneRequired.");
        }
        if (change.learner() != null || change.teacher() != null) AdminRights.require(caller, AdminRights.SIGNUPS_OPEN);
        if (change.immediateAccess() != null) AdminRights.require(caller, AdminRights.SIGNUPS_IMMEDIATE);
        if (change.phoneRequired() != null) {
            if (!AdminRights.superAdmin(caller) && !AdminRights.chief(caller)) {
                throw HttpError.forbidden("Seul le supra ou le chef administrateur règle la vérification du téléphone.");
            }
            if (change.phoneRequired() && !phoneAvailable) {
                throw HttpError.conflict(PHONE_NOT_READY);
            }
        }
    }

    /**
     * Réglage des publicités d'un compte (EVO-085) : droit « ads.manage » (supra et chef administrateur par défaut, ou
     * administrateur qui l'a reçu ; 403) ; la valeur est attendue (400) ; ni une pierre tombale ni une inscription en
     * attente, ni le supra ou le chef administrateur, qui n'en voient jamais (409).
     */
    static void checkAdsChange(Account caller, Account target, Boolean enabled) {
        AdminRights.require(caller, AdminRights.ADS_MANAGE);
        if (enabled == null) throw HttpError.badRequest("Indiquez enabled (vrai ou faux).");
        checkManageable(target);
        if (AdminRights.superAdmin(target) || AdminRights.chief(target)) {
            throw HttpError.conflict("Le supra administrateur et le chef administrateur ne voient jamais de publicité.");
        }
    }

    /**
     * Compte de test créé par une invitation (EVO-058) : l'invitation d'un testeur crée un compte de test, lui-même
     * testeur. Seule l'administration testeuse peut inviter un vrai compte (requested false ; vrai par défaut) ; pour
     * tout autre inviteur la demande est ignorée et l'invitation suit son marquage (un non-testeur : jamais).
     */
    static boolean invitationTestAccount(boolean inviterTester, String inviterRole, Boolean requested) {
        if (!inviterTester) return false;
        if ("admin".equals(inviterRole)) return requested == null || requested;
        return true;
    }

    static Set<String> checkPermissions(Account target, Collection<String> requested) {
        if (requested == null) {
            throw HttpError.badRequest("La liste des permissions est requise.");
        }
        Set<String> permissions = new TreeSet<>();
        for (String permission : requested) {
            if (permission == null || !PERMISSIONS.contains(permission)) {
                throw HttpError.badRequest("Permission inconnue : utilisez catalogue ou correction.");
            }
            permissions.add(permission);
        }
        checkManageable(target);
        if (target.is("learner") && !permissions.isEmpty()) {
            throw HttpError.conflict("Un élève ne reçoit pas de permission.");
        }
        if (target.is("follower") && !permissions.isEmpty()) {
            throw HttpError.conflict("Un suiveur ne reçoit pas de permission.");
        }
        return Set.copyOf(permissions);
    }

    /**
     * Fiche d'un élève ({@code GET /learners/{id}}) : 404 pour un compte qui n'est pas un élève consultable (inscription
     * en attente, compte supprimé), 403 sauf pour l'administration, le professeur référent et l'élève lui-même. Le
     * suiveur n'est jamais du personnel (vague 4) : même lié à l'élève, il ne voit que sa synthèse (Suivi).
     */
    static void checkLearnerView(Account caller, Account learner) {
        checkLearnerView(caller, learner, false);
    }

    /**
     * Fiche d'un élève avec l'accès par l'école (EVO-098) : sameSchool vrai quand l'appelant, professeur ou principal,
     * et l'élève sont membres actifs de la même école active. Un élève personnel d'un professeur (hors école) reste
     * invisible des autres professeurs de son école ; une école suspendue ne donne plus cet accès.
     */
    static void checkLearnerView(Account caller, Account learner, boolean sameSchool) {
        if (learner == null || !learner.is("learner") || learner.pending() || learner.erased()) {
            throw HttpError.notFound("Élève introuvable.");
        }
        if (caller.is("admin") || SchoolRules.teacherSees(caller, learner, sameSchool)
                || caller.id().equals(learner.id())) {
            return;
        }
        throw HttpError.forbidden("Tu ne peux pas consulter cet élève.");
    }

    static void checkTeacherAssignment(Account learner, Account teacher) {
        if (learner == null || !learner.is("learner") || learner.erased()) {
            throw HttpError.notFound("Élève introuvable.");
        }
        checkManageable(learner);
        if (teacher != null && (!teacher.is("teacher") || !teacher.active())) {
            throw HttpError.badRequest("Le professeur sélectionné est introuvable ou désactivé.");
        }
    }

    /**
     * Fin de l'accompagnement à l'initiative de l'élève (EVO-072) : un élève accompagné seulement (409 sinon).
     */
    static void checkLeaveTeacher(Account learner) {
        if (!learner.is("learner")) throw HttpError.forbidden("Seul un élève peut quitter son professeur.");
        if (learner.teacherId() == null) throw HttpError.conflict("Vous n’avez pas de professeur référent.");
    }

    /**
     * Fin de l'accompagnement à l'initiative du professeur (EVO-072) : seulement l'un de ses propres élèves ; tout autre
     * compte répond 404, sans dire s'il existe.
     */
    static void checkReleaseLearner(Account teacher, Account learner) {
        if (!teacher.is("teacher")) throw HttpError.forbidden("Seul le professeur référent peut laisser un élève.");
        if (learner == null || !learner.is("learner") || learner.erased() || !teacher.id().equals(learner.teacherId())) {
            throw HttpError.notFound("Élève introuvable.");
        }
    }

    static void checkReviewerAssignment(Account learner, Account reviewer) {
        if (learner == null || !learner.is("learner") || learner.erased()) {
            throw HttpError.notFound("Élève introuvable.");
        }
        checkManageable(learner);
        if (reviewer == null) return;
        if (learner.teacherId() != null) {
            throw HttpError.conflict("Un élève accompagné est corrigé par son professeur référent.");
        }
        if (!STAFF_ROLES.contains(reviewer.role()) || Objects.equals(reviewer.id(), learner.id())) {
            throw HttpError.badRequest("Le correcteur doit être un compte de l’équipe pédagogique.");
        }
        if (!reviewer.active()) {
            throw HttpError.conflict("Ce compte correcteur est désactivé.");
        }
        if (!reviewer.has("correction")) {
            throw HttpError.conflict("Ce compte n’a pas la permission Correction.");
        }
    }

    /**
     * Demande de suppression par le titulaire (EVO-049) : l'adresse saisie doit être celle du compte (400). Une
     * inscription en attente se retire (« Retirer ma demande ») au lieu de se supprimer.
     */
    /**
     * Désactivation de son propre compte (EVO-071) : refusée au supra administrateur et au dernier administrateur
     * actif ; un compte déjà désactivé ou restreint n'arrive pas jusqu'ici (route réservée aux comptes ouverts).
     */
    static void checkSelfDeactivation(Account caller, long otherActiveAdmins) {
        if (AdminRights.superAdmin(caller)) {
            throw HttpError.conflict("Le supra administrateur ne peut pas désactiver son compte : transférez d’abord ce rôle.");
        }
        if (!caller.active()) {
            throw HttpError.conflict("Ce compte n’est pas actif.");
        }
        if (caller.is("admin") && otherActiveAdmins == 0) {
            throw HttpError.conflict("Vous êtes le seul administrateur actif : LinguaKarl doit en garder au moins un.");
        }
    }

    static void checkSelfDeletion(Account caller, String confirmEmail) {
        if (caller.pending()) {
            throw HttpError.conflict("Votre inscription est en attente : retirez plutôt votre demande.");
        }
        if (AdminRights.superAdmin(caller)) {
            throw HttpError.conflict("Le supra administrateur ne peut pas supprimer son compte : transférez d’abord ce rôle.");
        }
        String typed = normalizeEmail(confirmEmail);
        if (typed.isEmpty() || caller.email() == null || !typed.equals(normalizeEmail(caller.email()))) {
            throw HttpError.badRequest("L’adresse saisie ne correspond pas à celle de votre compte.");
        }
    }

    /**
     * Suppression demandée par l'administration : when vaut grace (14 jours) ou now ; jamais son propre compte par cette
     * route, ni un compte déjà supprimé, ni une inscription en attente (qui se refuse). Renvoie le motif normalisé.
     */
    static String checkAdminDeletion(UUID callerId, Account target, String when, String reason) {
        if (target == null) throw HttpError.notFound("Compte introuvable.");
        if (!"grace".equals(when) && !"now".equals(when)) {
            throw HttpError.badRequest("Choisissez « dans 14 jours » (grace) ou « immédiatement » (now).");
        }
        if (callerId.equals(target.id())) {
            throw HttpError.conflict("Pour supprimer votre propre compte, passez par « Mon profil ».");
        }
        if (target.erased()) throw HttpError.conflict("Ce compte a déjà été supprimé.");
        if (target.pending()) {
            throw HttpError.conflict("Ce compte attend la validation de son inscription : refusez plutôt la demande.");
        }
        return checkReason(reason);
    }

    /** LinguaKarl garde toujours un administrateur actif qui n'a pas lui-même demandé sa suppression (409). */
    static void checkLastAdmin(Account target, long otherAdminsStaying) {
        if (target.is("admin") && target.active() && otherAdminsStaying == 0) {
            throw HttpError.conflict("LinguaKarl doit garder au moins un administrateur actif.");
        }
    }

    /** Motif interne (suppression, décision d'inscription) : facultatif, 500 caractères au plus, sans caractère de contrôle. */
    static String checkReason(String reason) {
        if (reason == null) return "";
        String text = reason.replace("\r\n", "\n").replace('\r', '\n').strip();
        if (text.codePoints().anyMatch(point -> point != '\n' && point != '\t' && forbiddenCharacter(point))) {
            throw HttpError.badRequest("Le motif contient des caractères non autorisés.");
        }
        if (text.codePointCount(0, text.length()) > MAX_REASON_LENGTH) {
            throw HttpError.badRequest("Le motif doit tenir en " + MAX_REASON_LENGTH + " caractères.");
        }
        return text;
    }

    /** Langues ouvertes, lues dans la configuration (lingua.languages.open, codes séparés par des virgules). */
    static Set<String> openLanguages(String configured) {
        Set<String> open = new TreeSet<>();
        if (configured == null) return Set.of();
        for (String value : configured.split(",")) {
            String code = value.strip().toLowerCase(Locale.ROOT);
            if (KNOWN_LANGUAGES.contains(code)) open.add(code);
        }
        return Set.copyOf(open);
    }

    /** Vérifie qu'une langue est connue (400) et ouverte (409), et renvoie son code normalisé. */
    static String checkOpenLanguage(String languageId, Set<String> openLanguages) {
        String code = languageId == null ? "" : languageId.strip().toLowerCase(Locale.ROOT);
        if (code.isEmpty()) {
            throw HttpError.badRequest("Choisissez une langue.");
        }
        if (!KNOWN_LANGUAGES.contains(code)) {
            throw HttpError.badRequest("Cette langue n’est pas proposée par LinguaKarl.");
        }
        if (!openLanguages.contains(code)) {
            throw HttpError.conflict("Cette langue ouvrira bientôt : choisissez une langue déjà disponible.");
        }
        return code;
    }

    /** Langues maternelles proposées (EVO-070) : langue de l'interface et des traductions de mots. */
    static final Set<String> NATIVE_LANGUAGES = Set.of("fr", "en");

    /** Langue maternelle choisie : fr ou en (400 sinon), pour tout rôle. */
    static String checkNativeLanguage(String value) {
        if (value == null || !NATIVE_LANGUAGES.contains(value)) {
            throw HttpError.badRequest("Choisissez le français (fr) ou l’anglais (en).");
        }
        return value;
    }

    /**
     * Choix de la langue par l'élève lui-même : réservé à l'élève autonome, la langue d'un élève accompagné étant
     * fixée par son professeur référent.
     */
    static String checkLanguageChoice(Account caller, String languageId, Set<String> openLanguages) {
        if (caller == null || !caller.is("learner")) {
            throw HttpError.forbidden("Seul un élève choisit sa langue d’apprentissage.");
        }
        if (caller.accompanied()) {
            throw HttpError.forbidden("Votre langue d’apprentissage est choisie par votre professeur référent.");
        }
        return checkOpenLanguage(languageId, openLanguages);
    }

    /**
     * Langue facultative d'une invitation : réservée aux élèves, ouverte, et enseignée par le professeur référent
     * lorsqu'il a déjà indiqué ses langues. Renvoie null sans langue : l'activation retiendra alors la première
     * langue du professeur.
     */
    static String checkInvitationLanguage(String role, String languageId, Collection<String> teacherLanguages,
                                          Set<String> openLanguages) {
        if (languageId == null || languageId.isBlank()) return null;
        if (!"learner".equals(role)) {
            throw HttpError.badRequest("La langue d’apprentissage concerne uniquement les invitations d’élèves.");
        }
        String code = checkOpenLanguage(languageId, openLanguages);
        if (teacherLanguages != null && !teacherLanguages.isEmpty() && !teacherLanguages.contains(code)) {
            throw HttpError.conflict("Le professeur référent n’enseigne pas cette langue.");
        }
        return code;
    }

    /**
     * Modification du profil par son titulaire : null pour un champ inchangé. photoChange vrai avec photoId null retire
     * la photo.
     */
    record ProfileUpdate(String displayName, String bio, boolean photoChange, UUID photoId) {
        boolean isEmpty() {
            return displayName == null && bio == null && !photoChange;
        }

        /** Noms des champs modifiés, pour l'événement (jamais leur contenu). */
        List<String> fields() {
            List<String> fields = new java.util.ArrayList<>();
            if (displayName != null) fields.add("displayName");
            if (bio != null) fields.add("bio");
            if (photoChange) fields.add("photo");
            return List.copyOf(fields);
        }
    }

    /**
     * Nom affiché : espaces de bord retirés, espaces intérieurs réduits à un seul, 2 à 80 caractères dont au moins une
     * lettre ; caractères de contrôle et d'inversion du sens d'écriture refusés.
     */
    static String checkDisplayName(String displayName) {
        String name = displayName == null ? "" : displayName.replaceAll("[\\s\\p{Z}]+", " ").strip();
        if (name.isEmpty()) throw HttpError.badRequest("Indiquez votre nom.");
        if (name.codePoints().anyMatch(AccountRules::forbiddenCharacter)) {
            throw HttpError.badRequest("Le nom affiché contient des caractères non autorisés.");
        }
        int length = name.codePointCount(0, name.length());
        if (length < MIN_NAME_LENGTH || length > MAX_NAME_LENGTH) {
            throw HttpError.badRequest("Le nom affiché doit contenir entre " + MIN_NAME_LENGTH + " et "
                    + MAX_NAME_LENGTH + " caractères.");
        }
        if (name.codePoints().noneMatch(Character::isLetter)) {
            throw HttpError.badRequest("Le nom affiché doit contenir au moins une lettre.");
        }
        return name;
    }

    /** Longueur maximale de la présentation : 300 caractères pour un élève, 500 pour l'équipe. */
    static int bioLimit(String role) {
        return "learner".equals(role) ? LEARNER_BIO_LENGTH : MAX_BIO_LENGTH;
    }

    /**
     * Présentation : facultative (null ou vide l'efface), fins de ligne unifiées, espaces de fin de ligne retirés,
     * deux lignes vides consécutives au plus ; seuls les retours à la ligne et tabulations sont admis parmi les
     * caractères de contrôle.
     */
    static String checkBio(String role, String bio) {
        if (bio == null) return "";
        String text = bio.replace("\r\n", "\n").replace('\r', '\n')
                .replaceAll("[ \\t\\u00A0]+\\n", "\n").replaceAll("\\n{3,}", "\n\n").strip();
        if (text.codePoints().anyMatch(point -> point != '\n' && point != '\t' && forbiddenCharacter(point))) {
            throw HttpError.badRequest("La présentation contient des caractères non autorisés.");
        }
        int limit = bioLimit(role);
        if (text.codePointCount(0, text.length()) > limit) {
            throw HttpError.badRequest("La présentation doit tenir en " + limit + " caractères.");
        }
        return text;
    }

    /**
     * Valide une modification du profil et ne garde que ce qui change réellement (un envoi identique ne compte pas
     * dans le débit et ne produit aucun événement).
     */
    static ProfileUpdate checkProfileUpdate(Account caller, ProfileUpdate requested) {
        String name = requested.displayName() == null ? null : checkDisplayName(requested.displayName());
        if (name != null && name.equals(caller.displayName())) name = null;
        String bio = requested.bio() == null ? null : checkBio(caller.role(), requested.bio());
        if (bio != null && bio.equals(caller.bio())) bio = null;
        boolean photoChange = requested.photoChange() && !Objects.equals(requested.photoId(), caller.photoId());
        return new ProfileUpdate(name, bio, photoChange, photoChange ? requested.photoId() : null);
    }

    /** Débit des modifications du profil : 409 au-delà de 30 par heure. */
    static void checkProfileRate(int changesLastHour) {
        if (changesLastHour >= PROFILE_CHANGES_PER_HOUR) {
            throw HttpError.conflict("Vous avez modifié votre profil " + PROFILE_CHANGES_PER_HOUR
                    + " fois en une heure : réessayez un peu plus tard.");
        }
    }

    /** Adresse publique de photo acceptée (https, ou Supabase local en recette). */
    static boolean validPhotoUrl(String url) {
        return url != null && url.length() <= 2048 && PHOTO_URL.matcher(url).matches();
    }

    /** Caractère de contrôle, de format invisible ou de commande bidirectionnelle (usurpation d'affichage). */
    static boolean forbiddenCharacter(int point) {
        return Character.isISOControl(point) || point >= 0x202A && point <= 0x202E || point >= 0x2066 && point <= 0x2069
                || point == 0x200E || point == 0x200F || point == 0x061C || point == 0xFEFF;
    }

    /** Valide le questionnaire d'accueil du professeur et renvoie ses réponses normalisées. */
    static TeacherProfileRequest checkTeacherProfile(TeacherProfileRequest request, Set<String> openLanguages) {
        if (request == null || request.languages() == null || request.levels() == null) {
            throw HttpError.badRequest("Indiquez au moins une langue et un niveau enseignés.");
        }
        Set<String> languages = new LinkedHashSet<>();
        for (String language : request.languages()) {
            languages.add(checkOpenLanguage(language, openLanguages));
        }
        if (languages.isEmpty()) {
            throw HttpError.badRequest("Indiquez au moins une langue enseignée.");
        }
        // Échelle du CECRL (Cefr) : un professeur peut déclarer un niveau que le catalogue ne propose pas encore.
        Set<String> levels = new TreeSet<>(Cefr.ORDER);
        for (String level : request.levels()) {
            String code = level == null ? "" : level.strip().toUpperCase(Locale.ROOT);
            if (!Cefr.isLevel(code)) {
                throw HttpError.badRequest("Les niveaux enseignés vont de A1 à C2.");
            }
            levels.add(code);
        }
        if (levels.isEmpty()) {
            throw HttpError.badRequest("Indiquez au moins un niveau enseigné.");
        }
        String courseCreationMode = request.courseCreationMode();
        if ((request.acceptingNewStudents() == null) != (courseCreationMode == null)) {
            throw HttpError.badRequest("Indiquez votre disponibilité et comment vous souhaitez construire vos cours.");
        }
        if (courseCreationMode != null && !"self".equals(courseCreationMode) && !"linguacap".equals(courseCreationMode)) {
            throw HttpError.badRequest("Indiquez comment vous souhaitez construire vos cours.");
        }
        Integer maxLearners = request.maxLearners();
        if (maxLearners != null && (maxLearners < 1 || maxLearners > 500)) {
            throw HttpError.badRequest("Le nombre d’élèves souhaité doit être compris entre 1 et 500.");
        }
        Integer delay = request.gradingDelayHours();
        if (delay != null && !GRADING_DELAYS.contains(delay)) {
            throw HttpError.badRequest("Le délai de correction doit être de 24, 48 ou 72 heures, ou d’une semaine.");
        }
        String bio = request.bio() == null ? "" : request.bio().strip();
        if (bio.length() > MAX_BIO_LENGTH) {
            throw HttpError.badRequest("La présentation doit tenir en " + MAX_BIO_LENGTH + " caractères.");
        }
        return new TeacherProfileRequest(List.copyOf(languages), List.copyOf(levels), maxLearners, delay, bio,
                request.acceptingNewStudents(), courseCreationMode, request.directoryListed());
    }
}
