package org.linguacap.learning;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.linguacap.learning.GameRules.Choice;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.SortGames.Candidate;
import org.linguacap.learning.SortGames.Lexicon;

/**
 * Prépositions et cas (EVO-158), sans base. Quatre cases : accusatif, datif, génitif, préposition mixte (datif pour
 * « wo ? », accusatif pour « wohin ? »). Cinq types d'éléments, tous tirés du cours :
 * <ul>
 *   <li>{@link #PREPOSITION} : une préposition du cours (lexique ou rections), rangée d'après la grammaire (table
 *   écrite pour LinguaKlar ; ab, bis et entlang, dont le cas dépend de l'emploi, ne sont pas proposés) ;</li>
 *   <li>{@link #RECTION} : un verbe, un adjectif, un nom ou une expression et sa préposition (« warten auf … »), avec le
 *   cas donné par le cours (qui doit s'accorder avec la table) ;</li>
 *   <li>{@link #OBJECT} : un verbe et le cas de son complément (helfen + datif) ;</li>
 *   <li>{@link #PLACE} : un verbe de position ou de déplacement (stehen : wo ? datif ; stellen : wohin ? accusatif) ;</li>
 *   <li>{@link #GROUP} : un groupe « préposition + déterminant + nom » d'une phrase du cours (« auf den Tisch »), dont le
 *   cas se lit au déterminant et au nom (genre et nombre connus du cours) ; un groupe ambigu n'est pas proposé.</li>
 * </ul>
 */
final class SortCases {
    static final String ACC = "accusative";
    static final String DAT = "dative";
    static final String GEN = "genitive";
    static final String MIXED = "mixed";
    static final String PREPOSITION = "preposition";
    static final String RECTION = "rection";
    static final String OBJECT = "object";
    static final String PLACE = "place";
    static final String GROUP = "group";
    /** Cases d'une préposition seule : son cas, ou « mixte » (accusatif ou datif selon la question). */
    static final List<Choice> OPTIONS = List.of(new Choice(ACC, "Accusatif"), new Choice(DAT, "Datif"),
            new Choice(GEN, "Génitif"), new Choice(MIXED, "Mixte : acc. ou dat."));
    /** Cases d'un groupe, d'une rection ou d'un verbe : le cas employé ici, jamais « mixte ». */
    static final List<Choice> CASE_OPTIONS = OPTIONS.subList(0, 3);

    /** Cas des prépositions (écrite pour LinguaKlar) ; ab, bis et entlang n'y sont pas. */
    static final Map<String, String> TABLE = Map.ofEntries(
            Map.entry("durch", ACC), Map.entry("für", ACC), Map.entry("gegen", ACC), Map.entry("ohne", ACC),
            Map.entry("um", ACC),
            Map.entry("aus", DAT), Map.entry("bei", DAT), Map.entry("mit", DAT), Map.entry("nach", DAT),
            Map.entry("seit", DAT), Map.entry("von", DAT), Map.entry("zu", DAT), Map.entry("gegenüber", DAT),
            Map.entry("außer", DAT), Map.entry("laut", DAT), Map.entry("zufolge", DAT),
            Map.entry("wegen", GEN), Map.entry("trotz", GEN), Map.entry("während", GEN), Map.entry("statt", GEN),
            Map.entry("anstatt", GEN), Map.entry("innerhalb", GEN), Map.entry("außerhalb", GEN),
            Map.entry("aufgrund", GEN), Map.entry("infolge", GEN), Map.entry("angesichts", GEN),
            Map.entry("an", MIXED), Map.entry("auf", MIXED), Map.entry("hinter", MIXED), Map.entry("in", MIXED),
            Map.entry("neben", MIXED), Map.entry("über", MIXED), Map.entry("unter", MIXED), Map.entry("vor", MIXED),
            Map.entry("zwischen", MIXED));
    private static final Set<String> CORE_GENITIVE = Set.of("wegen", "trotz", "während", "statt");
    private static final Set<String> WITH_VON = Set.of("innerhalb", "außerhalb", "aufgrund");
    /** Contractions : préposition et cas. */
    private static final Map<String, String[]> CONTRACTIONS = Map.of("im", new String[] {"in", DAT},
            "am", new String[] {"an", DAT}, "vom", new String[] {"von", DAT}, "zum", new String[] {"zu", DAT},
            "beim", new String[] {"bei", DAT}, "zur", new String[] {"zu", DAT}, "ins", new String[] {"in", ACC},
            "ans", new String[] {"an", ACC}, "aufs", new String[] {"auf", ACC});
    private static final Set<String> ARTICLES = Set.of("der", "die", "das", "den", "dem", "des", "ein", "eine", "einen",
            "einem", "einer", "eines", "kein", "keine", "keinen", "keinem", "keiner", "keines");
    private static final Set<String> POLITE = Set.of("Sie", "Ihnen", "Ihr", "Ihre", "Ihren", "Ihrem", "Ihrer", "Ihres");

    private static final String NOUN = "([A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜa-zäöüß][a-zäöüß]+)*)";
    private static final String ADJECTIVE = "(?:([a-zäöüß]+(?:e|en|er|es|em))\\s+)?";
    private static final String DETERMINER = "(der|die|das|den|dem|des|(?:k|m|d|s)?ein(?:e|en|em|er|es)?"
            + "|ihr(?:e|en|em|er|es)?|Ihr(?:e|en|em|er|es)?|unser(?:e|en|em|er|es)?|eu(?:er|re|ren|rem|rer|res))";
    private static final Pattern GROUP_PATTERN = Pattern.compile("(?U)(?<![\\p{L}])((?i:" + String.join("|",
            TABLE.keySet().stream().sorted(Comparator.comparingInt(String::length).reversed()).toList()) + "))\\s+"
            + DETERMINER + "\\s+" + ADJECTIVE + NOUN + "(?![\\p{L}])");
    private static final Pattern SECOND = Pattern.compile("(?U)\\s+und\\s+" + DETERMINER + "\\s+" + ADJECTIVE + NOUN
            + "(?![\\p{L}])");
    private static final Pattern CONTRACTION_PATTERN = Pattern.compile("(?U)(?<![\\p{L}])((?i:aufs|beim|ins|ans|vom|zum|zur|im|am))\\s+"
            + ADJECTIVE + NOUN + "(?![\\p{L}])");

    private SortCases() {}

    static List<Candidate> candidates(List<GamePools.Word> words, List<GamePools.Sentence> sentences, Lexicon lexicon) {
        List<Candidate> list = new ArrayList<>();
        Map<String, GamePools.Word> prepositions = new LinkedHashMap<>();
        for (GamePools.Word word : words) {
            if (word.word() == null) continue;
            String text = SortGames.nfc(word.word()).strip();
            String lower = SortGames.lower(text);
            if ("preposition".equals(word.partOfSpeech()) && TABLE.containsKey(lower)) prepositions.put(lower, word);
            for (GamePools.Government government : word.governs() == null ? List.<GamePools.Government>of() : word.governs()) {
                if (government.preposition() != null && TABLE.containsKey(government.preposition())) {
                    prepositions.putIfAbsent(government.preposition(), null);
                }
            }
            if (!"preposition".equals(word.partOfSpeech())) list.addAll(fromWord(word, text));
        }
        prepositions.forEach((preposition, word) -> list.add(preposition(preposition, word)));
        Map<String, GamePools.Word> owners = new LinkedHashMap<>();
        Set<String> texts = new LinkedHashSet<>();
        for (GamePools.Word word : words) {
            if (word.example() == null || word.example().isBlank()) continue;
            String text = SortGames.nfc(word.example()).strip();
            if (texts.add(text)) owners.put(text, word);
        }
        for (GamePools.Sentence sentence : sentences) {
            if (sentence.text() != null && !"example".equals(sentence.source())) texts.add(SortGames.nfc(sentence.text()).strip());
        }
        for (String text : texts) list.addAll(groups(text, owners.get(text), lexicon));
        return list;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Prépositions

    static Candidate preposition(String preposition, GamePools.Word word) {
        String kind = TABLE.get(preposition);
        String explanation = switch (kind) {
            case ACC -> SortGames.lines("%s est toujours suivi de l’accusatif.".formatted(preposition),
                    "Toujours à l’accusatif : durch, für, gegen, ohne, um.");
            case DAT -> switch (preposition) {
                case "laut" -> "laut se construit avec le datif ; dans la langue écrite, on trouve aussi le génitif.";
                case "zufolge" -> "zufolge se place après le nom et se construit avec le datif (der Studie zufolge).";
                case "gegenüber" -> "gegenüber se construit avec le datif ; avec un pronom, il se place après (mir gegenüber).";
                default -> SortGames.lines("%s est toujours suivi du datif.".formatted(preposition),
                        "Toujours au datif : aus, bei, mit, nach, seit, von, zu.");
            };
            case GEN -> CORE_GENITIVE.contains(preposition)
                    ? SortGames.lines("%s est suivi du génitif ; à l’oral, on entend aussi le datif.".formatted(preposition),
                            "De même : wegen, trotz, während, statt.")
                    : SortGames.lines("%s est suivi du génitif, comme d’autres prépositions surtout écrites (aufgrund, infolge, angesichts)."
                                    .formatted(preposition),
                            WITH_VON.contains(preposition) ? "On peut aussi dire %s von + datif.".formatted(preposition) : null);
            default -> SortGames.lines(
                    "%s est une préposition mixte : datif pour dire où l’on est (wo ?), accusatif pour dire où l’on va (wohin ?)."
                            .formatted(preposition),
                    "Les neuf prépositions mixtes : an, auf, hinter, in, neben, über, unter, vor, zwischen.");
        };
        String solution = MIXED.equals(kind) ? preposition + " + Dat. (wo?) / + Akk. (wohin?)" : preposition + " + " + abbreviation(kind);
        return new Candidate("p:" + preposition, PREPOSITION, kind, Item.sorted(preposition, null,
                word == null ? null : word.translation(), word == null ? null : word.translationEn(), PREPOSITION, null,
                OPTIONS, kind, solution, explanation, word == null ? null : word.example()));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Rections, compléments, verbes de position

    private static List<Candidate> fromWord(GamePools.Word word, String text) {
        List<Candidate> list = new ArrayList<>();
        List<GamePools.Government> governs = word.governs() == null ? List.of() : word.governs();
        Set<String> questions = new LinkedHashSet<>();
        String objectCase = null;
        for (GamePools.Government government : governs) {
            String grammatical = government.grammaticalCase();
            if (!ACC.equals(grammatical) && !DAT.equals(grammatical) && !GEN.equals(grammatical)) continue;
            String preposition = government.preposition();
            if (preposition == null && government.question() == null) preposition = beforeEllipsis(text);
            if (preposition != null) {
                Candidate rection = rection(word, text, preposition, grammatical);
                if (rection != null) list.add(rection);
                continue;
            }
            if (government.question() != null) {
                questions.add(government.question());
                continue;
            }
            if (objectCase == null) objectCase = grammatical;
        }
        if (questions.size() == 1 && "verb".equals(word.partOfSpeech())) {
            String question = questions.iterator().next();
            list.add(place(word, text, "wohin".equals(question) ? ACC : DAT));
        }
        if (objectCase != null && !GEN.equals(objectCase) && plainExpression(text)
                && ("verb".equals(word.partOfSpeech()) || "expression".equals(word.partOfSpeech()))) {
            list.add(object(word, text, objectCase));
        }
        return list;
    }

    /** Préposition placée juste avant « … » (« Ich interessiere mich für … »), ou null. */
    private static String beforeEllipsis(String text) {
        Matcher matcher = Pattern.compile("(?U)(?:^|\\s)(\\p{L}+)\\s*…").matcher(text);
        String found = null;
        while (matcher.find()) {
            String candidate = SortGames.lower(matcher.group(1));
            if (TABLE.containsKey(candidate)) found = candidate;
        }
        return found;
    }

    /** Verbe ou expression courte sans déterminant ni ponctuation (« helfen », « es gibt »). */
    private static boolean plainExpression(String text) {
        if (text.contains("…") || text.matches("(?U).*[.!?,].*")) return false;
        String[] tokens = text.split("\\s+");
        if (tokens.length > 3) return false;
        for (String token : tokens) if (ARTICLES.contains(SortGames.lower(token))) return false;
        return true;
    }

    static Candidate rection(GamePools.Word word, String text, String preposition, String grammatical) {
        String kind = TABLE.get(preposition);
        if (kind == null || SortGames.lower(text).equals(preposition)) return null;
        if (!MIXED.equals(kind) && !kind.equals(grammatical) || MIXED.equals(kind) && GEN.equals(grammatical)) return null;
        String label = rectionLabel(text, word.partOfSpeech(), word.article(), preposition);
        if (label == null) return null;
        String explanation = switch (kind) {
            case MIXED -> SortGames.lines(ACC.equals(grammatical)
                            ? "Après ce mot, %s est suivi de l’accusatif.".formatted(preposition)
                            : "Après ce mot, %s est suivi du datif.".formatted(preposition),
                    "Une préposition mixte prend un cas fixe après un verbe, un adjectif ou un nom : on l’apprend avec lui.");
            case ACC -> "%s est toujours suivi de l’accusatif, ici aussi.".formatted(preposition);
            case DAT -> "%s est toujours suivi du datif, ici aussi.".formatted(preposition);
            default -> "%s est suivi du génitif.".formatted(preposition);
        };
        String solution = label.replace(" …", "").replace("…", "").strip() + " + " + abbreviation(grammatical);
        if (label.contains("…") && !label.endsWith("…")) solution = label + " (" + preposition + " + " + abbreviation(grammatical) + ")";
        return new Candidate("r:" + SortGames.lower(label) + "|" + preposition, RECTION, grammatical,
                Item.sorted(label, null, word.translation(), word.translationEn(), RECTION, preposition, CASE_OPTIONS, grammatical,
                        solution, explanation, word.example()));
    }

    /**
     * Libellé d'une rection : « warten auf … », « der Grund für … », « Angst vor … haben », « mit … einverstanden sein » ;
     * une entrée qui contient déjà la préposition reste telle quelle (« teilnehmen an … », « Ich bitte Sie um … ») ;
     * null pour une phrase entière ou une préposition qui n'annonce pas le complément.
     */
    static String rectionLabel(String text, String partOfSpeech, String article, String preposition) {
        if (text.contains("…")) {
            return Pattern.compile("(?iU)(?:^|\\s)" + Pattern.quote(preposition) + "\\s*…").matcher(text).find() ? text : null;
        }
        if (text.matches("(?U).*[.!?,;:].*")) return null;
        List<String> tokens = List.of(text.split("\\s+"));
        if (tokens.stream().anyMatch(token -> SortGames.lower(token).equals(preposition))) {
            return SortGames.lower(tokens.get(tokens.size() - 1)).equals(preposition) ? text + " …" : text;
        }
        String last = tokens.get(tokens.size() - 1);
        boolean infinitive = tokens.size() >= 2 && !"sich".equals(tokens.get(0)) || tokens.size() >= 3;
        if (!infinitive || !last.matches("(?U)[a-zäöüß]+n")) {
            String head = "noun".equals(partOfSpeech) && article != null ? article + " " + text : text;
            return head + " " + preposition + " …";
        }
        // Expression à l'infinitif : le groupe avant le verbe final (et avant un adjectif qui le précède).
        int at = tokens.size() - 1;
        while (at > 0 && tokens.get(at - 1).matches("(?U)[a-zäöüß]+") && !"sich".equals(tokens.get(at - 1))
                && !ARTICLES.contains(tokens.get(at - 1))) {
            at--;
        }
        List<String> built = new ArrayList<>(tokens.subList(0, at));
        built.add(preposition);
        built.add("…");
        built.addAll(tokens.subList(at, tokens.size()));
        return String.join(" ", built);
    }

    private static Candidate object(GamePools.Word word, String text, String grammatical) {
        String explanation;
        if ("es gibt".equals(SortGames.lower(text))) {
            explanation = "Après es gibt, le complément est toujours à l’accusatif.";
        } else if (DAT.equals(grammatical)) {
            explanation = SortGames.lines("%s se construit avec le datif.".formatted(text),
                    "À apprendre avec le verbe, comme helfen, danken, gefallen, gehören et antworten.");
        } else {
            explanation = "%s se construit avec l’accusatif, comme la plupart des verbes qui ont un complément d’objet.".formatted(text);
        }
        return new Candidate("o:" + SortGames.lower(text), OBJECT, grammatical, Item.sorted(text, null, word.translation(),
                word.translationEn(), OBJECT, null, CASE_OPTIONS, grammatical, text + " + " + abbreviation(grammatical), explanation,
                word.example()));
    }

    private static Candidate place(GamePools.Word word, String text, String grammatical) {
        String explanation = ACC.equals(grammatical)
                ? SortGames.lines("%s dit un déplacement (wohin ?) : avec une préposition mixte, on emploie l’accusatif.".formatted(text),
                        "stellen, legen, setzen, hängen : wohin ? → accusatif.")
                : SortGames.lines("%s dit une position (wo ?) : avec une préposition mixte, on emploie le datif.".formatted(text),
                        "stehen, liegen, sitzen, hängen : wo ? → datif.");
        String solution = text + (ACC.equals(grammatical) ? " (wohin?) + Akk." : " (wo?) + Dat.");
        return new Candidate("l:" + SortGames.lower(text), PLACE, grammatical, Item.sorted(text, null, word.translation(),
                word.translationEn(), PLACE, null, CASE_OPTIONS, grammatical, solution, explanation, word.example()));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Groupes des phrases du cours

    /** Forme d'un déterminant après une préposition. */
    enum Form { BARE, E, DAS, EN, EM, ER, ES }

    static Form form(String determiner) {
        return switch (determiner) {
            case "das" -> Form.DAS;
            case "die" -> Form.E;
            case "den" -> Form.EN;
            case "dem" -> Form.EM;
            case "der" -> Form.ER;
            case "des" -> Form.ES;
            case "unser", "euer" -> Form.BARE;
            default -> determiner.endsWith("em") ? Form.EM : determiner.endsWith("en") ? Form.EN
                    : determiner.endsWith("er") ? Form.ER : determiner.endsWith("es") ? Form.ES
                    : determiner.endsWith("e") ? Form.E : Form.BARE;
        };
    }

    /** Groupes « préposition + déterminant (+ adjectif) + nom » et contractions d'une phrase. */
    static List<Candidate> groups(String sentence, GamePools.Word owner, Lexicon lexicon) {
        List<Candidate> list = new ArrayList<>();
        Matcher matcher = GROUP_PATTERN.matcher(sentence);
        while (matcher.find()) {
            String preposition = SortGames.lower(matcher.group(1));
            String determiner = matcher.group(2);
            String adjective = matcher.group(3);
            String noun = matcher.group(4);
            if (POLITE.contains(noun) || adjective != null && ARTICLES.contains(adjective)) continue;
            String kind = TABLE.get(preposition);
            if (kind == null || "zufolge".equals(preposition)) continue;
            Form form = form(determiner);
            String grammatical = caseOf(form, kind, noun, lexicon);
            if (grammatical == null || !allowed(kind, grammatical)) continue;
            String label = preposition + " " + determiner + (adjective == null ? "" : " " + adjective) + " " + noun;
            if ("zwischen".equals(preposition)) {
                // « zwischen dem Bett und dem Schrank » : les deux noms, au même cas.
                Matcher second = SECOND.matcher(sentence).region(matcher.end(), sentence.length());
                if (second.lookingAt() && !POLITE.contains(second.group(3))
                        && grammatical.equals(caseOf(form(second.group(1)), kind, second.group(3), lexicon))) {
                    label += " und " + second.group(1) + (second.group(2) == null ? "" : " " + second.group(2)) + " "
                            + second.group(3);
                }
            }
            list.add(group(label, sentence, owner, preposition, kind, grammatical, cue(form, grammatical)));
        }
        Matcher contracted = CONTRACTION_PATTERN.matcher(sentence);
        while (contracted.find()) {
            String token = SortGames.lower(contracted.group(1));
            String adjective = contracted.group(2);
            String noun = contracted.group(3);
            if (POLITE.contains(noun) || adjective != null && adjective.endsWith("sten")) continue;
            String[] parts = CONTRACTIONS.get(token);
            String article = lexicon.article(noun);
            boolean plural = lexicon.plurals.contains(SortGames.lower(noun)) && article == null;
            if (plural) continue;
            if ("zur".equals(token) ? article != null && !"die".equals(article)
                    : ACC.equals(parts[1]) ? article != null && !"das".equals(article)
                    : article != null && "die".equals(article)) {
                continue;
            }
            String label = token + (adjective == null ? "" : " " + adjective) + " " + noun;
            String cue = "zur".equals(token) ? "zur = zu der : datif."
                    : ACC.equals(parts[1]) ? "%s = %s das : accusatif.".formatted(token, parts[0])
                    : "%s = %s dem : datif.".formatted(token, parts[0]);
            list.add(group(label, sentence, owner, parts[0], TABLE.get(parts[0]), parts[1], cue));
        }
        return list;
    }

    /** Cas lu au déterminant et au nom (genre et nombre connus du cours) ; null s'il est ambigu. */
    static String caseOf(Form form, String kind, String noun, Lexicon lexicon) {
        String lower = SortGames.lower(noun);
        String article = lexicon.article(noun);
        boolean plural = lexicon.plurals.contains(lower);
        boolean weak = article == null && plural && (lower.endsWith("n") && "der".equals(lexicon.article(lower.substring(0, lower.length() - 1)))
                || lower.endsWith("en") && "der".equals(lexicon.article(lower.substring(0, lower.length() - 2))));
        // Datif pluriel en -n d'un pluriel du cours (die Kinder → den Kindern).
        boolean dativePlural = article == null && !plural && lower.endsWith("n") && lower.length() > 3
                && lexicon.plurals.contains(lower.substring(0, lower.length() - 1));
        return switch (form) {
            case EM -> "die".equals(article) || article == null && plural ? null : DAT;
            case ES -> GEN.equals(kind) && !"die".equals(article) && genitiveNoun(lower, lexicon) ? GEN : null;
            case BARE, DAS -> article == null && !plural && !dativePlural || "das".equals(article) ? ACC : null;
            case E -> "die".equals(article) || article == null && !dativePlural ? ACC : null;
            // « den Lehrer » : accusatif même si le pluriel a la même forme (le datif pluriel serait « den Lehrern »).
            case EN -> "der".equals(article) && (!plural || !lower.endsWith("n") && !lower.endsWith("s")) ? ACC
                    : article == null && (plural && !weak || dativePlural) ? DAT : null;
            case ER -> {
                if (GEN.equals(kind)) yield "die".equals(article) || article == null ? GEN : null;
                yield "die".equals(article) || article == null && !plural ? DAT : null;
            }
        };
    }

    /** Nom au génitif après des / eines : masculin ou neutre du cours avec -s ou -es (des Regens), ou inconnu. */
    private static boolean genitiveNoun(String lower, Lexicon lexicon) {
        for (String base : List.of(lower.endsWith("es") ? lower.substring(0, lower.length() - 2) : "",
                lower.endsWith("s") ? lower.substring(0, lower.length() - 1) : "", lower)) {
            String article = base.isEmpty() ? null : lexicon.article(base);
            if (article != null) return !"die".equals(article);
        }
        return !lexicon.plurals.contains(lower);
    }

    private static boolean allowed(String kind, String grammatical) {
        return switch (grammatical) {
            case ACC -> ACC.equals(kind) || MIXED.equals(kind);
            case DAT -> DAT.equals(kind) || MIXED.equals(kind);
            default -> GEN.equals(kind);
        };
    }

    private static String cue(Form form, String grammatical) {
        return switch (form) {
            case EM -> "La terminaison -em (dem, einem, meinem…) est celle du datif.";
            case ES -> "La terminaison -es (des, eines…) est celle du génitif ; le nom masculin ou neutre prend souvent -s ou -es.";
            case ER -> GEN.equals(grammatical) ? "der (einer, meiner…) marque ici le génitif : nom féminin ou pluriel."
                    : "Devant un nom féminin, der (einer, meiner…) marque le datif.";
            case EN -> ACC.equals(grammatical) ? "den (einen, meinen…) devant un nom masculin singulier : c’est l’accusatif."
                    : "den devant un nom au pluriel : c’est le datif pluriel (le nom prend -n).";
            case E -> "die (eine, meine…) après une préposition : accusatif, féminin ou pluriel.";
            default -> "das, ein, mein… devant un nom neutre, après une préposition : c’est l’accusatif.";
        };
    }

    private static Candidate group(String label, String sentence, GamePools.Word owner, String preposition, String kind,
                                   String grammatical, String cue) {
        String rule;
        if (MIXED.equals(kind)) {
            String ownerText = owner == null || owner.word() == null ? null : SortGames.nfc(owner.word()).strip();
            boolean governed = owner != null && owner.governs() != null && owner.governs().stream()
                    .anyMatch(government -> preposition.equals(government.preposition())
                            && grammatical.equals(government.grammaticalCase()));
            if (governed && ownerText != null && !ownerText.contains("…")) {
                rule = ACC.equals(grammatical) ? "Ici, le cas vient de %s : %s + accusatif.".formatted(ownerText, preposition)
                        : "Ici, le cas vient de %s : %s + datif.".formatted(ownerText, preposition);
            } else {
                rule = ACC.equals(grammatical)
                        ? "%s est une préposition mixte ; ici, l’accusatif : on dit où l’on va (wohin ?), ou bien le verbe le demande."
                                .formatted(preposition)
                        : "%s est une préposition mixte ; ici, le datif : on dit où l’on est ou quand (wo ? wann ?), ou bien le verbe le demande."
                                .formatted(preposition);
            }
        } else {
            rule = switch (kind) {
                case ACC -> "%s est toujours suivi de l’accusatif.".formatted(preposition);
                case DAT -> "%s est toujours suivi du datif.".formatted(preposition);
                default -> "%s est suivi du génitif.".formatted(preposition);
            };
        }
        return new Candidate("c:" + SortGames.lower(label), GROUP, grammatical, Item.sorted(label, null, null, null, GROUP,
                sentence, CASE_OPTIONS, grammatical, label + " (" + abbreviation(grammatical) + ")", SortGames.lines(rule, cue), null));
    }

    /** Abréviation allemande du cas (Akk., Dat., Gen.). */
    static String abbreviation(String grammatical) {
        return switch (grammatical) {
            case ACC -> "Akk.";
            case DAT -> "Dat.";
            default -> "Gen.";
        };
    }
}
