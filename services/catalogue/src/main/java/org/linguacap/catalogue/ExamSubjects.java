package org.linguacap.catalogue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Même sujet d'examen sous un numéro déjà publié (EVO-017, EVO-018) : un numéro publié ne change jamais d'épreuves, de
 * questions, de corrigé, de barème ni de format (le tirage d'Évaluations et les tentatives d'examens blancs reposent sur
 * cette clé). Deux écarts ne font pas un autre sujet :
 * <ul>
 *   <li>la forme bilingue d'une consigne (EVO-128) : un champ X et sa version allemande XDe portent les mêmes mots que
 *   l'ancien texte « allemand [fr] français » des niveaux B, ou le même texte français auquel s'ajoute l'allemand ; une
 *   consigne bilingue est donc comparée par l'ensemble de ses mots (allemand compris, marqueur retiré) ;</li>
 *   <li>la mention de non-affiliation du format d'un examen blanc (nom de la plateforme), qui n'est pas l'épreuve.</li>
 * </ul>
 * Tout autre changement (texte d'une consigne sans version allemande, question, réponse, corrigé, points, partie, format)
 * reste un autre sujet, qui prend un nouveau numéro.
 */
final class ExamSubjects {
    private static final Pattern MARKER = Pattern.compile("(^|\\s)\\[fr\\??\\](?=\\s|$)", Pattern.MULTILINE);
    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");

    private ExamSubjects() {}

    /** Vrai si le sujet publié (épreuves, sections, format) et celui du brouillon sont le même sujet. */
    static boolean same(JsonNode publishedParts, JsonNode publishedSections, JsonNode publishedFormat,
                        JsonNode draftParts, JsonNode draftSections, JsonNode draftFormat) {
        return equivalent(publishedParts, draftParts) && equivalent(publishedSections, draftSections)
                && equivalent(withoutMention(publishedFormat), withoutMention(draftFormat));
    }

    static boolean equivalent(JsonNode left, JsonNode right) {
        JsonNode a = orNull(left);
        JsonNode b = orNull(right);
        if (a.isArray() || b.isArray()) {
            if (!a.isArray() || !b.isArray() || a.size() != b.size()) return false;
            for (int i = 0; i < a.size(); i++) {
                if (!equivalent(a.get(i), b.get(i))) return false;
            }
            return true;
        }
        if (a.isObject() && b.isObject()) {
            Set<String> keys = new TreeSet<>();
            a.fieldNames().forEachRemaining(keys::add);
            b.fieldNames().forEachRemaining(keys::add);
            for (String key : keys) {
                if (isTranslation(key, a, b)) continue;
                if (bilingual(a, key) || bilingual(b, key)) {
                    if (!sameConsigne(a.get(key), a.get(key + "De"), b.get(key), b.get(key + "De"))) return false;
                } else if (!equivalent(a.get(key), b.get(key))) {
                    return false;
                }
            }
            return true;
        }
        return a.equals(b);
    }

    /**
     * Même consigne : même texte français, la version allemande ajoutée d'un seul côté ou identique ; sinon, mêmes mots
     * (allemand compris, marqueur retiré), quelle que soit la forme bilingue.
     */
    private static boolean sameConsigne(JsonNode text, JsonNode german, JsonNode otherText, JsonNode otherGerman) {
        boolean oneSided = german == null || german.isNull() || otherGerman == null || otherGerman.isNull();
        if (orNull(text).equals(orNull(otherText)) && (oneSided || german.equals(otherGerman))) return true;
        return words(text, german).equals(words(otherText, otherGerman));
    }

    /** XDe, version allemande du champ X présent d'un côté ou de l'autre : comparée avec X. */
    private static boolean isTranslation(String key, JsonNode a, JsonNode b) {
        if (key.length() <= 2 || !key.endsWith("De")) return false;
        String base = key.substring(0, key.length() - 2);
        return a.has(base) || b.has(base);
    }

    /** Champ texte qui a une version allemande, ou qui porte le marqueur « [fr] » des niveaux B. */
    private static boolean bilingual(JsonNode node, String key) {
        JsonNode value = node.get(key);
        if (value == null || !value.isTextual()) return false;
        JsonNode german = node.get(key + "De");
        return (german != null && german.isTextual()) || MARKER.matcher(value.asText()).find();
    }

    private static Set<String> words(JsonNode text, JsonNode german) {
        Set<String> words = new TreeSet<>();
        for (JsonNode node : new JsonNode[] {text, german}) {
            if (node == null || !node.isTextual()) continue;
            Matcher matcher = WORD.matcher(MARKER.matcher(node.asText()).replaceAll(" "));
            while (matcher.find()) words.add(matcher.group());
        }
        return words;
    }

    private static JsonNode withoutMention(JsonNode format) {
        if (format == null || !format.isObject() || !format.has("mention")) return orNull(format);
        ObjectNode copy = ((ObjectNode) format).deepCopy();
        copy.remove("mention");
        return copy;
    }

    private static JsonNode orNull(JsonNode node) {
        return node == null || node.isMissingNode() ? NullNode.instance : node;
    }
}
