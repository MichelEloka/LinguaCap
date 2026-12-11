package org.linguacap.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import jakarta.ws.rs.WebApplicationException;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class ServiceClientTest {
    private static ServiceClient client(boolean cloudRun, String secret) {
        var client = new ServiceClient();
        client.json = new ObjectMapper();
        client.cloudRun = cloudRun;
        client.secret = Optional.ofNullable(secret);
        return client;
    }

    private static int refusal(ServiceClient client, String baseUrl, String path) {
        var error = assertThrows(WebApplicationException.class, () -> client.exchange(
                baseUrl, path, "GET", UUID.randomUUID(), null, "", "", false, "requete-test"));
        return error.getResponse().getStatus();
    }

    @Test
    void exigeHttpsSurCloudRun() {
        assertEquals(503, refusal(client(true, "interne"), "http://linguacap-identity.example.run.app", "/v1/me"));
    }

    @Test
    void limiteLesCheminsAuxRoutesInternesVersionnees() {
        var client = client(false, "interne");
        assertEquals(503, refusal(client, "https://identity.example.test", "/admin"));
        assertEquals(503, refusal(client, "https://identity.example.test", "/q/metrics"));
    }

    @Test
    void refuseLesAdressesAvecIdentifiants() {
        assertEquals(503, refusal(client(false, "interne"), "https://user:pass@identity.example.test", "/v1/me"));
    }

    @Test
    void refuseDAppelerSansSecretInterne() {
        assertEquals(503, refusal(client(false, null), "https://identity.example.test", "/v1/me"));
    }

    /** Service simulé : chaque chemin répond le statut demandé (ou 200), après une courte attente. */
    private static HttpServer stub(Map<String, Deque<Integer>> statuses, AtomicInteger calls, AtomicInteger concurrent,
                                   AtomicInteger peak) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/", exchange -> {
            calls.incrementAndGet();
            peak.accumulateAndGet(concurrent.incrementAndGet(), Math::max);
            try {
                Thread.sleep(50);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            String path = exchange.getRequestURI().getPath();
            Deque<Integer> queue = statuses.get(path);
            Integer next = queue == null ? null : queue.poll();
            int status = next == null ? 200 : next;
            byte[] body = ("{\"path\":\"" + path + "\"}").getBytes(StandardCharsets.UTF_8);
            concurrent.decrementAndGet();
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        return server;
    }

    @Test
    void uneLectureRefuseeParLeFrontalEstTenteeUneSecondeFois() throws IOException {
        var calls = new AtomicInteger();
        Map<String, Deque<Integer>> statuses = new ConcurrentHashMap<>();
        statuses.put("/v1/lecture", new ArrayDeque<>(List.of(502)));
        statuses.put("/v1/ecriture", new ArrayDeque<>(List.of(502)));
        HttpServer server = stub(statuses, calls, new AtomicInteger(), new AtomicInteger());
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            var client = client(false, "interne");
            assertEquals(200, client.exchange(base, "/v1/lecture", "GET", UUID.randomUUID(), null, "", "", false, "r").status());
            assertEquals(2, calls.get(), "lecture : seconde tentative");
            calls.set(0);
            var refused = assertThrows(WebApplicationException.class, () -> client.exchange(base, "/v1/ecriture", "POST",
                    UUID.randomUUID(), Map.of(), "", "", false, "r"));
            assertEquals(503, refused.getResponse().getStatus());
            assertEquals(1, calls.get(), "écriture : jamais rejouée");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void lesLecturesGroupeesSeFontEnParalleleEtGardentLOrdre() throws IOException {
        var calls = new AtomicInteger();
        var concurrent = new AtomicInteger();
        var peak = new AtomicInteger();
        HttpServer server = stub(new ConcurrentHashMap<>(), calls, concurrent, peak);
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            List<String> paths = IntStream.rangeClosed(1, 10).mapToObj(index -> "/v1/activite-" + index).toList();
            List<JsonNode> results = client(false, "interne").requestAll(base, paths, UUID.randomUUID());
            assertEquals(paths, results.stream().map(result -> result.path("path").asText()).toList());
            assertEquals(10, calls.get());
            assertTrue(peak.get() > 1, "plusieurs lectures à la fois");
            assertTrue(peak.get() <= ServiceClient.PARALLEL_READS, "au plus quatre à la fois");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void uneErreurDUneLectureGroupeeEstRelancee() throws IOException {
        Map<String, Deque<Integer>> statuses = new ConcurrentHashMap<>();
        statuses.put("/v1/activite-2", new ArrayDeque<>(List.of(404)));
        HttpServer server = stub(statuses, new AtomicInteger(), new AtomicInteger(), new AtomicInteger());
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            var failure = assertThrows(WebApplicationException.class, () -> client(false, "interne")
                    .requestAll(base, List.of("/v1/activite-1", "/v1/activite-2", "/v1/activite-3"), UUID.randomUUID()));
            assertEquals(404, failure.getResponse().getStatus());
        } finally {
            server.stop(0);
        }
    }
}
