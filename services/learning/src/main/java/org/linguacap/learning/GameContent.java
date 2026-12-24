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
    /**
     * EVO-147 : textes d'une carte de Paires cachées (mot allemand, traduction française, traduction anglaise de
     * l'interface en anglais), assez courts pour s'écrire en grand sur une carte, même à dix paires sur un téléphone.
     */
    static final int MEMORY_WORD = 24;
    static final int MEMORY_TRANSLATION = 32;
    static final int MEMORY_TRANSLATION_EN = 40;

    /**
     * EVO-147, Écrire le mot : un mot ou une locution courte s'écrit (32 caractères, quatre mots au plus par forme, « Wie spät ist es? ») ; une
     * phrase à compléter (« … ») ou une phrase entière se traduit de plusieurs façons et n'est pas proposée.
     */
    static final int TYPING_LENGTH = 32;
    static final int TYPING_WORDS = 4;

    private GameContent() {}

    /**
     * Mot qui se prête à Écrire le mot (EVO-147) : 32 caractères au plus, sans « … », chaque forme (« Tschüss / Tschüs »)
     * de quatre mots au plus et toutes du même nombre de mots (« gut / schlecht abschneiden » se lirait mal).
     */
    static boolean typable(String word) {
        if (word == null) return false;
        String text = word.strip();
        if (text.isEmpty() || text.length() > TYPING_LENGTH || text.contains("…") || text.contains("...")) return false;
        Set<Integer> counts = new HashSet<>();
        for (String form : text.split("\\s*/\\s*")) {
            String clean = form.strip();
            if (clean.isEmpty()) return false;
            counts.add(clean.split("\\s+").length);
        }
        return counts.size() == 1 && counts.iterator().next() <= TYPING_WORDS;
    }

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
            // EVO-147 : pluriel et son du cours gardés pour la liste des mots de la fin.
            items.add(Item.card(card.id().toString(), content.word(), content.article(), content.translation(),
                    content.translationEn(), content.partOfSpeech(), card.facet(), content.plural(), content.audio()));
        }
        if (items.size() < GameRules.CARD_MIN) throw HttpError.badRequest("Choisissez de 2 à 50 cartes pour ce jeu (cardIds).");
        return List.copyOf(items);
    }

    /** Six paires (douze tuiles mélangées) ; null s'il n'y a pas assez de mots différents. */
    static List<Item> memoryItems(Collection<Content> contents, Random random) {
        return memoryItems(contents, random, GameRules.MEMORY_PAIRS);
    }

    /**
     * {@code pairs} paires (EVO-161 : longueur d'un défi ; EVO-147 : 6, 8 ou 10 au choix de l'élève) ; null s'il n'y a pas
     * assez de mots différents. La tuile allemande garde le pluriel et le segment de son du cours (EVO-147).
     */
    static List<Item> memoryItems(Collection<Content> contents, Random random, int pairs) {
        List<Content> pool = memoryPool(contents);
        Collections.shuffle(pool, random);
        Set<String> translations = new HashSet<>();
        List<Content> chosen = new ArrayList<>();
        for (Content content : pool) {
            if (chosen.size() >= pairs) break;
            if (translations.add(GameRules.translationKey(content.translation()))) chosen.add(content);
        }
        if (chosen.size() < pairs) return null;
        List<Item> tiles = new ArrayList<>();
        for (int index = 0; index < chosen.size(); index++) {
            Content content = chosen.get(index);
            String pair = "p" + (index + 1);
            String plural = content.plural() == null || content.plural().isBlank() ? null : content.plural().strip();
            tiles.add(Item.tile(content.word(), content.article(), content.translation(), content.translationEn(), "de",
                    pair, plural, content.audio()));
            tiles.add(Item.tile(content.translation(), null, content.translation(), content.translationEn(), "fr", pair,
                    null, null));
        }
        Collections.shuffle(tiles, random);
        List<Item> numbered = new ArrayList<>();
        for (int index = 0; index < tiles.size(); index++) numbered.add(tiles.get(index).withId("t" + (index + 1)));
        return List.copyOf(numbered);
    }

    /** Mots lisibles et assez courts pour une carte de Paires cachées (EVO-147 : 24, 32 et 40 caractères au plus). */
    static List<Content> memoryPool(Collection<Content> contents) {
        return new ArrayList<>(readable(contents).stream()
                .filter(content -> content.word().strip().length() <= MEMORY_WORD
                        && content.translation().strip().length() <= MEMORY_TRANSLATION
                        && (content.translationEn() == null || content.translationEn().strip().length() <= MEMORY_TRANSLATION_EN))
                .toList());
    }

    /**
     * EVO-147 : tailles de Paires cachées possibles avec ces mots (6, 8 ou 10 paires : autant de mots aux traductions
     * toutes différentes) ; vide s'il n'y en a pas six.
     */
    static List<Integer> memorySizes(Collection<Content> contents) {
        Set<String> translations = new HashSet<>();
        for (Content content : memoryPool(contents)) translations.add(GameRules.translationKey(content.translation()));
        return GameRules.MEMORY_SIZES.stream().filter(size -> size <= translations.size()).toList();
    }

    /** Noms avec article (40 au plus, 10 au moins), mélangés ; null s'il y en a trop peu. */
    static List<Item> articleItems(Collection<Content> contents, Random random) {
        return articleItems(contents, random, GameRules.ARTICLES_ITEMS);
    }

    /**
     * Noms avec article ({@code max} au plus, 10 au moins), mélangés ; null s'il y en a trop peu. EVO-147 : seulement les
     * noms dont l'article ne fait aucun doute ({@link ArticleNouns}) ; chaque nom garde son pluriel, le segment de son du
     * cours et la règle de son genre quand il y en a une sûre ({@link SortGenders#rule}, d'après les mots des mêmes
     * contenus : un nom composé se reconnaît à son dernier mot), servis à la fin seulement.
     */
    static List<Item> articleItems(Collection<Content> contents, Random random, int max) {
        List<Content> nouns = articleNouns(contents);
        if (nouns.size() < GameRules.ARTICLES_MIN) return null;
        Collections.shuffle(nouns, random);
        SortGames.Lexicon lexicon = SortGames.Lexicon.of(SortGames.words(contents));
        List<Item> items = new ArrayList<>();
        for (Content content : nouns.subList(0, Math.min(max, nouns.size()))) {
            String noun = SortGames.nfc(content.word()).strip();
            SortGenders.Rule rule = SortGenders.rule(noun, content.article(), lexicon);
            String plural = content.plural() == null || !content.plural().matches("(?s).*\\p{L}.*") ? null
                    : SortGames.nfc(content.plural()).strip();
            items.add(Item.noun("n" + (items.size() + 1), noun, content.article(), content.translation(),
                    content.translationEn(), plural, rule == null ? null : rule.explanation(), content.audio()));
        }
        return List.copyOf(items);
    }

    /** Der, die, das chrono jouable avec ces contenus (10 noms sûrs au moins), sans tirer la manche. */
    static boolean articlesAvailable(Collection<Content> contents) {
        return articleNouns(contents).size() >= GameRules.ARTICLES_MIN;
    }

    /** Noms lisibles admis au tirage de Der, die, das chrono (EVO-147 : {@link ArticleNouns}), dans l'ordre du cours. */
    static List<Content> articleNouns(Collection<Content> contents) {
        Set<String> conflicts = ArticleNouns.conflicting(contents);
        return new ArrayList<>(readable(contents).stream()
                .filter(content -> ArticleNouns.drawable(content.word(), content.article(), content.plural(),
                        content.translation()) && !conflicts.contains(ArticleNouns.key(content.word())))
                .toList());
    }

    /** Cinq phrases (3 au moins) tirées des exemples du lexique ; null s'il y en a trop peu. */
    static List<Item> sentenceItems(Collection<Content> contents, Random random) {
        return sentenceItems(contents, random, GameRules.SENTENCES);
    }

    /**
     * {@code count} phrases au plus (3 au moins) tirées des exemples du lexique ; null s'il y en a trop peu. EVO-147 :
     * seulement les phrases dont l'ordre attendu est le seul juste ({@link SentenceOrder}, d'après les mots et les phrases
     * des mêmes contenus), chacune avec sa règle d'ordre des mots quand elle est sûre (explanation, servie à la correction).
     */
    static List<Item> sentenceItems(Collection<Content> contents, Random random, int count) {
        Map<String, Content> bySentence = new LinkedHashMap<>();
        readable(contents).stream().filter(content -> !GameRules.sentenceWords(content.example()).isEmpty())
                .forEach(content -> bySentence.putIfAbsent(GameRules.normalizeSentence(content.example()), content));
        SentenceOrder.Context context = SentenceOrder.Context.of(SortGames.words(contents), bySentence.keySet());
        List<Content> pool = new ArrayList<>(bySentence.values().stream()
                .filter(content -> SentenceOrder.unique(GameRules.sentenceWords(content.example()), context)).toList());
        if (pool.size() < GameRules.SENTENCES_MIN) return null;
        Collections.shuffle(pool, random);
        List<Item> items = new ArrayList<>();
        for (Content content : pool.subList(0, Math.min(count, pool.size()))) {
            List<String> words = GameRules.sentenceWords(content.example());
            String hint = (content.article() == null ? "" : content.article() + " ") + content.word();
            items.add(new Item("s" + (items.size() + 1), hint, content.article(), content.translation(),
                    content.translationEn(), null, null, null, null, GameRules.shuffledTokens(words, random),
                    GameRules.normalizeSentence(content.example()), null, null, SentenceOrder.rule(words, context)));
        }
        return List.copyOf(items);
    }

    /**
     * EVO-157 : phrases du réservoir du niveau (exemples du lexique et phrases à remettre en ordre des exercices, en
     * morceaux), {@code count} au plus et 3 au moins ; indice : le mot de la phrase (avec son article) et sa traduction,
     * ou la consigne de l'exercice ; null s'il y en a trop peu. EVO-147 : seulement les phrases à un seul ordre juste
     * ({@link SentenceOrder}, d'après les mots du niveau et des niveaux d'avant), avec leur règle d'ordre des mots quand
     * elle est sûre, et la traduction anglaise du mot de l'indice (interface en anglais).
     */
    static List<Item> poolSentenceItems(GamePools.Pool pool, Collection<GamePools.Pool> earlier, Random random, int count) {
        if (pool == null) return null;
        Map<String, List<String>> byText = new LinkedHashMap<>();
        Map<String, GamePools.Sentence> sources = new LinkedHashMap<>();
        for (GamePools.Sentence sentence : pool.sentences()) {
            List<String> tokens = sentence.tokens() == null ? List.of() : sentence.tokens().stream()
                    .map(GameRules::normalizeSentence).filter(token -> !token.isEmpty()).toList();
            String text = GameRules.normalizeSentence(sentence.text());
            if (tokens.size() < 3 || tokens.size() > GameRules.SENTENCE_MAX_WORDS || text.isEmpty() || text.length() > 160
                    || !GameRules.normalizeSentence(String.join(" ", tokens)).equals(text) || byText.containsKey(text)) continue;
            byText.put(text, tokens);
            sources.put(text, sentence);
        }
        List<GamePools.Word> words = new ArrayList<>();
        if (earlier != null) earlier.forEach(before -> words.addAll(before.words()));
        words.addAll(pool.words());
        SentenceOrder.Context context = SentenceOrder.Context.of(words, byText.keySet());
        Map<String, GamePools.Word> byRef = new LinkedHashMap<>();
        pool.words().forEach(word -> { if (word.ref() != null) byRef.putIfAbsent(word.ref(), word); });
        List<String> drawable = new ArrayList<>(byText.keySet().stream()
                .filter(text -> SentenceOrder.unique(byText.get(text), context)).toList());
        if (drawable.size() < GameRules.SENTENCES_MIN) return null;
        Collections.shuffle(drawable, random);
        List<Item> items = new ArrayList<>();
        for (String text : drawable.subList(0, Math.min(count, drawable.size()))) {
            GamePools.Sentence sentence = sources.get(text);
            GamePools.Word word = sentence.hint() == null || sentence.wordRef() == null ? null : byRef.get(sentence.wordRef());
            items.add(new Item("s" + (items.size() + 1), sentence.hint() == null ? "" : sentence.hint(), null,
                    sentence.hintTranslation() == null ? "" : sentence.hintTranslation(),
                    word == null ? null : word.translationEn(), null, null, null, null,
                    GameRules.shuffledTokens(byText.get(text), random), text, null, null,
                    SentenceOrder.rule(byText.get(text), context)));
        }
        return List.copyOf(items);
    }

    /** Nombre de cartes actives pour savoir si les jeux de cartes sont ouverts (4 au moins). */
    static boolean cardGamesOpen(int activeCards) {
        return activeCards >= 4;
    }
}
