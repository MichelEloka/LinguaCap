package org.linguacap.catalogue;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Array;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.linguacap.catalogue.QuestionViews.View;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.Mission;
import org.linguacap.catalogue.VersionDocument.MockFormat;
import org.linguacap.catalogue.VersionDocument.PracticeSection;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Parcours versionnés : langue → niveau → version → modules → activités (DEV-025).
 * Les versions publiées sont attribuables. Une version retirée reste lisible pour les élèves déjà inscrits.
 * Genres (EVO-045) : GET /tracks ne liste que les cours, sauf demande explicite d'Apprentissage (?kind=practice ou
 * certification, espace exercices) ; les routes internes de parcours servent ces genres publiés ou retirés et indiquent le
 * genre. Une banque d'examens de passage (exam, EVO-017) n'est jamais un parcours : /tracks la refuse, les routes de
 * parcours, d'activité, de vocabulaire, de diagnostic et d'évaluation répondent 404, et ses sujets ne sortent que par les
 * deux routes internes /internal/exams, lues par Évaluations (et la structure sans contenu par Apprentissage). Une banque
 * d'examens blancs (mock, EVO-018) suit les mêmes règles : /tracks la refuse, les routes de parcours répondent 404, et ses
 * sujets ne sortent que par les routes internes /internal/mock-exams (structure sans contenu pour Évaluations et
 * Apprentissage ; sujet complet pour Évaluations seulement, qui le fige dans la tentative et ne sert le corrigé qu'après
 * la remise). Les modèles de certification (P2) passés en conditions d'examen sont assemblés à la demande (ModelExams).
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class TrackResource {
    private static final String ACTIVITY_ID = "[a-z0-9]+(-[a-z0-9]+)*";

    @Inject AgroalDataSource dataSource;
    @Inject Actor actor;
    @Inject ObjectMapper json;
    @Inject AuthoringStore authoring;

    /**
     * Versions publiées. Sans paramètre : les cours seulement, proposés à l'attribution par un professeur ou
     * l'administration (une banque n'est jamais proposée comme un cours). ?kind=practice ou certification : banques
     * publiées, lues par Apprentissage pour l'espace exercices.
     */
    @GET
    @Path("/tracks")
    public List<TrackSummary> tracks(@QueryParam("kind") String kind) {
        actor.id();
        String requested = VersionDocument.kind(kind);
        if (VersionDocument.EXAM.equals(requested)) {
            throw HttpError.badRequest("Une banque d’examens de passage n’est pas un parcours.");
        }
        if (VersionDocument.MOCK.equals(requested)) {
            throw HttpError.badRequest("Une banque d’examens blancs n’est pas un parcours.");
        }
        try (var connection = dataSource.getConnection()) {
            return tracks(connection, requested);
        } catch (SQLException error) {
            throw HttpError.unavailable("Les parcours sont temporairement indisponibles.");
        }
    }

    /** Versions publiées d'un genre, par langue puis position du niveau (jamais une banque d'examens ni d'examens blancs). */
    static List<TrackSummary> tracks(Connection connection, String kind) throws SQLException {
        String sql = """
                select v.id, v.number, v.published_at, v.kind, l.id as level_id, l.code, l.title, lang.name as language,
                       lang.id as language_id, prereq.code as prerequisite, v.success_criteria,
                       (select count(*) from catalogue.modules m where m.version_id = v.id) as modules,
                       (select count(*) from catalogue.activities a where a.version_id = v.id) as activities,
                       (select coalesce(sum(a.estimated_minutes), 0) from catalogue.activities a where a.version_id = v.id) as minutes
                from catalogue.track_versions v
                join catalogue.levels l on l.id = v.level_id
                join catalogue.languages lang on lang.id = l.language_id
                left join catalogue.levels prereq on prereq.id = l.prerequisite_level_id
                where v.status = 'published' and v.kind = ? and v.kind not in ('exam', 'mock')
                order by lang.name, l.position nulls last, l.code
                """;
        try (var query = connection.prepareStatement(sql)) {
            query.setString(1, kind);
            try (var rows = query.executeQuery()) {
                List<TrackSummary> tracks = new ArrayList<>();
                while (rows.next()) {
                    tracks.add(new TrackSummary(rows.getObject("id", UUID.class), rows.getString("level_id"),
                            rows.getString("code"), rows.getString("title"), rows.getString("language"),
                            rows.getInt("number"), text(rows.getObject("published_at", OffsetDateTime.class)),
                            rows.getInt("modules"), rows.getInt("activities"), rows.getInt("minutes"),
                            rows.getString("prerequisite"), rows.getString("success_criteria"), rows.getString("language_id"),
                            rows.getString("kind")));
                }
                return tracks;
            }
        }
    }

    /** Structure complète d'une version, pour Apprentissage (route interne, non exposée par la passerelle). */
    @GET
    @Path("/internal/tracks/{versionId}")
    public Track track(@PathParam("versionId") UUID versionId) {
        actor.id();
        try (var connection = dataSource.getConnection()) {
            return track(connection, json, versionId);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("Le parcours est temporairement indisponible.");
        }
    }

    /**
     * Version publiée ou retirée de tout genre : modules (métadonnées d'entraînement comprises), activités avec leur
     * nombre de questions ; 404 pour un brouillon ou une version inconnue.
     */
    static Track track(Connection connection, ObjectMapper json, UUID versionId) throws SQLException, JsonProcessingException {
        Track header = header(connection, versionId);
        Map<String, TrackModule> modules = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select id, position, title, objective, prerequisites, jsonb_array_length(vocabulary) as vocabulary_count,
                       practice::text as practice
                from catalogue.modules where version_id = ? order by position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    modules.put(rows.getString("id"), new TrackModule(rows.getString("id"), rows.getInt("position"),
                            rows.getString("title"), rows.getString("objective"), texts(rows.getArray("prerequisites")),
                            new ArrayList<>(), rows.getInt("vocabulary_count"), tree(json, rows.getString("practice"))));
                }
            }
        }
        Map<String, Integer> counts = questionCounts(connection, versionId);
        try (var query = connection.prepareStatement("""
                select module_id, id, position, kind, title, title_de, estimated_minutes, competences, lesson_id,
                       practice::text as practice
                from catalogue.activities where version_id = ? order by position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    modules.get(rows.getString("module_id")).activities().add(activity(rows, json, counts));
                }
            }
        }
        return new Track(header.versionId(), header.levelId(), header.levelCode(), header.levelTitle(),
                header.number(), header.status(), List.copyOf(modules.values()), header.planning(), header.languageId(),
                header.assessmentKinds(), header.kind());
    }

    /** Nombre de questions de chaque leçon de la version (clé : leçon). */
    private static Map<String, Integer> questionCounts(Connection connection, UUID versionId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select q.lesson_id, count(*) from catalogue.questions q join catalogue.lessons l on l.id = q.lesson_id
                where l.version_id = ? group by q.lesson_id
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) counts.put(rows.getString(1), rows.getInt(2));
            }
        }
        return counts;
    }

    /**
     * Contenu d'une activité sans corrigé : leçon, questions (vues élève typées) et supports avec leur version de
     * fichier, définition d'une mission et niveau de la version.
     */
    @GET
    @Path("/internal/tracks/{versionId}/activities/{activityId}")
    public ActivityContent activity(@PathParam("versionId") UUID versionId, @PathParam("activityId") String activityId) {
        actor.id();
        if (!activityId.matches(ACTIVITY_ID) || activityId.length() > 80) {
            throw HttpError.badRequest("Identifiant d’activité invalide.");
        }
        try (var connection = dataSource.getConnection()) {
            Track header = header(connection, versionId);
            TrackActivity activity;
            String moduleId;
            Mission mission;
            try (var query = connection.prepareStatement("""
                    select module_id, id, position, kind, title, title_de, estimated_minutes, competences, lesson_id,
                           mission::text as mission, practice::text as practice
                    from catalogue.activities where version_id = ? and id = ?
                    """)) {
                query.setObject(1, versionId);
                query.setString(2, activityId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Activité introuvable dans ce parcours.");
                    moduleId = rows.getString("module_id");
                    activity = activity(rows, json, questionCounts(connection, versionId));
                    String stored = rows.getString("mission");
                    mission = stored == null ? null : json.readValue(stored, Mission.class);
                }
            }
            LessonContent lesson = null;
            List<View> questions = List.of();
            if (activity.lessonId() != null) {
                try (var query = connection.prepareStatement(
                        "select id, title, description, transcript, description_de from catalogue.lessons where id = ?")) {
                    query.setString(1, activity.lessonId());
                    try (var rows = query.executeQuery()) {
                        if (rows.next()) {
                            lesson = new LessonContent(rows.getString("id"), rows.getString("title"),
                                    rows.getString("description"), rows.getString("transcript"),
                                    rows.getString("description_de"));
                        }
                    }
                }
                if ("exercise".equals(activity.kind()) || "assessment".equals(activity.kind())) {
                    questions = CatalogueResource.readQuestions(connection, activity.lessonId());
                }
            }
            List<Placement> placements = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select position, asset_id, asset_version, usage, alt, caption, transcript_visibility, decorative,
                           question_id, option_id
                    from catalogue.media_placements where version_id = ? and activity_id = ? order by position
                    """)) {
                query.setObject(1, versionId);
                query.setString(2, activityId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        placements.add(new Placement(rows.getInt("position"), rows.getString("asset_id"),
                                rows.getInt("asset_version"), rows.getString("usage"), rows.getString("alt"),
                                rows.getString("caption"), rows.getString("transcript_visibility"),
                                rows.getBoolean("decorative"), rows.getString("question_id"), rows.getString("option_id")));
                    }
                }
            }
            return new ActivityContent(moduleId, activity, lesson, questions, placements, header.levelCode(), mission,
                    header.kind());
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("L’activité est temporairement indisponible.");
        }
    }

    /**
     * Vocabulaire d'un module d'une version publiée ou retirée (route interne pour Apprentissage) : entrées dans
     * l'ordre du module, son de chacune en segment (start, end) d'une version de média.
     */
    @GET
    @Path("/internal/tracks/{versionId}/modules/{moduleId}/vocabulary")
    public ModuleVocabulary vocabulary(@PathParam("versionId") UUID versionId, @PathParam("moduleId") String moduleId) {
        actor.id();
        if (!moduleId.matches(ACTIVITY_ID) || moduleId.length() > 64) {
            throw HttpError.badRequest("Identifiant de module invalide.");
        }
        try (var connection = dataSource.getConnection()) {
            Track header = header(connection, versionId);
            try (var query = connection.prepareStatement("""
                    select title, vocabulary::text as vocabulary from catalogue.modules where version_id = ? and id = ?
                    """)) {
                query.setObject(1, versionId);
                query.setString(2, moduleId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Module introuvable dans ce parcours.");
                    List<VocabularyEntry> entries = json.readValue(rows.getString("vocabulary"),
                            new TypeReference<List<VocabularyEntry>>() {});
                    return new ModuleVocabulary(versionId, header.levelCode(), moduleId, rows.getString("title"),
                            List.copyOf(entries));
                }
            }
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("Le vocabulaire est temporairement indisponible.");
        }
    }

    /** Questions du diagnostic de la version, sans corrigé (route interne pour Apprentissage). */
    @GET
    @Path("/internal/tracks/{versionId}/diagnostic")
    public Diagnostic diagnostic(@PathParam("versionId") UUID versionId) {
        actor.id();
        try (var connection = dataSource.getConnection()) {
            Track header = header(connection, versionId);
            String lessonId = header.planning().diagnosticLessonId();
            if (lessonId == null) throw HttpError.notFound("Ce parcours n’a pas de diagnostic.");
            try (var query = connection.prepareStatement("select title, description from catalogue.lessons where id = ?")) {
                query.setString(1, lessonId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Diagnostic introuvable.");
                    return new Diagnostic(lessonId, rows.getString("title"), rows.getString("description"),
                            CatalogueResource.readQuestions(connection, lessonId));
                }
            }
        } catch (SQLException error) {
            throw HttpError.unavailable("Le diagnostic est temporairement indisponible.");
        }
    }

    /**
     * Bilan intermédiaire (midterm) ou examen blanc (final) d'une version publiée, corrigés et grilles compris
     * (route interne pour Évaluations, qui fige la définition dans chaque tentative et retire les corrigés pour l'élève).
     */
    @GET
    @Path("/internal/tracks/{versionId}/assessments/{kind}")
    public AssessmentDefinition assessment(@PathParam("versionId") UUID versionId, @PathParam("kind") String kind) {
        actor.id();
        if (!"midterm".equals(kind) && !"final".equals(kind)) throw HttpError.badRequest("Type d’évaluation invalide.");
        try (var connection = dataSource.getConnection()) {
            Track header = header(connection, versionId);
            try (var query = connection.prepareStatement("""
                    select title, description, parts::text from catalogue.version_assessments where version_id = ? and kind = ?
                    """)) {
                query.setObject(1, versionId);
                query.setString(2, kind);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) {
                        throw HttpError.notFound("midterm".equals(kind) ? "Ce parcours n’a pas encore de bilan intermédiaire."
                                : "Ce parcours n’a pas encore d’examen blanc.");
                    }
                    return new AssessmentDefinition(kind, rows.getString("title"), rows.getString("description"),
                            header.planning().passPercent(), header.levelCode(), json.readTree(rows.getString(3)));
                }
            }
        } catch (JsonProcessingException error) {
            throw HttpError.unavailable("L’évaluation est temporairement indisponible.");
        } catch (SQLException error) {
            throw HttpError.unavailable("L’évaluation est temporairement indisponible.");
        }
    }

    /**
     * Banque d'examens de passage publiée d'un niveau (EVO-017, route interne, non exposée par la passerelle) : structure
     * sans contenu, pour le tirage d'Évaluations et la taille du créneau d'Apprentissage. level : code ou identifiant du
     * niveau (A1, b2) ; languageId : facultatif, restreint à la langue. 404 quand le niveau n'a pas de banque publiée
     * (repli sur l'examen de fin de niveau du cours).
     */
    @GET
    @Path("/internal/exams")
    public ExamBank exams(@QueryParam("languageId") String languageId, @QueryParam("level") String level) {
        actor.id();
        String levelId = level == null ? "" : level.strip().toLowerCase(Locale.ROOT);
        if (!levelId.matches("[abc][12]")) throw HttpError.badRequest("Niveau invalide.");
        if (languageId != null && !languageId.matches("[a-z]{2}")) throw HttpError.badRequest("Langue invalide.");
        try (var connection = dataSource.getConnection()) {
            return exams(connection, json, languageId, levelId);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("Les examens de passage sont temporairement indisponibles.");
        }
    }

    static ExamBank exams(Connection connection, ObjectMapper json, String languageId, String levelId)
            throws SQLException, JsonProcessingException {
        levelId = levelId.toLowerCase(Locale.ROOT);
        UUID versionId;
        String code;
        String language;
        try (var query = connection.prepareStatement("""
                select v.id, l.id as level_id, l.code, l.language_id from catalogue.track_versions v
                join catalogue.levels l on l.id = v.level_id
                where v.kind = 'exam' and v.status = 'published' and (l.id = ? or lower(l.code) = ?)
                  and (?::text is null or l.language_id = ?)
                order by v.published_at desc nulls last limit 1
                """)) {
            query.setString(1, levelId);
            query.setString(2, levelId);
            query.setString(3, languageId);
            query.setString(4, languageId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Ce niveau n’a pas de banque d’examens de passage publiée.");
                versionId = rows.getObject("id", UUID.class);
                levelId = rows.getString("level_id");
                code = rows.getString("code");
                language = rows.getString("language_id");
            }
        }
        List<ExamVariantSummary> variants = new ArrayList<>();
        try (var query = connection.prepareStatement(
                "select number, sections::text from catalogue.exam_variants where version_id = ? order by number")) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    int number = rows.getInt("number");
                    int written = 0;
                    int oral = 0;
                    for (PracticeSection section : sections(json, rows.getString(2))) {
                        int minutes = section.minutes() == null ? 0 : section.minutes();
                        if ("sprechen".equals(section.section())) oral += minutes;
                        else written += minutes;
                    }
                    variants.add(new ExamVariantSummary(number, variantKey(levelId, number), variantLabel(number),
                            written, oral));
                }
            }
        }
        return new ExamBank(versionId, language, levelId, code, List.copyOf(variants));
    }

    /**
     * Définition complète d'un sujet d'une banque publiée ou retirée (route interne pour Évaluations, qui la fige dans la
     * tentative et retire les corrigés pour l'élève) : forme des évaluations (kind final, parties avec section, teil et
     * maxPoints, dans l'ordre des épreuves) plus les épreuves (seuil de 60 % par défaut).
     */
    @GET
    @Path("/internal/exams/{versionId}/variants/{number}")
    public ExamVariantDefinition examVariant(@PathParam("versionId") UUID versionId, @PathParam("number") int number) {
        actor.id();
        if (number < 1 || number > 99) throw HttpError.badRequest("Numéro de sujet invalide.");
        try (var connection = dataSource.getConnection()) {
            return examVariant(connection, json, versionId, number);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("L’examen de passage est temporairement indisponible.");
        }
    }

    static ExamVariantDefinition examVariant(Connection connection, ObjectMapper json, UUID versionId, int number)
            throws SQLException, JsonProcessingException {
        try (var query = connection.prepareStatement("""
                select l.id as level_id, l.code, l.language_id, x.title, x.description, x.sections::text as sections,
                       x.parts::text as parts
                from catalogue.exam_variants x join catalogue.track_versions v on v.id = x.version_id
                join catalogue.levels l on l.id = v.level_id
                where x.version_id = ? and x.number = ? and v.kind = 'exam' and v.status in ('published', 'retired')
                """)) {
            query.setObject(1, versionId);
            query.setInt(2, number);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Sujet d’examen introuvable.");
                String levelId = rows.getString("level_id");
                List<PracticeSection> sections = new ArrayList<>();
                for (PracticeSection section : sections(json, rows.getString("sections"))) {
                    sections.add(new PracticeSection(section.section(), section.label(), section.minutes(),
                            section.maxPoints(), VersionDocument.passPercent(section), section.strategies()));
                }
                List<String> order = VersionDocument.EXAM_SETTINGS.expectedCompetences();
                List<ExamPart> parts = new ArrayList<>(json.readValue(rows.getString("parts"),
                        new TypeReference<List<ExamPart>>() {}));
                parts.sort(Comparator.comparingInt((ExamPart part) -> order.indexOf(examCompetence(part.section())))
                        .thenComparing(part -> part.teil() == null ? 0 : part.teil()));
                return new ExamVariantDefinition(versionId, rows.getString("language_id"), levelId,
                        rows.getString("code"), number, variantKey(levelId, number), variantLabel(number), "final",
                        rows.getString("title"), rows.getString("description"), VersionDocument.EXAM_PASS_PERCENT,
                        List.copyOf(sections), json.valueToTree(parts));
            }
        }
    }

    /**
     * Examens blancs publiés d'un niveau (EVO-018, EVO-020 ; route interne, non exposée par la passerelle) : sujets de la
     * banque d'examens blancs (tous formats du niveau) et modèles de certification passables en conditions d'examen,
     * sans contenu (format, durées, épreuves). level : code ou identifiant du niveau (B1, b1) ; languageId : facultatif.
     * mock ou models vaut null quand le niveau n'en publie pas (jamais 404 : Apprentissage planifie sans examen blanc).
     */
    @GET
    @Path("/internal/mock-exams")
    public MockExams mockExams(@QueryParam("languageId") String languageId, @QueryParam("level") String level) {
        actor.id();
        String levelId = level == null ? "" : level.strip().toLowerCase(Locale.ROOT);
        if (!levelId.matches("[abc][12]")) throw HttpError.badRequest("Niveau invalide.");
        if (languageId != null && !languageId.matches("[a-z]{2}")) throw HttpError.badRequest("Langue invalide.");
        try (var connection = dataSource.getConnection()) {
            return mockExams(connection, json, authoring, languageId, levelId);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("Les examens blancs sont temporairement indisponibles.");
        }
    }

    static MockExams mockExams(Connection connection, ObjectMapper json, AuthoringStore authoring, String languageId,
                               String levelId) throws SQLException, JsonProcessingException {
        PublishedVersion bank = published(connection, VersionDocument.MOCK, languageId, levelId);
        MockBank mock = null;
        if (bank != null) {
            List<MockSubjectSummary> subjects = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select number, title, sections::text as sections, format::text as format
                    from catalogue.exam_variants where version_id = ? order by number
                    """)) {
                query.setObject(1, bank.versionId());
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        int number = rows.getInt("number");
                        MockFormat format = format(json, rows.getString("format"));
                        List<PracticeSection> sections = ordered(sections(json, rows.getString("sections")), format);
                        subjects.add(new MockSubjectSummary("mock", number, null, mockKey(bank.levelId(), number),
                                mockLabel(number), rows.getString("title"), format, totalMinutes(sections),
                                writtenMinutes(sections), withoutStrategies(sections), null, null));
                    }
                }
            }
            if (!subjects.isEmpty()) {
                mock = new MockBank(bank.versionId(), bank.languageId(), bank.levelId(), bank.levelCode(), List.copyOf(subjects));
            }
        }
        PublishedVersion certification = published(connection, VersionDocument.CERTIFICATION, languageId, levelId);
        MockBank models = null;
        if (certification != null) {
            List<MockSubjectSummary> subjects = ModelExams.summaries(authoring.document(connection, certification.versionId()));
            if (!subjects.isEmpty()) {
                models = new MockBank(certification.versionId(), certification.languageId(), certification.levelId(),
                        certification.levelCode(), subjects);
            }
        }
        return new MockExams(mock, models);
    }

    /**
     * Sujet complet d'une banque d'examens blancs publiée ou retirée, corrigés compris (route interne pour Évaluations,
     * qui le fige dans la tentative et ne sert le corrigé qu'après la remise) : forme des sujets de passage (épreuves dans
     * l'ordre du format, parties avec section, teil, maxPoints, skill et banque de mots) plus le format. 404 pour un
     * sujet d'une autre banque (examens de passage compris) ou d'un brouillon.
     */
    @GET
    @Path("/internal/mock-exams/{versionId}/subjects/{number}")
    public MockDefinition mockSubject(@PathParam("versionId") UUID versionId, @PathParam("number") int number) {
        actor.id();
        if (number < 1 || number > 99) throw HttpError.badRequest("Numéro de sujet invalide.");
        try (var connection = dataSource.getConnection()) {
            return mockSubject(connection, json, versionId, number);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("L’examen blanc est temporairement indisponible.");
        }
    }

    static MockDefinition mockSubject(Connection connection, ObjectMapper json, UUID versionId, int number)
            throws SQLException, JsonProcessingException {
        try (var query = connection.prepareStatement("""
                select l.id as level_id, l.code, l.language_id, x.title, x.description, x.sections::text as sections,
                       x.parts::text as parts, x.format::text as format
                from catalogue.exam_variants x join catalogue.track_versions v on v.id = x.version_id
                join catalogue.levels l on l.id = v.level_id
                where x.version_id = ? and x.number = ? and v.kind = 'mock' and v.status in ('published', 'retired')
                """)) {
            query.setObject(1, versionId);
            query.setInt(2, number);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Sujet d’examen blanc introuvable.");
                String levelId = rows.getString("level_id");
                MockFormat format = format(json, rows.getString("format"));
                List<PracticeSection> sections = new ArrayList<>();
                for (PracticeSection section : ordered(sections(json, rows.getString("sections")), format)) {
                    sections.add(new PracticeSection(section.section(), section.label(), section.minutes(),
                            section.maxPoints(), VersionDocument.passPercent(section), section.strategies()));
                }
                List<String> order = sections.stream().map(PracticeSection::section).toList();
                // Une épreuve peut regrouper plusieurs compétences notées, numérotées chacune à partir de 1 (Lesen puis
                // Sprachbausteine en telc B1, Lesen puis Schreiben en telc A1) : ordre des épreuves, des compétences du
                // format, puis des numéros.
                List<String> skills = format == null || format.skills() == null ? List.of()
                        : format.skills().stream().map(VersionDocument.FormatSkill::id).toList();
                List<ExamPart> parts = new ArrayList<>(json.readValue(rows.getString("parts"),
                        new TypeReference<List<ExamPart>>() {}));
                parts.sort(Comparator.comparingInt((ExamPart part) -> order.contains(part.section())
                                ? order.indexOf(part.section()) : 99)
                        .thenComparingInt(part -> skills.contains(part.skill()) ? skills.indexOf(part.skill()) : 99)
                        .thenComparing(part -> part.teil() == null ? 0 : part.teil()));
                int passPercent = format != null && format.scoring() != null && format.scoring().passPercent() != null
                        ? format.scoring().passPercent() : VersionDocument.EXAM_PASS_PERCENT;
                return new MockDefinition(versionId, rows.getString("language_id"), levelId, rows.getString("code"),
                        "mock", number, null, mockKey(levelId, number), mockLabel(number), "final", rows.getString("title"),
                        rows.getString("description"), passPercent, List.copyOf(sections), json.valueToTree(parts), format);
            }
        }
    }

    /**
     * Modèle de certification (P2) d'une version publiée ou retirée, assemblé en sujet d'examen (ModelExams), corrigés
     * compris : route interne pour Évaluations seulement. 404 pour une autre version ou un modèle inconnu.
     */
    @GET
    @Path("/internal/mock-exams/models/{versionId}/{model}")
    public MockDefinition model(@PathParam("versionId") UUID versionId, @PathParam("model") int model) {
        actor.id();
        if (model < 1 || model > 9) throw HttpError.badRequest("Numéro de modèle invalide.");
        try (var connection = dataSource.getConnection()) {
            return model(connection, json, authoring, versionId, model);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("L’examen blanc est temporairement indisponible.");
        }
    }

    static MockDefinition model(Connection connection, ObjectMapper json, AuthoringStore authoring, UUID versionId, int model)
            throws SQLException, JsonProcessingException {
        String languageId;
        try (var query = connection.prepareStatement("""
                select l.language_id from catalogue.track_versions v join catalogue.levels l on l.id = v.level_id
                where v.id = ? and v.kind = 'certification' and v.status in ('published', 'retired')
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Modèle introuvable.");
                languageId = rows.getString(1);
            }
        }
        return ModelExams.definition(json, authoring.document(connection, versionId), languageId, model);
    }

    /** Version publiée d'un genre pour un niveau (code ou identifiant), ou null. */
    private static PublishedVersion published(Connection connection, String kind, String languageId, String levelId)
            throws SQLException {
        try (var query = connection.prepareStatement("""
                select v.id, l.id as level_id, l.code, l.language_id from catalogue.track_versions v
                join catalogue.levels l on l.id = v.level_id
                where v.kind = ? and v.status = 'published' and (l.id = ? or lower(l.code) = lower(?))
                  and (?::text is null or l.language_id = ?)
                order by v.published_at desc nulls last limit 1
                """)) {
            query.setString(1, kind);
            query.setString(2, levelId);
            query.setString(3, levelId);
            query.setString(4, languageId);
            query.setString(5, languageId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new PublishedVersion(rows.getObject("id", UUID.class), rows.getString("language_id"),
                        rows.getString("level_id"), rows.getString("code"));
            }
        }
    }

    private record PublishedVersion(UUID versionId, String languageId, String levelId, String levelCode) {}

    private static MockFormat format(ObjectMapper json, String value) throws JsonProcessingException {
        return value == null ? null : json.readValue(value, MockFormat.class);
    }

    /** Épreuves dans l'ordre du format (sinon Lesen, Hören, Schreiben, Sprechen). */
    static List<PracticeSection> ordered(List<PracticeSection> sections, MockFormat format) {
        List<String> order = format == null || VersionDocument.nonNull(format.order()).isEmpty()
                ? VersionDocument.SECTIONS : format.order();
        List<PracticeSection> sorted = new ArrayList<>(sections);
        sorted.sort(Comparator.comparingInt(section -> order.contains(section.section())
                ? order.indexOf(section.section()) : 99));
        return sorted;
    }

    /** Durée totale (préparation à l'oral comprise dans Sprechen). */
    static int totalMinutes(List<PracticeSection> sections) {
        return sections.stream().mapToInt(section -> section.minutes() == null ? 0 : section.minutes()).sum();
    }

    /** Durée des épreuves écrites, passées d'une traite (sans Sprechen). */
    static int writtenMinutes(List<PracticeSection> sections) {
        return sections.stream().filter(section -> !VersionDocument.SPEAKING.equals(section.section()))
                .mapToInt(section -> section.minutes() == null ? 0 : section.minutes()).sum();
    }

    /** Épreuves sans leurs conseils (résumés sans contenu), seuil effectif compris. */
    static List<PracticeSection> withoutStrategies(List<PracticeSection> sections) {
        return sections.stream().map(section -> new PracticeSection(section.section(), section.label(), section.minutes(),
                section.maxPoints(), VersionDocument.passPercent(section), null)).toList();
    }

    /** Clé d'un sujet d'examen blanc, gardée dans les tentatives : « b1-m3 ». */
    static String mockKey(String levelId, int number) {
        return levelId + "-m" + number;
    }

    /** « Sujet 3 ». */
    static String mockLabel(int number) {
        return "Sujet " + number;
    }

    private static List<PracticeSection> sections(ObjectMapper json, String value) throws JsonProcessingException {
        return value == null ? List.of() : json.readValue(value, new TypeReference<List<PracticeSection>>() {});
    }

    /** Compétence d'une épreuve, pour l'ordre Lesen, Hören, Schreiben, Sprechen. */
    private static String examCompetence(String section) {
        return switch (section == null ? "" : section) {
            case "lesen" -> "lecture";
            case "hoeren" -> "ecoute";
            case "schreiben" -> "expression-ecrite";
            default -> "expression-orale";
        };
    }

    /** Clé d'un sujet, unique pour un niveau : « b1-2 » (gardée dans les tentatives pour ne pas le redonner). */
    static String variantKey(String levelId, int number) {
        return levelId + "-" + number;
    }

    /** Libellé d'un sujet pour l'élève et l'équipe : « Sujet A » … « Sujet Z », puis « Sujet 27 ». */
    static String variantLabel(int number) {
        return number >= 1 && number <= 26 ? "Sujet " + (char) ('A' + number - 1) : "Sujet " + number;
    }

    /** En-tête d'une version publiée ou retirée de parcours ; une banque d'examens ou d'examens blancs n'en est pas un (404). */
    private static Track header(Connection connection, UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select v.id, v.number, v.status, v.kind, l.id as level_id, l.code, l.title, prereq.code as prerequisite,
                       v.expected_competences, v.success_criteria, v.pass_percent, v.review_minutes,
                       v.midterm_minutes, v.final_minutes, v.diagnostic_lesson_id, l.language_id,
                       array(select x.kind from catalogue.version_assessments x where x.version_id = v.id
                             order by case x.kind when 'midterm' then 1 else 2 end) as assessment_kinds
                from catalogue.track_versions v join catalogue.levels l on l.id = v.level_id
                left join catalogue.levels prereq on prereq.id = l.prerequisite_level_id
                where v.id = ? and v.status in ('published', 'retired') and v.kind not in ('exam', 'mock')
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Parcours introuvable.");
                return new Track(rows.getObject("id", UUID.class), rows.getString("level_id"), rows.getString("code"),
                        rows.getString("title"), rows.getInt("number"), rows.getString("status"), List.of(),
                        new Planning(rows.getString("prerequisite"), texts(rows.getArray("expected_competences")),
                                rows.getString("success_criteria"), rows.getInt("pass_percent"),
                                rows.getInt("review_minutes"), rows.getInt("midterm_minutes"),
                                rows.getInt("final_minutes"), rows.getString("diagnostic_lesson_id")),
                        rows.getString("language_id"), texts(rows.getArray("assessment_kinds")), rows.getString("kind"));
            }
        }
    }

    private static TrackActivity activity(ResultSet rows, ObjectMapper json, Map<String, Integer> counts)
            throws SQLException, JsonProcessingException {
        String lessonId = rows.getString("lesson_id");
        String kind = rows.getString("kind");
        boolean graded = "exercise".equals(kind) || "assessment".equals(kind);
        return new TrackActivity(rows.getString("id"), rows.getInt("position"), kind,
                rows.getString("title"), rows.getInt("estimated_minutes"), texts(rows.getArray("competences")),
                lessonId, tree(json, rows.getString("practice")),
                graded && lessonId != null ? counts.getOrDefault(lessonId, 0) : 0, rows.getString("title_de"));
    }

    /** Métadonnées d'entraînement enregistrées (jsonb), ou null pour un cours. */
    private static JsonNode tree(ObjectMapper json, String value) throws JsonProcessingException {
        return value == null ? null : json.readTree(value);
    }

    private static List<String> texts(Array array) throws SQLException {
        if (array == null) return List.of();
        try {
            List<String> values = new ArrayList<>();
            for (Object value : (Object[]) array.getArray()) values.add(String.valueOf(value));
            return List.copyOf(values);
        } finally {
            array.free();
        }
    }

    private static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    /** languageId : code de la langue du parcours (language reste son nom affiché) ; kind : genre de la version. */
    public record TrackSummary(UUID versionId, String levelId, String levelCode, String levelTitle, String language,
                               int number, String publishedAt, int moduleCount, int activityCount, int totalMinutes,
                               String prerequisiteLevelCode, String successCriteria, String languageId, String kind) {}

    /** Données de planification publiées avec la version : prérequis, critères, durées des révisions et évaluations. */
    public record Planning(String prerequisiteLevelCode, List<String> expectedCompetences, String successCriteria,
                           int passPercent, int reviewMinutes, int midtermMinutes, int finalMinutes,
                           String diagnosticLessonId) {}

    /**
     * assessmentKinds : évaluations définies dans la version (midterm, final), dans l'ordre du parcours ; kind : genre
     * de la version (course, practice, certification).
     */
    public record Track(UUID versionId, String levelId, String levelCode, String levelTitle, int number, String status,
                        List<TrackModule> modules, Planning planning, String languageId, List<String> assessmentKinds,
                        String kind) {}

    public record Diagnostic(String lessonId, String title, String description, List<View> questions) {}

    /**
     * vocabularyCount : nombre d'entrées du vocabulaire du module ; practice : type d'exercices d'une banque ({skill}) ou
     * description d'un modèle de certification ({skill, model, passPercent, sections}), null pour un cours.
     */
    public record TrackModule(String id, int position, String title, String objective, List<String> prerequisites,
                              List<TrackActivity> activities, int vocabularyCount, JsonNode practice) {}

    /**
     * practice : {tags, difficulty, section?, teil?, maxPoints?} d'une série ou d'une partie d'épreuve, null pour un
     * cours ; questionCount : nombre de questions d'un exercice ou d'une évaluation (0 sinon).
     */
    public record TrackActivity(String id, int position, String kind, String title, int estimatedMinutes,
                                List<String> competences, String lessonId, JsonNode practice, int questionCount,
                                @JsonInclude(JsonInclude.Include.NON_NULL) String titleDe) {
        /** Activité sans titre allemand (EVO-128). */
        public TrackActivity(String id, int position, String kind, String title, int estimatedMinutes,
                             List<String> competences, String lessonId, JsonNode practice, int questionCount) {
            this(id, position, kind, title, estimatedMinutes, competences, lessonId, practice, questionCount, null);
        }
    }

    /**
     * Leçon d'une activité ; descriptionDe (EVO-128) : paragraphes de tête de la description en allemand (consigne d'un
     * exercice ou d'une mission), absent sans version allemande.
     */
    public record LessonContent(String id, String title, String description, String transcript,
                                @JsonInclude(JsonInclude.Include.NON_NULL) String descriptionDe) {
        public LessonContent(String id, String title, String description, String transcript) {
            this(id, title, description, transcript, null);
        }
    }

    /** Support d'une activité : il illustre l'activité, une question (questionId) ou un choix de réponse (optionId). */
    public record Placement(int position, String assetId, int assetVersion, String usage, String alt, String caption,
                            String transcriptVisibility, boolean decorative, String questionId, String optionId) {}

    public record AssessmentDefinition(String kind, String title, String description, int passPercent, String levelCode,
                                       JsonNode parts) {}

    /**
     * Activité servie à Apprentissage et Évaluations : questions en vues élève (aucun corrigé), mission d'une
     * activité « mission » (null sinon), niveau et genre de la version (versionKind : course, practice, certification ;
     * Évaluations range une production d'une banque dans la file « Entraînement »).
     */
    public record ActivityContent(String moduleId, TrackActivity activity, LessonContent lesson,
                                  List<View> questions, List<Placement> placements, String levelCode, Mission mission,
                                  String versionKind) {}

    /**
     * Banque d'examens de passage publiée d'un niveau (EVO-017) : sujets sans contenu. key : clé du sujet gardée dans
     * les tentatives (« b1-2 ») ; label : « Sujet B » ; writtenMinutes : Lesen, Hören et Schreiben, passés d'une traite ;
     * oralMinutes : Sprechen.
     */
    public record ExamBank(UUID versionId, String languageId, String levelId, String levelCode,
                           List<ExamVariantSummary> variants) {}

    public record ExamVariantSummary(int number, String key, String label, int writtenMinutes, int oralMinutes) {}

    /**
     * Sujet complet, corrigés compris, pour Évaluations seulement : kind final, passPercent global (60), épreuves avec
     * leur seuil, parties d'évaluation (section, teil, maxPoints) dans l'ordre des épreuves.
     */
    public record ExamVariantDefinition(UUID versionId, String languageId, String levelId, String levelCode, int number,
                                        String key, String label, String kind, String title, String description,
                                        int passPercent, List<PracticeSection> sections, JsonNode parts) {}

    /** Examens blancs d'un niveau : banque d'examens blancs et modèles de certification, chacun null s'il n'y en a pas. */
    public record MockExams(MockBank mock, MockBank models) {}

    public record MockBank(UUID versionId, String languageId, String levelId, String levelCode,
                           List<MockSubjectSummary> subjects) {}

    /**
     * Sujet d'examen blanc sans contenu. source : mock (banque, number) ou model (modèle P2, model) ; key : « b1-m3 » ou
     * « b1-c1 » ; sections : épreuves dans l'ordre du format (durée, points, seuil) ; writtenMinutes : épreuves écrites ;
     * activityIds et lessonIds : activités et leçons d'un modèle P2 (parties déjà travaillées dans l'espace exercices).
     */
    public record MockSubjectSummary(String source, Integer number, Integer model, String key, String label, String title,
                                     MockFormat format, int totalMinutes, int writtenMinutes,
                                     List<PracticeSection> sections,
                                     @JsonInclude(JsonInclude.Include.NON_NULL) List<String> activityIds,
                                     @JsonInclude(JsonInclude.Include.NON_NULL) List<String> lessonIds) {}

    /**
     * Sujet d'examen blanc complet, corrigés compris, pour Évaluations seulement : forme des sujets de passage (kind final,
     * passPercent : seuil de la règle globale, épreuves dans l'ordre du format avec leur seuil, parties) plus source,
     * numéro du sujet ou du modèle et format.
     */
    public record MockDefinition(UUID versionId, String languageId, String levelId, String levelCode, String source,
                                 Integer number, Integer model, String key, String label, String kind, String title,
                                 String description, int passPercent, List<PracticeSection> sections, JsonNode parts,
                                 MockFormat format) {}

    /** Vocabulaire d'un module : son de chaque entrée en segment {assetId, assetVersion, start, end} ou null. */
    public record ModuleVocabulary(UUID versionId, String levelCode, String moduleId, String moduleTitle,
                                   List<VocabularyEntry> entries) {}
}
