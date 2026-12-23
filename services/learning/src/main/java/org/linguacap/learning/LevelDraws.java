package org.linguacap.learning;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.linguacap.common.HttpError;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;

/**
 * Tirages sur tout le niveau (EVO-157), sans base : les éléments d'une manche pris dans le réservoir du cours publié du
 * niveau ({@link GamePools}), pour chaque jeu d'Apprentissage, avec une longueur (EVO-161 : défis LinguaKlar).
 * <ul>
 *   <li>Relier les mots, Écrire le mot, Écoute : 5, 10 ou 15 mots (traductions toutes différentes) ;</li>
 *   <li>Contre-la-montre et Der, die, das chrono (60 s) : 20, 30 ou 40 éléments ;</li>
 *   <li>Paires cachées : 4, 6 ou 8 paires (8, 12 ou 16 cartes) ;</li>
 *   <li>Phrase en désordre : 3, 5 ou 8 phrases (exemples du lexique et phrases des exercices).</li>
 * </ul>
 * Le quiz (EVO-161) ne se tire pas ici : ses questions viennent d'Évaluations (banque du niveau et cours).
 */
final class LevelDraws {
    static final String SHORT = "short";
    static final String NORMAL = "normal";
    static final String LONG = "long";
    static final List<String> LENGTHS = List.of(SHORT, NORMAL, LONG);
    /** Jeux qui se tirent du réservoir (tous ceux d'une manche, sauf le mot mystère). */
    static final List<String> GAMES = GameRules.ROUND_GAMES;
    static final Set<String> TIMED = Set.of(GameRules.SPEED, GameRules.ARTICLES);

    private LevelDraws() {}

    /** Tirage : éléments (corrigé compris) et, pour un jeu de cartes, la clé du mot de chaque élément. */
    record Draw(List<Item> items, Map<String, String> sources) {}

    static String length(String value) {
        if (value == null || value.isBlank()) return NORMAL;
        if (!LENGTHS.contains(value)) throw HttpError.badRequest("Longueur inconnue : short, normal ou long.");
        return value;
    }

    /** Nombre d'éléments d'un jeu pour une longueur (paires pour Paires cachées). */
    static int count(String game, String length) {
        int index = Math.max(0, LENGTHS.indexOf(length));
        return switch (game) {
            case GameRules.SPEED, GameRules.ARTICLES -> new int[] {20, 30, 40}[index];
            case GameRules.MEMORY -> new int[] {4, 6, 8}[index];
            case GameRules.SENTENCE -> new int[] {3, 5, 8}[index];
            case DailyRules.QUIZ -> new int[] {5, 10, 20}[index];
            default -> new int[] {5, 10, 15}[index];
        };
    }

    /** Tirage d'un jeu dans le réservoir ; null si le réservoir ne suffit pas pour ce jeu à cette longueur. */
    static Draw draw(String game, String length, GamePools.Pool pool, Random random) {
        if (pool == null) return null;
        int count = count(game, length);
        List<Content> contents = GamePools.contents(pool);
        Map<String, String> sources = new LinkedHashMap<>();
        List<Item> items = switch (game) {
            case GameRules.MEMORY -> GameContent.memoryItems(contents, random, count);
            case GameRules.ARTICLES -> GameContent.articleItems(contents, random, count);
            case GameRules.SENTENCE -> GameContent.poolSentenceItems(pool.sentences(), random, count);
            case GameRules.MATCH, GameRules.TYPING, GameRules.LISTENING, GameRules.SPEED ->
                    LiveRaceContent.cards(game, contents, random, sources, count, GameRules.SPEED.equals(game) ? 10 : 5);
            default -> null;
        };
        return items == null || items.isEmpty() ? null : new Draw(items, Map.copyOf(sources));
    }

    /** Jeu jouable sur ce réservoir (longueur courte). */
    static boolean available(String game, GamePools.Pool pool) {
        return draw(game, SHORT, pool, new Random(0)) != null;
    }

    /** Jeux jouables sur ce réservoir, dans l'ordre des jeux. */
    static List<String> availableGames(GamePools.Pool pool) {
        return GAMES.stream().filter(game -> available(game, pool)).toList();
    }
}
