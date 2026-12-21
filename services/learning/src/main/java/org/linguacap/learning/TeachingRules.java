package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;

/**
 * Niveaux enseignables d'un professeur (EVO-109, décisions du 16/12/2026), sans accès à la base : testés unitairement.
 * Un professeur certifié n'enseigne que des niveaux STRICTEMENT inférieurs à son certificat (B1 → A1 et A2 ; B2 → A1 à
 * B1 ; C1 ou C2 → A1 à B2). Identités tient la qualification ({@code GET /v1/internal/identity/teachers/{id}/teaching})
 * ; Apprentissage refuse (409) toute action du professeur qui fixe, propose ou ouvre un niveau hors de
 * {@code teachableLevels}, avec le message d'Identités (« Votre certificat B1 vous permet d’enseigner jusqu’au niveau
 * A2. »). Seul un professeur certifié est limité ({@code restricted}) : pendant le délai de 30 jours des professeurs
 * déjà inscrits, ou sans certificat vérifié, ses élèves actuels restent suivis sans limite de niveau (Identités bloque
 * les nouveaux élèves). L'administration et l'élève lui-même ne sont jamais limités.
 */
final class TeachingRules {
    /** Message quand Identités n'en donne pas (forme du contrat : levelMessage peut être null). */
    static final String NOT_TEACHABLE = "Votre certificat de langue ne vous permet pas d’enseigner ce niveau.";

    private TeachingRules() {}

    /**
     * Qualification lue chez Identités : restricted (professeur certifié, limité à teachableLevels), niveaux
     * enseignables et message de refus.
     */
    record Teaching(boolean restricted, List<String> teachableLevels, String levelMessage) {
        /** Aucune limite : compte qui n'est pas professeur, professeur non certifié, Identités antérieur. */
        static final Teaching NONE = new Teaching(false, List.of(), null);

        Teaching {
            teachableLevels = teachableLevels == null ? List.of() : List.copyOf(teachableLevels);
        }
    }

    /**
     * Réponse d'Identités { restricted, teachableLevels, levelMessage, … } ; un champ absent ou illisible ne limite
     * rien de plus que la réponse ne dit : restricted faux par défaut, niveaux inconnus ignorés.
     */
    static Teaching parse(JsonNode body) {
        if (body == null || !body.isObject()) return Teaching.NONE;
        List<String> levels = new ArrayList<>();
        for (JsonNode level : body.path("teachableLevels")) {
            if (level.isTextual() && Cefr.isLevel(level.asText()) && !levels.contains(level.asText())) {
                levels.add(level.asText());
            }
        }
        JsonNode message = body.path("levelMessage");
        return new Teaching(body.path("restricted").asBoolean(false), levels,
                message.isTextual() && !message.asText().isBlank() ? message.asText().strip() : null);
    }

    /**
     * Niveaux de l'échelle de {@code first} à {@code last} inclus (A1 &lt; A2 &lt; B1 &lt; B2 &lt; C1 &lt; C2). Un
     * premier niveau absent, inconnu ou au-dessus du dernier ne garde que le dernier ; un dernier niveau inconnu ne donne
     * rien.
     */
    static List<String> span(String first, String last) {
        int to = Cefr.rank(last);
        if (to < 1) return List.of();
        int from = Cefr.rank(first);
        if (from < 1 || from > to) from = to;
        List<String> levels = new ArrayList<>();
        for (int rank = from; rank <= to; rank++) levels.add(Cefr.levelOfRank(rank));
        return levels;
    }

    /**
     * Niveaux qu'un parcours fait étudier : du niveau ouvert (étape active) au niveau visé ; sans niveau ouvert, du
     * niveau qui suit le niveau de départ (acquis : A0 → A1, A2 → B1) au niveau visé.
     */
    static List<String> pathLevels(String startLevel, String openLevel, String targetLevel) {
        String first = Cefr.isLevel(openLevel) ? openLevel : Cefr.next(startLevel);
        return span(first, targetLevel);
    }

    /** Niveaux d'une action, dans l'ordre, sans doublon ni valeur nulle ou inconnue. */
    static List<String> levels(String... levels) {
        Set<String> kept = new LinkedHashSet<>();
        for (String level : levels) if (Cefr.isLevel(level)) kept.add(level);
        return List.copyOf(kept);
    }

    /** Premier niveau de l'action hors des niveaux enseignables d'un professeur limité, ou null. */
    static String firstRefused(Teaching teaching, Collection<String> levels) {
        if (teaching == null || !teaching.restricted() || levels == null) return null;
        for (String level : levels) {
            if (Cefr.isLevel(level) && !teaching.teachableLevels().contains(level)) return level;
        }
        return null;
    }

    /** Message de refus : celui d'Identités, sinon un message générique. */
    static String message(Teaching teaching) {
        if (teaching.levelMessage() != null) return teaching.levelMessage();
        String highest = teaching.teachableLevels().stream().max(Cefr.ORDER).orElse(null);
        return highest == null ? NOT_TEACHABLE
                : "Votre certificat de langue vous permet d’enseigner jusqu’au niveau " + highest + ".";
    }

    /** 409 avec le message d'Identités si un niveau de l'action dépasse ce que le professeur peut enseigner. */
    static void check(Teaching teaching, Collection<String> levels) {
        if (firstRefused(teaching, levels) != null) throw HttpError.conflict(message(teaching));
    }
}
