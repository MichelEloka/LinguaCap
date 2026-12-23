package org.linguacap.learning;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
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
 * Conjugaison (EVO-159), sans base : testée unitairement sur de vrais verbes des cours. Aucune forme fausse : un tableau
 * ne montre que des formes données par les cours (réservoir des jeux : présent, participe, auxiliaire, prétérit), celles
 * des auxiliaires haben et sein (système fermé), ou celles d'un verbe faible régulier construites par la règle — et
 * seulement pour les verbes de {@link #WEAK}, vérifiés un par un (radical sans -t, -d, -s, -ß, -z, ni groupe de
 * consonnes, ni -eln, -ern ; ni particule séparable, ni pronom réfléchi), dont les formes du cours ne contredisent pas la
 * règle. En cas de doute (verbe fort, mixte, à particule, réfléchi…), le verbe n'est pas proposé.
 * <ul>
 *   <li>{@link #PRESENT} (dès A1) : présent des verbes faibles réguliers, de haben et sein, et tableau partiel des
 *   autres verbes (les seules personnes données par le cours, trois au moins) ;</li>
 *   <li>{@link #PERFECT} (dès A2) : auxiliaire et participe à la 3e personne, quatre verbes par tableau ;</li>
 *   <li>{@link #PRETERITE} (haben et sein dès A2, verbes faibles réguliers dès B1) ;</li>
 *   <li>{@link #PRINCIPAL} (dès B1) : prétérit et parfait à la 3e personne (formes principales).</li>
 * </ul>
 */
final class GridConjugation {
    static final String PRESENT = "present";
    static final String PRETERITE = "preterite";
    static final String PERFECT = "perfect";
    static final String PRINCIPAL = "principal";
    static final List<String> KINDS = List.of(PRESENT, PERFECT, PRETERITE, PRINCIPAL);
    /** Personnes d'un tableau (clés du cours) et leur libellé. */
    static final List<String> PERSONS = List.of("ich", "du", "er", "wir", "ihr", "Sie");
    static final Map<String, String> PERSON_LABELS = Map.of("ich", "ich", "du", "du", "er", "er/sie/es", "wir", "wir",
            "ihr", "ihr", "Sie", "sie/Sie");
    static final List<String> PRESENT_ENDINGS = List.of("e", "st", "t", "en", "t", "en");
    static final List<String> PRETERITE_ENDINGS = List.of("te", "test", "te", "ten", "tet", "ten");
    /** Formes données au moins pour un tableau partiel du présent. */
    static final int PARTIAL_MIN = 3;
    /** Verbes par tableau du parfait ou des formes principales (trois au moins). */
    static final int ROWS = 4;
    static final int ROWS_MIN = 3;

    /**
     * Verbes faibles réguliers des cours, vérifiés un par un : participe avec ge- (true) ou sans (préfixe inséparable,
     * verbe en -ieren). Tous forment leur parfait avec haben.
     */
    static final Map<String, Boolean> WEAK = Map.ofEntries(
            // A1
            Map.entry("wohnen", true), Map.entry("lernen", true), Map.entry("brauchen", true), Map.entry("duschen", true),
            Map.entry("frühstücken", true), Map.entry("kochen", true), Map.entry("zahlen", true),
            Map.entry("bezahlen", false), Map.entry("spielen", true), Map.entry("suchen", true),
            Map.entry("bestellen", false), Map.entry("studieren", false), Map.entry("buchstabieren", false),
            Map.entry("wiederholen", false),
            // A2
            Map.entry("reservieren", false), Map.entry("reparieren", false), Map.entry("reklamieren", false),
            Map.entry("bestätigen", false), Map.entry("erzählen", false), Map.entry("stellen", true),
            Map.entry("legen", true), Map.entry("verdienen", false), Map.entry("fehlen", true),
            Map.entry("gehören", false), Map.entry("danken", true), Map.entry("trennen", true), Map.entry("sparen", true),
            Map.entry("glauben", true), Map.entry("überqueren", false), Map.entry("verlegen", false),
            // B1
            Map.entry("kündigen", true), Map.entry("stören", true), Map.entry("vereinbaren", false),
            Map.entry("prüfen", true), Map.entry("veröffentlichen", false), Map.entry("teilen", true),
            Map.entry("überprüfen", false), Map.entry("beantragen", false), Map.entry("klatschen", true),
            // B2
            Map.entry("bereuen", false), Map.entry("prägen", true), Map.entry("dolmetschen", true),
            Map.entry("automatisieren", false), Map.entry("schulen", true), Map.entry("plädieren", false),
            Map.entry("verdrängen", false), Map.entry("sanieren", false), Map.entry("löschen", true),
            Map.entry("beleidigen", false), Map.entry("recherchieren", false), Map.entry("dämmen", true),
            Map.entry("betonen", false), Map.entry("veranschaulichen", false), Map.entry("vereinfachen", false),
            Map.entry("vertagen", false), Map.entry("überzeugen", false));

    /** Auxiliaires (système fermé) : présent, prétérit, participe et auxiliaire de leur parfait. */
    record Closed(List<String> present, List<String> preterite, String participle, String auxiliary) {}

    static final Map<String, Closed> CLOSED = Map.of(
            "haben", new Closed(List.of("habe", "hast", "hat", "haben", "habt", "haben"),
                    List.of("hatte", "hattest", "hatte", "hatten", "hattet", "hatten"), "gehabt", "haben"),
            "sein", new Closed(List.of("bin", "bist", "ist", "sind", "seid", "sind"),
                    List.of("war", "warst", "war", "waren", "wart", "waren"), "gewesen", "sein"));
    private static final Map<String, String> THIRD = Map.of("haben", "hat", "sein", "ist");
    private static final Set<String> MODALS = Set.of("können", "müssen", "wollen", "dürfen", "sollen", "mögen", "möchten");

    private GridConjugation() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Verbes des cours

    /** Verbe des cours, formes de tous les niveaux réunies (la première donnée gagne). */
    static final class Verb {
        final String infinitive;
        String translation;
        String translationEn;
        Boolean separable;
        String participle;
        String auxiliary;
        String preterite;
        final Map<String, String> present = new LinkedHashMap<>();
        boolean seen;

        Verb(String infinitive) {
            this.infinitive = infinitive;
        }
    }

    /** Verbes non réfléchis des réservoirs (un mot, en -n), dans l'ordre du cours. */
    static Map<String, Verb> verbs(Collection<GamePools.Pool> pools, Set<String> seen) {
        Map<String, Verb> verbs = new LinkedHashMap<>();
        for (GamePools.Pool pool : pools) {
            for (GamePools.Word word : pool.words()) {
                GamePools.Verb source = word.verb();
                if (source == null || source.reflexive() || source.infinitive() == null || word.translation() == null) continue;
                String infinitive = SortGames.nfc(source.infinitive()).strip();
                if (!infinitive.matches("(?U)[a-zäöüß]{3,30}n")) continue;
                Verb verb = verbs.computeIfAbsent(infinitive, Verb::new);
                if (verb.translation == null) {
                    verb.translation = word.translation();
                    verb.translationEn = word.translationEn();
                }
                if (verb.separable == null) verb.separable = source.separable();
                if (verb.participle == null && filled(source.participle())) verb.participle = SortGames.nfc(source.participle()).strip();
                if (verb.auxiliary == null && filled(source.auxiliary())) verb.auxiliary = source.auxiliary().strip();
                if (verb.preterite == null && filled(source.preterite())) verb.preterite = SortGames.nfc(source.preterite()).strip();
                if (source.present() != null) {
                    source.present().forEach((person, form) -> {
                        if (PERSONS.contains(person) && filled(form)) verb.present.putIfAbsent(person, SortGames.nfc(form).strip());
                    });
                }
                verb.seen |= GridGames.seen(pool, word, seen);
            }
        }
        return verbs;
    }

    private static boolean filled(String value) {
        return value != null && !value.isBlank();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Règle des verbes faibles réguliers

    /** Radical d'un infinitif en -en (lernen → lern), null sinon. */
    static String stem(String infinitive) {
        return infinitive != null && infinitive.endsWith("en") && infinitive.length() > 4
                ? infinitive.substring(0, infinitive.length() - 2) : null;
    }

    /**
     * Radical que la règle sait conjuguer sans voyelle de liaison : pas de -t, -d (arbeiten : du arbeitest), ni de -s, -ß,
     * -z, -x (tanzen : du tanzt), ni de consonne + m ou n (regnen : es regnet ; mais lernen, wohnen, trennen). Les verbes en
     * -eln et -ern (feiern, handeln) n'ont pas de radical en -en : {@link #stem} les écarte déjà.
     */
    static boolean plainStem(String stem) {
        if (stem == null || stem.length() < 2) return false;
        char last = stem.charAt(stem.length() - 1);
        if ("tdszßx".indexOf(last) >= 0) return false;
        if (last == 'm' || last == 'n') {
            char before = stem.charAt(stem.length() - 2);
            boolean vowel = "aeiouäöüy".indexOf(before) >= 0;
            // h après une voyelle allonge la voyelle (wohnen) ; ch + n demande une voyelle de liaison (rechnen).
            boolean longVowel = before == 'h' && stem.length() >= 3 && "aeiouäöü".indexOf(stem.charAt(stem.length() - 3)) >= 0;
            if (!vowel && !longVowel && before != 'l' && before != 'r' && before != last) return false;
        }
        return true;
    }

    /** Présent d'un verbe faible régulier (ich, du, er, wir, ihr, Sie), ou null si la règle ne s'applique pas. */
    static List<String> weakPresent(String infinitive) {
        String stem = stem(infinitive);
        if (!WEAK.containsKey(infinitive) || !plainStem(stem)) return null;
        return PRESENT_ENDINGS.stream().map(ending -> stem + ending).toList();
    }

    /** Prétérit d'un verbe faible régulier, ou null. */
    static List<String> weakPreterite(String infinitive) {
        String stem = stem(infinitive);
        if (!WEAK.containsKey(infinitive) || !plainStem(stem)) return null;
        return PRETERITE_ENDINGS.stream().map(ending -> stem + ending).toList();
    }

    /** Participe d'un verbe faible régulier : ge- + radical + -t, sans ge- quand {@link #WEAK} le dit ; ou null. */
    static String weakParticiple(String infinitive) {
        String stem = stem(infinitive);
        Boolean withGe = WEAK.get(infinitive);
        if (withGe == null || !plainStem(stem)) return null;
        return (withGe ? "ge" : "") + stem + "t";
    }

    /**
     * Verbe faible régulier utilisable : dans {@link #WEAK}, ni séparable ni réfléchi, et aucune forme du cours ne
     * contredit la règle (présent, participe, prétérit ; parfait avec haben).
     */
    static boolean regular(Verb verb) {
        List<String> present = weakPresent(verb.infinitive);
        if (present == null || Boolean.TRUE.equals(verb.separable)) return false;
        for (int index = 0; index < PERSONS.size(); index++) {
            String given = verb.present.get(PERSONS.get(index));
            if (given != null && !given.equals(present.get(index))) return false;
        }
        if (verb.participle != null && !verb.participle.equals(weakParticiple(verb.infinitive))) return false;
        if (verb.preterite != null && !verb.preterite.equals(weakPreterite(verb.infinitive).get(2))) return false;
        return verb.auxiliary == null || "haben".equals(verb.auxiliary);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage

    /** Tableau candidat : type, verbes (clé : un verbe une fois par manche), élément prêt. */
    record Table(String kind, List<String> verbs, Item item) {}

    /** Ordre du tirage : le prétérit d'abord (en A2, seulement haben et sein), puis les tableaux de plusieurs verbes. */
    private static final List<String> PICK_ORDER = List.of(PRETERITE, PERFECT, PRINCIPAL, PRESENT);

    /**
     * Tableaux d'une manche : les types tournent (un tableau de chaque avant un deuxième), un verbe une seule fois ; les
     * tableaux de plusieurs verbes (parfait, formes principales) se composent avec les verbes encore libres. Ordre
     * montré : présent, parfait, prétérit, formes principales.
     */
    static List<Item> draw(Collection<GamePools.Pool> pools, Set<String> seen, String level, int wanted, int min,
                           Random random) {
        Candidates candidates = candidates(pools, seen, level);
        Map<String, List<Table>> singles = new LinkedHashMap<>();
        for (Table table : candidates.singles()) singles.computeIfAbsent(table.kind(), key -> new ArrayList<>()).add(table);
        singles.values().forEach(list -> Collections.shuffle(list, random));
        Map<String, List<Verb>> grouped = new LinkedHashMap<>();
        grouped.put(PERFECT, new ArrayList<>(candidates.perfect()));
        grouped.put(PRINCIPAL, new ArrayList<>(candidates.principal()));
        grouped.values().forEach(list -> Collections.shuffle(list, random));
        List<Table> picked = new ArrayList<>();
        java.util.HashSet<String> used = new java.util.HashSet<>();
        boolean progress = true;
        while (picked.size() < wanted && progress) {
            progress = false;
            // Premier tour : les types rares d'abord ; ensuite l'ordre montré (le présent avant le prétérit en A2).
            for (String kind : picked.isEmpty() ? PICK_ORDER : KINDS) {
                if (picked.size() >= wanted) break;
                Table table = null;
                if (grouped.containsKey(kind)) {
                    List<Verb> free = grouped.get(kind).stream().filter(verb -> !used.contains(verb.infinitive)).toList();
                    if (free.size() >= ROWS_MIN) {
                        List<Verb> group = free.subList(0, Math.min(ROWS, free.size()));
                        table = PERFECT.equals(kind) ? perfect(group) : principal(group);
                    }
                } else {
                    List<Table> list = singles.getOrDefault(kind, new ArrayList<>());
                    while (table == null && !list.isEmpty()) {
                        Table next = list.remove(0);
                        if (next.verbs().stream().noneMatch(used::contains)) table = next;
                    }
                }
                if (table == null) continue;
                used.addAll(table.verbs());
                picked.add(table);
                progress = true;
            }
        }
        if (picked.size() < min) return null;
        picked.sort(Comparator.comparingInt(table -> KINDS.indexOf(table.kind())));
        return picked.stream().map(Table::item).toList();
    }

    /** Tous les tableaux possibles au niveau (verbes déjà vus seulement quand seen est donné). */
    static List<Table> tables(Collection<GamePools.Pool> pools, Set<String> seen, String level, Random random) {
        Candidates candidates = candidates(pools, seen, level);
        List<Table> tables = new ArrayList<>(candidates.singles());
        tables.addAll(groups(PERFECT, candidates.perfect(), random));
        tables.addAll(groups(PRINCIPAL, candidates.principal(), random));
        return tables;
    }

    /** Tableaux d'un verbe (présent, prétérit) et verbes des tableaux de plusieurs verbes (parfait, formes principales). */
    record Candidates(List<Table> singles, List<Verb> perfect, List<Verb> principal) {}

    static Candidates candidates(Collection<GamePools.Pool> pools, Set<String> seen, String level) {
        int rank = Math.max(1, Cefr.rank(level));
        Map<String, Verb> verbs = verbs(pools, seen);
        List<Table> tables = new ArrayList<>();
        List<Verb> perfect = new ArrayList<>();
        List<Verb> principal = new ArrayList<>();
        for (Verb verb : verbs.values()) {
            if (!verb.seen) continue;
            Closed closed = CLOSED.get(verb.infinitive);
            boolean regular = closed == null && regular(verb);
            if (closed != null) {
                tables.add(present(verb, closed.present(), closedNotes(verb.infinitive, closed.present()),
                        closedRule(verb.infinitive)));
                if (rank >= 2) tables.add(preterite(verb, closed.preterite(), closedPreteriteNotes(closed.preterite()),
                        "haben".equals(verb.infinitive) ? "Prétérit de haben : radical hatt- + -e, -est, -e, -en, -et, -en."
                                : "Prétérit de sein : war, warst, war, waren, wart, waren."));
            } else if (regular) {
                List<String> forms = weakPresent(verb.infinitive);
                tables.add(present(verb, forms, endingNotes(PRESENT_ENDINGS), GridGames.lines(
                        "Verbe régulier au présent : radical + -e, -st, -t, -en, -t, -en.",
                        verb.infinitive.endsWith("ieren") ? "Les verbes en -ieren sont réguliers." : null)));
                if (rank >= 3) tables.add(preterite(verb, weakPreterite(verb.infinitive), endingNotes(PRETERITE_ENDINGS),
                        GridGames.lines("Prétérit d’un verbe régulier : radical + -te, -test, -te, -ten, -tet, -ten.",
                                "ich et er/sie/es ont la même forme.")));
            } else {
                Table partial = partial(verb);
                if (partial != null) tables.add(partial);
            }
            if (rank >= 2 && participle(verb) != null && auxiliary(verb) != null) perfect.add(verb);
            if (rank >= 3 && participle(verb) != null && auxiliary(verb) != null && preterite(verb) != null) principal.add(verb);
        }
        return new Candidates(List.copyOf(tables), List.copyOf(perfect), List.copyOf(principal));
    }

    /** Participe sûr : celui du cours, d'un auxiliaire, ou de la règle d'un verbe faible régulier. */
    static String participle(Verb verb) {
        Closed closed = CLOSED.get(verb.infinitive);
        if (closed != null) return closed.participle();
        if (verb.participle != null) return verb.participle;
        return regular(verb) ? weakParticiple(verb.infinitive) : null;
    }

    /** Auxiliaire du parfait : celui du cours, d'un auxiliaire, ou haben pour un verbe faible régulier. */
    static String auxiliary(Verb verb) {
        Closed closed = CLOSED.get(verb.infinitive);
        if (closed != null) return closed.auxiliary();
        if (verb.auxiliary != null) return "haben".equals(verb.auxiliary) || "sein".equals(verb.auxiliary) ? verb.auxiliary : null;
        return regular(verb) ? "haben" : null;
    }

    /** Prétérit (3e personne) : celui du cours, d'un auxiliaire, ou de la règle ; null sinon. */
    static String preterite(Verb verb) {
        Closed closed = CLOSED.get(verb.infinitive);
        if (closed != null) return closed.preterite().get(2);
        if (verb.preterite != null) return verb.preterite;
        return regular(verb) ? weakPreterite(verb.infinitive).get(2) : null;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tableaux

    private static Table present(Verb verb, List<String> forms, List<String> notes, String rule) {
        return new Table(PRESENT, List.of(verb.infinitive), personTable(verb, PRESENT, "Präsens", "présent", "present",
                forms, notes, rule));
    }

    private static Table preterite(Verb verb, List<String> forms, List<String> notes, String rule) {
        return new Table(PRETERITE, List.of(verb.infinitive), personTable(verb, PRETERITE, "Präteritum", "prétérit",
                "simple past", forms, notes, rule));
    }

    private static Item personTable(Verb verb, String kind, String tense, String tenseHint, String tenseHintEn,
                                    List<String> forms, List<String> notes, String rule) {
        List<Line> rows = new ArrayList<>();
        for (int index = 0; index < PERSONS.size(); index++) {
            String person = PERSONS.get(index);
            if (forms.get(index) == null) continue;
            rows.add(new Line(PERSON_LABELS.get(person), null,
                    List.of(Cell.ask("c" + (rows.size() + 1), null, forms.get(index), notes.get(index)))));
        }
        return Item.grid(verb.infinitive, verb.translation, verb.translationEn, kind, tense, rule,
                Grid.table(List.of(new Header(tense, tenseHint, tenseHintEn)), rows));
    }

    /** Tableau partiel du présent : les personnes données par le cours (trois au moins), dans l'ordre des personnes. */
    private static Table partial(Verb verb) {
        if (verb.present.size() < PARTIAL_MIN) return null;
        // Radical : lernen → lern ; wandern, sammeln → wander, sammel (terminaison -n avec wir et sie/Sie).
        boolean shortEnding = verb.infinitive.endsWith("ern") || verb.infinitive.endsWith("eln");
        String stem = shortEnding ? verb.infinitive.substring(0, verb.infinitive.length() - 1) : stem(verb.infinitive);
        boolean modal = MODALS.contains(verb.infinitive);
        List<String> forms = new ArrayList<>();
        List<String> notes = new ArrayList<>();
        boolean changes = false;
        boolean hissing = false;
        boolean linking = false;
        boolean separable = false;
        for (int index = 0; index < PERSONS.size(); index++) {
            String person = PERSONS.get(index);
            String form = verb.present.get(person);
            forms.add(form);
            if (form == null) {
                notes.add(null);
                continue;
            }
            String label = PERSON_LABELS.get(person);
            String ending = shortEnding && PRESENT_ENDINGS.get(index).equals("en") ? "n" : PRESENT_ENDINGS.get(index);
            if (form.contains(" ")) {
                // Verbe séparable (ich komme an) : la particule va à la fin.
                separable = true;
                notes.add("Verbe séparable : la particule « " + form.substring(form.lastIndexOf(' ') + 1)
                        + " » va à la fin (" + label + " " + form + ").");
            } else if (stem != null && form.equals(stem + ending)) {
                notes.add("Avec " + label + ", la terminaison est -" + ending + ".");
            } else if (stem != null && ("st".equals(ending) || "t".equals(ending)) && form.equals(stem + "e" + ending)) {
                // arbeiten : du arbeitest, er arbeitet.
                linking = true;
                notes.add("Radical en -t ou -d : un e s’ajoute avant -" + ending + " (" + label + " " + form + ").");
            } else if (modal && ("ich".equals(person) || "er".equals(person))) {
                notes.add("Verbe de modalité : pas de terminaison avec ich et er/sie/es.");
            } else if (stem != null && "du".equals(person) && "sßzx".indexOf(stem.charAt(stem.length() - 1)) >= 0
                    && form.equals(stem + "t")) {
                hissing = true;
                notes.add("Radical en -s, -ß ou -z : avec du, on ajoute seulement -t.");
            } else if ("du".equals(person) || "er".equals(person)) {
                changes = true;
                notes.add("Le radical change avec du et er/sie/es : " + label.replace("er/sie/es", "er") + " " + form + ".");
            } else {
                notes.add("Forme du cours, à retenir : " + label + " " + form + ".");
            }
        }
        String rule = GridGames.lines(modal ? "Verbe de modalité : ich et er/sie/es ont la même forme, sans terminaison." : null,
                changes && !modal ? "Verbe fort : le radical change avec du et er/sie/es." : null,
                hissing ? "Radical en -s, -ß ou -z : avec du, on ajoute seulement -t." : null,
                linking ? "Radical en -t ou -d : un e s’ajoute avant -st et -t." : null,
                separable ? "Verbe séparable : au présent, la particule va à la fin de la phrase." : null);
        if (rule.isEmpty()) rule = "Formes du présent données dans le cours.";
        return new Table(PRESENT, List.of(verb.infinitive), personTable(verb, PRESENT, "Präsens", "présent", "present",
                forms, notes, rule));
    }

    /**
     * Tableaux de quatre verbes au plus et trois au moins (parfait, ou formes principales), de tailles aussi égales que
     * possible pour que chaque verbe trouve sa place (10 verbes : 4, 3 et 3).
     */
    private static List<Table> groups(String kind, List<Verb> verbs, Random random) {
        List<Verb> list = new ArrayList<>(verbs);
        Collections.shuffle(list, random);
        int count = (list.size() + ROWS - 1) / ROWS;
        while (count > 0 && list.size() / count < ROWS_MIN) count--;
        List<Table> tables = new ArrayList<>();
        int used = Math.min(list.size(), count * ROWS);
        int start = 0;
        for (int index = 0; index < count; index++) {
            int size = used / count + (index < used % count ? 1 : 0);
            List<Verb> group = list.subList(start, start + size);
            start += size;
            tables.add(PERFECT.equals(kind) ? perfect(group) : principal(group));
        }
        return tables;
    }

    private static Table perfect(List<Verb> verbs) {
        List<Line> rows = new ArrayList<>();
        boolean sein = false;
        boolean regular = false;
        int cell = 0;
        for (Verb verb : verbs) {
            String auxiliary = auxiliary(verb);
            String participle = participle(verb);
            sein |= "sein".equals(auxiliary);
            regular |= CLOSED.get(verb.infinitive) == null && participle.endsWith("t");
            rows.add(new Line(verb.infinitive, verb.translation, verb.translationEn, List.of(
                    Cell.ask("c" + (++cell), null, THIRD.get(auxiliary), verb.infinitive + " forme son parfait avec " + auxiliary + "."),
                    Cell.ask("c" + (++cell), null, participle, participleNote(verb, participle)))));
        }
        String rule = GridGames.lines("Parfait : haben ou sein au présent + participe II.",
                sein ? "Avec sein : surtout les verbes de déplacement ou de changement d’état." : null,
                regular ? "Participe d’un verbe régulier : ge- + radical + -t ; sans ge- après un préfixe inséparable (be-, er-, ver-…) et pour les verbes en -ieren." : null);
        return new Table(PERFECT, verbs.stream().map(verb -> verb.infinitive).toList(),
                Item.grid("Perfekt", "parfait", "present perfect", PERFECT, "Perfekt", rule,
                        Grid.table(List.of(new Header("Hilfsverb", "auxiliaire (er/sie/es)", "auxiliary (er/sie/es)"),
                                new Header("Partizip II", "participe", "past participle")), rows)));
    }

    private static Table principal(List<Verb> verbs) {
        List<Line> rows = new ArrayList<>();
        int cell = 0;
        boolean strong = false;
        for (Verb verb : verbs) {
            String auxiliary = auxiliary(verb);
            String preterite = preterite(verb);
            boolean weak = CLOSED.get(verb.infinitive) == null && regular(verb);
            // Verbe fort : prétérit sans -te (bat, schlug vor) ; un verbe mixte (brachte) est dit irrégulier.
            boolean strongVerb = !weak && CLOSED.get(verb.infinitive) == null && !preterite.split(" ")[0].endsWith("te");
            strong |= strongVerb;
            String preteriteNote = weak ? "Prétérit régulier : radical + -te."
                    : strongVerb ? "Prétérit d’un verbe fort, à retenir : er " + preterite + "."
                    : "Prétérit irrégulier, à retenir : er " + preterite + ".";
            rows.add(new Line(verb.infinitive, verb.translation, verb.translationEn, List.of(
                    Cell.ask("c" + (++cell), null, preterite, preteriteNote),
                    Cell.ask("c" + (++cell), null, THIRD.get(auxiliary) + " " + participle(verb),
                            verb.infinitive + " forme son parfait avec " + auxiliary + "."))));
        }
        String rule = GridGames.lines("Formes principales : prétérit et parfait à la 3e personne (er/sie/es).",
                "Verbe régulier : -te au prétérit, ge- … -t au participe.",
                strong ? "Verbe fort : le radical change au prétérit, le participe finit souvent en -en." : null);
        return new Table(PRINCIPAL, verbs.stream().map(verb -> verb.infinitive).toList(),
                Item.grid("Stammformen", "formes principales", "principal parts", PRINCIPAL, "Präteritum · Perfekt", rule,
                        Grid.table(List.of(new Header("Präteritum", "prétérit (er/sie/es)", "simple past (er/sie/es)"),
                                new Header("Perfekt", "parfait (er/sie/es)", "present perfect (er/sie/es)")), rows)));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Règles courtes

    private static List<String> endingNotes(List<String> endings) {
        List<String> notes = new ArrayList<>();
        for (int index = 0; index < PERSONS.size(); index++) {
            notes.add("Avec " + PERSON_LABELS.get(PERSONS.get(index)) + ", la terminaison est -" + endings.get(index) + ".");
        }
        return notes;
    }

    /** Règle courte de chaque personne d'un auxiliaire au présent : terminaison régulière, ou forme à retenir. */
    private static List<String> closedNotes(String infinitive, List<String> forms) {
        String stem = stem(infinitive);
        List<String> notes = new ArrayList<>();
        for (int index = 0; index < PERSONS.size(); index++) {
            String label = PERSON_LABELS.get(PERSONS.get(index));
            String ending = PRESENT_ENDINGS.get(index);
            notes.add(stem != null && forms.get(index).equals(stem + ending)
                    ? "Avec " + label + ", la terminaison est -" + ending + "."
                    : "Forme irrégulière, à retenir : " + label + " " + forms.get(index) + ".");
        }
        return notes;
    }

    private static List<String> closedPreteriteNotes(List<String> forms) {
        List<String> notes = new ArrayList<>();
        for (int index = 0; index < PERSONS.size(); index++) {
            notes.add("Prétérit irrégulier, à retenir : " + PERSON_LABELS.get(PERSONS.get(index)) + " " + forms.get(index) + ".");
        }
        return notes;
    }

    private static String closedRule(String infinitive) {
        return "haben".equals(infinitive) ? "haben est irrégulier avec du et er/sie/es : du hast, er hat."
                : "sein est irrégulier à toutes les personnes.";
    }

    /** Règle courte du participe : particule séparable, verbe fort (-en), régulier (ge- … -t) ou sans ge-. */
    static String participleNote(Verb verb, String participle) {
        if (CLOSED.containsKey(verb.infinitive)) return "Participe irrégulier, à retenir : " + participle + ".";
        if (Boolean.TRUE.equals(verb.separable)) {
            String prefix = particle(verb.infinitive, participle);
            if (prefix != null) return "Verbe séparable : ge- se place entre la particule et le verbe (" + participle + ").";
        }
        if (participle.endsWith("en")) return "Participe d’un verbe fort, en -en : " + participle + ".";
        if (participle.startsWith("ge") && Boolean.TRUE.equals(WEAK.get(verb.infinitive)) && regular(verb)) {
            return "Participe régulier : ge- + radical + -t.";
        }
        if (participle.startsWith("ge") && verb.participle != null && participle.endsWith("t")) {
            return "Participe en -t : " + participle + ".";
        }
        return "Pas de ge- : préfixe inséparable ou verbe en -ieren.";
    }

    /** Particule d'un verbe séparable dont le participe place ge- après elle (an-ge-kommen), ou null. */
    private static String particle(String infinitive, String participle) {
        for (int length = Math.min(infinitive.length() - 3, 11); length >= 2; length--) {
            String prefix = infinitive.substring(0, length);
            if (participle.startsWith(prefix + "ge")) return prefix;
        }
        return null;
    }
}
