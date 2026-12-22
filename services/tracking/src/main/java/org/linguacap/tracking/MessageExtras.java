package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Compléments de la messagerie (EVO-129), communs aux fils à deux et aux groupes : réactions par émoji (une par personne
 * et par message, table tracking.message_reactions, messages repérés par leur seul identifiant) et signal « en train
 * d'écrire » (Supabase Realtime, sans table : au plus un signal toutes les {@link #TYPING_GAP_MS} ms par auteur et par
 * conversation, décidé ici en mémoire).
 */
@ApplicationScoped
class MessageExtras {
    private static final Logger LOG = Logger.getLogger(MessageExtras.class);
    /** Écart minimal entre deux signaux « en train d'écrire » d'un même auteur dans une même conversation. */
    static final long TYPING_GAP_MS = 2_500;
    /** Noms servis par réaction (survol) ; au-delà, le nombre suffit. */
    static final int REACTION_NAMES = 12;
    private static final int TYPING_MEMORY = 10_000;

    @Inject AgroalDataSource dataSource;

    private final Map<String, Long> typingSent = new ConcurrentHashMap<>();

    /**
     * Réaction vue par un lecteur : émoji, nombre, la sienne ou non, et les noms des autres personnes qui ont réagi ainsi
     * (12 au plus, les premières d'abord).
     */
    record Reaction(String emoji, int count, boolean mine, List<String> people) {}

    /** Personne qui a réagi : nom retenu par Suivi et rôle (pour nommer l'administration « L'équipe »). */
    private record Reactor(UUID userId, String emoji, String name, String role) {}

    /**
     * Réactions de ces messages pour ce lecteur. {@code learnerViewer} : un élève lit les autres élèves par leur prénom
     * et l'initiale du nom, l'administration sous le nom de l'équipe (comme dans les fils).
     */
    Map<UUID, List<Reaction>> reactions(Collection<UUID> messageIds, UUID viewerId, boolean learnerViewer) {
        Map<UUID, List<Reaction>> result = new HashMap<>();
        if (messageIds.isEmpty()) return result;
        Map<UUID, List<Reactor>> byMessage = read("read reactions", connection -> {
            Map<UUID, List<Reactor>> found = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select r.message_id, r.user_id, r.emoji, p.display_name, p.role from tracking.message_reactions r
                    left join tracking.people p on p.id = r.user_id
                    where r.message_id = any(?) order by r.created_at, r.user_id
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(messageIds).toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        found.computeIfAbsent(rows.getObject("message_id", UUID.class), key -> new ArrayList<>())
                                .add(new Reactor(rows.getObject("user_id", UUID.class), rows.getString("emoji"),
                                        rows.getString("display_name"), rows.getString("role")));
                    }
                }
            }
            return found;
        });
        for (Map.Entry<UUID, List<Reactor>> entry : byMessage.entrySet()) {
            Map<String, List<Reactor>> byEmoji = new LinkedHashMap<>();
            for (Reactor reactor : entry.getValue()) byEmoji.computeIfAbsent(reactor.emoji(), key -> new ArrayList<>()).add(reactor);
            List<Reaction> reactions = new ArrayList<>();
            for (Map.Entry<String, List<Reactor>> group : byEmoji.entrySet()) {
                boolean mine = group.getValue().stream().anyMatch(reactor -> reactor.userId().equals(viewerId));
                List<String> people = group.getValue().stream().filter(reactor -> !reactor.userId().equals(viewerId))
                        .map(reactor -> nameOf(reactor, learnerViewer)).distinct().limit(REACTION_NAMES).toList();
                reactions.add(new Reaction(group.getKey(), group.getValue().size(), mine, people));
            }
            result.put(entry.getKey(), reactions);
        }
        return result;
    }

    private static String nameOf(Reactor reactor, boolean learnerViewer) {
        if (reactor.name() == null || reactor.name().isBlank()) return ExchangeRules.FORMER_MEMBER;
        if (learnerViewer && ExchangeRules.ADMIN.equals(reactor.role())) return ExchangeRules.TEAM_NAME;
        if (learnerViewer && ExchangeRules.LEARNER.equals(reactor.role())) return SchoolRules.shortName(reactor.name());
        return reactor.name();
    }

    /**
     * Réaction de cette personne sur ce message : l'émoji remplace sa réaction précédente ; null (ou le même émoji
     * qu'avant, avec {@code toggle}) la retire. Le message doit exister (vérifié par l'appelant, avec le droit d'écrire).
     */
    void react(UUID messageId, UUID userId, String emoji) {
        transaction("save reaction", connection -> {
            if (emoji == null) {
                try (var delete = connection.prepareStatement(
                        "delete from tracking.message_reactions where message_id = ? and user_id = ?")) {
                    delete.setObject(1, messageId);
                    delete.setObject(2, userId);
                    delete.executeUpdate();
                }
                return null;
            }
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.message_reactions (message_id, user_id, emoji) values (?, ?, ?)
                    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now()
                    where message_reactions.emoji <> excluded.emoji
                    """)) {
                upsert.setObject(1, messageId);
                upsert.setObject(2, userId);
                upsert.setString(3, emoji);
                upsert.executeUpdate();
            }
            return null;
        });
    }

    /**
     * Signal « en train d'écrire » aux autres participants d'une conversation (et à toute l'administration si
     * {@code admins}) ; sans effet si le même auteur l'a envoyé il y a moins de {@link #TYPING_GAP_MS} ms. Une erreur
     * n'est jamais remontée : le signal est éphémère.
     *
     * @return vrai si le signal est parti (ou devait partir), faux s'il a été retenu par l'écart minimal
     */
    boolean typing(Collection<UUID> recipients, boolean admins, String conversation, UUID actorId) {
        long now = System.currentTimeMillis();
        String key = actorId + "|" + conversation;
        Long last = typingSent.get(key);
        if (last != null && now - last < TYPING_GAP_MS) return false;
        if (typingSent.size() > TYPING_MEMORY) typingSent.clear();
        typingSent.put(key, now);
        List<UUID> others = recipients.stream().filter(id -> id != null && !id.equals(actorId)).distinct().toList();
        if (others.isEmpty() && !admins) return true;
        try {
            read("send typing", connection -> {
                try (var send = connection.prepareStatement("select lingua_realtime.typing(?, ?, ?, ?)")) {
                    send.setArray(1, connection.createArrayOf("uuid", others.toArray()));
                    send.setBoolean(2, admins);
                    send.setString(3, conversation);
                    send.setObject(4, actorId);
                    send.executeQuery().close();
                }
                return null;
            });
        } catch (RuntimeException error) {
            LOG.debug("Typing signal not sent");
        }
        return true;
    }

    // --- Pièces jointes ----------------------------------------------------------------------------------------

    /** Pièce jointe enregistrée par Suivi : message, auteur et fichier (tenu par Médias). */
    record AttachmentRow(UUID fileId, UUID messageId, UUID ownerId) {}

    /** Enregistre les pièces jointes d'un message, dans la transaction de son envoi (ordre gardé). */
    static void saveAttachments(Connection connection, UUID messageId, UUID ownerId, List<MessageFiles.Attachment> files)
            throws SQLException {
        int position = 0;
        for (MessageFiles.Attachment file : files) {
            try (var insert = connection.prepareStatement("""
                    insert into tracking.message_attachments (file_id, message_id, owner_id, position, name, mime_type,
                                                              size_bytes, kind)
                    values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (file_id) do nothing
                    """)) {
                insert.setObject(1, file.id());
                insert.setObject(2, messageId);
                insert.setObject(3, ownerId);
                insert.setInt(4, position++);
                insert.setString(5, ExchangeRules.clip(file.name(), 120));
                insert.setString(6, ExchangeRules.clip(file.mimeType(), 120));
                insert.setLong(7, file.size());
                insert.setString(8, file.kind());
                insert.executeUpdate();
            }
        }
    }

    /** Pièces jointes de ces messages, dans leur ordre. */
    Map<UUID, List<MessageFiles.Attachment>> attachments(Collection<UUID> messageIds) {
        Map<UUID, List<MessageFiles.Attachment>> found = new HashMap<>();
        if (messageIds.isEmpty()) return found;
        return read("read attachments", connection -> {
            try (var query = connection.prepareStatement("""
                    select file_id, message_id, name, mime_type, size_bytes, kind from tracking.message_attachments
                    where message_id = any(?) order by message_id, position
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(messageIds).toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        found.computeIfAbsent(rows.getObject("message_id", UUID.class), key -> new ArrayList<>())
                                .add(new MessageFiles.Attachment(rows.getObject("file_id", UUID.class), rows.getString("name"),
                                        rows.getString("mime_type"), rows.getLong("size_bytes"), rows.getString("kind")));
                    }
                }
            }
            return found;
        });
    }

    /** Pièces jointes désignées par leurs fichiers (adresses de lecture). */
    List<AttachmentRow> attachmentRows(Collection<UUID> fileIds) {
        if (fileIds.isEmpty()) return List.of();
        return read("read attachment rows", connection -> {
            List<AttachmentRow> rows = new ArrayList<>();
            try (var query = connection.prepareStatement(
                    "select file_id, message_id, owner_id from tracking.message_attachments where file_id = any(?)")) {
                query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(fileIds).toArray()));
                try (var result = query.executeQuery()) {
                    while (result.next()) {
                        rows.add(new AttachmentRow(result.getObject(1, UUID.class), result.getObject(2, UUID.class),
                                result.getObject(3, UUID.class)));
                    }
                }
            }
            return rows;
        });
    }

    /** Retire les pièces jointes d'un message supprimé ; renvoie leurs fichiers (à retirer chez Médias). */
    List<UUID> dropAttachments(UUID messageId) {
        return read("drop attachments", connection -> {
            List<UUID> files = new ArrayList<>();
            try (var delete = connection.prepareStatement(
                    "delete from tracking.message_attachments where message_id = ? returning file_id")) {
                delete.setObject(1, messageId);
                try (var rows = delete.executeQuery()) {
                    while (rows.next()) files.add(rows.getObject(1, UUID.class));
                }
            }
            return files;
        });
    }

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Message extras operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les échanges sont temporairement indisponibles.");
        }
    }

    <T> T transaction(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            LOG.errorf("Message extras operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les échanges sont temporairement indisponibles.");
        }
    }
}
