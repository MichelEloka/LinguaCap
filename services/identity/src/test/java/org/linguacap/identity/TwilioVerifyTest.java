package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.linguacap.identity.TwilioVerify.Checked;
import org.linguacap.identity.TwilioVerify.Sent;

/**
 * Appels à Twilio Verify (EVO-096) : lecture de ses réponses (corps tels que Twilio les renvoie), requêtes envoyées à
 * un faux Twilio local (formulaire, authentification Basic, langue du SMS), sommeil sans configuration, et journal qui
 * ne porte jamais ni le numéro ni le code. Aucun appel ne sort de la machine.
 */
class TwilioVerifyTest {
    private static final String PHONE = "+33612345678";
    private static final String CODE = "482913";
    private static final String ACCOUNT_SID = "ACtest00000000000000000000000000";
    private static final String AUTH_TOKEN = "jeton-de-test";
    private static final String SERVICE_SID = "VAtest00000000000000000000000000";

    /** Réponses de Twilio Verify, d'après sa documentation. */
    private static final String PENDING = """
            {"sid":"VE00000000000000000000000000000000","service_sid":"VAtest00000000000000000000000000",
             "to":"+33612345678","channel":"sms","status":"pending","valid":false,"lookup":{},"amount":null,
             "send_code_attempts":[{"attempt_sid":"VL0","channel":"sms","time":"2026-12-22T10:00:00.000Z"}]}
            """;
    private static final String APPROVED = """
            {"sid":"VE00000000000000000000000000000000","to":"+33612345678","channel":"sms","status":"approved","valid":true}
            """;

    private static String error(int code, int status) {
        return "{\"code\":" + code + ",\"message\":\"Invalid parameter `To`: +33612345678\",\"more_info\":"
                + "\"https://www.twilio.com/docs/errors/" + code + "\",\"status\":" + status + "}";
    }

    private final List<String> paths = new ArrayList<>();
    private final List<String> bodies = new ArrayList<>();
    private final List<String> authorizations = new ArrayList<>();
    private final List<String> contentTypes = new ArrayList<>();
    private int answerStatus = 201;
    private String answerBody = PENDING;
    private HttpServer server;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::answer);
        server.start();
    }

    @AfterEach
    void stop() {
        if (server != null) server.stop(0);
        server = null;
    }

    private void answer(HttpExchange exchange) throws IOException {
        paths.add(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath());
        bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        authorizations.add(exchange.getRequestHeaders().getFirst("Authorization"));
        contentTypes.add(exchange.getRequestHeaders().getFirst("Content-Type"));
        byte[] bytes = answerBody.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(answerStatus, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private TwilioVerify twilio() {
        TwilioVerify twilio = new TwilioVerify();
        twilio.json = new ObjectMapper();
        twilio.accountSid = Optional.of(ACCOUNT_SID);
        twilio.authToken = Optional.of(AUTH_TOKEN);
        twilio.serviceSid = Optional.of(SERVICE_SID);
        twilio.url = "http://127.0.0.1:" + server.getAddress().getPort() + "/";
        return twilio;
    }

    @Test
    void sansLesTroisValeursLaVerificationResteEnSommeil() {
        TwilioVerify twilio = twilio();
        assertTrue(twilio.configured());
        twilio.authToken = Optional.empty();
        assertFalse(twilio.configured());
        twilio.authToken = Optional.of("   ");
        assertFalse(twilio.configured());
        twilio.authToken = Optional.of(AUTH_TOKEN);
        twilio.accountSid = Optional.of("");
        assertFalse(twilio.configured());
        twilio.accountSid = Optional.of(ACCOUNT_SID);
        twilio.serviceSid = Optional.empty();
        assertFalse(twilio.configured());
        // En sommeil : rien n'est appelé.
        assertEquals(Sent.UNAVAILABLE, twilio.send(PHONE, "fr"));
        assertEquals(Checked.UNAVAILABLE, twilio.check(PHONE, CODE));
        assertTrue(paths.isEmpty());
        // Composant construit sans configuration : en sommeil aussi.
        assertFalse(new TwilioVerify().configured());
    }

    @Test
    void lEnvoiDuCodeSeLitDansLaReponseDeTwilio() {
        TwilioVerify twilio = twilio();
        assertEquals(Sent.SENT, twilio.sendOutcome(201, PENDING));
        assertEquals(Sent.SENT, twilio.sendOutcome(200, PENDING));
        // Numéro que Twilio refuse : paramètre invalide, numéro invalide, pas un mobile, ligne fixe.
        for (int code : new int[] {60200, 60033, 21211, 21614, 60205}) {
            assertEquals(Sent.INVALID_NUMBER, twilio.sendOutcome(400, error(code, 400)), "code " + code);
        }
        assertEquals(Sent.INVALID_NUMBER, twilio.sendOutcome(403, error(60205, 403)), "ligne fixe refusée en 403");
        // Trop d'envois pour ce numéro.
        assertEquals(Sent.RATE_LIMITED, twilio.sendOutcome(429, error(60203, 429)));
        assertEquals(Sent.RATE_LIMITED, twilio.sendOutcome(429, error(20429, 429)));
        assertEquals(Sent.RATE_LIMITED, twilio.sendOutcome(400, error(60203, 400)));
        // Tout le reste : authentification, permission, service introuvable, panne, réponse illisible.
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(401, error(20003, 401)));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(403, error(60605, 403)));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(404, error(20404, 404)));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(400, error(60212, 400)));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(401, error(60200, 401)));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(500, "<html>Internal Server Error</html>"));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(503, ""));
        assertEquals(Sent.UNAVAILABLE, twilio.sendOutcome(400, null));
    }

    @Test
    void lEssaiDuCodeSeLitDansLaReponseDeTwilio() {
        TwilioVerify twilio = twilio();
        assertEquals(Checked.APPROVED, twilio.checkOutcome(200, APPROVED));
        // Code incorrect : la vérification reste « pending », le code reste valable.
        assertEquals(Checked.REFUSED, twilio.checkOutcome(200, PENDING));
        // Code expiré, déjà utilisé ou jamais demandé : la vérification n'existe plus.
        assertEquals(Checked.EXPIRED, twilio.checkOutcome(404, error(20404, 404)));
        assertEquals(Checked.EXPIRED, twilio.checkOutcome(404, ""));
        assertEquals(Checked.EXPIRED, twilio.checkOutcome(200, "{\"status\":\"expired\",\"valid\":false}"));
        assertEquals(Checked.EXPIRED, twilio.checkOutcome(200, "{\"status\":\"canceled\",\"valid\":false}"));
        // Trop d'essais pour ce code.
        assertEquals(Checked.RATE_LIMITED, twilio.checkOutcome(429, error(60202, 429)));
        assertEquals(Checked.RATE_LIMITED, twilio.checkOutcome(429, ""));
        assertEquals(Checked.RATE_LIMITED, twilio.checkOutcome(200, "{\"status\":\"max_attempts_reached\",\"valid\":false}"));
        // Tout le reste.
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(401, error(20003, 401)));
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(403, error(60605, 403)));
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(400, error(60200, 400)));
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(500, "{\"status\":\"approved\"}"));
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(200, "{\"valid\":true}"));
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(200, "pas du JSON"));
        assertEquals(Checked.UNAVAILABLE, twilio.checkOutcome(200, null));
    }

    @Test
    void lEnvoiPartEnFormulaireAvecLeCompteTwilioEtLaLangue() {
        TwilioVerify twilio = twilio();
        assertEquals(Sent.SENT, twilio.send(PHONE, "fr"));
        assertEquals(Sent.SENT, twilio.send(PHONE, "en"));
        assertEquals(Sent.SENT, twilio.send(PHONE, null));
        String path = "POST /v2/Services/" + SERVICE_SID + "/Verifications";
        assertEquals(List.of(path, path, path), paths);
        assertEquals(List.of("To=%2B33612345678&Channel=sms&Locale=fr", "To=%2B33612345678&Channel=sms&Locale=en",
                "To=%2B33612345678&Channel=sms&Locale=fr"), bodies);
        String basic = "Basic " + Base64.getEncoder().encodeToString((ACCOUNT_SID + ":" + AUTH_TOKEN).getBytes(StandardCharsets.UTF_8));
        assertEquals(List.of(basic, basic, basic), authorizations);
        assertEquals("application/x-www-form-urlencoded", contentTypes.get(0));
    }

    @Test
    void lEssaiEnvoieLeNumeroEtLeCodeDansLeCorpsSeulement() {
        TwilioVerify twilio = twilio();
        answerStatus = 200;
        answerBody = APPROVED;
        assertEquals(Checked.APPROVED, twilio.check(PHONE, CODE));
        answerBody = PENDING;
        assertEquals(Checked.REFUSED, twilio.check(PHONE, "000000"));
        assertEquals(List.of("POST /v2/Services/" + SERVICE_SID + "/VerificationCheck",
                "POST /v2/Services/" + SERVICE_SID + "/VerificationCheck"), paths);
        assertEquals(List.of("To=%2B33612345678&Code=482913", "To=%2B33612345678&Code=000000"), bodies);
        assertTrue(paths.stream().noneMatch(path -> path.contains("33612345678") || path.contains(CODE)));
    }

    @Test
    void lesRefusEtLesPannesDeTwilioDonnentUneIssueSansException() {
        TwilioVerify twilio = twilio();
        answerStatus = 400;
        answerBody = error(60200, 400);
        assertEquals(Sent.INVALID_NUMBER, twilio.send(PHONE, "fr"));
        answerStatus = 429;
        answerBody = error(60203, 429);
        assertEquals(Sent.RATE_LIMITED, twilio.send(PHONE, "fr"));
        answerStatus = 401;
        answerBody = error(20003, 401);
        assertEquals(Sent.UNAVAILABLE, twilio.send(PHONE, "fr"));
        assertEquals(Checked.UNAVAILABLE, twilio.check(PHONE, CODE));
        answerStatus = 404;
        answerBody = error(20404, 404);
        assertEquals(Checked.EXPIRED, twilio.check(PHONE, CODE));
        answerStatus = 429;
        answerBody = error(60202, 429);
        assertEquals(Checked.RATE_LIMITED, twilio.check(PHONE, CODE));
        // Twilio injoignable (plus rien n'écoute) ou adresse mal configurée : indisponible, jamais d'exception.
        stop();
        assertEquals(Sent.UNAVAILABLE, twilio.send(PHONE, "fr"));
        assertEquals(Checked.UNAVAILABLE, twilio.check(PHONE, CODE));
        twilio.url = "adresse sans schéma";
        assertEquals(Sent.UNAVAILABLE, twilio.send(PHONE, "fr"));
    }

    @Test
    void leJournalNePorteNiLeNumeroNiLeCode() {
        List<String> lines = new ArrayList<>();
        Handler capture = new Handler() {
            @Override public void publish(LogRecord record) {
                lines.add(record.getMessage() + " " + Arrays.toString(record.getParameters()));
            }
            @Override public void flush() { }
            @Override public void close() { }
        };
        Logger logger = Logger.getLogger(TwilioVerify.class.getName());
        logger.addHandler(capture);
        try {
            TwilioVerify twilio = twilio();
            answerStatus = 400;
            answerBody = error(60200, 400);
            twilio.send(PHONE, "fr");
            answerStatus = 404;
            answerBody = error(20404, 404);
            twilio.check(PHONE, CODE);
            stop();
            twilio.send(PHONE, "fr");
            twilio.check(PHONE, CODE);
        } finally {
            logger.removeHandler(capture);
        }
        assertFalse(lines.isEmpty(), "Les refus et les pannes de Twilio sont journalisés.");
        assertTrue(lines.stream().anyMatch(line -> line.contains("60200")), "Le code d'erreur de Twilio est journalisé : " + lines);
        for (String line : lines) {
            assertFalse(line.contains("33612345678"), line);
            assertFalse(line.contains(CODE), line);
            assertFalse(line.contains(AUTH_TOKEN), line);
        }
    }
}
