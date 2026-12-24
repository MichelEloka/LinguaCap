package org.linguacap.learning;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Phrase en désordre (EVO-147) : une phrase n'entre au tirage que si l'ordre attendu est le seul juste, et sa règle d'ordre
 * des mots, quand elle est sûre, accompagne la correction.
 *
 * <p>L'allemand permet souvent plusieurs ordres (« Ich gehe heute ins Kino » et « Ich gehe ins Kino heute »), et deux noms
 * du même genre peuvent changer de rôle (« Der Hund sieht den Mann »). Le contrôle est volontairement prudent : il découpe
 * la phrase en groupes (déterminant ou préposition et nom, « heute Abend », « wie viel »), repère les places fixes (verbe
 * conjugué en 2e place s'il est reconnu, début d'une question ou d'une subordonnée, verbes groupés en fin de proposition,
 * dernier mot portant le point) et écarte la phrase dès qu'un groupe peut changer de place ou que deux noms peuvent
 * s'échanger. Le doute écarte toujours : une phrase écartée manque au tirage, jamais une réponse juste n'est refusée.
 * Mêmes règles dans le simulateur de l'interface ({@code mock-sentence-order.ts}) et cas partagés dans
 * {@code contracts/sentence-order.json}.</p>
 */
final class SentenceOrder {
    private SentenceOrder() {}

    private static Set<String> words(String text) {
        Set<String> set = new HashSet<>();
        for (String word : text.strip().split("\\s+")) if (!word.isEmpty()) set.add(word);
        return Set.copyOf(set);
    }

    static final Set<String> SUBJECT = words("ich du er sie es wir ihr man");
    private static final Set<String> RIGID_PRONOUNS = words("ich du er sie es wir man");
    private static final Set<String> OBJECT_PRON = words("mich dich ihn uns euch mir dir ihm ihnen sich");
    private static final Set<String> DETERMINERS = words("""
            der die das den dem des ein eine einen einem einer eines kein keine keinen keinem keiner keines
            mein meine meinen meinem meiner meines dein deine deinen deinem deiner deines sein seine seinen seinem seiner seines
            ihr ihre ihren ihrem ihrer ihres unser unsere unseren unserem unserer unseres euer eure euren eurem eurer eures
            dieser diese dieses diesen diesem jeder jede jedes jeden jedem welcher welche welches welchen welchem
            alle allen aller alles viele vielen vieler einige einigen mehrere manche manchen beide beiden solche solchen""");
    private static final Set<String> PREPOSITIONS = words("""
            an am ans auf aufs aus bei beim bis durch durchs für fürs gegen hinter hinterm im in ins mit nach neben
            ohne seit über überm übers um ums unter unterm vom von vor vorm zu zum zur zwischen wegen trotz während laut gegenüber
            außer innerhalb außerhalb statt dank gemäß entlang ab""");
    private static final Set<String> NUMBERS = words("""
            null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn
            siebzehn achtzehn neunzehn zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig hundert tausend halb
            einhundert""");
    private static final Set<String> DEGREE = words("sehr ganz ziemlich so besonders extrem total echt recht etwas");
    // Listes de mots allemands en blocs de texte (jamais relevées comme textes à traduire de l'interface).
    static final Set<String> SUBORDINATORS = words("""
            weil dass wenn ob obwohl nachdem bevor sobald falls damit als während seit seitdem bis da indem ohne""");
    private static final Set<String> RELATIVES = words("""
            der die das dem den deren dessen denen wo was wer welche welcher welches welchen welchem worauf woran womit wofür""");
    static final Set<String> COORDINATORS = words("und oder aber denn sondern doch sowie bzw. beziehungsweise");
    static final Set<String> WWORDS = words("""
            wer wen wem wessen was wo wohin woher wann warum wieso weshalb wie welche welcher welches welchen welchem womit
            wofür worauf woran wozu""");
    private static final Set<String> ADVERBS = words("""
            heute morgen gestern übermorgen vorgestern jetzt nun dann danach davor zuerst zuletzt später bald gleich sofort
            hier da dort drüben draußen drinnen oben unten vorne hinten links rechts geradeaus überall nirgends irgendwo
            immer oft manchmal nie niemals selten meistens häufig ständig wieder noch schon erst nur auch sogar fast kaum etwa
            ungefähr genau leider gern gerne lieber am liebsten bitte vielleicht natürlich sicher bestimmt wirklich eigentlich
            wahrscheinlich hoffentlich nicht zusammen allein früher vorher nachher endlich plötzlich trotzdem deshalb deswegen
            darum daher also außerdem dafür dabei damals inzwischen gerade morgens abends mittags nachts vormittags nachmittags
            montags dienstags mittwochs donnerstags freitags samstags sonntags einmal zweimal mal ja nein doch eben halt wohl
            lange kurz schnell langsam gut schlecht viel mehr weniger online direkt einfach unbedingt jedenfalls ebenfalls
            zunächst anschließend schließlich übrigens tatsächlich insgesamt hin her weg heim""");
    private static final Set<String> FINITE = words("""
            bin bist ist sind seid war warst waren wart sei wäre wären habe hast hat haben habt hatte hattest hatten hattet
            hätte hätten werde wirst wird werden werdet wurde wurdest wurden würde würdest würden würdet kann kannst können
            könnt konnte konnten könnte könnten muss musst müssen müsst musste mussten müsste darf darfst dürfen dürft durfte
            dürfte soll sollst sollen sollt sollte sollten will willst wollen wollt wollte wollten mag magst mögen mögt mochte
            möchte möchtest möchten möchtet gibt gab geht ging kommt kam gehe gehst gehen komme kommst kommen heiße heißt
            heißen weiß weißt wissen tut tue tun""");
    /** Verbes de modalité conjugués (règle « l'infinitif à la fin »). */
    private static final Set<String> MODALS = words("""
            kann kannst können könnt konnte konnten könnte könnten muss musst müssen müsst musste mussten müsste darf darfst
            dürfen dürft durfte dürfte soll sollst sollen sollt sollte sollten will willst wollen wollt wollte wollten
            möchte möchtest möchten möchtet""");
    /** Formes conjuguées de haben (règle du passé composé : participe en ge-…-t/-en à la fin). */
    private static final Set<String> HABEN = words("habe hast hat haben habt");
    /** Formes de sein (« Das Licht ist an » : pas de verbe à particule). */
    private static final Set<String> SEIN = words("bin bist ist sind seid war warst waren wart");
    /** Subordonnants sans autre emploi courant (« als », « da », « seit »… sont aussi prépositions ou adverbes). */
    private static final Set<String> SAFE_SUBORDINATORS = words("weil dass wenn ob obwohl nachdem bevor sobald falls seitdem");
    /** Mots de tête qui n'entraînent pas d'inversion (impératif, réponse). */
    private static final Set<String> NOT_OPENERS = words("bitte ja nein doch");
    private static final Set<String> TIME_HEADS = words("heute morgen gestern");
    private static final Set<String> TIME_NOUNS = words("""
            früh abend morgen mittag nachmittag vormittag nacht""");
    private static final Set<String> WIE = words("""
            viel viele vielen lange oft spät alt groß weit teuer schnell""");
    private static final Set<String> CONTRACTIONS = words("""
            am im ins ans aufs beim vom zum zur durchs fürs ums hinterm überm unterm vorm""");
    private static final Set<String> TIME_WORDS = words("""
            Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag Wochenende Morgen Vormittag Mittag Nachmittag
            Abend Nacht Tag Tage Tagen Woche Wochen Monat Monate Monaten Jahr Jahre Jahren Uhr Stunde Stunden Minute Minuten
            Sekunden Viertel Januar Februar März April Mai Juni Juli August September Oktober November Dezember Frühling Sommer
            Herbst Winter Anfang Ende""");
    private static final Set<String> CLUSTER_WORDS = Set.of("sein", "werden", "haben", "worden", "gewesen", "lassen");
    static final List<String> SEPARABLE_PREFIXES = List.of("zurück", "zusammen", "weiter", "vorbei", "heraus", "herein",
            "hinaus", "fest", "fern", "los", "statt", "teil", "ab", "an", "auf", "aus", "bei", "ein", "mit", "nach", "vor", "weg",
            "zu", "her", "hin", "um", "durch");
    private static final List<String> OBJECT_WORDS = List.of("sich", "etwas", "jemanden", "jemandem");

    private static final Pattern FORMAL = Pattern.compile("Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres");
    private static final Pattern LEADING = Pattern.compile("^[„\"«(]+");
    private static final Pattern TRAILING = Pattern.compile("[.,!?;:…»\"“)]+$");
    private static final Pattern UPPER = Pattern.compile("^\\p{Lu}");
    private static final Pattern ENDS = Pattern.compile("[,.!?]$");
    private static final Pattern ADJECTIVE = Pattern.compile("^\\p{Ll}[\\p{Ll}\\x{DF}]*(e|en|er|es|em)$");
    private static final Pattern PARTICIPLE = Pattern.compile("^ge\\p{Ll}{2,}(t|en)$");
    private static final Pattern INFINITIVE = Pattern.compile(".*(en|ern|eln)$");
    private static final Pattern LETTER_OR_DIGIT = Pattern.compile("[\\p{L}\\d]");
    private static final Pattern PUNCTUATION = Pattern.compile("[;:()„“\"«»–—]");
    private static final Pattern SENTENCES = Pattern.compile("[.!?\\x{2026}]\\s");
    private static final Pattern SENTENCE_END = Pattern.compile("[.!?…]$");
    private static final Pattern PINNED = Pattern.compile("[.!?]$");
    private static final Pattern COMMA_INSIDE = Pattern.compile(",\\s");
    private static final Pattern SPACES = Pattern.compile("\\s+");

    // -----------------------------------------------------------------------------------------------------------------
    // Mots connus du cours

    /**
     * Ce que le cours apprend sur ses mots : formes conjuguées des verbes (formes régulières tirées des infinitifs, formes
     * du présent données par le Catalogue), mots écrits en minuscules dans ses phrases (un mot qui n'a de majuscule qu'en
     * tête de phrase), genre des noms et des pluriels (un nom composé prend le genre de son dernier nom).
     */
    static final class Context {
        static final Context EMPTY = new Context();
        final Set<String> verbs = new HashSet<>();
        final Set<String> seenLower = new HashSet<>();
        final Map<String, String> genders = new HashMap<>();
        private final List<String> nouns = new ArrayList<>();

        /** Contexte d'après les mots du cours et ses phrases. */
        static Context of(Collection<GamePools.Word> words, Collection<String> sentences) {
            Context context = new Context();
            for (GamePools.Word word : words == null ? List.<GamePools.Word>of() : words) {
                if (word == null || word.word() == null) continue;
                String text = nfc(word.word()).strip();
                if ("noun".equals(word.partOfSpeech()) && word.article() != null && !text.isEmpty() && !text.contains(" ")) {
                    context.genders.put(text, word.article());
                    String plural = word.plural() == null ? "" : nfc(word.plural()).strip();
                    if (!plural.isEmpty() && !plural.contains(" ") && plural.matches("(?s).*\\p{L}.*")) context.genders.put(plural, "pl");
                }
                if ("verb".equals(word.partOfSpeech())) context.addVerb(text);
                if (word.verb() != null && word.verb().present() != null) {
                    for (String form : word.verb().present().values()) {
                        if (form == null || form.isBlank()) continue;
                        String head = SPACES.split(lower(form).strip())[0];
                        if (!head.isEmpty()) context.verbs.add(head);
                    }
                }
            }
            for (String sentence : sentences == null ? List.<String>of() : sentences) {
                if (sentence == null) continue;
                for (String raw : SPACES.split(nfc(sentence).strip())) {
                    String clean = raw.replaceAll("[.,!?;:]+$", "");
                    if (!clean.isEmpty() && Character.isLowerCase(clean.codePointAt(0))) context.seenLower.add(clean);
                }
            }
            context.genders.keySet().stream().filter(noun -> noun.length() >= 4)
                    .sorted(Comparator.comparingInt(String::length).reversed().thenComparing(Comparator.naturalOrder()))
                    .forEach(context.nouns::add);
            return context;
        }

        /** Formes régulières d'un verbe du cours (« fahren » : fahre, fahrst, fahrt, fahren ; sans sa particule aussi). */
        private void addVerb(String text) {
            List<String> parts = new ArrayList<>();
            for (String part : SPACES.split(lower(text))) if (!part.isEmpty() && !OBJECT_WORDS.contains(part)) parts.add(part);
            if (parts.isEmpty()) return;
            String infinitive = parts.getLast();
            if (!INFINITIVE.matcher(infinitive).matches()) return;
            List<String> bases = new ArrayList<>();
            bases.add(infinitive);
            for (String prefix : SEPARABLE_PREFIXES) {
                if (infinitive.startsWith(prefix) && infinitive.length() > prefix.length() + 3) bases.add(infinitive.substring(prefix.length()));
            }
            for (String base : bases) {
                String stem = base.endsWith("en") ? base.substring(0, base.length() - 2) : base.substring(0, base.length() - 1);
                String extra = stem.matches(".*[td]$") || stem.matches(".*[^aeiouhlr][mn]$") ? "e" : "";
                verbs.add(stem + "e");
                verbs.add(stem + extra + "st");
                verbs.add(stem + extra + "t");
                verbs.add(base);
            }
        }

        /** Genre d'un nom (der, die, das, pl pour un pluriel du cours) ou null s'il est inconnu. */
        String gender(String word) {
            String known = genders.get(word);
            if (known != null) return known;
            if (word.endsWith("n") && "pl".equals(genders.get(word.substring(0, word.length() - 1)))) return "pl";
            for (String cut : List.of("es", "s")) {
                if (!word.endsWith(cut)) continue;
                String base = genders.get(word.substring(0, word.length() - cut.length()));
                if ("der".equals(base) || "das".equals(base)) return base;
            }
            String low = word.toLowerCase(Locale.GERMAN);
            for (String noun : nouns) {
                if (noun.length() < word.length() && low.endsWith(noun.toLowerCase(Locale.GERMAN))) return genders.get(noun);
            }
            return null;
        }
    }

    // -----------------------------------------------------------------------------------------------------------------
    // Contrôle

    /** Verdict : ordre unique ou non, et pourquoi (pour les tests et le suivi du tirage). */
    record Verdict(boolean unique, String reason) {
        static final Verdict OK = new Verdict(true, null);

        static Verdict no(String reason) {
            return new Verdict(false, reason);
        }
    }

    /** Phrase admise au tirage : l'ordre de ces morceaux (dans l'ordre juste) est le seul juste. */
    static boolean unique(List<String> tokens, Context context) {
        return analyse(tokens, context).unique();
    }

    private static final class Unit {
        final List<String> tokens = new ArrayList<>();

        Unit(String first) {
            tokens.add(first);
        }

        Unit(List<String> list) {
            tokens.addAll(list);
        }

        int size() {
            return tokens.size();
        }

        String first() {
            return tokens.getFirst();
        }
    }

    private record Clause(int start, List<String> tokens, List<Unit> units, boolean ambiguous) {}

    private static final class Open {
        String kind;
        final List<String> tokens = new ArrayList<>();
        boolean noun;
        int adjectives;

        Open(String kind, String first) {
            this.kind = kind;
            tokens.add(first);
        }
    }

    /**
     * Groupes d'une proposition : déterminant ou préposition, adjectifs et nombres, puis nom (ou pronom après une
     * préposition) ; « heute Abend », « wie viel » ; un morceau de plusieurs mots (exercice) est un groupe à lui seul. Un
     * groupe sans nom rend ses mots à allure d'adjectif (adverbes possibles) ; deux adjectifs devant un nom : ordre libre.
     */
    private static Clause units(int start, List<String> tokens) {
        List<Unit> out = new ArrayList<>();
        boolean[] ambiguous = {false};
        Open[] open = {null};
        Runnable close = () -> {
            Open current = open[0];
            if (current == null) return;
            List<String> list = current.tokens;
            if ("np".equals(current.kind) && !current.noun && list.size() > 1) {
                Unit head = new Unit(list.getFirst());
                for (String token : list.subList(1, list.size())) {
                    if (adjectiveLike(lower(token)) && !NUMBERS.contains(lower(token))) {
                        out.add(head);
                        head = new Unit(token);
                    } else {
                        head.tokens.add(token);
                    }
                }
                out.add(head);
            } else {
                out.add(new Unit(list));
            }
            if (current.adjectives >= 2 && current.noun) ambiguous[0] = true;
            open[0] = null;
        };
        for (int offset = 0; offset < tokens.size(); offset++) {
            String token = tokens.get(offset);
            int index = start + offset;
            if (multi(token)) {
                close.run();
                out.add(new Unit(token));
                continue;
            }
            String b = lower(token);
            boolean cap = upper(token) && index > 0;
            boolean formal = FORMAL.matcher(bare(token)).matches();
            Open current = open[0];
            if (current != null && "wie".equals(current.kind)) {
                if (WIE.contains(b)) {
                    push(current, token, close);
                    if (open[0] != null) close.run();
                    continue;
                }
                close.run();
            } else if (current != null && "time".equals(current.kind)) {
                if (TIME_NOUNS.contains(b)) {
                    push(current, token, close);
                    if (open[0] != null) close.run();
                    continue;
                }
                close.run();
            } else if (current != null) {
                String first = lower(current.tokens.getFirst());
                boolean onlyPrep = current.tokens.size() == 1 && PREPOSITIONS.contains(first);
                if (cap && !formal && !DETERMINERS.contains(b)) {
                    current.noun = true;
                    push(current, token, close);
                    if (open[0] != null) close.run();
                    continue;
                }
                if (SUBJECT.contains(b) || OBJECT_PRON.contains(b) || formal && !DETERMINERS.contains(b)) {
                    if (onlyPrep) {
                        current.noun = true;
                        push(current, token, close);
                        if (open[0] != null) close.run();
                        continue;
                    }
                    close.run();
                } else if (DETERMINERS.contains(b) && onlyPrep) {
                    push(current, token, close);
                    continue;
                } else if (NUMBERS.contains(b)) {
                    push(current, token, close);
                    continue;
                } else if (TIME_HEADS.contains(b) && onlyPrep) {
                    current.kind = "time";
                    push(current, token, close);
                    continue;
                } else if (DEGREE.contains(b) && !ends(token)) {
                    push(current, token, close);
                    continue;
                } else if (adjectiveLike(b) && !ADVERBS.contains(b) && !FINITE.contains(b) && !COORDINATORS.contains(b)
                        && !SUBORDINATORS.contains(b) && !PREPOSITIONS.contains(b)) {
                    current.adjectives++;
                    push(current, token, close);
                    continue;
                } else {
                    close.run();
                }
            }
            if (ends(token)) {
                out.add(new Unit(token));
                continue;
            }
            if (PREPOSITIONS.contains(b) || DETERMINERS.contains(b)) {
                open[0] = new Open("np", token);
                continue;
            }
            if (TIME_HEADS.contains(b)) {
                open[0] = new Open("time", token);
                continue;
            }
            if ("wie".equals(b)) {
                open[0] = new Open("wie", token);
                continue;
            }
            out.add(new Unit(token));
        }
        close.run();
        return new Clause(start, tokens, out, ambiguous[0]);
    }

    private static void push(Open open, String token, Runnable close) {
        open.tokens.add(token);
        if (ends(token)) close.run();
    }

    private record Head(int unit, String word, String kind, boolean time) {}

    /** Propositions d'une phrase (coupées après une virgule), chacune en groupes. */
    private static List<Clause> clauses(List<String> tokens) {
        int last = tokens.size() - 1;
        List<Clause> clauses = new ArrayList<>();
        List<String> current = new ArrayList<>();
        int start = 0;
        for (int i = 0; i < tokens.size(); i++) {
            current.add(tokens.get(i));
            if (tokens.get(i).endsWith(",") && i < last) {
                clauses.add(units(start, List.copyOf(current)));
                current = new ArrayList<>();
                start = i + 1;
            }
        }
        if (!current.isEmpty()) clauses.add(units(start, List.copyOf(current)));
        return clauses;
    }

    /** Premier mot qui n'a de majuscule qu'en tête de phrase (pronom, déterminant, adverbe, verbe, mot vu en minuscules). */
    private static boolean startOnly(String head, Context context) {
        String t0 = lower(head);
        return !FORMAL.matcher(bare(head)).matches() && (SUBJECT.contains(t0) || OBJECT_PRON.contains(t0)
                || DETERMINERS.contains(t0) || PREPOSITIONS.contains(t0) || ADVERBS.contains(t0) || WWORDS.contains(t0)
                || SUBORDINATORS.contains(t0) || FINITE.contains(t0) || context.verbs.contains(t0)
                || context.seenLower.contains(t0));
    }

    /** Contrôle d'une phrase donnée par ses morceaux dans l'ordre juste. */
    static Verdict analyse(List<String> tokens, Context context) {
        Context known = context == null ? Context.EMPTY : context;
        if (tokens == null || tokens.size() < 3) return Verdict.no("short");
        int last = tokens.size() - 1;
        boolean pinned = PINNED.matcher(tokens.get(last)).find();
        for (int i = 0; i < tokens.size(); i++) {
            String token = tokens.get(i);
            if (!LETTER_OR_DIGIT.matcher(token).find() || PUNCTUATION.matcher(token).find()) return Verdict.no("punct");
            if (SENTENCES.matcher(token).find()) return Verdict.no("sentences");
            if (i < last && SENTENCE_END.matcher(token).find()) return Verdict.no("sentences");
        }
        int commas = 0;
        for (int i = 0; i < tokens.size(); i++) {
            if (i < last && tokens.get(i).endsWith(",")) commas++;
            if (COMMA_INSIDE.matcher(tokens.get(i)).find()) commas++;
        }
        if (commas > 1) return Verdict.no("commas");
        if (!upper(tokens.getFirst())) return Verdict.no("start");
        for (int i = 0; i < tokens.size(); i++) {
            String[] parts = SPACES.split(tokens.get(i).strip());
            boolean coordinated = false;
            for (String part : parts) coordinated |= COORDINATORS.contains(lower(part));
            if (coordinated && !(i == last - 1 && pinned && parts.length == 1)) return Verdict.no("coordination");
        }
        List<Clause> parts = clauses(tokens);
        if (parts.stream().anyMatch(Clause::ambiguous)) return Verdict.no("adjectives");
        // Début : un seul groupe à majuscule peut ouvrir la phrase, sauf si le premier mot n'a de majuscule qu'en tête.
        int starters = 0;
        for (Clause part : parts) {
            int index = part.start();
            for (Unit unit : part.units()) {
                if (!(index + unit.size() - 1 == last && pinned) && upper(unit.first())) starters++;
                index += unit.size();
            }
        }
        String head = SPACES.split(tokens.getFirst().strip())[0];
        boolean startOnly = startOnly(head, known);
        if (starters > 1 && !startOnly) return Verdict.no("starter");
        // Deux noms de même genre (ou de genre inconnu) dans deux groupes peuvent s'échanger (« Der Hund sieht den
        // Mann »), ou l'objet passer en tête (« Die Meldung hat die Stadt bestätigt ») : groupe nominal, nom seul, nom seul
        // après une préposition (genre inconnu : même genre) ; nom d'un groupe à préposition et déterminant : seulement à
        // genre connu et égal. Un nom qui porte la ponctuation garde sa place ; un mot du temps ne s'échange qu'avec un
        // autre mot du temps.
        List<Head> heads = new ArrayList<>();
        for (Clause part : parts) {
            int index = part.start();
            for (Unit unit : part.units()) {
                List<String> unitWords = new ArrayList<>();
                for (String token : unit.tokens) for (String word : SPACES.split(token.strip())) unitWords.add(word);
                String lead = lower(unitWords.getFirst());
                String kind = PREPOSITIONS.contains(lead)
                        ? CONTRACTIONS.contains(lead) || unitWords.size() > 1 && DETERMINERS.contains(lower(unitWords.get(1))) ? "pp" : "bare"
                        : "np";
                for (int w = 0; w < unitWords.size(); w++) {
                    String word = unitWords.get(w);
                    if (index == 0 && w == 0 && startOnly || !upper(word) || FORMAL.matcher(bare(word)).matches()
                            || ENDS.matcher(word).find()) continue;
                    heads.add(new Head(index, bare(word), kind, TIME_WORDS.contains(bare(word))));
                }
                index += unit.size();
            }
        }
        for (int i = 0; i < heads.size(); i++) {
            for (int j = i + 1; j < heads.size(); j++) {
                Head one = heads.get(i);
                Head two = heads.get(j);
                if (one.unit() == two.unit() || one.time() != two.time()) continue;
                String a = known.gender(one.word());
                String b = known.gender(two.word());
                boolean loose = !"pp".equals(one.kind()) && !"pp".equals(two.kind());
                if (loose ? a == null || b == null || a.equals(b) : a != null && a.equals(b)) return Verdict.no("nouns");
            }
        }
        int total = 0;
        int slots = 0;
        boolean subordinateFirst = false;
        boolean interjection = parts.size() == 2 && parts.getFirst().tokens().size() == 1;
        for (int k = 0; k < parts.size(); k++) {
            List<Unit> list = parts.get(k).units();
            Shape shape = new Shape(list, known);
            String first = lower(SPACES.split(list.getFirst().first().strip())[0]);
            int rigid;
            if (list.size() == 1) {
                rigid = 1;
            } else if (k == 0 || k == 1 && interjection) {
                if (k == 0 && SUBORDINATORS.contains(first) && parts.size() > 1) {
                    subordinateFirst = true;
                    rigid = 1 + (shape.subject(1) ? 1 : 0);
                } else if (!FORMAL.matcher(bare(list.getFirst().first())).matches() && (SUBJECT.contains(first)
                        || OBJECT_PRON.contains(first) || DETERMINERS.contains(first) || PREPOSITIONS.contains(first)
                        || ADVERBS.contains(first) || WWORDS.contains(first) || TIME_HEADS.contains(first))) {
                    // Verbe conjugué reconnu juste après le premier groupe : la 2e place est sûre ; sinon, le 2e groupe peut bouger.
                    rigid = shape.verb(1) ? 2 + (shape.subject(2) ? 1 : 0) : 1;
                } else if (FINITE.contains(first) || known.verbs.contains(first) || tokens.get(last).endsWith("?")
                        || shape.single(1) && "Sie".equals(bare(list.get(1).first()))) {
                    rigid = 1 + (shape.subject(1) ? 1 : 0);
                } else {
                    rigid = 1 + (shape.verb(1) ? 1 + (shape.subject(2) ? 1 : 0) : shape.subject(1) ? 1 : 0);
                }
            } else if (SUBORDINATORS.contains(first) || RELATIVES.contains(first)) {
                rigid = 1 + (shape.subject(1) ? 1 : 0);
            } else if (k == 1 && subordinateFirst && shape.single(0) && !upper(list.getFirst().first())
                    && (shape.verb(0) || !(ADVERBS.contains(first) || DETERMINERS.contains(first) || PREPOSITIONS.contains(first)
                    || SUBJECT.contains(first) || OBJECT_PRON.contains(first)))) {
                rigid = 1 + (shape.subject(1) ? 1 : 0);
            } else {
                return Verdict.no("clause");
            }
            boolean pinnedHere = k == parts.size() - 1 ? pinned : true;
            // Verbes groupés en fin de proposition (« helfen kann. », « gemacht hat. ») : l'infinitif ou le participe
            // avant le dernier verbe reste à sa place.
            int end = list.size() - (pinnedHere ? 1 : 0);
            if (pinnedHere && shape.single(list.size() - 1) && verbLike(lower(list.getLast().first()), known)) {
                while (end - 1 >= rigid && shape.single(end - 1) && clusterVerb(lower(list.get(end - 1).first()), known)) end--;
            }
            total += Math.max(0, end - rigid);
            if (list.size() >= 2) slots++;
        }
        // Un groupe mobile peut passer d'une proposition à l'autre (« Wenn es heute regnet, … ») : avec deux propositions
        // qui ont chacune une place libre, aucun groupe mobile n'est admis.
        if (slots > 1 && total > 0) return Verdict.no("free-clauses");
        if (total > 1) return Verdict.no("free");
        return Verdict.OK;
    }

    /** Lecture des groupes d'une proposition : mot seul, pronom sujet, verbe conjugué reconnu. */
    private record Shape(List<Unit> list, Context context) {
        boolean single(int index) {
            return index >= 0 && index < list.size() && list.get(index).size() == 1 && !multi(list.get(index).first());
        }

        boolean subject(int index) {
            return single(index) && (RIGID_PRONOUNS.contains(lower(list.get(index).first()))
                    || "Sie".equals(bare(list.get(index).first())));
        }

        boolean verb(int index) {
            if (!single(index)) return false;
            String word = lower(list.get(index).first());
            return FINITE.contains(word) || context.verbs.contains(word);
        }

        String text(int index) {
            return bare(String.join(" ", list.get(index).tokens));
        }
    }

    /** Dernier mot verbal d'une proposition : verbe conjugué ou connu, participe, particule séparable. */
    private static boolean verbLike(String word, Context context) {
        return FINITE.contains(word) || context.verbs.contains(word) || PARTICIPLE.matcher(word).matches()
                || SEPARABLE_PREFIXES.contains(word);
    }

    /** Infinitif ou participe d'un groupe verbal final (jamais un adverbe). */
    private static boolean clusterVerb(String word, Context context) {
        if (ADVERBS.contains(word)) return false;
        return PARTICIPLE.matcher(word).matches() || context.verbs.contains(word) && INFINITIVE.matcher(word).matches()
                || CLUSTER_WORDS.contains(word);
    }

    // -----------------------------------------------------------------------------------------------------------------
    // Règle d'ordre des mots

    /**
     * Règle courte de l'ordre des mots d'une phrase admise, seulement quand elle est sûre (une ou deux lignes séparées par
     * un saut de ligne), sinon null :
     * <ul>
     *   <li>subordonnée (weil, dass, wenn, ob, obwohl, nachdem, bevor, sobald, falls, seitdem) : verbe conjugué à la
     *   fin ; la principale qui suit commence par son verbe ;</li>
     *   <li>question : avec un mot interrogatif, le verbe juste après ; sans, le verbe en tête ;</li>
     *   <li>phrase déclarative au verbe conjugué reconnu en 2e place : verbe à particule (particule à la fin), verbe de
     *   modalité (infinitif à la fin), passé composé avec haben (participe en ge- à la fin), inversion (adverbe ou
     *   complément en tête, sujet pronom après le verbe), ou la 2e place seule.</li>
     * </ul>
     */
    static String rule(List<String> tokens, Context context) {
        Context known = context == null ? Context.EMPTY : context;
        if (!analyse(tokens, known).unique()) return null;
        String closing = tokens.getLast();
        List<Clause> parts = clauses(tokens);
        // Subordonnée sûre, verbe conjugué reconnu à la fin.
        for (int k = 0; k < parts.size(); k++) {
            Clause clause = parts.get(k);
            List<Unit> list = clause.units();
            String first = lower(SPACES.split(list.getFirst().first().strip())[0]);
            if (!SAFE_SUBORDINATORS.contains(first) || list.size() < 3) continue;
            Shape shape = new Shape(list, known);
            if (!shape.verb(list.size() - 1)) continue;
            List<String> lines = new ArrayList<>();
            lines.add("Après « %s », le verbe conjugué (« %s ») va à la fin de la proposition.".formatted(first,
                    shape.text(list.size() - 1)));
            if (k == 0 && parts.size() == 2) {
                List<Unit> main = parts.get(1).units();
                Shape after = new Shape(main, known);
                if (main.size() >= 2 && after.verb(0)) {
                    lines.add("La proposition principale qui suit commence par son verbe conjugué (« %s »).".formatted(after.text(0)));
                }
            }
            return String.join("\n", lines);
        }
        if (parts.size() != 1) return null;
        List<Unit> list = parts.getFirst().units();
        if (list.size() < 3) return null;
        Shape shape = new Shape(list, known);
        String first = lower(SPACES.split(list.getFirst().first().strip())[0]);
        if (closing.endsWith("?")) {
            if (WWORDS.contains(first) && shape.verb(1)) {
                return "Question avec « %s » : le verbe conjugué (« %s ») vient juste après.".formatted(shape.text(0), shape.text(1));
            }
            if (shape.verb(0) && !WWORDS.contains(first)) {
                return "Question sans mot interrogatif : le verbe conjugué (« %s ») ouvre la phrase.".formatted(shape.text(0));
            }
            return null;
        }
        if (!closing.endsWith(".") || !shape.verb(1)) return null;
        String verb = shape.text(1);
        // Dernier mot écrit en minuscules (un nom n'est jamais pris pour un infinitif ou une particule).
        String lastWord = shape.single(list.size() - 1) && !upper(list.getLast().first()) ? lower(list.getLast().first()) : null;
        // Fin de la phrase : la règle entière, et sa forme courte après la ligne de l'inversion.
        String end = null;
        String shortEnd = null;
        if (lastWord != null) {
            if (SEPARABLE_PREFIXES.contains(lastWord) && !"zusammen".equals(lastWord) && !SEIN.contains(lower(verb))
                    && !MODALS.contains(lower(verb))) {
                end = "Verbe à particule : le verbe conjugué (« %s ») est en 2e position, la particule (« %s ») va à la fin."
                        .formatted(verb, lastWord);
                shortEnd = "Verbe à particule : la particule (« %s ») va à la fin.".formatted(lastWord);
            } else if (MODALS.contains(lower(verb)) && (known.verbs.contains(lastWord) || FINITE.contains(lastWord))
                    && INFINITIVE.matcher(lastWord).matches() && !ADVERBS.contains(lastWord)) {
                end = "Verbe de modalité : « %s » est en 2e position, l’infinitif (« %s ») va à la fin.".formatted(verb, lastWord);
                shortEnd = "Verbe de modalité : l’infinitif (« %s ») va à la fin.".formatted(lastWord);
            } else if (HABEN.contains(lower(verb)) && PARTICIPLE.matcher(lastWord).matches()) {
                end = "Passé composé : l’auxiliaire (« %s ») est en 2e position, le participe (« %s ») va à la fin."
                        .formatted(verb, lastWord);
                shortEnd = "Passé composé : le participe (« %s ») va à la fin.".formatted(lastWord);
            }
        }
        // Adverbe ou complément en tête (jamais « bitte », « ja »… devant un impératif ou une réponse).
        boolean opener = (ADVERBS.contains(first) || TIME_HEADS.contains(first) || PREPOSITIONS.contains(first))
                && !NOT_OPENERS.contains(first);
        boolean subjectFirst = shape.subject(0);
        if (opener && !SUBJECT.contains(first) && shape.subject(2)) {
            String inversion = "La phrase commence par « %s » : le verbe conjugué (« %s ») reste en 2e position, le sujet (« %s ») passe après lui."
                    .formatted(shape.text(0), verb, shape.text(2));
            return shortEnd == null ? inversion : inversion + "\n" + shortEnd;
        }
        if (end != null) return end;
        if (subjectFirst) {
            return "Le verbe conjugué (« %s ») est en 2e position, juste après le sujet (« %s »).".formatted(verb, shape.text(0));
        }
        return null;
    }

    // -----------------------------------------------------------------------------------------------------------------
    // Ordre attendu

    /**
     * Place juste de chaque morceau servi : indices des morceaux ({@code tokens}, dans l'ordre servi) qui redonnent la
     * phrase bout à bout (deux morceaux identiques gardent l'ordre servi) ; null si la phrase ne se refait pas.
     */
    static List<Integer> order(List<String> tokens, String sentence) {
        String target = GameRules.normalizeSentence(sentence);
        List<String> texts = tokens == null ? List.of() : tokens.stream().map(GameRules::normalizeSentence).toList();
        List<Integer> found = new ArrayList<>();
        return place(texts, target, 0, new boolean[texts.size()], found) ? List.copyOf(found) : null;
    }

    private static boolean place(List<String> texts, String target, int at, boolean[] used, List<Integer> found) {
        if (found.size() == texts.size()) return at == target.length();
        Set<String> tried = new HashSet<>();
        for (int index = 0; index < texts.size(); index++) {
            String text = texts.get(index);
            if (used[index] || !tried.add(text) || text.isEmpty()) continue;
            int next = at + text.length();
            if (!target.startsWith(text, at) || next < target.length() && target.charAt(next) != ' ') continue;
            used[index] = true;
            found.add(index);
            if (place(texts, target, next < target.length() ? next + 1 : next, used, found)) return true;
            used[index] = false;
            found.removeLast();
        }
        return false;
    }

    // -----------------------------------------------------------------------------------------------------------------
    // Outils

    private static String nfc(String value) {
        return value == null ? "" : Normalizer.normalize(value, Normalizer.Form.NFC);
    }

    static String bare(String token) {
        String value = nfc(token);
        return TRAILING.matcher(LEADING.matcher(value).replaceAll("")).replaceAll("");
    }

    static String lower(String token) {
        return bare(token).toLowerCase(Locale.GERMAN);
    }

    private static boolean upper(String token) {
        return UPPER.matcher(bare(token)).find();
    }

    private static boolean ends(String token) {
        return ENDS.matcher(token).find();
    }

    private static boolean adjectiveLike(String word) {
        return ADJECTIVE.matcher(word).matches();
    }

    private static boolean multi(String token) {
        return SPACES.matcher(token.strip()).find();
    }
}
