package org.linguacap.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import jakarta.ws.rs.WebApplicationException;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Sessions retenues par la passerelle : une minute sans revérification, reconnues jusqu'à l'expiration du jeton quand
 * Supabase Auth ne répond pas, oubliées dès qu'il les refuse.
 */
class SupabaseAuthTest {
    static final String USER_ID = "7d4c0a52-3f0e-4c35-9a59-2a0a1c7e6b10";
    static final Instant START = Instant.parse("2026-12-12T09:00:00Z");

    HttpServer server;
    final AtomicInteger calls = new AtomicInteger();
    volatile int status = 200;
    volatile String email = "eleve@example.test";
    final MutableClock clock = new MutableClock();
    SupabaseAuth auth;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/auth/v1/user", exchange -> {
            calls.incrementAndGet();
            byte[] body = (status == 200
                    ? "{\"id\":\"" + USER_ID + "\",\"aud\":\"authenticated\",\"email\":\"" + email + "\","
                    + "\"email_confirmed_at\":\"2026-11-24T08:00:00Z\"}"
                    : "{\"msg\":\"refus\"}").getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        auth = new SupabaseAuth();
        auth.json = new ObjectMapper();
        auth.url = Optional.of("http://127.0.0.1:" + server.getAddress().getPort());
        auth.key = Optional.of("cle-publique-de-test");
        auth.cloudRun = false;
        auth.clock = clock;
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    /** Jeton au format JWT expirant à l'instant donné (seul le claim exp est lu par la passerelle). */
    static String token(Instant expiresAt) {
        Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        return encoder.encodeToString("{\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8)) + "."
                + encoder.encodeToString(("{\"sub\":\"" + USER_ID + "\",\"exp\":" + expiresAt.getEpochSecond() + "}")
                        .getBytes(StandardCharsets.UTF_8)) + ".signature-de-test";
    }

    @Test
    void uneSessionVerifieeNEstPasRevérifiéePendantUneMinute() {
        String bearer = "Bearer " + token(START.plus(Duration.ofHours(1)));
        assertEquals(UUID.fromString(USER_ID), auth.verify(bearer).id());
        clock.advance(Duration.ofSeconds(30));
        auth.verify(bearer);
        auth.verify(bearer);
        assertEquals(1, calls.get(), "une seule vérification dans la minute");

        clock.advance(Duration.ofSeconds(31));
        auth.verify(bearer);
        assertEquals(2, calls.get(), "revérifiée après une minute");
    }

    @Test
    void supabaseIndisponibleUneSessionDejaVerifieeResteReconnueJusquALExpirationDuJeton() {
        String bearer = "Bearer " + token(START.plus(Duration.ofMinutes(10)));
        auth.verify(bearer);
        status = 503;
        clock.advance(Duration.ofMinutes(5));
        assertEquals(UUID.fromString(USER_ID), auth.verify(bearer).id());
        assertEquals(3, calls.get(), "une vérification, puis deux essais pendant la panne");
        clock.advance(Duration.ofSeconds(30));
        auth.verify(bearer);
        assertEquals(3, calls.get(), "pas de nouvel essai pendant la minute qui suit");

        clock.advance(Duration.ofMinutes(6));
        WebApplicationException expired = assertThrows(WebApplicationException.class, () -> auth.verify(bearer));
        assertEquals(503, expired.getResponse().getStatus(), "jeton expiré : plus de repli");
    }

    @Test
    void uneSessionInconnueEchoueQuandSupabaseEstIndisponibleApresUneSecondeTentative() {
        status = 500;
        WebApplicationException failure = assertThrows(WebApplicationException.class,
                () -> auth.verify("Bearer " + token(START.plus(Duration.ofHours(1)))));
        assertEquals(503, failure.getResponse().getStatus());
        assertEquals(2, calls.get(), "une seconde tentative après une réponse 5xx");
    }

    @Test
    void uneSessionRefuseeEstOublieeAussitot() {
        String bearer = "Bearer " + token(START.plus(Duration.ofHours(1)));
        auth.verify(bearer);
        clock.advance(Duration.ofSeconds(61));
        status = 401;
        assertEquals(401, assertThrows(WebApplicationException.class, () -> auth.verify(bearer)).getResponse().getStatus());
        status = 503;
        assertEquals(503, assertThrows(WebApplicationException.class, () -> auth.verify(bearer)).getResponse().getStatus(),
                "une session refusée n'a plus de repli");
    }

    @Test
    void laRetenueNeDepassePasLExpirationDuJeton() {
        String bearer = "Bearer " + token(START.plus(Duration.ofSeconds(20)));
        auth.verify(bearer);
        clock.advance(Duration.ofSeconds(21));
        auth.verify(bearer);
        assertEquals(2, calls.get(), "un jeton expiré est revérifié même avant la minute");
    }

    @Test
    void unJetonOpaqueEstRetenuUneMinuteAuPlus() {
        String bearer = "Bearer jeton-opaque-sans-claims-0123456789";
        auth.verify(bearer);
        status = 503;
        clock.advance(Duration.ofSeconds(30));
        auth.verify(bearer);
        clock.advance(Duration.ofSeconds(31));
        assertEquals(503, assertThrows(WebApplicationException.class, () -> auth.verify(bearer)).getResponse().getStatus());
    }

    @Test
    void uneVerificationFraicheInterrogeToujoursSupabaseEtRetientLaNouvelleAdresse() {
        String bearer = "Bearer " + token(START.plus(Duration.ofHours(1)));
        assertEquals("eleve@example.test", auth.verify(bearer).email());
        email = "nouvelle@example.test";
        assertEquals("eleve@example.test", auth.verify(bearer).email(), "lecture ordinaire : session retenue");
        assertEquals("nouvelle@example.test", auth.verify(bearer, true).email(), "profil : adresse relue chez Supabase");
        assertEquals("nouvelle@example.test", auth.verify(bearer).email(), "la session retenue suit la nouvelle adresse");
        assertEquals(2, calls.get());
        status = 503;
        assertEquals("nouvelle@example.test", auth.verify(bearer, true).email(), "Supabase indisponible : repli");
    }

    @Test
    void uneEnTeteMalFormeeEstRefuseeSansAppelerSupabase() {
        assertEquals(401, assertThrows(WebApplicationException.class, () -> auth.verify("Basic abc")).getResponse().getStatus());
        assertEquals(0, calls.get());
    }

    static final class MutableClock extends Clock {
        private Instant now = START;

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
