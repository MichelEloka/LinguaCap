package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import jakarta.ws.rs.WebApplicationException;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Liens d'activation : avec Resend, Supabase prépare le lien sans l'envoyer (generate_link, hors de sa limite horaire
 * d'e-mails) et Resend l'achemine ; sans Resend, ou s'il refuse, Supabase Auth envoie lui-même ; sa limite d'envoi
 * donne un message exact. Un faux Supabase local répond aux appels d'administration.
 */
class SupabaseInvitesTest {
    private static final String SITE = "https://app.example.org/activer-compte";
    private final ObjectMapper json = new ObjectMapper();
    private final List<JsonNode> calls = new ArrayList<>();
    private final List<String> paths = new ArrayList<>();
    private Set<String> confirmed = Set.of();
    private boolean rateLimited;
    private boolean generateLinkBroken;
    private HttpServer server;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/auth/v1/", this::answer);
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private void answer(HttpExchange exchange) throws IOException {
        JsonNode body = json.readTree(exchange.getRequestBody().readAllBytes());
        String path = exchange.getRequestURI().getPath();
        paths.add(path + (exchange.getRequestURI().getQuery() == null ? "" : "?" + exchange.getRequestURI().getQuery()));
        calls.add(body);
        String email = body.path("email").asText();
        int status = 200;
        String reply;
        if (path.endsWith("/admin/generate_link") && generateLinkBroken) {
            status = 500;
            reply = "{\"code\":500,\"error_code\":\"unexpected_failure\"}";
        } else if (path.endsWith("/admin/generate_link")) {
            String type = body.path("type").asText();
            if ("invite".equals(type) && confirmed.contains(email)) {
                status = 422;
                reply = "{\"code\":422,\"error_code\":\"email_exists\",\"msg\":\"exists\"}";
            } else {
                reply = "{\"id\":\"" + UUID.randomUUID() + "\",\"email\":\"" + email + "\",\"action_link\":"
                        + "\"https://projet.supabase.co/auth/v1/verify?token=abc&type=" + type + "\","
                        + "\"verification_type\":\"" + type + "\"}";
            }
        } else if (rateLimited) {
            status = 429;
            reply = "{\"code\":429,\"error_code\":\"over_email_send_rate_limit\",\"msg\":\"Email rate limit exceeded\"}";
        } else {
            reply = "{\"id\":\"" + UUID.randomUUID() + "\"}";
        }
        byte[] bytes = reply.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    static final class FakeMailer extends Mailer {
        boolean configured = true;
        boolean accept = true;
        final List<Kind> kinds = new ArrayList<>();
        final List<Map<String, String>> params = new ArrayList<>();

        @Override boolean ready() { return configured; }

        @Override boolean sendLink(Kind kind, String email, Map<String, String> values) {
            kinds.add(kind);
            params.add(values);
            return accept;
        }
    }

    private SupabaseInvites invites(FakeMailer mailer) {
        SupabaseInvites invites = new SupabaseInvites();
        invites.json = json;
        invites.mailer = mailer;
        invites.supabaseUrl = Optional.of("http://127.0.0.1:" + server.getAddress().getPort());
        invites.adminKey = Optional.of("sb_secret_test");
        invites.siteUrl = Optional.of(SITE);
        return invites;
    }

    @Test
    void lInvitationPasseParResendSansEnvoiDeSupabase() {
        FakeMailer mailer = new FakeMailer();
        UUID userId = invites(mailer).send("lea@example.org", "Léa Durand", null);

        assertTrue(userId != null);
        assertEquals(List.of("/auth/v1/admin/generate_link"), paths, "aucun appel à /invite : pas d'e-mail Supabase");
        assertEquals("invite", calls.get(0).path("type").asText());
        assertEquals(SITE, calls.get(0).path("redirect_to").asText());
        assertEquals("Léa Durand", calls.get(0).path("data").path("display_name").asText());
        assertEquals(List.of(Mailer.Kind.INVITATION), mailer.kinds);
        assertEquals("https://projet.supabase.co/auth/v1/verify?token=abc&type=invite", mailer.params.get(0).get("link"));
        assertEquals("Léa Durand", mailer.params.get(0).get("name"));
    }

    @Test
    void plusieursInvitationsDeSuiteNeDependentPasDeLaLimiteSupabase() {
        FakeMailer mailer = new FakeMailer();
        rateLimited = true; // la limite d'e-mails de Supabase est atteinte : generate_link n'y est pas soumis
        SupabaseInvites invites = invites(mailer);
        for (int index = 0; index < 5; index++) invites.send("eleve" + index + "@example.org", "Élève " + index, null);
        assertEquals(5, mailer.kinds.size());
        assertTrue(paths.stream().allMatch(path -> path.endsWith("/admin/generate_link")));
    }

    @Test
    void inscriptionEtSuiveurOntLeurPropreMessage() {
        FakeMailer mailer = new FakeMailer();
        SupabaseInvites invites = invites(mailer);
        invites.sendSignup("camille@example.org", "Camille", null, false);
        invites.sendFollower("parent@example.org", "Maman", null);
        assertEquals(List.of(Mailer.Kind.SIGNUP_CONFIRMATION, Mailer.Kind.FOLLOWER_INVITATION), mailer.kinds);
        assertFalse(mailer.params.get(0).containsKey("name"), "jamais le nom d'une inscription publique (adresse non vérifiée)");
        assertEquals("Maman", mailer.params.get(1).get("name"));
    }

    @Test
    void uneAdresseDejaConfirmeeRecoitUnLienDeMotDePasse() {
        FakeMailer mailer = new FakeMailer();
        confirmed = Set.of("lea@example.org");
        UUID known = UUID.randomUUID();
        assertEquals(known, invites(mailer).send("lea@example.org", "Léa", known));
        assertEquals("recovery", calls.get(1).path("type").asText());
        assertEquals(List.of(Mailer.Kind.PASSWORD_SETUP), mailer.kinds);

        // Compte d'authentification inconnu de LinguaKlar : rien n'est envoyé (aucune énumération des comptes).
        FakeMailer silent = new FakeMailer();
        assertNull(invites(silent).sendSignup("lea@example.org", "Léa", null, true));
        assertTrue(silent.kinds.isEmpty());
        WebApplicationException conflict = assertThrows(WebApplicationException.class,
                () -> invites(new FakeMailer()).send("lea@example.org", "Léa", null));
        assertEquals(409, conflict.getResponse().getStatus());
    }

    @Test
    void siResendRefuseSupabaseEnvoieLuiMeme() {
        FakeMailer mailer = new FakeMailer();
        mailer.accept = false;
        UUID userId = invites(mailer).send("lea@example.org", "Léa", null);
        assertTrue(userId != null);
        assertEquals("/auth/v1/admin/generate_link", paths.get(0));
        assertTrue(paths.get(1).startsWith("/auth/v1/invite?redirect_to="));
    }

    @Test
    void siGenerateLinkEchoueSupabaseEnvoieLuiMeme() {
        FakeMailer mailer = new FakeMailer();
        generateLinkBroken = true;
        assertTrue(invites(mailer).send("lea@example.org", "Léa", null) != null);
        assertTrue(mailer.kinds.isEmpty());
        assertTrue(paths.get(1).startsWith("/auth/v1/invite?redirect_to="));
    }

    @Test
    void sansResendLaLimiteDeSupabaseDonneUnMessageExact() {
        FakeMailer mailer = new FakeMailer();
        mailer.configured = false;
        rateLimited = true;
        WebApplicationException error = assertThrows(WebApplicationException.class,
                () -> invites(mailer).send("lea@example.org", "Léa", null));
        assertEquals(409, error.getResponse().getStatus());
        String message = String.valueOf(error.getResponse().getEntity());
        assertTrue(message.contains("Trop d’e-mails"), message);
        assertFalse(message.contains("à cette adresse"), message);
        assertTrue(mailer.kinds.isEmpty());
        assertEquals(1, paths.size());
    }
}
