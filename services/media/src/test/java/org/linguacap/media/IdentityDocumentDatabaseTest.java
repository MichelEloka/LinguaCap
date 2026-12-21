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
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Pièces d'identité des suiveurs (EVO-102) contre la base migrée de Supabase local, dans une transaction annulée à la
 * fin : réservation limitée par jour, dépôt permis au seul suiveur sur le nom réservé, lecture permise au seul
 * administrateur autorisé pendant 60 secondes sur une pièce reçue, retrait après la décision (autorisations supprimées,
 * fichier rendu une fois effacé), dépôts abandonnés. Les fonctions des politiques de Storage sont appelées avec
 * l'identité du jeton simulée (request.jwt.claims). Lancé par la recette quand LINGUACAP_TEST_DATABASE_URL est défini.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql://.+")
class IdentityDocumentDatabaseTest {
    private static final UUID FOLLOWER = UUID.fromString("7e5f91b2-4d6e-4f80-b1a2-cd3e4f506172");
    private static final UUID OTHER = UUID.fromString("8f60a2c3-5e7f-4091-82b3-de4f50617283");
    private static final UUID ADMIN = UUID.fromString("90a1b3d4-6f80-41a2-93c4-ef5061728394");

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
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

    /** Fonction d'une politique de Storage, appelée au nom du compte du jeton. */
    private boolean policy(String function, UUID user, String path) throws SQLException {
        try (var claims = connection.prepareStatement("""
                select set_config('request.jwt.claims', json_build_object('sub', ?::text, 'role', 'authenticated')::text,
                                  true),
                       set_config('request.jwt.claim.sub', ?::text, true)
                """)) {
            claims.setString(1, user.toString());
            claims.setString(2, user.toString());
            claims.executeQuery().close();
        }
        try (var query = connection.prepareStatement("select media." + function + "(?)")) {
            query.setString(1, path);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getBoolean(1);
            }
        }
    }

    private static int status(Action action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    @FunctionalInterface
    interface Action {
        void run() throws Exception;
    }

    @Test
    void seulLeSuiveurDeposeEtSeulLAdministrateurAutoriseLit() throws SQLException {
        IdentityDocumentStore.Document reserved = IdentityDocumentStore.reserve(connection, FOLLOWER, "application/pdf",
                120_000);
        assertEquals("pending", reserved.status());
        assertTrue(reserved.uploadPath().matches("[a-f0-9]{32}\\.pdf"));
        assertTrue(policy("can_upload_identity_document", FOLLOWER, reserved.uploadPath()));
        assertFalse(policy("can_upload_identity_document", OTHER, reserved.uploadPath()));
        assertFalse(policy("can_upload_identity_document", FOLLOWER, "0123456789abcdef0123456789abcdef.pdf"));
        assertTrue(policy("can_manage_identity_document", FOLLOWER, reserved.uploadPath()), "Contrôle des octets");
        assertFalse(policy("can_read_identity_document", ADMIN, reserved.uploadPath()));

        IdentityDocumentStore.Document received = IdentityDocumentStore.accept(connection, reserved.id(),
                "application/pdf", 118_000);
        assertEquals("received", received.status());
        assertNull(IdentityDocumentStore.accept(connection, reserved.id(), "application/pdf", 118_000), "Rejoué : rien");
        assertFalse(policy("can_upload_identity_document", FOLLOWER, reserved.uploadPath()), "Plus de remplacement");
        assertFalse(policy("can_manage_identity_document", FOLLOWER, reserved.uploadPath()),
                "Le suiveur ne relit pas sa pièce reçue");
        assertFalse(policy("can_read_identity_document", ADMIN, reserved.uploadPath()), "Sans autorisation : refusé");

        IdentityDocumentStore.grant(connection, ADMIN, reserved.id());
        assertTrue(policy("can_read_identity_document", ADMIN, reserved.uploadPath()));
        assertFalse(policy("can_read_identity_document", OTHER, reserved.uploadPath()));
        assertFalse(policy("can_read_identity_document", FOLLOWER, reserved.uploadPath()));
        execute("update media.identity_document_grants set expires_at = now() - interval '1 second' where actor_id = ?",
                ADMIN);
        assertFalse(policy("can_read_identity_document", ADMIN, reserved.uploadPath()), "60 secondes au plus");

        // Décision prise : la pièce est retirée, son autorisation supprimée, le fichier rendu jusqu'à son effacement.
        IdentityDocumentStore.grant(connection, ADMIN, reserved.id());
        List<IdentityDocumentStore.Discarded> discarded = IdentityDocumentStore.discard(connection, List.of(reserved.id()),
                false);
        assertEquals(List.of(new IdentityDocumentStore.Discarded(reserved.id(), reserved.uploadPath())), discarded);
        assertEquals(0, count("select count(*) from media.identity_document_grants where document_id = ?", reserved.id()));
        assertFalse(policy("can_read_identity_document", ADMIN, reserved.uploadPath()));
        assertEquals(1, IdentityDocumentStore.discard(connection, List.of(reserved.id()), false).size(), "Rejoué");
        assertEquals(1, IdentityDocumentStore.erased(connection, List.of(reserved.id())));
        assertEquals(List.of(), IdentityDocumentStore.discard(connection, List.of(reserved.id()), false));
        assertNotNull(IdentityDocumentStore.find(connection, reserved.id()));
    }

    @Test
    void lesDepotsSontLimitesEtLesAbandonsRetires() throws SQLException {
        IdentityDocumentStore.Document abandoned = IdentityDocumentStore.reserve(connection, OTHER, "image/png", 50_000);
        for (int index = 1; index < IdentityDocumentStore.DAILY_RESERVATIONS; index++) {
            IdentityDocumentStore.reserve(connection, OTHER, "image/jpeg", 50_000);
        }
        assertEquals(409, status(() -> IdentityDocumentStore.reserve(connection, OTHER, "image/png", 50_000)));
        assertEquals(400, status(() -> IdentityDocumentStore.reserve(connection, FOLLOWER, "image/gif", 50_000)));

        execute("update media.identity_documents set expires_at = now() - interval '1 minute' where id = ?",
                abandoned.id());
        assertFalse(policy("can_upload_identity_document", OTHER, abandoned.uploadPath()), "Réservation expirée");
        List<IdentityDocumentStore.Discarded> swept = IdentityDocumentStore.discard(connection, List.of(), true);
        assertTrue(swept.stream().anyMatch(item -> item.id().equals(abandoned.id())));
        assertEquals("removed", IdentityDocumentStore.find(connection, abandoned.id()).status());
        assertEquals(IdentityDocumentStore.DAILY_RESERVATIONS - 1,
                count("select count(*) from media.identity_documents where owner_id = ? and status = 'pending'", OTHER));
    }

    @Test
    void unScanDeCertificatNestJamaisRetireCommeOrphelin() throws SQLException {
        IdentityDocumentStore.Document identity = IdentityDocumentStore.reserve(connection, FOLLOWER, "image/png", 50_000);
        IdentityDocumentStore.Document certificate = IdentityDocumentStore.reserve(connection, FOLLOWER, "image/png",
                50_000, IdentityDocumentStore.CERTIFICATE);
        execute("""
                update media.identity_documents set status = 'received', received_at = now() - interval '40 days',
                       mime_type = 'image/png', size_bytes = 50000
                where owner_id = ?
                """, FOLLOWER);
        IdentityDocumentStore.discard(connection, List.of(), true);
        assertEquals("removed", IdentityDocumentStore.find(connection, identity.id()).status());
        assertEquals("received", IdentityDocumentStore.find(connection, certificate.id()).status());
        assertEquals(1, count("select count(*) from media.identity_documents where purpose = 'certificate'"));
    }
}
