package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Avis des élèves sur leur professeur et demandes d'avis (EVO-073, EVO-074), tables identity.teacher_reviews et
 * identity.review_requests. Émet identity.teacher_reviewed { teacherId, rating, created, actorId } (le professeur est
 * prévenu), identity.review_requested { teacherId, actorId } (l'élève est prévenu) et
 * identity.teacher_review_hidden|shown { teacherId, by, actorId }.
 */
@ApplicationScoped
class ReviewStore {
    /** Avis listés au plus, les plus récents d'abord. */
    static final int LIST_LIMIT = 100;

    @Inject Database db;

    /** Avis vu par les élèves et le professeur ; hidden et hiddenReason seulement pour l'administration. */
    record Review(UUID id, String author, int rating, String comment, String createdAt, String updatedAt, boolean hidden,
                  String hiddenReason) {}

    /** Avis de l'élève qui lit la fiche ; hidden : masqué par l'administration (il ne compte plus). */
    record MyReview(UUID id, int rating, String comment, String createdAt, String updatedAt, boolean hidden) {}

    /**
     * learners : élèves suivis aujourd'hui ; average et count : moyenne (au dixième) et nombre des avis visibles ;
     * mine, canReview et requestedAt : pour l'élève qui lit (son avis, droit d'en donner un, demande ouverte du professeur).
     */
    record TeacherReviews(UUID teacherId, int learners, BigDecimal average, int count, List<Review> reviews, MyReview mine,
                          boolean canReview, String requestedAt) {}

    record RequestResult(int requested, int skipped) {}

    TeacherReviews view(Account viewer, UUID teacherId) {
        return db.read("read teacher reviews", connection -> view(connection, viewer, teacherId));
    }

    private TeacherReviews view(Connection connection, Account viewer, UUID teacherId) throws SQLException {
        boolean admin = viewer.is("admin");
        boolean learner = viewer.is("learner");
        List<Review> reviews = new ArrayList<>();
        MyReview mine = null;
        OffsetDateTime mineUpdated = null;
        long total = 0;
        int count = 0;
        try (PreparedStatement query = connection.prepareStatement("""
                select r.id, r.learner_id, l.display_name, r.rating, r.comment, r.created_at, r.updated_at, r.hidden_at,
                       r.hidden_reason
                from identity.teacher_reviews r
                join identity.profiles l on l.id = r.learner_id
                where r.teacher_id = ? and l.status <> 'erased'
                order by r.updated_at desc, r.id
                """)) {
            query.setObject(1, teacherId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    boolean hidden = rows.getObject("hidden_at") != null;
                    int rating = rows.getInt("rating");
                    UUID id = rows.getObject("id", UUID.class);
                    String created = IdentityStore.text(rows.getObject("created_at", OffsetDateTime.class));
                    String updated = IdentityStore.text(rows.getObject("updated_at", OffsetDateTime.class));
                    if (learner && viewer.id().equals(rows.getObject("learner_id", UUID.class))) {
                        mine = new MyReview(id, rating, rows.getString("comment"), created, updated, hidden);
                        mineUpdated = rows.getObject("updated_at", OffsetDateTime.class);
                    }
                    if (!hidden) {
                        total += rating;
                        count++;
                    }
                    if ((admin || !hidden) && reviews.size() < LIST_LIMIT) {
                        reviews.add(new Review(id, ReviewRules.authorName(rows.getString("display_name")), rating,
                                rows.getString("comment"), created, updated, admin && hidden,
                                admin ? rows.getString("hidden_reason") : null));
                    }
                }
            }
        }
        boolean canReview = learner && wasLearnerOf(connection, viewer.id(), teacherId);
        String requestedAt = null;
        if (learner) {
            OffsetDateTime requested = lastRequest(connection, teacherId, viewer.id());
            if (canReview && ReviewRules.requestPending(requested, mineUpdated)) requestedAt = IdentityStore.text(requested);
        }
        return new TeacherReviews(teacherId, activeLearners(connection, teacherId), ReviewRules.average(total, count), count,
                List.copyOf(reviews), mine, canReview, requestedAt);
    }

    /** Avis de l'élève (créé ou modifié) ; 403 s'il n'a jamais été suivi par ce professeur. */
    TeacherReviews save(Account learner, UUID teacherId, int rating, String comment, String requestId) {
        return db.transaction("save teacher review", connection -> {
            if (!wasLearnerOf(connection, learner.id(), teacherId)) {
                throw HttpError.forbidden("Vous ne pouvez donner un avis qu’à un professeur qui vous suit ou vous a suivi.");
            }
            boolean created;
            try (PreparedStatement upsert = connection.prepareStatement("""
                    insert into identity.teacher_reviews (teacher_id, learner_id, rating, comment) values (?, ?, ?, ?)
                    on conflict (teacher_id, learner_id) do update
                        set rating = excluded.rating, comment = excluded.comment, updated_at = now()
                    returning (xmax = 0) as created
                    """)) {
                upsert.setObject(1, teacherId);
                upsert.setObject(2, learner.id());
                upsert.setInt(3, rating);
                upsert.setString(4, comment);
                try (ResultSet rows = upsert.executeQuery()) {
                    rows.next();
                    created = rows.getBoolean("created");
                }
            }
            db.record(connection, "identity.teacher_reviewed", "account", teacherId, learner.id(), requestId,
                    Map.of("teacherId", teacherId.toString(), "rating", rating, "created", created,
                            "actorId", learner.id().toString()));
            return view(connection, learner, teacherId);
        });
    }

    /**
     * Demande d'avis du professeur à ses élèves actuels (tous, ou ceux de learnerIds) : un élève déjà sollicité depuis
     * moins de 30 jours est passé. 400 pour un élève qui n'est pas le sien.
     */
    RequestResult request(Account teacher, List<UUID> learnerIds, String requestId) {
        return db.transaction("request teacher reviews", connection -> {
            Set<UUID> current = new LinkedHashSet<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select id from identity.profiles
                    where teacher_id = ? and role = 'learner' and status = 'active' order by display_name, id
                    """)) {
                query.setObject(1, teacher.id());
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) current.add(rows.getObject(1, UUID.class));
                }
            }
            Set<UUID> targets = new LinkedHashSet<>();
            if (learnerIds == null || learnerIds.isEmpty()) {
                targets.addAll(current);
            } else {
                for (UUID id : learnerIds) {
                    if (id == null || !current.contains(id)) throw HttpError.badRequest("Cet élève n’est pas suivi par vous.");
                    targets.add(id);
                }
            }
            if (targets.isEmpty()) throw HttpError.conflict("Vous ne suivez aucun élève pour le moment.");
            OffsetDateTime now = OffsetDateTime.now();
            int requested = 0;
            int skipped = 0;
            for (UUID learnerId : targets) {
                if (!ReviewRules.canRequest(lastRequest(connection, teacher.id(), learnerId), now)) {
                    skipped++;
                    continue;
                }
                try (PreparedStatement upsert = connection.prepareStatement("""
                        insert into identity.review_requests (teacher_id, learner_id, requested_at) values (?, ?, now())
                        on conflict (teacher_id, learner_id) do update set requested_at = now()
                        """)) {
                    upsert.setObject(1, teacher.id());
                    upsert.setObject(2, learnerId);
                    upsert.executeUpdate();
                }
                db.record(connection, "identity.review_requested", "account", learnerId, learnerId, requestId,
                        Map.of("teacherId", teacher.id().toString(), "actorId", teacher.id().toString()));
                requested++;
            }
            return new RequestResult(requested, skipped);
        });
    }

    /** Masque (motif) ou rend visible un avis ; renvoie la fiche des avis du professeur vue par l'administration. */
    TeacherReviews moderate(Account admin, UUID reviewId, String reason, String requestId) {
        return db.transaction("moderate teacher review", connection -> {
            UUID teacherId;
            UUID learnerId;
            try (PreparedStatement update = connection.prepareStatement(reason == null ? """
                    update identity.teacher_reviews set hidden_at = null, hidden_by = null, hidden_reason = null
                    where id = ? returning teacher_id, learner_id
                    """ : """
                    update identity.teacher_reviews set hidden_at = now(), hidden_by = ?, hidden_reason = ?
                    where id = ? returning teacher_id, learner_id
                    """)) {
                int index = 1;
                if (reason != null) {
                    update.setObject(index++, admin.id());
                    update.setString(index++, reason);
                }
                update.setObject(index, reviewId);
                try (ResultSet rows = update.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Avis introuvable.");
                    teacherId = rows.getObject("teacher_id", UUID.class);
                    learnerId = rows.getObject("learner_id", UUID.class);
                }
            }
            Map<String, Object> data = new HashMap<>();
            data.put("teacherId", teacherId.toString());
            data.put("by", admin.id().toString());
            data.put("actorId", admin.id().toString());
            db.record(connection, reason == null ? "identity.teacher_review_shown" : "identity.teacher_review_hidden",
                    "account", teacherId, learnerId, requestId, data);
            return view(connection, admin, teacherId);
        });
    }

    /** Élève suivi aujourd'hui ou autrefois par ce professeur. */
    static boolean wasLearnerOf(Connection connection, UUID learnerId, UUID teacherId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select exists (select 1 from identity.profiles where id = ? and teacher_id = ?)
                    or exists (select 1 from identity.teacher_assignments where learner_id = ? and teacher_id = ?)
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, teacherId);
            query.setObject(3, learnerId);
            query.setObject(4, teacherId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() && rows.getBoolean(1);
            }
        }
    }

    private static OffsetDateTime lastRequest(Connection connection, UUID teacherId, UUID learnerId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select requested_at from identity.review_requests where teacher_id = ? and learner_id = ?")) {
            query.setObject(1, teacherId);
            query.setObject(2, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? rows.getObject(1, OffsetDateTime.class) : null;
            }
        }
    }

    private static int activeLearners(Connection connection, UUID teacherId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select count(*) from identity.profiles where teacher_id = ? and role = 'learner' and status = 'active'
                """)) {
            query.setObject(1, teacherId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? rows.getInt(1) : 0;
            }
        }
    }
}
