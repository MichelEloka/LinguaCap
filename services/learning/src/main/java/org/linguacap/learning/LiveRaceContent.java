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
 * Tirage commun d'une partie en direct (EVO-154), sans base : le lexique du niveau de la partie (modules publiés du
 * niveau, dans l'ordre du cours), mélangé avec la graine de la partie. Les jeux de cartes en direct ne jouent pas les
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

    /** Tirage du jeu ; 409 si le lexique du niveau ne suffit pas. */
    static LiveRaceStore.Draw draw(String game, Collection<Content> contents, String levelCode, long seed) {
        Random random = new Random(seed);
        List<Item> items;
        Map<String, String> sources = new LinkedHashMap<>();
        switch (game) {
            case GameRules.MEMORY -> items = GameContent.memoryItems(contents, random);
            case GameRules.ARTICLES -> items = GameContent.articleItems(contents, random);
            case GameRules.SENTENCE -> items = GameContent.sentenceItems(contents, random);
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
        List<Content> pool = new ArrayList<>(GameContent.readable(contents).stream()
                .filter(content -> content.word().length() <= GameContent.MAX_WORD
                        && content.translation().length() <= GameContent.MAX_TRANSLATION)
                .toList());
        Collections.shuffle(pool, random);
        Set<String> translations = new HashSet<>();
        List<Item> items = new ArrayList<>();
        int wanted = LiveRaceRules.itemCount(game);
        String facet = GameRules.TYPING.equals(game) ? "recall" : "meaning";
        for (Content content : pool) {
            if (items.size() >= wanted) break;
            if (!translations.add(GameRules.translationKey(content.translation()))) continue;
            String id = "c" + (items.size() + 1);
            items.add(Item.card(id, content.word(), content.article(), content.translation(), content.translationEn(),
                    content.partOfSpeech(), facet));
            sources.put(id, content.key());
        }
        return items.size() < CARD_MIN ? null : List.copyOf(items);
    }
}
