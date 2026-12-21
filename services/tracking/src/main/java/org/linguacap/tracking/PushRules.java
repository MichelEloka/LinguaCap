package org.linguacap.tracking;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Notifications push sur l'appareil (EVO-063, EVO-078) : ce qui part et sous quelle forme, sans base ni réseau.
 * <ul>
 *   <li>Contenu : les nouveaux avis non lus de la cloche (catégories masquées exclues) et les nouveaux messages non lus
 *   (sans leur texte : « Nouveau message de … ») ; un seul envoi par compte et par passage, résumé s'il y a plusieurs
 *   éléments.</li>
 *   <li>Moment : aussitôt, à toute heure (choix du responsable produit, 15 décembre 2026 ; le mode « Ne pas déranger »
 *   du téléphone s'applique). Les rappels (EVO-062, EVO-064) ne sont créés que dans leurs plages horaires.</li>
 *   <li>Priorité : haute pour les messages et les avis (livrés même téléphone en veille), normale pour les rappels.</li>
 * </ul>
 */
final class PushRules {
    /** Plus ancien élément envoyé : rien de plus vieux après une interruption. */
    static final Duration WINDOW = Duration.ofHours(12);
    /** Durée de garde chez le service push si l'appareil est éteint. */
    static final Duration TTL = Duration.ofHours(12);
    static final int MAX_DEVICES = 10;
    static final int MAX_FAILURES = 10;
    static final int MAX_SENDS = 300;
    static final int SUMMARY_TITLES = 3;
    /** Éléments de la file pris par page. */
    static final int QUEUE_PAGE = 500;
    private static final ObjectMapper JSON = new ObjectMapper();

    /** Élément à annoncer : avis de la cloche, ou message (lien vers les messages) ; urgent : priorité haute. */
    record Item(UUID id, String title, String body, String link, boolean message, boolean urgent) {}

    /** Contenu chiffré pour l'appareil, lu par le service worker ; urgent n'est pas envoyé (en-tête Urgency). */
    record Payload(String title, String body, String link, String tag, boolean urgent) {}

    private PushRules() {
    }

    /** Avis de la cloche : priorité haute, sauf pour les rappels (catégorie « reminder »). */
    static Item notification(UUID id, String kind, String title, String body, String link) {
        boolean reminder = kind != null && kind.startsWith("reminder");
        return new Item(id, title, body, link, false, !reminder);
    }

    /**
     * Message non lu : « Nouveau message de … » sans son texte (écran verrouillé, appareil partagé). {@code toLearner} :
     * l'élève reçoit le message de son équipe ou d'un proche ; sinon un professeur, un correcteur, l'administration ou
     * un proche reçoit le message d'un élève.
     */
    static Item message(UUID id, String channel, boolean toLearner, String authorName) {
        String who;
        if (toLearner && ExchangeRules.TEAM.equals(channel)) {
            who = "l’équipe LinguaKarl";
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
                "Ouvrez vos messages pour le lire et répondre.", "/espace/messages", true, true);
    }

    /** Un envoi pour les éléments d'un compte (ordre d'arrivée) ; null s'il n'y en a aucun. */
    static Payload payload(List<Item> items) {
        if (items == null || items.isEmpty()) return null;
        if (items.size() == 1) {
            Item item = items.get(0);
            return new Payload(item.title(), item.body() == null ? "" : item.body(),
                    item.link() == null ? "/espace/notifications" : item.link(), "lc-" + item.id(), item.urgent());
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
                "lc-summary", items.stream().anyMatch(Item::urgent));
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
