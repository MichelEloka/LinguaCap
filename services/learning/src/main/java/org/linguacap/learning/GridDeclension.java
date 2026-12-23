package org.linguacap.learning;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.linguacap.common.Cefr;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridGames.Cell;
import org.linguacap.learning.GridGames.Grid;
import org.linguacap.learning.GridGames.Header;
import org.linguacap.learning.GridGames.Line;

/**
 * Déclinaison (EVO-159), sans base : testée unitairement. Systèmes fermés de la grammaire, écrits ici : article défini,
 * ein, kein, possessifs, pronoms personnels et terminaisons des adjectifs. Les cases ne demandent que l'article (ou la
 * terminaison de l'adjectif) : les noms des colonnes sont des noms des cours (au nominatif, avec leur genre), jamais
 * déclinés par le jeu. Cas du niveau : nominatif et accusatif en A1, datif dès A2, génitif dès B1 ; terminaisons des
 * adjectifs après der et ein dès A2, sans article dès B1.
 * <ul>
 *   <li>{@link #CASE} : un cas, une ligne par déterminant (der, ein, kein, un possessif) ;</li>
 *   <li>{@link #DETERMINER} : un déterminant, une ligne par cas ;</li>
 *   <li>{@link #PRONOUN} : pronoms personnels, nominatif donné ;</li>
 *   <li>{@link #ADJECTIVE} : terminaisons d'un adjectif des cours après der, après ein et kein, ou sans article.</li>
 * </ul>
 */
final class GridDeclension {
    static final String CASE = "case";
    static final String DETERMINER = "determiner";
    static final String PRONOUN = "pronoun";
    static final String ADJECTIVE = "adjective";
    static final List<String> KINDS = List.of(CASE, PRONOUN, DETERMINER, ADJECTIVE);

    static final List<String> CASES = List.of("Nominativ", "Akkusativ", "Dativ", "Genitiv");
    static final List<String> CASE_HINTS = List.of("nominatif", "accusatif", "datif", "génitif");
    static final List<String> CASE_HINTS_EN = List.of("nominative", "accusative", "dative", "genitive");
    static final List<String> GENDERS = List.of("der", "die", "das", "plural");
    static final List<String> GENDER_HINTS = List.of("masculin", "féminin", "neutre", "pluriel");
    static final List<String> GENDER_HINTS_EN = List.of("masculine", "feminine", "neuter", "plural");

    /** Article défini : cas × genre (masculin, féminin, neutre, pluriel). */
    static final List<List<String>> DEFINITE = List.of(List.of("der", "die", "das", "die"), List.of("den", "die", "das", "die"),
            List.of("dem", "der", "dem", "den"), List.of("des", "der", "des", "der"));
    /** Terminaisons de ein, kein et des possessifs : cas × genre. */
    static final List<List<String>> EIN_ENDINGS = List.of(List.of("", "e", "", "e"), List.of("en", "e", "", "e"),
            List.of("em", "er", "em", "en"), List.of("es", "er", "es", "er"));
    /** Terminaisons des adjectifs après der (faible), après ein et kein (mixte), sans article (forte). */
    static final List<List<String>> WEAK = List.of(List.of("e", "e", "e", "en"), List.of("en", "e", "e", "en"),
            List.of("en", "en", "en", "en"), List.of("en", "en", "en", "en"));
    static final List<List<String>> MIXED = List.of(List.of("er", "e", "es", "en"), List.of("en", "e", "es", "en"),
            List.of("en", "en", "en", "en"), List.of("en", "en", "en", "en"));
    static final List<List<String>> STRONG = List.of(List.of("er", "e", "es", "e"), List.of("en", "e", "es", "e"),
            List.of("em", "er", "em", "en"), List.of("en", "er", "en", "er"));

    /** Déterminant : forme de base, radical devant une terminaison (euer → eur-), libellé, pluriel possible. */
    record Determiner(String base, String stem, String hint, String hintEn, boolean plural) {
        String form(int caseIndex, int gender) {
            if (base.equals("der")) return DEFINITE.get(caseIndex).get(gender);
            if (gender == 3 && !plural) return null;
            String ending = EIN_ENDINGS.get(caseIndex).get(gender);
            return ending.isEmpty() ? base : stem + ending;
        }
    }

    static final Determiner DER = new Determiner("der", "d", "article défini", "definite article", true);
    static final Determiner EIN = new Determiner("ein", "ein", "article indéfini", "indefinite article", false);
    static final Determiner KEIN = new Determiner("kein", "kein", "article négatif", "negative article", true);
    static final List<Determiner> POSSESSIVES = List.of(
            new Determiner("mein", "mein", "mon, ma, mes", "my", true),
            new Determiner("dein", "dein", "ton, ta, tes", "your", true),
            new Determiner("sein", "sein", "son, sa, ses (à lui)", "his", true),
            new Determiner("ihr", "ihr", "son, sa, ses (à elle) ; leur", "her, their", true),
            new Determiner("unser", "unser", "notre, nos", "our", true),
            new Determiner("euer", "eur", "votre, vos", "your (plural)", true),
            new Determiner("Ihr", "Ihr", "votre, vos (politesse)", "your (formal)", true));

    /** Pronoms personnels : nominatif, accusatif, datif, et précision en français. */
    record Pronoun(String nominative, String accusative, String dative, String hint, String hintEn) {}

    static final List<Pronoun> PRONOUNS = List.of(new Pronoun("ich", "mich", "mir", "je", "I"),
            new Pronoun("du", "dich", "dir", "tu", "you"), new Pronoun("er", "ihn", "ihm", "il", "he"),
            new Pronoun("sie", "sie", "ihr", "elle", "she"), new Pronoun("es", "es", "ihm", "il, elle (neutre)", "it"),
            new Pronoun("wir", "uns", "uns", "nous", "we"), new Pronoun("ihr", "euch", "euch", "vous", "you (plural)"),
            new Pronoun("sie", "sie", "ihnen", "ils, elles", "they"),
            new Pronoun("Sie", "Sie", "Ihnen", "vous (politesse)", "you (formal)"));

    /** Noms concrets des cours pour les colonnes (objets, meubles, vêtements), par genre. */
    static final Set<String> OBJECTS = Set.of("der Tisch", "der Stuhl", "der Schreibtisch", "der Kuli", "der Bleistift",
            "der Stift", "der Schrank", "der Teppich", "der Spiegel", "der Sessel", "der Koffer", "der Rucksack",
            "der Schlüssel", "der Becher", "der Teller", "der Mantel", "der Pullover", "der Rock", "der Schuh",
            "die Lampe", "die Tasche", "die Tafel", "die Tür", "die Uhr", "die Flasche", "die Brille", "die Hose",
            "die Jacke", "das Buch", "das Heft", "das Fahrrad", "das Sofa", "das Fenster", "das Bett", "das Handy",
            "das Regal", "das Wörterbuch", "das Zelt", "das Kleid", "das Hemd");
    /**
     * Aliments des cours, pour les terminaisons sans article : au singulier, des noms sans pluriel courant (kalter
     * Kaffee, kalte Milch, kaltes Wasser) ; au pluriel, des aliments qui se comptent (kalte Kartoffeln).
     */
    static final Set<String> FOODS = Set.of("der Kaffee", "der Tee", "der Käse", "der Saft", "der Fisch", "der Kuchen",
            "der Apfelsaft", "die Milch", "die Suppe", "die Butter", "das Wasser", "das Brot", "das Fleisch",
            "das Gemüse", "das Obst");
    static final Set<String> FOOD_PLURALS = Set.of("die Tomate", "die Kartoffel", "der Apfel", "das Ei", "das Brötchen",
            "die Nudel");
    /** Adjectifs des cours qui vont avec ces objets (neu, rot…) ou ces aliments (kalt, billig), sans radical réduit. */
    static final Set<String> OBJECT_ADJECTIVES = Set.of("neu", "alt", "schön", "billig", "blau", "grün", "rot", "schwarz",
            "weiß", "dunkelblau", "praktisch", "gebraucht");
    static final Set<String> FOOD_ADJECTIVES = Set.of("kalt", "billig");

    private GridDeclension() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Noms et adjectifs des cours

    /** Nom d'une colonne : forme du cours, pluriel du cours (ou null). */
    record Noun(String word, String article, String plural) {}

    record Words(Map<String, List<Noun>> objects, Map<String, List<Noun>> foods, List<Noun> foodPlurals,
                 List<GamePools.Word> objectAdjectives, List<GamePools.Word> foodAdjectives) {
        /** Pluriels des objets (un nom de chaque genre peut fournir la colonne du pluriel). */
        List<Noun> objectPlurals() {
            List<Noun> list = new ArrayList<>();
            objects.values().forEach(nouns -> nouns.stream().filter(noun -> noun.plural() != null).forEach(list::add));
            return list;
        }
    }

    static Words words(Collection<GamePools.Pool> pools, Set<String> seen) {
        Map<String, List<Noun>> objects = new LinkedHashMap<>();
        Map<String, List<Noun>> foods = new LinkedHashMap<>();
        List<Noun> foodPlurals = new ArrayList<>();
        Map<String, GamePools.Word> objectAdjectives = new LinkedHashMap<>();
        Map<String, GamePools.Word> foodAdjectives = new LinkedHashMap<>();
        java.util.HashSet<String> known = new java.util.HashSet<>();
        for (GamePools.Pool pool : pools) {
            for (GamePools.Word word : pool.words()) {
                if (word.word() == null || !GridGames.seen(pool, word, seen)) continue;
                String text = SortGames.nfc(word.word()).strip();
                if (word.article() != null) {
                    String key = word.article() + " " + text;
                    if (!known.add(key)) continue;
                    String plural = word.plural() == null || word.plural().isBlank() || word.plural().contains(" ")
                            ? null : SortGames.nfc(word.plural()).strip();
                    Noun noun = new Noun(text, word.article(), plural);
                    if (OBJECTS.contains(key)) objects.computeIfAbsent(word.article(), k -> new ArrayList<>()).add(noun);
                    if (FOODS.contains(key)) foods.computeIfAbsent(word.article(), k -> new ArrayList<>()).add(noun);
                    if (FOOD_PLURALS.contains(key) && plural != null) foodPlurals.add(noun);
                } else if ("adjective".equals(word.partOfSpeech()) && word.translation() != null) {
                    if (OBJECT_ADJECTIVES.contains(text)) objectAdjectives.putIfAbsent(text, word);
                    if (FOOD_ADJECTIVES.contains(text)) foodAdjectives.putIfAbsent(text, word);
                }
            }
        }
        return new Words(objects, foods, List.copyOf(foodPlurals), List.copyOf(objectAdjectives.values()),
                List.copyOf(foodAdjectives.values()));
    }

    /** Colonnes : un nom par genre et un pluriel d'un autre nom ; null s'il manque un genre ou un pluriel. */
    static List<Noun> columns(Map<String, List<Noun>> byGender, List<Noun> plurals, Random random) {
        List<Noun> chosen = new ArrayList<>();
        for (String article : List.of("der", "die", "das")) {
            List<Noun> list = byGender.get(article);
            if (list == null || list.isEmpty()) return null;
            chosen.add(list.get(random.nextInt(list.size())));
        }
        List<Noun> others = plurals.stream().filter(noun -> noun.plural() != null && !chosen.contains(noun)).toList();
        if (others.isEmpty()) return null;
        chosen.add(others.get(random.nextInt(others.size())));
        return chosen;
    }

    private static List<Header> headers(List<Noun> nouns) {
        List<Header> headers = new ArrayList<>();
        for (int gender = 0; gender < 4; gender++) {
            Noun noun = nouns.get(gender);
            headers.add(new Header(gender == 3 ? noun.plural() : noun.word(), GENDER_HINTS.get(gender), GENDER_HINTS_EN.get(gender)));
        }
        return headers;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage

    static List<Item> draw(Collection<GamePools.Pool> pools, Set<String> seen, String level, int wanted, int min,
                           Random random) {
        int rank = Math.max(1, Cefr.rank(level));
        int cases = rank >= 3 ? 4 : rank >= 2 ? 3 : 2;
        Words words = words(pools, seen);
        Map<String, List<Item>> byKind = new LinkedHashMap<>();
        // Un cas par tableau (le nominatif seulement en A1, où il est la seule autre case).
        List<Integer> caseOrder = new ArrayList<>();
        for (int index = rank >= 2 ? 1 : 0; index < cases; index++) caseOrder.add(index);
        Collections.shuffle(caseOrder, random);
        for (int caseIndex : caseOrder) {
            List<Noun> nouns = columns(words.objects(), words.objectPlurals(), random);
            if (nouns == null) break;
            byKind.computeIfAbsent(CASE, key -> new ArrayList<>()).add(caseTable(caseIndex, nouns,
                    POSSESSIVES.get(random.nextInt(POSSESSIVES.size()))));
        }
        byKind.computeIfAbsent(PRONOUN, key -> new ArrayList<>()).add(pronounTable(rank >= 2));
        List<Determiner> determiners = new ArrayList<>(POSSESSIVES);
        determiners.add(KEIN);
        Collections.shuffle(determiners, random);
        for (Determiner determiner : determiners.subList(0, 3)) {
            List<Noun> nouns = columns(words.objects(), words.objectPlurals(), random);
            if (nouns == null) break;
            byKind.computeIfAbsent(DETERMINER, key -> new ArrayList<>()).add(determinerTable(determiner, cases, nouns));
        }
        if (rank >= 2) {
            List<String> types = new ArrayList<>(List.of("der", "ein"));
            if (rank >= 3) types.add("none");
            Collections.shuffle(types, random);
            for (String type : types) {
                boolean food = "none".equals(type);
                List<GamePools.Word> adjectives = food ? words.foodAdjectives() : words.objectAdjectives();
                List<Noun> nouns = food ? columns(words.foods(), words.foodPlurals(), random)
                        : columns(words.objects(), words.objectPlurals(), random);
                if (adjectives.isEmpty() || nouns == null) continue;
                GamePools.Word adjective = adjectives.get(random.nextInt(adjectives.size()));
                byKind.computeIfAbsent(ADJECTIVE, key -> new ArrayList<>()).add(adjectiveTable(type, adjective, cases, nouns));
            }
        }
        List<Item> picked = new ArrayList<>();
        boolean progress = true;
        // Types de tableaux dans un ordre tiré : chaque manche varie (cas, pronoms, déterminant, adjectif).
        List<String> kinds = new ArrayList<>(KINDS);
        Collections.shuffle(kinds, random);
        while (picked.size() < wanted && progress) {
            progress = false;
            for (String kind : kinds) {
                if (picked.size() >= wanted) break;
                List<Item> list = byKind.get(kind);
                if (list == null || list.isEmpty()) continue;
                picked.add(list.remove(0));
                progress = true;
            }
        }
        return picked.size() >= min ? List.copyOf(picked) : null;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tableaux

    /** Un cas : une ligne par déterminant (der, ein, kein, un possessif). */
    static Item caseTable(int caseIndex, List<Noun> nouns, Determiner possessive) {
        List<Determiner> rows = List.of(DER, EIN, KEIN, possessive);
        List<Line> lines = new ArrayList<>();
        int cell = 0;
        for (Determiner determiner : rows) {
            List<Cell> cells = new ArrayList<>();
            for (int gender = 0; gender < 4; gender++) {
                String form = determiner.form(caseIndex, gender);
                cells.add(form == null ? Cell.shown("c" + (++cell), "—")
                        : Cell.ask("c" + (++cell), null, form, note(determiner, caseIndex, gender)));
            }
            lines.add(new Line(determiner.base(), determiner.hint(), determiner.hintEn(), List.copyOf(cells)));
        }
        String rule = GridGames.lines(caseLine(DER, caseIndex), caseLine(EIN, caseIndex), "ein n’a pas de pluriel : on dit keine ou meine.",
                pluralLine(caseIndex));
        return Item.grid(CASES.get(caseIndex), CASE_HINTS.get(caseIndex), CASE_HINTS_EN.get(caseIndex), CASE,
                CASES.get(caseIndex), rule, Grid.table(headers(nouns), lines));
    }

    /** Un déterminant : une ligne par cas du niveau. */
    static Item determinerTable(Determiner determiner, int cases, List<Noun> nouns) {
        List<Line> lines = new ArrayList<>();
        int cell = 0;
        for (int caseIndex = 0; caseIndex < cases; caseIndex++) {
            List<Cell> cells = new ArrayList<>();
            for (int gender = 0; gender < 4; gender++) {
                String form = determiner.form(caseIndex, gender);
                cells.add(form == null ? Cell.shown("c" + (++cell), "—")
                        : Cell.ask("c" + (++cell), null, form, note(determiner, caseIndex, gender)));
            }
            lines.add(new Line(CASES.get(caseIndex), CASE_HINTS.get(caseIndex), CASE_HINTS_EN.get(caseIndex), List.copyOf(cells)));
        }
        List<String> rule = new ArrayList<>();
        if (determiner == KEIN) rule.add("kein se décline comme ein, et il a un pluriel : keine.");
        else rule.add("Les possessifs (mein, dein, sein, ihr, unser, euer) se déclinent comme kein.");
        if ("euer".equals(determiner.base())) rule.add("euer perd son e devant une terminaison : eure, euren, eurem.");
        if ("Ihr".equals(determiner.base())) rule.add("Ihr (politesse) prend toujours une majuscule.");
        for (int caseIndex = 0; caseIndex < cases; caseIndex++) rule.add(caseLine(EIN, caseIndex));
        return Item.grid(determiner.base(), determiner.hint(), determiner.hintEn(), DETERMINER, null,
                GridGames.lines(rule.toArray(String[]::new)), Grid.table(headers(nouns), lines));
    }

    /** Pronoms personnels : nominatif donné, accusatif (et datif dès A2). */
    static Item pronounTable(boolean dative) {
        List<Line> lines = new ArrayList<>();
        int cell = 0;
        for (Pronoun pronoun : PRONOUNS) {
            List<Cell> cells = new ArrayList<>();
            cells.add(Cell.shown("c" + (++cell), pronoun.nominative()));
            cells.add(Cell.ask("c" + (++cell), null, pronoun.accusative(),
                    "Accusatif de " + pronoun.nominative() + " : " + pronoun.accusative() + "."));
            if (dative) {
                cells.add(Cell.ask("c" + (++cell), null, pronoun.dative(),
                        "Datif de " + pronoun.nominative() + " : " + pronoun.dative() + "."));
            }
            lines.add(new Line(pronoun.nominative(), pronoun.hint(), pronoun.hintEn(), List.copyOf(cells)));
        }
        List<Header> headers = new ArrayList<>(List.of(new Header("Nominativ", "nominatif", "nominative"),
                new Header("Akkusativ", "accusatif", "accusative")));
        if (dative) headers.add(new Header("Dativ", "datif", "dative"));
        String rule = GridGames.lines("Accusatif : mich, dich, ihn, sie, es, uns, euch, sie, Sie.",
                dative ? "Datif : mir, dir, ihm, ihr, ihm, uns, euch, ihnen, Ihnen." : null,
                "Sie et Ihnen (politesse) prennent toujours une majuscule.");
        return Item.grid("Personalpronomen", "pronoms personnels", "personal pronouns", PRONOUN, null, rule,
                Grid.table(headers, lines));
    }

    /** Terminaisons d'un adjectif : après der, après ein et kein (keine au pluriel), ou sans article. */
    static Item adjectiveTable(String type, GamePools.Word adjective, int cases, List<Noun> nouns) {
        List<List<String>> endings = switch (type) {
            case "der" -> WEAK;
            case "ein" -> MIXED;
            default -> STRONG;
        };
        String stem = SortGames.nfc(adjective.word()).strip();
        List<Line> lines = new ArrayList<>();
        int cell = 0;
        for (int caseIndex = 0; caseIndex < cases; caseIndex++) {
            List<Cell> cells = new ArrayList<>();
            for (int gender = 0; gender < 4; gender++) {
                String article = switch (type) {
                    case "der" -> DEFINITE.get(caseIndex).get(gender) + " ";
                    case "ein" -> (gender == 3 ? KEIN : EIN).form(caseIndex, gender) + " ";
                    default -> "";
                };
                String ending = endings.get(caseIndex).get(gender);
                cells.add(Cell.ask("c" + (++cell), article + stem, ending, adjectiveNote(type, caseIndex, gender, ending)));
            }
            lines.add(new Line(CASES.get(caseIndex), CASE_HINTS.get(caseIndex), CASE_HINTS_EN.get(caseIndex), List.copyOf(cells)));
        }
        String rule = switch (type) {
            case "der" -> GridGames.lines("Après der, die, das : -e au nominatif singulier, et à l’accusatif féminin et neutre.",
                    "Partout ailleurs : -en.");
            case "ein" -> GridGames.lines("Après ein et kein : quand l’article n’a pas de terminaison, l’adjectif montre le genre (-er, -es).",
                    "-e au féminin au nominatif et à l’accusatif, -en partout ailleurs (keine au pluriel).");
            default -> GridGames.lines("Sans article : l’adjectif prend la terminaison de l’article défini (der → -er, dem → -em).",
                    cases >= 4 ? "Exception : -en au génitif masculin et neutre." : null);
        };
        String context = switch (type) {
            case "der" -> "der";
            case "ein" -> "ein";
            default -> "ohne Artikel";
        };
        return Item.grid(stem, adjective.translation(), adjective.translationEn(), ADJECTIVE, context, rule,
                Grid.table(headers(nouns), lines));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Règles courtes

    /** Règle courte d'une case d'un déterminant. */
    static String note(Determiner determiner, int caseIndex, int gender) {
        if ("euer".equals(determiner.base()) && !EIN_ENDINGS.get(caseIndex).get(gender).isEmpty()) {
            return "euer perd son e devant une terminaison : eure, euren, eurem.";
        }
        if (determiner == DER) {
            return switch (caseIndex) {
                case 0 -> "Nominatif : der, die, das ; die au pluriel.";
                case 1 -> gender == 0 ? "Accusatif masculin : der devient den." : "À l’accusatif, seul le masculin change.";
                case 2 -> "Datif : dem au masculin et au neutre, der au féminin, den au pluriel.";
                default -> "Génitif : des au masculin et au neutre, der au féminin et au pluriel.";
            };
        }
        boolean masculineOrNeuter = gender == 0 || gender == 2;
        return switch (caseIndex) {
            case 0 -> masculineOrNeuter ? "Nominatif masculin et neutre : sans terminaison (ein, kein, mein)."
                    : "Nominatif féminin et pluriel : -e (eine, keine, meine).";
            case 1 -> gender == 0 ? "Accusatif masculin : -en (einen, keinen, meinen)."
                    : "À l’accusatif, seul le masculin change : comme au nominatif.";
            case 2 -> masculineOrNeuter ? "Datif masculin et neutre : -em (einem, keinem, meinem)."
                    : gender == 1 ? "Datif féminin : -er (einer, keiner, meiner)." : "Datif pluriel : -en (keinen, meinen).";
            default -> masculineOrNeuter ? "Génitif masculin et neutre : -es (eines, keines, meines)."
                    : "Génitif féminin et pluriel : -er (einer, keiner, meiner).";
        };
    }

    /** Ligne de la règle d'un cas pour une famille (article défini, ou ein, kein et les possessifs). */
    static String caseLine(Determiner family, int caseIndex) {
        if (family == DER) {
            return switch (caseIndex) {
                case 0 -> "Nominatif : der, die, das ; die au pluriel.";
                case 1 -> "Accusatif : seul le masculin change (den).";
                case 2 -> "Datif : dem, der, dem ; den au pluriel.";
                default -> "Génitif : des, der, des ; der au pluriel.";
            };
        }
        return switch (caseIndex) {
            case 0 -> "Nominatif : sans terminaison au masculin et au neutre, -e au féminin et au pluriel.";
            case 1 -> "Accusatif : seul le masculin change (-en).";
            case 2 -> "Datif : -em au masculin et au neutre, -er au féminin, -en au pluriel.";
            default -> "Génitif : -es au masculin et au neutre, -er au féminin et au pluriel.";
        };
    }

    private static String pluralLine(int caseIndex) {
        return switch (caseIndex) {
            case 2 -> "Au datif pluriel, le nom prend -n, sauf s’il finit déjà par -n ou par -s.";
            case 3 -> "Au génitif, la plupart des noms masculins et neutres prennent -s ou -es.";
            default -> null;
        };
    }

    /** Règle courte d'une terminaison d'adjectif. */
    static String adjectiveNote(String type, int caseIndex, int gender, String ending) {
        return switch (type) {
            case "der" -> "e".equals(ending) ? "Après der, die, das : -e au nominatif singulier, et à l’accusatif féminin et neutre."
                    : "Après der, die, das : -en dans toutes les autres cases.";
            case "ein" -> switch (ending) {
                case "er" -> "Après ein, sans terminaison : l’adjectif montre le masculin (-er).";
                case "es" -> "Après ein, sans terminaison : l’adjectif montre le neutre (-es).";
                case "e" -> "Après eine : -e au féminin, au nominatif et à l’accusatif.";
                default -> "Après ein et kein : -en dans toutes les autres cases.";
            };
            default -> caseIndex == 3 && (gender == 0 || gender == 2)
                    ? "Sans article, génitif masculin et neutre : -en (le nom prend déjà -s)."
                    : "Sans article : la terminaison de l’article défini (der → -er, die → -e, das → -es, dem → -em).";
        };
    }
}
