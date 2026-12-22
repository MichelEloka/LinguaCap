package org.linguacap.tracking;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;

/**
 * Avis du fil de l'école (EVO-146 : jusqu'ici, une publication ne prévenait personne). Catégorie {@code school}
 * (masquable), dans la transaction de la publication :
 * <ul>
 *   <li>{@code school_post} : chaque membre actif de l'école, jamais l'auteur ; « Nouvelle publication dans « École » »,
 *   auteur nommé, <b>sans le texte</b> de la publication (il part aussi sur l'appareil). Lien : le fil de l'école dans
 *   les messages ({@link #LINK}, adresse convenue avec la messagerie, EVO-145).</li>
 *   <li>Publication masquée par la modération : ses avis encore non lus sont retirés (plus rien à lire) ; l'auteur reçoit
 *   {@code school_post_hidden} si un autre membre l'a masquée.</li>
 * </ul>
 * Un avis par destinataire et par publication (source = la publication) : un envoi rejoué n'en crée pas d'autre.
 */
final class WallNotices {
    static final String POST_KIND = "school_post";
    static final String HIDDEN_KIND = "school_post_hidden";
    static final String LINK = "/espace/messages?onglet=ecole";

    private WallNotices() {}

    /** Avis de la publication à chaque membre actif de l'école sauf l'auteur ; renvoie le nombre d'avis créés. */
    static int posted(Connection connection, SchoolStore.WallRow row) throws SQLException {
        String school = schoolName(connection, row.schoolId());
        ExchangeStore.Person author = ExchangeStore.people(connection, List.of(row.authorId())).get(row.authorId());
        String who = author == null || author.name() == null || author.name().isBlank()
                ? "Un membre de l’école" : ExchangeRules.truncate(author.name().strip(), 60);
        try (var insert = connection.prepareStatement("""
                insert into tracking.notifications (recipient_id, kind, title, body, link, learner_id, source_event_id)
                select m.profile_id, ?, ?, ?, ?, case when m.role = 'learner' then m.profile_id end, ?
                from tracking.school_members m
                where m.school_id = ? and m.status = 'active' and m.profile_id <> ?
                on conflict (recipient_id, source_event_id) do nothing
                """)) {
            insert.setString(1, POST_KIND);
            insert.setString(2, ExchangeRules.truncate("Nouvelle publication dans " + school, 120));
            insert.setString(3, ExchangeRules.truncate(who + " a publié dans le fil de l’école.", 300));
            insert.setString(4, LINK);
            insert.setObject(5, row.id());
            insert.setObject(6, row.schoolId());
            insert.setObject(7, row.authorId());
            return insert.executeUpdate();
        }
    }

    /**
     * Publication masquée : retire ses avis non lus ; prévient l'auteur si la modération vient d'un autre membre.
     * Renvoie le nombre d'avis créés (0 ou 1).
     */
    static int hidden(Connection connection, SchoolStore.WallRow row, UUID actor) throws SQLException {
        try (var delete = connection.prepareStatement("""
                delete from tracking.notifications where source_event_id = ? and kind = ? and read_at is null
                """)) {
            delete.setObject(1, row.id());
            delete.setString(2, POST_KIND);
            delete.executeUpdate();
        }
        if (row.authorId() == null || row.authorId().equals(actor)) return 0;
        UUID source = UUID.nameUUIDFromBytes(("wall-hidden:" + row.id()).getBytes(StandardCharsets.UTF_8));
        return NotificationFeed.insert(connection, source, List.of(new NotificationFeed.Avis(row.authorId(), HIDDEN_KIND,
                "Votre publication a été masquée",
                "La modération de l’école l’a retirée du fil : elle n’est plus visible des élèves.", LINK, null)));
    }

    /** « « Nom de l'école » », ou « votre école ». */
    private static String schoolName(Connection connection, UUID school) throws SQLException {
        try (var query = connection.prepareStatement("select name from tracking.schools where id = ?")) {
            query.setObject(1, school);
            try (var rows = query.executeQuery()) {
                String name = rows.next() ? rows.getString(1) : null;
                return name == null || name.isBlank() ? "votre école" : "« " + ExchangeRules.truncate(name.strip(), 60) + " »";
            }
        }
    }
}
