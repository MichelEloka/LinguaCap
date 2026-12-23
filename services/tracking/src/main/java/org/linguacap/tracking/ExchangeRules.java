package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles des échanges (EVO-011, EVO-012, EVO-013), sans accès à la base ni aux services : qui lit et écrit quel fil,
 * qui répond à une question, textes, débits, ancres d'une question et liens.
 *
 * <p>Messagerie encadrée (Q4) : élève ↔ professeur référent (canal {@code teacher}) ; élève autonome ↔ correcteur
 * désigné ({@code reviewer}) ; tout élève ↔ « L'équipe LinguaKlar » ({@code team}) ; jamais élève ↔ élève ni
 * professeur ↔ professeur. L'administration lit les autres fils sans y écrire. Un fil dont le canal est fermé (élève
 * devenu autonome, correcteur retiré) reste lisible par l'élève, sans écriture.
 *
 * <p>« L'équipe LinguaKlar » (EVO-144) : tout compte qui n'est pas administrateur (élève, mineur compris, professeur,
 * principal d'école, suiveur, personnel) a un fil {@code team}, partagé par toute l'administration ; le titulaire qui
 * n'est pas élève y écrit avec le rôle d'auteur {@code account}. Écrire au nom de l'équipe demande le droit
 * {@code messages.team} (« Écrire aux utilisateurs », supra et chef administrateurs d'office, délégable) ; sans lui,
 * l'administrateur lit ces fils sans y écrire et n'y participe pas (ni non-lus ni accusé de lecture). Un
 * administrateur n'a pas de fil de l'équipe : il en fait partie.
 *
 * <p>Questions (Q8) : le professeur référent répond aux questions de l'élève accompagné, le correcteur désigné à celles
 * de l'élève autonome, l'administration à celles de l'élève autonome sans correcteur ; l'administration les lit toutes.
 *
 * <p>Suiveur (EVO-018, Q1 = C) : le canal {@code follower} relie l'élève à chacun de ses suiveurs (un fil par paire élève
 * et suiveur). Le suiveur n'est jamais du personnel : il n'accède à aucun autre canal, à aucune question, à aucune
 * correction ; l'administration lit ses fils sans y écrire ; un lien terminé laisse le fil en lecture à l'élève seul.
 */
final class ExchangeRules {
    static final String TEACHER = "teacher";
    static final String REVIEWER = "reviewer";
    static final String TEAM = "team";
    static final String FOLLOWER = "follower";
    /** Canaux de l'équipe pédagogique (un fil par élève et par canal). */
    static final List<String> STAFF_CHANNELS = List.of(TEACHER, REVIEWER, TEAM);
    /** Tous les canaux reçus dans l'adresse ; follower : un fil par élève et par suiveur. */
    static final List<String> CHANNELS = List.of(TEACHER, REVIEWER, TEAM, FOLLOWER);

    static final String LEARNER = "learner";
    static final String ADMIN = "admin";
    /** Rôle d'auteur du titulaire d'un fil de l'équipe qui n'est pas élève (EVO-144). */
    static final String ACCOUNT = "account";
    /** Droit d'Identités « Écrire aux utilisateurs » (EVO-144), lu dans /v1/me (champ rights). */
    static final String TEAM_RIGHT = "messages.team";
    /** Rôles du personnel, liste positive : le suiveur, l'élève et tout rôle inconnu n'en font pas partie. */
    static final Set<String> STAFF_ROLES = Set.of(TEACHER, "staff", ADMIN);

    /** Message d'un fil : 2 000 caractères ; ancien encouragement (POST /tracking/messages) : 500. */
    static final int MESSAGE_MAX = 2000;
    static final int ENCOURAGEMENT_MAX = 500;
    /** Question de l'élève et relance : 1 000 caractères ; réponse du personnel : 2 000. */
    static final int QUESTION_MAX = 1000;
    static final int ANSWER_MAX = 2000;
    static final int PREVIEW = 140;
    static final int EXCERPT_MAX = 300;
    static final int TITLE_MAX = 160;

    /** Débits : 20 messages par auteur et par 10 minutes ; 30 questions par élève et par jour (Paris) ; 5 ouvertes par élément. */
    static final int MESSAGES_PER_WINDOW = 20;
    static final int MESSAGE_WINDOW_MINUTES = 10;
    static final int QUESTIONS_PER_DAY = 30;
    static final int OPEN_PER_ELEMENT = 5;

    static final String TEAM_NAME = "L’équipe LinguaKlar";
    /** Administrateur sans le droit messages.team dans un fil de l'équipe (EVO-144) : raison de la lecture seule. */
    static final String TEAM_READ_ONLY =
            "Vous lisez cette conversation sans y écrire : il faut le droit « Écrire aux utilisateurs ».";
    /** Compte qui n'est pas élève : seul son fil avec l'équipe existe (EVO-144). */
    static final String ACCOUNT_TEAM_ONLY = "Ce compte n’a qu’une conversation : celle avec l’équipe LinguaKlar.";
    /** Auteur du personnel dont le compte a été effacé (EVO-049) : son nom n'est plus connu de Suivi. */
    static final String FORMER_STAFF = "Ancien membre de l’équipe";
    /** Suiveur dont le compte a été effacé (EVO-049) : ses messages restent, sans son nom. */
    static final String FORMER_FOLLOWER = "Ancien suiveur";
    /** Texte servi à la place d'un message masqué par la modération (EVO-048), hors administration. */
    static final String HIDDEN_TEXT = "Message masqué par la modération.";
    /** Personne dont le compte a été effacé, dans les réactions et les groupes (EVO-129). */
    static final String FORMER_MEMBER = "Compte supprimé";
    /** Aperçu d'un message fait seulement de pièces jointes (EVO-129). */
    static final String ATTACHMENT_TEXT = "Pièce jointe";
    /** Aperçu d'un message supprimé par son auteur (EVO-129). */
    static final String DELETED_TEXT = "Message supprimé";
    /** Réponse à un message qui n'existe plus, ou masqué (EVO-129). */
    static final String REPLY_GONE = "Le message auquel vous répondez n’existe plus.";
    /** Réactions (EVO-129) : un émoji par personne et par message ; 16 unités de texte au plus (émoji composé). */
    static final int EMOJI_MAX = 16;
    static final ZoneId PILOT_ZONE = ZoneId.of("Europe/Paris");

    /**
     * Catégories d'avis, masquables dans les réglages (les « À traiter » ne se masquent pas). Le genre d'un avis est
     * {@code <catégorie>_<précision>} : planning_updated, path_course_added, contract_accepted, grading_mission,
     * report_answered… Rappels automatiques (EVO-062) : reminder_session, reminder_milestone, reminder_cards,
     * reminder_daily. Avis et notes (EVO-091) : feedback_answered, feedback_handled. Écoles (EVO-106) :
     * school_joined_with_teacher, school_learners_attached, school_teacher_invitation… Classes (EVO-120) : class_added,
     * class_level_changed, class_archived.
     */
    static final List<String> AVIS_KINDS = List.of("planning", "path", "contract", "grading", "assignment", "report",
            "follow", "directory", "reminder", "feedback", "school", "class",
            // Lot B (EVO-121) : défis reçus, battus, rappelés, clos (game_challenge_*).
            "game",
            // EVO-137 : rencontres en ligne (proposition, décision, déplacement, annulation, compte rendu, rappels).
            "meeting");

    static final Set<String> CONTEXTS = Set.of("session", "library", "practice");
    /** Contexte d'examen : les questions sur le cours y sont fermées (409), le signalement reste permis (EVO-048). */
    static final String EXAM = "exam";
    static final Set<String> ANCHOR_KINDS = Set.of("activity", "block", "question", "media");
    static final Set<String> QUESTION_STATUSES = Set.of("open", "answered", "closed");

    static final Pattern ACTIVITY_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    static final Pattern QUESTION_REF = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,39}");
    static final Pattern ASSET_REF = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,79}");
    /** Marqueurs de traduction des niveaux B (format 5) : « [fr] » et « [fr?] ». */
    private static final Pattern GLOSS_MARK = Pattern.compile("\\[fr\\??]", Pattern.CASE_INSENSITIVE);
    private static final Pattern NON_WORD = Pattern.compile("[^\\p{L}\\p{N}]+");
    private static final Pattern SPACES = Pattern.compile("\\s+");

    private ExchangeRules() {}

    /**
     * Appelant : identifiant, rôle chez Identités (learner, teacher, staff, admin, follower), permission Correction
     * (jamais pour un rôle hors du personnel) et teamWriter (EVO-144) : administrateur qui a le droit messages.team,
     * relu à chaque requête dans /v1/me.
     */
    record Caller(UUID id, String role, boolean correction, boolean teamWriter) {
        /** Sans droits lus (tests, appelants internes) : un administrateur écrit au nom de l'équipe. */
        Caller(UUID id, String role, boolean correction) {
            this(id, role, correction, ADMIN.equals(role));
        }

        boolean learner() {
            return LEARNER.equals(role);
        }

        boolean admin() {
            return ADMIN.equals(role);
        }

        boolean teacher() {
            return TEACHER.equals(role);
        }

        /** Personnel : liste positive (teacher, staff, admin) ; ni l'élève, ni le suiveur, ni un rôle inconnu. */
        boolean staff() {
            return STAFF_ROLES.contains(role);
        }

        boolean follower() {
            return FOLLOWER.equals(role);
        }
    }

    /**
     * Équipe d'un élève selon Identités : professeur référent, correcteur désigné, droit de correction de l'appelant ;
     * schoolTeacher (EVO-098, plan §2) : l'appelant est professeur (ou principal) actif de l'école active de l'élève,
     * d'après les écoles projetées par Suivi.
     */
    record Team(UUID learnerId, UUID teacherId, UUID reviewerId, boolean canGrade, boolean schoolTeacher,
                boolean account) {
        Team(UUID learnerId, UUID teacherId, UUID reviewerId, boolean canGrade, boolean schoolTeacher) {
            this(learnerId, teacherId, reviewerId, canGrade, schoolTeacher, false);
        }

        Team(UUID learnerId, UUID teacherId, UUID reviewerId, boolean canGrade) {
            this(learnerId, teacherId, reviewerId, canGrade, false, false);
        }

        /** Titulaire d'un fil de l'équipe qui n'est pas élève (EVO-144) : professeur, principal, suiveur, personnel. */
        static Team account(UUID ownerId) {
            return new Team(ownerId, null, null, false, false, true);
        }

        /** Le professeur appelant parle au nom de l'équipe enseignante : référent, ou professeur de l'école de l'élève. */
        boolean teaches(Caller caller) {
            return caller.teacher() && (caller.id().equals(teacherId) || schoolTeacher);
        }
    }

    /**
     * Accès d'un appelant à un fil : lecture, écriture, rôle d'auteur de ses messages, raison de la lecture seule et
     * participation (l'accusé de lecture et les non-lus ne concernent que les participants).
     */
    record Access(boolean write, String authorRole, String readOnlyReason, boolean participant) {}

    /** Canal reçu dans l'adresse : teacher, reviewer, team ou follower (400 sinon). */
    static String channel(String value) {
        if (value == null || !CHANNELS.contains(value)) {
            throw HttpError.badRequest("Canal inconnu : choisissez teacher, reviewer, team ou follower.");
        }
        return value;
    }

    /**
     * Paramètre {@code followerId} d'un fil : obligatoire et valide pour le canal follower, absent pour les autres (400
     * sinon). Rend null hors du canal follower.
     */
    static UUID followerParam(String channel, String value) {
        if (!FOLLOWER.equals(channel)) {
            if (value != null && !value.isBlank()) {
                throw HttpError.badRequest("Le paramètre followerId ne concerne que le canal follower.");
            }
            return null;
        }
        return uuid(value, "Indiquez le suiveur du fil (followerId).");
    }

    /** Canal ouvert pour l'élève : professeur référent, correcteur désigné, ou équipe (toujours). */
    static boolean open(Team team, String channel) {
        return switch (channel) {
            case TEACHER -> team.teacherId() != null;
            case REVIEWER -> team.reviewerId() != null && team.teacherId() == null;
            default -> true;
        };
    }

    /**
     * Accès au fil d'un élève et d'un canal de l'équipe (teacher, reviewer, team) ; 403 pour un tiers (autre élève, autre
     * professeur, suiveur, compte sans droit). Le canal follower passe par {@link #followerThread}. Fil de l'équipe
     * d'un compte qui n'est pas élève (EVO-144) : son titulaire y écrit (rôle account), l'administration y écrit avec le
     * droit messages.team, sinon le lit seulement ; les autres canaux n'existent pas pour lui (404).
     */
    static Access thread(Caller caller, Team team, String channel) {
        if (FOLLOWER.equals(channel)) throw HttpError.badRequest("Le fil d’un suiveur se lit avec son followerId.");
        if (team.account() && !TEAM.equals(channel)) throw HttpError.notFound(ACCOUNT_TEAM_ONLY);
        if (team.account() && caller.id().equals(team.learnerId())) return new Access(true, ACCOUNT, null, true);
        if (caller.follower()) throw HttpError.forbidden("Un suiveur n’accède qu’aux échanges avec les élèves qu’il suit.");
        if (caller.id().equals(team.learnerId())) {
            boolean open = open(team, channel);
            return new Access(open, LEARNER, open ? null : closedReason(channel), true);
        }
        if (caller.learner()) throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
        switch (channel) {
            case TEACHER -> {
                // Référent, ou professeur de l'école de l'élève (EVO-098) : tous écrivent dans le fil du professeur.
                if (team.teacherId() != null && team.teaches(caller)) return new Access(true, TEACHER, null, true);
            }
            case REVIEWER -> {
                if (caller.id().equals(team.reviewerId()) && team.teacherId() == null && team.canGrade()) {
                    return new Access(true, REVIEWER, null, true);
                }
            }
            default -> {
                if (caller.admin()) {
                    return caller.teamWriter() ? new Access(true, ADMIN, null, true)
                            : new Access(false, ADMIN, TEAM_READ_ONLY, false);
                }
            }
        }
        if (caller.admin()) return new Access(false, ADMIN, "L’administration consulte ce fil sans y écrire.", false);
        throw HttpError.forbidden(switch (channel) {
            case TEACHER -> "Ce fil est réservé à l’élève et à son professeur référent.";
            case REVIEWER -> "Ce fil est réservé à l’élève et à son correcteur désigné.";
            default -> team.account() ? "Cette conversation est réservée à son titulaire et à l’équipe LinguaKlar."
                    : "Ce fil est réservé à l’élève et à l’équipe LinguaKlar.";
        });
    }

    /**
     * Accès au fil follower d'un élève et d'un suiveur. L'élève lui-même : écriture si le lien est actif, sinon lecture
     * seule ; le suiveur du lien : écriture si le lien est actif, sinon 404 (il ne voit plus l'élève) ; un autre suiveur :
     * 404 ; l'administration : lecture seule, sans participer ; tout autre compte (autre élève, professeur, personnel) :
     * 403.
     *
     * @param active       lien actif entre l'élève et ce suiveur (les deux comptes actifs)
     * @param followerName nom du suiveur pour la raison de la lecture seule, ou null
     */
    static Access followerThread(Caller caller, UUID learnerId, UUID followerId, boolean active, String followerName) {
        if (caller.id().equals(learnerId)) {
            if (caller.follower()) throw HttpError.notFound("Fil introuvable.");
            String who = followerName == null || followerName.isBlank() ? "Ce suiveur" : followerName;
            return new Access(active, LEARNER, active ? null : who + " ne suit plus vos progrès : cet échange reste consultable.",
                    true);
        }
        if (caller.follower()) {
            if (caller.id().equals(followerId) && active) return new Access(true, FOLLOWER, null, true);
            throw HttpError.notFound("Fil introuvable.");
        }
        if (caller.admin()) return new Access(false, ADMIN, "L’administration consulte ce fil sans y écrire.", false);
        if (caller.learner()) throw HttpError.forbidden("Ces messages appartiennent à un autre élève.");
        throw HttpError.forbidden("Ce fil est réservé à l’élève et à son suiveur.");
    }

    /** Écriture refusée (403) avec la raison de la lecture seule. */
    static void requireWrite(Access access) {
        if (!access.write()) {
            throw HttpError.forbidden(access.readOnlyReason() == null ? "Vous ne pouvez pas écrire dans ce fil."
                    : access.readOnlyReason());
        }
    }

    private static String closedReason(String channel) {
        return switch (channel) {
            case TEACHER -> "Vous n’êtes plus accompagné par un professeur référent : cet échange reste consultable.";
            case REVIEWER -> "Vous n’avez plus de correcteur désigné : cet échange reste consultable.";
            default -> null;
        };
    }

    /** Titre d'un fil : du point de vue de l'élève (son interlocuteur) ou du personnel (le canal). */
    static String title(String channel, boolean learnerView) {
        return switch (channel) {
            case TEACHER -> learnerView ? "Votre professeur" : "Professeur référent";
            case REVIEWER -> learnerView ? "Votre correcteur" : "Correcteur";
            case FOLLOWER -> learnerView ? "Votre suiveur" : "Suiveur";
            default -> learnerView ? TEAM_NAME : "Équipe LinguaKlar";
        };
    }

    /**
     * Côté d'un message : le titulaire du fil (l'élève, ou le compte qui n'est pas élève dans son fil de l'équipe), ou
     * l'équipe pédagogique (professeur, correcteur, suiveur, administration).
     */
    static boolean learnerSide(String authorRole) {
        return LEARNER.equals(authorRole) || ACCOUNT.equals(authorRole);
    }

    /** Qui répond aux questions de l'élève : teacher, reviewer ou admin (Q8). */
    static String responder(Team team) {
        if (team.teacherId() != null) return TEACHER;
        if (team.reviewerId() != null) return REVIEWER;
        return ADMIN;
    }

    /**
     * Place de l'appelant vis-à-vis des questions d'un élève : learner (l'élève lui-même), le rôle d'auteur de la personne
     * qui répond (teacher, reviewer, admin), ou reader (administration en lecture) ; 403 pour un tiers.
     */
    static String questionRole(Caller caller, Team team) {
        if (caller.follower()) throw HttpError.forbidden("Un suiveur n’accède pas aux questions de l’élève.");
        if (caller.id().equals(team.learnerId())) return LEARNER;
        if (caller.learner()) throw HttpError.forbidden("Cette question appartient à un autre élève.");
        String responder = responder(team);
        if (TEACHER.equals(responder) && team.teaches(caller)) return TEACHER;
        if (REVIEWER.equals(responder) && caller.id().equals(team.reviewerId()) && team.canGrade()) return REVIEWER;
        if (caller.admin()) return ADMIN.equals(responder) ? ADMIN : "reader";
        throw HttpError.forbidden("Seuls l’élève, son professeur référent ou son correcteur désigné et l’administration"
                + " accèdent à ses questions.");
    }

    /**
     * Texte d'un message, d'une question ou d'une réponse : sans espaces de bord, de 1 à {@code max} caractères, sans
     * caractère de contrôle (hors saut de ligne et tabulation).
     */
    static String text(String raw, int max, String what) {
        String text = raw == null ? "" : raw.strip();
        if (text.isEmpty() || text.codePointCount(0, text.length()) > max
                || text.codePoints().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\t')) {
            throw HttpError.badRequest(what + " doit contenir entre 1 et " + thousands(max) + " caractères de texte.");
        }
        return text;
    }

    /**
     * Texte d'un message qui porte des pièces jointes (EVO-129) : vide permis, sinon les règles de {@link #text} ; sans
     * pièce jointe, {@link #text}.
     */
    static String text(String raw, int max, String what, boolean withAttachments) {
        if (withAttachments && (raw == null || raw.strip().isEmpty())) return "";
        return text(raw, max, what);
    }

    /** Pièces jointes d'un envoi : 5 identifiants de fichiers au plus, sans doublon (400 sinon). */
    static List<UUID> attachments(List<String> values) {
        if (values == null || values.isEmpty()) return List.of();
        if (values.size() > MessageFiles.PER_MESSAGE) throw HttpError.badRequest("Un message porte 5 pièces jointes au plus.");
        List<UUID> ids = new java.util.ArrayList<>();
        for (String value : values) {
            UUID id = uuid(value, "Pièce jointe invalide.");
            if (!ids.contains(id)) ids.add(id);
        }
        return ids;
    }

    private static String thousands(int value) {
        return value >= 1000 ? value / 1000 + " " + String.format("%03d", value % 1000) : Integer.toString(value);
    }

    /** Aperçu d'un message : espaces réduits, 140 caractères au plus (points de suspension si coupé). */
    static String preview(String text) {
        String flat = SPACES.matcher(text == null ? "" : text).replaceAll(" ").strip();
        return truncate(flat, PREVIEW);
    }

    /** Coupe un texte à {@code max} caractères (points de code) avec « … », sans séparer une paire de substitution. */
    /** « de Marc », « d’Ana », « d’un élève » : préposition élidée devant une voyelle. */
    static String of(String who) {
        if (who == null || who.isEmpty()) return "de";
        return "AEIOUYÂÀÉÈÊËÎÏÔÛÙaeiouyâàéèêëîïôûù".indexOf(who.charAt(0)) >= 0 ? "d’" + who : "de " + who;
    }

    static String truncate(String text, int max) {
        if (text == null) return "";
        if (text.codePointCount(0, text.length()) <= max) return text;
        int end = text.offsetByCodePoints(0, max - 1);
        return text.substring(0, end).stripTrailing() + "…";
    }

    /** Coupe un texte à {@code max} caractères (points de code), sans ajout. */
    static String clip(String text, int max) {
        if (text == null) return "";
        if (text.codePointCount(0, text.length()) <= max) return text;
        return text.substring(0, text.offsetByCodePoints(0, max));
    }

    /** Identifiant d'envoi de l'interface (UUID) : obligatoire. */
    static UUID clientId(String value) {
        UUID id = uuidOrNull(value);
        if (id == null) throw HttpError.badRequest("Identifiant d’envoi (clientId) manquant ou invalide.");
        return id;
    }

    static UUID uuid(String value, String message) {
        UUID id = uuidOrNull(value);
        if (id == null) throw HttpError.badRequest(message);
        return id;
    }

    static UUID uuidOrNull(String value) {
        if (value == null) return null;
        try {
            UUID id = UUID.fromString(value);
            return id.toString().equalsIgnoreCase(value) ? id : null;
        } catch (IllegalArgumentException error) {
            return null;
        }
    }

    /**
     * Émoji d'une réaction (EVO-129) : un seul pictogramme, éventuellement composé (teinte de peau, assemblage par
     * U+200D, sélecteur de variante, drapeau, touche) ; jamais du texte. 400 sinon.
     */
    static String emoji(String value) {
        if (value == null || value.isEmpty() || value.length() > EMOJI_MAX) {
            throw HttpError.badRequest("Choisissez un émoji pour réagir.");
        }
        boolean pictogram = false;
        int regional = 0;
        for (int index = 0; index < value.length(); ) {
            int code = value.codePointAt(index);
            index += Character.charCount(code);
            boolean flag = code >= 0x1F1E6 && code <= 0x1F1FF;
            if (flag) regional++;
            if (Character.isExtendedPictographic(code) || flag) pictogram = true;
            boolean part = code == 0x200D || code == 0xFE0F || code == 0x20E3 || flag || Character.isEmoji(code)
                    || Character.isEmojiComponent(code) || Character.isEmojiModifier(code)
                    || code >= 0xE0020 && code <= 0xE007F;
            if (!part) throw HttpError.badRequest("Choisissez un émoji pour réagir.");
        }
        if (!pictogram && !value.contains("\u20E3") || regional % 2 != 0) {
            throw HttpError.badRequest("Choisissez un émoji pour réagir.");
        }
        return value;
    }

    /** Débit dépassé : 409 avec un message explicite. */
    static void checkRate(int recent, int limit, String message) {
        if (recent >= limit) throw HttpError.conflict(message);
    }

    /** Début du jour du pilote (Paris) contenant cet instant : borne du débit quotidien des questions. */
    static OffsetDateTime dayStart(OffsetDateTime now) {
        return now.atZoneSameInstant(PILOT_ZONE).toLocalDate().atStartOfDay(PILOT_ZONE).toOffsetDateTime();
    }

    static String activityId(String value) {
        if (value == null || value.length() > 80 || !ACTIVITY_ID.matcher(value).matches()) {
            throw HttpError.badRequest("Identifiant d’activité invalide.");
        }
        return value;
    }

    /** Contexte d'une question : séance, bibliothèque ou exercices ; pendant un examen, 409 (signaler reste permis). */
    static String context(String value) {
        if (EXAM.equals(value)) {
            throw HttpError.conflict("Pendant un examen, les questions sur le cours sont fermées : posez la vôtre après"
                    + " l’épreuve. En cas de problème, utilisez « Signaler ».");
        }
        if (value == null || !CONTEXTS.contains(value)) {
            throw HttpError.badRequest("Contexte inconnu : séance (session), bibliothèque (library) ou exercices (practice).");
        }
        return value;
    }

    static String status(String value) {
        if (value != null && !QUESTION_STATUSES.contains(value)) {
            throw HttpError.badRequest("État inconnu : open, answered ou closed.");
        }
        return value;
    }

    /** Ancre d'une question : élément cité (kind, ref, index) et extrait figé. */
    record Anchor(String kind, String ref, Integer index, String excerpt) {}

    /**
     * Ancre vérifiée contre le contenu de l'activité lu au catalogue (route interne, sans corrigé) : l'activité entière,
     * une question (identifiant existant, extrait = énoncé), un support (identifiant de média placé dans l'activité,
     * position, extrait = texte alternatif ou légende) ou un bloc de texte (extrait présent dans le texte de la leçon,
     * empreinte calculée ici). 400 si l'élément cité n'existe pas.
     *
     * @param title   titre de l'activité (extrait de l'ancre « activity »)
     * @param content contenu de l'activité : lesson.description, questions [{ id, prompt }], placements
     *                [{ position, assetId, alt, caption }]
     */
    static Anchor anchor(String kind, String ref, Integer index, String excerpt, String title, JsonNode content) {
        if (kind == null || !ANCHOR_KINDS.contains(kind)) {
            throw HttpError.badRequest("Élément cité inconnu : activité, bloc, question ou support.");
        }
        if (index != null && (index < 0 || index > 500)) throw HttpError.badRequest("Position de l’élément invalide.");
        switch (kind) {
            case "activity" -> {
                return new Anchor(kind, null, null, clip(title, EXCERPT_MAX));
            }
            case "question" -> {
                if (ref == null || !QUESTION_REF.matcher(ref).matches()) throw HttpError.badRequest("Question citée invalide.");
                for (JsonNode question : content.path("questions")) {
                    if (ref.equals(question.path("id").asText())) {
                        return new Anchor(kind, ref, index, clip(question.path("prompt").asText("").strip(), EXCERPT_MAX));
                    }
                }
                throw HttpError.badRequest("Cette question ne figure pas dans l’activité.");
            }
            case "media" -> {
                if (ref == null || !ASSET_REF.matcher(ref).matches()) throw HttpError.badRequest("Support cité invalide.");
                JsonNode found = null;
                for (JsonNode placement : content.path("placements")) {
                    if (!ref.equals(placement.path("assetId").asText())) continue;
                    if (found == null || index != null && index == placement.path("position").asInt(-1)) found = placement;
                }
                if (found == null) throw HttpError.badRequest("Ce support ne figure pas dans l’activité.");
                String label = found.path("alt").asText("").strip();
                if (label.isEmpty()) label = found.path("caption").asText("").strip();
                return new Anchor(kind, ref, found.path("position").asInt(), clip(label, EXCERPT_MAX));
            }
            default -> {
                if (index == null) throw HttpError.badRequest("Indiquez la position du bloc cité.");
                String quoted = clip(excerpt == null ? "" : excerpt.strip(), EXCERPT_MAX);
                String description = content.path("lesson").path("description").asText("");
                if (!inText(quoted, description)) {
                    throw HttpError.badRequest("L’extrait cité ne figure pas dans le texte de cette activité.");
                }
                return new Anchor(kind, blockRef(quoted), index, quoted);
            }
        }
    }

    /**
     * Forme normalisée d'un extrait de bloc, base de son empreinte (la même que celle de l'interface) : NFC, espaces de
     * bord retirés, suites d'espaces réduites à une, minuscules.
     */
    static String normalize(String excerpt) {
        String text = Normalizer.normalize(excerpt == null ? "" : excerpt, Normalizer.Form.NFC);
        return SPACES.matcher(text.strip()).replaceAll(" ").toLowerCase(Locale.ROOT);
    }

    /** Empreinte d'un bloc : « b: » et les 8 premiers caractères hexadécimaux du SHA-256 de l'extrait normalisé. */
    static String blockRef(String excerpt) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(normalize(excerpt).getBytes(StandardCharsets.UTF_8));
            return "b:" + HexFormat.of().formatHex(digest).substring(0, 8);
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 indisponible", error);
        }
    }

    /**
     * L'extrait figure-t-il dans le texte de la leçon ? Comparaison tolérante à la mise en forme de l'interface (puces,
     * répliques « Nom : texte », paires « allemand — français », marqueurs [fr]) : les deux textes sont réduits à leurs
     * mots (lettres et chiffres, NFC, minuscules) ; l'extrait doit commencer sur un début de mot du texte (sa fin peut
     * être coupée à 300 caractères).
     */
    static boolean inText(String excerpt, String text) {
        String words = words(excerpt);
        if (words.isEmpty()) return false;
        return (" " + words(GLOSS_MARK.matcher(text == null ? "" : text).replaceAll(" ")) + " ").contains(" " + words);
    }

    private static String words(String text) {
        String normalized = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
        return NON_WORD.matcher(normalized).replaceAll(" ").strip();
    }

    /** Chemin de l'activité dans l'espace de l'élève : sa séance, sinon la lecture de la bibliothèque. */
    static String link(String context, UUID sessionId, UUID versionId, String activityId) {
        if ("session".equals(context) && sessionId != null) return "/espace/seance/" + sessionId;
        return "/espace/bibliotheque/" + versionId + "/" + activityId;
    }

    /** Catégories d'avis masquées : liste sans doublon de catégories connues (400 sinon). */
    static List<String> muted(List<String> values) {
        if (values == null) throw HttpError.badRequest("Indiquez les catégories masquées (muted).");
        if (values.size() > AVIS_KINDS.size() || values.stream().anyMatch(kind -> !AVIS_KINDS.contains(kind))
                || values.stream().distinct().count() != values.size()) {
            throw HttpError.badRequest("Catégories d’avis inconnues : planning, path, contract, grading, assignment, report,"
                    + " follow, directory, reminder, feedback, school, class, game ou meeting.");
        }
        return AVIS_KINDS.stream().filter(values::contains).toList();
    }

    /** Taille d'une page de messages ou d'avis : 1 à 50 (30 par défaut). */
    static int limit(Integer value) {
        if (value == null) return 30;
        if (value < 1 || value > 50) throw HttpError.badRequest("Le nombre d’éléments demandés va de 1 à 50.");
        return value;
    }

    /** Borne « avant » d'une page (date ISO), ou null. */
    static OffsetDateTime before(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return OffsetDateTime.parse(value);
        } catch (java.time.format.DateTimeParseException error) {
            throw HttpError.badRequest("Date « before » invalide : utilisez le format ISO 8601.");
        }
    }
}
