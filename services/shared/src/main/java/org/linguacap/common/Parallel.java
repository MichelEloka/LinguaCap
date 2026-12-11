package org.linguacap.common;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.function.Function;
import java.util.function.Supplier;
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
     * Lance {@code work} tout de suite sur un fil virtuel (identifiant de la requête transmis) : la requête fait autre
     * chose pendant ce temps, puis attend le résultat avec {@link #join}.
     */
    public static <R> CompletableFuture<R> start(Supplier<R> work) {
        String requestId = RequestLog.active();
        return CompletableFuture.supplyAsync(() -> {
            if (!requestId.isEmpty()) MDC.put(RequestLog.KEY, requestId);
            try {
                return work.get();
            } finally {
                MDC.remove(RequestLog.KEY);
            }
        }, WORKERS);
    }

    /** Résultat d'un travail lancé par {@link #start} ; son erreur est relancée telle quelle. */
    public static <R> R join(CompletableFuture<R> task) {
        try {
            return task.join();
        } catch (CompletionException failure) {
            if (failure.getCause() instanceof RuntimeException cause) throw cause;
            if (failure.getCause() instanceof Error error) throw error;
            throw failure;
        }
    }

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
        for (CompletableFuture<R> task : tasks) results.add(join(task));
        return results;
    }
}
