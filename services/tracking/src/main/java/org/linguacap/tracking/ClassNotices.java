package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Avis des classes (EVO-120, plan .travail/plan-classes-jeux.md §2.4), catégorie {@code class} (masquable), jamais à
 * l'auteur ({@code by} ou {@code actorId}), sans nommer l'auteur ; aucun avis à un retrait. Identités joint aux
 * événements les destinataires du moment ({@code memberIds}, {@code learnerIds}) : la rédaction ne lit pas la base.
 * <ul>
 *   <li>{@code identity.class_member_added} : le nouveau membre ({@code class_added}) ;</li>
 *   <li>{@code identity.class_level_changed} : les membres ({@code class_level_changed}) ;</li>
 *   <li>{@code identity.class_archived} : les élèves ({@code class_archived}).</li>
 * </ul>
 */
final class ClassNotices {
    static final String CLASS_EVENT = "identity.class_";
    static final String CATEGORY = "class";
    private static final String CLASSES = "/espace/classes";
    private static final int NAME_MAX = 60;

    private ClassNotices() {}

    static List<Avis> avis(Event event) {
        JsonNode data = event.data();
        if (data == null) return List.of();
        UUID classId = JournalRules.uuid(data, "classId");
        if (classId == null) return List.of();
        Set<UUID> authors = new LinkedHashSet<>();
        if (JournalRules.uuid(data, "by") != null) authors.add(JournalRules.uuid(data, "by"));
        if (event.actorId() != null) authors.add(event.actorId());
        String name = label(data);
        String link = CLASSES + "/" + classId;
        List<Avis> avis = new ArrayList<>();
        switch (event.type()) {
            case "identity.class_member_added" -> {
                UUID member = JournalRules.uuid(data, "memberId");
                if (member == null || authors.contains(member)) break;
                boolean learner = !"teacher".equals(data.path("role").asText());
                avis.add(new Avis(member, "class_added", "Vous faites partie de la classe " + name,
                        learner ? "Retrouvez vos camarades, leur progression et le classement de la classe."
                                : "Vous enseignez désormais dans cette classe : élèves, progression et réglages.",
                        link, learner ? member : null));
            }
            case "identity.class_level_changed" -> {
                String to = data.path("to").asText("");
                if (!to.matches("[ABC][12]")) break;
                boolean follows = "reached".equals(data.path("mode").asText());
                String body = follows ? "La majorité de ses élèves a atteint ce niveau : la classe le suit."
                        : "Le niveau visé de la classe a changé.";
                for (UUID member : ids(data.path("memberIds"))) {
                    if (authors.contains(member)) continue;
                    avis.add(new Avis(member, "class_level_changed", "La classe " + name + " passe au niveau " + to, body,
                            link, null));
                }
            }
            case "identity.class_archived" -> {
                for (UUID learner : ids(data.path("learnerIds"))) {
                    if (authors.contains(learner)) continue;
                    avis.add(new Avis(learner, "class_archived", "La classe " + name + " est archivée",
                            "Elle n’apparaît plus dans « Mes classes ». Votre parcours continue comme avant.", CLASSES, learner));
                }
            }
            default -> { }
        }
        return avis;
    }

    /** « « Nom » » (60 caractères au plus), ou « sans nom » si l'événement ne le porte pas. */
    static String label(JsonNode data) {
        String name = data.hasNonNull("className") ? data.path("className").asText() : data.path("name").asText("");
        name = name.strip();
        if (name.isEmpty()) return "sans nom";
        if (name.length() > NAME_MAX) name = name.substring(0, NAME_MAX - 1).strip() + "…";
        return "« " + name + " »";
    }

    private static List<UUID> ids(JsonNode values) {
        List<UUID> ids = new ArrayList<>();
        if (values == null || !values.isArray()) return ids;
        for (JsonNode value : values) {
            UUID id = ExchangeRules.uuidOrNull(value.asText(null));
            if (id != null && !ids.contains(id)) ids.add(id);
        }
        return ids.size() > 200 ? ids.subList(0, 200) : ids;
    }
}
