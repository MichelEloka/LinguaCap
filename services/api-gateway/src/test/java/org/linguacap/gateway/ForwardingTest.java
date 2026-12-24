package org.linguacap.gateway;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.emptyOrNullString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/**
 * Relais de la passerelle vers des services simulés (serveur HTTP du JDK, sans dépendance) : route publique des
 * langues (sans session, mise en cache, rien de l'utilisateur transmis), corps du retour de mission sur grille
 * transmis intact (cours B1 et B2), filtres stricts et jeton de l'utilisateur des routes P2 (échanges, exercices,
 * cartes, profil), de la vague 3 et de la vague 4 (examens blancs, suiveurs et canal follower, annuaire).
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
    static final String RESOURCE_ID = "3e2d1c0b-9a8f-4e7d-8c6b-5a4f3e2d1c0b";
    static final String SCHOOL_ID = "5d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
    /** Profil d'Identités avec l'état d'accès donné (fragment JSON de la clé `access`, ou rien). */
    static String profile(String access) {
        return "{\"id\":\"" + USER_ID + "\",\"role\":\"learner\"" + (access == null ? "" : ",\"access\":" + access) + "}";
    }
    static final String OPEN_PROFILE = profile("{\"state\":\"open\"}");
    /** Routes permises à un compte restreint (§2.1 du plan de la vague 3), telles que le contrat les déclare. */
    static final Set<String> PERMITTED = Set.of("GET /me", "GET /me/deletion", "POST /me/deletion", "POST /me/deletion/cancel",
            "GET /me/export", "POST /me/signup/withdraw", "POST /me/reactivation", "GET /me/invitation");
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
        /** Profil renvoyé par Identités à `/v1/me` (état d'accès de la vague 3 compris). */
        static volatile String me = OPEN_PROFILE;
        /** Statut de la réponse de /v1/me (403 : session sans compte LinguaKlar, ou compte refusé). */
        static volatile int meStatus = 200;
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
                status = meStatus;
                answer = me;
            } else if (path.equals("/v1/public/signup")) {
                status = 202;
                answer = "{\"message\":\"Demande reçue.\",\"received\":" + body + "}";
            } else if (path.equals("/v1/public/ads")) {
                status = 200;
                answer = "{\"placements\":[\"fiches\"]}";
            } else if (path.equals("/v1/public/signup-settings")) {
                status = 200;
                answer = "{\"learner\":true,\"teacher\":false,\"immediateAccess\":true}";
            } else if (path.equals("/v1/public/schools")) {
                status = 200;
                answer = "[{\"id\":\"" + SCHOOL_ID + "\",\"name\":\"École Goethe\",\"description\":\"\",\"teacherCount\":2,"
                        + "\"learnerCount\":9}]";
            } else if (path.startsWith("/v1/public/schools/code/")) {
                status = path.endsWith("/K7M2Q9XA") ? 200 : 404;
                answer = status == 200 ? "{\"id\":\"" + SCHOOL_ID + "\",\"name\":\"École Goethe\"}"
                        : "{\"code\":\"NOT_FOUND\",\"message\":\"Code inconnu.\"}";
            } else if (path.startsWith("/v1/public/certificates/")) {
                status = path.endsWith("/LK-B1-7KQ4-M2XA") ? 200 : 404;
                answer = status == 200 ? "{\"code\":\"LK-B1-7KQ4-M2XA\",\"status\":\"valid\",\"holderName\":\"Léa Martin\"}"
                        : "{\"code\":\"NOT_FOUND\",\"message\":\"Aucun certificat ne porte ce code.\"}";
            } else if (path.equals("/v1/signup/completion")) {
                status = 200;
                answer = "{\"method\":\"" + exchange.getRequestMethod() + "\"}";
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
                    + "|learning/(practice|cards|streak|instruction-language)|tracks"
                    // Vague 3 : suppression, export, inscription, signalements, séances, ressources, examens de passage.
                    + "|me/(deletion|export|signup|terms|phone|analytics-consent)|admin/(signups|deletions)|reports|learning/(paths|resources|course-recommendations)"
                    + "|media/resource-files|assessments/exams"
                    // Vague 4 : examens blancs, réglage d'auto-évaluation, suiveurs, synthèse du suiveur, annuaire et demandes.
                    + "|assessments/(mock-exams|grading-settings)|me/(followers|followed|directory-card)|learners/[0-9a-f-]{36}/(followers|under-15)"
                    + "|teachers|teacher-requests|admin/teachers|tracking/followed"
                    // EVO-081 : présence « En ligne » ; EVO-091 : avis et notes ; EVO-098 : écoles.
                    + "|presence|feedback|schools|admin/schools"
                    // EVO-099 à EVO-101 : pages d'une école, journal, historique, messages entre élèves, classement.
                    + "|admin/journal|learners/[0-9a-f-]{36}/history"
                    + "|peers|me/ranking"
                    // EVO-129 : groupes de discussion.
                    + "|groups"
                    // EVO-102 : pièce d'identité d'un suiveur, pièces à vérifier, mineurs sans suiveur.
                    + "|me/identity-(document|check)|admin/(identity-checks|minors)"
                    // EVO-104 : invitations d'école reçues par le professeur.
                    + "|me/school-invitations"
                    // EVO-108 à EVO-111 : certificats, qualification, demandes « Devenir professeur ».
                    + "|me/(certificates|language-certificates|teacher-application)|users/[0-9a-f-]{36}/certificates"
                    + "|admin/(language-certificates|certificates|teacher-applications)"
                    // EVO-119 : aide contextuelle ; EVO-130 : statistiques de l'élève.
                    + "|help|tracking/stats"
                    // Lot A (EVO-120, EVO-126) : classes (Identités, Suivi) ; lot B (EVO-121, EVO-123) : jeux, défis,
                    // classements d'une classe (classes/{id}/leaderboards), périmètres des classements.
                    // EVO-161 : défi LinguaKlar du jour (learning/daily-challenges) ; EVO-160 : lexique LinguaKlar.
                    + "|classes|learning/(games|challenges|live|daily-challenges|lexicon)|games/scopes"
                    // Lot C (EVO-122, EVO-126) : quiz en direct. EVO-137 : rencontres en ligne.
                    + "|live|learning/meetings"
                    // EVO-156 : banques de quiz LinguaKlar (Catalogue) et import avec la clé de contenu (route interne) ;
                    // EVO-151 : profil d'un camarade.
                    + "|catalogue/quiz-banks|internal/quiz-banks/import|classmates).*")) {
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
                    // Les tests changent l'état d'accès du compte d'une requête à l'autre : la garde relit chaque profil.
                    Map.entry("lingua.gateway.open-profile-seconds", "0"),
                    Map.entry("quarkus.http.test-port", "0"));
        }
    }

    @AfterEach
    void reset() {
        Stub.catalogueStatus = 200;
        Stub.me = OPEN_PROFILE;
        Stub.meStatus = 200;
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
    void lesPublicitesDesFichesSeLisentSansSessionEtSeMettentEnCache() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/public/ads")
                .then().statusCode(200).contentType(ContentType.JSON)
                .header("Cache-Control", "public, max-age=300")
                .body("placements", equalTo(List.of("fiches")));
        Map<String, String> sent = Stub.HEADERS.get("/v1/public/ads");
        assertEquals(INTERNAL, sent.get("x-linguacap-internal"), "Le secret interne accompagne l'appel à Identités.");
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "Acteur anonyme.");
        assertNull(sent.get("authorization"), "Aucun jeton d'utilisateur ne part vers Identités.");
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"), "La route publique ne vérifie aucune session.");
        given().accept(ContentType.JSON).when().get("/api/v1/public/ads")
                .then().statusCode(403).header("Cache-Control", "no-store");
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).when().get("/api/v1/public/ads?page=1")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
    }

    @Test
    void lesRolesOuvertsALInscriptionSeLisentSansSessionUneMinute() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/public/signup-settings")
                .then().statusCode(200).contentType(ContentType.JSON)
                .header("Cache-Control", "public, max-age=60")
                .body("learner", equalTo(true)).body("teacher", equalTo(false));
        Map<String, String> sent = Stub.HEADERS.get("/v1/public/signup-settings");
        assertEquals(INTERNAL, sent.get("x-linguacap-internal"), "Le secret interne accompagne l'appel à Identités.");
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "Acteur anonyme.");
        assertNull(sent.get("authorization"), "Aucun jeton d'utilisateur ne part vers Identités.");
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"), "La route publique ne vérifie aucune session.");
        given().accept(ContentType.JSON).when().get("/api/v1/public/signup-settings")
                .then().statusCode(403).header("Cache-Control", "no-store");
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).when().get("/api/v1/public/signup-settings?role=teacher")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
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
        // EVO-066 : série de jours prévus tenus, félicitation montrée.
        authorized().when().get("/api/v1/learning/streak").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"milestone\":7,\"startedOn\":\"2026-12-09\"}")
                .when().post("/api/v1/learning/streak/celebrations").then().statusCode(200);
        // EVO-063 : clé publique VAPID, appareil enregistré ou retiré.
        authorized().when().get("/api/v1/notifications/push").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"endpoint\":\"https://fcm.googleapis.com/fcm/send/x\"}")
                .when().put("/api/v1/notifications/push/subscription").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"endpoint\":\"https://fcm.googleapis.com/fcm/send/x\"}")
                .when().post("/api/v1/notifications/push/subscription/remove").then().statusCode(200);
        // EVO-078 : envoi immédiat demandé après une action.
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/notifications/push/dispatch")
                .then().statusCode(200);
        // EVO-081 : battement « En ligne » et contacts en ligne.
        authorized().contentType(ContentType.JSON).body("{\"online\":true}").when().put("/api/v1/presence").then().statusCode(200);
        authorized().when().get("/api/v1/presence").then().statusCode(200);
        // EVO-128 : langue des consignes, lue et choisie.
        authorized().when().get("/api/v1/learning/instruction-language").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"scope\":\"a2-wohnen\",\"language\":\"de\"}")
                .when().put("/api/v1/learning/instruction-language").then().statusCode(200);
        for (String path : new String[] {"/v1/messages/threads", "/v1/notifications/summary", "/v1/learning/practice", "/v1/questions",
                "/v1/learning/cards/summary", "/v1/learning/cards/settings", "/v1/notifications/settings", "/v1/notifications/push",
                "/v1/notifications/push/subscription", "/v1/notifications/push/subscription/remove",
                "/v1/notifications/push/dispatch", "/v1/presence", "/v1/learning/streak",
                "/v1/learning/streak/celebrations", "/v1/learning/instruction-language"}) {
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

    // -----------------------------------------------------------------------------------------------------------------
    // Vague 3 : garde des comptes restreints, inscription publique, filtres et jetons des routes nouvelles
    // -----------------------------------------------------------------------------------------------------------------

    /** Opérations du contrat appelées avec une session (les routes publiques sont vérifiées à part). */
    static List<ContractRoutesTest.Operation> sessionOperations() throws IOException {
        return ContractRoutesTest.operations().stream().filter(operation -> operation.declared() && !operation.open()).toList();
    }

    static io.restassured.response.Response send(ContractRoutesTest.Operation operation) {
        var spec = authorized();
        if (!operation.method().equals("get") && !operation.method().equals("delete")) spec = spec.contentType(ContentType.JSON).body("{}");
        return spec.when().request(operation.method().toUpperCase(), "/api/v1" + operation.path());
    }

    static String key(ContractRoutesTest.Operation operation) {
        return operation.method().toUpperCase() + " " + operation.template();
    }

    @Test
    void lesRoutesPermisesEnEtatRestreintSontDeclareesAuContratEtALaPasserelle() throws IOException {
        Set<String> declared = sessionOperations().stream().map(ForwardingTest::key).collect(Collectors.toSet());
        assertTrue(declared.containsAll(PERMITTED), "routes permises absentes du contrat : " + PERMITTED);
        Set<String> gateway = Gateway.RESTRICTED_ROUTES.stream().map(route -> route.replaceFirst(" ", " /")).collect(Collectors.toSet());
        assertEquals(PERMITTED, gateway, "liste de la passerelle");
    }

    /**
     * Chaque état restreint (connus, futur, état absent ou illisible) : les seules routes permises sont relayées ; toute autre
     * opération du contrat répond 403 ACCOUNT_RESTRICTED, avec l'état, sans être relayée.
     */
    @TestFactory
    Stream<DynamicTest> unCompteRestreintNePasseQueParSesRoutesPermises() throws IOException {
        List<ContractRoutesTest.Operation> operations = sessionOperations();
        Map<String, String> states = new LinkedHashMap<>();
        states.put("pending_approval", "{\"state\":\"pending_approval\",\"signup\":{\"role\":\"teacher\",\"submittedAt\":\"2026-12-09T08:00:00Z\"}}");
        states.put("deletion_scheduled", "{\"state\":\"deletion_scheduled\",\"deletion\":{\"scheduledFor\":\"2026-12-23T03:00:00Z\","
                + "\"requestedBy\":\"self\",\"cancellable\":true}}");
        states.put("deactivated", "{\"state\":\"deactivated\",\"deactivation\":{\"since\":\"2026-12-15T08:00:00Z\"}}");
        states.put("feedback_required", "{\"state\":\"feedback_required\"}");
        states.put("unknown", "{\"signup\":null}");
        states.put("unknown ", "{\"state\":42}");
        states.put(" unknown", "\"open\"");
        return states.entrySet().stream().map(entry -> DynamicTest.dynamicTest("état " + entry.getValue(), () -> {
            Stub.me = profile(entry.getValue());
            String expected = entry.getKey().trim();
            int permitted = 0;
            for (var operation : operations) {
                Stub.HEADERS.clear();
                var response = send(operation);
                if (PERMITTED.contains(key(operation))) {
                    permitted++;
                    assertTrue(Stub.HEADERS.containsKey("/v1/" + operation.path().substring(1)), "route permise relayée : " + key(operation));
                    assertFalse("ACCOUNT_RESTRICTED".equals(response.jsonPath().getString("code")), key(operation));
                } else {
                    response.then().statusCode(403).contentType(ContentType.JSON).header("Cache-Control", "no-store")
                            .header("X-Request-Id", matchesPattern("^[0-9a-f-]{36}$"))
                            .body("code", equalTo("ACCOUNT_RESTRICTED")).body("state", equalTo(expected))
                            .body("message", not(emptyOrNullString()));
                    nothingRelayed(key(operation));
                }
            }
            assertEquals(PERMITTED.size(), permitted, "routes permises essayées");
        }));
    }

    /** Accès ouvert, ou réponse d'une Identités antérieure (sans `access`, ou `access: null`) : toutes les routes sont relayées. */
    @TestFactory
    Stream<DynamicTest> unCompteOuvertPasseParToutesLesRoutes() throws IOException {
        List<ContractRoutesTest.Operation> operations = sessionOperations();
        return Stream.of(OPEN_PROFILE, profile(null), profile("null")).map(me -> DynamicTest.dynamicTest("profil " + me, () -> {
            Stub.me = me;
            for (var operation : operations) {
                Stub.HEADERS.clear();
                var response = send(operation);
                assertFalse("ACCOUNT_RESTRICTED".equals(response.jsonPath().getString("code")), key(operation));
                assertTrue(Stub.HEADERS.containsKey("/v1/" + operation.path().substring(1)), "route relayée : " + key(operation));
            }
        }));
    }

    @Test
    void unCompteRestreintGardeSesRoutesPermisesAvecLeurCorps() throws IOException {
        Stub.me = profile("{\"state\":\"deletion_scheduled\"}");
        authorized().contentType(ContentType.JSON).body("{\"confirmEmail\":\"eleve@example.test\"}")
                .when().post("/api/v1/me/deletion").then().statusCode(200).body("method", equalTo("POST"));
        assertEquals(Stub.JSON.readTree("{\"confirmEmail\":\"eleve@example.test\"}"), Stub.JSON.readTree(Stub.BODIES.get("/v1/me/deletion")));
        assertNull(Stub.HEADERS.get("/v1/me/deletion").get("authorization"), "aucun jeton vers la suppression");
        assertEquals(USER_ID, Stub.HEADERS.get("/v1/me/deletion").get("x-linguacap-actor"));
        // Une requête mal formée sur une route interdite est refusée par la garde, avant tout contrôle de forme.
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("[]").when().post("/api/v1/reports")
                .then().statusCode(403).body("code", equalTo("ACCOUNT_RESTRICTED"));
        authorized().when().get("/api/v1/reports?scope=all").then().statusCode(403).body("code", equalTo("ACCOUNT_RESTRICTED"));
        nothingRelayed("garde avant la forme");
        // Une route inconnue reste inconnue (404), sans lecture du profil.
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/me/inconnu").then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertTrue(Stub.HEADERS.isEmpty(), "aucune vérification pour une route inconnue");
    }

    /**
     * Inscription à terminer (EVO-097, première connexion avec Google) : seule route relayée pour une session qui n'a
     * pas encore de compte LinguaKlar (403 SIGNUP_REQUIRED au profil). La session est revérifiée et son adresse vérifiée
     * part avec la demande. Tout autre refus du profil arrête la route, comme les autres.
     */
    @Test
    void lInscriptionATerminerEstRelayeeSansCompteAvecLAdresseVerifiee() throws IOException {
        String request = "{\"role\":\"learner\",\"displayName\":\"Ada Lovelace\",\"languageId\":\"de\","
                + "\"termsVersion\":\"2026-12\",\"privacyVersion\":\"2026-12\",\"adult\":true}";
        // Aucun compte : le profil répond 403 SIGNUP_REQUIRED, ce qui ne laisse passer que cette route.
        Stub.meStatus = 403;
        Stub.me = "{\"code\":\"SIGNUP_REQUIRED\",\"message\":\"Terminez votre inscription.\"}";
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/signup/completion")
                .then().statusCode(200).header("Cache-Control", "no-store").body("method", equalTo("POST"));
        Map<String, String> sent = Stub.HEADERS.get("/v1/signup/completion");
        assertEquals(Stub.JSON.readTree(request), Stub.JSON.readTree(Stub.BODIES.get("/v1/signup/completion")), "corps transmis tel quel");
        assertEquals(USER_ID, sent.get("x-linguacap-actor"));
        assertEquals("prof@example.test", sent.get("x-linguacap-actor-email"), "adresse vérifiée de la session");
        assertEquals("true", sent.get("x-linguacap-actor-email-verified"));
        assertNull(sent.get("authorization"), "aucun jeton vers Identités");
        assertTrue(Stub.HEADERS.containsKey("/auth/v1/user"), "session revérifiée auprès de Supabase");
        // Les autres routes restent fermées à une session sans compte.
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/learners").then().statusCode(403).body("code", equalTo("SIGNUP_REQUIRED"));
        assertFalse(Stub.HEADERS.containsKey("/v1/learners"), "aucune autre route pour une session sans compte");
        // Un autre refus du profil (compte désactivé, supprimé…) arrête aussi l'inscription à terminer.
        Stub.me = "{\"code\":\"FORBIDDEN\",\"message\":\"Ce compte est désactivé.\"}";
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/signup/completion")
                .then().statusCode(403).body("code", equalTo("FORBIDDEN"));
        assertFalse(Stub.HEADERS.containsKey("/v1/signup/completion"), "refus du profil : rien n'est relayé");
        Stub.meStatus = 403;
        Stub.me = "{\"code\":\"SIGNUP_REQUIRED\",\"message\":\"Terminez votre inscription.\"}";
        // Aucun paramètre, aucune lecture : la route ne sert qu'à terminer une inscription.
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/signup/completion?role=teacher")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        authorized().when().get("/api/v1/signup/completion").then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertFalse(Stub.HEADERS.containsKey("/v1/signup/completion"), "aucun relais d'une demande refusée");
        // Sans session : 401, rien n'est relayé.
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body(request)
                .when().post("/api/v1/signup/completion").then().statusCode(401).body("code", equalTo("UNAUTHENTICATED"));
        assertFalse(Stub.HEADERS.containsKey("/v1/signup/completion"));
    }

    /** Textes juridiques acceptés par un compte existant (§7.6) : relayés à Identités comme les autres routes me/*, sans jeton. */
    @Test
    void lAcceptationDesTextesJuridiquesEstRelayeeAIdentites() throws IOException {
        String request = "{\"termsVersion\":\"2026-12\",\"privacyVersion\":\"2026-12\"}";
        authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/me/terms")
                .then().statusCode(200).header("Cache-Control", "no-store").body("method", equalTo("POST"));
        assertEquals(Stub.JSON.readTree(request), Stub.JSON.readTree(Stub.BODIES.get("/v1/me/terms")), "corps transmis tel quel");
        assertNull(Stub.HEADERS.get("/v1/me/terms").get("authorization"), "aucun jeton vers Identités");
        assertEquals(USER_ID, Stub.HEADERS.get("/v1/me/terms").get("x-linguacap-actor"));
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/me/terms?version=2026-12")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        authorized().when().get("/api/v1/me/terms").then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertFalse(Stub.HEADERS.containsKey("/v1/me/terms"), "aucun relais d'une demande refusée");
        // Le compte reste ouvert : la route n'est pas permise à un compte restreint.
        assertFalse(Gateway.RESTRICTED_ROUTES.contains("POST me/terms"));
        Stub.me = profile("{\"state\":\"pending_approval\"}");
        authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/me/terms")
                .then().statusCode(403).body("code", equalTo("ACCOUNT_RESTRICTED")).body("state", equalTo("pending_approval"));
        assertFalse(Stub.HEADERS.containsKey("/v1/me/terms"), "garde des comptes restreints");
    }

    /**
     * Vérification du téléphone par SMS (EVO-096) : code demandé puis code saisi, relayés à Identités comme me/terms,
     * sans jeton ; compte ouvert seulement.
     */
    @Test
    void laVerificationDuTelephoneEstRelayeeAIdentites() throws IOException {
        Map<String, String> requests = Map.of("me/phone/code", "{\"phone\":\"+33612345678\"}",
                "me/phone/verification", "{\"code\":\"123456\"}");
        for (Map.Entry<String, String> entry : requests.entrySet()) {
            String path = entry.getKey();
            String request = entry.getValue();
            Stub.me = OPEN_PROFILE;
            authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/" + path)
                    .then().statusCode(200).header("Cache-Control", "no-store").body("method", equalTo("POST"));
            assertEquals(Stub.JSON.readTree(request), Stub.JSON.readTree(Stub.BODIES.get("/v1/" + path)), "corps transmis tel quel");
            assertNull(Stub.HEADERS.get("/v1/" + path).get("authorization"), "aucun jeton vers Identités");
            assertEquals(USER_ID, Stub.HEADERS.get("/v1/" + path).get("x-linguacap-actor"));
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/" + path + "?phone=33612345678")
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            authorized().contentType(ContentType.JSON).body("[]").when().post("/api/v1/" + path)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            authorized().when().get("/api/v1/" + path).then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            authorized().contentType(ContentType.JSON).body(request).when().put("/api/v1/" + path)
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            assertFalse(Stub.HEADERS.containsKey("/v1/" + path), "aucun relais d'une demande refusée");
            // Le compte doit être ouvert : la route n'est pas permise à un compte restreint.
            assertFalse(Gateway.RESTRICTED_ROUTES.contains("POST " + path));
            Stub.me = profile("{\"state\":\"pending_approval\"}");
            authorized().contentType(ContentType.JSON).body(request).when().post("/api/v1/" + path)
                    .then().statusCode(403).body("code", equalTo("ACCOUNT_RESTRICTED")).body("state", equalTo("pending_approval"));
            assertFalse(Stub.HEADERS.containsKey("/v1/" + path), "garde des comptes restreints");
        }
        authorized().when().get("/api/v1/me/phone").then().statusCode(404).body("code", equalTo("NOT_FOUND"));
    }

    @Test
    void laDemandeDInscriptionPubliqueEstRelayeeSansSession() throws IOException {
        String request = "{\"role\":\"learner\",\"displayName\":\"Lina Roche\",\"email\":\"lina@example.test\",\"languageId\":\"de\","
                + "\"termsVersion\":\"2026-12\",\"privacyVersion\":\"2026-12\",\"adult\":true,\"captchaToken\":\"XXXX.DUMMY.TOKEN.XXXX\"}";
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN)
                .contentType(ContentType.JSON).accept(ContentType.JSON).body(request)
                .when().post("/api/v1/public/signup")
                .then().statusCode(202).header("Cache-Control", "no-store").header("X-Request-Id", matchesPattern("^[0-9a-f-]{36}$"))
                .body("message", equalTo("Demande reçue."));
        assertEquals(Stub.JSON.readTree(request), Stub.JSON.readTree(Stub.BODIES.get("/v1/public/signup")), "corps transmis tel quel");
        Map<String, String> sent = Stub.HEADERS.get("/v1/public/signup");
        assertEquals(INTERNAL, sent.get("x-linguacap-internal"));
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "acteur anonyme");
        assertNull(sent.get("authorization"), "aucun jeton");
        assertNull(sent.get("x-linguacap-actor-email"), "aucune adresse de session");
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"), "aucune session vérifiée");
        assertFalse(Stub.HEADERS.containsKey("/v1/me"), "aucun profil lu");

        Stub.HEADERS.clear();
        given().contentType(ContentType.JSON).body(request).when().post("/api/v1/public/signup")
                .then().statusCode(403).body("code", equalTo("FORBIDDEN"));
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body(request)
                .when().post("/api/v1/public/signup?role=teacher")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT")).header("Cache-Control", "no-store");
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body("[]")
                .when().post("/api/v1/public/signup").then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        // 8 Ko au plus depuis EVO-098 (présentation du professeur et description de l'école à créer).
        String large = "{\"role\":\"teacher\",\"motivation\":\"" + "a".repeat(8200) + "\"}";
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body(large)
                .when().post("/api/v1/public/signup").then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).when().get("/api/v1/public/signup")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertTrue(Stub.HEADERS.isEmpty(), "aucun relais d'une demande refusée : " + Stub.HEADERS.keySet());
    }

    @Test
    void lesFiltresDesRoutesDeLaVague3SontRelayesTelsQuels() {
        Map<String, String> relayed = Map.of(
                "/reports?scope=queue&status=in_progress&category=content", "/v1/reports",
                "/reports?scope=mine", "/v1/reports",
                "/learning/resources?ownerId=" + USER_ID, "/v1/learning/resources",
                "/learning/course-recommendations?learnerId=" + USER_ID, "/v1/learning/course-recommendations",
                "/admin/signups?status=awaiting_approval", "/v1/admin/signups",
                "/admin/deletions?status=failed", "/v1/admin/deletions",
                "/admin/users?status=pending", "/v1/admin/users",
                "/admin/users?status=erased", "/v1/admin/users",
                // EVO-066 : série d'un élève lue par son professeur ou l'administration.
                "/learning/streak?learnerId=" + USER_ID, "/v1/learning/streak");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200).header("Cache-Control", "no-store");
            assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")), Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
        });
        for (String refused : new String[] {"/reports?scope=all", "/reports?status=done", "/reports?category=bogue",
                "/reports?scope=mine&scope=queue", "/reports?learnerId=" + USER_ID, "/learning/resources?ownerId=abc",
                "/learning/resources?learnerId=" + USER_ID, "/learning/course-recommendations?level=A1",
                "/admin/signups?status=open", "/admin/deletions?learnerId=" + USER_ID, "/me/export?format=csv",
                "/admin/users?status=deleted", "/admin/users?role=admin", "/admin/users?status=active&status=pending",
                "/learning/paths/" + USER_ID + "/adjustments?learnerId=" + USER_ID, "/learning/resources/" + RESOURCE_ID + "?ownerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
    }

    @Test
    void lesFiltresDesAvisSontRelayesTelsQuels() {
        Map<String, String> relayed = Map.of(
                "/feedback/inbox?status=new&kind=rating&role=learner&targetKind=module", "/v1/feedback/inbox",
                "/feedback/inbox?area=learner.cartes", "/v1/feedback/inbox",
                "/feedback/kpis?from=2026-09-01&to=2026-12-16&role=teacher&level=B1&targetKind=course", "/v1/feedback/kpis",
                "/feedback/ratings?targetKind=feature&targetRef=teacher.corrections", "/v1/feedback/ratings");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200).header("Cache-Control", "no-store");
            assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")), Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
        });
        for (String refused : new String[] {"/feedback/inbox?kind=bogus", "/feedback/inbox?status=new&status=handled",
                "/feedback/inbox?learnerId=" + USER_ID, "/feedback/inbox?area=eleve.cartes", "/feedback/kpis?from=16-12-2026",
                "/feedback/kpis?kind=autonomous", "/feedback/ratings?targetKind=lesson&targetRef=b1-alltag",
                "/feedback/ratings?targetRef=B1", "/feedback/me?limit=5", "/feedback/" + USER_ID + "?status=new"}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        // Notes : un contenu (identifiant) ou une fonctionnalité (rubrique) ; jamais un autre genre ni une rubrique inconnue.
        for (String rated : new String[] {"module/b1-alltag", "course/de-b1", "exam/passage-b1-final", "feature/learner.cartes"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{\"title\":\"Titre\",\"rating\":4}")
                    .when().put("/api/v1/feedback/ratings/" + rated).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1/feedback/ratings/" + rated), rated);
        }
        for (String refused : new String[] {"lesson/b1-alltag", "feature/eleve.cartes", "module/B1-Alltag"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{\"title\":\"Titre\",\"rating\":4}")
                    .when().put("/api/v1/feedback/ratings/" + refused).then().statusCode(404);
            assertFalse(Stub.HEADERS.containsKey("/v1/feedback/ratings/" + refused), refused);
        }
    }

    /**
     * Écoles (EVO-099 à EVO-101) : journal de l'école et de l'administration, historique, classement, fil et
     * conversations entre élèves relayés à Suivi avec leurs filtres stricts, sans le jeton de l'utilisateur.
     */
    @Test
    void lesPagesDesEcolesSontRelayeesASuiviAvecLeursFiltres() {
        String school = "/schools/" + RESOURCE_ID;
        String cursor = "1734339600000000_" + WORD_ID;
        Map<String, String> relayed = Map.of(
                school + "/journal?teacherId=" + USER_ID + "&learnerId=" + WORD_ID + "&from=2026-12-01&to=2026-12-16&cursor="
                        + cursor, "/v1" + school + "/journal",
                "/admin/journal?actorId=" + USER_ID + "&schoolId=" + RESOURCE_ID + "&type=assessment.mission_reviewed"
                        + "&cursor=" + cursor, "/v1/admin/journal",
                "/admin/journal?type=identity", "/v1/admin/journal",
                "/learners/" + USER_ID + "/history?cursor=" + cursor, "/v1/learners/" + USER_ID + "/history",
                school + "/ranking?level=B1&period=week", "/v1" + school + "/ranking",
                school + "/wall?cursor=" + cursor, "/v1" + school + "/wall",
                "/peers/" + USER_ID + "/messages?before=" + BEFORE + "&limit=20", "/v1/peers/" + USER_ID + "/messages");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200).header("Cache-Control", "no-store");
            assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")), Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
            assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
        });
        for (String plain : new String[] {school + "/classmates", "/peers/threads"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + plain).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + plain), plain);
        }
        for (String refused : new String[] {school + "/journal?cursor=abc", school + "/journal?from=16-12-2026",
                school + "/ranking?period=month", school + "/ranking?level=b1", school + "/classmates?learnerId=" + USER_ID,
                "/admin/journal?type=Identity.School", "/admin/journal?learnerId=abc", school + "/wall?limit=5",
                "/learners/" + USER_ID + "/history?learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        for (String written : new String[] {school + "/wall", school + "/wall/" + WORD_ID + "/hide", school + "/wall/read",
                "/peers/" + USER_ID + "/messages", "/peers/" + USER_ID + "/read"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
        }
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{\"hidden\":true}").when().put("/api/v1/me/ranking").then().statusCode(200);
        assertTrue(Stub.HEADERS.containsKey("/v1/me/ranking"));
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/schools/" + RESOURCE_ID + "/classmates")
                .then().statusCode(404);
    }

    /**
     * Lot B (EVO-121, EVO-123) : jeux et défis relayés à Apprentissage, classements et périmètres à Suivi, avec leurs
     * filtres stricts ; le jeton de l'utilisateur ne suit que l'ouverture d'une manche (sons de l'Écoute).
     */
    @Test
    void lesJeuxLesDefisEtLesClassementsSontRelayesAvecLeursFiltres() {
        String round = "/learning/games/rounds/" + RESOURCE_ID;
        Map<String, String> relayed = Map.of(
                "/learning/games/history?game=memory&limit=20", "/v1/learning/games/history",
                "/learning/challenges?box=sent&status=closed", "/v1/learning/challenges",
                "/schools/" + SCHOOL_ID + "/leaderboards?game=mystery&period=day", "/v1/schools/" + SCHOOL_ID + "/leaderboards",
                "/classes/" + RESOURCE_ID + "/leaderboards?game=articles&period=week", "/v1/classes/" + RESOURCE_ID + "/leaderboards");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200);
            assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")), Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
            assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
        });
        for (String plain : new String[] {"/learning/games", "/learning/challenges/recipients",
                "/learning/challenges/" + RESOURCE_ID, "/games/scopes"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + plain).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + plain), plain);
            assertNull(Stub.HEADERS.get("/v1" + plain).get("authorization"), plain);
        }
        for (String refused : new String[] {"/learning/games/history?game=cards", "/learning/games/history?limit=51",
                "/learning/challenges?box=all", "/schools/" + SCHOOL_ID + "/leaderboards?period=month",
                "/games/scopes?learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused).then().statusCode(400);
            nothingRelayed(refused);
        }
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/games/listening/rounds")
                .then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/learning/games/listening/rounds").get("authorization"),
                "sons de l'Écoute : jeton relayé");
        for (String written : new String[] {"/learning/games/memory/rounds", round + "/answers",
                round + "/abandon", "/learning/games/mystery/hint", "/learning/challenges",
                "/learning/challenges/" + RESOURCE_ID + "/decline", "/learning/challenges/" + RESOURCE_ID + "/cancel"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
            if (!written.endsWith("/rounds")) assertNull(Stub.HEADERS.get("/v1" + written).get("authorization"), written);
        }
        // EVO-147 : la fin d'une manche part avec le jeton du joueur (son du cours des noms de Der, die, das chrono).
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + round + "/finish").then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1" + round + "/finish").get("authorization"));
        // EVO-147 : le mot mystère (lecture, essai) part avec le jeton du joueur : son du cours du mot, demandé à Médias.
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/learning/games/mystery/today").then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/learning/games/mystery/today").get("authorization"));
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/games/mystery/guesses").then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/learning/games/mystery/guesses").get("authorization"));
        for (String unknown : new String[] {"/learning/games/mystery/rounds", "/learning/games/cards/rounds"}) {
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + unknown).then().statusCode(404);
        }
        authorized().when().get("/api/v1/learning/games/memory/rounds").then().statusCode(404);
        // EVO-154 : parties en direct des jeux d'Apprentissage, sans jeton.
        String live = "/learning/live/matches/" + RESOURCE_ID;
        for (String read : new String[] {live, live + "/invitation", live + "/race"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + read).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + read), read);
            assertNull(Stub.HEADERS.get("/v1" + read).get("authorization"), read);
        }
        for (String written : new String[] {"/learning/live/matches", live + "/wait", live + "/join", live + "/leave",
                live + "/ghost", live + "/decline", live + "/progress"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
            assertNull(Stub.HEADERS.get("/v1" + written).get("authorization"), written);
        }
        for (String unknown : new String[] {"/learning/live/matches/solo", live + "/answers"}) {
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + unknown).then().statusCode(404);
        }
        authorized().when().get("/api/v1/learning/live/matches").then().statusCode(404);
        authorized().when().get("/api/v1" + live + "/progress").then().statusCode(404);
        // EVO-161 : défi LinguaKlar du jour et envois de l'équipe, sans jeton ni paramètre (sauf la partie, ci-dessous).
        String daily = "/learning/daily-challenges";
        for (String read : new String[] {daily, daily + "/" + RESOURCE_ID, daily + "/admin"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + read).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + read), read);
            assertNull(Stub.HEADERS.get("/v1" + read).get("authorization"), read);
        }
        for (String written : new String[] {daily + "/admin", daily + "/admin/preview", daily + "/admin/" + RESOURCE_ID + "/cancel"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
            assertNull(Stub.HEADERS.get("/v1" + written).get("authorization"), written);
        }
        // EVO-147 : la partie d'un défi part avec le jeton du joueur (son du cours des mots d'Écoute, d'Écrire le mot et de
        // Paires cachées, demandé à Médias).
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + daily + "/" + RESOURCE_ID + "/play")
                .then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1" + daily + "/" + RESOURCE_ID + "/play").get("authorization"));
        for (String unknown : new String[] {daily + "/scheduled", daily + "/admin/" + RESOURCE_ID}) {
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + unknown).then().statusCode(404);
        }
        authorized().when().get("/api/v1" + daily + "?level=A1").then().statusCode(400);
        authorized().when().get("/api/v1" + daily + "/" + RESOURCE_ID + "/play").then().statusCode(404);
        authorized().when().get("/api/v1/internal/learning/daily-challenges/scheduled").then().statusCode(404);
    }

    /**
     * EVO-158 : les jeux de classement s'ouvrent par les routes des jeux à manche (jeton relayé comme pour les autres),
     * et leur historique et leurs classements passent les filtres du jeu ; EVO-159 : les jeux de grille de même.
     */
    @Test
    void lesJeuxDeClassementSontRelayesCommeLesAutresJeux() {
        for (String game : new String[] {"genders", "plurals", "cases", "verbs", "categories", "conjugation", "declension",
                "letters", "longest", "anagrams"}) {
            String rounds = "/learning/games/" + game + "/rounds";
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + rounds).then().statusCode(200);
            assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1" + rounds).get("authorization"), rounds);
            Map<String, String> relayed = Map.of(
                    "/learning/games/history?game=" + game, "/v1/learning/games/history",
                    "/schools/" + SCHOOL_ID + "/leaderboards?game=" + game + "&period=week", "/v1/schools/" + SCHOOL_ID + "/leaderboards",
                    "/classes/" + RESOURCE_ID + "/leaderboards?game=" + game + "&period=all", "/v1/classes/" + RESOURCE_ID + "/leaderboards");
            relayed.forEach((url, path) -> {
                Stub.HEADERS.clear();
                authorized().when().get("/api/v1" + url).then().statusCode(200);
                assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")),
                        Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
                assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
            });
        }
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/games/genre/rounds").then().statusCode(404);
        Stub.HEADERS.clear();
        authorized().urlEncodingEnabled(false).when().get("/api/v1/learning/games/history?game=gender").then().statusCode(400);
        nothingRelayed("/learning/games/history?game=gender");
    }

    /**
     * EVO-160 : signalements « ce mot existe » d'une manche et lexique LinguaKlar relayés à Apprentissage, sans jeton ;
     * seule la liste des mots a des filtres, de forme stricte (le texte cherché part encodé).
     */
    @Test
    void leLexiqueEtLesMotsSignalesSontRelayesAApprentissage() {
        String reports = "/learning/games/rounds/" + RESOURCE_ID + "/word-reports";
        String lexicon = "/learning/lexicon";
        for (String read : new String[] {reports, lexicon, lexicon + "/reports"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + read).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + read), read);
            assertNull(Stub.HEADERS.get("/v1" + read).get("authorization"), read);
        }
        for (String written : new String[] {reports, lexicon + "/words", lexicon + "/words/" + RESOURCE_ID,
                lexicon + "/words/" + RESOURCE_ID + "/hide", lexicon + "/words/" + RESOURCE_ID + "/restore",
                lexicon + "/course-words", lexicon + "/reports/" + RESOURCE_ID + "/accept",
                lexicon + "/reports/" + RESOURCE_ID + "/refuse"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
            assertNull(Stub.HEADERS.get("/v1" + written).get("authorization"), written);
        }
        for (String unknown : new String[] {lexicon, lexicon + "/reports", lexicon + "/words/" + RESOURCE_ID + "/delete",
                lexicon + "/reports/" + RESOURCE_ID, "/learning/games/rounds/" + RESOURCE_ID + "/reports"}) {
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + unknown).then().statusCode(404);
        }
        authorized().when().get("/api/v1" + lexicon + "/words").then().statusCode(404);
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1" + lexicon + "?level=A2&source=team&state=hidden&theme=food&offset=100")
                .then().statusCode(200);
        assertEquals(Set.of("level=A2", "source=team", "state=hidden", "theme=food", "offset=100"),
                Set.of(Stub.HEADERS.get("/v1" + lexicon).get(":query").split("&")));
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1" + lexicon + "?q=Stra%C3%9Fe&theme=none").then().statusCode(200);
        assertTrue(Stub.HEADERS.get("/v1" + lexicon).get(":query").contains("theme=none"));
        for (String bad : new String[] {"?level=C3", "?source=duden", "?theme=Food", "?offset=-1", "?learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + lexicon + bad).then().statusCode(400);
            nothingRelayed(lexicon + bad);
        }
    }

    /** EVO-137 : rencontres en ligne relayées à Apprentissage, sans jeton ; seul learnerId (UUID) suit la lecture. */
    @Test
    void lesRencontresEnLigneSontRelayeesAApprentissage() {
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/learning/meetings?learnerId=" + USER_ID).then().statusCode(200);
        assertEquals("learnerId=" + USER_ID, Stub.HEADERS.get("/v1/learning/meetings").get(":query"));
        assertNull(Stub.HEADERS.get("/v1/learning/meetings").get("authorization"));
        for (String plain : new String[] {"/learning/meetings", "/learning/meetings/agenda", "/learning/meetings/to-plan",
                "/learning/meetings/calendar"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + plain).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + plain), plain);
        }
        // EVO-153 : calendrier, période relayée telle quelle (Apprentissage en vérifie l'ordre et la longueur).
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/learning/meetings/calendar?from=2026-11-30&to=2027-01-10").then().statusCode(200);
        assertEquals(Set.of("from=2026-11-30", "to=2027-01-10"),
                Set.of(Stub.HEADERS.get("/v1/learning/meetings/calendar").get(":query").split("&")));
        assertNull(Stub.HEADERS.get("/v1/learning/meetings/calendar").get("authorization"));
        for (String refused : new String[] {"/learning/meetings?learnerId=abc", "/learning/meetings?teacherId=" + USER_ID,
                "/learning/meetings/agenda?learnerId=" + USER_ID, "/learning/meetings/to-plan?learnerId=" + USER_ID,
                "/learning/meetings/calendar?from=2026-12-1&to=2027-01-10", "/learning/meetings/calendar?from=2026-12-01&to=demain",
                "/learning/meetings/calendar?from=2026-12-01&from=2026-12-02", "/learning/meetings/calendar?learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused).then().statusCode(400);
            nothingRelayed(refused);
        }
        String series = "/learning/meetings/series/" + RESOURCE_ID;
        String meeting = "/learning/meetings/" + RESOURCE_ID;
        for (String written : new String[] {"/learning/meetings/series", series + "/accept", series + "/withdraw", series + "/pause",
                series + "/resume", series + "/stop", meeting + "/move", meeting + "/cancel", meeting + "/report"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
            assertNull(Stub.HEADERS.get("/v1" + written).get("authorization"), written);
        }
        for (String link : new String[] {series + "/link", meeting + "/link"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{\"link\":null}").when().put("/api/v1" + link).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + link), link);
        }
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + series + "/delete").then().statusCode(404);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/meetings/agenda").then().statusCode(404);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/meetings/to-plan").then().statusCode(404);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/meetings/calendar").then().statusCode(404);
    }

    /** Lot A (EVO-120, EVO-126) : classes, pages d'une classe, ressources d'école ; filtres relayés, jamais le jeton. */
    @Test
    void lesRoutesDesClassesSontRelayeesAvecLeursFiltres() {
        String clazz = "/classes/" + RESOURCE_ID;
        String resource = "/learning/resources/" + RESOURCE_ID;
        Map<String, String> relayed = Map.of(
                "/classes?schoolId=" + SCHOOL_ID + "&archived=true", "/v1/classes",
                "/classes/candidates?mode=reached&level=B1&classId=" + RESOURCE_ID, "/v1/classes/candidates",
                clazz + "/ranking?period=week", "/v1" + clazz + "/ranking",
                "/learning/resources?scope=school", "/v1/learning/resources",
                "/learning/resources?ownerId=" + USER_ID + "&scope=mine", "/v1/learning/resources");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200).header("Cache-Control", "no-store");
            assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")),
                    Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
            assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
        });
        for (String plain : new String[] {"/classes", clazz, clazz + "/classmates", resource + "/history"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + plain).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + plain), plain);
            assertNull(Stub.HEADERS.get("/v1" + plain).get("authorization"), "aucun jeton vers " + plain);
        }
        for (String refused : new String[] {"/classes?archived=yes", "/classes?schoolId=abc",
                "/classes/candidates?mode=random&level=B1", "/classes/candidates?mode=target&level=b1",
                clazz + "/ranking?period=month", clazz + "/ranking?level=B1", "/learning/resources?scope=all",
                clazz + "?learnerId=" + USER_ID, clazz + "/classmates?period=week"}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        for (String written : new String[] {"/classes", clazz + "/members", clazz + "/members/" + USER_ID + "/remove",
                clazz + "/archive", clazz + "/restore", resource + "/share", resource + "/unshare", resource + "/duplicate"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + written).then().statusCode(200);
            assertTrue(Stub.HEADERS.containsKey("/v1" + written), written);
            assertNull(Stub.HEADERS.get("/v1" + written).get("authorization"), "aucun jeton vers " + written);
        }
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{\"name\":\"Groupe du soir\"}").when().put("/api/v1" + clazz)
                .then().statusCode(200);
        assertEquals("PUT", Stub.HEADERS.get("/v1" + clazz).get(":method"));
        for (String unknown : new String[] {clazz + "/members", clazz + "/archive"}) {
            authorized().when().get("/api/v1" + unknown).then().statusCode(404);
        }
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + clazz).then().statusCode(404);
        authorized().contentType(ContentType.JSON).body("{}").when().put("/api/v1" + clazz + "/ranking").then().statusCode(404);
    }

    /** EVO-151 : profil d'un camarade (Suivi), sans filtre ni jeton ; aucune écriture. */
    @Test
    void leProfilDUnCamaradeEstRelayeSansFiltreNiJeton() {
        String profile = "/classmates/" + USER_ID;
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1" + profile).then().statusCode(200).header("Cache-Control", "no-store");
        assertTrue(Stub.HEADERS.containsKey("/v1" + profile), profile);
        assertNull(Stub.HEADERS.get("/v1" + profile).get("authorization"), "aucun jeton vers " + profile);
        for (String refused : new String[] {profile + "?period=week", profile + "?learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        for (String unknown : new String[] {"/classmates", "/classmates/abc", profile + "/stats"}) {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + unknown).then().statusCode(404);
            nothingRelayed(unknown);
        }
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + profile).then().statusCode(404);
    }

    @Test
    void leJetonSuitLesRessourcesEtLesExamensMaisNiLesSignalementsNiLesComptes() {
        authorized().when().get("/api/v1/learning/resources/" + RESOURCE_ID).then().statusCode(200);
        authorized().when().get("/api/v1/learning/course-recommendations").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"mimeType\":\"application/pdf\",\"size\":20480}")
                .when().post("/api/v1/media/resource-files").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/media/resource-files/" + RESOURCE_ID + "/finalize")
                .then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1/assessments/exams/" + MISSION_ID + "/sections/hoeren/start").then().statusCode(200);
        for (String path : new String[] {"/v1/learning/resources/" + RESOURCE_ID, "/v1/learning/course-recommendations",
                "/v1/media/resource-files", "/v1/media/resource-files/" + RESOURCE_ID + "/finalize",
                "/v1/assessments/exams/" + MISSION_ID + "/sections/hoeren/start"}) {
            assertEquals("Bearer " + TOKEN, Stub.HEADERS.get(path).get("authorization"), "jeton vers " + path);
        }
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/learning/course-recommendations?learnerId=" + USER_ID).then().statusCode(200);
        assertEquals("Bearer " + TOKEN, Stub.HEADERS.get("/v1/learning/course-recommendations").get("authorization"),
                "cours proposés d'un élève lus par son professeur");

        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/learning/resources").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/resources").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().put("/api/v1/learning/resources/" + RESOURCE_ID).then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/course-recommendations").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/learning/paths/" + USER_ID + "/adjustments").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/reports").then().statusCode(200);
        authorized().when().get("/api/v1/reports/" + RESOURCE_ID).then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/reports/" + RESOURCE_ID + "/hide-message").then().statusCode(200);
        authorized().when().get("/api/v1/me/export").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/admin/signups/" + RESOURCE_ID + "/approve").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"when\":\"now\",\"reason\":\"\"}")
                .when().post("/api/v1/admin/users/" + USER_ID + "/deletion").then().statusCode(200);
        for (String path : new String[] {"/v1/learning/resources", "/v1/learning/resources/" + RESOURCE_ID, "/v1/learning/course-recommendations",
                "/v1/learning/paths/" + USER_ID + "/adjustments", "/v1/reports", "/v1/reports/" + RESOURCE_ID,
                "/v1/reports/" + RESOURCE_ID + "/hide-message", "/v1/me/export", "/v1/admin/signups/" + RESOURCE_ID + "/approve",
                "/v1/admin/users/" + USER_ID + "/deletion"}) {
            assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
            assertNull(Stub.HEADERS.get(path).get("x-linguacap-actor-email"), "aucune adresse vers " + path);
            assertEquals(USER_ID, Stub.HEADERS.get(path).get("x-linguacap-actor"), path);
        }
    }

    @Test
    void laRemiseDUneEpreuveTransmetSaCleDIdempotence() {
        String path = "/assessments/exams/" + MISSION_ID + "/sections/schreiben/submit";
        authorized().header("Idempotency-Key", "remise-schreiben-1").contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1" + path).then().statusCode(200);
        assertEquals("remise-schreiben-1", Stub.HEADERS.get("/v1" + path).get("idempotency-key"));
        Stub.HEADERS.clear();
        authorized().header("Idempotency-Key", "clé invalide").contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1" + path).then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        nothingRelayed("clé invalide");
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1/assessments/exams/" + MISSION_ID + "/sections/muendlich/start").then().statusCode(404);
        assertTrue(Stub.HEADERS.isEmpty(), "épreuve inconnue : aucun relais");
    }

    @Test
    void lExportSeTelechargeCommeUnFichier() {
        authorized().when().get("/api/v1/me/export")
                .then().statusCode(200).contentType(ContentType.JSON).header("Cache-Control", "no-store")
                .header("Content-Disposition", matchesPattern("^attachment; filename=\"linguaklar-mes-donnees-\\d{4}-\\d{2}-\\d{2}\\.json\"$"));
        authorized().when().get("/api/v1/me/deletion").then().statusCode(200).header("Content-Disposition", nullValue());
    }

    @Test
    void lesFichiersDeRessourcesNeSontPasDesMediasDuCatalogue() {
        authorized().when().get("/api/v1/media/resource-files").then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        authorized().contentType(ContentType.JSON).body("{}").when().put("/api/v1/media/resource-files")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        authorized().when().delete("/api/v1/learning/resources/" + RESOURCE_ID).then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        nothingRelayed("routes absentes du contrat");
    }

    /** Routes internes de la vague 3 (effacement, données personnelles, fichiers signés) : jamais exposées. */
    @Test
    void lesRoutesInternesDeLaVague3NeSontPasExposees() {
        for (String path : List.of("internal/media/resource-files/" + RESOURCE_ID + "?ownerId=" + RESOURCE_ID,
                "internal/media/resource-files/read-urls", "internal/media/erasure", "internal/media/erasure/confirm",
                "internal/media/personal-data?userId=" + RESOURCE_ID, "internal/tracking/erasure",
                "internal/tracking/personal-data?userId=" + RESOURCE_ID, "internal/learning/erasure",
                "internal/learning/personal-data?userId=" + RESOURCE_ID, "internal/learning/enrollments/" + RESOURCE_ID + "/exam-events",
                "internal/assessments/erasure", "internal/identity/jobs/daily", "internal/identity/attention",
                "internal/assessments/personal-data?userId=" + RESOURCE_ID, "internal/exams?languageId=de&level=a1",
                "internal/exams/" + RESOURCE_ID + "/variants/1")) {
            authorized().when().get("/api/v1/" + path).then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/" + path)
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        }
        nothingRelayed("routes internes");
    }

    // -----------------------------------------------------------------------------------------------------------------
    // Vague 4 : examens blancs, suiveurs et canal follower de la messagerie, annuaire et demandes de suivi
    // -----------------------------------------------------------------------------------------------------------------

    static final String FOLLOWER_ID = "4f3e2d1c-0b9a-4876-9543-210fedcba987";

    @Test
    void lesFiltresDeLaVague4SontRelayesTelsQuels() {
        Map<String, String> relayed = Map.of(
                "/messages/threads/" + USER_ID + "/follower?followerId=" + FOLLOWER_ID + "&before=" + BEFORE + "&limit=20",
                "/v1/messages/threads/" + USER_ID + "/follower",
                "/assessments/mock-exams?level=B1&learnerId=" + USER_ID, "/v1/assessments/mock-exams",
                "/assessments/mock-exams?level=A1", "/v1/assessments/mock-exams",
                "/teachers?languageId=de&level=B1", "/v1/teachers",
                "/teacher-requests?status=pending", "/v1/teacher-requests");
        relayed.forEach((url, path) -> {
            Stub.HEADERS.clear();
            authorized().when().get("/api/v1" + url).then().statusCode(200).header("Cache-Control", "no-store");
            assertEquals(Set.of(url.substring(url.indexOf('?') + 1).split("&")), Set.of(Stub.HEADERS.get(path).get(":query").split("&")), url);
            assertEquals(USER_ID, Stub.HEADERS.get(path).get("x-linguacap-actor"), url);
        });
        for (String refused : new String[] {
                "/messages/threads/" + USER_ID + "/teacher?followerId=" + FOLLOWER_ID,
                "/messages/threads/" + USER_ID + "/team?followerId=" + FOLLOWER_ID,
                "/messages/threads/" + USER_ID + "/follower?followerId=abc",
                "/messages/threads/" + USER_ID + "/follower?followerId=" + FOLLOWER_ID + "&followerId=" + FOLLOWER_ID,
                "/messages/threads/" + USER_ID + "/follower?learnerId=" + USER_ID, "/messages/threads?followerId=" + FOLLOWER_ID,
                "/assessments/mock-exams?level=b1", "/assessments/mock-exams?level=B1&kind=mock", "/assessments/mock-exams?learnerId=abc",
                "/assessments/mock-exams/" + MISSION_ID + "?learnerId=" + USER_ID, "/assessments/grading-settings/" + USER_ID + "?learnerId=" + USER_ID,
                "/teachers?languageId=deu", "/teachers?learnerId=" + USER_ID, "/teachers?level=B1&level=B2",
                "/teacher-requests?status=open", "/teacher-requests/" + RESOURCE_ID + "?status=pending",
                "/me/followers?learnerId=" + USER_ID, "/me/followed?status=active", "/learners/" + USER_ID + "/followers?status=active",
                "/tracking/followed/" + USER_ID + "?learnerId=" + USER_ID, "/me/directory-card?languageId=de",
                "/admin/teachers/" + USER_ID + "/directory?status=hidden"}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT")).header("Cache-Control", "no-store");
            nothingRelayed(refused);
        }
    }

    /** Canal follower : l'écriture et l'accusé de lecture relaient followerId (seul paramètre d'une écriture), jamais ailleurs. */
    @Test
    void lEcritureDansUnFilSuiveurRelaieLeSuiveurDuFil() throws IOException {
        String message = "{\"text\":\"Bravo pour ta semaine !\",\"clientId\":\"" + RESOURCE_ID + "\"}";
        for (String path : new String[] {"/messages/threads/" + USER_ID + "/follower", "/messages/threads/" + USER_ID + "/follower/read"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body(message).when().post("/api/v1" + path + "?followerId=" + FOLLOWER_ID)
                    .then().statusCode(200).body("method", equalTo("POST"));
            assertEquals("followerId=" + FOLLOWER_ID, Stub.HEADERS.get("/v1" + path).get(":query"), path);
            assertEquals(Stub.JSON.readTree(message), Stub.JSON.readTree(Stub.BODIES.get("/v1" + path)), "corps transmis tel quel");
            assertNull(Stub.HEADERS.get("/v1" + path).get("authorization"), "aucun jeton vers la messagerie");
        }
        for (String refused : new String[] {
                "/messages/threads/" + USER_ID + "/teacher?followerId=" + FOLLOWER_ID,
                "/messages/threads/" + USER_ID + "/reviewer/read?followerId=" + FOLLOWER_ID,
                "/messages/threads/" + USER_ID + "/follower?followerId=abc",
                "/messages/threads/" + USER_ID + "/follower?learnerId=" + USER_ID,
                "/messages/threads/" + USER_ID + "/follower/read?followerId=" + FOLLOWER_ID + "&before=" + BEFORE,
                "/me/followers?learnerId=" + USER_ID, "/teacher-requests?status=pending", "/assessments/mock-exams?level=B1"}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).contentType(ContentType.JSON).body(message).when().post("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        // Un canal inconnu reste inconnu.
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/messages/threads/" + USER_ID + "/parent?followerId=" + FOLLOWER_ID)
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertTrue(Stub.HEADERS.isEmpty(), "canal inconnu : aucun relais");
    }

    @Test
    void leJetonSuitLesExamensBlancsMaisNiLesSuiveursNiLAnnuaire() {
        String mock = "/assessments/mock-exams/" + MISSION_ID;
        authorized().when().get("/api/v1/assessments/mock-exams?level=B1").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"levelCode\":\"B1\",\"source\":\"mock\",\"number\":1}")
                .when().post("/api/v1/assessments/mock-exams").then().statusCode(200);
        authorized().when().get("/api/v1" + mock).then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"answers\":{}}").when().put("/api/v1" + mock + "/answers").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + mock + "/sections/sprechen/start").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"partId\":\"b1-m1-sprechen-1\",\"mimeType\":\"audio/webm\",\"size\":2048}")
                .when().post("/api/v1" + mock + "/recordings").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1" + mock + "/recordings/" + RESOURCE_ID + "/finalize").then().statusCode(200);
        for (String path : new String[] {"/v1/assessments/mock-exams", "/v1" + mock, "/v1" + mock + "/answers",
                "/v1" + mock + "/sections/sprechen/start", "/v1" + mock + "/recordings", "/v1" + mock + "/recordings/" + RESOURCE_ID + "/finalize"}) {
            assertEquals("Bearer " + TOKEN, Stub.HEADERS.get(path).get("authorization"), "jeton vers " + path);
        }
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/assessments/grading-settings/" + USER_ID).then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"selfAssessPractice\":true}")
                .when().put("/api/v1/assessments/grading-settings/" + USER_ID).then().statusCode(200);
        authorized().when().get("/api/v1/me/followers").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"email\":\"parent@example.test\",\"displayName\":\"Claire\",\"relation\":\"parent\"}")
                .when().post("/api/v1/me/followers").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"adultDeclared\":true}")
                .when().post("/api/v1/me/followed/" + RESOURCE_ID + "/accept").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"under15\":true}").when().put("/api/v1/learners/" + USER_ID + "/under-15").then().statusCode(200);
        authorized().when().get("/api/v1/tracking/followed/" + USER_ID).then().statusCode(200);
        authorized().when().get("/api/v1/teachers").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"teacherId\":\"" + USER_ID + "\"}").when().post("/api/v1/teacher-requests").then().statusCode(200);
        authorized().contentType(ContentType.JSON).body("{\"hidden\":true}").when().put("/api/v1/admin/teachers/" + USER_ID + "/directory").then().statusCode(200);
        for (String path : new String[] {"/v1/assessments/grading-settings/" + USER_ID, "/v1/me/followers", "/v1/me/followed/" + RESOURCE_ID + "/accept",
                "/v1/learners/" + USER_ID + "/under-15", "/v1/tracking/followed/" + USER_ID, "/v1/teachers", "/v1/teacher-requests",
                "/v1/admin/teachers/" + USER_ID + "/directory"}) {
            assertNull(Stub.HEADERS.get(path).get("authorization"), "aucun jeton vers " + path);
            assertNull(Stub.HEADERS.get(path).get("x-linguacap-actor-email"), "aucune adresse vers " + path);
            assertEquals(USER_ID, Stub.HEADERS.get(path).get("x-linguacap-actor"), path);
        }
    }

    @Test
    void laRemiseDUneEpreuveDExamenBlancTransmetSaCleEtNeSeRouvrePas() {
        String path = "/assessments/mock-exams/" + MISSION_ID + "/sections/lesen/submit";
        authorized().header("Idempotency-Key", "blanc-lesen-1").contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1" + path).then().statusCode(200);
        assertEquals("blanc-lesen-1", Stub.HEADERS.get("/v1" + path).get("idempotency-key"));
        Stub.HEADERS.clear();
        authorized().header("Idempotency-Key", "clé invalide").contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1" + path).then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        nothingRelayed("clé invalide");
        for (String refused : new String[] {"/sections/lesen/reopen", "/sections/muendlich/start", "/submit", "/sections/hoeren"}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{}")
                    .when().post("/api/v1/assessments/mock-exams/" + MISSION_ID + refused).then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            assertTrue(Stub.HEADERS.isEmpty(), "route absente du contrat : " + refused);
        }
    }

    /**
     * Écoles à l'inscription (EVO-098), sans session : seul q est relayé, encodé ; mise en cache une minute ; acteur
     * anonyme, ni jeton ni adresse ; secret du proxy exigé ; autre paramètre refusé sans appel.
     */
    @Test
    void lesEcolesSeCherchentSansSessionEtSeMettentEnCacheUneMinute() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .queryParam("q", "École Goethe")
                .when().get("/api/v1/public/schools")
                .then().statusCode(200).contentType(ContentType.JSON)
                .header("Cache-Control", "public, max-age=60")
                .body("[0].name", equalTo("École Goethe"));
        Map<String, String> sent = Stub.HEADERS.get("/v1/public/schools");
        assertEquals("q=%C3%89cole%20Goethe", sent.get(":query"), "texte cherché relayé encodé");
        assertEquals(INTERNAL, sent.get("x-linguacap-internal"));
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "Acteur anonyme.");
        assertNull(sent.get("authorization"), "Aucun jeton d'utilisateur ne part vers Identités.");
        assertNull(sent.get("x-linguacap-actor-email"), "Aucune adresse ne part vers Identités.");
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"), "La route publique ne vérifie aucune session.");
        assertFalse(Stub.HEADERS.containsKey("/v1/me"), "La route publique ne lit aucun profil.");
        // Sans q : relayée telle quelle (Identités répond 400 en deçà de 2 caractères).
        Stub.HEADERS.clear();
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).when().get("/api/v1/public/schools")
                .then().statusCode(200);
        assertNull(Stub.HEADERS.get("/v1/public/schools").get(":query"));
        Stub.HEADERS.clear();
        for (String refused : new String[] {"/api/v1/public/schools?page=1", "/api/v1/public/schools?q=ab&q=cd",
                "/api/v1/public/schools?q=ab&status=active", "/api/v1/public/schools?q=" + "x".repeat(81)}) {
            given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).urlEncodingEnabled(false).when().get(refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT")).header("Cache-Control", "no-store");
        }
        given().accept(ContentType.JSON).when().get("/api/v1/public/schools?q=Goethe")
                .then().statusCode(403).header("Cache-Control", "no-store");
        assertFalse(Stub.HEADERS.containsKey("/v1/public/schools"), "Aucun appel pour une requête refusée.");
    }

    @Test
    void lEcoleDUnCodeSeLitSansSessionEtUnCodeMalFormeNEstPasRelaye() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/public/schools/code/K7M2Q9XA")
                .then().statusCode(200).header("Cache-Control", "public, max-age=60").body("name", equalTo("École Goethe"));
        Map<String, String> sent = Stub.HEADERS.get("/v1/public/schools/code/K7M2Q9XA");
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "Acteur anonyme.");
        assertNull(sent.get("authorization"));
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"));
        // Code inconnu chez Identités : 404 jamais mis en cache.
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).when().get("/api/v1/public/schools/code/ZZZZZZZZ")
                .then().statusCode(404).header("Cache-Control", "no-store").body("code", equalTo("NOT_FOUND"));
        Stub.HEADERS.clear();
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).urlEncodingEnabled(false)
                .when().get("/api/v1/public/schools/code/K7M2-Q9XA")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON)
                .when().get("/api/v1/public/schools/code/K7M2Q9XA?x=1")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        given().accept(ContentType.JSON).when().get("/api/v1/public/schools/code/K7M2Q9XA")
                .then().statusCode(403);
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1/public/schools/code/K7M2Q9XA")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertTrue(Stub.HEADERS.keySet().stream().noneMatch(path -> path.startsWith("/v1/public/schools")),
                "aucun relais d'un code mal formé ni d'une requête refusée");
    }

    /**
     * EVO-108 : certificat LinguaKlar d'un code, vérifié sans session ni jeton ni adresse, acteur anonyme, mis en cache une
     * minute ; code saisi avec des espaces relayé encodé ; code mal formé, paramètre ou écriture jamais relayés.
     */
    @Test
    void leCertificatDUnCodeSeLitSansSessionEtUnCodeMalFormeNEstPasRelaye() {
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "Bearer " + TOKEN).accept(ContentType.JSON)
                .when().get("/api/v1/public/certificates/LK-B1-7KQ4-M2XA")
                .then().statusCode(200).header("Cache-Control", "public, max-age=60").body("holderName", equalTo("Léa Martin"));
        Map<String, String> sent = Stub.HEADERS.get("/v1/public/certificates/LK-B1-7KQ4-M2XA");
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "Acteur anonyme.");
        assertNull(sent.get("authorization"));
        assertNull(sent.get("x-linguacap-actor-email"));
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"));
        // Code saisi avec des espaces : relayé encodé, Identités le normalise ; inconnu ici, 404 jamais mis en cache.
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).when().get("/api/v1/public/certificates/lk b1 7kq4 m2xa")
                .then().statusCode(404).header("Cache-Control", "no-store").body("code", equalTo("NOT_FOUND"));
        assertTrue(Stub.HEADERS.containsKey("/v1/public/certificates/lk%20b1%207kq4%20m2xa"));
        Stub.HEADERS.clear();
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON).urlEncodingEnabled(false)
                .when().get("/api/v1/public/certificates/LK-B1_7KQ4")
                .then().statusCode(404).body("message", equalTo("Aucun certificat ne porte ce code."));
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON)
                .when().get("/api/v1/public/certificates/" + "A".repeat(41))
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        given().header("X-Linguacap-Origin", ORIGIN).accept(ContentType.JSON)
                .when().get("/api/v1/public/certificates/LK-B1-7KQ4-M2XA?lang=fr")
                .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
        given().accept(ContentType.JSON).when().get("/api/v1/public/certificates/LK-B1-7KQ4-M2XA").then().statusCode(403);
        given().header("X-Linguacap-Origin", ORIGIN).contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1/public/certificates/LK-B1-7KQ4-M2XA")
                .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        assertTrue(Stub.HEADERS.keySet().stream().noneMatch(path -> path.startsWith("/v1/public/certificates")),
                "aucun relais d'un code mal formé ni d'une requête refusée");
    }

    /**
     * EVO-108 à EVO-111 : certificats et demandes « Devenir professeur » vont à Identités. Le jeton part seulement avec la
     * finalisation du dépôt d'un certificat externe (Médias lit le scan avec le jeton du titulaire) et avec l'adresse signée
     * du scan pour l'administration ; jamais ailleurs, ni l'adresse vérifiée. Filtres d'état relayés, les autres refusés ;
     * routes internes et routes absentes du contrat jamais relayées.
     */
    @Test
    void lesCertificatsNeRelaientLeJetonQuAuDepotEtALaLecture() {
        String certificate = "/admin/language-certificates/" + RESOURCE_ID;
        String application = "/admin/teacher-applications/" + RESOURCE_ID;
        Map<String, String> withToken = Map.of(
                "POST /me/language-certificates/" + RESOURCE_ID + "/finalize", "{}",
                "GET " + certificate + "/file", "");
        Map<String, String> withoutToken = new LinkedHashMap<>();
        withoutToken.put("GET /me/certificates", "");
        withoutToken.put("GET /users/" + USER_ID + "/certificates", "");
        withoutToken.put("POST /me/language-certificates", "{\"organization\":\"goethe\",\"levelCode\":\"B2\","
                + "\"certificateNumber\":\"12345\",\"issuedOn\":\"2024-06-01\",\"mimeType\":\"application/pdf\",\"size\":2048}");
        withoutToken.put("DELETE /me/language-certificates/" + RESOURCE_ID, "");
        withoutToken.put("GET /admin/language-certificates", "");
        withoutToken.put("POST " + certificate + "/verify", "{}");
        withoutToken.put("POST " + certificate + "/refuse", "{\"reason\":\"Numéro introuvable.\"}");
        withoutToken.put("POST /admin/certificates/LK-B1-7KQ4-M2XA/revoke", "{\"reason\":\"Fraude.\"}");
        withoutToken.put("GET /me/teacher-application", "");
        withoutToken.put("POST /me/teacher-application", "{\"motivation\":\"J’aime transmettre.\",\"languages\":[\"de\"],"
                + "\"adult\":true}");
        withoutToken.put("GET /admin/teacher-applications", "");
        withoutToken.put("POST " + application + "/approve", "{}");
        withoutToken.put("POST " + application + "/refuse", "{\"reason\":\"Motivation trop courte.\"}");
        // EVO-142 : exemption du certificat d'un professeur et son retrait (administration).
        String exemption = "/admin/teachers/" + USER_ID + "/certificate-exemption";
        withoutToken.put("GET " + exemption, "");
        withoutToken.put("POST " + exemption, "{\"levelCode\":\"B1\",\"reason\":\"Agrégée d’allemand.\"}");
        withoutToken.put("POST " + exemption + "/revoke", "{\"reason\":\"Diplôme non confirmé.\"}");
        for (var routes : List.of(withToken, withoutToken)) {
            routes.forEach((route, body) -> {
                Stub.HEADERS.clear();
                String method = route.substring(0, route.indexOf(' '));
                String path = route.substring(route.indexOf(' ') + 1);
                var request = authorized();
                if (!body.isEmpty()) request = request.contentType(ContentType.JSON).body(body);
                request.when().request(method, "/api/v1" + path).then().statusCode(200).body("method", equalTo(method));
                Map<String, String> sent = Stub.HEADERS.get("/v1" + path);
                assertEquals(USER_ID, sent.get("x-linguacap-actor"), route);
                assertNull(sent.get("x-linguacap-actor-email"), "aucune adresse vers " + route);
                if (routes == withToken) assertEquals("Bearer " + TOKEN, sent.get("authorization"), "jeton vers " + route);
                else assertNull(sent.get("authorization"), "aucun jeton vers " + route);
            });
        }
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/admin/language-certificates?status=withdrawn").then().statusCode(200);
        assertEquals("status=withdrawn", Stub.HEADERS.get("/v1/admin/language-certificates").get(":query"));
        authorized().when().get("/api/v1/admin/teacher-applications?status=approved").then().statusCode(200);
        assertEquals("status=approved", Stub.HEADERS.get("/v1/admin/teacher-applications").get(":query"));
        for (String refused : new String[] {"/admin/language-certificates?status=expired",
                "/admin/teacher-applications?status=withdrawn", "/admin/language-certificates?userId=" + USER_ID,
                "/me/certificates?learnerId=" + USER_ID, "/users/" + USER_ID + "/certificates?status=all"}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        for (String unknown : new String[] {"GET /me/language-certificates", "GET /me/language-certificates/" + RESOURCE_ID,
                "PUT /me/teacher-application", "DELETE /me/teacher-application", "GET " + certificate,
                "DELETE " + certificate, "GET /users/" + USER_ID, "POST /users/" + USER_ID + "/certificates",
                "GET /admin/certificates/LK-B1-7KQ4-M2XA", "POST /admin/certificates/LK_B1/revoke",
                "GET " + application, "POST /internal/identity/certificates",
                "GET /internal/identity/teachers/" + USER_ID + "/teaching",
                "DELETE /admin/teachers/" + USER_ID + "/certificate-exemption",
                "PUT /admin/teachers/" + USER_ID + "/certificate-exemption",
                "GET /admin/teachers/" + USER_ID + "/certificate-exemption/revoke",
                "POST /admin/teachers/abc/certificate-exemption"}) {
            Stub.HEADERS.clear();
            String method = unknown.substring(0, unknown.indexOf(' '));
            var request = authorized();
            if (!method.equals("GET") && !method.equals("DELETE")) request = request.contentType(ContentType.JSON).body("{}");
            request.when().request(method, "/api/v1" + unknown.substring(unknown.indexOf(' ') + 1))
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            assertTrue(Stub.HEADERS.isEmpty() || Stub.HEADERS.keySet().stream()
                    .allMatch(key -> key.equals("/auth/v1/user") || key.equals("/v1/me")), "route absente : " + unknown);
        }
    }

    /**
     * Écoles avec session (EVO-098) : filtres de la recherche et de la liste de l'administration (q encodé, état strict),
     * routes d'écriture vers Identités, sans jeton ni adresse ; routes absentes du contrat refusées.
     */
    @Test
    void lesRoutesDesEcolesVontAIdentitesAvecLeursFiltres() {
        authorized().queryParam("q", "Goethe Institut").when().get("/api/v1/schools/search")
                .then().statusCode(200).header("Cache-Control", "no-store");
        assertEquals("q=Goethe%20Institut", Stub.HEADERS.get("/v1/schools/search").get(":query"));
        authorized().queryParam("q", "goe").queryParam("status", "suspended").when().get("/api/v1/admin/schools")
                .then().statusCode(200);
        assertEquals(Set.of("q=goe", "status=suspended"), Set.of(Stub.HEADERS.get("/v1/admin/schools").get(":query").split("&")));
        Stub.HEADERS.clear();
        for (String refused : new String[] {"/schools/search?status=active", "/schools/search?q=ab&q=cd",
                "/admin/schools?status=open", "/admin/schools?learnerId=" + USER_ID, "/schools/mine?q=ab",
                "/admin/schools/" + SCHOOL_ID + "?status=active"}) {
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused)
                    .then().statusCode(400).body("code", equalTo("INVALID_INPUT"));
            nothingRelayed(refused);
        }
        String school = "/schools/" + SCHOOL_ID;
        String member = "/" + RESOURCE_ID;
        Map<String, String> writes = new LinkedHashMap<>();
        writes.put("POST /schools", "{\"name\":\"École Goethe\"}");
        writes.put("POST /schools/join", "{\"code\":\"K7M2Q9XA\"}");
        writes.put("POST /schools/requests/cancel", "{}");
        writes.put("POST " + school + "/requests", "{\"message\":\"Bonjour\"}");
        writes.put("POST " + school + "/requests" + member + "/accept", "{}");
        writes.put("POST " + school + "/requests" + member + "/refuse", "{\"message\":\"Complet.\"}");
        writes.put("POST " + school + "/members" + member + "/remove", "{}");
        writes.put("POST " + school + "/leave", "{}");
        writes.put("POST " + school + "/code", "{}");
        writes.put("POST " + school + "/principal", "{\"memberId\":\"" + RESOURCE_ID + "\"}");
        writes.put("PUT " + school, "{\"description\":\"Cours du soir.\"}");
        writes.put("PUT " + school + "/settings", "{\"wallEnabled\":false}");
        writes.put("PUT " + school + "/learners/" + USER_ID + "/referent", "{\"teacherId\":\"" + RESOURCE_ID + "\"}");
        writes.put("PUT /admin/schools/" + SCHOOL_ID, "{\"name\":\"École Schiller\"}");
        for (String action : List.of("suspend", "reactivate", "deletion", "principal")) {
            writes.put("POST /admin/schools/" + SCHOOL_ID + "/" + action, "{\"reason\":\"Recette.\"}");
        }
        // EVO-103 et EVO-104 : aperçu, invitations de professeurs, réponses du professeur, retrait par l'administration.
        writes.put("GET /schools/join-impact", "");
        writes.put("GET " + school + "/teacher-invitations", "");
        writes.put("POST " + school + "/teacher-invitations", "{\"email\":\"anna@example.org\",\"displayName\":\"Anna\"}");
        writes.put("POST " + school + "/teacher-invitations" + member + "/cancel", "{}");
        writes.put("POST " + school + "/teacher-invitations" + member + "/resend", "{}");
        writes.put("GET /me/school-invitations", "");
        writes.put("POST /me/school-invitations" + member + "/accept", "{}");
        writes.put("POST /me/school-invitations" + member + "/decline", "{}");
        writes.put("POST /admin/schools/" + SCHOOL_ID + "/members" + member + "/remove", "{\"reason\":\"Recette.\"}");
        writes.forEach((route, body) -> {
            Stub.HEADERS.clear();
            String method = route.substring(0, route.indexOf(' '));
            String path = route.substring(route.indexOf(' ') + 1);
            var request = authorized();
            if (!body.isEmpty()) request = request.contentType(ContentType.JSON).body(body);
            request.when().request(method, "/api/v1" + path).then().statusCode(200).body("method", equalTo(method));
            Map<String, String> sent = Stub.HEADERS.get("/v1" + path);
            assertEquals(USER_ID, sent.get("x-linguacap-actor"), route);
            assertNull(sent.get("authorization"), "aucun jeton vers " + route);
            assertNull(sent.get("x-linguacap-actor-email"), "aucune adresse vers " + route);
        });
        for (String unknown : new String[] {"GET " + school, "DELETE " + school, "POST " + school + "/requests" + member,
                "POST " + school + "/members" + member + "/promote", "POST /admin/schools/" + SCHOOL_ID + "/restore",
                "GET /schools/" + SCHOOL_ID + "/members", "POST /schools/mine",
                "GET " + school + "/teacher-invitations" + member, "POST /me/school-invitations" + member + "/cancel",
                "POST /admin/schools/" + SCHOOL_ID + "/teacher-invitations"}) {
            Stub.HEADERS.clear();
            String method = unknown.substring(0, unknown.indexOf(' '));
            var request = authorized();
            if (!method.equals("GET") && !method.equals("DELETE")) request = request.contentType(ContentType.JSON).body("{}");
            request.when().request(method, "/api/v1" + unknown.substring(unknown.indexOf(' ') + 1))
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            assertTrue(Stub.HEADERS.isEmpty(), "route absente du contrat : " + unknown);
        }
    }

    /** Routes internes de la vague 4 (liens de suivi, synthèse, relais, sujets d'examens blancs, contrôle d'une tentative). */
    @Test
    void lesRoutesInternesDeLaVague4NeSontPasExposees() {
        for (String path : List.of("internal/identity/follow?followerId=" + USER_ID + "&learnerId=" + USER_ID,
                "internal/identity/follow-links?learnerId=" + USER_ID, "internal/learning/follow-summary?learnerId=" + USER_ID,
                "internal/learning/request-summary?learnerId=" + USER_ID, "internal/learning/handover",
                "internal/mock-exams?languageId=de&level=b1", "internal/mock-exams/" + VERSION_ID + "/subjects/1",
                "internal/mock-exams/models/" + VERSION_ID + "/1", "internal/assessments/mock-exams/" + MISSION_ID + "/check?learnerId=" + USER_ID)) {
            authorized().when().get("/api/v1/" + path).then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/" + path)
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
        }
        nothingRelayed("routes internes");
    }

    /**
     * EVO-102 : pièce d'identité d'un suiveur et mineurs. Le jeton part seulement avec la finalisation (Médias lit la pièce
     * avec le jeton du suiveur) et avec l'adresse signée de l'administration ; jamais avec la réservation, l'état, le
     * retrait, la décision ni la liste des mineurs. Le filtre d'état est relayé ; un autre est refusé.
     */
    @Test
    void lesPiecesDIdentiteNeRelaientLeJetonQuAuDepotEtALaLecture() {
        String check = "/admin/identity-checks/" + RESOURCE_ID;
        Map<String, String> withToken = Map.of(
                "POST /me/identity-document/" + RESOURCE_ID + "/finalize", "{}",
                "GET " + check + "/file", "");
        Map<String, String> withoutToken = Map.of(
                "POST /me/identity-document", "{\"mimeType\":\"application/pdf\",\"size\":2048}",
                "GET /me/identity-check", "",
                "DELETE /me/identity-check", "",
                "GET /admin/identity-checks", "",
                "POST " + check + "/verify", "{}",
                "POST " + check + "/refuse", "{\"reason\":\"Pièce illisible.\"}",
                "GET /admin/minors", "");
        for (var routes : List.of(withToken, withoutToken)) {
            routes.forEach((route, body) -> {
                Stub.HEADERS.clear();
                String method = route.substring(0, route.indexOf(' '));
                String path = route.substring(route.indexOf(' ') + 1);
                var request = authorized();
                if (!body.isEmpty()) request = request.contentType(ContentType.JSON).body(body);
                request.when().request(method, "/api/v1" + path).then().statusCode(200).body("method", equalTo(method));
                Map<String, String> sent = Stub.HEADERS.get("/v1" + path);
                assertEquals(USER_ID, sent.get("x-linguacap-actor"), route);
                assertNull(sent.get("x-linguacap-actor-email"), "aucune adresse vers " + route);
                if (routes == withToken) assertEquals("Bearer " + TOKEN, sent.get("authorization"), "jeton vers " + route);
                else assertNull(sent.get("authorization"), "aucun jeton vers " + route);
            });
        }
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/admin/identity-checks?status=refused").then().statusCode(200);
        assertEquals("status=refused", Stub.HEADERS.get("/v1/admin/identity-checks").get(":query"));
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/admin/identity-checks?status=everything").then().statusCode(400);
        nothingRelayed("filtre inconnu");
        for (String unknown : new String[] {"GET /me/identity-document", "PUT /me/identity-check",
                "DELETE " + check, "GET " + check, "POST /admin/minors", "GET /me/identity-document/" + RESOURCE_ID + "/file"}) {
            Stub.HEADERS.clear();
            String method = unknown.substring(0, unknown.indexOf(' '));
            var request = authorized();
            if (!method.equals("GET") && !method.equals("DELETE")) request = request.contentType(ContentType.JSON).body("{}");
            request.when().request(method, "/api/v1" + unknown.substring(unknown.indexOf(' ') + 1))
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            assertTrue(Stub.HEADERS.isEmpty() || Stub.HEADERS.keySet().stream()
                    .allMatch(key -> key.equals("/auth/v1/user") || key.equals("/v1/me")), "route absente : " + unknown);
        }
    }

    /** EVO-119 : choix d'aide contextuelle relayés à Suivi, sans le jeton de l'utilisateur ; aide d'identifiant invalide : 404. */
    @Test
    void lesChoixDAideSontRelayesASuivi() {
        Map<String, String> routes = new java.util.LinkedHashMap<>();
        routes.put("GET /help", "");
        routes.put("PUT /help/tips/learner-cards", "{\"choice\":\"later\"}");
        routes.put("PUT /help/settings", "{\"enabled\":false}");
        routes.put("POST /help/reset", "{}");
        routes.forEach((route, body) -> {
            Stub.HEADERS.clear();
            String method = route.substring(0, route.indexOf(' '));
            String path = route.substring(route.indexOf(' ') + 1);
            var request = authorized();
            if (!body.isEmpty()) request = request.contentType(ContentType.JSON).body(body);
            request.when().request(method, "/api/v1" + path).then().statusCode(200).body("method", equalTo(method));
            Map<String, String> sent = Stub.HEADERS.get("/v1" + path);
            assertEquals(USER_ID, sent.get("x-linguacap-actor"), route);
            assertNull(sent.get("authorization"), "aucun jeton vers " + route);
        });
        for (String refused : new String[] {"/help/tips/Learner-Cards", "/help/tips/learner--cards", "/help/tips/" + "a".repeat(61)}) {
            Stub.HEADERS.clear();
            authorized().contentType(ContentType.JSON).body("{\"choice\":\"later\"}").when().put("/api/v1" + refused)
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            nothingRelayed(refused);
        }
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/help?learnerId=" + USER_ID).then().statusCode(400);
        nothingRelayed("aide d’un autre compte");
    }

    /** EVO-127 : « Plus tard » et « Ne plus demander pour ceci » relayés à Suivi ; jamais en lecture. */
    @Test
    void leChoixSurUneDemandeDAvisEstRelayeASuivi() {
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{\"promptKey\":\"session:2026-12-22\",\"choice\":\"never\"}")
                .when().post("/api/v1/feedback/prompts/dismiss").then().statusCode(200).body("method", equalTo("POST"));
        assertNull(Stub.HEADERS.get("/v1/feedback/prompts/dismiss").get("authorization"));
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/feedback/prompts/dismiss").then().statusCode(404);
        nothingRelayed("lecture d’une route d’écriture");
    }

    /** EVO-130 : statistiques de l'élève relayées à Suivi, `learnerId` seul (élève consulté), jamais le jeton. */
    @Test
    void lesStatistiquesDeLEleveSontRelayeesASuivi() {
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/tracking/stats").then().statusCode(200);
        assertNull(Stub.HEADERS.get("/v1/tracking/stats").get("authorization"));
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/tracking/stats?learnerId=" + USER_ID).then().statusCode(200);
        assertEquals("learnerId=" + USER_ID, Stub.HEADERS.get("/v1/tracking/stats").get(":query"));
        for (String refused : new String[] {"/tracking/stats?learnerId=abc", "/tracking/stats?period=month",
                "/tracking/stats?learnerId=" + USER_ID + "&learnerId=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused).then().statusCode(400);
            nothingRelayed(refused);
        }
        Stub.HEADERS.clear();
        authorized().contentType(ContentType.JSON).body("{}").when().post("/api/v1/tracking/stats").then().statusCode(404);
    }

    /**
     * Lot C (EVO-122, EVO-126) : quiz en direct relayés à Évaluations (LiveRoutes), jamais avec le jeton de l'utilisateur ;
     * filtres de la bibliothèque et des parties passées relayés tels quels, tout autre filtre refusé sans relais.
     */
    @Test
    void lesQuizEnDirectSontRelayesAuxEvaluationsSansLeJeton() {
        String quiz = "/live/quizzes/" + RESOURCE_ID;
        String game = "/live/games/" + MISSION_ID;
        Map<String, String> routes = new java.util.LinkedHashMap<>();
        routes.put("GET /live/quizzes", "");
        routes.put("POST /live/quizzes", "{\"title\":\"Quiz\"}");
        routes.put("POST /live/quizzes/generate", "{\"levelCode\":\"A1\",\"count\":10}");
        routes.put("GET " + quiz, "");
        routes.put("PUT " + quiz, "{\"version\":1}");
        routes.put("POST " + quiz + "/archive", "{}");
        routes.put("POST " + quiz + "/duplicate", "{}");
        routes.put("GET " + quiz + "/history", "");
        routes.put("POST /live/games", "{\"quizId\":\"" + RESOURCE_ID + "\"}");
        routes.put("GET /live/games", "");
        routes.put("GET /live/games/current", "");
        routes.put("GET /live/games/scopes", "");
        routes.put("POST /live/games/join", "{\"code\":\"123456\"}");
        routes.put("GET " + game, "");
        routes.put("POST " + game + "/start", "{}");
        routes.put("POST " + game + "/next", "{\"force\":true}");
        routes.put("POST " + game + "/cancel", "{}");
        routes.put("POST " + game + "/answers", "{\"questionIndex\":0,\"optionId\":\"a\"}");
        routes.put("POST " + game + "/players/" + USER_ID + "/remove", "{}");
        routes.put("GET " + game + "/results", "");
        // EVO-140 : quiz LinguaKlar d'un niveau ; EVO-141 : parties rapides.
        String linguaklar = "/live/linguaklar/" + MISSION_ID;
        String match = "/live/matches/" + RESOURCE_ID;
        routes.put("GET /live/linguaklar", "");
        routes.put("POST " + linguaklar + "/join", "{}");
        routes.put("POST " + linguaklar + "/replay", "{}");
        routes.put("GET " + linguaklar + "/rankings", "");
        routes.put("GET /live/linguaklar/admin", "");
        routes.put("POST /live/linguaklar/admin/preview", "{\"levelCode\":\"A2\"}");
        routes.put("POST /live/linguaklar/admin", "{\"levelCode\":\"A2\"}");
        routes.put("POST /live/linguaklar/admin/" + MISSION_ID + "/cancel", "{}");
        routes.put("POST /live/matches", "{\"clientId\":\"" + RESOURCE_ID + "\"}");
        routes.put("GET " + match, "");
        routes.put("POST " + match + "/wait", "{}");
        routes.put("POST " + match + "/join", "{}");
        routes.put("POST " + match + "/leave", "{}");
        routes.put("POST " + match + "/ghost", "{}");
        routes.put("GET " + match + "/invitation", "");
        // EVO-154/155 : défi en direct (même lancement, avec opponentId), refus, quiz en solo.
        routes.put("POST /live/matches/solo", "{\"questionCount\":5}");
        routes.put("POST " + match + "/decline", "{}");
        routes.forEach((route, body) -> {
            Stub.HEADERS.clear();
            String method = route.substring(0, route.indexOf(' '));
            String path = route.substring(route.indexOf(' ') + 1);
            var request = authorized();
            if (!body.isEmpty()) request = request.contentType(ContentType.JSON).body(body);
            request.when().request(method, "/api/v1" + path).then().statusCode(200).body("method", equalTo(method));
            Map<String, String> sent = Stub.HEADERS.get("/v1" + path);
            assertEquals(USER_ID, sent.get("x-linguacap-actor"), route);
            assertNull(sent.get("authorization"), "aucun jeton vers " + route);
            assertNull(sent.get("idempotency-key"), route);
        });
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/live/quizzes?scope=school").then().statusCode(200);
        assertEquals("scope=school", Stub.HEADERS.get("/v1/live/quizzes").get(":query"));
        Stub.HEADERS.clear();
        authorized().when().get("/api/v1/live/games?scopeKind=class&scopeId=" + SCHOOL_ID + "&status=finished").then().statusCode(200);
        assertTrue(Stub.HEADERS.get("/v1/live/games").get(":query").contains("status=finished"));
        for (String refused : new String[] {"/live/quizzes?scope=all", "/live/games?status=lobby",
                "/live/games?scopeId=abc", "/live/games/current?learnerId=" + USER_ID, "/live/linguaklar?level=A1",
                "/live/matches/" + RESOURCE_ID + "?as=" + USER_ID}) {
            Stub.HEADERS.clear();
            authorized().urlEncodingEnabled(false).when().get("/api/v1" + refused).then().statusCode(400);
            nothingRelayed(refused);
        }
        for (String unknown : new String[] {"DELETE " + quiz, "PUT " + game, "GET /live/games/join", "POST " + quiz,
                "GET /live/quizzes/generate", "POST " + game + "/players/" + USER_ID, "POST /live/linguaklar",
                "GET /live/matches", "DELETE /live/matches/" + RESOURCE_ID, "GET /live/linguaklar/" + MISSION_ID,
                "POST /live/linguaklar/admin/" + MISSION_ID, "GET /live/matches/solo", "GET " + match + "/decline"}) {
            Stub.HEADERS.clear();
            String method = unknown.substring(0, unknown.indexOf(' '));
            var request = authorized();
            if (!method.equals("GET") && !method.equals("DELETE")) request = request.contentType(ContentType.JSON).body("{}");
            request.when().request(method, "/api/v1" + unknown.substring(unknown.indexOf(' ') + 1))
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            nothingRelayed(unknown);
        }
    }

    /** EVO-156 : les banques de quiz vont au Catalogue sans le jeton ; l'import avec la clé de contenu, à sa route interne. */
    @Test
    void lesBanquesDeQuizSontRelayeesAuCatalogueEtLaCleDeContenuASaRouteInterne() {
        String bank = "/catalogue/quiz-banks/" + RESOURCE_ID;
        Map<String, String> routes = new java.util.LinkedHashMap<>();
        routes.put("GET /catalogue/quiz-banks", "");
        routes.put("POST /catalogue/quiz-banks", "{\"levelId\":\"a1\"}");
        routes.put("GET " + bank, "");
        routes.put("PUT " + bank, "{\"title\":\"Quiz LinguaKlar · A1\",\"questions\":[],\"revision\":2}");
        routes.put("DELETE " + bank, "");
        routes.put("POST " + bank + "/publish", "{}");
        routes.put("POST " + bank + "/restore", "{}");
        routes.put("POST /catalogue/quiz-banks/import", "{\"bank\":{\"levelId\":\"a1\"},\"dryRun\":true}");
        routes.forEach((route, body) -> {
            Stub.HEADERS.clear();
            String method = route.substring(0, route.indexOf(' '));
            String path = route.substring(route.indexOf(' ') + 1);
            var request = authorized();
            if (!body.isEmpty()) request = request.contentType(ContentType.JSON).body(body);
            request.when().request(method, "/api/v1" + path).then().statusCode(200).body("method", equalTo(method));
            Map<String, String> sent = Stub.HEADERS.get("/v1" + path);
            assertEquals(USER_ID, sent.get("x-linguacap-actor"), route);
            assertNull(sent.get("authorization"), "aucun jeton vers " + route);
        });

        // Clé de contenu : ni session ni profil ; relayée à la route interne du Catalogue, acteur anonyme.
        String key = "cle-de-contenu-de-test-0123456789abcdefghij";
        Stub.HEADERS.clear();
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "ContentKey " + key).accept(ContentType.JSON)
                .contentType(ContentType.JSON).body("{\"bank\":{\"levelId\":\"a1\"},\"publish\":true}")
                .when().post("/api/v1/catalogue/quiz-banks/import")
                .then().statusCode(200).header("Cache-Control", "no-store").body("method", equalTo("POST"));
        Map<String, String> sent = Stub.HEADERS.get("/v1/internal/quiz-banks/import");
        assertNotNull(sent, "relais à la route interne");
        assertEquals("Bearer " + key, sent.get("authorization"), "la clé part seulement vers le Catalogue");
        assertEquals(INTERNAL, sent.get("x-linguacap-internal"));
        assertEquals("00000000-0000-0000-0000-000000000000", sent.get("x-linguacap-actor"), "acteur anonyme");
        assertTrue(Stub.BODIES.get("/v1/internal/quiz-banks/import").contains("\"publish\":true"), "corps relayé tel quel");
        assertFalse(Stub.HEADERS.containsKey("/auth/v1/user"), "aucune session vérifiée");
        assertFalse(Stub.HEADERS.containsKey("/v1/me"), "aucun profil lu");
        assertFalse(Stub.HEADERS.containsKey("/v1/catalogue/quiz-banks/import"));

        // Refus : sans le secret du relais web, avec un paramètre, une clé mal formée ou un corps qui n'est pas un objet.
        Stub.HEADERS.clear();
        given().header("Authorization", "ContentKey " + key).contentType(ContentType.JSON).body("{}")
                .when().post("/api/v1/catalogue/quiz-banks/import").then().statusCode(403);
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "ContentKey " + key).contentType(ContentType.JSON)
                .body("{}").when().post("/api/v1/catalogue/quiz-banks/import?dryRun=true").then().statusCode(400);
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "ContentKey deux mots").contentType(ContentType.JSON)
                .body("{}").when().post("/api/v1/catalogue/quiz-banks/import").then().statusCode(401)
                .body("code", equalTo("UNAUTHENTICATED"));
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "ContentKey " + key).contentType(ContentType.JSON)
                .body("[]").when().post("/api/v1/catalogue/quiz-banks/import").then().statusCode(400);
        assertTrue(Stub.HEADERS.isEmpty(), "aucun relais pour une requête refusée : " + Stub.HEADERS.keySet());

        // La clé n'ouvre aucune autre route : elle n'est pas une session.
        given().header("X-Linguacap-Origin", ORIGIN).header("Authorization", "ContentKey " + key).accept(ContentType.JSON)
                .when().get("/api/v1/catalogue/quiz-banks").then().statusCode(401);
        nothingRelayed("clé de contenu sur une autre route");

        for (String unknown : new String[] {"GET /catalogue/quiz-banks/import", "PUT /catalogue/quiz-banks",
                "DELETE /catalogue/quiz-banks", "POST " + bank, "POST " + bank + "/retire", "GET /catalogue/quiz-banks/a1"}) {
            Stub.HEADERS.clear();
            String method = unknown.substring(0, unknown.indexOf(' '));
            var request = authorized();
            if (!method.equals("GET") && !method.equals("DELETE")) request = request.contentType(ContentType.JSON).body("{}");
            request.when().request(method, "/api/v1" + unknown.substring(unknown.indexOf(' ') + 1))
                    .then().statusCode(404).body("code", equalTo("NOT_FOUND"));
            nothingRelayed(unknown);
        }
    }
}
