package org.linguacap.identity;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Certificats de langue (EVO-108 à EVO-110) : certificats LinguaKlar délivrés à la réussite d'un examen de passage,
 * certificats externes déposés avec leur scan (espace privé de Médias) et vérifiés par l'administration, qualification
 * des professeurs, rappels du délai des professeurs déjà inscrits. Événements dans la même transaction que l'action
 * (sujet certificate, ou account pour les rappels) : identity.certificate_issued, identity.certificate_revoked,
 * identity.language_certificate_submitted|withdrawn|verified|refused, identity.teacher_certificate_required|expired.
 */
@ApplicationScoped
class CertificateStore {
    static final int LIST_LIMIT = 200;
    /** Scans à effacer, et dépôts abandonnés à retirer, par passage du traitement quotidien. */
    static final int ERASE_BATCH = 100;
    /** Professeurs à rappeler par passage du traitement quotidien. */
    static final int REMINDER_BATCH = 500;
    private static final String LEVELS = "array['A1', 'A2', 'B1', 'B2', 'C1', 'C2']";
    private static final String SELECT = """
            select c.id, c.user_id, c.kind, c.level_code, c.status, c.code, c.holder_name, c.exam_attempt_id,
                   c.exam_title, c.skills::text as skills, c.issued_at, c.revoked_at, c.revoked_reason, c.organization,
                   c.certificate_number, c.issued_on, c.document_id, c.mime_type, c.submitted_at, c.decided_at,
                   c.refusal_reason, c.file_erased_at, p.display_name as user_name, p.role as user_role,
                   p.status as user_status,
                   exists (select 1 from identity.language_certificates o
                           where o.kind = 'external' and c.kind = 'external' and o.user_id <> c.user_id
                             and o.organization = c.organization and o.status in ('pending', 'verified')
                             and upper(regexp_replace(o.certificate_number, '[^A-Za-z0-9]', '', 'g'))
                                 = upper(regexp_replace(c.certificate_number, '[^A-Za-z0-9]', '', 'g'))) as duplicate
            from identity.language_certificates c
            join identity.profiles p on p.id = c.user_id
            """;

    @Inject Database db;
    @Inject ObjectMapper json;

    /** Certificat lu avec le nom et le rôle de son titulaire. */
    record Certificate(UUID id, UUID userId, String kind, String levelCode, String status, String code,
                       String holderName, UUID examAttemptId, String examTitle, List<CertificateRules.Skill> skills,
                       OffsetDateTime issuedAt, OffsetDateTime revokedAt, String revokedReason, String organization,
                       String certificateNumber, LocalDate issuedOn, UUID documentId, String mimeType,
                       OffsetDateTime submittedAt, OffsetDateTime decidedAt, String refusalReason,
                       OffsetDateTime fileErasedAt, String userName, String userRole, String userStatus,
                       boolean duplicate) {

        boolean linguaklar() {
            return CertificateRules.LINGUAKLAR.equals(kind);
        }

        /** Le scan se lit encore : certificat externe à vérifier dont le fichier n'est pas effacé. */
        boolean fileAvailable() {
            return !linguaklar() && "pending".equals(status) && fileErasedAt == null;
        }

        CertificateResource.PublicCertificate publicView() {
            return new CertificateResource.PublicCertificate(code, status, holderName, levelCode,
                    IdentityStore.text(issuedAt), examTitle, skills.stream()
                    .map(skill -> new CertificateResource.SkillScore(skill.skill(), skill.score())).toList(),
                    IdentityStore.text(revokedAt), revokedReason);
        }

        CertificateResource.MyCertificate mine() {
            if (linguaklar()) {
                CertificateResource.PublicCertificate view = publicView();
                return new CertificateResource.MyLinguaklarCertificate(id, kind, levelCode, status, view.code(),
                        view.holderName(), view.issuedAt(), view.examTitle(), view.skills(), view.revokedAt(),
                        view.revokedReason());
            }
            return new CertificateResource.MyExternalCertificate(id, kind, levelCode, status, organization,
                    CertificateRules.organizationLabel(organization), certificateNumber,
                    issuedOn == null ? null : issuedOn.toString(), IdentityStore.text(submittedAt),
                    IdentityStore.text(decidedAt), refusalReason, fileAvailable());
        }
    }

    // ---- Qualification d'un professeur ----

    /**
     * Colonnes SQL de la qualification du compte (expression id, alias du profil) : meilleurs certificats LinguaKlar
     * valide et externe vérifié (rang 1 à 6), certificat externe à vérifier, délai et instant de la lecture.
     */
    static String qualificationColumns(String id, String profile) {
        return """
                (select max(array_position(%1$s, c.level_code)) from identity.language_certificates c
                 where c.user_id = %2$s and c.kind = 'linguaklar' and c.status = 'valid') as cq_linguaklar,
                (select max(array_position(%1$s, c.level_code)) from identity.language_certificates c
                 where c.user_id = %2$s and c.kind = 'external' and c.status = 'verified') as cq_external,
                exists (select 1 from identity.language_certificates c
                        where c.user_id = %2$s and c.status = 'pending') as cq_pending,
                (select e.level_code from identity.certificate_exemptions e
                 where e.teacher_id = %2$s and e.revoked_at is null) as cq_exempt,
                %3$s.certificate_deadline_at as cq_deadline, now() as cq_now""".formatted(LEVELS, id, profile);
    }

    /** Qualification lue dans une ligne qui porte les colonnes {@link #qualificationColumns}, exemption comprise. */
    static CertificateRules.Qualification qualification(ResultSet rows, String role) throws SQLException {
        return CertificateRules.qualification(role, levelOfRank(rows.getObject("cq_linguaklar", Integer.class)),
                levelOfRank(rows.getObject("cq_external", Integer.class)), rows.getBoolean("cq_pending"),
                rows.getObject("cq_deadline", OffsetDateTime.class), rows.getObject("cq_now", OffsetDateTime.class),
                rows.getString("cq_exempt"));
    }

    private static String levelOfRank(Integer rank) {
        return rank == null ? null : org.linguacap.common.Cefr.levelOfRank(rank);
    }

    /** Qualification d'un compte, ou null s'il n'existe pas (ou est effacé). */
    static CertificateRules.Qualification qualification(Connection connection, UUID userId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("select p.role, "
                + qualificationColumns("p.id", "p") + " from identity.profiles p where p.id = ? and p.status <> 'erased'")) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? qualification(rows, rows.getString("role")) : null;
            }
        }
    }

    CertificateRules.Qualification qualification(UUID userId) {
        return db.read("read teaching qualification", connection -> qualification(connection, userId));
    }

    /**
     * 409 quand le professeur ne prend plus de nouvel élève (délai passé ou pas de certificat vérifié) ; rien si
     * l'élève est déjà le sien. self : le professeur agit lui-même (message qui lui est adressé).
     */
    static void requireAcceptsNewLearners(Connection connection, UUID teacherId, UUID currentTeacherId, boolean self)
            throws SQLException {
        if (teacherId == null || teacherId.equals(currentTeacherId)) return;
        CertificateRules.Qualification qualification = qualification(connection, teacherId);
        if (qualification == null || !qualification.teacher() || qualification.acceptsNewLearners()) return;
        throw HttpError.conflict(self ? qualification.newLearnerMessage() : CertificateRules.OTHERS_MESSAGE);
    }

    // ---- Exemption du certificat et titre de professeur (EVO-142) ----

    private static final String EXEMPTION_SELECT = """
            select e.id, e.teacher_id, e.level_code, e.reason, e.granted_at, e.revoked_at, e.revoked_reason,
                   case when g.admin_rank = 'super' then 'L’équipe LinguaKlar' else g.display_name end as granted_by_name,
                   case when r.admin_rank = 'super' then 'L’équipe LinguaKlar' else r.display_name end as revoked_by_name
            from identity.certificate_exemptions e
            left join identity.profiles g on g.id = e.granted_by and g.status <> 'erased'
            left join identity.profiles r on r.id = e.revoked_by and r.status <> 'erased'
            """;
    /** Élèves avertis du titre d'un professeur par passage du traitement quotidien. */
    static final int TITLE_NOTICE_BATCH = 500;

    /**
     * Exemption du certificat d'un professeur : niveau maximal (A1 à B2), motif, auteur (« L’équipe LinguaKlar » pour le
     * supra administrateur, null s'il a été effacé), date ; retrait (date, auteur, motif) s'il y en a eu un.
     */
    record Exemption(UUID id, UUID teacherId, String levelCode, String reason, OffsetDateTime grantedAt,
                     String grantedByName, OffsetDateTime revokedAt, String revokedByName, String revokedReason) {
        boolean current() {
            return revokedAt == null;
        }

        CertificateResource.ExemptionView view() {
            return new CertificateResource.ExemptionView(id, levelCode, CertificateRules.teachableUpToIncluded(levelCode),
                    reason, IdentityStore.text(grantedAt), grantedByName, IdentityStore.text(revokedAt), revokedByName,
                    revokedReason);
        }
    }

    /** Exemptions d'un professeur : celle en cours d'abord, puis les plus récentes (la première est en cours si revokedAt est null). */
    List<Exemption> exemptions(UUID teacherId) {
        return db.read("read certificate exemptions", connection -> exemptions(connection, teacherId));
    }

    private static List<Exemption> exemptions(Connection connection, UUID teacherId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(EXEMPTION_SELECT
                + " where e.teacher_id = ? order by (e.revoked_at is null) desc, e.granted_at desc, e.revoked_at desc, e.id")) {
            query.setObject(1, teacherId);
            try (ResultSet rows = query.executeQuery()) {
                List<Exemption> list = new ArrayList<>();
                while (rows.next()) {
                    list.add(new Exemption(rows.getObject("id", UUID.class), rows.getObject("teacher_id", UUID.class),
                            rows.getString("level_code"), rows.getString("reason"),
                            rows.getObject("granted_at", OffsetDateTime.class), rows.getString("granted_by_name"),
                            rows.getObject("revoked_at", OffsetDateTime.class), rows.getString("revoked_by_name"),
                            rows.getString("revoked_reason")));
                }
                return list;
            }
        }
    }

    /**
     * Exempte un professeur du certificat (droit certificates.exempt vérifié par l'appelant, professeur contrôlé par
     * {@link CertificateRules#checkExemptable}) : son titre est acquis, il enseigne de A1 jusqu'au niveau choisi.
     * Événement identity.teacher_certificate_exempted (avis au professeur, journal avec le motif) ; si le titre vient
     * d'être acquis, chaque élève actuel est prévenu (identity.teacher_title_acquired). 409 si une exemption est déjà en
     * cours.
     */
    Exemption exempt(Account teacher, UUID adminId, String levelCode, String reason, String requestId) {
        return db.transaction("exempt teacher from certificate", connection -> {
            lock(connection, "identity.certificate_exemptions:" + teacher.id());
            List<Exemption> existing = exemptions(connection, teacher.id());
            CertificateRules.checkExemptable(teacher, !existing.isEmpty() && existing.get(0).current());
            CertificateRules.Qualification before = qualification(connection, teacher.id());
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.certificate_exemptions (id, teacher_id, level_code, reason, granted_by)
                    values (?, ?, ?, ?, ?)
                    """, id, teacher.id(), levelCode, reason, adminId);
            CertificateRules.Qualification after = qualification(connection, teacher.id());
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("exemptionId", id.toString());
            data.put("teacherId", teacher.id().toString());
            data.put("levelCode", levelCode);
            data.put("teachableUpTo", after == null || after.teachableLevels().isEmpty() ? levelCode
                    : after.teachableLevels().get(after.teachableLevels().size() - 1));
            data.put("reason", reason);
            data.put("by", adminId.toString());
            db.record(connection, "identity.teacher_certificate_exempted", "account", teacher.id(), null, requestId, data);
            titleChanged(connection, db, teacher.id(), before, after, "exemption", requestId);
            return exemptions(connection, teacher.id()).get(0);
        });
    }

    /**
     * Retire l'exemption en cours (chef ou supra administrateur, vérifié par l'appelant) avec un motif : le professeur
     * repasse au statut de ses certificats et de son délai ; ses élèves le gardent (règles du statut obtenu). Événement
     * identity.teacher_certificate_exemption_revoked (avis au professeur, journal avec le motif). Les élèves actuels ne
     * reçoivent pas d'avis (décision du 22/12/2026 : avis au rattachement et à l'obtention du titre seulement) ; ils
     * sont notés comme avertis, pour que le traitement quotidien ne les prévienne pas après coup. 409 sans exemption en
     * cours.
     */
    Exemption revokeExemption(UUID teacherId, UUID adminId, String reason, String requestId) {
        return db.transaction("revoke certificate exemption", connection -> {
            lock(connection, "identity.certificate_exemptions:" + teacherId);
            List<Exemption> existing = exemptions(connection, teacherId);
            if (existing.isEmpty() || !existing.get(0).current()) {
                throw HttpError.conflict("Ce professeur n’est pas exempté du certificat.");
            }
            Exemption current = existing.get(0);
            FollowerStore.execute(connection, """
                    update identity.certificate_exemptions set revoked_at = now(), revoked_by = ?, revoked_reason = ?
                    where id = ? and revoked_at is null
                    """, adminId, reason, current.id());
            CertificateRules.Qualification after = qualification(connection, teacherId);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("exemptionId", current.id().toString());
            data.put("teacherId", teacherId.toString());
            data.put("levelCode", current.levelCode());
            data.put("reason", reason);
            data.put("status", after == null ? null : after.status());
            data.put("titlePending", after != null && after.titlePending());
            data.put("deadline", after != null && after.titlePending() && after.acceptsNewLearners()
                    ? IdentityStore.text(after.deadline()) : null);
            data.put("by", adminId.toString());
            db.record(connection, "identity.teacher_certificate_exemption_revoked", "account", teacherId, null,
                    requestId, data);
            if (after != null && after.titlePending()) {
                FollowerStore.execute(connection, """
                        insert into identity.teacher_title_notices (learner_id, teacher_id)
                        select id, teacher_id from identity.profiles
                        where teacher_id = ? and role = 'learner' and status <> 'erased'
                        on conflict do nothing
                        """, teacherId);
            }
            return exemptions(connection, teacherId).stream().filter(item -> item.id().equals(current.id())).findFirst()
                    .orElseThrow();
        });
    }

    /**
     * Titre de professeur acquis (certificat vérifié, certificat LinguaKlar ou exemption, cause certificate ou
     * exemption) alors qu'il ne l'était pas : chaque élève actuel du professeur reçoit l'avis
     * identity.teacher_title_acquired, dans la transaction de l'appelant, et il est noté comme averti du titre.
     */
    static void titleChanged(Connection connection, Database db, UUID teacherId, CertificateRules.Qualification before,
                             CertificateRules.Qualification after, String cause, String requestId) throws SQLException {
        if (before == null || after == null || !before.titlePending() || after.titlePending()) return;
        List<UUID> learners = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement("""
                select id from identity.profiles where teacher_id = ? and role = 'learner' and status = 'active'
                order by id
                """)) {
            query.setObject(1, teacherId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        for (UUID learnerId : learners) {
            FollowerStore.execute(connection, """
                    insert into identity.teacher_title_notices (learner_id, teacher_id) values (?, ?)
                    on conflict do nothing
                    """, learnerId, teacherId);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("learnerId", learnerId.toString());
            data.put("teacherId", teacherId.toString());
            data.put("cause", cause);
            db.record(connection, "identity.teacher_title_acquired", "account", learnerId, learnerId, requestId, data);
        }
    }

    /**
     * Avis « Votre professeur est en attente de certificat » (identity.teacher_title_pending) à un élève rattaché à un
     * professeur dont le titre n'est pas acquis, une fois par couple élève–professeur (identity.teacher_title_notices),
     * dans la transaction de l'appelant. Faux s'il n'y a rien à envoyer (titre acquis, autre rôle, déjà averti).
     */
    static boolean noticePendingTitle(Connection connection, Database db, UUID learnerId, UUID teacherId,
                                      String requestId) throws SQLException {
        if (learnerId == null || teacherId == null) return false;
        CertificateRules.Qualification qualification = qualification(connection, teacherId);
        return qualification != null && qualification.titlePending()
                && noticePendingTitle(connection, db, learnerId, teacherId, qualification, requestId);
    }

    private static boolean noticePendingTitle(Connection connection, Database db, UUID learnerId, UUID teacherId,
                                              CertificateRules.Qualification qualification, String requestId)
            throws SQLException {
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.teacher_title_notices (learner_id, teacher_id) values (?, ?)
                on conflict do nothing
                """)) {
            insert.setObject(1, learnerId);
            insert.setObject(2, teacherId);
            if (insert.executeUpdate() != 1) return false;
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("learnerId", learnerId.toString());
        data.put("teacherId", teacherId.toString());
        data.put("status", qualification.status());
        // Fin du délai (date et heure ISO, comme les échéances des autres avis), tant qu'il accueille des élèves.
        data.put("deadline", qualification.acceptsNewLearners() ? IdentityStore.text(qualification.deadline()) : null);
        db.record(connection, "identity.teacher_title_pending", "account", learnerId, learnerId, requestId, data);
        return true;
    }

    /**
     * Traitement quotidien : élèves actifs rattachés à un professeur dont le titre n'est pas acquis et pas encore
     * avertis, prévenus une fois (les élèves déjà rattachés à la mise en production, puis tout rattachement manqué).
     * Rejoué, rien ne repart ; au plus {@link #TITLE_NOTICE_BATCH} avis par passage, le suivant reprend les autres.
     */
    int noticePendingTitles(String requestId) {
        return db.transaction("notice learners of teachers without title", connection -> {
            Map<UUID, CertificateRules.Qualification> pending = new LinkedHashMap<>();
            try (PreparedStatement query = connection.prepareStatement("select p.id, p.role, "
                    + qualificationColumns("p.id", "p") + """
                     from identity.profiles p
                    where p.role = 'teacher' and p.status <> 'erased'
                      and exists (select 1 from identity.profiles l
                                  where l.teacher_id = p.id and l.role = 'learner' and l.status = 'active')
                    order by p.id
                    """)) {
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        CertificateRules.Qualification qualification = qualification(rows, rows.getString("role"));
                        if (qualification.titlePending()) pending.put(rows.getObject("id", UUID.class), qualification);
                    }
                }
            }
            int sent = 0;
            for (Map.Entry<UUID, CertificateRules.Qualification> teacher : pending.entrySet()) {
                List<UUID> learners = new ArrayList<>();
                try (PreparedStatement query = connection.prepareStatement("""
                        select l.id from identity.profiles l
                        where l.teacher_id = ? and l.role = 'learner' and l.status = 'active'
                          and not exists (select 1 from identity.teacher_title_notices n
                                          where n.learner_id = l.id and n.teacher_id = l.teacher_id)
                        order by l.id limit ?
                        """)) {
                    query.setObject(1, teacher.getKey());
                    query.setInt(2, TITLE_NOTICE_BATCH - sent);
                    try (ResultSet rows = query.executeQuery()) {
                        while (rows.next()) learners.add(rows.getObject(1, UUID.class));
                    }
                }
                for (UUID learnerId : learners) {
                    if (noticePendingTitle(connection, db, learnerId, teacher.getKey(), teacher.getValue(), requestId)) {
                        sent++;
                    }
                }
                if (sent >= TITLE_NOTICE_BATCH) break;
            }
            return sent;
        });
    }

    /**
     * Le professeur de l'élève n'a pas encore son titre (EVO-142) : mention « Professeur en attente de certificat » pour
     * le suiveur de l'élève. Faux sans professeur.
     */
    boolean teacherTitlePending(UUID learnerId) {
        return db.read("read teacher title of learner", connection -> teacherTitlePending(connection, learnerId));
    }

    static boolean teacherTitlePending(Connection connection, UUID learnerId) throws SQLException {
        UUID teacherId = null;
        try (PreparedStatement query = connection.prepareStatement("""
                select teacher_id from identity.profiles where id = ? and role = 'learner' and status <> 'erased'
                """)) {
            query.setObject(1, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                if (rows.next()) teacherId = rows.getObject(1, UUID.class);
            }
        }
        if (teacherId == null) return false;
        CertificateRules.Qualification qualification = qualification(connection, teacherId);
        return qualification != null && qualification.titlePending();
    }

    // ---- Certificats LinguaKlar ----

    /**
     * Délivre le certificat LinguaKlar d'une tentative réussie (Évaluations), rejouable : la même tentative renvoie le
     * même certificat (409 si elle est déjà liée à un autre élève). 404 pour un élève inconnu ou effacé. issued vrai
     * pour une nouvelle délivrance (courriel à envoyer).
     */
    record Issued(Certificate certificate, boolean issued, String email) {}

    Issued issue(UUID learnerId, String levelCode, UUID attemptId, String examTitle, List<CertificateRules.Skill> skills,
                 String requestId) {
        String skillsJson;
        try {
            skillsJson = json.writeValueAsString(skills);
        } catch (JsonProcessingException error) {
            throw HttpError.badRequest("Résultats invalides.");
        }
        return db.transaction("issue certificate", connection -> {
            lock(connection, "identity.language_certificates:attempt:" + attemptId);
            List<Certificate> existing = list(connection, "where c.exam_attempt_id = ?", attemptId);
            if (!existing.isEmpty()) {
                if (!existing.get(0).userId().equals(learnerId)) {
                    throw HttpError.conflict("Cette tentative a déjà donné le certificat d’un autre élève.");
                }
                return new Issued(existing.get(0), false, null);
            }
            String holderName;
            String email;
            UUID teacherId;
            try (PreparedStatement query = connection.prepareStatement("""
                    select display_name, email, teacher_id from identity.profiles
                    where id = ? and status <> 'erased' for update
                    """)) {
                query.setObject(1, learnerId);
                try (ResultSet rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Élève introuvable.");
                    holderName = rows.getString("display_name");
                    email = rows.getString("email");
                    teacherId = rows.getObject("teacher_id", UUID.class);
                }
            }
            CertificateRules.Qualification before = qualification(connection, learnerId);
            UUID id = UUID.randomUUID();
            String code = null;
            for (int attempt = 0; attempt < 8 && code == null; attempt++) {
                String candidate = CertificateRules.newCode(levelCode);
                try (PreparedStatement insert = connection.prepareStatement("""
                        insert into identity.language_certificates (id, user_id, kind, level_code, status, code,
                            holder_name, exam_attempt_id, exam_title, skills, issued_at)
                        values (?, ?, 'linguaklar', ?, 'valid', ?, ?, ?, ?, ?::jsonb, now())
                        on conflict (code) do nothing
                        """)) {
                    FollowerStore.bind(insert, id, learnerId, levelCode, candidate, holderName, attemptId, examTitle,
                            skillsJson);
                    if (insert.executeUpdate() == 1) code = candidate;
                }
            }
            if (code == null) throw HttpError.unavailable("Aucun code de certificat n’a pu être créé : réessayez.");
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("certificateId", id.toString());
            data.put("code", code);
            data.put("levelCode", levelCode);
            data.put("holderId", learnerId.toString());
            data.put("teacherId", teacherId == null ? null : teacherId.toString());
            data.put("examAttemptId", attemptId.toString());
            db.record(connection, "identity.certificate_issued", "certificate", id, learnerId, requestId, data);
            titleChanged(connection, db, learnerId, before, qualification(connection, learnerId), "certificate",
                    requestId);
            return new Issued(find(connection, id), true, email);
        });
    }

    /** Certificat LinguaKlar d'un code canonique, ou null (titulaire effacé : le certificat l'est avec lui). */
    Certificate byCode(String code) {
        return db.read("read certificate", connection -> {
            List<Certificate> found = list(connection, "where c.code = ? and p.status <> 'erased'", code);
            return found.isEmpty() ? null : found.get(0);
        });
    }

    /** Retrait d'un certificat LinguaKlar par l'administration (droit certificates.verify), avec motif. */
    Certificate revoke(String code, UUID adminId, String reason, String requestId) {
        return db.transaction("revoke certificate", connection -> {
            UUID id = null;
            try (PreparedStatement lock = connection.prepareStatement(
                    "select id from identity.language_certificates where code = ? for update")) {
                lock.setString(1, code);
                try (ResultSet rows = lock.executeQuery()) {
                    if (rows.next()) id = rows.getObject(1, UUID.class);
                }
            }
            if (id == null) throw HttpError.notFound(CertificateRules.NOT_FOUND);
            Certificate certificate = find(connection, id);
            if ("erased".equals(certificate.userStatus())) throw HttpError.notFound(CertificateRules.NOT_FOUND);
            if (!"valid".equals(certificate.status())) throw HttpError.conflict("Ce certificat est déjà retiré.");
            FollowerStore.execute(connection, """
                    update identity.language_certificates
                    set status = 'revoked', revoked_at = now(), revoked_reason = ?, revoked_by = ?
                    where id = ? and status = 'valid'
                    """, reason, adminId, id);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("certificateId", id.toString());
            data.put("code", certificate.code());
            data.put("levelCode", certificate.levelCode());
            data.put("holderId", certificate.userId().toString());
            data.put("by", adminId.toString());
            db.record(connection, "identity.certificate_revoked", "certificate", id, certificate.userId(), requestId,
                    data);
            return find(connection, id);
        });
    }

    // ---- Certificats d'un compte ----

    /** Certificats du compte (sans les dépôts pas encore finalisés), les plus récents d'abord. */
    List<Certificate> mine(UUID userId) {
        return db.read("list my certificates", connection -> list(connection,
                "where c.user_id = ? and c.status <> 'uploading' order by coalesce(c.issued_at, c.submitted_at) desc, c.id",
                userId));
    }

    /** Certificats montrés sur le profil : LinguaKlar valides et externes vérifiés (jamais retirés ni le scan). */
    List<Certificate> shown(UUID userId) {
        return db.read("list profile certificates", connection -> list(connection, """
                where c.user_id = ? and p.status <> 'erased'
                  and (c.kind = 'linguaklar' and c.status = 'valid' or c.kind = 'external' and c.status = 'verified')
                order by c.level_code desc, coalesce(c.issued_at, c.decided_at) desc, c.id
                """, userId));
    }

    // ---- Certificats externes ----

    /** 409 si un certificat externe attend déjà la vérification. */
    void checkNoPending(UUID userId) {
        boolean pending = db.read("read pending certificate", connection -> {
            try (PreparedStatement query = connection.prepareStatement(
                    "select 1 from identity.language_certificates where user_id = ? and status = 'pending'")) {
                query.setObject(1, userId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next();
                }
            }
        });
        if (pending) throw HttpError.conflict(PENDING_EXISTS);
    }

    static final String PENDING_EXISTS = "Un certificat attend déjà la vérification : retirez-le pour en envoyer un autre.";

    /** Dépôt réservé chez Médias : le certificat attend la finalisation (status uploading, jamais montré). */
    Certificate reserve(UUID userId, CertificateRules.External external, UUID documentId) {
        return db.transaction("reserve external certificate", connection -> {
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.language_certificates (id, user_id, kind, level_code, status, organization,
                        certificate_number, issued_on, document_id)
                    values (?, ?, 'external', ?, 'uploading', ?, ?, ?, ?)
                    """, id, userId, external.levelCode(), external.organization(), external.certificateNumber(),
                    external.issuedOn(), documentId);
            return find(connection, id);
        });
    }

    /** Certificat du compte, ou 404 (celui d'un autre compte n'existe pas pour lui). */
    Certificate own(UUID userId, UUID id) {
        return db.read("read my certificate", connection -> {
            List<Certificate> found = list(connection, "where c.id = ? and c.user_id = ?", id, userId);
            if (found.isEmpty()) throw HttpError.notFound("Certificat introuvable.");
            return found.get(0);
        });
    }

    /**
     * Scan reçu et contrôlé par Médias : le certificat passe à vérifier (pending). Rejouée, la finalisation renvoie le
     * même certificat ; 409 si un autre certificat attend déjà la vérification, ou si celui-ci est clos.
     */
    Certificate submit(UUID userId, UUID id, String mimeType, String requestId) {
        return db.transaction("submit external certificate", connection -> {
            lock(connection, "identity.language_certificates:" + userId);
            List<Certificate> found = list(connection, "where c.id = ? and c.user_id = ?", id, userId);
            if (found.isEmpty()) throw HttpError.notFound("Certificat introuvable.");
            Certificate certificate = found.get(0);
            if (!"uploading".equals(certificate.status())) {
                if ("pending".equals(certificate.status())) return certificate;
                throw HttpError.conflict("Ce certificat a déjà été examiné.");
            }
            try (PreparedStatement query = connection.prepareStatement(
                    "select 1 from identity.language_certificates where user_id = ? and status = 'pending'")) {
                query.setObject(1, userId);
                try (ResultSet rows = query.executeQuery()) {
                    if (rows.next()) throw HttpError.conflict(PENDING_EXISTS);
                }
            }
            FollowerStore.execute(connection, """
                    update identity.language_certificates set status = 'pending', submitted_at = now(), mime_type = ?
                    where id = ? and status = 'uploading'
                    """, mimeType, id);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("certificateId", id.toString());
            data.put("userId", userId.toString());
            data.put("organization", certificate.organization());
            data.put("levelCode", certificate.levelCode());
            db.record(connection, "identity.language_certificate_submitted", "certificate", id, learnerOf(certificate),
                    requestId, data);
            return find(connection, id);
        });
    }

    /**
     * Retrait par son auteur avant la décision : un certificat à vérifier est retiré (withdrawn), un dépôt pas encore
     * finalisé est supprimé ; 409 après la décision. Renvoie le document de Médias à retirer.
     */
    UUID withdraw(UUID userId, UUID id, String requestId) {
        return db.transaction("withdraw external certificate", connection -> {
            lock(connection, "identity.language_certificates:" + userId);
            List<Certificate> found = list(connection, "where c.id = ? and c.user_id = ? and c.kind = 'external'", id,
                    userId);
            if (found.isEmpty()) throw HttpError.notFound("Certificat introuvable.");
            Certificate certificate = found.get(0);
            if ("uploading".equals(certificate.status())) {
                FollowerStore.execute(connection, "delete from identity.language_certificates where id = ?", id);
                return certificate.documentId();
            }
            if (!"pending".equals(certificate.status())) {
                throw HttpError.conflict("Ce certificat a déjà été examiné : il ne peut plus être retiré.");
            }
            FollowerStore.execute(connection, """
                    update identity.language_certificates set status = 'withdrawn', decided_at = now()
                    where id = ? and status = 'pending'
                    """, id);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("certificateId", id.toString());
            data.put("userId", userId.toString());
            db.record(connection, "identity.language_certificate_withdrawn", "certificate", id, learnerOf(certificate),
                    requestId, data);
            return certificate.documentId();
        });
    }

    /** Certificats externes de l'administration : pending (les plus anciens d'abord), un autre état ou all. */
    List<Certificate> list(String status) {
        return db.read("list external certificates", connection -> {
            String base = "where c.kind = 'external' and p.status <> 'erased' ";
            if ("pending".equals(status)) {
                return list(connection, base + "and c.status = 'pending' order by c.submitted_at, c.id limit " + LIST_LIMIT);
            }
            if ("all".equals(status)) {
                return list(connection, base + "and c.status <> 'uploading' order by c.submitted_at desc, c.id limit "
                        + LIST_LIMIT);
            }
            return list(connection, base + "and c.status = ? order by coalesce(c.decided_at, c.submitted_at) desc, c.id "
                    + "limit " + LIST_LIMIT, status);
        });
    }

    Certificate find(UUID id) {
        return db.read("read certificate", connection -> find(connection, id));
    }

    static Certificate find(Connection connection, UUID id) throws SQLException {
        List<Certificate> found = list(connection, "where c.id = ?", id);
        if (found.isEmpty()) throw HttpError.notFound("Certificat introuvable.");
        return found.get(0);
    }

    /**
     * Décision de l'administration (droit certificates.verify vérifié par l'appelant) sur un certificat externe :
     * vérifié, ou refusé avec motif. 409 s'il n'attend plus de décision. Le scan est effacé ensuite.
     */
    Certificate decide(UUID id, UUID adminId, boolean verified, String reason, String requestId) {
        return db.transaction("decide external certificate", connection -> {
            try (PreparedStatement lock = connection.prepareStatement(
                    "select 1 from identity.language_certificates where id = ? and kind = 'external' for update")) {
                lock.setObject(1, id);
                try (ResultSet rows = lock.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Certificat introuvable.");
                }
            }
            Certificate certificate = find(connection, id);
            if (!"pending".equals(certificate.status())) {
                throw HttpError.conflict("Ce certificat a déjà été traité ou retiré.");
            }
            CertificateRules.Qualification before = qualification(connection, certificate.userId());
            FollowerStore.execute(connection, """
                    update identity.language_certificates
                    set status = ?, decided_at = now(), decided_by = ?, refusal_reason = ?
                    where id = ? and status = 'pending'
                    """, verified ? "verified" : "refused", adminId, verified ? null : reason, id);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("certificateId", id.toString());
            data.put("userId", certificate.userId().toString());
            data.put("organization", certificate.organization());
            // Intitulé d'un organisme connu seulement (« Autre organisme » ne se lit pas dans un avis).
            data.put("organizationLabel", "other".equals(certificate.organization()) ? null
                    : CertificateRules.organizationLabel(certificate.organization()));
            data.put("levelCode", certificate.levelCode());
            data.put("by", adminId.toString());
            if (verified) data.put("teachableUpTo", CertificateRules.teachableUpTo(certificate.levelCode()));
            else data.put("reason", reason);
            db.record(connection, verified ? "identity.language_certificate_verified"
                    : "identity.language_certificate_refused", "certificate", id, learnerOf(certificate), requestId, data);
            if (verified) {
                titleChanged(connection, db, certificate.userId(), before,
                        qualification(connection, certificate.userId()), "certificate", requestId);
            }
            return find(connection, id);
        });
    }

    /** Certificats externes à vérifier (« À traiter » de l'administration qui a le droit certificates.verify). */
    int pendingCount() {
        return db.read("count external certificates", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*) from identity.language_certificates c join identity.profiles p on p.id = c.user_id
                    where c.status = 'pending' and p.status <> 'erased'
                    """); ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        });
    }

    /**
     * Documents de Médias à retirer : scans des certificats décidés ou retirés pas encore effacés, et dépôts jamais
     * finalisés depuis plus d'un jour (supprimés ici, leur document retiré par l'appelant).
     */
    List<UUID> toErase() {
        return db.transaction("list certificate documents to erase", connection -> {
            List<UUID> documents = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select document_id from identity.language_certificates
                    where kind = 'external' and status in ('verified', 'refused', 'withdrawn') and file_erased_at is null
                    order by decided_at, id limit ?
                    """)) {
                query.setInt(1, ERASE_BATCH);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) documents.add(rows.getObject(1, UUID.class));
                }
            }
            try (PreparedStatement delete = connection.prepareStatement("""
                    delete from identity.language_certificates
                    where id in (select id from identity.language_certificates
                                 where status = 'uploading' and created_at < now() - interval '1 day'
                                 order by created_at limit ?)
                    returning document_id
                    """)) {
                delete.setInt(1, ERASE_BATCH);
                try (ResultSet rows = delete.executeQuery()) {
                    while (rows.next()) documents.add(rows.getObject(1, UUID.class));
                }
            }
            return documents;
        });
    }

    /** Scans effacés de Storage : seule la trace de la décision demeure. */
    void erased(List<UUID> documentIds) {
        if (documentIds.isEmpty()) return;
        db.read("record certificate documents erased", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.language_certificates set file_erased_at = now()
                    where document_id = any(?) and status in ('verified', 'refused', 'withdrawn') and file_erased_at is null
                    """)) {
                update.setArray(1, connection.createArrayOf("uuid", documentIds.toArray()));
                return update.executeUpdate();
            }
        });
    }

    // ---- Rappels du délai (traitement quotidien) ----

    /** Rappels envoyés : jour 0 (arrivée ou J+0 du délai) et rappels du délai ; expirations (jour 30). */
    record Reminders(int sent, int expired) {}

    /**
     * Rappels aux professeurs actifs sans certificat vérifié ni certificat à vérifier : le dernier rappel dû de leur
     * délai (0, 7, 14, 21, 27, 29), une fois ; le délai passé (30), l'avis teacher_certificate_expired, une fois.
     * Rejoué le même jour, rien ne repart (identity.certificate_reminders). Tous les professeurs actifs sont lus (le
     * jour dû se calcule ici) : une limite de lecture laisserait sans rappel ceux qui la dépassent ; seuls les envois
     * sont limités (REMINDER_BATCH), le traitement suivant reprend les autres.
     */
    Reminders remind(String requestId) {
        return db.transaction("remind teachers without certificate", connection -> {
            List<Object[]> teachers = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("select p.id, p.role, "
                    + qualificationColumns("p.id", "p") + """
                     from identity.profiles p
                    where p.role = 'teacher' and p.status = 'active'
                    order by p.id
                    """)) {
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        CertificateRules.Qualification qualification = qualification(rows, rows.getString("role"));
                        if (qualification.qualified() || "pending".equals(qualification.status())) continue;
                        teachers.add(new Object[] {rows.getObject("id", UUID.class), qualification.deadline(),
                                rows.getObject("cq_now", OffsetDateTime.class)});
                    }
                }
            }
            int sent = 0;
            int expired = 0;
            for (Object[] teacher : teachers) {
                if (sent + expired >= REMINDER_BATCH) break;
                UUID teacherId = (UUID) teacher[0];
                OffsetDateTime deadline = (OffsetDateTime) teacher[1];
                OffsetDateTime now = (OffsetDateTime) teacher[2];
                int day = CertificateRules.dueReminder(deadline, now);
                if (!markReminder(connection, teacherId, deadline, day)) continue;
                Map<String, Object> data = new LinkedHashMap<>();
                data.put("teacherId", teacherId.toString());
                data.put("deadline", CertificateRules.deadlineDay(deadline));
                if (day == CertificateRules.EXPIRED_DAY) {
                    db.record(connection, "identity.teacher_certificate_expired", "account", teacherId, null, requestId,
                            data);
                    expired++;
                } else {
                    data.put("day", day);
                    data.put("daysLeft", deadline == null ? null : CertificateRules.daysLeft(deadline, now));
                    db.record(connection, "identity.teacher_certificate_required", "account", teacherId, null, requestId,
                            data);
                    sent++;
                }
            }
            return new Reminders(sent, expired);
        });
    }

    /** Note le rappel (professeur, délai, jour) ; faux s'il est déjà parti. */
    private static boolean markReminder(Connection connection, UUID teacherId, OffsetDateTime deadline, int day)
            throws SQLException {
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.certificate_reminders (teacher_id, deadline_at, day) values (?, ?, ?)
                on conflict do nothing
                """)) {
            insert.setObject(1, teacherId);
            insert.setObject(2, deadline);
            insert.setInt(3, day);
            return insert.executeUpdate() == 1;
        }
    }

    /**
     * Rappel à l'arrivée d'un professeur (compte ouvert, rôle changé) sans certificat : jour 0, une fois, dans la
     * transaction de l'appelant.
     */
    static void welcomeTeacher(Connection connection, Database db, UUID teacherId, String requestId) throws SQLException {
        CertificateRules.Qualification qualification = qualification(connection, teacherId);
        if (qualification == null || !qualification.teacher() || qualification.qualified()
                || "pending".equals(qualification.status())) {
            return;
        }
        OffsetDateTime deadline = qualification.deadline();
        if (!markReminder(connection, teacherId, deadline, 0)) return;
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("teacherId", teacherId.toString());
        data.put("day", 0);
        data.put("deadline", CertificateRules.deadlineDay(deadline));
        data.put("daysLeft", deadline == null ? null : CertificateRules.daysLeft(deadline, OffsetDateTime.now()));
        db.record(connection, "identity.teacher_certificate_required", "account", teacherId, null, requestId, data);
    }

    // ---- Effacement et export ----

    /**
     * Effacement d'un compte (EVO-049) : ses certificats (E, la page publique ne trouve plus le code), ses rappels (E),
     * ses exemptions du certificat (E, EVO-142) et les avis du titre de professeur qui le concernent, comme élève ou
     * comme professeur (E) ; l'auteur d'une décision, d'un retrait, d'une exemption ou du retrait d'une exemption est
     * vidé (A). Renvoie les documents de Médias des scans encore présents (retirés par le moteur d'effacement de Médias
     * avec les autres pièces du compte).
     */
    static Map<String, Object> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.certificate_exemptions set granted_by = null where granted_by = ?")) {
            update.setObject(1, userId);
            counts.put("certificateExemptionsGrantedBy", update.executeUpdate());
        }
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.certificate_exemptions set revoked_by = null where revoked_by = ?")) {
            update.setObject(1, userId);
            counts.put("certificateExemptionsRevokedBy", update.executeUpdate());
        }
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.certificate_exemptions where teacher_id = ?")) {
            delete.setObject(1, userId);
            counts.put("certificateExemptions", delete.executeUpdate());
        }
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.teacher_title_notices where learner_id = ? or teacher_id = ?")) {
            delete.setObject(1, userId);
            delete.setObject(2, userId);
            counts.put("teacherTitleNotices", delete.executeUpdate());
        }
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.language_certificates set decided_by = null where decided_by = ?")) {
            update.setObject(1, userId);
            counts.put("languageCertificatesDecidedBy", update.executeUpdate());
        }
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.language_certificates set revoked_by = null where revoked_by = ?")) {
            update.setObject(1, userId);
            counts.put("languageCertificatesRevokedBy", update.executeUpdate());
        }
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.teacher_applications set certificate_id = null where certificate_id in "
                        + "(select id from identity.language_certificates where user_id = ?)")) {
            update.setObject(1, userId);
            update.executeUpdate();
        }
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.language_certificates where user_id = ?")) {
            delete.setObject(1, userId);
            counts.put("languageCertificates", delete.executeUpdate());
        }
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.certificate_reminders where teacher_id = ?")) {
            delete.setObject(1, userId);
            counts.put("certificateReminders", delete.executeUpdate());
        }
        return counts;
    }

    // ---- Lecture en base ----

    /** Élève concerné par l'événement (learner_id de l'enveloppe) : le titulaire s'il est élève, sinon null. */
    private static UUID learnerOf(Certificate certificate) {
        return "learner".equals(certificate.userRole()) ? certificate.userId() : null;
    }

    /** Verrou consultatif de la transaction. */
    private static void lock(Connection connection, String key) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, key);
            lock.executeQuery().close();
        }
    }

    private static final ObjectMapper SKILLS = new ObjectMapper();

    static List<CertificateRules.Skill> skills(String text) {
        if (text == null || text.isBlank()) return List.of();
        try {
            JsonNode node = SKILLS.readTree(text);
            List<CertificateRules.Skill> skills = new ArrayList<>();
            Map<String, Integer> scores = new HashMap<>();
            for (JsonNode item : node) {
                String skill = item.path("skill").asText("");
                if (CertificateRules.SKILLS.contains(skill)) scores.put(skill, item.path("score").asInt(0));
            }
            for (String skill : CertificateRules.SKILLS) {
                if (scores.containsKey(skill)) skills.add(new CertificateRules.Skill(skill, scores.get(skill)));
            }
            return List.copyOf(skills);
        } catch (JsonProcessingException error) {
            return List.of();
        }
    }

    private static List<Certificate> list(Connection connection, String condition, Object... values)
            throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SELECT + condition)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                List<Certificate> certificates = new ArrayList<>();
                while (rows.next()) {
                    certificates.add(new Certificate(rows.getObject("id", UUID.class),
                            rows.getObject("user_id", UUID.class), rows.getString("kind"), rows.getString("level_code"),
                            rows.getString("status"), rows.getString("code"), rows.getString("holder_name"),
                            rows.getObject("exam_attempt_id", UUID.class), rows.getString("exam_title"),
                            skills(rows.getString("skills")), rows.getObject("issued_at", OffsetDateTime.class),
                            rows.getObject("revoked_at", OffsetDateTime.class), rows.getString("revoked_reason"),
                            rows.getString("organization"), rows.getString("certificate_number"),
                            rows.getObject("issued_on", LocalDate.class), rows.getObject("document_id", UUID.class),
                            rows.getString("mime_type"), rows.getObject("submitted_at", OffsetDateTime.class),
                            rows.getObject("decided_at", OffsetDateTime.class), rows.getString("refusal_reason"),
                            rows.getObject("file_erased_at", OffsetDateTime.class), rows.getString("user_name"),
                            rows.getString("user_role"), rows.getString("user_status"), rows.getBoolean("duplicate")));
                }
                return certificates;
            }
        }
    }
}
