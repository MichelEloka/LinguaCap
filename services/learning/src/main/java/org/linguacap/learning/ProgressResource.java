package org.linguacap.learning;

import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.sql.Array;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Avancement des parcours en cours d'un lot d'élèves (EVO-101, plan écoles §5) : route interne appelée par Suivi avec
 * le secret interne (non exposée par la passerelle), pour le classement par niveau visé et la liste des camarades
 * d'une école. Suivi décide qui voit quoi (membres de l'école) ; Apprentissage ne sert que des chiffres, lus en base :
 * niveaux de départ et visé, séances terminées et prévues sur tout le parcours en cours, pourcentage. Un élève sans
 * parcours en cours (aucun, brouillon, terminé, arrêté) est absent de la réponse.
 * <p>
 * Séances comptées comme sur la vue du parcours (GET /learning/path) : séances en vigueur de chaque niveau ouvert ou
 * terminé (une séance terminée reste comptée même replanifiée), séances projetées des niveaux à venir dans le dernier
 * planning validé.
 */
@Path("/v1/internal/learning/progress")
@Produces(MediaType.APPLICATION_JSON)
public class ProgressResource {
    static final int MAX_LEARNERS = 500;
    private static final Logger LOG = Logger.getLogger(ProgressResource.class);

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public List<LearnerProgress> progress(ProgressRequest request) {
        actor.id();
        Set<UUID> learnerIds = requested(request);
        if (learnerIds.isEmpty()) return List.of();
        try (Connection connection = dataSource.getConnection()) {
            return read(connection, learnerIds);
        } catch (SQLException error) {
            LOG.errorf("Learner progress read failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("L’avancement des élèves est temporairement indisponible.");
        }
    }

    /** Élèves demandés, sans doublon, dans l'ordre de la demande : 500 au plus, identifiants valides (400 sinon). */
    static Set<UUID> requested(ProgressRequest request) {
        if (request == null || request.learnerIds() == null) throw HttpError.badRequest("Indiquez les élèves.");
        if (request.learnerIds().size() > MAX_LEARNERS) {
            throw HttpError.badRequest("Demandez l’avancement de " + MAX_LEARNERS + " élèves au plus à la fois.");
        }
        Set<UUID> ids = new LinkedHashSet<>();
        for (String id : request.learnerIds()) ids.add(LearnerAccess.parse(id));
        return ids;
    }

    /** Avancement des élèves qui ont un parcours en cours, dans l'ordre de la demande. */
    static List<LearnerProgress> read(Connection connection, Set<UUID> learnerIds) throws SQLException {
        Map<UUID, ActivePath> paths = activePaths(connection, learnerIds);
        if (paths.isEmpty()) return List.of();
        Map<UUID, List<StepCount>> steps = new HashMap<>();
        Map<UUID, Map<String, Integer>> projected = new HashMap<>();
        Array pathIds = connection.createArrayOf("uuid", paths.values().stream().map(ActivePath::id).toArray());
        try {
            try (var query = connection.prepareStatement("""
                    select s.path_id, s.level_code, s.status, s.enrollment_id is not null as opened,
                           count(se.id) filter (where se.superseded_at is null or se.completed_at is not null) as planned,
                           count(se.id) filter (where se.completed_at is not null) as done
                    from learning.path_steps s
                    left join learning.sessions se on se.enrollment_id = s.enrollment_id
                    where s.path_id = any (?) and s.status <> 'withdrawn'
                    group by s.id, s.path_id, s.rank, s.level_code, s.status, s.enrollment_id
                    order by s.path_id, s.rank
                    """)) {
                query.setArray(1, pathIds);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        steps.computeIfAbsent(rows.getObject("path_id", UUID.class), id -> new ArrayList<>())
                                .add(new StepCount(rows.getString("level_code"), rows.getString("status"),
                                        rows.getBoolean("opened"), rows.getInt("planned"), rows.getInt("done")));
                    }
                }
            }
            // Séances projetées des niveaux à venir : dernier planning validé, comptées par niveau sans lire le plan.
            try (var query = connection.prepareStatement("""
                    select v.path_id, session.value ->> 'levelCode' as level_code, count(*) as sessions
                    from (select distinct on (path_id) path_id, plan from learning.path_revisions
                          where path_id = any (?) and status = 'validated'
                          order by path_id, number desc) v
                    cross join lateral jsonb_array_elements(case when jsonb_typeof(v.plan -> 'sessions') = 'array'
                                                                 then v.plan -> 'sessions' else '[]'::jsonb end)
                        as session(value)
                    group by v.path_id, session.value ->> 'levelCode'
                    """)) {
                query.setArray(1, pathIds);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        projected.computeIfAbsent(rows.getObject("path_id", UUID.class), id -> new HashMap<>())
                                .put(rows.getString("level_code"), rows.getInt("sessions"));
                    }
                }
            }
        } finally {
            pathIds.free();
        }
        List<LearnerProgress> progress = new ArrayList<>();
        for (UUID learnerId : learnerIds) {
            ActivePath path = paths.get(learnerId);
            if (path == null) continue;
            List<StepCount> pathSteps = steps.getOrDefault(path.id(), List.of());
            Count count = count(pathSteps, projected.getOrDefault(path.id(), Map.of()));
            progress.add(new LearnerProgress(learnerId, path.targetLevel(), path.startLevel(), currentLevel(pathSteps),
                    count.done(), count.planned(), percent(count.done(), count.planned())));
        }
        return progress;
    }

    /** Parcours en cours de chaque élève (le plus récent s'il y en avait plusieurs). */
    private static Map<UUID, ActivePath> activePaths(Connection connection, Set<UUID> learnerIds) throws SQLException {
        Map<UUID, ActivePath> paths = new LinkedHashMap<>();
        Array ids = connection.createArrayOf("uuid", learnerIds.toArray());
        try (var query = connection.prepareStatement("""
                select distinct on (learner_id) id, learner_id, start_level, target_level
                from learning.paths where learner_id = any (?) and status = 'active'
                order by learner_id, created_at desc
                """)) {
            query.setArray(1, ids);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learnerId = rows.getObject("learner_id", UUID.class);
                    paths.put(learnerId, new ActivePath(rows.getObject("id", UUID.class), rows.getString("start_level"),
                            rows.getString("target_level")));
                }
            }
        } finally {
            ids.free();
        }
        return paths;
    }

    /**
     * Séances terminées et prévues sur tout le parcours (steps dans l'ordre des rangs) : séances réelles d'un niveau
     * ouvert ou terminé ; séances projetées d'un niveau à venir (projected : niveau → séances du dernier planning
     * validé ; clé null pour un planning ancien sans niveau, rattaché au niveau en cours, sinon au premier niveau).
     */
    static Count count(List<StepCount> steps, Map<String, Integer> projected) {
        String fallback = steps.stream().filter(step -> "active".equals(step.status())).map(StepCount::levelCode)
                .findFirst().orElse(steps.isEmpty() ? null : steps.get(0).levelCode());
        int unlabelled = 0;
        for (Map.Entry<String, Integer> entry : projected.entrySet()) {
            if (entry.getKey() == null) unlabelled += entry.getValue();
        }
        int planned = 0;
        int done = 0;
        for (StepCount step : steps) {
            if (step.opened()) {
                planned += step.planned();
                done += step.done();
                continue;
            }
            planned += projected.getOrDefault(step.levelCode(), 0);
            if (step.levelCode().equals(fallback)) planned += unlabelled;
        }
        return new Count(done, planned);
    }

    /**
     * Niveau en cours (EVO-120, classes « par niveau atteint ») : même règle que {@link LearnerPathsResource#currentLevel},
     * sur les niveaux dans l'ordre des rangs : niveau de l'étape active ; sans étape active, le premier niveau prévu ;
     * sinon null.
     */
    static String currentLevel(List<StepCount> steps) {
        String planned = null;
        for (StepCount step : steps) {
            if ("active".equals(step.status())) return step.levelCode();
            if (planned == null && "planned".equals(step.status())) planned = step.levelCode();
        }
        return planned;
    }

    /** round(100 × terminées / prévues), 0 sans séance prévue, 100 au plus. */
    static int percent(int done, int planned) {
        if (planned <= 0) return 0;
        return (int) Math.min(100, Math.round(100.0 * Math.max(0, done) / planned));
    }

    record ActivePath(UUID id, String startLevel, String targetLevel) {}

    /** Niveau du parcours : opened (inscription ouverte) ; planned et done : séances réelles, 0 pour un niveau à venir. */
    record StepCount(String levelCode, String status, boolean opened, int planned, int done) {}

    record Count(int done, int planned) {}

    public record ProgressRequest(List<String> learnerIds) {}

    /**
     * Avancement d'un élève sur son parcours en cours (progressPercent : 0 à 100) ; currentLevel : niveau en cours
     * (EVO-120, ajout compatible : étape active, sinon premier niveau prévu), ou null.
     */
    public record LearnerProgress(UUID learnerId, String targetLevel, String startLevel, String currentLevel,
                                  int sessionsDone, int sessionsPlanned, int progressPercent) {}
}
