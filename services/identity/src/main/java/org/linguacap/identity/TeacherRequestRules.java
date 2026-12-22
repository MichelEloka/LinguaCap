package org.linguacap.identity;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;

/**
 * Règles de l'annuaire des professeurs et des demandes de suivi (EVO-023, décisions Q3 = A et Q4 = A), sans accès à
 * la base : testées unitairement. Fiche factuelle, sans avis ni tarif ; annuaire réservé aux élèves autonomes ; une
 * demande à la fois, réponse sous 7 jours ; l'acceptation rattache l'élève.
 */
final class TeacherRequestRules {
    /** Présentation minimale d'une fiche listée (caractères). */
    static final int MIN_BIO = 80;
    /** « Peu de places » : places restantes à ce nombre ou moins. */
    static final int FEW_PLACES = 2;
    /** Au-delà de ce nombre de demandes en attente, le professeur n'est plus listé. */
    static final int MAX_PENDING_PER_TEACHER = 20;
    /** Demandes d'un élève sur 30 jours. */
    static final int REQUESTS_PER_30_DAYS = 3;
    static final Duration VALIDITY = Duration.ofDays(7);
    /** Rappel au professeur (compteur en rouge) : demande en attente depuis 5 jours. */
    static final Duration OVERDUE = Duration.ofDays(5);
    static final int MESSAGE_LENGTH = 500;
    static final int DECLINE_MESSAGE_LENGTH = 300;
    static final int HIDDEN_REASON_LENGTH = 300;
    static final Set<String> STATUSES = Set.of("pending", "accepted", "declined", "cancelled", "expired", "withdrawn");
    static final Set<String> DECLINE_REASONS = Set.of("full", "levels", "availability", "other");
    /** Raisons d'absence de l'annuaire, dans l'ordre du contrat (DirectoryReason). */
    static final List<String> REASONS = List.of("not_onboarded", "not_accepting", "short_bio", "full",
            "too_many_requests", "hidden", "inactive", "deletion_pending", "no_language", "not_listed", "not_certified");

    private TeacherRequestRules() {}

    /**
     * Ce qu'Identités sait d'un professeur pour l'annuaire ; testAccount : compte de test (EVO-058), listé seulement pour
     * un testeur, un compte de test ou l'administration ; reviewCount et reviewTotal : nombre et somme des notes des avis
     * visibles de ses élèves (EVO-073) ; school : son école active, ou null (EVO-098, EVO-105) ; directoryListed : faux,
     * il s'est retiré de la recherche (EVO-105) ; qualification : certificat et niveaux enseignables (EVO-109, EVO-110),
     * ou null (aucune limite).
     */
    record TeacherFacts(UUID id, String displayName, String photoUrl, String bio, String status, boolean deletionOpen,
                        OffsetDateTime onboardedAt, Boolean acceptingNewStudents, String courseCreationMode,
                        List<String> languages, List<String> levels, Integer maxLearners, Integer gradingDelayHours,
                        int activeLearners, int pendingRequests, OffsetDateTime hiddenAt, String hiddenReason,
                        OffsetDateTime createdAt, boolean testAccount, int reviewCount, long reviewTotal,
                        DirectoryResource.DirectorySchool school, boolean directoryListed,
                        CertificateRules.Qualification qualification) {

        /** Professeur sans qualification connue (aucune limite de certificat). */
        TeacherFacts(UUID id, String displayName, String photoUrl, String bio, String status, boolean deletionOpen,
                     OffsetDateTime onboardedAt, Boolean acceptingNewStudents, String courseCreationMode,
                     List<String> languages, List<String> levels, Integer maxLearners, Integer gradingDelayHours,
                     int activeLearners, int pendingRequests, OffsetDateTime hiddenAt, String hiddenReason,
                     OffsetDateTime createdAt, boolean testAccount, int reviewCount, long reviewTotal,
                     DirectoryResource.DirectorySchool school, boolean directoryListed) {
            this(id, displayName, photoUrl, bio, status, deletionOpen, onboardedAt, acceptingNewStudents,
                    courseCreationMode, languages, levels, maxLearners, gradingDelayHours, activeLearners, pendingRequests,
                    hiddenAt, hiddenReason, createdAt, testAccount, reviewCount, reviewTotal, school, directoryListed,
                    null);
        }

        /** Professeur hors école (EVO-098), présent dans la recherche. */
        TeacherFacts(UUID id, String displayName, String photoUrl, String bio, String status, boolean deletionOpen,
                     OffsetDateTime onboardedAt, Boolean acceptingNewStudents, String courseCreationMode,
                     List<String> languages, List<String> levels, Integer maxLearners, Integer gradingDelayHours,
                     int activeLearners, int pendingRequests, OffsetDateTime hiddenAt, String hiddenReason,
                     OffsetDateTime createdAt, boolean testAccount, int reviewCount, long reviewTotal) {
            this(id, displayName, photoUrl, bio, status, deletionOpen, onboardedAt, acceptingNewStudents,
                    courseCreationMode, languages, levels, maxLearners, gradingDelayHours, activeLearners, pendingRequests,
                    hiddenAt, hiddenReason, createdAt, testAccount, reviewCount, reviewTotal, null, true);
        }

        String schoolName() {
            return school == null ? null : school.name();
        }

        /** Niveaux montrés et cherchés : ceux du profil, limités aux niveaux enseignables d'un professeur certifié. */
        List<String> shownLevels() {
            if (levels == null || qualification == null || !qualification.restricted()) return levels;
            return levels.stream().filter(qualification::teaches).toList();
        }

        /**
         * Certificat montré sur la fiche (niveau et source), ou null sans certificat vérifié (un professeur exempté du
         * certificat sans certificat n'a pas de badge « Certifié », EVO-142).
         */
        DirectoryResource.DirectoryCertification certification() {
            if (qualification == null || !qualification.qualified() || qualification.level() == null) return null;
            return new DirectoryResource.DirectoryCertification(qualification.level(), qualification.source());
        }

        /**
         * Titre de professeur pas encore acquis (EVO-142) : la fiche porte « Professeur en attente de certificat » à la
         * place du badge « Certifié », pendant les 30 jours où il peut encore accueillir des élèves.
         */
        boolean certificatePending() {
            return qualification != null && qualification.titlePending();
        }

        /** Professeur sans avis. */
        TeacherFacts(UUID id, String displayName, String photoUrl, String bio, String status, boolean deletionOpen,
                     OffsetDateTime onboardedAt, Boolean acceptingNewStudents, String courseCreationMode,
                     List<String> languages, List<String> levels, Integer maxLearners, Integer gradingDelayHours,
                     int activeLearners, int pendingRequests, OffsetDateTime hiddenAt, String hiddenReason,
                     OffsetDateTime createdAt, boolean testAccount) {
            this(id, displayName, photoUrl, bio, status, deletionOpen, onboardedAt, acceptingNewStudents,
                    courseCreationMode, languages, levels, maxLearners, gradingDelayHours, activeLearners, pendingRequests,
                    hiddenAt, hiddenReason, createdAt, testAccount, 0, 0);
        }

        /** Professeur qui n'est pas un compte de test. */
        TeacherFacts(UUID id, String displayName, String photoUrl, String bio, String status, boolean deletionOpen,
                     OffsetDateTime onboardedAt, Boolean acceptingNewStudents, String courseCreationMode,
                     List<String> languages, List<String> levels, Integer maxLearners, Integer gradingDelayHours,
                     int activeLearners, int pendingRequests, OffsetDateTime hiddenAt, String hiddenReason,
                     OffsetDateTime createdAt) {
            this(id, displayName, photoUrl, bio, status, deletionOpen, onboardedAt, acceptingNewStudents,
                    courseCreationMode, languages, levels, maxLearners, gradingDelayHours, activeLearners, pendingRequests,
                    hiddenAt, hiddenReason, createdAt, false);
        }

        boolean hidden() {
            return hiddenAt != null;
        }

        /** Places restantes ; null sans capacité déclarée (pas de limite). */
        Integer places() {
            return maxLearners == null ? null : Math.max(0, maxLearners - activeLearners);
        }
    }

    /** Raisons d'absence de l'annuaire (vide : fiche listée). */
    static List<String> reasons(TeacherFacts teacher) {
        List<String> reasons = new ArrayList<>();
        if (teacher.onboardedAt() == null) reasons.add("not_onboarded");
        if (!Boolean.TRUE.equals(teacher.acceptingNewStudents())) reasons.add("not_accepting");
        if (bioLength(teacher.bio()) < MIN_BIO) reasons.add("short_bio");
        Integer places = teacher.places();
        if (places != null && places <= 0) reasons.add("full");
        if (teacher.pendingRequests() >= MAX_PENDING_PER_TEACHER) reasons.add("too_many_requests");
        if (teacher.hidden()) reasons.add("hidden");
        if (!"active".equals(teacher.status())) reasons.add("inactive");
        if (teacher.deletionOpen()) reasons.add("deletion_pending");
        if (teacher.languages() == null || teacher.languages().isEmpty()) reasons.add("no_language");
        if (!teacher.directoryListed()) reasons.add("not_listed");
        // EVO-110 : sans certificat vérifié (délai des professeurs déjà inscrits passé, ou aucun délai), hors annuaire.
        if (teacher.qualification() != null && !teacher.qualification().acceptsNewLearners()) reasons.add("not_certified");
        return List.copyOf(reasons);
    }

    static int bioLength(String bio) {
        String text = bio == null ? "" : bio.strip();
        return text.codePointCount(0, text.length());
    }

    /** open, ou few avec 2 places ou moins. */
    static String availability(TeacherFacts teacher) {
        Integer places = teacher.places();
        return places != null && places <= FEW_PLACES ? "few" : "open";
    }

    /**
     * Fiche servie : présentation, langues, niveaux, délai, mode de construction, disponibilité, ancienneté, compte de
     * test (EVO-058) ; élèves suivis, moyenne au dixième (null sans avis) et nombre des avis visibles (EVO-073) ; école
     * active du professeur (EVO-098), ou null : son nom (schoolName) et l'école avec logo et couleur (EVO-105) ;
     * niveaux limités aux niveaux enseignables et certificat montré (EVO-109).
     */
    static DirectoryResource.DirectoryTeacher card(TeacherFacts teacher) {
        return new DirectoryResource.DirectoryTeacher(teacher.id(), teacher.displayName(), teacher.photoUrl(),
                teacher.bio() == null ? "" : teacher.bio(), teacher.languages(), teacher.shownLevels(),
                teacher.gradingDelayHours(), teacher.courseCreationMode(), availability(teacher),
                IdentityStore.text(teacher.createdAt()), teacher.testAccount(), teacher.activeLearners(),
                ReviewRules.average(teacher.reviewTotal(), teacher.reviewCount()), teacher.reviewCount(),
                teacher.schoolName(), teacher.school(), teacher.certification(), teacher.certificatePending());
    }

    /**
     * Professeur visible de ce lecteur (EVO-058) : un professeur compte de test n'existe que pour un testeur, un compte
     * de test ou l'administration ; un vrai compte ne le voit jamais.
     */
    static boolean visibleTo(TeacherFacts teacher, boolean seesTestAccounts) {
        return seesTestAccounts || !teacher.testAccount();
    }

    /** Professeur listé pour cette langue (et ce niveau s'il est demandé). */
    static boolean listedFor(TeacherFacts teacher, String languageId, String level) {
        return reasons(teacher).isEmpty() && (languageId == null || teacher.languages().contains(languageId))
                && (level == null || teacher.shownLevels().contains(level));
    }

    /** Annuaire vu par un vrai compte : sans les professeurs comptes de test. */
    static List<TeacherFacts> directory(List<TeacherFacts> teachers, String languageId, String level, LocalDate day,
                                        UUID viewer) {
        return directory(teachers, languageId, level, day, viewer, false);
    }

    /**
     * Annuaire : fiches listées pour la langue (et le niveau), « Disponible » avant « Peu de places », puis ordre
     * aléatoire stable pour la journée et pour la personne qui consulte (personne n'est favorisé). seesTestAccounts :
     * le lecteur voit aussi les professeurs comptes de test (Account.seesTestAccounts, EVO-058).
     */
    static List<TeacherFacts> directory(List<TeacherFacts> teachers, String languageId, String level, LocalDate day,
                                        UUID viewer, boolean seesTestAccounts) {
        return teachers.stream()
                .filter(teacher -> listedFor(teacher, languageId, level) && visibleTo(teacher, seesTestAccounts))
                .sorted(Comparator.comparing((TeacherFacts teacher) -> "few".equals(availability(teacher)))
                        .thenComparingLong(teacher -> rank(day, viewer, teacher.id()))
                        .thenComparing(TeacherFacts::id))
                .toList();
    }

    /** Rang pseudo-aléatoire stable : empreinte de (jour, personne, professeur). */
    static long rank(LocalDate day, UUID viewer, UUID teacher) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((day + "|" + viewer + "|" + teacher).getBytes(StandardCharsets.UTF_8));
            return ByteBuffer.wrap(digest, 0, Long.BYTES).getLong();
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /** Niveau facultatif du filtre (A1 à C2). */
    static String checkLevel(String level) {
        if (level == null || level.isBlank()) return null;
        String code = level.strip().toUpperCase(Locale.ROOT);
        if (!Cefr.isLevel(code)) throw HttpError.badRequest("Le niveau va de A1 à C2.");
        return code;
    }

    /** Annuaire : élève autonome dont la langue est choisie, ou administration ; 403 pour tout autre compte. */
    static void checkDirectoryReader(Account caller) {
        if (caller.is("admin")) return;
        if (!caller.is("learner")) {
            throw HttpError.forbidden("L’annuaire des professeurs est réservé aux élèves autonomes.");
        }
        if (caller.accompanied()) {
            throw HttpError.forbidden("Vous êtes déjà accompagné par un professeur : pour en changer, contactez "
                    + "l’administration de LinguaKlar.");
        }
    }

    /** Langue de l'élève : il doit l'avoir choisie (409). */
    static String learnerLanguage(Account learner) {
        if (learner.languageId() == null) {
            throw HttpError.conflict("Choisissez d’abord la langue que vous apprenez.");
        }
        return learner.languageId();
    }

    /**
     * Texte libre (message de la demande, du refus, motif de masquage) : facultatif, fins de ligne unifiées, sans
     * caractère de contrôle autre que retour à la ligne et tabulation, longueur bornée.
     */
    static String checkText(String text, int limit, String what) {
        if (text == null) return "";
        String value = text.replace("\r\n", "\n").replace('\r', '\n').strip();
        if (value.codePoints().anyMatch(point -> point != '\n' && point != '\t' && AccountRules.forbiddenCharacter(point))) {
            throw HttpError.badRequest(what + " contient des caractères non autorisés.");
        }
        if (value.codePointCount(0, value.length()) > limit) {
            throw HttpError.badRequest(what + " doit tenir en " + limit + " caractères.");
        }
        return value;
    }

    /**
     * Nouvelle demande : élève autonome (409 s'il est accompagné), une demande en attente à la fois, 3 sur 30 jours,
     * professeur listé pour sa langue (409). Un professeur compte de test n'est pas listé pour un vrai compte : même
     * réponse (EVO-058).
     */
    static void checkCreate(Account learner, boolean pendingExists, int lastThirtyDays, TeacherFacts teacher,
                            String languageId) {
        if (!learner.is("learner")) throw HttpError.forbidden("Seul un élève autonome demande un suivi.");
        if (learner.accompanied()) {
            throw HttpError.conflict("Vous êtes déjà accompagné par un professeur.");
        }
        if (pendingExists) {
            throw HttpError.conflict("Vous avez déjà une demande en attente : annulez-la ou attendez la réponse.");
        }
        if (lastThirtyDays >= REQUESTS_PER_30_DAYS) {
            throw HttpError.conflict("Vous avez envoyé " + REQUESTS_PER_30_DAYS + " demandes en 30 jours : réessayez "
                    + "un peu plus tard.");
        }
        if (teacher == null || !listedFor(teacher, languageId, null)
                || !visibleTo(teacher, learner.seesTestAccounts())) {
            throw HttpError.conflict("Ce professeur n’accepte pas de nouvelle demande pour le moment.");
        }
    }

    /** État au moment de la lecture : une demande en attente échue est expirée, même avant le traitement quotidien. */
    static String live(String status, OffsetDateTime expiresAt, OffsetDateTime now) {
        return "pending".equals(status) && expiresAt != null && !expiresAt.isAfter(now) ? "expired" : status;
    }

    /** Demande encore décidable (409 sinon). */
    static void checkPending(String liveStatus) {
        if ("expired".equals(liveStatus)) throw HttpError.conflict("Cette demande a expiré.");
        if (!"pending".equals(liveStatus)) throw HttpError.conflict("Cette demande a déjà reçu une réponse.");
    }

    /**
     * Acceptation : le professeur reste actif et a encore une place (même s'il ne se dit plus disponible : ses
     * demandes en attente restent décidables), l'élève reste actif et autonome (409).
     */
    static void checkAccept(TeacherFacts teacher, Account learner) {
        if (teacher == null || !"active".equals(teacher.status()) || teacher.deletionOpen()) {
            throw HttpError.conflict("Votre compte ne peut plus accueillir d’élève.");
        }
        Integer places = teacher.places();
        if (places != null && places <= 0) {
            throw HttpError.conflict("Augmentez votre capacité dans votre profil pour accepter cet élève.");
        }
        if (learner == null || !learner.is("learner") || !learner.active()) {
            throw HttpError.conflict("Ce compte élève n’est plus disponible.");
        }
        if (learner.accompanied()) {
            throw HttpError.conflict("Cet élève est déjà accompagné par un professeur.");
        }
    }

    /** Refus : motif parmi full, levels, availability, other ; message facultatif de 300 caractères. */
    static String checkDeclineReason(String reason) {
        if (reason == null || !DECLINE_REASONS.contains(reason)) {
            throw HttpError.badRequest("Indiquez le motif du refus : full, levels, availability ou other.");
        }
        return reason;
    }

    /** Filtre d'état de la liste des demandes. */
    static String checkStatusFilter(String status) {
        if (status == null || status.isBlank()) return null;
        if (!STATUSES.contains(status)) {
            throw HttpError.badRequest("État inconnu : pending, accepted, declined, cancelled, expired ou withdrawn.");
        }
        return status;
    }
}
