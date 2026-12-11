package org.linguacap.common;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.function.Function;
import org.jboss.logging.MDC;

/**
 * Travaux indépendants d'une même requête (lectures vers un service, signatures d'adresses), faits en parallèle sur des
 * fils virtuels au lieu de l'un après l'autre. L'identifiant de la requête en cours suit chaque travail (journaux et
 * appels internes corrélés).
 */
public final class Parallel {
    private static final ExecutorService WORKERS = Executors.newVirtualThreadPerTaskExecutor();

    private Parallel() {}

    /**
     * Applique {@code work} à chaque élément, au plus {@code max} à la fois : résultats dans l'ordre des éléments. La
     * première erreur dans l'ordre des éléments est relancée telle quelle, après la fin de tous les travaux lancés.
     */
    public static <T, R> List<R> map(List<T> items, Function<T, R> work, int max) {
        if (items.size() < 2) {
            List<R> results = new ArrayList<>(items.size());
            for (T item : items) results.add(work.apply(item));
            return results;
        }
        String requestId = RequestLog.active();
        Semaphore slots = new Semaphore(Math.max(1, max));
        List<CompletableFuture<R>> tasks = items.stream().map(item -> CompletableFuture.supplyAsync(() -> {
            slots.acquireUninterruptibly();
            if (!requestId.isEmpty()) MDC.put(RequestLog.KEY, requestId);
            try {
                return work.apply(item);
            } finally {
                MDC.remove(RequestLog.KEY);
                slots.release();
            }
        }, WORKERS)).toList();
        CompletableFuture.allOf(tasks.toArray(CompletableFuture[]::new)).exceptionally(failure -> null).join();
        List<R> results = new ArrayList<>(items.size());
        for (CompletableFuture<R> task : tasks) {
            try {
                results.add(task.join());
            } catch (CompletionException failure) {
                if (failure.getCause() instanceof RuntimeException cause) throw cause;
                if (failure.getCause() instanceof Error error) throw error;
                throw failure;
            }
        }
        return results;
    }
}
