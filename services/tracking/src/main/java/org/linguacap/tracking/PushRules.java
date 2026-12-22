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

    /**
     * Contenu chiffré pour l'appareil, lu par le service worker ; urgent n'est pas envoyé (en-tête Urgency). renotify
     * (EVO-135) : faux pour un envoi qui remplace en silence celui d'une même rafale (même tag).
     */
    record Payload(String title, String body, String link, String tag, boolean urgent, boolean renotify) {
        Payload(String title, String body, String link, String tag, boolean urgent) {
            this(title, body, link, tag, urgent, true);
        }
    }

    // --- EVO-135 : éléments sans avis, présence et regroupement -------------------------------------------------------

    /**
     * Élément de la file sans avis ni message de la messagerie (question sur le cours, message entre élèves d'une école,
     * « À traiter ») : titre, texte et lien posés à l'entrée dans la file ; priorité haute.
     */
    static Item direct(long queueId, String title, String body, String link) {
        return new Item(UUID.nameUUIDFromBytes(("push-" + queueId).getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                title, body == null ? "" : body, link == null ? "/espace/notifications" : link, false, true);
    }

    /** « À traiter » annoncé sur l'appareil : un compte, ou toute l'administration (admins). */
    record Todo(UUID recipient, boolean admins, String kind, String title, String body, String link) {}

    static final String SIGNUPS_LINK = "/espace/utilisateurs?onglet=demandes";

    /**
     * Événements d'un autre service qui ajoutent un « À traiter » sans créer d'avis (la cloche le compte en direct) :
     * demande d'inscription vérifiée et compte invité à valider (administration, EVO-016, EVO-134), demande de suivi reçue
     * par un professeur (EVO-023). Rien pour les autres.
     */
    static List<Todo> todo(String type, com.fasterxml.jackson.databind.JsonNode data) {
        if (type == null) return List.of();
        return switch (type) {
            case "identity.signup_verified" -> List.of(new Todo(null, true, "todo_signups",
                    "Nouvelle demande d’inscription à examiner",
                    "Ouvrez les demandes d’inscription pour la valider ou la refuser.", SIGNUPS_LINK));
            case "identity.invitation_review_requested" -> List.of(new Todo(null, true, "todo_signups",
                    "Nouveau compte invité à valider",
                    "Un compte invité attend votre décision dans les demandes d’inscription.", SIGNUPS_LINK));
            case "identity.teacher_request_created" -> {
                UUID teacher = data == null ? null : ExchangeRules.uuidOrNull(data.path("teacherId").asText(""));
                yield teacher == null ? List.of() : List.of(new Todo(teacher, false, "todo_teacher_requests",
                        "Nouvelle demande de suivi", "Un élève vous demande de l’accompagner : répondez depuis vos demandes.",
                        "/espace/demandes"));
            }
            default -> List.of();
        };
    }

    // --- EVO-135 : présence et regroupement ---------------------------------------------------------------------------

    /**
     * Compte « connecté » : LinguaKlar ouvert (battement de moins de 150 s) et utilisé depuis moins de 2 minutes
     * (activité dans l'appli, battement « active »). La cloche suffit alors : rien ne part sur ses appareils.
     */
    static final Duration ACTIVE_WINDOW = Duration.ofMinutes(2);
    static final Duration ONLINE_WINDOW = Duration.ofSeconds(PresenceResource.EXPIRY_SECONDS);
    /**
     * Rafale : des envois rapprochés de moins de 2 minutes pour un même compte ne font qu'une notification sur
     * l'appareil (même tag, remplacée en silence), qui les résume.
     */
    static final Duration GROUP_WINDOW = Duration.ofMinutes(2);

    /** Rafale en cours d'un compte : début, dernier envoi, nombre d'éléments annoncés et derniers titres. */
    record Burst(java.time.OffsetDateTime startedAt, java.time.OffsetDateTime lastSentAt, int items, List<String> titles) {}

    /** Envoi d'un passage pour un compte et rafale à garder. */
    record Grouped(Payload payload, Burst burst) {}

    /** Le compte utilise LinguaKlar en ce moment (voir {@link #ACTIVE_WINDOW}). */
    static boolean connected(boolean online, java.time.OffsetDateTime seenAt, java.time.OffsetDateTime activeAt,
                             java.time.OffsetDateTime now) {
        return online && seenAt != null && !seenAt.isBefore(now.minus(ONLINE_WINDOW))
                && activeAt != null && !activeAt.isBefore(now.minus(ACTIVE_WINDOW));
    }

    /**
     * Envoi des éléments d'un passage, dans la rafale du compte (null : aucune) : un élément seul garde son titre, son
     * texte et son lien ; une rafale résume tout ce qu'elle a annoncé (« N nouvelles notifications », derniers titres,
     * liste des avis ou des messages) et remplace la notification précédente sans sonner de nouveau. null s'il n'y a
     * rien à envoyer.
     */
    static Grouped group(List<Item> items, Burst previous, java.time.OffsetDateTime now) {
        if (items == null || items.isEmpty()) return null;
        boolean continuing = previous != null && previous.lastSentAt() != null
                && previous.lastSentAt().isAfter(now.minus(GROUP_WINDOW));
        java.time.OffsetDateTime started = continuing ? previous.startedAt() : now;
        int total = (continuing ? previous.items() : 0) + items.size();
        List<String> titles = new ArrayList<>(continuing ? previous.titles() : List.of());
        for (Item item : items) titles.add(item.title());
        titles = new ArrayList<>(titles.subList(Math.max(0, titles.size() - SUMMARY_TITLES), titles.size()));
        String tag = "lc-burst-" + started.toEpochSecond();
        boolean urgent = items.stream().anyMatch(Item::urgent);
        Payload payload;
        if (total == 1) {
            Item item = items.get(0);
            payload = new Payload(item.title(), item.body() == null ? "" : item.body(),
                    item.link() == null ? "/espace/notifications" : item.link(), tag, urgent, true);
        } else {
            boolean messages = !continuing && items.stream().allMatch(Item::message);
            List<String> shown = new ArrayList<>(titles).reversed();
            int others = total - shown.size();
            String body = String.join(" · ", shown) + (others > 0 ? " · et " + others + (others > 1 ? " autres" : " autre") : "");
            String link = messages ? "/espace/messages" : sameLink(items, continuing);
            payload = new Payload(messages ? total + " nouveaux messages" : total + " nouvelles notifications",
                    ExchangeRules.truncate(body, 240), link, tag, urgent, !continuing);
        }
        return new Grouped(payload, new Burst(started, now, total, List.copyOf(titles)));
    }

    /** Lien commun aux éléments d'une première rafale (le bon écran), sinon la liste des avis. */
    private static String sameLink(List<Item> items, boolean continuing) {
        String first = items.get(0).link();
        if (continuing || first == null || items.stream().anyMatch(item -> !first.equals(item.link()))) {
            return "/espace/notifications";
        }
        return first;
    }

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
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("title", payload.title());
        fields.put("body", payload.body());
        fields.put("link", payload.link());
        fields.put("tag", payload.tag());
        // EVO-135 : remplacement silencieux d'une notification de la même rafale (absent : le service worker sonne).
        if (!payload.renotify()) fields.put("renotify", false);
        try {
            return JSON.writeValueAsBytes(fields);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Contenu push illisible", error);
        }
    }
}
