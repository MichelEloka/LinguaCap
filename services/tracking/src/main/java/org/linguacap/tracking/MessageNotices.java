package org.linguacap.tracking;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;

/**
 * Avis de la messagerie (EVO-145, à la suite d'EVO-146 : tout événement qui concerne une autre personne que son auteur
 * la prévient ; avis dans la cloche, vignette si elle est connectée, appareil sinon). Dans la transaction de l'action :
 * <ul>
 *   <li>{@code group_added} : membre ajouté à un groupe de discussion par un autre (création du groupe ou ajout), lien
 *   vers le groupe ;</li>
 *   <li>{@code group_removed} : membre retiré d'un groupe par son propriétaire ou un administrateur du groupe (jamais
 *   celui qui part de lui-même), lien vers l'onglet « Groupes ».</li>
 * </ul>
 * Les groupes tenus par une classe ou une école (EVO-129) suivent leurs membres sans avis : la classe et l'école ont les
 * leurs. Catégorie {@code group} : non masquable, comme les messages des groupes.
 *
 * <p>Message masqué par la modération (signalement traité par l'administration) : son auteur l'apprend, sans le texte du
 * message, s'il ne l'a pas masqué lui-même ({@code account_message_hidden}, catégorie « Compte », non masquable) ; pour
 * une publication du fil de l'école, {@code school_post_hidden} (même source que la modération de l'école : un seul avis
 * par publication). Rien de privé dans ces avis : ils partent tels quels sur l'appareil.
 */
final class MessageNotices {
    static final String ADDED_KIND = "group_added";
    static final String REMOVED_KIND = "group_removed";
    static final String HIDDEN_KIND = "account_message_hidden";
    static final String WALL_HIDDEN_KIND = "school_post_hidden";
    /** Onglet « Groupes » des conversations (EVO-145). */
    static final String GROUPS_LINK = ReportRules.GROUPS_LINK;
    static final String WALL_LINK = ReportRules.WALL_LINK;

    private MessageNotices() {}

    /** Lien d'un groupe : sa conversation dans l'onglet « Groupes ». */
    static String groupLink(UUID groupId) {
        return GROUPS_LINK + "&groupe=" + groupId;
    }

    /** « « Nom du groupe » », ou « « Groupe » » sans nom lisible (un groupe a toujours un nom, GroupRules.name). */
    static String groupName(String name) {
        return "« " + (name == null || name.isBlank() ? "Groupe" : ExchangeRules.truncate(name.strip(), 60)) + " »";
    }

    /** Nom de l'auteur d'une action, ou « Un membre du groupe ». */
    private static String actorName(Connection connection, UUID actorId) throws SQLException {
        if (actorId == null) return "Un membre du groupe";
        ExchangeStore.Person person = ExchangeStore.people(connection, List.of(actorId)).get(actorId);
        return person == null || person.name() == null || person.name().isBlank()
                ? "Un membre du groupe" : ExchangeRules.truncate(person.name().strip(), 60);
    }

    /** Avis d'ajout à chaque membre ajouté par un autre ; {@code event} : l'événement « added » du fil (source de l'avis). */
    static int added(Connection connection, UUID groupId, String name, UUID actorId, Collection<UUID> members, UUID event)
            throws SQLException {
        List<NotificationFeed.Avis> avis = new ArrayList<>();
        String who = actorName(connection, actorId);
        String group = groupName(name);
        for (UUID member : new LinkedHashSet<>(members)) {
            if (member == null || member.equals(actorId)) continue;
            avis.add(new NotificationFeed.Avis(member, ADDED_KIND, "Ajout au groupe " + group,
                    who + " a ajouté votre compte au groupe : ouvrez-le pour lire et écrire.", groupLink(groupId), null));
        }
        return avis.isEmpty() ? 0 : NotificationFeed.insert(connection, event, avis);
    }

    /** Avis de retrait au membre retiré par un autre ({@code event} : l'événement « removed » du fil). */
    static int removed(Connection connection, String name, UUID actorId, UUID member, UUID event) throws SQLException {
        if (member == null || member.equals(actorId)) return 0;
        return NotificationFeed.insert(connection, event, List.of(new NotificationFeed.Avis(member, REMOVED_KIND,
                "Retrait du groupe " + groupName(name),
                actorName(connection, actorId) + " a retiré votre compte du groupe : ses messages ne vous sont plus visibles.",
                GROUPS_LINK, null)));
    }

    /**
     * Message masqué par la modération : avis à son auteur s'il n'est pas celui qui masque. {@code target} : genre de la
     * cible du signalement (ReportRules : message, question_message, peer_message, group_message, wall_post).
     * Renvoie le nombre d'avis créés (0 ou 1).
     */
    static int hidden(Connection connection, String target, UUID messageId, UUID actorId) throws SQLException {
        Hidden found = hiddenTarget(connection, target, messageId);
        if (found == null || found.authorId() == null || found.authorId().equals(actorId)) return 0;
        boolean wall = ReportRules.WALL_POST.equals(target);
        UUID source = UUID.nameUUIDFromBytes(((wall ? "wall-hidden:" : "message-hidden:") + messageId)
                .getBytes(StandardCharsets.UTF_8));
        NotificationFeed.Avis avis = wall
                ? new NotificationFeed.Avis(found.authorId(), WALL_HIDDEN_KIND, "Votre publication a été masquée",
                        "La modération l’a retirée du fil de l’école : elle n’est plus visible des membres.", found.link(), null)
                : new NotificationFeed.Avis(found.authorId(), HIDDEN_KIND, "Votre message a été masqué",
                        found.body(), found.link(), null);
        return NotificationFeed.insert(connection, source, List.of(avis));
    }

    /** Auteur, texte de l'avis et lien d'un message masqué. */
    record Hidden(UUID authorId, String body, String link) {}

    private static final String CONVERSATION_BODY =
            "La modération l’a retiré de la conversation à la suite d’un signalement : il n’est plus visible.";

    static Hidden hiddenTarget(Connection connection, String target, UUID messageId) throws SQLException {
        String sql = switch (target) {
            case ReportRules.MESSAGE -> "select author_id, learner_id, channel, follower_id from tracking.encouragements where id = ?";
            case ReportRules.PEER_MESSAGE -> "select sender_id, recipient_id from tracking.peer_messages where id = ?";
            case ReportRules.GROUP_MESSAGE -> "select author_id, group_id from tracking.chat_group_messages where id = ?";
            case ReportRules.WALL_POST -> "select author_id from tracking.wall_posts where id = ?";
            case ReportRules.QUESTION_MESSAGE -> "select author_id from tracking.course_question_messages where id = ?";
            default -> null;
        };
        if (sql == null) return null;
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, messageId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                UUID author = rows.getObject(1, UUID.class);
                return switch (target) {
                    case ReportRules.MESSAGE -> new Hidden(author, CONVERSATION_BODY, PushRules.threadLink(
                            rows.getObject(2, UUID.class), rows.getString(3), rows.getObject(4, UUID.class)));
                    case ReportRules.PEER_MESSAGE -> new Hidden(author, CONVERSATION_BODY,
                            ReportRules.PEERS_LINK + "&eleve=" + rows.getObject(2, UUID.class));
                    case ReportRules.GROUP_MESSAGE -> new Hidden(author,
                            "La modération l’a retiré du groupe à la suite d’un signalement : il n’est plus visible.",
                            groupLink(rows.getObject(2, UUID.class)));
                    case ReportRules.WALL_POST -> new Hidden(author, null, WALL_LINK);
                    default -> new Hidden(author,
                            "La modération a retiré votre réponse à une question sur le cours : elle n’est plus visible.",
                            "/espace/questions");
                };
            }
        }
    }
}
