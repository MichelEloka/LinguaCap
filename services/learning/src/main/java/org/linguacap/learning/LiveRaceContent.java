package org.linguacap.learning;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.linguacap.common.HttpError;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;

/**
 * Tirage commun d'une partie en direct (EVO-154), sans base : le réservoir des jeux du niveau (EVO-157, cours publié du
 * niveau : lexique dans l'ordre du cours et phrases des exemples et des exercices), à défaut le lexique des modules
 * publiés du niveau, mélangé avec la graine de la partie. Les jeux de cartes en direct ne jouent pas les
 * cartes de chacun : tous les joueurs ont les mêmes mots (identifiants c1, c2… ; la clé du contenu de chaque mot est
 * gardée à part pour la règle des révisions). Paires cachées, Der/die/das et Phrase en désordre : mêmes tirages que les
 * manches seules ({@link GameContent}), sur le lexique du niveau.
 */
final class LiveRaceContent {
    /** Mots au moins pour un jeu de cartes en direct (Relier les mots : une manche de cinq). */
    static final int CARD_MIN = 5;

    private LiveRaceContent() {}

    static String lacking(String levelCode) {
        return "Le cours du niveau " + levelCode + " n’a pas encore assez de mots pour ce jeu en direct : choisissez-en un autre.";
    }

    /** Tirage du jeu dans le réservoir du niveau (EVO-157) ; 409 s'il ne suffit pas. */
    static LiveRaceStore.Draw draw(String game, GamePools.Pool pool, String levelCode, long seed) {
        return draw(game, pool, List.of(), levelCode, seed);
    }

    /**
     * Tirage dans le réservoir du niveau, les réservoirs des niveaux d'avant aidant les règles des jeux de classement
     * (EVO-158 : 12 éléments, 8 au moins) ; 409 s'il ne suffit pas.
     */
    static LiveRaceStore.Draw draw(String game, GamePools.Pool pool, Collection<GamePools.Pool> earlier, String levelCode,
                                   long seed) {
        return draw(game, pool, earlier, Lexicon.Extras.NONE, levelCode, seed);
    }

    /**
     * Tirage avec les lignes du lexique LinguaKlar (EVO-160) : mêmes lettres et mêmes mots acceptés pour tous les joueurs
     * (jeux de lettres, colonnes de Stadt, Land, Fluss).
     */
    static LiveRaceStore.Draw draw(String game, GamePools.Pool pool, Collection<GamePools.Pool> earlier,
                                   Lexicon.Extras extras, String levelCode, long seed) {
        Random random = new Random(seed);
        List<Content> contents = GamePools.contents(pool);
        Map<String, String> sources = new LinkedHashMap<>();
        List<Item> items = switch (game) {
            case GameRules.MEMORY -> GameContent.memoryItems(contents, random);
            case GameRules.ARTICLES -> GameContent.articleItems(contents, random);
            case GameRules.SENTENCE -> GameContent.poolSentenceItems(pool, earlier, random, GameRules.SENTENCES);
            case GameRules.GENDERS, GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> SortGames.draw(game,
                    List.of(pool), null, earlier, LiveRaceRules.itemCount(game), SortGames.MIN_ITEMS, random);
            // EVO-159 : même lettre et mêmes colonnes, mêmes tableaux pour tous les joueurs.
            case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION -> GridGames.draw(game, List.of(pool),
                    null, earlier, extras, LiveRaceRules.itemCount(game), GridGames.minimum(game), random);
            case GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS -> LetterGames.draw(game, List.of(pool), null,
                    earlier, extras, LiveRaceRules.itemCount(game), LetterGames.minimum(game), random);
            default -> cards(game, contents, random, sources);
        };
        if (items == null || items.isEmpty()) throw HttpError.conflict(lacking(levelCode));
        return new LiveRaceStore.Draw(items, sources, seed);
    }

    /**
     * Tirage du jeu sur le lexique des modules du niveau ; 409 si le lexique du niveau ne suffit pas (jeux de
     * classement : Genre avancé et Pluriels seulement, les autres demandent le réservoir ; jeux de grille : jamais).
     */
    static LiveRaceStore.Draw draw(String game, Collection<Content> contents, String levelCode, long seed) {
        Random random = new Random(seed);
        List<Item> items;
        Map<String, String> sources = new LinkedHashMap<>();
        switch (game) {
            case GameRules.MEMORY -> items = GameContent.memoryItems(contents, random);
            case GameRules.ARTICLES -> items = GameContent.articleItems(contents, random);
            case GameRules.SENTENCE -> items = GameContent.sentenceItems(contents, random);
            case GameRules.GENDERS, GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> items = SortGames.draw(game,
                    contents, LiveRaceRules.itemCount(game), SortGames.MIN_ITEMS, random);
            case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION, GameRules.LETTERS, GameRules.LONGEST,
                 GameRules.ANAGRAMS -> items = null;
            default -> items = cards(game, contents, random, sources);
        }
        if (items == null || items.isEmpty()) throw HttpError.conflict(lacking(levelCode));
        return new LiveRaceStore.Draw(items, sources, seed);
    }

    /**
     * Mots d'un jeu de cartes : lisibles, courts (40 et 60 caractères), traductions toutes différentes (une réponse
     * juste, une seule), autant que {@link LiveRaceRules#itemCount} ; null s'il y en a moins de {@link #CARD_MIN}.
     */
    static List<Item> cards(String game, Collection<Content> contents, Random random, Map<String, String> sources) {
        return cards(game, contents, random, sources, LiveRaceRules.itemCount(game), CARD_MIN);
    }

    /** Mots d'un jeu de cartes, {@code wanted} au plus et {@code min} au moins (EVO-161 : longueur d'un défi). */
    static List<Item> cards(String game, Collection<Content> contents, Random random, Map<String, String> sources, int wanted,
                            int min) {
        // EVO-147 : Écrire le mot ne tire que des mots qui s'écrivent (ni phrase à compléter, ni phrase entière).
        boolean typing = GameRules.TYPING.equals(game);
        List<Content> pool = new ArrayList<>(GameContent.readable(contents).stream()
                .filter(content -> content.word().length() <= GameContent.MAX_WORD
                        && content.translation().length() <= GameContent.MAX_TRANSLATION
                        && (!typing || GameContent.typable(content.word())))
                .toList());
        Collections.shuffle(pool, random);
        Set<String> translations = new HashSet<>();
        List<Item> items = new ArrayList<>();
        String facet = GameRules.TYPING.equals(game) ? "recall" : "meaning";
        for (Content content : pool) {
            if (items.size() >= wanted) break;
            if (!translations.add(GameRules.translationKey(content.translation()))) continue;
            String id = "c" + (items.size() + 1);
            items.add(Item.card(id, content.word(), content.article(), content.translation(), content.translationEn(),
                    content.partOfSpeech(), facet, content.plural(), content.audio()));
            sources.put(id, content.key());
        }
        if (items.size() < min) {
            sources.clear();
            return null;
        }
        return List.copyOf(items);
    }
}
