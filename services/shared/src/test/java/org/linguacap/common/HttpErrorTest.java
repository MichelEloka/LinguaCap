package org.linguacap.common;

import static org.junit.jupiter.api.Assertions.assertEquals;

import jakarta.ws.rs.WebApplicationException;
import java.util.Map;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

class HttpErrorTest {
    private static void assertEnvelope(Function<String, WebApplicationException> factory, int status, String code) {
        var response = factory.apply("Message lisible").getResponse();
        assertEquals(status, response.getStatus());
        assertEquals("no-store", response.getHeaderString("Cache-Control"));
        assertEquals(Map.of("code", code, "message", "Message lisible"), response.getEntity());
    }

    @Test
    void chaqueErreurSuitLeFormatDuContrat() {
        assertEnvelope(HttpError::badRequest, 400, "INVALID_INPUT");
        assertEnvelope(HttpError::unauthorized, 401, "UNAUTHENTICATED");
        assertEnvelope(HttpError::forbidden, 403, "FORBIDDEN");
        assertEnvelope(HttpError::notFound, 404, "NOT_FOUND");
        assertEnvelope(HttpError::conflict, 409, "CONFLICT");
        assertEnvelope(HttpError::unprocessable, 422, "INVALID_FILE");
        assertEnvelope(HttpError::unavailable, 503, "UNAVAILABLE");
    }

    @Test
    void unCompteRestreintPorteSonEtatDAcces() {
        var response = HttpError.restricted("pending_approval", "Votre demande est en attente.").getResponse();
        assertEquals(403, response.getStatus());
        assertEquals("no-store", response.getHeaderString("Cache-Control"));
        assertEquals(Map.of("code", "ACCOUNT_RESTRICTED", "state", "pending_approval", "message", "Votre demande est en attente."),
                response.getEntity());
        assertEquals(Map.of("code", "ACCOUNT_RESTRICTED", "state", "deletion_scheduled", "message", "Suppression programmée."),
                HttpError.restricted("deletion_scheduled", "Suppression programmée.").getResponse().getEntity());
    }

    @Test
    void unCodeDErreurOuUneValeurInconnueGardentLeFormatDuContrat() {
        assertEnvelope(message -> HttpError.restricted(HttpError.ACCOUNT_RESTRICTED, message), 403, "ACCOUNT_RESTRICTED");
        assertEnvelope(message -> HttpError.restricted(null, message), 403, "ACCOUNT_RESTRICTED");
        assertEnvelope(message -> HttpError.restricted("état inconnu !", message), 403, "ACCOUNT_RESTRICTED");
        assertEnvelope(message -> HttpError.restricted("", message), 403, "ACCOUNT_RESTRICTED");
    }
}
