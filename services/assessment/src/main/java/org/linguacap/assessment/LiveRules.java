package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles du quiz en direct (EVO-122) et des quiz partagés de l'école (EVO-126), sans base ni appel : droits de
 * l'animateur et du lecteur d'un quiz, questions valides, arrivée des joueurs, réponses acceptées, points, étapes de la
 * partie, échéances et état public servi aux joueurs. L'état public ne porte jamais le corrigé avant la révélation.
 *
 * <p>Formes des cercles d'Identités (lot A, §1.3 du plan) : {@code GET /v1/internal/identity/circles/{userId}} →
 * {@code { userId, role, school: { id, name, role, status } | null, classes: [{ id, name, schoolId, role, levelCode, mode }] }}
 * (adhésions actives d'une école active, classes non archivées) ; {@code POST …/circles/members} →
 * {@code { scope: { kind, id, name, schoolId, levelCode }, viewerRole, members: [{ id, role, shortName, displayName }] }}.
 */
final class LiveRules {
    private LiveRules() {}

    static final String LOBBY = "lobby";
    static final String QUESTION = "question";
    static final String REVEAL = "reveal";
    static final String LEADERBOARD = "leaderboard";
    static final String FINISHED = "finished";
    static final String CANCELLED = "cancelled";
    static final Set<String> STATUSES = Set.of(LOBBY, QUESTION, REVEAL, LEADERBOARD, FINISHED, CANCELLED);

    static final String CHOICE = "choice";
    static final String TRUE_FALSE = "true_false";
    static final String STANDARD = "standard";
    static final String DOUBLE = "double";

    /** Joueurs au plus par défaut ({@code lingua.live.max-players}), et plafond du réglage. */
    static final int DEFAULT_MAX_PLAYERS = 60;
    static final int MAX_PLAYERS_CAP = 200;
    /** Quiz LinguaKlar d'un niveau (EVO-140) : 500 joueurs au plus (état public de taille raisonnable). */
    static final int MAX_PLAYERS_LEVEL = 500;
    /** Questions au plus d'un quiz ou d'une partie. */
    static final int MAX_QUESTIONS = 50;
    static final int DEFAULT_SECONDS = 20;
    /** Délai de grâce après l'échéance d'une question (réseau, horloge) : réponse encore acceptée. */
    static final Duration GRACE = Duration.ofMillis(1500);
    /** Salle d'attente, partie commencée, animateur inactif. */
    static final Duration LOBBY_TTL = Duration.ofMinutes(30);
    static final Duration GAME_TTL = Duration.ofHours(2);
    static final Duration HOST_IDLE = Duration.ofMinutes(10);
    static final int BASE_POINTS = 1000;
    /**
     * Bonus de série (EVO-147) : +50 par bonne réponse consécutive à partir de la deuxième, +250 au plus (avant : +100 et
     * +500). La série reste une récompense visible sans peser plus que la justesse : sur 20 questions répondues vite, une
     * erreur coûtait de 1 500 à 3 000 points selon sa place (au milieu, la série coupée en deux) ; elle coûte maintenant de
     * 1 250 à 2 000. Même règle pour toutes les parties (quiz du professeur, quiz LinguaKlar et rejeux, parties rapides,
     * défis, parcours enregistrés rejoués) : classements comparables.
     */
    static final int STREAK_STEP = 50;
    static final int STREAK_MAX = 250;
    /** Podium de fin et classement intermédiaire. */
    static final int PODIUM = 3;
    static final int TOP = 5;

    static final String NO_GAME = "Aucune partie en cours ne porte ce code.";
    static final String HOST_ONLY = "Seul un professeur de cette classe ou de cette école anime une partie.";
    static final String VERSION_CONFLICT = "Un autre professeur vient de modifier ce quiz : rechargez-le avant de l’enregistrer.";

    private static final Pattern OPTION_ID = Pattern.compile("[a-z0-9]{1,8}");
    private static final Pattern LEVEL = Pattern.compile("[ABC][12]");
    private static final String[] IDS = {"a", "b", "c", "d"};

    // ——— Questions ———

    record Option(String id, String label) {}

    /** Question figée d'un quiz ou d'une partie ; seconds null : durée du quiz. */
    record Question(String kind, String prompt, List<Option> options, List<String> correctIds, Integer seconds,
                    String points, String explanation, String sourceRef) {
        int duration(int fallback) {
            return seconds == null ? fallback : seconds;
        }

        int base() {
            return DOUBLE.equals(points) ? 2 * BASE_POINTS : BASE_POINTS;
        }
    }

    static String level(String value) {
        if (value == null || !LEVEL.matcher(value).matches()) throw HttpError.badRequest("Niveau invalide (A1 à C2).");
        return value;
    }

    static int seconds(Integer value, int fallback) {
        if (value == null) return fallback;
        if (value < 5 || value > 120) throw HttpError.badRequest("La durée d’une question va de 5 à 120 secondes.");
        return value;
    }

    static String title(String value) {
        String title = value == null ? "" : value.strip();
        if (title.length() < 3 || title.length() > 80) throw HttpError.badRequest("Le titre du quiz compte de 3 à 80 caractères.");
        return title;
    }

    /**
     * Questions reçues ({@code [{ kind, prompt, options: [{ id, label }], correctIds, seconds?, points?, explanation?,
     * sourceRef? }]}) : contrôlées et renumérotées (réponses a, b, c, d dans l'ordre reçu ; vrai-faux : a « Vrai », b « Faux »).
     */
    static List<Question> questions(JsonNode list) {
        if (list == null || !list.isArray() || list.isEmpty()) throw HttpError.badRequest("Ajoutez au moins une question.");
        if (list.size() > MAX_QUESTIONS) throw HttpError.badRequest("Un quiz compte 50 questions au plus.");
        List<Question> questions = new ArrayList<>();
        int number = 0;
        for (JsonNode item : list) {
            number++;
            questions.add(question(item, number));
        }
        return List.copyOf(questions);
    }

    private static Question question(JsonNode item, int number) {
        if (item == null || !item.isObject()) throw HttpError.badRequest("Question " + number + " : forme invalide.");
        String kind = item.path("kind").asText(CHOICE);
        if (!CHOICE.equals(kind) && !TRUE_FALSE.equals(kind)) throw HttpError.badRequest("Question " + number + " : type inconnu (choix ou vrai-faux).");
        String prompt = item.path("prompt").asText("").strip();
        if (prompt.isEmpty() || prompt.length() > 200) throw HttpError.badRequest("Question " + number + " : l’énoncé compte de 1 à 200 caractères.");
        JsonNode options = item.path("options");
        Map<String, String> renamed = new LinkedHashMap<>();
        List<Option> kept = new ArrayList<>();
        if (TRUE_FALSE.equals(kind)) {
            if (options.isArray() && options.size() == 2) {
                renamed.put(options.get(0).path("id").asText("a"), "a");
                renamed.put(options.get(1).path("id").asText("b"), "b");
            } else {
                renamed.put("a", "a");
                renamed.put("b", "b");
            }
            kept.add(new Option("a", "Vrai"));
            kept.add(new Option("b", "Faux"));
        } else {
            if (!options.isArray() || options.size() < 2 || options.size() > 4) {
                throw HttpError.badRequest("Question " + number + " : proposez de 2 à 4 réponses.");
            }
            Set<String> labels = new HashSet<>();
            for (JsonNode option : options) {
                String id = option.path("id").asText("");
                String label = option.path("label").asText("").strip();
                if (!OPTION_ID.matcher(id).matches() || renamed.containsKey(id)) {
                    throw HttpError.badRequest("Question " + number + " : identifiants de réponse invalides.");
                }
                if (label.isEmpty() || label.length() > 80) throw HttpError.badRequest("Question " + number + " : chaque réponse compte de 1 à 80 caractères.");
                if (!labels.add(label.toLowerCase(java.util.Locale.ROOT))) throw HttpError.badRequest("Question " + number + " : deux réponses sont identiques.");
                String next = IDS[kept.size()];
                renamed.put(id, next);
                kept.add(new Option(next, label));
            }
        }
        Set<String> correct = new LinkedHashSet<>();
        for (JsonNode id : item.path("correctIds")) {
            String mapped = renamed.get(id.asText(""));
            if (mapped == null) throw HttpError.badRequest("Question " + number + " : la bonne réponse n’est pas parmi les réponses.");
            correct.add(mapped);
        }
        if (correct.isEmpty()) throw HttpError.badRequest("Question " + number + " : cochez la bonne réponse.");
        if (TRUE_FALSE.equals(kind) && correct.size() != 1) throw HttpError.badRequest("Question " + number + " : une seule bonne réponse pour un vrai-faux.");
        if (correct.size() == kept.size()) throw HttpError.badRequest("Question " + number + " : toutes les réponses ne peuvent pas être justes.");
        Integer seconds = item.hasNonNull("seconds") ? seconds(item.path("seconds").asInt(), DEFAULT_SECONDS) : null;
        String points = item.path("points").asText(STANDARD);
        if (!STANDARD.equals(points) && !DOUBLE.equals(points)) throw HttpError.badRequest("Question " + number + " : points standard ou double.");
        String explanation = item.path("explanation").asText("").strip();
        if (explanation.length() > 300) throw HttpError.badRequest("Question " + number + " : l’explication compte 300 caractères au plus.");
        String source = item.hasNonNull("sourceRef") ? item.path("sourceRef").asText("").strip() : null;
        if (source != null && (source.isEmpty() || source.length() > 200)) source = null;
        List<String> ordered = kept.stream().map(Option::id).filter(correct::contains).toList();
        return new Question(kind, prompt, List.copyOf(kept), ordered, seconds, points, explanation, source);
    }

    static ArrayNode questionsJson(ObjectMapper json, List<Question> questions, boolean withKey) {
        ArrayNode list = json.createArrayNode();
        for (Question question : questions) {
            ObjectNode item = list.addObject().put("kind", question.kind()).put("prompt", question.prompt());
            ArrayNode options = item.putArray("options");
            question.options().forEach(option -> options.addObject().put("id", option.id()).put("label", option.label()));
            if (withKey) {
                ArrayNode correct = item.putArray("correctIds");
                question.correctIds().forEach(correct::add);
                item.put("explanation", question.explanation());
            }
            if (question.seconds() == null) item.putNull("seconds"); else item.put("seconds", question.seconds());
            item.put("points", question.points());
            if (question.sourceRef() == null) item.putNull("sourceRef"); else item.put("sourceRef", question.sourceRef());
        }
        return list;
    }

    // ——— Cercles : qui anime, qui lit ———

    /** Périmètre d'une partie (classe ou école) où le compte est professeur ou principal. */
    record Scope(String kind, UUID id, String name, UUID schoolId, String levelCode) {}

    /** Classes où le compte est professeur, puis son école s'il en est professeur ou principal. */
    static List<Scope> hostScopes(JsonNode circles) {
        List<Scope> scopes = new ArrayList<>();
        if (circles == null) return scopes;
        for (JsonNode item : circles.path("classes")) {
            if (!"teacher".equals(item.path("role").asText())) continue;
            UUID id = uuid(item.path("id").asText(null));
            if (id == null) continue;
            scopes.add(new Scope("class", id, item.path("name").asText(""), uuid(item.path("schoolId").asText(null)),
                    item.path("levelCode").asText(null)));
        }
        JsonNode school = circles.path("school");
        String role = school.path("role").asText("");
        UUID schoolId = uuid(school.path("id").asText(null));
        if (schoolId != null && (role.equals("principal") || role.equals("teacher"))
                && "active".equals(school.path("status").asText("active"))) {
            scopes.add(new Scope("school", schoolId, school.path("name").asText(""), schoolId, null));
        }
        return scopes;
    }

    /** Périmètre demandé, s'il est dans les cercles de l'animateur ; 403 sinon. */
    static Scope hostScope(JsonNode circles, String kind, UUID id) {
        if (!"class".equals(kind) && !"school".equals(kind) || id == null) {
            throw HttpError.badRequest("Choisissez une classe ou l’école.");
        }
        return hostScopes(circles).stream().filter(scope -> scope.kind().equals(kind) && scope.id().equals(id)).findFirst()
                .orElseThrow(() -> HttpError.forbidden(HOST_ONLY));
    }

    /** Membre de la liste d'une partie : élève du périmètre, nom court « Prénom I. ». */
    record Member(UUID id, String name) {}

    /** Élèves du périmètre (réponse de circles/members), 2 000 au plus. */
    static List<Member> roster(JsonNode members) {
        List<Member> roster = new ArrayList<>();
        Set<UUID> seen = new HashSet<>();
        for (JsonNode item : members.path("members")) {
            if (!"learner".equals(item.path("role").asText())) continue;
            UUID id = uuid(item.path("id").asText(null));
            if (id == null || !seen.add(id)) continue;
            String name = item.path("shortName").asText("").strip();
            roster.add(new Member(id, name.isEmpty() ? "Élève" : name.length() > 80 ? name.substring(0, 80) : name));
            if (roster.size() >= 2000) break;
        }
        return roster;
    }

    /**
     * Compte qui lit ou modifie un quiz : rôle, et école active (adhésion active d'une école active) avec son rôle dans
     * l'école ; schoolId null sans école.
     */
    record Viewer(UUID id, String role, UUID schoolId, String schoolRole) {
        boolean admin() {
            return "admin".equals(role);
        }

        boolean teacher() {
            return "teacher".equals(role);
        }

        boolean schoolStaff() {
            return teacher() && schoolId != null && ("teacher".equals(schoolRole) || "principal".equals(schoolRole));
        }

        boolean principal() {
            return schoolStaff() && "principal".equals(schoolRole);
        }
    }

    static Viewer viewer(UUID id, String role, JsonNode circles) {
        JsonNode school = circles == null ? null : circles.path("school");
        UUID schoolId = school == null ? null : uuid(school.path("id").asText(null));
        String schoolRole = school == null ? null : school.path("role").asText(null);
        if (school != null && !"active".equals(school.path("status").asText("active"))) schoolId = null;
        return new Viewer(id, role, schoolId, schoolId == null ? null : schoolRole);
    }

    /** Propriétaire et partage d'un quiz. */
    record QuizRef(UUID ownerId, UUID schoolId) {
        boolean shared() {
            return schoolId != null;
        }
    }

    private static boolean sameSchool(Viewer viewer, QuizRef quiz) {
        return quiz.shared() && viewer.schoolStaff() && quiz.schoolId().equals(viewer.schoolId());
    }

    /** Lecture avec le corrigé : l'auteur (quiz personnel), les professeurs de l'école (quiz partagé), l'administration. */
    static boolean canRead(Viewer viewer, QuizRef quiz) {
        if (viewer.admin()) return true;
        if (!quiz.shared()) return viewer.teacher() && quiz.ownerId().equals(viewer.id());
        return sameSchool(viewer, quiz);
    }

    /** Modification et lancement : l'auteur d'un quiz personnel, tout professeur actif de l'école d'un quiz partagé. */
    static boolean canEdit(Viewer viewer, QuizRef quiz) {
        return !viewer.admin() && canRead(viewer, quiz);
    }

    /** Archivage et retrait du partage : l'auteur, et pour un quiz d'école aussi le principal. */
    static boolean canArchive(Viewer viewer, QuizRef quiz) {
        if (!canEdit(viewer, quiz)) return false;
        return quiz.ownerId().equals(viewer.id()) || quiz.shared() && viewer.principal();
    }

    /** Partage avec l'école : quiz personnel d'un professeur membre actif d'une école. */
    static boolean canShare(Viewer viewer, QuizRef quiz) {
        return !quiz.shared() && quiz.ownerId().equals(viewer.id()) && viewer.schoolStaff();
    }

    // ——— Partie ———

    /**
     * Déroulé d'une partie sans animateur (EVO-140/141) : début prévu, fin de l'étape de révélation ou de classement en
     * cours, créneau du calendrier (quiz LinguaKlar programmé par le système), annonce faite, partie rejouée (rejeu), et
     * pour une partie contre un parcours enregistré : partie et joueur d'origine (jamais servis).
     */
    record Auto(OffsetDateTime startsAt, OffsetDateTime stepUntil, OffsetDateTime slotAt, OffsetDateTime announcedAt,
                UUID replayOf, UUID ghostGameId, UUID ghostPlayerId, UUID createdBy) {}

    /** « Prénom I. » : premier mot et initiale du dernier (même règle que ClassRules.shortName d'Identités). */
    static String shortName(String displayName) {
        if (displayName == null || displayName.isBlank()) return "Élève";
        String[] words = displayName.strip().split("\\s+");
        String first = words[0].length() > 40 ? words[0].substring(0, 40) : words[0];
        if (words.length == 1) return first;
        String last = words[words.length - 1];
        return first + " " + last.substring(0, last.offsetByCodePoints(0, 1)).toUpperCase(java.util.Locale.FRENCH) + ".";
    }

    /** Joueur inscrit ; rank null avant la première révélation. */
    record Player(UUID id, String name, OffsetDateTime joinedAt, int score, int correct, int streak, Integer rank,
                  boolean removed) {}

    /** Réponse reçue à la question en cours. */
    record Answer(UUID playerId, String optionId, OffsetDateTime answeredAt, long elapsedMs, boolean correct, int points) {}

    /** Partie telle que lue en base (corrigé compris : jamais servi tel quel). */
    record Game(UUID id, UUID quizId, UUID hostId, String scopeKind, UUID scopeId, String scopeName, UUID schoolId,
                String title, String levelCode, String code, String status, int index, OffsetDateTime openedAt,
                OffsetDateTime deadline, List<Question> questions, List<Member> roster, int seq, int maxPlayers,
                int defaultSeconds, OffsetDateTime createdAt, OffsetDateTime startedAt, OffsetDateTime finishedAt,
                OffsetDateTime expiresAt, OffsetDateTime hostSeenAt, JsonNode publicState, Auto auto) {
        /** Partie animée par un professeur (EVO-122) : sans déroulé automatique. */
        Game(UUID id, UUID quizId, UUID hostId, String scopeKind, UUID scopeId, String scopeName, UUID schoolId,
             String title, String levelCode, String code, String status, int index, OffsetDateTime openedAt,
             OffsetDateTime deadline, List<Question> questions, List<Member> roster, int seq, int maxPlayers,
             int defaultSeconds, OffsetDateTime createdAt, OffsetDateTime startedAt, OffsetDateTime finishedAt,
             OffsetDateTime expiresAt, OffsetDateTime hostSeenAt, JsonNode publicState) {
            this(id, quizId, hostId, scopeKind, scopeId, scopeName, schoolId, title, levelCode, code, status, index, openedAt,
                    deadline, questions, roster, seq, maxPlayers, defaultSeconds, createdAt, startedAt, finishedAt, expiresAt,
                    hostSeenAt, publicState, null);
        }

        /** EVO-140/141 : partie sans animateur (quiz LinguaKlar, rejeu, partie rapide), étapes minutées. */
        boolean automatic() {
            return auto != null;
        }

        boolean ended() {
            return FINISHED.equals(status) || CANCELLED.equals(status);
        }

        int count() {
            return questions.size();
        }

        Question current() {
            return index >= 0 && index < questions.size() ? questions.get(index) : null;
        }

        Member member(UUID playerId) {
            return roster.stream().filter(member -> member.id().equals(playerId)).findFirst().orElse(null);
        }
    }

    /** Points d'une réponse : base décroissante avec le temps, bonus de série, et la série après la réponse. */
    record Score(int points, int streak) {}

    /**
     * {@code base × (1 − écoulé / (2 × durée))}, arrondi, entre la moitié de base et base ; base 1 000 (2 000 pour une
     * question double). Série : +50 par bonne réponse consécutive à partir de la deuxième, +250 au plus. Fausse : 0 et la
     * série repart de zéro.
     */
    static Score score(boolean correct, Question question, int defaultSeconds, long elapsedMs, int streakBefore) {
        if (!correct) return new Score(0, 0);
        int base = question.base();
        long duration = question.duration(defaultSeconds) * 1000L;
        long raw = Math.round(base * (1 - Math.max(0, elapsedMs) / (2.0 * duration)));
        int points = (int) Math.max(base / 2, Math.min(base, raw));
        int streak = streakBefore + 1;
        int bonus = Math.min(STREAK_MAX, STREAK_STEP * (streak - 1));
        return new Score(points + bonus, streak);
    }

    /**
     * Réponse acceptée : question ouverte de ce numéro, joueur inscrit non retiré, reçue au plus tard 1,5 s après
     * l'échéance (horloge du serveur), réponse parmi celles proposées. Le doublon est refusé par la base (409).
     */
    static Answer answer(Game game, Player player, int questionIndex, String optionId, OffsetDateTime now) {
        if (player == null) throw HttpError.notFound("Vous ne participez pas à cette partie.");
        if (player.removed()) throw HttpError.forbidden("Vous avez été retiré de cette partie par l’animateur.");
        if (!QUESTION.equals(game.status()) || questionIndex != game.index()) {
            throw HttpError.conflict("Cette question n’est plus ouverte.");
        }
        if (now.isAfter(game.deadline().plus(GRACE))) throw HttpError.conflict("Trop tard : le temps de cette question est écoulé.");
        Question question = game.current();
        if (optionId == null || question.options().stream().noneMatch(option -> option.id().equals(optionId))) {
            throw HttpError.badRequest("Réponse inconnue pour cette question.");
        }
        long elapsed = Math.max(0, Duration.between(game.openedAt(), now).toMillis());
        boolean correct = question.correctIds().contains(optionId);
        Score score = score(correct, question, game.defaultSeconds(), elapsed, player.streak());
        return new Answer(player.id(), optionId, now, elapsed, correct, score.points());
    }

    /**
     * Arrivée d'un joueur : membre de la liste (sinon 404, comme un code inconnu : aucune énumération), partie non
     * terminée, avant l'ouverture de la dernière question, place libre. Un joueur déjà inscrit revient sans contrôle de
     * place ; un joueur retiré ne revient pas.
     */
    static Member join(Game game, UUID playerId, Player existing, int activePlayers) {
        Member member = game.member(playerId);
        if (game.ended() || member == null && existing == null) throw HttpError.notFound(NO_GAME);
        if (existing != null) {
            if (existing.removed()) throw HttpError.forbidden("Vous avez été retiré de cette partie par l’animateur.");
            return member == null ? new Member(existing.id(), existing.name()) : member;
        }
        if (!LOBBY.equals(game.status()) && game.index() >= game.count() - 1) {
            throw HttpError.conflict("La dernière question a commencé : il est trop tard pour rejoindre cette partie.");
        }
        if (activePlayers >= game.maxPlayers()) {
            throw HttpError.conflict("La partie est complète (" + game.maxPlayers() + " joueurs).");
        }
        return member;
    }

    /** Nouvelle étape calculée sur la partie verrouillée ; players : joueurs mis à jour (points, série, rang). */
    record Step(String status, int index, OffsetDateTime openedAt, OffsetDateTime deadline, List<Player> players,
                OffsetDateTime expiresAt) {}

    /**
     * Échéance dépassée à cet instant : état final (cancelled pour une salle d'attente, finished sinon), ou null. Une
     * partie sans animateur (EVO-140/141) n'a que son échéance : aucune absence d'animateur ne la clôt.
     */
    static String expiry(Game game, OffsetDateTime now) {
        if (game.ended()) return null;
        if (now.isAfter(game.expiresAt())) return LOBBY.equals(game.status()) ? CANCELLED : FINISHED;
        if (game.automatic()) return null;
        if (!LOBBY.equals(game.status()) && game.hostSeenAt() != null && now.isAfter(game.hostSeenAt().plus(HOST_IDLE))) {
            return FINISHED;
        }
        return null;
    }

    /** Début : salle d'attente avec au moins un joueur → première question. */
    static Step start(Game game, List<Player> players, OffsetDateTime now) {
        if (!LOBBY.equals(game.status())) throw HttpError.conflict("La partie a déjà commencé.");
        if (players.stream().noneMatch(player -> !player.removed())) {
            throw HttpError.conflict("Attendez qu’au moins un élève ait rejoint la partie.");
        }
        return open(game, 0, players, now, now.plus(GAME_TTL));
    }

    private static Step open(Game game, int index, List<Player> players, OffsetDateTime now, OffsetDateTime expiresAt) {
        int seconds = game.questions().get(index).duration(game.defaultSeconds());
        return new Step(QUESTION, index, now, now.plusSeconds(seconds), players, expiresAt);
    }

    /**
     * Étape suivante demandée par l'animateur : question → révélation (après l'échéance ou quand tous les joueurs ont
     * répondu, sinon « Passer » avec force) ; révélation → classement ; classement → question suivante, ou fin (podium).
     */
    static Step next(Game game, List<Player> players, Map<UUID, Answer> answers, boolean force, OffsetDateTime now) {
        return switch (game.status()) {
            case LOBBY -> throw HttpError.conflict("Lancez d’abord la partie.");
            case QUESTION -> {
                boolean all = players.stream().filter(player -> !player.removed()).allMatch(player -> answers.containsKey(player.id()));
                if (!force && !all && now.isBefore(game.deadline())) {
                    throw HttpError.conflict("Le temps n’est pas écoulé : attendez la fin ou passez la question.");
                }
                yield new Step(REVEAL, game.index(), game.openedAt(), game.deadline(), reveal(players, answers),
                        game.expiresAt());
            }
            case REVEAL -> new Step(LEADERBOARD, game.index(), game.openedAt(), game.deadline(), players, game.expiresAt());
            case LEADERBOARD -> game.index() + 1 < game.count()
                    ? open(game, game.index() + 1, players, now, game.expiresAt())
                    : new Step(FINISHED, game.index(), game.openedAt(), game.deadline(), players, game.expiresAt());
            default -> throw HttpError.conflict("Cette partie est terminée.");
        };
    }

    /** Points de la question ajoutés aux joueurs actifs ; série remise à zéro sans réponse ; rangs recalculés. */
    static List<Player> reveal(List<Player> players, Map<UUID, Answer> answers) {
        List<Player> updated = new ArrayList<>();
        for (Player player : players) {
            if (player.removed()) {
                updated.add(player);
                continue;
            }
            Answer answer = answers.get(player.id());
            boolean correct = answer != null && answer.correct();
            updated.add(new Player(player.id(), player.name(), player.joinedAt(),
                    player.score() + (answer == null ? 0 : answer.points()), player.correct() + (correct ? 1 : 0),
                    correct ? player.streak() + 1 : 0, player.rank(), false));
        }
        return ranked(updated);
    }

    /**
     * Rangs des joueurs actifs par score décroissant ; à score égal, le plus de bonnes réponses passe devant (EVO-147) ;
     * ex aequo au même rang (1, 1, 3) seulement à score et bonnes réponses égaux ; joueurs retirés sans rang.
     */
    static List<Player> ranked(List<Player> players) {
        List<Player> active = players.stream().filter(player -> !player.removed())
                .sorted(Comparator.comparingInt(Player::score).reversed()
                        .thenComparing(Comparator.comparingInt(Player::correct).reversed())
                        .thenComparing(Player::joinedAt, Comparator.nullsLast(Comparator.naturalOrder()))).toList();
        Map<UUID, Integer> ranks = new HashMap<>();
        for (int position = 0; position < active.size(); position++) {
            Player player = active.get(position);
            int rank = position > 0 && tied(active.get(position - 1), player)
                    ? ranks.get(active.get(position - 1).id()) : position + 1;
            ranks.put(player.id(), rank);
        }
        List<Player> result = new ArrayList<>();
        for (Player player : players) {
            result.add(new Player(player.id(), player.name(), player.joinedAt(), player.score(), player.correct(),
                    player.streak(), player.removed() ? null : ranks.get(player.id()), player.removed()));
        }
        return result;
    }

    /** Plus longue série de bonnes réponses d'un joueur sur les questions 0 à count − 1 (EVO-147). */
    static int bestStreak(UUID playerId, int count, Map<Integer, Map<UUID, Answer>> answers) {
        int best = 0;
        int streak = 0;
        for (int index = 0; index < count; index++) {
            Answer answer = answers.getOrDefault(index, Map.of()).get(playerId);
            streak = answer != null && answer.correct() ? streak + 1 : 0;
            best = Math.max(best, streak);
        }
        return best;
    }

    /** Ex aequo : même score et même nombre de bonnes réponses. */
    static boolean tied(Player first, Player second) {
        return first.score() == second.score() && first.correct() == second.correct();
    }

    /**
     * État public (canal « live:<id> » et vue de chaque joueur) : jamais de corrigé avant la révélation.
     * {@code { seq, status, index, count, title, openedAt, deadline, serverTime, seconds, question: { prompt, kind,
     * options, points } | null, players, reveal: { correctIds, distribution, explanation, answered } | null,
     * top: [{ playerId, name, score, rank }], results: { <playerId>: [points, total, rank, correct, streak] } | null }}
     * (streak : série de bonnes réponses en cours, EVO-147).
     * Question visible pendant la question et la révélation ; top : 5 au classement, 3 au podium de fin.
     */
    static ObjectNode publicState(ObjectMapper json, Game game, int seq, String status, int index, OffsetDateTime openedAt,
                                  OffsetDateTime deadline, List<Player> players, Map<UUID, Answer> answers,
                                  OffsetDateTime now) {
        ObjectNode state = json.createObjectNode();
        state.put("seq", seq).put("status", status).put("index", index).put("count", game.count())
                .put("title", game.title());
        Question question = index >= 0 && index < game.count() ? game.questions().get(index) : null;
        boolean asked = question != null && (QUESTION.equals(status) || REVEAL.equals(status));
        if (asked && openedAt != null) state.put("openedAt", openedAt.toString()); else state.putNull("openedAt");
        if (asked && deadline != null) state.put("deadline", deadline.toString()); else state.putNull("deadline");
        state.put("serverTime", now.toString());
        if (question != null) state.put("seconds", question.duration(game.defaultSeconds())); else state.putNull("seconds");
        if (asked) {
            ObjectNode view = state.putObject("question").put("prompt", question.prompt()).put("kind", question.kind())
                    .put("points", question.points());
            ArrayNode options = view.putArray("options");
            question.options().forEach(option -> options.addObject().put("id", option.id()).put("label", option.label()));
        } else {
            state.putNull("question");
        }
        List<Player> active = players.stream().filter(player -> !player.removed()).toList();
        state.put("players", active.size());
        if (REVEAL.equals(status) && question != null) {
            ObjectNode reveal = state.putObject("reveal");
            ArrayNode correct = reveal.putArray("correctIds");
            question.correctIds().forEach(correct::add);
            ObjectNode distribution = reveal.putObject("distribution");
            question.options().forEach(option -> distribution.put(option.id(), 0));
            int answered = 0;
            for (Player player : active) {
                Answer answer = answers.get(player.id());
                if (answer == null) continue;
                answered++;
                distribution.put(answer.optionId(), distribution.path(answer.optionId()).asInt() + 1);
            }
            reveal.put("explanation", question.explanation()).put("answered", answered);
        } else {
            state.putNull("reveal");
        }
        ArrayNode top = state.putArray("top");
        int shown = LEADERBOARD.equals(status) ? TOP : FINISHED.equals(status) ? PODIUM : 0;
        active.stream().filter(player -> player.rank() != null)
                .sorted(Comparator.comparingInt(Player::rank).thenComparing(Player::name)).limit(shown)
                .forEach(player -> top.addObject().put("playerId", player.id().toString()).put("name", player.name())
                        .put("score", player.score()).put("rank", player.rank()));
        if (REVEAL.equals(status) || LEADERBOARD.equals(status) || FINISHED.equals(status)) {
            ObjectNode results = state.putObject("results");
            for (Player player : active) {
                Answer answer = answers.get(player.id());
                ArrayNode row = results.putArray(player.id().toString());
                row.add(answer == null ? 0 : answer.points()).add(player.score())
                        .add(player.rank() == null ? 0 : player.rank()).add(answer != null && answer.correct() ? 1 : 0)
                        .add(player.streak());
            }
        } else {
            state.putNull("results");
        }
        if (game.automatic()) live(state, game, status, question, active, answers);
        return state;
    }

    /** EVO-154 : parties à quelques joueurs (partie rapide, défi en direct, solo) dont chaque réponse est annoncée. */
    static final int LIVELY_PLAYERS = 4;

    /** Partie sans animateur entre élèves (périmètre « match ») : l'état public suit chaque réponse. */
    static boolean lively(Game game) {
        return game.automatic() && "match".equals(game.scopeKind());
    }

    /**
     * Direct plus vivant (EVO-154), bloc {@code live} des parties sans animateur :
     * <ul>
     *   <li>{@code answered} : pendant la question, les joueurs qui ont répondu et en combien de temps (ms), sans dire si
     *   c'est juste (partie à quatre joueurs au plus) ;</li>
     *   <li>{@code waiting} : pendant la question, ceux qui n'ont pas encore répondu (nom court), par ordre alphabétique
     *   (mêmes parties) ;</li>
     *   <li>{@code fastest} : à la révélation, la bonne réponse la plus rapide (nom court, ms), sinon null (toute partie
     *   sans animateur, quiz LinguaKlar compris) ;</li>
     *   <li>{@code rows} : à la révélation, au classement et à la fin (quatre joueurs au plus) : réponse, justesse, temps,
     *   points gagnés, total, rang et rang d'avant la question (classement qui bouge), série de bonnes réponses.</li>
     * </ul>
     */
    static void live(ObjectNode state, Game game, String status, Question question, List<Player> active,
                     Map<UUID, Answer> answers) {
        ObjectNode live = state.putObject("live");
        boolean small = lively(game) && active.size() <= LIVELY_PLAYERS;
        Map<UUID, String> names = new HashMap<>();
        active.forEach(player -> names.put(player.id(), player.name()));
        ArrayNode answered = live.putArray("answered");
        if (QUESTION.equals(status) && small) {
            active.stream().map(player -> answers.get(player.id())).filter(java.util.Objects::nonNull)
                    .sorted(Comparator.comparingLong(Answer::elapsedMs))
                    .forEach(answer -> answered.addObject().put("playerId", answer.playerId().toString())
                            .put("name", names.get(answer.playerId())).put("ms", answer.elapsedMs()));
        }
        ArrayNode waiting = live.putArray("waiting");
        if (QUESTION.equals(status) && small) {
            active.stream().filter(player -> !answers.containsKey(player.id())).sorted(Comparator.comparing(Player::name))
                    .forEach(player -> waiting.addObject().put("playerId", player.id().toString()).put("name", player.name()));
        }
        Answer best = !REVEAL.equals(status) || question == null ? null : active.stream()
                .map(player -> answers.get(player.id())).filter(answer -> answer != null && answer.correct())
                .min(Comparator.comparingLong(Answer::elapsedMs)).orElse(null);
        if (best == null) {
            live.putNull("fastest");
        } else {
            live.putObject("fastest").put("playerId", best.playerId().toString()).put("name", names.get(best.playerId()))
                    .put("ms", best.elapsedMs());
        }
        ArrayNode rows = live.putArray("rows");
        if (!small || !(REVEAL.equals(status) || LEADERBOARD.equals(status) || FINISHED.equals(status))) return;
        Map<UUID, Integer> previous = previousRanks(active, answers);
        active.stream().sorted(Comparator.comparing(Player::rank, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Player::name))
                .forEach(player -> {
                    Answer answer = answers.get(player.id());
                    ObjectNode row = rows.addObject().put("playerId", player.id().toString()).put("name", player.name())
                            .put("answered", answer != null).put("correct", answer != null && answer.correct());
                    if (answer == null) row.putNull("ms"); else row.put("ms", answer.elapsedMs());
                    row.put("points", answer == null ? 0 : answer.points()).put("score", player.score())
                            .put("rank", player.rank() == null ? 0 : player.rank())
                            .put("previousRank", previous.getOrDefault(player.id(), 0)).put("streak", player.streak())
                            .put("correctTotal", player.correct());
                });
    }

    /**
     * Rangs d'avant la question : scores et bonnes réponses moins ceux de cette question, mêmes règles d'égalité que
     * {@link #ranked}.
     */
    static Map<UUID, Integer> previousRanks(List<Player> active, Map<UUID, Answer> answers) {
        List<Player> before = active.stream().map(player -> {
            Answer answer = answers.get(player.id());
            int score = player.score() - (answer == null ? 0 : answer.points());
            int correct = player.correct() - (answer != null && answer.correct() ? 1 : 0);
            return new Player(player.id(), player.name(), player.joinedAt(), Math.max(0, score), Math.max(0, correct),
                    player.streak(), player.rank(), false);
        }).toList();
        Map<UUID, Integer> ranks = new HashMap<>();
        for (Player player : ranked(before)) ranks.put(player.id(), player.rank());
        return ranks;
    }

    /** Code de partie à 6 chiffres. */
    static String code(java.util.random.RandomGenerator random) {
        return String.format(java.util.Locale.ROOT, "%06d", random.nextInt(1_000_000));
    }

    static UUID uuid(String value) {
        if (value == null) return null;
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }
}
