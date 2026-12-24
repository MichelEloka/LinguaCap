package org.linguacap.learning;

import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;

/**
 * Jeux de classement (EVO-158), sans base : testés unitairement. L'élève range chaque élément dans la bonne case ; après
 * chaque réponse, le serveur donne la bonne case, la forme juste et la règle en une ou deux phrases simples (exceptions
 * courantes comprises). Tout vient des cours LinguaKlar publiés (réservoir des jeux, {@link GamePools}) : les règles ne
 * retiennent un mot que si elles savent l'expliquer et que la réponse du cours le confirme.
 * <ul>
 *   <li>{@link #GENDERS} (Genre avancé) : der, die ou das d'après la terminaison, le dernier mot d'un nom composé, le sens
 *   (jours, mois, saisons…) ou le verbe d'origine ({@link SortGenders}) ;</li>
 *   <li>{@link #PLURALS} (Pluriels) : formation du pluriel, -e, ¨-e, -er, ¨-er, -(e)n, -s, sans terminaison ou ¨ seul
 *   ({@link SortPlurals}) ;</li>
 *   <li>{@link #CASES} (Prépositions et cas) : accusatif, datif, génitif ou préposition mixte, pour une préposition, une
 *   rection (« warten auf … »), un verbe et son complément, ou un groupe d'une phrase du cours ({@link SortCases}) ;</li>
 *   <li>{@link #VERBS} (Verbes) : séparable ou non, parfait avec haben ou sein, fort, faible ou mixte, par blocs
 *   ({@link SortVerbs}).</li>
 * </ul>
 * Une manche : 12 éléments (8 au moins), répartis entre les types de règles et les cases ; 10 points par bonne réponse
 * (Genre avancé : −5 par erreur), une réponse par élément, vérifiée tout de suite, temps limité par élément (12 s pour le
 * genre, 15 s sinon ; temps écoulé : réponse fausse).
 */
final class SortGames {
    static final String GENDERS = GameRules.GENDERS;
    static final String PLURALS = GameRules.PLURALS;
    static final String CASES = GameRules.CASES;
    static final String VERBS = GameRules.VERBS;
    static final List<String> GAMES = List.of(GENDERS, PLURALS, CASES, VERBS);
    /** Éléments d'une manche seule ou d'une partie en direct. */
    static final int ROUND_ITEMS = 12;
    /** Éléments au moins : en dessous, le jeu n'est pas proposé. */
    static final int MIN_ITEMS = 8;
    /** Éléments gardés au moins quand l'équipe en retire à l'aperçu d'un défi LinguaKlar. */
    static final int MIN_KEPT = 6;
    /** Éléments d'une manche sur tout le niveau ou d'un défi, par longueur (courte, normale, longue). */
    static final int[] LENGTHS = {8, 12, 20};
    static final int GENDER_SECONDS = 12;
    static final int SECONDS = 15;
    static final int GENDER_PENALTY = -5;
    /** Exceptions au plus dans une manche de Genre avancé (sur 12 ; une sur six). */
    static final int EXCEPTIONS_PER = 6;

    private SortGames() {}

    static boolean is(String game) {
        return game != null && GAMES.contains(game);
    }

    /** Secondes pour répondre à un élément. */
    static int seconds(String game) {
        return GENDERS.equals(game) ? GENDER_SECONDS : SECONDS;
    }

    /** Points d'une erreur : −5 pour Genre avancé, 0 sinon. */
    static int perWrong(String game) {
        return GENDERS.equals(game) ? GENDER_PENALTY : 0;
    }

    /** Candidat : élément prêt (sans identifiant), bloc (type de règle ou de question), bonne case, clé (un mot une fois). */
    record Candidate(String key, String block, String answer, Item item) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Tirages

    /**
     * Tirage d'une manche : mots des réservoirs (seen : clés « lexicon|NIVEAU/module/entrée » des mots déjà vus, null
     * pour tout le niveau), {@code wanted} éléments au plus, {@code min} au moins ; null si les cours n'en donnent pas
     * assez (ou une seule case).
     */
    static List<Item> draw(String game, Collection<GamePools.Pool> pools, Set<String> seen, int wanted, int min,
                           Random random) {
        return draw(game, pools, seen, List.of(), wanted, min, random);
    }

    /**
     * Tirage avec, pour les règles, les mots des cours des niveaux d'avant ({@code earlier} : un nom composé de B2 se
     * reconnaît à un nom vu en A1, le genre d'un nom d'une phrase aussi).
     */
    static List<Item> draw(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                           Collection<GamePools.Pool> earlier, int wanted, int min, Random random) {
        if (!is(game) || pools == null || pools.isEmpty()) return null;
        List<GamePools.Word> before = new ArrayList<>();
        for (GamePools.Pool pool : earlier == null ? List.<GamePools.Pool>of() : earlier) {
            if (pool != null && pool.words() != null) before.addAll(pool.words());
        }
        List<Candidate> candidates = new ArrayList<>();
        for (GamePools.Pool pool : pools) {
            if (pool == null) continue;
            List<GamePools.Word> known = new ArrayList<>(pool.words());
            known.addAll(before);
            Lexicon lexicon = Lexicon.of(known);
            List<GamePools.Word> words = pool.words().stream().filter(word -> seen == null || seen.contains(key(pool, word)))
                    .toList();
            List<GamePools.Sentence> sentences = pool.sentences() == null ? List.of() : pool.sentences().stream()
                    .filter(sentence -> seen == null || seen(pool, sentence, seen)).toList();
            candidates.addAll(candidates(game, words, sentences, lexicon));
        }
        return pick(game, candidates, wanted, min, random);
    }

    /** Tirage sur des contenus sans réservoir (lexique des modules) : genre et pluriel seulement. */
    static List<Item> draw(String game, Collection<Content> contents, int wanted, int min, Random random) {
        if (!GENDERS.equals(game) && !PLURALS.equals(game)) return null;
        List<GamePools.Word> words = words(contents);
        return pick(game, candidates(game, words, List.of(), Lexicon.of(words)), wanted, min, random);
    }

    /** Mots des règles tirés de contenus (lexique des modules) ; aussi pour la règle de genre de Der, die, das chrono. */
    static List<GamePools.Word> words(Collection<Content> contents) {
        List<GamePools.Word> words = new ArrayList<>();
        for (Content content : contents) {
            if (content.word() == null || content.translation() == null) continue;
            words.add(new GamePools.Word(content.ref(), content.moduleId(), content.entryId(), content.word(),
                    content.article(), content.plural(), content.partOfSpeech(), content.translation(),
                    content.translationEn(), content.example(), null, List.of(), (int) Math.min(Integer.MAX_VALUE,
                    Math.max(0, content.order()))));
        }
        return words;
    }

    /** Tous les éléments que les règles savent expliquer. */
    static List<Candidate> candidates(String game, List<GamePools.Word> words, List<GamePools.Sentence> sentences,
                                      Lexicon lexicon) {
        return switch (game) {
            case GENDERS -> SortGenders.candidates(words, lexicon);
            case PLURALS -> SortPlurals.candidates(words);
            case CASES -> SortCases.candidates(words, sentences, lexicon);
            case VERBS -> SortVerbs.candidates(words, lexicon);
            default -> List.of();
        };
    }

    /** Le jeu se joue-t-il sur ces réservoirs (au moins {@link #MIN_ITEMS} éléments, deux cases) ? */
    static boolean available(String game, Collection<GamePools.Pool> pools, Set<String> seen) {
        return draw(game, pools, seen, MIN_ITEMS, MIN_ITEMS, new Random(0)) != null;
    }

    /**
     * Choix des éléments : un mot une fois, à tour de rôle entre les blocs (types de règles, types de question) puis entre
     * les cases de chaque bloc, pour une manche variée ; Verbes : blocs gardés dans l'ordre (séparable, auxiliaire, fort
     * ou faible), chacun avec deux réponses différentes au moins ; identifiants k1, k2…
     */
    static List<Item> pick(String game, List<Candidate> candidates, int wanted, int min, Random random) {
        Map<String, Candidate> unique = new LinkedHashMap<>();
        for (Candidate candidate : candidates) unique.putIfAbsent(candidate.key(), candidate);
        List<Candidate> list = new ArrayList<>(unique.values());
        Collections.shuffle(list, random);
        Map<String, Map<String, Deque<Candidate>>> blocks = new LinkedHashMap<>();
        for (Candidate candidate : list) {
            blocks.computeIfAbsent(candidate.block(), key -> new LinkedHashMap<>())
                    .computeIfAbsent(candidate.answer(), key -> new ArrayDeque<>()).add(candidate);
        }
        List<String> order;
        if (VERBS.equals(game)) {
            order = new ArrayList<>(SortVerbs.BLOCKS.stream().filter(blocks::containsKey).toList());
            order.removeIf(block -> blocks.get(block).size() < 2 || size(blocks.get(block)) < SortVerbs.BLOCK_MIN);
        } else {
            order = cycle(game, blocks.keySet());
        }
        int exceptionsLeft = GENDERS.equals(game) ? Math.max(1, wanted / EXCEPTIONS_PER) : Integer.MAX_VALUE;
        Map<String, Integer> turn = new HashMap<>();
        List<Candidate> picked = new ArrayList<>();
        Set<String> verbs = new HashSet<>();
        boolean progress = true;
        while (picked.size() < wanted && progress) {
            progress = false;
            for (String block : order) {
                if (picked.size() >= wanted) break;
                if (SortGenders.EXCEPTION.equals(block) && GENDERS.equals(game) && exceptionsLeft <= 0) continue;
                Candidate next = next(blocks.get(block), turn, block, verbs);
                if (next == null) continue;
                picked.add(next);
                if (SortGenders.EXCEPTION.equals(block)) exceptionsLeft--;
                if (VERBS.equals(game)) verbs.add(SortVerbs.verbKey(next));
                progress = true;
            }
        }
        if (picked.size() < min || picked.stream().map(Candidate::answer).distinct().count() < 2) return null;
        List<Candidate> arranged = new ArrayList<>(picked);
        if (VERBS.equals(game)) {
            List<String> blockOrder = order;
            arranged.sort(java.util.Comparator.comparingInt(candidate -> blockOrder.indexOf(candidate.block())));
        } else {
            Collections.shuffle(arranged, random);
        }
        List<Item> items = new ArrayList<>();
        for (Candidate candidate : arranged) items.add(candidate.item().withId("k" + (items.size() + 1)));
        return List.copyOf(items);
    }

    /**
     * Tour des blocs : Genre avancé donne plus de place aux terminaisons (3) et aux noms composés (2) ; Prépositions et
     * cas, aux prépositions, aux rections et aux groupes des phrases (2) ; un tour chacun sinon.
     */
    static List<String> cycle(String game, Collection<String> present) {
        Map<String, Integer> weights = switch (game) {
            case GENDERS -> Map.of(SortGenders.ENDING, 3, SortGenders.COMPOUND, 2);
            case CASES -> Map.of(SortCases.PREPOSITION, 2, SortCases.RECTION, 2, SortCases.GROUP, 2);
            default -> Map.of();
        };
        int rounds = weights.values().stream().mapToInt(Integer::intValue).max().orElse(1);
        List<String> order = new ArrayList<>();
        for (int round = 0; round < rounds; round++) {
            for (String block : present) if (weights.getOrDefault(block, 1) > round) order.add(block);
        }
        return order;
    }

    private static int size(Map<String, Deque<Candidate>> answers) {
        return answers.values().stream().mapToInt(Deque::size).sum();
    }

    /** Élément suivant d'un bloc : chaque case à son tour ; pour Verbes, jamais deux fois le même verbe. */
    private static Candidate next(Map<String, Deque<Candidate>> answers, Map<String, Integer> turn, String block,
                                  Set<String> verbs) {
        List<String> keys = new ArrayList<>(answers.keySet());
        int start = turn.getOrDefault(block, 0);
        for (int step = 0; step < keys.size(); step++) {
            String answer = keys.get((start + step) % keys.size());
            Deque<Candidate> queue = answers.get(answer);
            while (!queue.isEmpty()) {
                Candidate candidate = queue.poll();
                if (!verbs.isEmpty() && verbs.contains(SortVerbs.verbKey(candidate))) continue;
                turn.put(block, start + step + 1);
                return candidate;
            }
        }
        return null;
    }

    /** Clé de carte du mot d'un réservoir (celle du lexique du jeu de cartes). */
    static String key(GamePools.Pool pool, GamePools.Word word) {
        return CardRules.sourceKey(CardRules.LEXICON, CardRules.modulePrefix(pool.levelCode(), word.moduleId()) + word.entryId());
    }

    /** Phrase d'un exemple d'un mot déjà vu (les phrases des exercices ne servent que sur tout le niveau). */
    private static boolean seen(GamePools.Pool pool, GamePools.Sentence sentence, Set<String> seen) {
        if (sentence.wordRef() == null || sentence.moduleId() == null) return false;
        String ref = sentence.wordRef();
        int slash = ref.indexOf('/');
        String entry = slash < 0 ? ref : ref.substring(slash + 1);
        return seen.contains(CardRules.sourceKey(CardRules.LEXICON, CardRules.modulePrefix(pool.levelCode(),
                sentence.moduleId()) + entry));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Lexique d'un niveau

    /** Mots du cours d'un niveau, pour les règles : noms et leur genre, pluriels, infinitifs, autres mots. */
    static final class Lexicon {
        final Map<String, String> articles = new HashMap<>();
        final Map<String, String> forms = new HashMap<>();
        final Set<String> plurals = new HashSet<>();
        final Set<String> infinitives = new HashSet<>();
        final Set<String> stems = new HashSet<>();
        final Set<String> others = new HashSet<>();

        static Lexicon of(Collection<GamePools.Word> words) {
            Lexicon lexicon = new Lexicon();
            for (GamePools.Word word : words == null ? List.<GamePools.Word>of() : words) {
                if (word.word() == null) continue;
                String text = nfc(word.word()).strip();
                String lower = lower(text);
                if (word.article() != null && !text.contains(" ")) {
                    lexicon.articles.putIfAbsent(lower, word.article());
                    lexicon.forms.putIfAbsent(lower, text);
                    if (word.plural() != null && !word.plural().contains(" ")) lexicon.plurals.add(lower(word.plural()));
                    continue;
                }
                String infinitive = word.verb() != null && word.verb().infinitive() != null ? word.verb().infinitive()
                        : "verb".equals(word.partOfSpeech()) && lower.matches("(?U)(sich )?[a-zäöüß]+n") ? lower.replace("sich ", "")
                        : null;
                if (infinitive != null) {
                    String verb = lower(infinitive);
                    lexicon.infinitives.add(verb);
                    String stem = stem(verb);
                    if (stem != null && stem.length() >= 3) lexicon.stems.add(stem);
                    continue;
                }
                if (!text.contains(" ") && text.length() >= 2) lexicon.others.add(lower);
            }
            return lexicon;
        }

        /** Genre d'un nom du cours (minuscules), ou null. */
        String article(String noun) {
            return articles.get(lower(noun));
        }

        /** Forme du cours d'un nom (« Tisch » pour « tisch »). */
        String form(String noun) {
            return forms.getOrDefault(lower(noun), capitalized(noun));
        }

        /** Début d'un nom composé : un mot du cours (nom, pluriel, radical d'un verbe, adjectif…), avec ou sans liaison. */
        boolean compoundStart(String start) {
            String lower = lower(start);
            if (lower.length() < 3) return false;
            if (known(lower)) return true;
            for (String link : List.of("s", "es", "n", "en", "e", "er", "ens")) {
                if (lower.endsWith(link) && lower.length() - link.length() >= 3 && known(lower.substring(0, lower.length() - link.length()))) {
                    return true;
                }
            }
            return false;
        }

        private boolean known(String lower) {
            return articles.containsKey(lower) || plurals.contains(lower) || stems.contains(lower) || others.contains(lower);
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Outils

    static String nfc(String value) {
        return value == null ? "" : Normalizer.normalize(value, Normalizer.Form.NFC);
    }

    static String lower(String value) {
        return nfc(value).toLowerCase(Locale.GERMAN);
    }

    static String capitalized(String value) {
        if (value == null || value.isEmpty()) return "";
        return value.substring(0, 1).toUpperCase(Locale.GERMAN) + value.substring(1);
    }

    /** Radical d'un infinitif : sans -en (fahren → fahr) ou sans -n (feiern → feier) ; null sinon. */
    static String stem(String infinitive) {
        if (infinitive == null) return null;
        if (infinitive.endsWith("en") && infinitive.length() > 3) return infinitive.substring(0, infinitive.length() - 2);
        if (infinitive.endsWith("n") && infinitive.length() > 2) return infinitive.substring(0, infinitive.length() - 1);
        return null;
    }

    /**
     * Correction d'un élément manqué, à la fin de la partie : la forme juste (« die Zeitung », « mit + Dat. »), précédée
     * de la bonne case quand la forme ne la dit pas (pluriels et verbes : « ¨-er · die Häuser », « Inséparable · bezahlen »).
     */
    static String expected(String game, Item item) {
        String label = PLURALS.equals(game) || VERBS.equals(game) ? answerLabel(item) : "";
        return label.isEmpty() || item.sentence() == null ? item.sentence() : label + " · " + item.sentence();
    }

    /** Libellé de la bonne case d'un élément (« Datif », « ¨-e », « Séparable »…), ou une chaîne vide. */
    static String answerLabel(Item item) {
        if (item.options() == null || item.correctIds() == null || item.correctIds().isEmpty()) return "";
        String answer = item.correctIds().get(0);
        return item.options().stream().filter(option -> option.id().equals(answer)).map(GameRules.Choice::label)
                .findFirst().orElse("");
    }

    /** Lignes d'une explication (une par phrase traduisible), séparées par un saut de ligne. */
    static String lines(String... lines) {
        List<String> kept = new ArrayList<>();
        for (String line : lines) if (line != null && !line.isBlank()) kept.add(line);
        return String.join("\n", kept);
    }
}
