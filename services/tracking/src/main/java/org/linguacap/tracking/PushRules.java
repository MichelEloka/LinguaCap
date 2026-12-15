package org.linguacap.tracking;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Notifications push sur l'appareil (EVO-063) : ce qui part, quand, et sous quelle forme, sans base ni réseau.
 * <ul>
 *   <li>Contenu : les nouveaux avis non lus de la cloche (catégories masquées exclues) et les nouveaux messages non lus
 *   (sans leur texte : « Nouveau message de … ») ; un seul envoi par compte et par passage, résumé s'il y a plusieurs
 *   éléments.</li>
 *   <li>Heures : rien de 21 h à 8 h (Paris) ; au matin, ce qui est arrivé la nuit part en un résumé (12 h au plus).</li>
 * </ul>
 */
final class PushRules {
    static final LocalTime QUIET_FROM = LocalTime.of(21, 0);
    static final LocalTime QUIET_UNTIL = LocalTime.of(8, 0);
    /** Retard volontaire : une écriture encore en cours (transaction ouverte) a le temps d'être visible. */
    static final Duration LAG = Duration.ofMinutes(2);
    /** Plus ancien élément envoyé : rien de plus vieux après une interruption ou la nuit. */
    static final Duration WINDOW = Duration.ofHours(12);
    /** Durée de garde chez le service push si l'appareil est éteint. */
    static final Duration TTL = Duration.ofHours(12);
    static final int MAX_DEVICES = 10;
    static final int MAX_FAILURES = 10;
    static final int MAX_SENDS = 300;
    static final int SUMMARY_TITLES = 3;
    private static final ObjectMapper JSON = new ObjectMapper();

    /** Élément à annoncer : avis de la cloche, ou message (lien vers les messages). */
    record Item(UUID id, String title, String body, String link, boolean message) {}

    /** Contenu chiffré pour l'appareil, lu par le service worker. */
    record Payload(String title, String body, String link, String tag) {}

    private PushRules() {
    }

    static boolean quiet(ZonedDateTime paris) {
        LocalTime time = paris.toLocalTime();
        return !time.isBefore(QUIET_FROM) || time.isBefore(QUIET_UNTIL);
    }

    /**
     * Message non lu : « Nouveau message de … » sans son texte (écran verrouillé, appareil partagé). {@code toLearner} :
     * l'élève reçoit le message de son équipe ou d'un proche ; sinon un professeur, un correcteur, l'administration ou
     * un proche reçoit le message d'un élève.
     */
    static Item message(UUID id, String channel, boolean toLearner, String authorName) {
        String who;
        if (toLearner && ExchangeRules.TEAM.equals(channel)) {
            who = "l’équipe LinguaCap";
        } else if (authorName != null && !authorName.isBlank()) {
            who = authorName;
        } else if (!toLearner) {
            who = "un élève";
        } else {
            who = switch (channel) {
                case "reviewer" -> "votre correcteur";
                case "follower" -> "un proche";
                default -> "votre professeur";
            };
        }
        return new Item(id, ExchangeRules.truncate("Nouveau message " + ExchangeRules.of(who), 120),
                "Ouvrez vos messages pour le lire et répondre.", "/espace/messages", true);
    }

    /** Un envoi pour les éléments d'un compte (ordre d'arrivée) ; null s'il n'y en a aucun. */
    static Payload payload(List<Item> items) {
        if (items == null || items.isEmpty()) return null;
        if (items.size() == 1) {
            Item item = items.get(0);
            return new Payload(item.title(), item.body() == null ? "" : item.body(),
                    item.link() == null ? "/espace/notifications" : item.link(), "lc-" + item.id());
        }
        boolean messages = items.stream().allMatch(Item::message);
        String title = messages ? items.size() + " nouveaux messages" : items.size() + " nouvelles notifications";
        List<String> titles = new ArrayList<>();
        for (Item item : items.subList(Math.max(0, items.size() - SUMMARY_TITLES), items.size()).reversed()) {
            titles.add(item.title());
        }
        int others = items.size() - titles.size();
        String body = String.join(" · ", titles) + (others > 0 ? " · et " + others + (others > 1 ? " autres" : " autre") : "");
        return new Payload(title, ExchangeRules.truncate(body, 240), messages ? "/espace/messages" : "/espace/notifications",
                "lc-summary");
    }

    static byte[] json(Payload payload) {
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("title", payload.title());
        fields.put("body", payload.body());
        fields.put("link", payload.link());
        fields.put("tag", payload.tag());
        try {
            return JSON.writeValueAsBytes(fields);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Contenu push illisible", error);
        }
    }
}
