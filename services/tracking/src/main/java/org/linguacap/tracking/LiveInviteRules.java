package org.linguacap.tracking;

import java.time.Duration;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Invitations aux quiz « LinguaKlar » (EVO-140) et aux parties rapides (EVO-141), sans base. Catégorie « game »
 * (« Jeux et défis », masquable) ; jamais à un joueur déjà dans la salle, jamais deux fois à la même personne pour la
 * même salle.
 * <ul>
 *   <li>Quiz du niveau : avis « game_linguaklar » aux élèves dont l'objectif en cours est de ce niveau
 *   ({@link #LEVEL_RECIPIENTS} au plus, les plus récemment actifs) ; push par la file commune des avis pour les
 *   {@link #LEVEL_PUSHES} premiers seulement (les autres gardent l'avis) ; rien après {@link #LEVEL_STALE}.</li>
 *   <li>Partie rapide, tout de suite : avis « game_match_invite » aux élèves du niveau connectés
 *   ({@link #MATCH_ONLINE} au plus), sans push.</li>
 *   <li>Partie rapide, après 30 s seul : push « game_match » (sans avis) aux élèves du niveau non connectés qui ont un
 *   appareil ({@link #MATCH_OFFLINE} au plus), {@link #DAILY_PUSHES} par élève et par jour (Paris) au plus, jamais de
 *   21 h à 8 h (Paris).</li>
 *   <li>EVO-154 : mêmes invitations pour les parties rapides des autres jeux ({@code learning.live_match_waiting}, lien
 *   {@code &jeu=}) ; défi en direct d'un camarade : avis « game_duel_invite » au camarade (notification sur l'appareil
 *   gardée 2 minutes, jamais de 21 h à 8 h), puis « game_duel_declined » ou « game_duel_missed » au lanceur, avec le
 *   lien du défi en différé.</li>
 * </ul>
 */
final class LiveInviteRules {
    static final String LEVEL_OPENED = "assessment.live_level_opened";
    static final String LEVEL_CANCELLED = "assessment.live_level_cancelled";
    static final String MATCH_WAITING = "assessment.live_match_waiting";
    static final String KIND_LEVEL = "game_linguaklar";
    static final String KIND_LEVEL_CANCELLED = "game_linguaklar_cancelled";
    static final String KIND_MATCH_APP = "game_match_invite";
    static final String KIND_MATCH_PUSH = "game_match";
    static final String CATEGORY = "game";
    static final int LEVEL_RECIPIENTS = 2000;
    static final int LEVEL_PUSHES = 200;
    static final int MATCH_ONLINE = 20;
    static final int MATCH_OFFLINE = 10;
    static final int DAILY_PUSHES = 2;
    static final ZoneId ZONE = ZoneId.of("Europe/Paris");
    static final LocalTime QUIET_FROM = LocalTime.of(21, 0);
    static final LocalTime QUIET_UNTIL = LocalTime.of(8, 0);
    /** Invitations à un quiz du niveau importées plus de 15 minutes après son début : sans objet. */
    static final Duration LEVEL_STALE = Duration.ofMinutes(15);
    /** Invitations d'une partie rapide importées trop tard : la salle a déjà avancé. */
    static final Duration MATCH_ONLINE_STALE = Duration.ofSeconds(60);
    static final Duration MATCH_OFFLINE_STALE = Duration.ofMinutes(2);
    /** Invitation push d'une partie rapide : gardée 3 minutes (file et service push). */
    static final Duration MATCH_PUSH_TTL = Duration.ofMinutes(3);
    /** Avis et push d'un quiz du niveau : gardés 30 minutes dans la file et chez le service push. */
    static final Duration LEVEL_PUSH_TTL = Duration.ofMinutes(30);
    /** Invitations gardées 7 jours (limite quotidienne, « jamais deux fois »), puis purgées par le traitement. */
    static final Duration KEEP = Duration.ofDays(7);
    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("H", Locale.FRENCH);
    private static final DateTimeFormatter MINUTES = DateTimeFormatter.ofPattern("mm", Locale.FRENCH);

    private LiveInviteRules() {}

    // ——— EVO-154 : parties en direct de tous les jeux et défis en direct d'un camarade ———

    /** Salle d'une partie rapide d'un jeu d'Apprentissage (mêmes invitations progressives que le quiz). */
    static final String GAME_MATCH_WAITING = "learning.live_match_waiting";
    static final Set<String> DUEL_INVITED = Set.of("assessment.live_duel_invited", "learning.live_duel_invited");
    static final Set<String> DUEL_DECLINED = Set.of("assessment.live_duel_declined", "learning.live_duel_declined");
    static final Set<String> DUEL_MISSED = Set.of("assessment.live_duel_missed", "learning.live_duel_missed");
    static final String KIND_DUEL_INVITE = "game_duel_invite";
    static final String KIND_DUEL_DECLINED = "game_duel_declined";
    static final String KIND_DUEL_MISSED = "game_duel_missed";
    /** Défi en direct : le camarade a 2 minutes pour accepter ; l'avis importé plus tard et la notification sont sans objet. */
    static final Duration DUEL_WINDOW = Duration.ofMinutes(2);
    /** Noms des jeux dans les avis (« quiz » pour le quiz en direct ; les autres comme dans « Jeux »). */
    static final Map<String, String> GAME_NAMES = Map.ofEntries(Map.entry("quiz", "quiz"),
            Map.entry("match", "Relier les mots"), Map.entry("typing", "Écrire le mot"), Map.entry("listening", "Écoute"),
            Map.entry("speed", "Contre-la-montre"), Map.entry("memory", "Paires cachées"),
            Map.entry("articles", "Der, die, das chrono"), Map.entry("sentence", "Phrase en désordre"),
            Map.entry("genders", "Genre avancé"), Map.entry("plurals", "Pluriels"),
            Map.entry("cases", "Prépositions et cas"), Map.entry("verbs", "Verbes"),
            Map.entry("categories", "Stadt, Land, Fluss"), Map.entry("conjugation", "Conjugaison"),
            Map.entry("declension", "Déclinaison"), Map.entry("letters", "Moisson de mots"),
            Map.entry("longest", "Mot-fleuve"), Map.entry("anagrams", "Lettres mêlées"));

    static boolean handles(String type) {
        return LEVEL_OPENED.equals(type) || LEVEL_CANCELLED.equals(type) || MATCH_WAITING.equals(type)
                || GAME_MATCH_WAITING.equals(type) || duel(type);
    }

    static boolean duel(String type) {
        return DUEL_INVITED.contains(type) || DUEL_DECLINED.contains(type) || DUEL_MISSED.contains(type);
    }

    /** Jeu connu (quiz par défaut : événements d'EVO-141 sans jeu). */
    static String game(String value) {
        return value == null || value.isBlank() || !GAME_NAMES.containsKey(value) ? "quiz" : value;
    }

    /** Lien d'une invitation : le quiz garde l'adresse d'EVO-141 ; un autre jeu ajoute {@code &jeu=}. */
    static String matchLink(String matchId, String game) {
        return "quiz".equals(game(game)) ? matchLink(matchId) : matchLink(matchId) + "&jeu=" + game(game);
    }

    /*
     * Textes des parties rapides et des défis en direct : chaque phrase est écrite en entier (une par jeu ou par cas), les
     * parties variables étant un niveau, un nombre, un nom de jeu entre parenthèses ou un nom court en tête : pas
     * d'élision à calculer (« de Écoute »), et une traduction anglaise par phrase (i18n, `{0}` traduit à son tour).
     */

    /** « Un élève du niveau A2 lance une partie rapide de quiz (10 questions) : … » ou « … une partie rapide (Écoute) : … ». */
    static String matchAppBody(String level, String game, int questions) {
        String known = game(game);
        if ("quiz".equals(known)) {
            return "Un élève du niveau " + level + " lance une partie rapide de quiz (" + Math.max(1, questions)
                    + " questions) : rejoignez-le maintenant.";
        }
        return "Un élève du niveau " + level + " lance une partie rapide (" + GAME_NAMES.get(known) + ") : rejoignez-le maintenant.";
    }

    /** Texte poussé (aucun texte privé) : « Un élève du niveau A1 vous attend pour une partie rapide (Écoute). ». */
    static String matchPushBody(String level, String game, int questions) {
        String known = game(game);
        if ("quiz".equals(known)) {
            return "Un élève du niveau " + level + " vous attend pour une partie rapide de quiz (" + Math.max(1, questions) + " questions).";
        }
        return "Un élève du niveau " + level + " vous attend pour une partie rapide (" + GAME_NAMES.get(known) + ").";
    }

    /** « Léa M. vous défie en direct » ; sans nom : « Un camarade vous défie en direct ». */
    static String duelTitle(String launcherName) {
        if (launcherName == null || launcherName.isBlank()) return "Un camarade vous défie en direct";
        return launcherName.strip() + " vous défie en direct";
    }

    /** « Quiz de 10 questions (niveau A2) : … » ou « Der, die, das chrono (niveau A2) : … ». */
    static String duelBody(String game, String level, int questions) {
        String known = game(game);
        if ("quiz".equals(known)) {
            return "Quiz de " + Math.max(1, questions) + " questions (niveau " + level + ") : vous avez 2 minutes pour accepter.";
        }
        return GAME_NAMES.get(known) + " (niveau " + level + ") : vous avez 2 minutes pour accepter.";
    }

    static String declinedTitle(String inviteeName) {
        String who = inviteeName == null || inviteeName.isBlank() ? "Votre camarade" : inviteeName.strip();
        return who + " a refusé votre défi en direct";
    }

    static String missedTitle(String inviteeName) {
        String who = inviteeName == null || inviteeName.isBlank() ? "Votre camarade" : inviteeName.strip();
        return who + " n’a pas répondu à votre défi en direct";
    }

    static String declinedBody() {
        return "Envoyez plutôt un défi en différé, à relever quand ce sera possible.";
    }

    static String missedBody() {
        return "Pas de réponse en 2 minutes : envoyez plutôt un défi en différé, à relever quand ce sera possible.";
    }

    /** Après un refus ou un délai passé : profil du camarade, choix du défi en différé ouvert (même jeu sauf le quiz). */
    static String delayedLink(String inviteeId, String game) {
        String known = game(game);
        return "/espace/camarades/" + inviteeId + "?defi=differe" + ("quiz".equals(known) ? "" : "&jeu=" + known);
    }

    /** Heures calmes (de 21 h à 8 h, Paris) : aucune invitation push à une partie rapide. */
    static boolean quiet(OffsetDateTime now) {
        LocalTime time = now.atZoneSameInstant(ZONE).toLocalTime();
        return !time.isBefore(QUIET_FROM) || time.isBefore(QUIET_UNTIL);
    }

    /** Début du jour (Paris) de cet instant : point de départ de la limite quotidienne. */
    static OffsetDateTime dayStart(OffsetDateTime now) {
        ZonedDateTime local = now.atZoneSameInstant(ZONE);
        return local.toLocalDate().atStartOfDay(ZONE).toOffsetDateTime().withOffsetSameInstant(java.time.ZoneOffset.UTC);
    }

    /**
     * Destinataires, dans l'ordre donné (les plus récemment actifs d'abord), sans les exclus (joueurs de la salle, déjà
     * invités, catégorie « Jeux et défis » masquée), {@code limit} au plus.
     */
    static List<UUID> pick(List<UUID> candidates, Collection<UUID> excluded, int limit) {
        List<UUID> picked = new ArrayList<>();
        for (UUID candidate : candidates) {
            if (picked.size() >= limit) break;
            if (candidate == null || excluded.contains(candidate) || picked.contains(candidate)) continue;
            picked.add(candidate);
        }
        return picked;
    }

    /**
     * Invitations push d'une partie rapide : aucune en heures calmes ; sinon les candidats (déjà triés et filtrés) qui
     * ont reçu moins de {@link #DAILY_PUSHES} invitations push aujourd'hui, {@link #MATCH_OFFLINE} au plus.
     */
    static List<UUID> pushable(List<UUID> candidates, Map<UUID, Integer> sentToday, Collection<UUID> excluded,
                               OffsetDateTime now) {
        if (quiet(now)) return List.of();
        List<UUID> allowed = candidates.stream().filter(id -> sentToday.getOrDefault(id, 0) < DAILY_PUSHES).toList();
        return pick(allowed, excluded, MATCH_OFFLINE);
    }

    /** Catégorie masquée par le destinataire. */
    static boolean muted(Set<String> categories) {
        return categories != null && categories.contains(CATEGORY);
    }

    /** Invitation encore utile à cet instant ? (événement importé tard : rien) */
    static boolean fresh(String type, String stage, OffsetDateTime occurredAt, OffsetDateTime startsAt, OffsetDateTime now) {
        if (DUEL_INVITED.contains(type)) return now.isBefore(occurredAt.plus(DUEL_WINDOW));
        return switch (type) {
            case LEVEL_OPENED -> startsAt == null || now.isBefore(startsAt.plus(LEVEL_STALE));
            case MATCH_WAITING, GAME_MATCH_WAITING ->
                    now.isBefore(occurredAt.plus("offline".equals(stage) ? MATCH_OFFLINE_STALE : MATCH_ONLINE_STALE));
            default -> true;
        };
    }

    /** « 19 h », « 18 h 30 » (heure de Paris). */
    static String hour(OffsetDateTime at) {
        ZonedDateTime local = at.atZoneSameInstant(ZONE);
        return local.getMinute() == 0 ? local.format(HOUR) + " h" : local.format(HOUR) + " h " + local.format(MINUTES);
    }

    static String levelLink(String gameId) {
        return "/espace/jeux/quiz-linguaklar?partie=" + gameId;
    }

    static String matchLink(String matchId) {
        return "/espace/jeux/partie-rapide?invitation=" + matchId;
    }

    static String levelTitle(OffsetDateTime startsAt) {
        return "Quiz LinguaKlar à " + hour(startsAt);
    }

    static String levelBody(String level, int questions) {
        return "Quiz du niveau " + level + ", " + questions + " questions : la salle est ouverte, rejoignez-la.";
    }

    static String cancelledBody(String level, OffsetDateTime startsAt) {
        return "Le quiz du niveau " + level + " prévu à " + hour(startsAt) + " n’aura pas lieu.";
    }

    static String matchAppTitle() {
        return "Partie rapide : un élève vous attend";
    }

    static String matchPushTitle() {
        return "Partie rapide en attente";
    }
}
