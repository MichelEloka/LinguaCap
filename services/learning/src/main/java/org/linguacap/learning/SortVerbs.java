package org.linguacap.learning;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import org.linguacap.learning.GameRules.Choice;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.SortGames.Candidate;
import org.linguacap.learning.SortGames.Lexicon;

/**
 * Verbes (EVO-158), sans base : trois blocs de questions, dans cet ordre, sur les verbes du cours (sein, haben, werden et
 * les modaux mis à part).
 * <ul>
 *   <li>{@link #SEPARABLE} : préfixe séparable ou inséparable — d'après la note du cours (« séparable : an|kommen »,
 *   « inséparable »), ou un préfixe toujours inséparable (be-, ge-, er-, ver-, zer-, ent-, emp-, miss-) devant un
 *   radical, ou un participe sans ge- ; les verbes sans préfixe ne sont pas proposés ;</li>
 *   <li>{@link #AUXILIARY} : parfait avec haben ou sein (note du cours) ;</li>
 *   <li>{@link #STRENGTH} : verbe fort (participe en -en), faible (-t, même radical) ou mixte (-t avec une autre voyelle :
 *   bringen, denken, kennen…), d'après le participe du cours ; un participe d'une autre forme n'est pas proposé.</li>
 * </ul>
 * Un bloc n'est joué que s'il a au moins {@link #BLOCK_MIN} verbes et deux réponses différentes.
 */
final class SortVerbs {
    static final String SEPARABLE = "separable";
    static final String AUXILIARY = "auxiliary";
    static final String STRENGTH = "strength";
    static final List<String> BLOCKS = List.of(SEPARABLE, AUXILIARY, STRENGTH);
    static final int BLOCK_MIN = 3;
    static final String YES = "separable";
    static final String NO = "inseparable";
    static final String HABEN = "haben";
    static final String SEIN = "sein";
    static final String STRONG = "strong";
    static final String WEAK = "weak";
    static final String MIXED = "mixed";
    static final List<Choice> SEPARABLE_OPTIONS = List.of(new Choice(YES, "Séparable"), new Choice(NO, "Inséparable"));
    static final List<Choice> AUXILIARY_OPTIONS = List.of(new Choice(HABEN, "haben"), new Choice(SEIN, "sein"));
    static final List<Choice> STRENGTH_OPTIONS = List.of(new Choice(WEAK, "Faible"), new Choice(STRONG, "Fort"),
            new Choice(MIXED, "Mixte"));

    private static final Set<String> SET_ASIDE = Set.of("sein", "haben", "werden", "können", "müssen", "wollen", "dürfen",
            "sollen", "mögen", "möchten");
    /** Préfixes toujours inséparables. */
    private static final List<String> INSEPARABLE = List.of("miss", "emp", "ent", "ver", "zer", "be", "ge", "er");
    /** Préfixes séparables ou non selon le verbe. */
    private static final List<String> VARIABLE = List.of("wider", "wieder", "hinter", "durch", "unter", "über", "voll", "um");
    /** Particules séparables (la plus longue d'abord). */
    private static final List<String> PARTICLES = List.of("auseinander", "zusammen", "herunter", "zurecht", "zurück", "herein",
            "heraus", "hinein", "vorbei", "weiter", "kennen", "kaputt", "richtig", "statt", "krank", "fest", "fern", "frei",
            "hoch", "dazu", "teil", "nach", "fort", "mit", "weg", "auf", "aus", "ein", "vor", "bei", "weh", "los", "her",
            "hin", "ab", "an", "zu", "um", "durch", "über", "unter", "wieder")
            .stream().sorted(Comparator.comparingInt(String::length).reversed()).toList();
    /** Verbes mixtes (participe en -t avec une autre voyelle). */
    private static final Set<String> MIXED_BASES = Set.of("bringen", "denken", "kennen", "nennen", "rennen", "brennen",
            "wissen", "senden", "wenden");
    private static final Set<String> POSITIONS = Set.of("stehen", "liegen", "sitzen");
    /** Verbes au parfait avec sein sans déplacement ni changement d'état (bleiben, passieren…). */
    private static final Set<String> STILL_WITH_SEIN = Set.of("bleiben", "passieren", "geschehen", "begegnen", "gelingen");

    private SortVerbs() {}

    /** Verbe d'un élément (un verbe n'est posé qu'une fois par manche). */
    static String verbKey(Candidate candidate) {
        int colon = candidate.key().indexOf(':');
        return colon < 0 ? candidate.key() : candidate.key().substring(colon + 1);
    }

    static List<Candidate> candidates(List<GamePools.Word> words, Lexicon lexicon) {
        List<Candidate> list = new ArrayList<>();
        for (GamePools.Word word : words) {
            GamePools.Verb verb = word.verb();
            if (verb == null || verb.infinitive() == null || word.translation() == null) continue;
            String infinitive = SortGames.lower(verb.infinitive());
            if (SET_ASIDE.contains(infinitive) || !infinitive.matches("(?U)[a-zäöüß]{4,30}")) continue;
            String shown = (verb.reflexive() ? "sich " : "") + infinitive;
            Candidate separable = separable(word, verb, infinitive, shown, lexicon);
            if (separable != null) list.add(separable);
            Candidate auxiliary = auxiliary(word, verb, infinitive, shown);
            if (auxiliary != null) list.add(auxiliary);
            Candidate strength = strength(word, verb, infinitive, shown);
            if (strength != null) list.add(strength);
        }
        return list;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Séparable ou non

    static Candidate separable(GamePools.Word word, GamePools.Verb verb, String infinitive, String shown, Lexicon lexicon) {
        String participle = verb.participle() == null ? null : SortGames.lower(verb.participle());
        if (Boolean.TRUE.equals(verb.separable())) {
            String prefix = verb.prefix() != null && infinitive.startsWith(verb.prefix()) ? verb.prefix() : particle(infinitive);
            if (prefix == null || prefix.length() >= infinitive.length() - 2) return null;
            String rest = infinitive.substring(prefix.length());
            String rule = VARIABLE.contains(prefix)
                    ? "Ici, %s- est séparable : il porte l’accent et se détache au présent ; avec %s-, cela dépend du verbe."
                            .formatted(prefix, prefix)
                    : "%s- est un préfixe séparable : il porte l’accent et, au présent, il se détache et va à la fin de la phrase."
                            .formatted(prefix);
            String perfect = participle == null ? null : participle.startsWith(prefix + "ge")
                    ? "Au participe passé, ge- se glisse entre les deux : %s.".formatted(participle)
                    : "Participe passé : %s.".formatted(participle);
            return candidate(SEPARABLE, infinitive, YES, shown, word, SEPARABLE_OPTIONS, prefix + "|" + rest,
                    SortGames.lines(rule, perfect));
        }
        String prefix = null;
        boolean variable = false;
        if (Boolean.FALSE.equals(verb.separable())) {
            // Le cours dit « non séparable » de tout verbe sans particule : le préfixe doit encore être un vrai préfixe
            // (betteln, bellen n'en ont pas).
            prefix = inseparable(infinitive, lexicon);
            if (prefix == null && participle != null && !infinitive.endsWith("ieren")) {
                // Suite qui commence par une voyelle (sich erinnern → erinnert) : le participe sans ge- le confirme.
                prefix = INSEPARABLE.stream().filter(candidate -> !"ge".equals(candidate) && infinitive.startsWith(candidate)
                        && participle.startsWith(candidate) && infinitive.length() - candidate.length() >= 4)
                        .findFirst().orElse(null);
            }
            if (prefix == null) {
                prefix = VARIABLE.stream().filter(infinitive::startsWith).findFirst().orElse(null);
                variable = prefix != null;
            }
        } else if (verb.separable() == null) {
            prefix = inseparable(infinitive, lexicon);
            if (prefix == null && participle != null) {
                String candidate = VARIABLE.stream().filter(infinitive::startsWith).findFirst().orElse(null);
                if (candidate != null && participle.startsWith(candidate) && !participle.startsWith(candidate + "ge")
                        && !participle.startsWith("ge")) {
                    prefix = candidate;
                    variable = true;
                }
            }
        }
        if (prefix == null) return null;
        // Un verbe à préfixe inséparable n'a jamais de ge- en plus au participe : un participe en ge- (gebettelt), ou qui ne
        // commence pas par le préfixe, dit que ce n'en est pas un.
        if (participle != null && (!participle.startsWith(prefix)
                || ("ge".equals(prefix) ? participle.startsWith("gege") : participle.startsWith("ge")))) {
            return null;
        }
        String rule = variable
                ? "Ici, %s- est inséparable : il reste collé au verbe, qui porte l’accent ; avec %s-, cela dépend du verbe."
                        .formatted(prefix, prefix)
                : "%s- est un préfixe inséparable : il reste toujours collé au verbe et ne porte pas l’accent.".formatted(prefix);
        String perfect = participle == null ? "Son participe passé n’a pas de ge- en plus."
                : "Au participe passé, pas de ge- en plus : %s.".formatted(participle);
        return candidate(SEPARABLE, infinitive, NO, shown, word, SEPARABLE_OPTIONS, infinitive, SortGames.lines(rule, perfect));
    }

    /** Particule séparable en tête de l'infinitif (la plus longue), ou null. */
    static String particle(String infinitive) {
        for (String particle : PARTICLES) {
            if (infinitive.startsWith(particle) && infinitive.length() - particle.length() >= 3) return particle;
        }
        return null;
    }

    /**
     * Préfixe toujours inséparable devant un radical : la suite garde une voyelle avant la terminaison et commence par une
     * consonne (ou est elle-même un verbe du cours : be|antworten, ver|ändern) ; ge- seulement devant une suite d'au moins
     * six lettres ou un verbe du cours (gefallen, gehören, mais pas gehen ni gelten) ; jamais devant une longue suite en
     * -ieren qui n'est pas un verbe du cours (generieren, zertifizieren n'ont pas de préfixe).
     */
    static String inseparable(String infinitive, Lexicon lexicon) {
        for (String prefix : INSEPARABLE) {
            if (!infinitive.startsWith(prefix)) continue;
            String rest = infinitive.substring(prefix.length());
            if (rest.endsWith("ieren") && rest.length() >= 7 && !lexicon.infinitives.contains(rest)) return null;
            String stem = SortGames.stem(rest);
            if (stem == null || stem.length() < 2 || !stem.matches("(?U).*[aeiouäöüy].*")) return null;
            boolean consonant = !String.valueOf(rest.charAt(0)).matches("(?U)[aeiouäöü]");
            if (!consonant && !lexicon.infinitives.contains(rest)) return null;
            if ("ge".equals(prefix) && rest.length() < 6 && !lexicon.infinitives.contains(rest)) return null;
            return prefix;
        }
        return null;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // haben ou sein

    static Candidate auxiliary(GamePools.Word word, GamePools.Verb verb, String infinitive, String shown) {
        String auxiliary = verb.auxiliary();
        if (!HABEN.equals(auxiliary) && !SEIN.equals(auxiliary)) return null;
        String participle = verb.participle() == null ? null : SortGames.lower(verb.participle());
        String solution = participle == null ? auxiliary : (SEIN.equals(auxiliary) ? "ist " : "hat ") + participle;
        String base = base(verb, infinitive);
        String explanation;
        if (SEIN.equals(auxiliary) && STILL_WITH_SEIN.stream().anyMatch(base::endsWith)) {
            explanation = SortGames.lines("%s fait son parfait avec sein sans dire de déplacement : une exception à retenir."
                    .formatted(shown), "De même : bleiben, passieren, geschehen, begegnen, gelingen.",
                    participle == null ? null : "Au parfait : ist %s.".formatted(participle));
        } else if (SEIN.equals(auxiliary)) {
            explanation = SortGames.lines("%s fait son parfait avec sein : il dit un déplacement ou un changement d’état."
                    .formatted(shown), participle == null ? null : "Au parfait : ist %s.".formatted(participle));
        } else if (POSITIONS.contains(base)) {
            explanation = SortGames.lines("%s fait son parfait avec haben : il dit une position, pas un déplacement."
                    .formatted(shown), participle == null ? null
                    : "Dans le sud de l’Allemagne, en Autriche et en Suisse, on dit aussi ist %s.".formatted(participle));
        } else if (verb.reflexive()) {
            explanation = "%s fait son parfait avec haben, comme tous les verbes pronominaux.".formatted(shown);
        } else {
            explanation = SortGames.lines("%s fait son parfait avec haben, comme la plupart des verbes.".formatted(shown),
                    participle == null ? null : "Au parfait : hat %s.".formatted(participle));
        }
        return candidate(AUXILIARY, infinitive, auxiliary, shown, word, AUXILIARY_OPTIONS, solution, explanation);
    }

    /** Verbe sans sa particule séparable (aufstehen → stehen). */
    private static String base(GamePools.Verb verb, String infinitive) {
        if (Boolean.TRUE.equals(verb.separable())) {
            String prefix = verb.prefix() != null && infinitive.startsWith(verb.prefix()) ? verb.prefix() : particle(infinitive);
            if (prefix != null) return infinitive.substring(prefix.length());
        }
        return infinitive;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Fort, faible ou mixte

    static Candidate strength(GamePools.Word word, GamePools.Verb verb, String infinitive, String shown) {
        if (verb.participle() == null) return null;
        String participle = SortGames.lower(verb.participle());
        String kind = strengthOf(verb, infinitive, participle);
        if (kind == null) return null;
        String perfect = (SEIN.equals(verb.auxiliary()) ? "ist " : HABEN.equals(verb.auxiliary()) ? "hat " : "") + participle;
        String solution = verb.preterite() == null ? perfect
                : infinitive + " – " + SortGames.lower(verb.preterite()) + " – " + perfect;
        String explanation = switch (kind) {
            case STRONG -> "%s est un verbe fort : son participe passé finit par -en, souvent avec une autre voyelle. Ses formes s’apprennent par cœur."
                    .formatted(shown);
            case WEAK -> SortGames.lines("%s est un verbe faible : participe passé régulier en -t, sans changement de voyelle."
                    .formatted(shown), infinitive.endsWith("ieren") ? "Les verbes en -ieren n’ont jamais de ge- au participe." : null);
            default -> "%s est un verbe mixte : participe en -t comme un verbe faible, mais avec une autre voyelle comme un verbe fort."
                    .formatted(shown);
        };
        return candidate(STRENGTH, infinitive, kind, shown, word, STRENGTH_OPTIONS, solution, explanation);
    }

    /** Fort (participe en -en), faible (-t, même radical), mixte (-t, autre voyelle, verbe connu) ; null sinon. */
    static String strengthOf(GamePools.Verb verb, String infinitive, String participle) {
        String core = participle;
        String verbal = infinitive;
        String prefix = Boolean.TRUE.equals(verb.separable())
                ? verb.prefix() != null && infinitive.startsWith(verb.prefix()) ? verb.prefix() : particle(infinitive) : null;
        if (prefix != null) {
            if (!core.startsWith(prefix)) return null;
            core = core.substring(prefix.length());
            verbal = verbal.substring(prefix.length());
        }
        if (core.startsWith("ge") && !verbal.startsWith("ge")) core = core.substring(2);
        if (core.endsWith("n")) return STRONG;
        if (!core.endsWith("t")) return null;
        String root = SortGames.stem(verbal);
        if (root == null) return null;
        String stem = core.substring(0, core.length() - 1);
        if (stem.equals(root) || stem.equals(root + "e")) return WEAK;
        for (String base : MIXED_BASES) {
            if (verbal.endsWith(base)) return MIXED;
        }
        return null;
    }

    private static Candidate candidate(String block, String infinitive, String answer, String shown, GamePools.Word word,
                                       List<Choice> options, String solution, String explanation) {
        return new Candidate(block + ":" + infinitive, block, answer, Item.sorted(shown, null, word.translation(),
                word.translationEn(), block, null, options, answer, solution, explanation, word.example()));
    }
}
