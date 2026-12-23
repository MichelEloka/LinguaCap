package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Avis des mots signalés « ce mot existe » (EVO-160), catégorie « game » masquable (« Jeux et défis ») : chaque élève qui
 * avait signalé le mot reçoit la décision de l'équipe, jamais l'auteur de la décision.
 * <ul>
 *   <li>{@code learning.word_report_accepted} : le mot compte désormais dans les jeux du niveau, à la prochaine partie ;
 *   scores, records et classements déjà enregistrés ne changent pas ({@code game_word_accepted}) ;</li>
 *   <li>{@code learning.word_report_refused} : le mot n'entre pas au lexique, avec le motif de la liste courte
 *   ({@code game_word_refused}, texte poussé général : {@link PushRules#PRIVATE_BODIES}).</li>
 * </ul>
 * Le signalement lui-même ({@code learning.word_reported}) n'a pas d'avis : l'équipe le voit dans « À traiter »
 * ({@code word_reports}). Aucun sens proposé par un élève n'est cité. Lien : {@code /espace/jeux}.
 */
final class LexiconNotices {
    static final String ACCEPTED = "learning.word_report_accepted";
    static final String REFUSED = "learning.word_report_refused";
    static final String KIND_ACCEPTED = "game_word_accepted";
    static final String KIND_REFUSED = "game_word_refused";
    static final String LINK = "/espace/jeux";
    static final int MAX_RECIPIENTS = 200;
    /** Motifs de refus, comme la liste courte d'Apprentissage (LexiconService.REASONS), en minuscules. */
    static final Map<String, String> REASONS = Map.of("not_a_word", "ce mot n’existe pas",
            "spelling", "l’orthographe n’est pas la bonne", "level", "il dépasse le niveau",
            "column", "il ne correspond pas à la colonne", "proper_noun", "c’est un nom propre",
            "inappropriate", "il ne convient pas aux jeux");

    private LexiconNotices() {}

    static boolean handles(Event event) {
        return event != null && (ACCEPTED.equals(event.type()) || REFUSED.equals(event.type()));
    }

    static List<Avis> avis(Event event) {
        JsonNode data = event.data();
        if (data == null || !handles(event)) return List.of();
        String word = word(data.path("word").asText(""));
        if (word == null) return List.of();
        String level = data.path("levelCode").asText("");
        if (!level.matches("[ABC][12]")) level = null;
        Set<UUID> recipients = new LinkedHashSet<>();
        for (JsonNode node : data.path("learnerIds")) {
            if (recipients.size() >= MAX_RECIPIENTS) break;
            UUID id = NotificationFeed.uuid(node);
            if (id != null && !id.equals(event.actorId())) recipients.add(id);
        }
        List<Avis> avis = new ArrayList<>();
        for (UUID recipient : recipients) {
            if (ACCEPTED.equals(event.type())) {
                avis.add(new Avis(recipient, "game_word_accepted", acceptedTitle(word), acceptedBody(word, level), LINK,
                        recipient));
            } else {
                avis.add(new Avis(recipient, "game_word_refused", refusedTitle(),
                        refusedBody(word, data.path("reason").asText("")), LINK, recipient));
            }
        }
        return avis;
    }

    /** Mot cité : 60 caractères au plus, sans retour à la ligne ; null s'il est vide. */
    static String word(String value) {
        if (value == null) return null;
        String clean = value.replaceAll("\\s+", " ").strip();
        return clean.isEmpty() ? null : ExchangeRules.truncate(clean, 60);
    }

    static String acceptedTitle(String word) {
        return "Mot accepté : « " + word + " »";
    }

    /** « « der Keks » compte désormais dans les jeux du niveau A2… » ; sans niveau lisible, « dans les jeux ». */
    static String acceptedBody(String word, String level) {
        if (level == null) {
            return "« " + word + " » compte désormais dans les jeux, dès votre prochaine partie. Les scores déjà enregistrés ne changent pas.";
        }
        return "« " + word + " » compte désormais dans les jeux du niveau " + level + ", dès votre prochaine partie. Les scores déjà enregistrés ne changent pas.";
    }

    /** Sans le mot (écrit par l'élève, refusé : il ne s'affiche pas sur l'écran verrouillé). */
    static String refusedTitle() {
        return "Mot signalé non retenu";
    }

    static String refusedBody(String word, String reason) {
        String why = REASONS.get(reason);
        if (why == null) return "« " + word + " » n’entre pas dans le lexique LinguaKlar.";
        return "« " + word + " » n’entre pas dans le lexique LinguaKlar : " + why + ".";
    }
}
