package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles des signalements (EVO-048), sans accès à la base ni aux services : catégories, cibles, contextes, textes,
 * contexte technique, débits, qui traite quoi (Q7) et transitions d'état.
 *
 * <p>Qui traite (Q7) : l'administration traite tout et seule modère les messages ; un compte titulaire de la permission
 * Catalogue traite les signalements de contenu et de support (son, image) portant sur une activité, hors examen. Un
 * signalement fait pendant un examen n'est servi qu'à l'administration (aucune fuite d'un sujet). Un signalement n'est
 * jamais visible d'un autre utilisateur que son auteur et l'équipe qui le traite.
 *
 * <p>Retours des testeurs (EVO-058) : la cible {@code feature} (fonctionnalité du catalogue des testeurs) est réservée
 * aux testeurs, porte un bogue (« ne marche pas ») ou une idée ({@code idea}, cette cible seulement), hors du débit des
 * signalements (100 par jour, 3 ouverts par fonctionnalité) ; elle est traitée par l'administration seule, hors de la
 * file « Signalements » et de « Mes signalements » (servis par le filtre {@code target=feature}).
 */
final class ReportRules {
    static final List<String> CATEGORIES = List.of("bug", "content", "media", "inappropriate", "other", "idea");
    /** peer_message, wall_post (EVO-100) : message entre élèves, publication du fil d'une école (administration seule). */
    static final List<String> TARGET_KINDS = List.of("activity", "message", "question_message", "screen", "feature",
            "peer_message", "wall_post", "group_message");
    static final List<String> STATUSES = List.of("new", "in_progress", "resolved", "rejected");
    /** Résolutions choisies par l'équipe ; « moderated » est posée par le masquage du message. */
    static final List<String> RESOLUTIONS = List.of("fixed", "duplicate", "not_reproducible", "not_an_issue", "other");
    static final String MODERATED = "moderated";

    static final String ACTIVITY = "activity";
    static final String MESSAGE = "message";
    static final String QUESTION_MESSAGE = "question_message";
    static final String SCREEN = "screen";
    /** Fonctionnalité du catalogue des testeurs (EVO-058). */
    static final String FEATURE = "feature";
    /** Message entre deux élèves d'une école (EVO-100) : l'administration le lit alors en entier. */
    static final String PEER_MESSAGE = "peer_message";
    /** Publication du fil d'une école (EVO-100). */
    static final String WALL_POST = "wall_post";
    /** Message d'un groupe de discussion (EVO-129) : l'administration le lit alors en entier. */
    static final String GROUP_MESSAGE = "group_message";
    /** Écran des groupes : l'onglet « Groupes » des conversations (EVO-145). */
    static final String GROUPS_LINK = "/espace/messages?onglet=groupes";
    static final String BUG = "bug";
    /** Proposition d'amélioration d'un testeur : cible feature seulement. */
    static final String IDEA = "idea";
    static final String NEW = "new";
    static final String IN_PROGRESS = "in_progress";
    static final String RESOLVED = "resolved";
    static final String REJECTED = "rejected";

    /** Contextes d'une activité ; sans version de parcours, seuls le Ciné-club et l'examen (aucune activité de parcours). */
    static final Set<String> ACTIVITY_CONTEXTS = Set.of("session", "library", "practice", "cine", ExchangeRules.EXAM);
    static final Set<String> UNVERIFIED_CONTEXTS = Set.of("cine", ExchangeRules.EXAM);
    static final Set<String> SCREEN_CONTEXTS = Set.of(SCREEN, ExchangeRules.EXAM);
    /** Catégories traitées par la permission Catalogue : erreur de contenu, son ou image défectueux. */
    static final Set<String> CATALOGUE_CATEGORIES = Set.of("content", "media");

    /** Même règle que {@link #catalogueScope} pour les requêtes (alias r de tracking.reports). */
    static final String CATALOGUE_SCOPE_SQL =
            "(r.target_kind = 'activity' and r.category in ('content', 'media') and coalesce(r.context, '') <> 'exam')";

    static final int TEXT_MAX = 1000;
    static final int REPLY_MAX = 2000;
    static final int EXCERPT_MAX = ExchangeRules.EXCERPT_MAX;
    /** Débits : 10 signalements par compte et par jour du pilote (Paris) ; 3 ouverts au plus sur un même élément. */
    static final int PER_DAY = 10;
    static final int OPEN_PER_ELEMENT = 3;
    static final int LIST_LIMIT = 200;
    /** Retours des testeurs : hors des 10 signalements du jour, 100 par testeur et par jour, 3 ouverts par fonctionnalité. */
    static final int FEATURE_PER_DAY = 100;
    static final int OPEN_PER_FEATURE = 3;

    static final String DELETED_ACCOUNT = "Compte supprimé";

    /** Modèle de route (« /espace/seance/:id ») : jamais d'identifiant, de requête ni de fragment. */
    private static final Pattern SCREEN_PATTERN = Pattern.compile("/[A-Za-z0-9/:._-]{0,119}");
    private static final Pattern UUID_LIKE = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}");
    private static final Pattern LONG_NUMBER = Pattern.compile("[0-9]{6,}");
    private static final Pattern APP = Pattern.compile("[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}");
    private static final Pattern VIEWPORT = Pattern.compile("[1-9][0-9]{1,4}x[1-9][0-9]{1,4}");
    /** Nom et version courts (« Chrome 131 », « Android 15 ») : une chaîne User-Agent complète est refusée. */
    private static final Pattern SHORT_NAME = Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{N} ._()-]{0,39}");
    private static final int LAST_ERROR_MAX = 300;
    /** Fonctionnalité du catalogue des testeurs : « <profil>.<rubrique>.<fonction> », 120 caractères au plus. */
    static final Pattern FEATURE_ID =
            Pattern.compile("(learner|teacher|follower|admin|common)(\\.[a-z0-9]+(-[a-z0-9]+)*){2}");
    static final int FEATURE_ID_MAX = 120;

    private ReportRules() {}

    /** Lecteur d'un signalement : identifiant, rôle chez Identités et permission Catalogue. */
    record Viewer(UUID id, String role, boolean catalogue) {
        boolean admin() {
            return ExchangeRules.ADMIN.equals(role);
        }

        boolean learner() {
            return ExchangeRules.LEARNER.equals(role);
        }

        /** Personnel (liste positive) : ni l'élève, ni le suiveur, ni un rôle inconnu. */
        boolean staff() {
            return ExchangeRules.STAFF_ROLES.contains(role);
        }

        /** Traite au moins une partie de la file : administration ou permission Catalogue (personnel seulement). */
        boolean handler() {
            return admin() || catalogue && staff();
        }
    }

    // --- Saisie ---------------------------------------------------------------------------------------------------

    /**
     * Ce qu'un compte peut signaler : un suiveur (EVO-022) ne signale qu'un message de ses fils ou un écran (et, s'il est
     * testeur, une fonctionnalité), jamais une activité ni une réponse à une question (403).
     */
    static void checkReporter(String role, String targetKind) {
        // Fil d'école et messages entre élèves (EVO-100) : jamais un suiveur (refusé ci-dessous).
        if (ExchangeRules.FOLLOWER.equals(role) && !MESSAGE.equals(targetKind) && !SCREEN.equals(targetKind)
                && !FEATURE.equals(targetKind)) {
            throw HttpError.forbidden("Un suiveur signale un message de ses échanges ou un écran.");
        }
    }

    /** Retour sur une fonctionnalité (EVO-058) : testeurs seulement, comptes de test compris (403 sinon). */
    static void checkTester(boolean tester, String targetKind) {
        if (FEATURE.equals(targetKind) && !tester) {
            throw HttpError.forbidden("Les retours sur les fonctionnalités sont réservés aux testeurs.");
        }
    }

    /** Idée d'amélioration : sur une fonctionnalité seulement (400 sinon). */
    static void checkCategory(String category, String targetKind) {
        if (IDEA.equals(category) && !FEATURE.equals(targetKind)) {
            throw HttpError.badRequest("Une idée d’amélioration porte sur une fonctionnalité testée.");
        }
    }

    static String category(String value) {
        if (value == null || !CATEGORIES.contains(value)) {
            throw HttpError.badRequest("Catégorie inconnue : bogue, erreur dans le contenu, son ou image défectueux,"
                    + " contenu inapproprié, autre ou idée d’amélioration.");
        }
        return value;
    }

    static String targetKind(String value) {
        if (value == null || !TARGET_KINDS.contains(value)) {
            throw HttpError.badRequest("Élément signalé inconnu : activité, message, réponse à une question, écran ou"
                    + " fonctionnalité.");
        }
        return value;
    }

    /** Fonctionnalité du catalogue des testeurs (« learner.seances.demarrer ») : 400 si absente ou mal formée. */
    static String featureId(String value) {
        if (value == null || value.length() > FEATURE_ID_MAX || !FEATURE_ID.matcher(value).matches()) {
            throw HttpError.badRequest("Fonctionnalité inconnue : indiquez « <profil>.<rubrique>.<fonction> ».");
        }
        return value;
    }

    /** Contexte d'une activité signalée : séance, bibliothèque, exercices, Ciné-club ou examen (obligatoire). */
    static String activityContext(String value) {
        if (value == null || !ACTIVITY_CONTEXTS.contains(value)) {
            throw HttpError.badRequest("Contexte inconnu : séance, bibliothèque, exercices, Ciné-club ou examen.");
        }
        return value;
    }

    /** Contexte d'un écran signalé : écran (par défaut) ou examen. */
    static String screenContext(String value) {
        if (value == null || value.isBlank()) return SCREEN;
        if (!SCREEN_CONTEXTS.contains(value)) throw HttpError.badRequest("Contexte d’écran inconnu : écran ou examen.");
        return value;
    }

    /**
     * Écran signalé : modèle de route de l'interface, sans identifiant (« /espace/seance/:id »), 120 caractères au plus.
     * Null s'il est absent et facultatif ; 400 s'il porte un identifiant (UUID, long nombre), une requête ou un fragment.
     */
    static String screen(String value, boolean required) {
        if (value == null || value.isBlank()) {
            if (required) throw HttpError.badRequest("Indiquez l’écran concerné.");
            return null;
        }
        if (!SCREEN_PATTERN.matcher(value).matches() || UUID_LIKE.matcher(value).find()
                || LONG_NUMBER.matcher(value).find()) {
            throw HttpError.badRequest("Écran invalide : indiquez le modèle de la route, sans identifiant (ex. /espace/seance/:id).");
        }
        return value;
    }

    /** Identifiant d'activité sans version de parcours (séquence du Ciné-club, partie d'un examen) : 120 caractères. */
    static String looseActivityId(String value, boolean required) {
        if (value == null || value.isBlank()) {
            if (required) throw HttpError.badRequest("Indiquez l’activité concernée.");
            return null;
        }
        if (value.length() > 120 || !ExchangeRules.ACTIVITY_ID.matcher(value).matches()) {
            throw HttpError.badRequest("Identifiant d’activité invalide.");
        }
        return value;
    }

    /**
     * Élément cité sans contenu de parcours à vérifier (Ciné-club, partie d'un examen) : forme contrôlée, extrait du
     * signaleur réduit à 300 caractères ; l'empreinte d'un bloc est calculée ici comme pour les questions.
     */
    static ExchangeRules.Anchor unverifiedAnchor(String kind, String ref, Integer index, String excerpt) {
        String anchorKind = kind == null || kind.isBlank() ? ACTIVITY : kind;
        if (!ExchangeRules.ANCHOR_KINDS.contains(anchorKind)) {
            throw HttpError.badRequest("Élément cité inconnu : activité, bloc, question ou support.");
        }
        if (index != null && (index < 0 || index > 500)) throw HttpError.badRequest("Position de l’élément invalide.");
        String quoted = excerpt(excerpt);
        return switch (anchorKind) {
            case "question" -> {
                if (ref == null || !ExchangeRules.QUESTION_REF.matcher(ref).matches()) {
                    throw HttpError.badRequest("Question citée invalide.");
                }
                yield new ExchangeRules.Anchor(anchorKind, ref, index, quoted);
            }
            case "media" -> {
                if (ref == null || !ExchangeRules.ASSET_REF.matcher(ref).matches()) {
                    throw HttpError.badRequest("Support cité invalide.");
                }
                yield new ExchangeRules.Anchor(anchorKind, ref, index, quoted);
            }
            case "block" -> {
                if (quoted.isEmpty()) throw HttpError.badRequest("Citez le passage concerné.");
                if (index == null) throw HttpError.badRequest("Indiquez la position du bloc cité.");
                yield new ExchangeRules.Anchor(anchorKind, ExchangeRules.blockRef(quoted), index, quoted);
            }
            default -> new ExchangeRules.Anchor(ACTIVITY, null, null, quoted);
        };
    }

    /** Extrait saisi par l'interface : sans caractère de contrôle (hors saut de ligne), 300 caractères au plus. */
    static String excerpt(String value) {
        if (value == null) return "";
        StringBuilder clean = new StringBuilder();
        value.strip().codePoints().filter(c -> !Character.isISOControl(c) || c == '\n').forEach(clean::appendCodePoint);
        return ExchangeRules.clip(clean.toString(), EXCERPT_MAX);
    }

    /** Description du problème : 1 à 1 000 caractères. */
    static String text(String value) {
        return ExchangeRules.text(value, TEXT_MAX, "Le signalement");
    }

    /** Réponse ou note de l'équipe : 1 à 2 000 caractères. */
    static String reply(String value, String what) {
        return ExchangeRules.text(value, REPLY_MAX, what);
    }

    /** Texte facultatif d'une clôture (null si vide), 2 000 caractères au plus. */
    static String optionalText(String value) {
        if (value == null || value.isBlank()) return null;
        return ExchangeRules.text(value, REPLY_MAX, "Le message");
    }

    /**
     * Contexte technique joint par l'interface, contrôlé ici : { app, viewport, browser, os, online, lastError } ;
     * clés inconnues et valeurs mal formées écartées (jamais de chaîne User-Agent complète ni d'adresse IP).
     */
    static ObjectNode technical(JsonNode input) {
        ObjectNode technical = JsonNodeFactory.instance.objectNode();
        if (input == null || !input.isObject()) return technical;
        keep(technical, input, "app", APP);
        keep(technical, input, "viewport", VIEWPORT);
        keep(technical, input, "browser", SHORT_NAME);
        keep(technical, input, "os", SHORT_NAME);
        if (input.path("online").isBoolean()) technical.put("online", input.path("online").booleanValue());
        if (input.path("lastError").isTextual()) {
            String error = excerpt(input.path("lastError").asText()).replace('\n', ' ');
            if (!error.isBlank()) technical.put("lastError", ExchangeRules.clip(error, LAST_ERROR_MAX));
        }
        return technical;
    }

    private static void keep(ObjectNode target, JsonNode input, String field, Pattern pattern) {
        JsonNode value = input.path(field);
        if (value.isTextual() && pattern.matcher(value.asText().strip()).matches()) target.put(field, value.asText().strip());
    }

    /** Résolution choisie par l'équipe (400 sinon) ; « doublon » exige le signalement d'origine, distinct. */
    static String resolution(String value) {
        if (value == null || !RESOLUTIONS.contains(value)) {
            throw HttpError.badRequest("Résolution inconnue : corrigé, doublon, non reproductible, pas un problème ou autre.");
        }
        return value;
    }

    static void checkDuplicate(String resolution, UUID duplicateOf, UUID reportId) {
        boolean duplicate = "duplicate".equals(resolution);
        if (duplicate && duplicateOf == null) throw HttpError.badRequest("Indiquez le signalement d’origine du doublon.");
        if (!duplicate && duplicateOf != null) throw HttpError.badRequest("Le signalement d’origine ne vaut que pour un doublon.");
        if (duplicate && duplicateOf.equals(reportId)) throw HttpError.badRequest("Un signalement ne peut pas être son propre doublon.");
    }

    static String scope(String value, Viewer viewer) {
        String scope = value == null || value.isBlank() ? "mine" : value;
        if (!"mine".equals(scope) && !"queue".equals(scope)) {
            throw HttpError.badRequest("Portée inconnue : mine (mes signalements) ou queue (file de l’équipe).");
        }
        if ("queue".equals(scope) && !viewer.handler()) {
            throw HttpError.forbidden("La file des signalements est réservée à l’équipe qui les traite.");
        }
        return scope;
    }

    static String statusFilter(String value) {
        if (value == null || value.isBlank()) return null;
        if (!STATUSES.contains(value)) throw HttpError.badRequest("État inconnu : new, in_progress, resolved ou rejected.");
        return value;
    }

    static String categoryFilter(String value) {
        return value == null || value.isBlank() ? null : category(value);
    }

    /**
     * Filtre de cible (EVO-058) : {@code feature} sert les retours des testeurs seulement (file : administration ; les
     * siens : testeurs ; 403 sinon) ; sans filtre, « Mes signalements » et la file les excluent.
     */
    static boolean featureFilter(String value, String scope, Viewer viewer, boolean tester) {
        if (value == null || value.isBlank()) return false;
        if (!FEATURE.equals(value)) throw HttpError.badRequest("Cible inconnue : feature (retours des testeurs).");
        if ("queue".equals(scope) && !viewer.admin()) {
            throw HttpError.forbidden("Les retours des testeurs sont traités par l’administration.");
        }
        if (!"queue".equals(scope) && !tester) {
            throw HttpError.forbidden("Les retours sur les fonctionnalités sont réservés aux testeurs.");
        }
        return true;
    }

    // --- Qui traite -----------------------------------------------------------------------------------------------

    /** Signalement traité par la permission Catalogue : contenu ou support d'une activité, hors examen. */
    static boolean catalogueScope(String targetKind, String category, String context) {
        return ACTIVITY.equals(targetKind) && CATALOGUE_CATEGORIES.contains(category) && !ExchangeRules.EXAM.equals(context);
    }

    /** Retour d'un testeur (cible feature) : administration seule. */
    static boolean canHandle(Viewer viewer, String targetKind, String category, String context) {
        if (viewer.admin()) return true;
        if (FEATURE.equals(targetKind)) return false;
        return viewer.handler() && catalogueScope(targetKind, category, context);
    }

    /** Lecture d'un signalement : son auteur ou l'équipe qui le traite (les autres reçoivent 404). */
    static boolean canRead(Viewer viewer, UUID reporterId, String targetKind, String category, String context) {
        return viewer.id().equals(reporterId) || canHandle(viewer, targetKind, category, context);
    }

    // --- Transitions ----------------------------------------------------------------------------------------------

    static boolean open(String status) {
        return NEW.equals(status) || IN_PROGRESS.equals(status);
    }

    /** Prendre en charge, résoudre, rejeter : signalement encore ouvert (409 sinon). */
    static void requireOpen(String status) {
        if (!open(status)) throw HttpError.conflict("Ce signalement est clos : rouvrez-le d’abord.");
    }

    static void requireClosed(String status) {
        if (open(status)) throw HttpError.conflict("Ce signalement est encore ouvert.");
    }

    /**
     * Masquage : administration seule, signalement d'un message, d'une réponse à une question, d'un message entre
     * élèves ou d'une publication du fil d'une école.
     */
    static void checkHide(Viewer viewer, String targetKind) {
        if (!viewer.admin()) throw HttpError.forbidden("Seule l’administration modère les messages.");
        if (!messageKind(targetKind)) throw HttpError.conflict("Ce signalement ne porte pas sur un message.");
    }

    /** Cible masquable : un message (fil, question, entre élèves) ou une publication du fil d'une école. */
    static boolean messageKind(String targetKind) {
        return MESSAGE.equals(targetKind) || QUESTION_MESSAGE.equals(targetKind) || PEER_MESSAGE.equals(targetKind)
                || WALL_POST.equals(targetKind) || GROUP_MESSAGE.equals(targetKind);
    }

    // --- Avis au signaleur (catégorie « report ») ------------------------------------------------------------------

    /**
     * Messages entre élèves et fil de l'école (EVO-100), dans les conversations depuis EVO-145 : onglets « Personnes » et
     * « École » (anciens onglets de « Mon école », dont les adresses redirigent ici).
     */
    static final String PEERS_LINK = "/espace/messages?onglet=personnes";
    static final String WALL_LINK = "/espace/messages?onglet=ecole";

    static String link(UUID reportId) {
        return "/espace/signalements?report=" + reportId;
    }

    /** Lien d'un retour de testeur (EVO-058) : la fonctionnalité dans l'espace « Tests ». */
    static String featureLink(String featureId) {
        return "/espace/tests?fonction=" + featureId;
    }

    /** Lien d'un avis au signaleur : l'espace « Tests » pour un retour de testeur, sinon « Mes signalements ». */
    static String avisLink(UUID reportId, String targetKind, String featureId) {
        return FEATURE.equals(targetKind) && featureId != null ? featureLink(featureId) : link(reportId);
    }

    static String answeredTitle(long number) {
        return "L’équipe LinguaKlar a répondu à votre signalement n° " + number;
    }

    static String answeredTitle(long number, String targetKind) {
        return FEATURE.equals(targetKind) ? "Réponse de l’équipe à votre retour de test" : answeredTitle(number);
    }

    static String closedTitle(long number, boolean rejected) {
        return rejected ? "Votre signalement n° " + number + " a été clos" : "Votre signalement n° " + number + " est traité";
    }

    /** Clôture d'un retour de testeur : « Corrigé : à retester » si la résolution est « corrigé », sinon « clos ». */
    static String closedTitle(long number, boolean rejected, String targetKind, String resolution) {
        if (!FEATURE.equals(targetKind)) return closedTitle(number, rejected);
        return !rejected && "fixed".equals(resolution) ? "Corrigé : à retester" : "Retour de test clos";
    }

    /** Corps d'un avis de clôture d'un retour de testeur corrigé, sans message de l'équipe : l'invitation à retester. */
    static String closedBody(String resolution, Long duplicateNumber, String text, String targetKind) {
        if (FEATURE.equals(targetKind) && "fixed".equals(resolution) && (text == null || text.isBlank())) {
            return "La fonctionnalité est corrigée : testez-la de nouveau et donnez votre verdict.";
        }
        return closedBody(resolution, duplicateNumber, text);
    }

    /** Un retour « ne marche pas » clos comme corrigé remet le verdict du testeur à « à retester ». */
    static boolean retest(String targetKind, String category, String status, String resolution) {
        return FEATURE.equals(targetKind) && BUG.equals(category) && RESOLVED.equals(status) && "fixed".equals(resolution);
    }

    /** Corps d'un avis de clôture : le message de l'équipe s'il y en a un, sinon une phrase selon la résolution. */
    static String closedBody(String resolution, Long duplicateNumber, String text) {
        if (text != null && !text.isBlank()) return ExchangeRules.preview(text);
        if (resolution == null) return "L’équipe l’a examiné sans y donner suite. Merci de votre aide.";
        return switch (resolution) {
            case "fixed" -> "Le problème est corrigé. Merci de nous l’avoir signalé.";
            case "duplicate" -> duplicateNumber == null ? "Il rejoint un signalement déjà suivi par l’équipe."
                    : "Il rejoint le signalement n° " + duplicateNumber + ", déjà suivi par l’équipe.";
            case "not_reproducible" -> "L’équipe n’a pas pu reproduire le problème. Signalez-le de nouveau s’il se présente encore.";
            case "not_an_issue" -> "Après vérification, l’équipe n’a pas relevé de problème. Merci de votre vigilance.";
            case MODERATED -> "Le message signalé a été masqué par la modération. Merci de nous l’avoir signalé.";
            default -> "L’équipe a traité votre signalement. Merci de votre aide.";
        };
    }

    /** Texte de l'historique d'un masquage, visible du signaleur. */
    static final String MODERATED_TEXT = "Le message signalé a été masqué par la modération.";
}
