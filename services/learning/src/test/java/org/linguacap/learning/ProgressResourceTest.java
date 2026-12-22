package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.linguacap.common.Actor;
import org.linguacap.learning.ProgressResource.Count;
import org.linguacap.learning.ProgressResource.ProgressRequest;
import org.linguacap.learning.ProgressResource.StepCount;

/** Avancement des parcours en cours pour le classement des écoles (EVO-101, plan écoles §5). */
class ProgressResourceTest {
    private static int status(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void pourcentageArrondiSurLesSeancesPrevuesEtZeroSansSeance() {
        assertEquals(0, ProgressResource.percent(0, 0));
        assertEquals(0, ProgressResource.percent(3, 0), "rien de prévu : 0, jamais une division par zéro");
        assertEquals(0, ProgressResource.percent(0, 12));
        assertEquals(33, ProgressResource.percent(1, 3));
        assertEquals(67, ProgressResource.percent(2, 3));
        assertEquals(50, ProgressResource.percent(1, 2));
        assertEquals(1, ProgressResource.percent(1, 200), "0,5 s'arrondit à 1");
        assertEquals(100, ProgressResource.percent(5, 5));
        assertEquals(100, ProgressResource.percent(6, 5), "jamais plus de 100");
    }

    @Test
    void toutLeParcoursVersLeNiveauViseNiveauxTerminesOuvertsEtAVenir() {
        // A2 terminé (10 séances faites), B1 en cours (3 sur 12), B2 à venir (15 séances projetées).
        List<StepCount> steps = List.of(new StepCount("A2", "completed", true, 10, 10),
                new StepCount("B1", "active", true, 12, 3), new StepCount("B2", "planned", false, 0, 0));
        Map<String, Integer> projected = Map.of("B1", 14, "B2", 15);
        Count count = ProgressResource.count(steps, projected);
        assertEquals(13, count.done());
        assertEquals(37, count.planned(), "les séances projetées d'un niveau ouvert sont ignorées : ses vraies séances comptent");
        assertEquals(35, ProgressResource.percent(count.done(), count.planned()));
    }

    @Test
    void planningAncienSansNiveauRattacheAuNiveauEnCoursSinonAuPremier() {
        Map<String, Integer> projected = new HashMap<>();
        projected.put(null, 8);
        // Aucun niveau ouvert : les séances sans niveau vont au premier niveau du parcours.
        Count waiting = ProgressResource.count(List.of(new StepCount("B1", "planned", false, 0, 0),
                new StepCount("B2", "planned", false, 0, 0)), projected);
        assertEquals(new Count(0, 8), waiting);
        // Niveau en cours ouvert : ses vraies séances comptent, les séances projetées sans niveau sont les siennes.
        Count running = ProgressResource.count(List.of(new StepCount("B1", "active", true, 6, 2),
                new StepCount("B2", "planned", false, 0, 0)), projected);
        assertEquals(new Count(2, 6), running);
        assertEquals(new Count(0, 0), ProgressResource.count(List.of(), Map.of()));
    }

    @Test
    void demandeBorneeA500ElevesValidesSansDoublon() {
        assertEquals(400, status(() -> ProgressResource.requested(null)));
        assertEquals(400, status(() -> ProgressResource.requested(new ProgressRequest(null))));
        assertEquals(400, status(() -> ProgressResource.requested(new ProgressRequest(List.of("pas-un-identifiant")))));
        List<String> tooMany = IntStream.range(0, ProgressResource.MAX_LEARNERS + 1)
                .mapToObj(index -> UUID.randomUUID().toString()).toList();
        assertEquals(400, status(() -> ProgressResource.requested(new ProgressRequest(tooMany))));
        List<String> exactly = new ArrayList<>(tooMany.subList(0, ProgressResource.MAX_LEARNERS));
        assertEquals(ProgressResource.MAX_LEARNERS, ProgressResource.requested(new ProgressRequest(exactly)).size());

        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        assertEquals(List.of(first, second), List.copyOf(ProgressResource.requested(new ProgressRequest(
                List.of(first.toString(), second.toString(), first.toString())))));
    }

    @Test
    void niveauEnCoursEtapeActiveSinonPremierNiveauPrevu() {
        // EVO-120 : même règle que LearnerPathsResource.currentLevel, niveaux dans l'ordre des rangs.
        assertEquals("B1", ProgressResource.currentLevel(List.of(new StepCount("A2", "completed", true, 10, 10),
                new StepCount("B1", "active", true, 12, 3), new StepCount("B2", "planned", false, 0, 0))));
        assertEquals("A2", ProgressResource.currentLevel(List.of(new StepCount("A2", "planned", false, 0, 0),
                new StepCount("B1", "planned", false, 0, 0))), "aucune étape active : le premier niveau prévu");
        assertEquals(null, ProgressResource.currentLevel(List.of(new StepCount("A2", "completed", true, 4, 4))),
                "tout est terminé : aucun niveau en cours");
        assertEquals(null, ProgressResource.currentLevel(List.of()));
    }

    @Test
    void routeInterneSousSecretEtListeVideSansLireLaBase() {
        ProgressResource resource = new ProgressResource();
        List<Boolean> checked = new ArrayList<>();
        resource.actor = new Actor() {
            @Override
            public UUID id() {
                checked.add(true);
                return UUID.randomUUID();
            }
        };
        assertTrue(resource.progress(new ProgressRequest(List.of())).isEmpty());
        assertEquals(List.of(true), checked, "l'appel interne est vérifié (secret et auteur) avant tout");
    }
}
