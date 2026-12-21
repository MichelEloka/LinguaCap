package org.linguacap.tracking;

import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles des avis et des notes (EVO-091), sans accès à la base ni aux services : qui note quoi, formes des avis, des
 * notes et des motifs, débits, invitations à noter (fréquence décidée par le serveur), note de recommandation, contenus
 * en alerte et avis à l'auteur.
 *
 * <p>Tout compte donne son avis ; l'administration seule (tout compte de rôle {@code admin}, sans droit délégable) lit,
 * répond et marque « traité » ({@link #requireAdmin}). Un avis n'est jamais anonyme pour l'administration ; l'auteur lit
 * les réponses signées « L'équipe LinguaKarl ».
 *
 * <p>Qui note quoi : élève : module, cours, exercice, examen et rubriques {@code learner.*} ou {@code common.*} ;
 * professeur : cours et rubriques {@code teacher.*} ou {@code common.*} ; suiveur : rubriques {@code follower.*} ou
 * {@code common.*} ; équipe et administration : rubriques {@code admin.*} ou {@code common.*}.
 */
final class FeedbackRules {
    static final String APP = "app";
    static final String FEATURE = "feature";
    static final String RATING = "rating";
    static final String NPS = "nps";
    /** Genres d'un avis : LinguaKarl en général, une fonctionnalité, commentaire d'une note ou de la recommandation. */
    static final List<String> KINDS = List.of(APP, FEATURE, RATING, NPS);
    static final String NEW = "new";
    static final String HANDLED = "handled";
    static final List<String> STATUSES = List.of(NEW, HANDLED);
    /** Réponse visible de l'auteur ; « traité » porte une note facultative de l'administration. */
    static final String REPLY = "reply";

    static final String MODULE = "module";
    static final String COURSE = "course";
    static final String EXERCISE = "exercise";
    static final String EXAM = "exam";
    /** Contenus notés, dans l'ordre du contrat (RatingTargetKind). */
    static final List<String> TARGET_KINDS = List.of(MODULE, COURSE, EXERCISE, EXAM, FEATURE);
    /** Motifs rapides d'une note de 3 ou moins, dans l'ordre du contrat (RatingReason). */
    static final List<String> REASONS = List.of("too_hard", "unclear", "bug", "audio", "too_long", "too_easy");
    static final List<String> ROLES = List.of("learner", "teacher", "follower", "staff", "admin");
    /** Rôles qui répondent à la note de recommandation. */
    static final Set<String> NPS_ROLES = Set.of("learner", "teacher", "follower");
    static final String PROMPT = "prompt";
    static final String MANUAL = "manual";

    /** Rubrique du catalogue des fonctionnalités : « <profil>.<rubrique> ». */
    static final Pattern AREA = Pattern.compile("(learner|teacher|follower|admin|common)\\.[a-z0-9]+(-[a-z0-9]+)*");
    /** Identifiant d'un module, d'un cours ou d'une activité : tirets isolés. */
    static final Pattern SLUG = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    /** Examen noté : passage-<niveau>-(final|midterm), blanc-<sujet>, entrainement-<niveau>. */
    static final Pattern EXAM_REF = Pattern.compile("(passage|blanc|entrainement)-[a-z0-9]+(-[a-z0-9]+)*");
    private static final Pattern LEVEL = Pattern.compile("[ABC][12]");
    private static final Pattern LANGUAGE = Pattern.compile("[a-z]{2}");
    static final int REF_MAX = 80;
    static final int TEXT_MAX = 1000;
    static final int REPLY_MAX = 2000;
    static final int TITLE_MAX = 160;

    /** Avis libres (app, feature) : 5 par compte et par jour de Paris. */
    static final int PER_DAY = 5;
    /** Écritures de notes : 100 par compte et par jour de Paris. */
    static final int RATINGS_PER_DAY = 100;
    static final int LIST_LIMIT = ReportRules.LIST_LIMIT;
    static final int MY_RATINGS_LIMIT = 2000;
    static final int MY_ITEMS_LIMIT = 200;

    /** Invitations : 1 par 20 h, 3 par 7 jours, pause de 30 jours après 3 sans réponse, un exercice par 7 jours. */
    static final Duration PROMPT_GAP = Duration.ofHours(20);
    static final Duration PROMPT_WEEK = Duration.ofDays(7);
    static final int PROMPTS_PER_WEEK = 3;
    static final int FATIGUE_STREAK = 3;
    static final Duration FATIGUE_PAUSE = Duration.ofDays(30);
    static final Duration EXERCISE_GAP = Duration.ofDays(7);
    /** Une note donnée dans les 24 h d'une invitation à noter ce contenu y répond (source prompt). */
    static final Duration PROMPT_ANSWER_WINDOW = Duration.ofHours(24);
    /** Note de recommandation : première invitation après N jours (réglage), puis tous les 90 jours ; 80 jours de calme. */
    static final int NPS_FIRST_DAYS = 14;
    static final Duration NPS_EVERY = Duration.ofDays(90);
    static final Duration NPS_QUIET = Duration.ofDays(80);

    /** Contenu en alerte : moyenne strictement inférieure à 3 sur 5 avec au moins 5 notes. */
    static final double LOW_BELOW = 3.0;
    static final int LOW_MIN_COUNT = 5;

    static final int KPI_DEFAULT_DAYS = 90;

    static final String ANSWERED = "feedback_answered";
    static final String HANDLED_NOTICE = "feedback_handled";
    static final String ANSWERED_TITLE = "L’équipe LinguaKarl a répondu à votre avis";
    static final String HANDLED_TITLE = "Vous avez dit, nous avons fait";
    static final String HANDLED_BODY = "Votre avis a été pris en compte. Merci de nous aider à améliorer LinguaKarl.";
    /** Boîte de réception de l'administration (cloche). */
    static final String BOX_LINK = "/espace/avis?onglet=boite";

    private FeedbackRules() {}

    // --- Accès ------------------------------------------------------------------------------------------------------

    static boolean isAdmin(String role) {
        return ExchangeRules.ADMIN.equals(role);
    }

    /** Lecture, réponse et traitement des avis : tout administrateur (403 sinon), sans droit délégable. */
    static void requireAdmin(String role) {
        if (!isAdmin(role)) throw HttpError.forbidden("Les avis et les notes sont réservés à l’administration.");
    }

    /** Rôle de l'auteur d'un avis ou d'une note : rôle connu d'Identités (403 sinon). */
    static String authorRole(String role) {
        if (role == null || !ROLES.contains(role)) throw HttpError.forbidden("Votre compte ne peut pas donner d’avis.");
        return role;
    }

    /** Profil des rubriques d'un rôle : learner, teacher, follower ; admin pour l'équipe et l'administration. */
    static String profile(String role) {
        if (role == null) return null;
        return switch (role) {
            case "learner", "teacher", "follower" -> role;
            case "staff", "admin" -> "admin";
            default -> null;
        };
    }

    /** Rubrique de son profil ou commune. */
    static boolean areaAllowed(String role, String area) {
        String profile = profile(role);
        return profile != null && area != null && (area.startsWith(profile + ".") || area.startsWith("common."));
    }

    /**
     * Ce qu'un compte note : élève (module, cours, exercice, examen, rubrique de son profil ou commune), professeur (cours,
     * rubrique), suiveur, équipe et administration (rubrique) ; rien pour un rôle inconnu.
     */
    static boolean canRate(String role, String targetKind, String targetRef) {
        if (role == null || targetKind == null) return false;
        boolean feature = FEATURE.equals(targetKind);
        return switch (role) {
            case "learner" -> feature ? areaAllowed(role, targetRef)
                    : Set.of(MODULE, COURSE, EXERCISE, EXAM).contains(targetKind);
            case "teacher" -> feature ? areaAllowed(role, targetRef) : COURSE.equals(targetKind);
            case "follower", "staff", "admin" -> feature && areaAllowed(role, targetRef);
            default -> false;
        };
    }

    static void requireRate(String role, String targetKind, String targetRef) {
        if (!canRate(role, targetKind, targetRef)) throw HttpError.forbidden("Vous ne pouvez pas noter ce contenu.");
    }

    /** Note de recommandation : élève, professeur, suiveur (403 sinon). */
    static void requireNps(String role) {
        if (!NPS_ROLES.contains(role)) {
            throw HttpError.forbidden("La note de recommandation est réservée aux élèves, aux professeurs et aux suiveurs.");
        }
    }

    // --- Avis -------------------------------------------------------------------------------------------------------

    /** Genre d'un avis envoyé par POST /feedback : app ou feature (400 sinon). */
    static String requestKind(String value) {
        if (!APP.equals(value) && !FEATURE.equals(value)) {
            throw HttpError.badRequest("Type d’avis inconnu : app (LinguaKarl en général) ou feature (une fonctionnalité).");
        }
        return value;
    }

    /** Rubrique d'un avis sur une fonctionnalité : obligatoire, « <profil>.<rubrique> » (400 sinon). */
    static String area(String value) {
        if (value == null || value.isBlank()) throw HttpError.badRequest("Choisissez la fonctionnalité concernée.");
        if (value.length() > REF_MAX || !AREA.matcher(value).matches()) {
            throw HttpError.badRequest("Fonctionnalité inconnue : indiquez « <profil>.<rubrique> ».");
        }
        return value;
    }

    /** Rubrique de son profil ou commune (403 sinon). */
    static void checkArea(String role, String area) {
        if (!areaAllowed(role, area)) throw HttpError.forbidden("Cette fonctionnalité ne fait pas partie de votre espace.");
    }

    /**
     * Rubrique d'un avis : exigée pour feature, contrôlée selon le profil de l'auteur ; ignorée pour un avis sur LinguaKarl
     * en général (app).
     */
    static String areaFor(String kind, String role, String value) {
        if (!FEATURE.equals(kind)) return null;
        String area = area(value);
        checkArea(role, area);
        return area;
    }

    /** Texte d'un avis : 1 à 1 000 caractères, sans caractère de contrôle (hors saut de ligne et tabulation). */
    static String text(String value) {
        return checked(value, TEXT_MAX, "Écrivez votre avis (1 000 caractères au plus).");
    }

    /** Écran de l'avis : modèle de route sans identifiant, facultatif (règle des signalements). */
    static String screen(String value) {
        return ReportRules.screen(value, false);
    }

    /** Commentaire facultatif d'une note ou de la recommandation : null s'il est vide, 1 000 caractères au plus. */
    static String comment(String value) {
        if (value == null || value.isBlank()) return null;
        return checked(value, TEXT_MAX, "Votre commentaire compte 1 000 caractères au plus.");
    }

    /** Réponse de l'administration : 1 à 2 000 caractères. */
    static String replyText(String value) {
        return checked(value, REPLY_MAX, "Écrivez votre réponse (2 000 caractères au plus).");
    }

    /** Note facultative de « traité » : null si vide, 2 000 caractères au plus. */
    static String handleText(String value) {
        if (value == null || value.isBlank()) return null;
        return checked(value, REPLY_MAX, "Votre message compte 2 000 caractères au plus.");
    }

    private static String checked(String raw, int max, String message) {
        String text = raw == null ? "" : raw.strip();
        if (text.isEmpty() || text.codePointCount(0, text.length()) > max
                || text.codePoints().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\t')) {
            throw HttpError.badRequest(message);
        }
        return text;
    }

    // --- Notes ------------------------------------------------------------------------------------------------------

    /** Contenu noté : module, course, exercise, exam ou feature (400 sinon). */
    static String targetKind(String value) {
        if (value == null || !TARGET_KINDS.contains(value)) {
            throw HttpError.badRequest("Contenu à noter inconnu : module, cours, exercice, examen ou fonctionnalité.");
        }
        return value;
    }

    /**
     * Identifiant du contenu noté : rubrique pour une fonctionnalité, passage-…, blanc-… ou entrainement-… pour un
     * examen, identifiant à tirets isolés ailleurs ; 80 caractères au plus (400 sinon).
     */
    static String targetRef(String targetKind, String value) {
        if (value == null || value.isBlank()) throw HttpError.badRequest("Indiquez le contenu concerné.");
        if (FEATURE.equals(targetKind)) {
            if (value.length() > REF_MAX || !AREA.matcher(value).matches()) {
                throw HttpError.badRequest("Fonctionnalité inconnue : indiquez « <profil>.<rubrique> ».");
            }
        } else if (EXAM.equals(targetKind)) {
            if (value.length() > REF_MAX || !EXAM_REF.matcher(value).matches()) {
                throw HttpError.badRequest("Examen inconnu : passage-<niveau>-final, passage-<niveau>-midterm, blanc-<sujet>"
                        + " ou entrainement-<niveau>.");
            }
        } else if (value.length() > REF_MAX || !SLUG.matcher(value).matches()) {
            throw HttpError.badRequest("Identifiant du contenu invalide.");
        }
        return value;
    }

    /** Note de 1 à 5 (400 sinon). */
    static int rating(Integer value) {
        if (value == null || value < 1 || value > 5) throw HttpError.badRequest("Choisissez une note de 1 à 5.");
        return value;
    }

    /**
     * Motifs rapides : pour une note de 3 ou moins seulement, connus et sans doublon ; rendus dans l'ordre du contrat
     * (vide si absents).
     */
    static List<String> reasons(List<String> values, int rating) {
        if (values == null || values.isEmpty()) return List.of();
        if (rating > 3) throw HttpError.badRequest("Les motifs accompagnent une note de 3 ou moins.");
        if (values.size() > REASONS.size() || values.stream().anyMatch(value -> value == null || !REASONS.contains(value))) {
            throw HttpError.badRequest("Motif inconnu : too_hard, unclear, bug, audio, too_long ou too_easy.");
        }
        if (values.stream().distinct().count() != values.size()) {
            throw HttpError.badRequest("Chaque motif ne se donne qu’une fois.");
        }
        return REASONS.stream().filter(values::contains).toList();
    }

    /** Titre du contenu noté, gardé tel quel : 1 à 160 caractères. */
    static String title(String value) {
        return checked(value, TITLE_MAX, "Indiquez le titre du contenu noté (160 caractères au plus).");
    }

    static String levelCode(String value) {
        return optional(value, LEVEL, "Niveau invalide : A1 à C2.");
    }

    static String languageId(String value) {
        return optional(value, LANGUAGE, "Langue invalide : code ISO 639-1 (deux lettres).");
    }

    static UUID trackVersionId(String value) {
        return value == null || value.isBlank() ? null : ExchangeRules.uuid(value, "Version de parcours invalide.");
    }

    private static String optional(String value, Pattern pattern, String message) {
        if (value == null || value.isBlank()) return null;
        if (!pattern.matcher(value).matches()) throw HttpError.badRequest(message);
        return value;
    }

    /**
     * Note à enregistrer, contrôlée dans l'ordre : contenu (400), droit de noter (403), puis la requête (400). Le
     * commentaire vide vaut null (il ne supprime rien).
     */
    static FeedbackStore.NewRating newRating(UUID raterId, String role, boolean testAccount, String targetKindValue,
                                             String targetRefValue, String title, String levelCode, String languageId,
                                             String trackVersionId, Integer rating, List<String> reasons, String comment) {
        String targetKind = targetKind(targetKindValue);
        String targetRef = targetRef(targetKind, targetRefValue);
        requireRate(role, targetKind, targetRef);
        int value = rating(rating);
        return new FeedbackStore.NewRating(raterId, role, testAccount, targetKind, targetRef, title(title),
                levelCode(levelCode), languageId(languageId), trackVersionId(trackVersionId), value, reasons(reasons, value),
                comment(comment));
    }

    /** Note de recommandation de 0 à 10 (400 sinon). */
    static int npsScore(Integer value) {
        if (value == null || value < 0 || value > 10) throw HttpError.badRequest("Choisissez une note de 0 à 10.");
        return value;
    }

    // --- Filtres de l'administration ---------------------------------------------------------------------------------

    static String statusFilter(String value) {
        if (value == null || value.isBlank()) return null;
        if (!STATUSES.contains(value)) throw HttpError.badRequest("État inconnu : new (à traiter) ou handled (traité).");
        return value;
    }

    static String kindFilter(String value) {
        if (value == null || value.isBlank()) return null;
        if (!KINDS.contains(value)) throw HttpError.badRequest("Type d’avis inconnu : app, feature, rating ou nps.");
        return value;
    }

    static String roleFilter(String value) {
        if (value == null || value.isBlank()) return null;
        if (!ROLES.contains(value)) throw HttpError.badRequest("Rôle inconnu : learner, teacher, follower, staff ou admin.");
        return value;
    }

    static String areaFilter(String value) {
        return value == null || value.isBlank() ? null : area(value);
    }

    static String targetKindFilter(String value) {
        return value == null || value.isBlank() ? null : targetKind(value);
    }

    static String levelFilter(String value) {
        return levelCode(value);
    }

    /** Période des indicateurs : 90 derniers jours par défaut (jusqu'à aujourd'hui), deux ans au plus (400 sinon). */
    static LocalDate[] period(String from, String to, LocalDate today) {
        LocalDate end = date(to, today);
        LocalDate start = date(from, end.minusDays(KPI_DEFAULT_DAYS - 1));
        if (start.isAfter(end) || start.isBefore(end.minusYears(2))) {
            throw HttpError.badRequest("Choisissez une période de deux ans au plus.");
        }
        return new LocalDate[] {start, end};
    }

    private static LocalDate date(String value, LocalDate fallback) {
        if (value == null || value.isBlank()) return fallback;
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException error) {
            throw HttpError.badRequest("Date invalide : utilisez le format AAAA-MM-JJ.");
        }
    }

    // --- Invitations à noter -----------------------------------------------------------------------------------------

    /** Invitation demandée : un contenu noté ou la note de recommandation (nps) ; 400 sinon. */
    static String promptKind(String value) {
        if (NPS.equals(value)) return NPS;
        if (value == null || !TARGET_KINDS.contains(value)) {
            throw HttpError.badRequest("Invitation inconnue : module, cours, exercice, examen, fonctionnalité ou nps.");
        }
        return value;
    }

    /** Clé d'une invitation à noter un contenu : « <genre>:<contenu> ». */
    static String promptKey(String targetKind, String targetRef) {
        return targetKind + ":" + targetRef;
    }

    /** Clé d'une invitation à la note de recommandation : « nps:<jour de Paris> ». */
    static String npsKey(OffsetDateTime now) {
        return "nps:" + parisDay(now);
    }

    static LocalDate parisDay(OffsetDateTime instant) {
        return instant.atZoneSameInstant(ExchangeRules.PILOT_ZONE).toLocalDate();
    }

    /** Invitation déjà montrée au compte : clé, moment et réponse (note donnée dans les 24 h). */
    record Shown(String key, OffsetDateTime shownAt, OffsetDateTime answeredAt) {
        boolean answered() {
            return answeredAt != null;
        }

        String kind() {
            int colon = key.indexOf(':');
            return colon < 0 ? key : key.substring(0, colon);
        }
    }

    /**
     * Inviter maintenant à noter ce contenu ? Jamais pour un compte qui ne peut pas le noter, jamais un cours (bouton
     * « Noter ce cours » seulement), jamais un contenu déjà noté ni une invitation déjà montrée ; au plus une invitation
     * par 20 h (examens compris) ; hors examens : 3 par 7 jours et pause de 30 jours après 3 invitations de suite sans
     * réponse ; un exercice au plus par 7 jours.
     */
    static boolean decide(List<Shown> history, String targetKind, String targetRef, String role, boolean alreadyRated,
                          OffsetDateTime now) {
        if (!canRate(role, targetKind, targetRef)) return false;
        if (COURSE.equals(targetKind) || alreadyRated) return false;
        String key = promptKey(targetKind, targetRef);
        if (history.stream().anyMatch(shown -> shown.key().equals(key))) return false;
        if (history.stream().anyMatch(shown -> shown.shownAt().isAfter(now.minus(PROMPT_GAP)))) return false;
        if (!EXAM.equals(targetKind)) {
            long week = history.stream().filter(shown -> shown.shownAt().isAfter(now.minus(PROMPT_WEEK))).count();
            if (week >= PROMPTS_PER_WEEK || paused(history, now)) return false;
        }
        return !EXERCISE.equals(targetKind) || history.stream().noneMatch(shown -> EXERCISE.equals(shown.kind())
                && shown.shownAt().isAfter(now.minus(EXERCISE_GAP)));
    }

    /** Pause de 30 jours : les 3 dernières invitations sont restées sans réponse, la plus récente il y a moins de 30 jours. */
    static boolean paused(List<Shown> history, OffsetDateTime now) {
        List<Shown> latest = history.stream().sorted(Comparator.comparing(Shown::shownAt).reversed())
                .limit(FATIGUE_STREAK).toList();
        return latest.size() == FATIGUE_STREAK && latest.stream().noneMatch(Shown::answered)
                && now.isBefore(latest.get(0).shownAt().plus(FATIGUE_PAUSE));
    }

    /**
     * Poser maintenant « Recommanderiez-vous LinguaKarl ? » ? Élève, professeur et suiveur seulement, une fois la date
     * prévue atteinte (première visite plus N jours, puis 90 jours après chaque invitation), jamais si une réponse date de
     * moins de 80 jours, jamais un jour de Paris où une autre invitation a été montrée.
     */
    static boolean decideNps(List<Shown> history, String role, OffsetDateTime nextAt, OffsetDateTime lastAnswered,
                             OffsetDateTime now) {
        if (role == null || !NPS_ROLES.contains(role)) return false;
        if (lastAnswered != null && lastAnswered.isAfter(now.minus(NPS_QUIET))) return false;
        if (nextAt == null || now.isBefore(nextAt)) return false;
        LocalDate today = parisDay(now);
        return history.stream().noneMatch(shown -> parisDay(shown.shownAt()).equals(today));
    }

    // --- Contenus en alerte, avis à l'auteur -------------------------------------------------------------------------

    /** Contenu en alerte : au moins 5 notes et une moyenne strictement inférieure à 3. */
    static boolean lowRated(int count, double average) {
        return count >= LOW_MIN_COUNT && average < LOW_BELOW;
    }

    /** Lien d'un avis à l'auteur : « Mes retours », l'avis ouvert. */
    static String link(UUID feedbackId) {
        return "/espace/mes-retours?retour=" + feedbackId;
    }

    /** Corps de « Vous avez dit, nous avons fait » : la note de l'administration, sinon un remerciement. */
    static String handledBody(String text) {
        return text == null || text.isBlank() ? HANDLED_BODY : ExchangeRules.preview(text);
    }

    /** Traiter : avis encore à traiter (409 sinon). */
    static void requireNew(String status) {
        if (!NEW.equals(status)) throw HttpError.conflict("Cet avis est déjà traité.");
    }

    /** Remettre à traiter : avis traité (409 sinon). */
    static void requireHandled(String status) {
        if (!HANDLED.equals(status)) throw HttpError.conflict("Cet avis est déjà à traiter.");
    }
}
