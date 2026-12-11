package org.linguacap.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

import jakarta.ws.rs.WebApplicationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.jboss.logging.MDC;
import org.junit.jupiter.api.Test;

/** Travaux lancés tout de suite et attendus plus tard : résultat, erreur relancée telle quelle, requête suivie. */
class ParallelTest {
    @Test
    void unTravailLancéAvancePendantQueLaRequêteContinue() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CompletableFuture<String> task = Parallel.start(() -> {
            started.countDown();
            try {
                release.await(5, TimeUnit.SECONDS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
            return "lu";
        });
        assertEquals(true, started.await(5, TimeUnit.SECONDS), "Le travail démarre sans attendre join");
        release.countDown();
        assertEquals("lu", Parallel.join(task));
    }

    @Test
    void lErreurDuTravailEstRelancéeTelleQuelle() {
        WebApplicationException refused = HttpError.forbidden("Refusé.");
        CompletableFuture<Object> task = Parallel.start(() -> {
            throw refused;
        });
        assertSame(refused, assertThrows(WebApplicationException.class, () -> Parallel.join(task)));
    }

    @Test
    void lIdentifiantDeLaRequêteSuitLeTravail() {
        MDC.put(RequestLog.KEY, "req-parallele");
        try {
            assertEquals("req-parallele", Parallel.join(Parallel.start(() -> String.valueOf(MDC.get(RequestLog.KEY)))));
        } finally {
            MDC.remove(RequestLog.KEY);
        }
    }
}
