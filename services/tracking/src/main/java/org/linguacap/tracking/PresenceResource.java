package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;

/**
 * « En ligne » (EVO-081). L'interface signale qu'elle est ouverte ({@code PUT /presence} toutes les 50 s, {@code online:
 * false} quand elle passe en arrière-plan sur téléphone ou se ferme) ; {@code GET /presence} rend les contacts de
 * l'appelant actuellement en ligne : pour l'élève son professeur, son correcteur et ses suiveurs ; pour le professeur,
 * le correcteur et le suiveur leurs élèves ; pour l'administration tout le monde. L'administration n'est vue en ligne que
 * par l'administration.
 *
 * <p>Sans battement depuis 150 s, une personne est hors ligne : chaque battement balaie les lignes expirées, ce qui
 * envoie le signal temps réel « presence » à leurs contacts (déclencheurs de la migration 20261218000200). Le rôle de
 * l'appelant est lu dans la projection {@code tracking.people}, sans appel à Identités (un battement par minute et par
 * appareil).
 */
@Path("/v1/presence")
@Produces(MediaType.APPLICATION_JSON)
public class PresenceResource {
    /** Durée après laquelle une personne sans battement est hors ligne. */
    static final int EXPIRY_SECONDS = 150;

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;

    /**
     * online : LinguaKlar ouvert (premier plan sur téléphone) ; active (EVO-135, facultatif) : la personne s'en sert
     * (activité depuis moins de 2 minutes, page visible). Absent (interface antérieure) : vaut online. Un compte ouvert et
     * actif ne reçoit pas de notification push (la cloche suffit).
     */
    public record Beat(Boolean online, Boolean active) {}

    public record Online(List<UUID> online) {}

    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    public void beat(Beat beat) throws SQLException {
        UUID id = actor.id();
        boolean online = beat == null || beat.online() == null || beat.online();
        boolean active = online && (beat == null || beat.active() == null || beat.active());
        try (Connection connection = dataSource.getConnection()) {
            beat(connection, id, online, active);
        }
    }

    @GET
    public Online online() throws SQLException {
        UUID id = actor.id();
        try (Connection connection = dataSource.getConnection()) {
            sweep(connection);
            return new Online(online(connection, id));
        }
    }

    /** Battement d'un compte, puis balayage des présences expirées. */
    static void beat(Connection connection, UUID user, boolean online) throws SQLException {
        beat(connection, user, online, online);
    }

    /**
     * Battement avec l'activité (EVO-135) : active_at prend l'heure du battement quand la personne se sert de LinguaKlar,
     * garde sa valeur sinon (elle vieillit : au-delà de 2 minutes, les notifications push repartent).
     */
    static void beat(Connection connection, UUID user, boolean online, boolean active) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into tracking.presence (user_id, seen_at, online, active_at) values (?, now(), ?, case when ? then now() end)
                on conflict (user_id) do update set seen_at = excluded.seen_at, online = excluded.online,
                    active_at = coalesce(excluded.active_at, tracking.presence.active_at)
                """)) {
            statement.setObject(1, user);
            statement.setBoolean(2, online);
            statement.setBoolean(3, active);
            statement.executeUpdate();
        }
        sweep(connection);
    }

    /** Remet hors ligne les présences sans battement depuis {@link #EXPIRY_SECONDS} (le déclencheur prévient les contacts). */
    static int sweep(Connection connection) throws SQLException {
        try (var statement = connection.prepareStatement(
                "update tracking.presence set online = false where online and seen_at < now() - make_interval(secs => ?)")) {
            statement.setInt(1, EXPIRY_SECONDS);
            return statement.executeUpdate();
        }
    }

    /** Contacts de cet appelant en ligne (tout le monde pour l'administration), sans lui-même. */
    static List<UUID> online(Connection connection, UUID viewer) throws SQLException {
        boolean admin = false;
        try (var query = connection.prepareStatement("select role from tracking.people where id = ?")) {
            query.setObject(1, viewer);
            try (var rows = query.executeQuery()) {
                if (rows.next()) admin = "admin".equals(rows.getString(1));
            }
        }
        String contacts = admin ? "" : """
                and p.user_id in (
                    select c.teacher_id from tracking.learner_contacts c where c.learner_id = ?
                    union select c.reviewer_id from tracking.learner_contacts c where c.learner_id = ?
                    union select f.id from tracking.learner_contacts c cross join unnest(c.follower_ids) as f(id)
                          where c.learner_id = ?
                    union select c.learner_id from tracking.learner_contacts c
                          where c.teacher_id = ? or c.reviewer_id = ? or ? = any(c.follower_ids))
                """;
        List<UUID> online = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select p.user_id from tracking.presence p
                where p.online and p.seen_at >= now() - make_interval(secs => ?) and p.user_id <> ?
                """ + contacts + " order by p.user_id")) {
            query.setInt(1, EXPIRY_SECONDS);
            query.setObject(2, viewer);
            if (!admin) for (int index = 3; index <= 8; index++) query.setObject(index, viewer);
            try (var rows = query.executeQuery()) {
                while (rows.next()) online.add(rows.getObject(1, UUID.class));
            }
        }
        return online;
    }
}
