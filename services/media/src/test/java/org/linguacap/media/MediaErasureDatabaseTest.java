package org.linguacap.media;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Fichiers du professeur et effacement d'un compte contre une vraie base (toutes les migrations appliquées), dans une
 * transaction annulée à la fin : quotas et débits des dépôts, fichier disponible, autorisations de lecture, liste des
 * objets à effacer (productions, photos, fichiers), fermeture des lignes, confirmation idempotente, dépôt ouvert après
 * la liste (409), export sans chemins, purge des autorisations expirées. Lancé seulement si LINGUACAP_TEST_JDBC_URL
 * désigne une base jetable (jdbc:postgresql://hôte:5432/base?user=…&amp;password=…) ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class MediaErasureDatabaseTest {
    private static final UUID TEACHER = UUID.fromString("4c2d6e8f-1a3b-4c5d-8e7f-9a0b1c2d3e4f");
    private static final UUID LEARNER = UUID.fromString("5d3e7f90-2b4c-4d6e-9f80-ab1c2d3e4f50");
    private static final UUID OTHER = UUID.fromString("6e4f80a1-3c5d-4e7f-a091-bc2d3e4f5061");
    private static final long MB = 1024 * 1024;

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private void execute(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private int count(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    @FunctionalInterface
    interface Executable {
        void run() throws Exception;
    }

    private ResourceFileStore.TeacherFile available(UUID owner, String mimeType, long size) throws SQLException {
        ResourceFileStore.TeacherFile file = ResourceFileStore.reserve(connection, owner, mimeType, size);
        boolean image = file.image();
        return ResourceFileStore.accept(connection, file.id(), mimeType, size, image ? 800 : null, image ? 600 : null);
    }

    private UUID production(UUID owner, String status) throws SQLException {
        UUID id = UUID.randomUUID();
        UUID attempt = UUID.randomUUID();
        execute("""
                insert into media.productions (id, owner_id, attempt_id, part_id, bucket, object_path, declared_mime,
                    declared_size, size_bytes, status, expires_at, finalized_at)
                values (?, ?, ?, 'sprechen-teil-1', 'linguacap-productions', ?, 'audio/webm', 4000, 4000, ?,
                    now() + interval '30 minutes', now())
                """, id, owner, attempt, owner + "/" + attempt + "/" + id + ".webm", status);
        return id;
    }

    private UUID photo(UUID owner, boolean attached) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into media.profile_photos (id, owner_id, upload_path, object_path, declared_mime, declared_size,
                    size_bytes, status, expires_at, finalized_at, attached_at)
                values (?, ?, ?, ?, 'image/jpeg', 4000, 3000, 'available', now() + interval '30 minutes', now(),
                    case when ? then now() end)
                """, id, owner, ResourceFileStore.randomName("jpg"), ResourceFileStore.randomName("jpg"), attached);
        return id;
    }

    @Test
    void lesDepotsDuProfesseurSontBornesEtUnFichierDisponibleSeLitSurAutorisation() throws Exception {
        ResourceFileStore.TeacherFile pdf = ResourceFileStore.reserve(connection, TEACHER, "application/pdf", 2 * MB);
        assertEquals("document", pdf.kind());
        assertEquals("pending", pdf.status());
        assertEquals(pdf.uploadPath(), pdf.objectPath(), "un PDF est servi tel que déposé");
        assertTrue(pdf.uploadPath().matches("[a-f0-9]{32}\\.pdf"));
        assertFalse(pdf.uploadPath().contains(TEACHER.toString().replace("-", "")));
        ResourceFileStore.TeacherFile image = ResourceFileStore.reserve(connection, TEACHER, "image/png", MB);
        assertFalse(image.uploadPath().equals(image.objectPath()), "une image réencodée change de nom");

        // 20 dépôts en attente au plus (précédent MediaStore).
        for (int index = 2; index < MediaRules.RESOURCE_MAX_PENDING; index++) {
            ResourceFileStore.reserve(connection, TEACHER, "audio/mpeg", MB);
        }
        assertEquals(409, status(() -> ResourceFileStore.reserve(connection, TEACHER, "audio/mpeg", MB)));
        assertNotNull(ResourceFileStore.reserve(connection, OTHER, "audio/mpeg", MB), "les plafonds sont par professeur");

        ResourceFileStore.TeacherFile accepted = ResourceFileStore.accept(connection, pdf.id(), "application/pdf",
                2 * MB, null, null);
        assertEquals("available", accepted.status());
        assertNull(ResourceFileStore.accept(connection, pdf.id(), "application/pdf", 2 * MB, null, null),
                "un fichier déjà disponible n'est pas accepté deux fois");
        MediaRules.ResourceUsage usage = ResourceFileStore.usage(connection, TEACHER);
        assertEquals(1, usage.files());
        assertEquals(2 * MB, usage.bytes());
        assertEquals(19, usage.pending());

        assertEquals(List.of(accepted.id()), ResourceFileStore.available(connection, List.of(accepted.id(), image.id()))
                .stream().map(ResourceFileStore.TeacherFile::id).toList());
        ResourceFileStore.grant(connection, LEARNER, List.of(accepted.id()));
        ResourceFileStore.grant(connection, LEARNER, List.of(accepted.id()));
        assertEquals(1, count("select count(*) from media.teacher_file_grants where actor_id = ? and file_id = ?"
                + " and expires_at > now() and expires_at <= now() + interval '60 seconds'", LEARNER, accepted.id()));

        // Un refus garde sa raison ; un dépôt expiré est retiré et listé pour être effacé par son auteur.
        ResourceFileStore.close(connection, image.id(), "rejected", "Ce fichier n’est pas une image PNG.");
        execute("update media.teacher_files set expires_at = now() - interval '1 hour' where owner_id = ? and status = 'pending'",
                TEACHER);
        List<ResourceFileStore.TeacherFile> purgeable = ResourceFileStore.purgeable(connection, TEACHER);
        assertEquals(10, purgeable.size());
        assertTrue(purgeable.stream().allMatch(file -> List.of("rejected", "removed").contains(file.status())));
        assertEquals(0, ResourceFileStore.usage(connection, TEACHER).pending());
    }

    @Test
    void lEspaceDuProfesseurEstLimiteA500Mo() throws Exception {
        for (int index = 0; index < 33; index++) available(TEACHER, "audio/wav", 15 * MB);
        assertEquals(495 * MB, ResourceFileStore.usage(connection, TEACHER).bytes());
        available(TEACHER, "application/pdf", 5 * MB);
        assertEquals(409, status(() -> ResourceFileStore.reserve(connection, TEACHER, "image/jpeg", 1)));
    }

    @Test
    void lEffacementListeFermeEtSupprimeLesFichiersDuCompteSansToucherAuxAutres() throws Exception {
        // Professeur : deux fichiers (un PDF, une image), lus par un élève ; une photo de profil associée.
        ResourceFileStore.TeacherFile pdf = available(TEACHER, "application/pdf", MB);
        ResourceFileStore.TeacherFile image = available(TEACHER, "image/jpeg", MB);
        ResourceFileStore.TeacherFile pending = ResourceFileStore.reserve(connection, TEACHER, "audio/mp4", MB);
        ResourceFileStore.grant(connection, LEARNER, List.of(pdf.id(), image.id()));
        UUID teacherPhoto = photo(TEACHER, true);
        // L'élève lit aussi un média du catalogue et une production d'un autre élève (autorisations à effacer).
        execute("""
                insert into media.storage_read_grants (actor_id, bucket, object_path, expires_at)
                values (?, 'linguacap-course', 'a1/kaffee.jpg', now() + interval '60 seconds')
                """, TEACHER);
        UUID otherProduction = production(OTHER, "available");
        execute("""
                insert into media.production_read_grants (actor_id, object_path, expires_at)
                select ?, object_path, now() + interval '60 seconds' from media.productions where id = ?
                """, TEACHER, otherProduction);
        ResourceFileStore.TeacherFile otherFile = available(OTHER, "application/pdf", MB);
        UUID otherPhoto = photo(OTHER, true);

        MediaErasure.Erasure erasure = MediaErasure.mark(connection, TEACHER);
        Map<String, Integer> counts = erasure.counts();
        assertEquals(3, counts.get("teacherFiles"));
        assertEquals(1, counts.get("profilePhotos"));
        assertEquals(0, counts.get("productions"));
        assertEquals(4, counts.get("readGrants"), "deux lectures de l'élève, une du catalogue, une production");
        List<String> paths = erasure.objects().stream().map(object -> object.bucket() + ":" + object.path()).toList();
        assertTrue(paths.contains("linguacap-resources:" + pdf.objectPath()));
        assertTrue(paths.contains("linguacap-resources:" + image.uploadPath()));
        assertTrue(paths.contains("linguacap-resources:" + image.objectPath()));
        assertTrue(paths.contains("linguacap-resources:" + pending.uploadPath()));
        assertEquals(paths.size(), paths.stream().distinct().count(), "chaque objet une seule fois");
        assertEquals(6, paths.size(), "PDF (1), image et original (2), son en cours de dépôt (1), photo (2)");
        assertTrue(paths.stream().noneMatch(path -> path.contains(otherFile.objectPath())));
        assertEquals(counts.get("objects"), paths.size());

        // Lignes fermées : plus de dépôt, plus de lecture ; les autres comptes ne changent pas.
        assertEquals(0, count("select count(*) from media.teacher_files where owner_id = ? and status <> 'removed'", TEACHER));
        assertEquals(0, count("select count(*) from media.profile_photos where owner_id = ? and status <> 'removed'", TEACHER));
        assertEquals(0, count("select count(*) from media.teacher_file_grants where file_id = any(?)",
                connection.createArrayOf("uuid", new Object[] {pdf.id(), image.id()})));
        assertEquals(0, count("select count(*) from media.storage_read_grants where actor_id = ?", TEACHER));
        assertEquals(0, count("select count(*) from media.production_read_grants where actor_id = ?", TEACHER));
        assertTrue(ResourceFileStore.available(connection, List.of(pdf.id())).isEmpty());
        assertEquals("available", ResourceFileStore.find(connection, otherFile.id()).status());
        assertEquals(1, count("select count(*) from media.profile_photos where id = ? and status = 'available'", otherPhoto));

        // Rejouée avant la confirmation : la même liste.
        assertEquals(erasure.objects(), MediaErasure.mark(connection, TEACHER).objects());

        MediaErasure.Confirmation confirmation = MediaErasure.confirm(connection, TEACHER);
        assertEquals(3, confirmation.counts().get("teacherFiles"));
        assertEquals(1, confirmation.counts().get("profilePhotos"));
        assertEquals(0, count("select count(*) from media.teacher_files where owner_id = ?", TEACHER));
        assertEquals(0, count("select count(*) from media.profile_photos where id = ?", teacherPhoto));
        assertEquals(1, count("select count(*) from media.teacher_files where owner_id = ?", OTHER));
        assertEquals(1, count("select count(*) from media.productions where id = ?", otherProduction));

        // Rejouée après : rien à lister ni à supprimer.
        assertTrue(MediaErasure.mark(connection, TEACHER).objects().isEmpty());
        assertEquals(0, MediaErasure.confirm(connection, TEACHER).counts().get("teacherFiles"));
    }

    @Test
    void unFichierDUneRessourceDEcoleSurvitALEffacementDeSonAuteur() throws Exception {
        // EVO-126 : le fichier d'une ressource partagée reste lisible par les professeurs de l'école (sort G).
        ResourceFileStore.TeacherFile shared = available(TEACHER, "application/pdf", MB);
        ResourceFileStore.TeacherFile personal = available(TEACHER, "application/pdf", MB);
        execute("update media.teacher_files set school_id = ? where id = ?", UUID.randomUUID(), shared.id());
        MediaErasure.Erasure erasure = MediaErasure.mark(connection, TEACHER);
        assertEquals(1, erasure.counts().get("teacherFiles"));
        List<String> paths = erasure.objects().stream().map(MediaErasure.StorageObject::path).toList();
        assertTrue(paths.contains(personal.objectPath()));
        assertFalse(paths.contains(shared.objectPath()), "l'objet du fichier d'école n'est pas effacé");
        assertEquals("available", ResourceFileStore.find(connection, shared.id()).status());
        MediaErasure.confirm(connection, TEACHER);
        assertEquals(1, count("select count(*) from media.teacher_files where id = ?", shared.id()));
        assertEquals(0, count("select count(*) from media.teacher_files where id = ?", personal.id()));
    }

    @Test
    void lesProductionsDeLEleveSontListeesSousSonDossierPuisSupprimees() throws Exception {
        UUID available = production(LEARNER, "available");
        UUID rejected = production(LEARNER, "rejected");
        UUID inProgress = production(LEARNER, "pending");
        execute("""
                insert into media.production_read_grants (actor_id, object_path, expires_at)
                select ?, object_path, now() + interval '60 seconds' from media.productions where id = ?
                """, TEACHER, available);

        MediaErasure.Erasure erasure = MediaErasure.mark(connection, LEARNER);
        assertEquals(3, erasure.counts().get("productions"));
        assertEquals(1, erasure.counts().get("readGrants"), "le correcteur ne lit plus l'enregistrement");
        assertEquals(3, erasure.objects().size());
        assertTrue(erasure.objects().stream().allMatch(object -> object.bucket().equals("linguacap-productions")
                && object.path().startsWith(LEARNER + "/")));
        assertEquals(3, count("select count(*) from media.productions where owner_id = ? and status in ('abandoned', 'rejected')",
                LEARNER));
        assertEquals(1, count("select count(*) from media.productions where id = ? and reason = 'Compte supprimé.'", inProgress));
        assertEquals(1, count("select count(*) from media.productions where id = ? and status = 'rejected'", rejected));

        // Un enregistrement déposé après la liste (requête en vol) : la confirmation attend un nouvel effacement.
        UUID late = production(LEARNER, "pending");
        assertEquals(409, status(() -> MediaErasure.confirm(connection, LEARNER)));
        assertTrue(MediaErasure.mark(connection, LEARNER).objects().stream().anyMatch(object -> object.path().contains(late.toString())));
        assertEquals(4, MediaErasure.confirm(connection, LEARNER).counts().get("productions"));
        assertEquals(0, count("select count(*) from media.productions where owner_id = ?", LEARNER));
    }

    @Test
    void lExportListeLesFichiersSansChemin() throws Exception {
        ResourceFileStore.TeacherFile file = available(TEACHER, "image/webp", MB);
        UUID photo = photo(TEACHER, true);
        UUID recording = production(TEACHER, "available");
        MediaErasure.PersonalData data = MediaErasure.personalData(connection, TEACHER);
        assertEquals(1, data.resourceFiles().size());
        assertEquals(file.id(), data.resourceFiles().get(0).id());
        assertEquals("image", data.resourceFiles().get(0).kind());
        assertEquals(800, data.resourceFiles().get(0).width());
        assertEquals(1, data.profilePhotos().size());
        assertEquals(photo, data.profilePhotos().get(0).id());
        assertTrue(data.profilePhotos().get(0).current());
        assertEquals(recording, data.productions().get(0).id());
        assertFalse(data.truncated());
        assertTrue(MediaErasure.personalData(connection, LEARNER).resourceFiles().isEmpty());
    }

    @Test
    void lesAutorisationsExpireesDepuisPlusDUnJourSontPurgees() throws Exception {
        ResourceFileStore.TeacherFile file = available(TEACHER, "application/pdf", MB);
        execute("insert into media.teacher_file_grants values (?, ?, now() - interval '2 days')", LEARNER, file.id());
        execute("insert into media.teacher_file_grants values (?, ?, now() - interval '1 hour')", OTHER, file.id());
        execute("""
                insert into media.storage_read_grants (actor_id, bucket, object_path, expires_at)
                values (?, 'linguacap-course', 'a1/kaffee.jpg', now() - interval '3 days')
                """, LEARNER);
        int before = count("select count(*) from media.storage_read_grants where expires_at < now() - interval '1 day'")
                + count("select count(*) from media.production_read_grants where expires_at < now() - interval '1 day'")
                + count("select count(*) from media.teacher_file_grants where expires_at < now() - interval '1 day'");
        assertEquals(before, MediaErasure.purgeExpiredGrants(connection));
        assertEquals(1, count("select count(*) from media.teacher_file_grants where file_id = ?", file.id()),
                "une autorisation expirée depuis une heure reste jusqu'au lendemain");
        assertEquals(0, MediaErasure.purgeExpiredGrants(connection));
    }
}
