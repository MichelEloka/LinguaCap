package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Données des groupes de discussion (EVO-129) dans le schéma tracking : groupes, membres (rôle, lecture), messages
 * (texte, réponse, événements « a rejoint », « a quitté »…). Les droits sont décidés avant l'appel (GroupService,
 * GroupRules) ; débits, idempotence (clientId) et cohérence (un seul propriétaire, 60 membres au plus) sont tenus ici.
 * Les méthodes statiques prennent la connexion de l'appelant (transaction des tests de base de données).
 */
@ApplicationScoped
class GroupStore {
    private static final Logger LOG = Logger.getLogger(GroupStore.class);
    static final String GROUP_COLUMNS = "id, kind, name, photo_url, ref_id, created_by, created_at, updated_at, closed_at, managed";
    static final String MESSAGE_COLUMNS = """
            id, group_id, author_id, kind, event, subject_id, text, reply_to_id, sent_at, hidden_at, deleted_at, attachment_count
            """;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Groupe ; managed : tenu par la route interne (classe, école) ; closedAt : fermé, lecture seule. */
    record GroupRow(UUID id, String kind, String name, String photoUrl, UUID refId, UUID createdBy, OffsetDateTime createdAt,
                    OffsetDateTime updatedAt, OffsetDateTime closedAt, boolean managed) {
        boolean closed() {
            return closedAt != null;
        }
    }

    /** Membre actif : rôle, arrivée et lecture jusqu'à (null : rien lu). */
    record Member(UUID groupId, UUID memberId, String role, OffsetDateTime joinedAt, OffsetDateTime readUntil) {}

    /**
     * Message d'un groupe : kind text (message) ou event (événement : created, added, removed, left, renamed, role,
     * photo, closed ; subjectId : le membre concerné ; text : le nouveau nom, le nouveau rôle).
     */
    record MessageRow(UUID id, UUID groupId, UUID authorId, String kind, String event, UUID subjectId, String text,
                      UUID replyToId, OffsetDateTime sentAt, OffsetDateTime hiddenAt, OffsetDateTime deletedAt,
                      int attachmentCount) {
        boolean hidden() {
            return hiddenAt != null;
        }

        boolean deleted() {
            return deletedAt != null;
        }

        boolean isEvent() {
            return "event".equals(kind);
        }
    }

    /** Groupe d'un membre pour sa liste : son rôle, le nombre de membres, le dernier message, ses non-lus. */
    record Summary(GroupRow group, String role, int members, MessageRow last, int unread) {}

    record Sent(MessageRow message, boolean replay) {}

    /** Membre à poser par la route interne : identifiant et rôle. */
    record Wanted(UUID id, String role) {}

    record Synced(UUID groupId, boolean created, int added, int removed) {}

    // --- Groupes -------------------------------------------------------------------------------------------------

    GroupRow group(UUID id) {
        return read("read group", connection -> group(connection, id));
    }

    static GroupRow group(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select " + GROUP_COLUMNS + " from tracking.chat_groups where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? group(rows) : null;
            }
        }
    }

    /**
     * Crée un groupe et ses membres (le créateur propriétaire) avec l'événement « created ». Rejouée avec le même
     * clientId, renvoie le groupe déjà créé ; 20 groupes par créateur et par jour au plus (409).
     */
    GroupRow create(UUID creatorId, String kind, String name, UUID refId, Collection<UUID> memberIds, UUID clientId) {
        return transaction("create group", connection -> create(connection, creatorId, kind, name, refId, memberIds, clientId));
    }

    static GroupRow create(Connection connection, UUID creatorId, String kind, String name, UUID refId,
                           Collection<UUID> memberIds, UUID clientId) throws SQLException {
        ExchangeStore.lock(connection, "tracking.groups:" + creatorId);
        if (clientId != null) {
            try (var query = connection.prepareStatement("select " + GROUP_COLUMNS
                    + " from tracking.chat_groups where created_by = ? and client_id = ?")) {
                query.setObject(1, creatorId);
                query.setObject(2, clientId);
                try (var rows = query.executeQuery()) {
                    if (rows.next()) return group(rows);
                }
            }
        }
        if (count(connection, "select count(*) from tracking.chat_groups where created_by = ? and created_at > now() - interval '1 day'",
                creatorId) >= GroupRules.CREATED_PER_DAY) {
            throw HttpError.conflict(GroupRules.TOO_MANY_CREATED);
        }
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into tracking.chat_groups (kind, name, ref_id, created_by, client_id) values (?, ?, ?, ?, ?) returning id
                """)) {
            insert.setString(1, kind);
            insert.setString(2, name);
            insert.setObject(3, refId);
            insert.setObject(4, creatorId);
            insert.setObject(5, clientId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        insertMember(connection, id, creatorId, GroupRules.OWNER, creatorId);
        for (UUID member : new LinkedHashSet<>(memberIds)) {
            if (!member.equals(creatorId)) insertMember(connection, id, member, GroupRules.MEMBER, creatorId);
        }
        UUID created = event(connection, id, creatorId, "created", null, name);
        // EVO-145 : chaque membre ajouté à la création l'apprend (avis, vignette, appareil).
        MessageNotices.added(connection, id, name, creatorId, memberIds, created);
        return group(connection, id);
    }

    /** Nom (événement « renamed »), image (événement « photo ») d'un groupe ; null : inchangé. */
    GroupRow update(UUID groupId, UUID actorId, String name, String photoUrl, boolean photoChanged) {
        return transaction("update group", connection -> {
            GroupRow group = lockGroup(connection, groupId);
            if (name != null && !name.equals(group.name())) {
                try (var update = connection.prepareStatement(
                        "update tracking.chat_groups set name = ?, updated_at = now() where id = ?")) {
                    update.setString(1, name);
                    update.setObject(2, groupId);
                    update.executeUpdate();
                }
                event(connection, groupId, actorId, "renamed", null, name);
            }
            if (photoChanged) {
                try (var update = connection.prepareStatement(
                        "update tracking.chat_groups set photo_url = ?, updated_at = now() where id = ?")) {
                    update.setString(1, photoUrl);
                    update.setObject(2, groupId);
                    update.executeUpdate();
                }
                event(connection, groupId, actorId, "photo", null, photoUrl == null ? "removed" : "changed");
            }
            return group(connection, groupId);
        });
    }

    /** Groupes dont cette personne est membre, avec son rôle, le nombre de membres, le dernier message et ses non-lus. */
    List<Summary> groupsOf(UUID memberId) {
        return read("read groups", connection -> groupsOf(connection, memberId, null));
    }

    Summary summary(UUID memberId, UUID groupId) {
        return read("read group summary", connection -> {
            List<Summary> found = groupsOf(connection, memberId, groupId);
            return found.isEmpty() ? null : found.get(0);
        });
    }

    static List<Summary> groupsOf(Connection connection, UUID memberId, UUID groupId) throws SQLException {
        List<Summary> groups = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select g.id, g.kind, g.name, g.photo_url, g.ref_id, g.created_by, g.created_at, g.updated_at, g.closed_at,
                       g.managed, m.role,
                       (select count(*) from tracking.chat_group_members x where x.group_id = g.id) as member_count,
                       (select count(*) from tracking.chat_group_messages c
                        where c.group_id = g.id and c.kind = 'text' and c.author_id is distinct from m.member_id
                          and c.deleted_at is null and c.hidden_at is null
                          and c.sent_at > greatest(coalesce(m.read_until, '-infinity'::timestamptz), m.joined_at)) as unread,
                       l.id as l_id, l.group_id as l_group_id, l.author_id as l_author_id, l.kind as l_kind, l.event as l_event,
                       l.subject_id as l_subject_id, l.text as l_text, l.reply_to_id as l_reply_to_id, l.sent_at as l_sent_at,
                       l.hidden_at as l_hidden_at, l.deleted_at as l_deleted_at, l.attachment_count as l_attachment_count
                from tracking.chat_group_members m
                join tracking.chat_groups g on g.id = m.group_id
                left join lateral (
                    select * from tracking.chat_group_messages c where c.group_id = g.id
                    order by c.sent_at desc, c.id desc limit 1) l on true
                where m.member_id = ? and (?::uuid is null or g.id = ?::uuid)
                order by coalesce(l.sent_at, g.created_at) desc, g.id
                """)) {
            query.setObject(1, memberId);
            query.setObject(2, groupId);
            query.setObject(3, groupId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    MessageRow last = rows.getObject("l_id") == null ? null : new MessageRow(rows.getObject("l_id", UUID.class),
                            rows.getObject("l_group_id", UUID.class), rows.getObject("l_author_id", UUID.class),
                            rows.getString("l_kind"), rows.getString("l_event"), rows.getObject("l_subject_id", UUID.class),
                            rows.getString("l_text"), rows.getObject("l_reply_to_id", UUID.class),
                            rows.getObject("l_sent_at", OffsetDateTime.class), rows.getObject("l_hidden_at", OffsetDateTime.class),
                            rows.getObject("l_deleted_at", OffsetDateTime.class), rows.getInt("l_attachment_count"));
                    groups.add(new Summary(group(rows), rows.getString("role"), rows.getInt("member_count"), last,
                            rows.getInt("unread")));
                }
            }
        }
        return groups;
    }

    /** Non-lus de cette personne dans tous ses groupes (cloche, « Messages non lus »). */
    int unread(UUID memberId) {
        return read("count group unread", connection -> unread(connection, memberId));
    }

    static int unread(Connection connection, UUID memberId) throws SQLException {
        return count(connection, """
                select count(*) from tracking.chat_group_members m
                join tracking.chat_group_messages c on c.group_id = m.group_id
                where m.member_id = ? and c.kind = 'text' and c.author_id is distinct from m.member_id
                  and c.deleted_at is null and c.hidden_at is null
                  and c.sent_at > greatest(coalesce(m.read_until, '-infinity'::timestamptz), m.joined_at)
                """, memberId);
    }

    // --- Membres --------------------------------------------------------------------------------------------------

    List<Member> members(UUID groupId) {
        return read("read group members", connection -> members(connection, groupId));
    }

    static List<Member> members(Connection connection, UUID groupId) throws SQLException {
        List<Member> members = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select group_id, member_id, role, joined_at, read_until from tracking.chat_group_members where group_id = ?
                order by case role when 'owner' then 0 when 'admin' then 1 else 2 end, joined_at, member_id
                """)) {
            query.setObject(1, groupId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) members.add(member(rows));
            }
        }
        return members;
    }

    /** Ajoute des membres (rôle member, événement « added » chacun) ; 60 membres au plus (409). Renvoie les ajoutés. */
    List<UUID> addMembers(UUID groupId, UUID actorId, Collection<UUID> memberIds) {
        return transaction("add group members", connection -> addMembers(connection, groupId, actorId, memberIds));
    }

    static List<UUID> addMembers(Connection connection, UUID groupId, UUID actorId, Collection<UUID> memberIds)
            throws SQLException {
        GroupRow group = lockGroup(connection, groupId);
        Map<UUID, Member> current = new HashMap<>();
        for (Member member : members(connection, groupId)) current.put(member.memberId(), member);
        List<UUID> added = new ArrayList<>();
        for (UUID id : new LinkedHashSet<>(memberIds)) if (!current.containsKey(id)) added.add(id);
        if (current.size() + added.size() > GroupRules.MAX_MEMBERS) throw HttpError.conflict(GroupRules.TOO_MANY);
        for (UUID id : added) {
            insertMember(connection, groupId, id, GroupRules.MEMBER, actorId);
            UUID event = event(connection, groupId, actorId, "added", id, null);
            // EVO-145 : le membre ajouté par un autre l'apprend ; un groupe tenu (classe, école) suit les siens sans avis.
            if (!group.managed()) MessageNotices.added(connection, groupId, group.name(), actorId, List.of(id), event);
        }
        return added;
    }

    /**
     * Retire un membre (événement « removed », ou « left » s'il part de lui-même). Un propriétaire qui part transmet son
     * rôle à l'administrateur le plus ancien, sinon au membre le plus ancien ; le dernier qui part ferme le groupe.
     */
    void removeMember(UUID groupId, UUID actorId, UUID memberId) {
        transaction("remove group member", connection -> {
            removeMember(connection, groupId, actorId, memberId);
            return null;
        });
    }

    static void removeMember(Connection connection, UUID groupId, UUID actorId, UUID memberId) throws SQLException {
        GroupRow group = lockGroup(connection, groupId);
        String role;
        try (var delete = connection.prepareStatement(
                "delete from tracking.chat_group_members where group_id = ? and member_id = ? returning role")) {
            delete.setObject(1, groupId);
            delete.setObject(2, memberId);
            try (var rows = delete.executeQuery()) {
                if (!rows.next()) return;
                role = rows.getString(1);
            }
        }
        UUID event = event(connection, groupId, actorId, memberId.equals(actorId) ? "left" : "removed", memberId, null);
        // EVO-145 : le membre retiré par un autre l'apprend (jamais celui qui part de lui-même).
        if (!group.managed()) MessageNotices.removed(connection, group.name(), actorId, memberId, event);
        if (GroupRules.OWNER.equals(role)) handOver(connection, groupId);
    }

    /** Nouveau propriétaire après le départ de l'ancien : l'administrateur le plus ancien, sinon le membre le plus ancien. */
    static void handOver(Connection connection, UUID groupId) throws SQLException {
        UUID heir = null;
        try (var query = connection.prepareStatement("""
                select member_id from tracking.chat_group_members where group_id = ?
                order by (role = 'admin') desc, joined_at, member_id limit 1
                """)) {
            query.setObject(1, groupId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) heir = rows.getObject(1, UUID.class);
            }
        }
        if (heir == null) {
            try (var close = connection.prepareStatement(
                    "update tracking.chat_groups set closed_at = coalesce(closed_at, now()), updated_at = now() where id = ?")) {
                close.setObject(1, groupId);
                close.executeUpdate();
            }
            return;
        }
        try (var update = connection.prepareStatement(
                "update tracking.chat_group_members set role = 'owner' where group_id = ? and member_id = ?")) {
            update.setObject(1, groupId);
            update.setObject(2, heir);
            update.executeUpdate();
        }
        event(connection, groupId, null, "role", heir, GroupRules.OWNER);
    }

    /** Rôle d'un membre (admin, member) ; owner : le propriétaire actuel devient administrateur. */
    void setRole(UUID groupId, UUID actorId, UUID memberId, String role) {
        transaction("set group role", connection -> {
            lockGroup(connection, groupId);
            if (GroupRules.OWNER.equals(role)) {
                try (var demote = connection.prepareStatement(
                        "update tracking.chat_group_members set role = 'admin' where group_id = ? and role = 'owner'")) {
                    demote.setObject(1, groupId);
                    demote.executeUpdate();
                }
            }
            try (var update = connection.prepareStatement("""
                    update tracking.chat_group_members set role = ? where group_id = ? and member_id = ? and role <> ?
                    """)) {
                update.setString(1, role);
                update.setObject(2, groupId);
                update.setObject(3, memberId);
                update.setString(4, role);
                if (update.executeUpdate() > 0) event(connection, groupId, actorId, "role", memberId, role);
            }
            return null;
        });
    }

    /**
     * Groupe tenu par un autre service (classe, école) : créé s'il n'existe pas, renommé, ses membres remplacés par la
     * liste reçue (rôles compris ; événements « added » et « removed », sans auteur), propriétaire désigné.
     */
    Synced sync(String kind, UUID refId, String name, UUID ownerId, List<Wanted> wanted) {
        return transaction("sync managed group", connection -> sync(connection, kind, refId, name, ownerId, wanted));
    }

    static Synced sync(Connection connection, String kind, UUID refId, String name, UUID ownerId, List<Wanted> wanted)
            throws SQLException {
        ExchangeStore.lock(connection, "tracking.groups:" + kind + ":" + refId);
        GroupRow group;
        boolean created = false;
        try (var query = connection.prepareStatement("select " + GROUP_COLUMNS
                + " from tracking.chat_groups where kind = ? and ref_id = ? and managed")) {
            query.setString(1, kind);
            query.setObject(2, refId);
            try (var rows = query.executeQuery()) {
                group = rows.next() ? group(rows) : null;
            }
        }
        if (group == null) {
            try (var insert = connection.prepareStatement("""
                    insert into tracking.chat_groups (kind, name, ref_id, created_by, managed) values (?, ?, ?, ?, true)
                    returning id
                    """)) {
                insert.setString(1, kind);
                insert.setString(2, name);
                insert.setObject(3, refId);
                insert.setObject(4, ownerId);
                try (var rows = insert.executeQuery()) {
                    rows.next();
                    group = group(connection, rows.getObject(1, UUID.class));
                }
            }
            created = true;
            event(connection, group.id(), null, "created", null, name);
        } else {
            try (var update = connection.prepareStatement("""
                    update tracking.chat_groups set name = ?, closed_at = null, updated_at = now()
                    where id = ? and (name <> ? or closed_at is not null)
                    """)) {
                update.setString(1, name);
                update.setObject(2, group.id());
                update.setString(3, name);
                if (update.executeUpdate() > 0 && !name.equals(group.name())) event(connection, group.id(), null, "renamed", null, name);
            }
        }
        Map<UUID, String> roles = new LinkedHashMap<>();
        for (Wanted member : wanted) roles.put(member.id(), member.role());
        if (ownerId != null) roles.put(ownerId, GroupRules.OWNER);
        // Un seul propriétaire : les autres « owner » reçus deviennent administrateurs.
        roles.replaceAll((id, role) -> GroupRules.OWNER.equals(role) && !id.equals(ownerId) ? GroupRules.ADMIN : role);
        Map<UUID, Member> current = new HashMap<>();
        for (Member member : members(connection, group.id())) current.put(member.memberId(), member);
        int removed = 0;
        for (Member member : current.values()) {
            if (roles.containsKey(member.memberId())) continue;
            try (var delete = connection.prepareStatement(
                    "delete from tracking.chat_group_members where group_id = ? and member_id = ?")) {
                delete.setObject(1, group.id());
                delete.setObject(2, member.memberId());
                delete.executeUpdate();
            }
            event(connection, group.id(), null, "removed", member.memberId(), null);
            removed++;
        }
        try (var demote = connection.prepareStatement(
                "update tracking.chat_group_members set role = 'admin' where group_id = ? and role = 'owner' and member_id <> ?")) {
            demote.setObject(1, group.id());
            demote.setObject(2, ownerId);
            demote.executeUpdate();
        }
        int added = 0;
        for (Map.Entry<UUID, String> entry : roles.entrySet()) {
            Member existing = current.get(entry.getKey());
            if (existing == null) {
                insertMember(connection, group.id(), entry.getKey(), entry.getValue(), null);
                event(connection, group.id(), null, "added", entry.getKey(), null);
                added++;
            } else if (!existing.role().equals(entry.getValue())) {
                try (var update = connection.prepareStatement(
                        "update tracking.chat_group_members set role = ? where group_id = ? and member_id = ?")) {
                    update.setString(1, entry.getValue());
                    update.setObject(2, group.id());
                    update.setObject(3, entry.getKey());
                    update.executeUpdate();
                }
            }
        }
        return new Synced(group.id(), created, added, removed);
    }

    /** Ferme un groupe tenu (classe supprimée…) : lecture seule, messages gardés. */
    boolean close(String kind, UUID refId) {
        return transaction("close managed group", connection -> close(connection, kind, refId));
    }

    /** Fermeture dans la transaction en cours (projection des classes, EVO-120). */
    static boolean close(Connection connection, String kind, UUID refId) throws SQLException {
        try (var update = connection.prepareStatement("""
                update tracking.chat_groups set closed_at = coalesce(closed_at, now()), updated_at = now()
                where kind = ? and ref_id = ? and managed and closed_at is null returning id
                """)) {
            update.setString(1, kind);
            update.setObject(2, refId);
            try (var rows = update.executeQuery()) {
                if (!rows.next()) return false;
                event(connection, rows.getObject(1, UUID.class), null, "closed", null, null);
                return true;
            }
        }
    }

    private static void insertMember(Connection connection, UUID groupId, UUID memberId, String role, UUID addedBy)
            throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into tracking.chat_group_members (group_id, member_id, role, added_by) values (?, ?, ?, ?)
                on conflict (group_id, member_id) do nothing
                """)) {
            insert.setObject(1, groupId);
            insert.setObject(2, memberId);
            insert.setString(3, role);
            insert.setObject(4, addedBy);
            insert.executeUpdate();
        }
    }

    // --- Messages -------------------------------------------------------------------------------------------------

    MessageRow message(UUID id) {
        return read("read group message", connection -> message(connection, id));
    }

    static MessageRow message(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS + " from tracking.chat_group_messages where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? message(rows) : null;
            }
        }
    }

    /** Messages d'après leurs identifiants (citations), de ce groupe seulement. */
    Map<UUID, MessageRow> messages(UUID groupId, Collection<UUID> ids) {
        Map<UUID, MessageRow> found = new HashMap<>();
        if (ids.isEmpty()) return found;
        return read("read cited group messages", connection -> {
            try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS
                    + " from tracking.chat_group_messages where group_id = ? and id = any(?)")) {
                query.setObject(1, groupId);
                query.setArray(2, connection.createArrayOf("uuid", new LinkedHashSet<>(ids).toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        MessageRow row = message(rows);
                        found.put(row.id(), row);
                    }
                }
            }
            return found;
        });
    }

    /** Page d'un groupe : messages et événements envoyés avant {@code before}, du plus ancien au plus récent. */
    List<MessageRow> page(UUID groupId, OffsetDateTime before, int limit) {
        return read("read group page", connection -> {
            List<MessageRow> messages = new ArrayList<>();
            try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS + """
                     from tracking.chat_group_messages
                    where group_id = ? and (?::timestamptz is null or sent_at < ?::timestamptz)
                    order by sent_at desc, id desc limit ?
                    """)) {
                query.setObject(1, groupId);
                query.setObject(2, before);
                query.setObject(3, before);
                query.setInt(4, limit);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) messages.add(message(rows));
                }
            }
            java.util.Collections.reverse(messages);
            return messages;
        });
    }

    /**
     * Message dans un groupe. Sous le verrou de l'auteur : un clientId déjà vu renvoie le message enregistré (le même
     * groupe seulement, 409 sinon) ; 20 messages en 10 minutes au plus (409) ; la réponse cite un message texte du même
     * groupe, ni supprimé ni masqué (404). L'auteur a tout lu jusqu'à son message.
     */
    Sent send(UUID groupId, UUID authorId, String text, UUID clientId, UUID replyToId, List<MessageFiles.Attachment> attachments) {
        return transaction("send group message", connection -> send(connection, groupId, authorId, text, clientId, replyToId,
                attachments));
    }

    static Sent send(Connection connection, UUID groupId, UUID authorId, String text, UUID clientId, UUID replyToId,
                     List<MessageFiles.Attachment> attachments) throws SQLException {
        ExchangeStore.lock(connection, "tracking.group-author:" + authorId);
        try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS
                + " from tracking.chat_group_messages where author_id = ? and client_id = ?")) {
            query.setObject(1, authorId);
            query.setObject(2, clientId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    MessageRow existing = message(rows);
                    if (!existing.groupId().equals(groupId)) {
                        throw HttpError.conflict("Cet identifiant d’envoi a déjà servi pour un autre message.");
                    }
                    return new Sent(existing, true);
                }
            }
        }
        ExchangeRules.checkRate(count(connection, """
                select count(*) from tracking.chat_group_messages
                where author_id = ? and kind = 'text' and sent_at > clock_timestamp() - interval '10 minutes'
                """, authorId), ExchangeRules.MESSAGES_PER_WINDOW,
                "Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.");
        if (replyToId != null) {
            try (var cited = connection.prepareStatement("""
                    select 1 from tracking.chat_group_messages
                    where id = ? and group_id = ? and kind = 'text' and deleted_at is null and hidden_at is null
                    """)) {
                cited.setObject(1, replyToId);
                cited.setObject(2, groupId);
                try (var rows = cited.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound(ExchangeRules.REPLY_GONE);
                }
            }
        }
        MessageRow row;
        try (var insert = connection.prepareStatement("""
                insert into tracking.chat_group_messages (group_id, author_id, text, reply_to_id, client_id, attachment_count)
                values (?, ?, ?, ?, ?, ?) returning""" + " " + MESSAGE_COLUMNS)) {
            insert.setObject(1, groupId);
            insert.setObject(2, authorId);
            insert.setString(3, text);
            insert.setObject(4, replyToId);
            insert.setObject(5, clientId);
            insert.setInt(6, attachments.size());
            try (var rows = insert.executeQuery()) {
                rows.next();
                row = message(rows);
            }
        }
        MessageExtras.saveAttachments(connection, row.id(), authorId, attachments);
        markRead(connection, groupId, authorId, row.sentAt());
        return new Sent(row, false);
    }

    /** Lu jusqu'au message {@code upTo} (404 s'il n'est pas de ce groupe) ; renvoie les non-lus restants dans ce groupe. */
    int markRead(UUID groupId, UUID readerId, UUID upTo) {
        return transaction("mark group read", connection -> {
            OffsetDateTime sentAt;
            try (var query = connection.prepareStatement(
                    "select sent_at from tracking.chat_group_messages where id = ? and group_id = ?")) {
                query.setObject(1, upTo);
                query.setObject(2, groupId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Ce message ne fait pas partie de ce groupe.");
                    sentAt = rows.getObject(1, OffsetDateTime.class);
                }
            }
            markRead(connection, groupId, readerId, sentAt);
            List<Summary> mine = groupsOf(connection, readerId, groupId);
            return mine.isEmpty() ? 0 : mine.get(0).unread();
        });
    }

    private static void markRead(Connection connection, UUID groupId, UUID readerId, OffsetDateTime until) throws SQLException {
        try (var update = connection.prepareStatement("""
                update tracking.chat_group_members set read_until = greatest(coalesce(read_until, ?), ?)
                where group_id = ? and member_id = ? and read_until is distinct from greatest(coalesce(read_until, ?), ?)
                """)) {
            update.setObject(1, until);
            update.setObject(2, until);
            update.setObject(3, groupId);
            update.setObject(4, readerId);
            update.setObject(5, until);
            update.setObject(6, until);
            update.executeUpdate();
        }
    }

    /** Supprime un message par son auteur : texte vidé, réactions effacées ; renvoie le message (404 d'un autre auteur). */
    MessageRow delete(UUID id, UUID authorId) {
        return transaction("delete group message", connection -> {
            try (var update = connection.prepareStatement("""
                    update tracking.chat_group_messages set text = '', deleted_at = coalesce(deleted_at, clock_timestamp())
                    where id = ? and author_id = ? and kind = 'text'
                    """)) {
                update.setObject(1, id);
                update.setObject(2, authorId);
                if (update.executeUpdate() == 0) throw HttpError.notFound("Ce message est introuvable.");
            }
            try (var reactions = connection.prepareStatement("delete from tracking.message_reactions where message_id = ?")) {
                reactions.setObject(1, id);
                reactions.executeUpdate();
            }
            return message(connection, id);
        });
    }

    /**
     * Événement d'un groupe (« a rejoint », « a quitté »…), affiché dans le fil ; sans auteur pour un changement tenu.
     * Renvoie son identifiant : la source des avis qu'il entraîne (EVO-145).
     */
    static UUID event(Connection connection, UUID groupId, UUID actorId, String event, UUID subjectId, String text)
            throws SQLException {
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into tracking.chat_group_messages (group_id, author_id, kind, event, subject_id, text)
                values (?, ?, 'event', ?, ?, ?) returning id
                """)) {
            insert.setObject(1, groupId);
            insert.setObject(2, actorId);
            insert.setString(3, event);
            insert.setObject(4, subjectId);
            insert.setString(5, text == null ? "" : ExchangeRules.clip(text, 2000));
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        try (var touch = connection.prepareStatement("update tracking.chat_groups set updated_at = now() where id = ?")) {
            touch.setObject(1, groupId);
            touch.executeUpdate();
        }
        return id;
    }

    // --- Aides ----------------------------------------------------------------------------------------------------

    private static GroupRow lockGroup(Connection connection, UUID groupId) throws SQLException {
        try (var query = connection.prepareStatement("select " + GROUP_COLUMNS + " from tracking.chat_groups where id = ? for update")) {
            query.setObject(1, groupId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound(GroupRules.NOT_FOUND);
                return group(rows);
            }
        }
    }

    static GroupRow group(ResultSet rows) throws SQLException {
        return new GroupRow(rows.getObject("id", UUID.class), rows.getString("kind"), rows.getString("name"),
                rows.getString("photo_url"), rows.getObject("ref_id", UUID.class), rows.getObject("created_by", UUID.class),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class),
                rows.getObject("closed_at", OffsetDateTime.class), rows.getBoolean("managed"));
    }

    static MessageRow message(ResultSet rows) throws SQLException {
        return new MessageRow(rows.getObject("id", UUID.class), rows.getObject("group_id", UUID.class),
                rows.getObject("author_id", UUID.class), rows.getString("kind"), rows.getString("event"),
                rows.getObject("subject_id", UUID.class), rows.getString("text"), rows.getObject("reply_to_id", UUID.class),
                rows.getObject("sent_at", OffsetDateTime.class), rows.getObject("hidden_at", OffsetDateTime.class),
                rows.getObject("deleted_at", OffsetDateTime.class), rows.getInt("attachment_count"));
    }

    private static Member member(ResultSet rows) throws SQLException {
        return new Member(rows.getObject("group_id", UUID.class), rows.getObject("member_id", UUID.class),
                rows.getString("role"), rows.getObject("joined_at", OffsetDateTime.class),
                rows.getObject("read_until", OffsetDateTime.class));
    }

    private static int count(Connection connection, String sql, Object parameter) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, parameter);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Group database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les groupes sont temporairement indisponibles.");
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
            LOG.errorf("Group database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les groupes sont temporairement indisponibles.");
        }
    }
}
