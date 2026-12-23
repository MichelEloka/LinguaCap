package org.linguacap.learning;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;

/**
 * Contenu des manches (EVO-121, EVO-123), sans base : tiré des cours déjà vus par l'élève, c'est-à-dire des sources de
 * son jeu de cartes (lexique des modules commencés, mots du carnet traduits).
 * <ul>
 *   <li>jeux de cartes : les cartes du jour choisies par l'interface (2 à 50, toutes à l'élève et lisibles) ;</li>
 *   <li>Paires : 6 paires mot ↔ traduction sans doublon de mot ni de traduction (pas d'image : le lexique n'en a pas) ;</li>
 *   <li>Der, die, das : 40 noms avec article au plus (10 au moins) ;</li>
 *   <li>Phrase en désordre : 5 exemples du lexique de 4 à 10 mots (3 au moins), avec le mot et sa traduction en indice.</li>
 * </ul>
 * Le tirage dépend de la graine de la manche (reproductible).
 */
final class GameContent {
    static final int MAX_WORD = 40;
    static final int MAX_TRANSLATION = 60;

    private GameContent() {}

    /** Contenus lisibles : mot et traduction présents, sans doublon de mot (l'ordre du cours d'abord). */
    static List<Content> readable(Collection<Content> contents) {
        Map<String, Content> byWord = new LinkedHashMap<>();
        contents.stream().filter(content -> content.word() != null && !content.word().isBlank()
                        && content.translation() != null && !content.translation().isBlank())
                .sorted(Comparator.comparingLong(Content::order).thenComparing(Content::ref))
                .forEach(content -> byWord.putIfAbsent(GameRules.wordKey(content.article(), content.word()), content));
        return List.copyOf(byWord.values());
    }

    /**
     * Cartes d'un jeu de cartes : 2 à 50 identifiants distincts de cartes de l'élève, lisibles (400 ou 404 sinon) ;
     * Associer en demande 3 au moins.
     */
    static List<Item> cardItems(String game, List<String> cardIds, List<CardRow> cards, Map<String, Content> contents) {
        if (cardIds == null || cardIds.size() < GameRules.CARD_MIN || cardIds.size() > GameRules.CARD_MAX) {
            throw HttpError.badRequest("Choisissez de 2 à 50 cartes pour ce jeu (cardIds).");
        }
        if (GameRules.MATCH.equals(game) && cardIds.size() < GameRules.MATCH_MIN) {
            throw HttpError.badRequest("Relier les mots demande au moins 3 cartes.");
        }
        Map<UUID, CardRow> owned = new LinkedHashMap<>();
        cards.forEach(card -> owned.put(card.id(), card));
        Set<String> seen = new HashSet<>();
        List<Item> items = new ArrayList<>();
        for (String value : cardIds) {
            UUID id = ChallengeRules.uuid(value);
            CardRow card = id == null ? null : owned.get(id);
            if (card == null) throw HttpError.notFound("Carte introuvable.");
            if (!seen.add(card.id().toString())) continue;
            Content content = contents == null ? null : contents.get(card.sourceKey());
            if (content == null || content.word() == null || content.word().isBlank() || content.translation() == null
                    || content.translation().isBlank()) {
                throw HttpError.conflict("Une des cartes choisies n’est plus dans le cours : rechargez vos cartes.");
            }
            items.add(Item.card(card.id().toString(), content.word(), content.article(), content.translation(),
                    content.translationEn(), content.partOfSpeech(), card.facet()));
        }
        if (items.size() < GameRules.CARD_MIN) throw HttpError.badRequest("Choisissez de 2 à 50 cartes pour ce jeu (cardIds).");
        return List.copyOf(items);
    }

    /** Six paires (douze tuiles mélangées) ; null s'il n'y a pas assez de mots différents. */
    static List<Item> memoryItems(Collection<Content> contents, Random random) {
        List<Content> pool = new ArrayList<>(readable(contents).stream()
                .filter(content -> content.word().length() <= MAX_WORD && content.translation().length() <= MAX_TRANSLATION)
                .toList());
        Collections.shuffle(pool, random);
        Set<String> translations = new HashSet<>();
        List<Content> chosen = new ArrayList<>();
        for (Content content : pool) {
            if (chosen.size() >= GameRules.MEMORY_PAIRS) break;
            if (translations.add(GameRules.translationKey(content.translation()))) chosen.add(content);
        }
        if (chosen.size() < GameRules.MEMORY_PAIRS) return null;
        List<Item> tiles = new ArrayList<>();
        for (int index = 0; index < chosen.size(); index++) {
            Content content = chosen.get(index);
            String pair = "p" + (index + 1);
            tiles.add(new Item(null, content.word(), content.article(), content.translation(), content.translationEn(),
                    null, null, "de", pair, null, null));
            tiles.add(new Item(null, content.translation(), null, content.translation(), content.translationEn(), null,
                    null, "fr", pair, null, null));
        }
        Collections.shuffle(tiles, random);
        List<Item> numbered = new ArrayList<>();
        for (int index = 0; index < tiles.size(); index++) {
            Item tile = tiles.get(index);
            numbered.add(new Item("t" + (index + 1), tile.word(), tile.article(), tile.translation(), tile.translationEn(),
                    null, null, tile.lang(), tile.pair(), null, null));
        }
        return List.copyOf(numbered);
    }

    /** Noms avec article (40 au plus, 10 au moins), mélangés ; null s'il y en a trop peu. */
    static List<Item> articleItems(Collection<Content> contents, Random random) {
        List<Content> nouns = new ArrayList<>(readable(contents).stream()
                .filter(content -> GameRules.isArticle(content.article()) && content.word().length() <= MAX_WORD).toList());
        if (nouns.size() < GameRules.ARTICLES_MIN) return null;
        Collections.shuffle(nouns, random);
        List<Item> items = new ArrayList<>();
        for (Content content : nouns.subList(0, Math.min(GameRules.ARTICLES_ITEMS, nouns.size()))) {
            items.add(new Item("n" + (items.size() + 1), content.word(), content.article(), content.translation(),
                    content.translationEn(), "noun", null, null, null, null, null));
        }
        return List.copyOf(items);
    }

    /** Cinq phrases (3 au moins) tirées des exemples du lexique ; null s'il y en a trop peu. */
    static List<Item> sentenceItems(Collection<Content> contents, Random random) {
        Map<String, Content> bySentence = new LinkedHashMap<>();
        readable(contents).stream().filter(content -> !GameRules.sentenceWords(content.example()).isEmpty())
                .forEach(content -> bySentence.putIfAbsent(GameRules.normalizeSentence(content.example()), content));
        List<Content> pool = new ArrayList<>(bySentence.values());
        if (pool.size() < GameRules.SENTENCES_MIN) return null;
        Collections.shuffle(pool, random);
        List<Item> items = new ArrayList<>();
        for (Content content : pool.subList(0, Math.min(GameRules.SENTENCES, pool.size()))) {
            List<String> words = GameRules.sentenceWords(content.example());
            String hint = (content.article() == null ? "" : content.article() + " ") + content.word();
            items.add(new Item("s" + (items.size() + 1), hint, content.article(), content.translation(),
                    content.translationEn(), null, null, null, null, GameRules.shuffledTokens(words, random),
                    GameRules.normalizeSentence(content.example())));
        }
        return List.copyOf(items);
    }

    /** Nombre de cartes actives pour savoir si les jeux de cartes sont ouverts (4 au moins). */
    static boolean cardGamesOpen(int activeCards) {
        return activeCards >= 4;
    }
}
