package org.linguacap.gateway;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.matchesPattern;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.http.ContentType;
import io.restassured.specification.RequestSpecification;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/**
 * Relais de la passerelle vers des services simulés (serveur HTTP du JDK, sans dépendance) : route publique des
 * langues (sans session, mise en cache, rien de l'utilisateur transmis), corps du retour de mission sur grille
 * transmis intact (cours B1 et B2), filtres stricts et jeton de l'utilisateur des routes P2 (échanges, exercices,
 * cartes, profil).
 */
@QuarkusTest
@TestProfile(ForwardingTest.Profile.class)
class ForwardingTest {
    static final String ORIGIN = "secret-de-liaison-de-test";
    static final String INTERNAL = "secret-interne-de-test";
    static final String TOKEN = "jeton-de-session-de-test-0123456789";
    static final String USER_ID = "7d4c0a52-3f0e-4c35-9a59-2a0a1c7e6b10";
    static final String MISSION_ID = "0b6f2f1e-8f61-4f7e-9d0b-1c2d3e4f5a6b";
    static final String WORD_ID = "5c3e1a2b-4d6f-4a8b-9c0d-1e2f3a4b5c6d";
    static final String VERSION_ID = "b1000000-0000-4000-8000-0000000000a1";
    static final String BEFORE = "2026-11-25T09:30:00.000Z";
    static final String LANGUAGES = """
            [{"id":"de","name":"Allemand","nativeName":"Deutsch","position":1,"levels":[
              {"code":"A1","title":"Allemand A1","position":1,"moduleCount":23,"plannedMinutes":2596},
              {"code":"A2","title":"Allemand A2","position":2,"moduleCount":22,"plannedMinutes":2410},
              {"code":"B1","title":"Allemand B1","position":3,"moduleCount":24,"plannedMinutes":3540}]}]
            """;

    /** Services simulés : Supabase Auth, Identités, Catalogue et Évaluations sur une même adresse. */
    static final class Stub {
        static final ObjectMapper JSON = new ObjectMapper();
        static final Map<String, Map<String, String>> HEADERS = new ConcurrentHashMap<>();
        static final Map<String, String> BODIES = new ConcurrentHashMap<>();
        static volatile int catalogueStatus = 200;
        static final HttpServer SERVER = start();

        private static HttpServer start() {
            try {
                // Toutes les adresses locales : Médias est joint par « localhost », les autres services par 127.0.0.1.
                HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
                server.createContext("/", Stub::handle);
                server.start();
                return server;
            } catch (IOException error) {
                throw new UncheckedIOException(error);
            }
        }

        static String base() { return "http://127.0.0.1:" + SERVER.getAddress().getPort(); }

        /**
         * Médias, sur le même serveur simulé mais à une autre adresse : la passerelle reconnaît Médias à son adresse (le
         * jeton de l'utilisateur y part toujours), ce qui permet de vérifier qu'il ne part pas vers les autres services.
         */
        static String mediaBase() { return "http://localhost:" + SERVER.getAddress().getPort(); }

        private static void handle(HttpExchange exchange) throws IOException {
            String path = exchange.getRequestURI().getRawPath();
            String query = exchange.getRequestURI().getRawQuery();
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            Map<String, String> headers = new ConcurrentHashMap<>();
            exchange.getRequestHeaders().forEach((name, values) -> headers.put(name.toLowerCase(), String.join(",", values)));
            if (query != null) headers.put(":query", query);
            headers.put(":method", exchange.getRequestMethod());
            HEADERS.put(path, headers);
            BODIES.put(path, body);
            int status = 404;
            String answer = "{\"code\":\"NOT_FOUND\",\"message\":\"Route simulée inconnue.\"}";
            if (path.equals("/auth/v1/user")) {
                boolean valid = ("Bearer " + TOKEN).equals(headers.get("authorization"));
                status = valid ? 200 : 401;
                answer = valid ? "{\"id\":\"" + USER_ID + "\",\"aud\":\"authenticated\",\"email\":\"prof@example.test\","
                        + "\"email_confirmed_at\":\"2026-11-24T08:00:00Z\"}" : "{\"msg\":\"invalid\"}";
            } else if (path.equals("/v1/me")) {
                status = 200;
                answer = "{\"id\":\"" + USER_ID + "\",\"role\":\"teacher\"}";
            } else if (path.equals("/v1/public/languages")) {
                status = catalogueStatus;
                answer = status == 200 ? LANGUAGES : "{\"code\":\"UNAVAILABLE\",\"message\":\"Catalogue indisponible.\"}";
            } else if (path.equals("/v1/assessments/missions/" + MISSION_ID + "/review")) {
                status = 200;
                answer = "{\"id\":\"" + MISSION_ID + "\",\"received\":" + body + "}";
            } else if (path.equals("/v1/films") || path.equals("/v1/learning/cine")) {
                status = 200;
                answer = "[]";
            } else if (path.equals("/v1/learning/words/" + WORD_ID)) {
                status = 200;
                answer = "{\"id\":\"" + WORD_ID + "\",\"method\":\"" + exchange.getRequestMethod() + "\",\"received\":"
                        + (body.isEmpty() ? "null" : body) + "}";
            } else if (path.matches("/v1/(messages|questions|notifications|me/profile|admin/users|media/profile-photo"
                    + "|learning/(practice|cards)|tracks).*")) {
                status = 200;
                answer = "{\"method\":\"" + exchange.getRequestMethod() + "\"}";
            }
            byte[] bytes = answer.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        }
    }

    public static class Profile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            String base = Stub.base();
            return Map.ofEntries(
                    Map.entry("lingua.origin-secret", ORIGIN), Map.entry("lingua.internal-secret", INTERNAL),
                    Map.entry("lingua.supabase.url", base), Map.entry("lingua.supabase.publishable-key", "cle-publique-de-test"),
                    Map.entry("lingua.services.identity", base), Map.entry("lingua.services.catalogue", base),
                    Map.entry("lingua.services.media", Stub.mediaBase()), Map.entry("lingua.services.learning", base),
                    Map.entry("lingua.services.assessment", base), Map.entry("lingua.services.tracking", base),
                    Map.entry("quarkus.http.test-port", "0"));
        }
    }

    @AfterEach
    void reset() {
        Stub.catalogueStatus = 200;
        Stub.HEADERS.clear();
        Stub.BODIES.clear();
    }

    @Test
    void lesLanguesPubliquesSeLisentSansSessionEtSeMettentEnCache() throws IOException {
        String body = given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON)
                .when().get("/api/v1/public/languages")
                .then().statusCode(200).contentType(ContentType.JSON)
                .header("Cache-Control", "public, max-age=300")
                .header("X-Request-Id", matchesPattern("^[0-9a-f-]{36}$"))
                .body("size()", equalTo(1))
                .extract().asString();
        assertEquals(Stub.JSON.readTree(LANGUAGES), Stub.JSON.readTree(body), "La réponse du catalogue est relayée telle quelle.");

        Map<String, String> sent = Stub.HEADERS.get("/v1/public/languages");
        assertEquals(INTERNAL, sent.get("x-linguacap-internal"), "Le secret interne accompagne l'appel au catalogue.");
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "Acteur anonyme.");
        assertNull(sent.get("authorization"), "Aucun jeton d'utilisateur ne part vers le catalogue.");
        assertNull(sent.get("x-linguacap-actor-email"), "Aucune adresse ne part vers le catalogue.");
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"), "La route publique ne vérifie aucune session.");
        assertFalse(Stub.HEADERS.containsKey("/v1/me"), "La route publique ne lit aucun profil.");
    }

    @Test
    void uneSessionPresenteNEstNiVerifieeNiTransmise() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/public/languages")
                .then().statusCode(200).header("Cache-Control", "public, max-age=300");
        assertNull(Stub.HEADERS.get("/v1/public/languages").get("authorization"));
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"));
    }

    @Test
    void laRoutePubliqueExigeLeSecretDuProxyEtRefuseLesParametres() {
        given().accept(ContentType.JSON).when().get("/api/v1/public/languages")
                .then().statusCode(403).body("code", equalTo("FORBIDDEN")).header("Cache-Control", "no-store");
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON)
                .when().get("/api/v1/public/languages?level=B1")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT")).header("Cache-Control", "no-store");
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1/public/languages")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertFalse(Stub.HEADERS.containsKey("/v1/public/languages"), "Aucun appel au catalogue pour une requête refusée.");
    }

    @Test
    void uneErreurDuCatalogueNEstPasMiseEnCache() {
        Stub.catalogueStatus = 503;
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON)
                .when().get("/api/v1/public/languages")
                .then().statusCode(503).header("Cache-Control", "no-store").body("code", equalTo("UNAVAILABLE"));
    }

    @Test
    void lesFiltresDesFilmsSontRelayesEtLesAutresRefuses() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/films?languageId=de&level=A1")
                .then().statusCode(200).header("Cache-Control", "no-store");
        assertEquals(Set.of("languageId=de", "level=A1"), Set.of(Stub.HEADERS.get("/v1/films").get(":query").split("&")));
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/learning/cine?level=B1&learnerId=" + USER_ID)
                .then().statusCode(200);
        assertEquals(Set.of("level=B1", "learnerId=" + USER_ID),
                Set.of(Stub.HEADERS.get("/v1/learning/cine").get(":query").split("&")));
        Stub.HEADERS.clear();
        for (String refused : new String[] {"/api/v1/films?learnerId=" + USER_ID, "/api/v1/films?level=a1",
                "/api/v1/films?languageId=de&languageId=en", "/api/v1/learning/cine?languageId=de",
                "/api/v1/learning/words?level=A1"}) {
            given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                    .when().get(refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        }
        assertFalse(Stub.HEADERS.containsKey("/v1/films"), "aucun relais d'un filtre refusé");
    }

    @Test
    void leCarnetDeMotsSeModifieEnPatchEtSeVideEnDelete() throws IOException {
        String path = "/v1/learning/words/" + WORD_ID;
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN)
                .contentType(ContentType.JSON).accept(ContentType.JSON).body("{\"note\":\"la gare\"}")
                .when().patch("/api/v1/learning/words/" + WORD_ID)
                .then().statusCode(200).body("method", equalTo("PATCH")).body("received.note", equalTo("la gare"));
        assertEquals(USER_ID, Stub.HEADERS.get(path).get("x-linguacap-actor"));
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().delete("/api/v1/learning/words/" + WORD_ID)
                .then().statusCode(200).body("method", equalTo("DELETE"));
        assertEquals("", Stub.BODIES.get(path), "une suppression part sans corps");
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN)
                .contentType(ContentType.JSON).body("[]")
                .when().patch("/api/v1/learning/words/" + WORD_ID)
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().delete("/api/v1/learning/film-recommendations/" + WORD_ID)
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
    }

    static RequestSpecification authorized() {
        return given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON);
    }

    /** Aucune route de service n'a été appelée, hormis la vérification de la session et du profil. */
    static void nothingRelayed(String what) {
        assertTrue(Stub.HEADERS.keySet().stream().allMatch(path -> path.equals("/auth/v1/user") || path.equals("/v1/me")),
                "aucun relais : " + what + " " + Stub.HEADERS.keySet());
    }

    @Test
    void lesFiltresDesRoutesP2SontRelayesTelsQuels() {
        Map<String, String> relayed = Map.of(
                "/questions?trackVersionId=" + VERSION_ID + "&activityId=hallo-lektion&learnerId=" + USER_ID, "/v1/questions",
                "/questions?status=open&learnerId=" + USER_ID, "/v1/questions",
                "/notifications?before=" + BEFORE + "&limit=30", "/v1/notifications",
                "/messages/threads/" + USER_ID + "/team?before=" + BEFORE + "&limit=50", "/v1/messages/threads/" + USER_ID + "/team",
                "/messages/threads?learnerId=" + USER_ID, "/v1/messages/threads",
                "/learning/practice?level=B1&learnerId=" + USER_ID, "/v1/learning/practice",
                "/learning/cards?context=session&sessionId=" + MISSION_ID + "&limit=15", "/v1/learning/cards",
                "/learning/cards/summary?learnerId=" + USER_ID, "/v1/learning/cards/summary",
                "/learning/practice-recommendations?learnerId=" + USER_ID, "/v1/learning/practice-recommendations",
                "/tracks?kind=practice", "/v1/tracks");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200).header("Cache-Control", "no-store");
            Set<String> expected = Set.of(url.substring(url.indexOf('?') + 1).split("&"));
            assertEquals(expected, Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
            assertEquals(USER_ID, Stub.HEADERS.get(path).get("x-linguacap-actor"), url);
        });
    }

    @Test
    void lesFiltresInconnusOuMalFormesDesRoutesP2SontRefuses() {
        for (String refused : new String[] {
                "/notifications?before=2026-11-25T09:30:00%2B01:00", "/notifications?before=2026-11-25", "/notifications?limit=0",
                "/notifications?limit=51", "/notifications?before=" + BEFORE + "&before=" + BEFORE, "/notifications/summary?limit=5",
                "/questions?status=pending", "/questions?activityId=Hallo", "/questions?learnerId=abc", "/questions?level=A1",
                "/messages/threads/" + USER_ID + "/teacher?learnerId=" + USER_ID, "/messages/threads?status=open",
                "/learning/cards?context=all", "/learning/cards?sessionId=abc", "/learning/practice?level=b1",
                "/learning/cards/summary?level=A1", "/learning/cards/settings?learnerId=" + USER_ID,
                "/tracks?kind=exam", "/tracks?kind=practice&kind=course", "/tracks?learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT")).header("Cache-Control", "no-store");
            nothingRelayed(refused);
        }
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/notifications/read?all=true")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        nothingRelayed("paramètre d'une écriture");
    }

    @Test
    void leJetonDeLUtilisateurNeSuitQueLesRoutesP2QuiEnOntBesoin() {
        String photo = "/v1/admin/users/" + USER_ID + "/photo";
        authorized().contentType(ContentType.JSON).body("{\"displayName\":\"Marie Weber\"}")
                .when().put("/api/v1/me/profile").then().statusCode(200).body("method", equalTo("PUT"));
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/me/profile").get("authorization"), "profil : photo vérifiée chez Médias");
        authorized().when().delete("/api/v1/admin/users/" + USER_ID + "/photo").then().statusCode(200).body("method", equalTo("DELETE"));
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get(photo).get("authorization"), "retrait d'une photo par l'administration");
        assertEquals("", Stub.BODIES.get(photo), "une suppression part sans corps");
        authorized().when().get("/api/v1/learning/cards?context=deck").then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/learning/cards").get("authorization"), "cartes : sons segmentés signés");
        // La carte renvoyée après une note, une suspension ou une réactivation porte aussi l'adresse signée de son son.
        authorized().contentType(ContentType.JSON).body("{\"grade\":\"good\"}")
                .when().post("/api/v1/learning/cards/" + WORD_ID + "/review").then().statusCode(200).body("method", equalTo("POST"));
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/cards/" + WORD_ID + "/suspend").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/cards/" + WORD_ID + "/unsuspend").then().statusCode(200);
        for (String action : new String[] {"review", "suspend", "unsuspend"}) {
            String path = "/v1/learning/cards/" + WORD_ID + "/" + action;
            assertEquals("Bearer " + TOKEN, Stub.HEADERS.get(path).get("authorization"), "carte notée ou mise de côté : " + action);
        }
        authorized().contentType(ContentType.JSON).body("{\"mimeType\":\"image/jpeg\",\"size\":20480}")
                .when().post("/api/v1/media/profile-photo").then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/media/profile-photo").get("authorization"), "Médias : politiques Storage");

        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/messages/threads").then().statusCode(200);
        authorized().when().get("/api/v1/notifications/summary").then().statusCode(200);
        authorized().when().get("/api/v1/learning/practice").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/questions").then().statusCode(200);
        authorized().when().get("/api/v1/learning/cards/summary").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"newPerDay\":10,\"maxReviews\":80,\"facets\":[\"meaning\"]}")
                .when().put("/api/v1/learning/cards/settings").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"muted\":[]}").when().put("/api/v1/notifications/settings").then().statusCode(200);
        for (String path : new String[] {"/v1/messages/threads", "/v1/notifications/summary", "/v1/learning/practice", "/v1/questions",
                "/v1/learning/cards/summary", "/v1/learning/cards/settings", "/v1/notifications/settings"}) {
            assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
            assertEquals(USER_ID, Stub.HEADERS.get(path).get("x-linguacap-actor"), path);
        }
    }

    @Test
    void laPhotoDeProfilNEstPasUneRessourceDuCatalogueDesMedias() {
        authorized().when().get("/api/v1/media/profile-photo").then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        authorized().contentType(ContentType.JSON).body("{}").when().put("/api/v1/media/profile-photo")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        authorized().when().delete("/api/v1/admin/users/" + USER_ID).then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        nothingRelayed("photo de profil hors de ses routes");
    }

    @Test
    void leRetourSurGrilleEstTransmisIntactAuxEvaluations() throws IOException {
        String review = """
                {"decision":"validated","comment":"Points forts : registre juste.","points":
                  {"aufgabe":5,"kohaerenz":4,"wortschatz":3,"strukturen":4}}
                """;
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN)
                .contentType(ContentType.JSON).accept(ContentType.JSON).body(review)
                .when().post("/api/v1/assessments/missions/" + MISSION_ID + "/review")
                .then().statusCode(200).header("Cache-Control", "no-store")
                .body("received.points.aufgabe", equalTo(5));
        String path = "/v1/assessments/missions/" + MISSION_ID + "/review";
        JsonNode forwarded = Stub.JSON.readTree(Stub.BODIES.get(path));
        assertEquals(Stub.JSON.readTree(review), forwarded, "Décision, commentaire et points arrivent tels quels.");
        Map<String, String> sent = Stub.HEADERS.get(path);
        assertEquals(USER_ID, sent.get("x-linguacap-actor"));
        assertEquals("Bearer " + TOKEN, sent.get("authorization"), "Les missions reçoivent le jeton (enregistrements privés).");
        assertTrue(Stub.HEADERS.containsKey("/v1/me"), "Le profil est vérifié avant le relais.");
    }
}
