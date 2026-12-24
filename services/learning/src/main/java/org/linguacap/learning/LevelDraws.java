package org.linguacap.learning;

import java.util.Collection;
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
 *   <li>Phrase en désordre : 3, 5 ou 8 phrases (exemples du lexique et phrases des exercices) ;</li>
 *   <li>jeux de classement (EVO-158 : Genre avancé, Pluriels, Prépositions et cas, Verbes) : 8, 12 ou 20 éléments
 *   ({@link SortGames}), 8 au moins quand le niveau en a moins ; les mots des niveaux d'avant ({@code earlier}) aident
 *   les règles (noms composés, genre des noms d'une phrase) ;</li>
 *   <li>jeux de grille (EVO-159) : Stadt, Land, Fluss en 4, 5 ou 6 colonnes, Conjugaison en 2, 4 ou 6 tableaux,
 *   Déclinaison en 2, 3 ou 4 tableaux ({@link GridGames}), les mots des niveaux d'avant compris ;</li>
 *   <li>jeux de lettres (EVO-160) : Moisson de mots en un tirage, Mot-fleuve en 3, 5 ou 8 tirages, Lettres mêlées en 5,
 *   8 ou 12 mots ({@link LetterGames}), mots acceptés du lexique LinguaKlar jusqu'au niveau.</li>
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
            case GameRules.GENDERS, GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> SortGames.LENGTHS[index];
            case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION -> GridGames.count(game, index);
            case GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS -> LetterGames.count(game, index);
            default -> new int[] {5, 10, 15}[index];
        };
    }

    /**
     * Manche « sur tout le niveau » (EVO-157, hors Paires cachées) : la longueur de la partie seule, pour des records
     * comparables (EVO-147 : Der, die, das chrono en 40 noms au plus, {@link GameRules#ARTICLES_ITEMS}, tous ceux du
     * niveau s'il en a moins, 10 au moins) ; la longueur normale pour les autres jeux ; null si le réservoir ne suffit pas.
     */
    static Draw soloDraw(String game, GamePools.Pool pool, Collection<GamePools.Pool> earlier, Lexicon.Extras extras, long seed) {
        return draw(game, GameRules.ARTICLES.equals(game) ? LONG : NORMAL, pool, earlier, extras, new Random(seed));
    }

    /** Tirage d'un jeu dans le réservoir ; null si le réservoir ne suffit pas pour ce jeu à cette longueur. */
    static Draw draw(String game, String length, GamePools.Pool pool, Random random) {
        return draw(game, length, pool, List.of(), random);
    }

    /** Tirage avec les réservoirs des niveaux d'avant, pour les règles des jeux de classement. */
    static Draw draw(String game, String length, GamePools.Pool pool, Collection<GamePools.Pool> earlier, Random random) {
        return draw(game, length, pool, earlier, Lexicon.Extras.NONE, random);
    }

    /**
     * Tirage avec les lignes du lexique LinguaKlar (EVO-160) : mots de l'équipe et signalements acceptés (Stadt, Land,
     * Fluss, jeux de lettres), mots des cours masqués écartés.
     */
    static Draw draw(String game, String length, GamePools.Pool pool, Collection<GamePools.Pool> earlier,
                     Lexicon.Extras extras, Random random) {
        if (pool == null) return null;
        int count = count(game, length);
        if (SortGames.is(game)) {
            List<Item> sorted = SortGames.draw(game, List.of(pool), null, earlier, count,
                    Math.min(count, SortGames.MIN_ITEMS), random);
            return sorted == null ? null : new Draw(sorted, Map.of());
        }
        if (GridGames.is(game)) {
            List<Item> grid = GridGames.draw(game, List.of(pool), null, earlier, extras, count,
                    Math.min(count, GridGames.minimum(game)), random);
            return grid == null ? null : new Draw(grid, Map.of());
        }
        if (LetterGames.is(game)) {
            List<Item> letters = LetterGames.draw(game, List.of(pool), null, earlier, extras, count,
                    Math.min(count, LetterGames.minimum(game)), random);
            return letters == null ? null : new Draw(letters, Map.of());
        }
        List<Content> contents = GamePools.contents(pool);
        Map<String, String> sources = new LinkedHashMap<>();
        List<Item> items = switch (game) {
            case GameRules.MEMORY -> GameContent.memoryItems(contents, random, count);
            case GameRules.ARTICLES -> GameContent.articleItems(contents, random, count);
            case GameRules.SENTENCE -> GameContent.poolSentenceItems(pool, earlier, random, count);
            case GameRules.MATCH, GameRules.TYPING, GameRules.LISTENING, GameRules.SPEED ->
                    LiveRaceContent.cards(game, contents, random, sources, count, GameRules.SPEED.equals(game) ? 10 : 5);
            default -> null;
        };
        return items == null || items.isEmpty() ? null : new Draw(items, Map.copyOf(sources));
    }

    /** Jeu jouable sur ce réservoir (longueur courte). */
    static boolean available(String game, GamePools.Pool pool) {
        return available(game, pool, List.of());
    }

    static boolean available(String game, GamePools.Pool pool, Collection<GamePools.Pool> earlier) {
        return available(game, pool, earlier, Lexicon.Extras.NONE);
    }

    static boolean available(String game, GamePools.Pool pool, Collection<GamePools.Pool> earlier, Lexicon.Extras extras) {
        return draw(game, SHORT, pool, earlier, extras, new Random(0)) != null;
    }

    /** Jeux jouables sur ce réservoir, dans l'ordre des jeux. */
    static List<String> availableGames(GamePools.Pool pool) {
        return availableGames(pool, List.of());
    }

    /** Jeux jouables sur ce réservoir, les mots des niveaux d'avant aidant les règles des jeux de classement. */
    static List<String> availableGames(GamePools.Pool pool, Collection<GamePools.Pool> earlier) {
        return availableGames(pool, earlier, Lexicon.Extras.NONE);
    }

    /** Jeux jouables, avec les lignes du lexique LinguaKlar (EVO-160). */
    static List<String> availableGames(GamePools.Pool pool, Collection<GamePools.Pool> earlier, Lexicon.Extras extras) {
        return GAMES.stream().filter(game -> available(game, pool, earlier, extras)).toList();
    }
}
