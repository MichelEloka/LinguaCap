package org.linguacap.catalogue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.catalogue.VersionDocument.Activity;
import org.linguacap.catalogue.VersionDocument.ActivityPractice;
import org.linguacap.catalogue.VersionDocument.Assessment;
import org.linguacap.catalogue.VersionDocument.MediaRef;
import org.linguacap.catalogue.VersionDocument.Part;
import org.linguacap.catalogue.VersionDocument.Diagnostic;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.ExamVariant;
import org.linguacap.catalogue.VersionDocument.Lesson;
import org.linguacap.catalogue.VersionDocument.Mission;
import org.linguacap.catalogue.VersionDocument.Module;
import org.linguacap.catalogue.VersionDocument.ModulePractice;
import org.linguacap.catalogue.VersionDocument.Option;
import org.linguacap.catalogue.VersionDocument.Placement;
import org.linguacap.catalogue.VersionDocument.PracticeSection;
import org.linguacap.catalogue.VersionDocument.Question;
import org.linguacap.catalogue.VersionDocument.Settings;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;
import org.linguacap.common.HttpError;

/**
 * Édition des versions de parcours : un brouillon s'enregistre d'un bloc, une version publiée est figée. Chaque genre
 * (cours, banque d'entraînement, modèles de certification, banque d'examens de passage, banque d'examens blancs) a sa
 * numérotation, son brouillon et sa version publiée ; seul un cours rend un niveau « publié » (EVO-045 : une banque n'est
 * jamais proposée comme un cours). Les sujets d'une banque d'examens (EVO-017) ou d'examens blancs (EVO-018, avec leur
 * format) vivent dans catalogue.exam_variants, hors des activités.
 */
@ApplicationScoped
class AuthoringStore {
    private static final Logger LOG = Logger.getLogger(AuthoringStore.class);
    /** Ordre des genres dans les listes : le cours d'abord (clients antérieurs aux genres : premier brouillon, première publiée). */
    static final String KIND_ORDER = "case kind when 'course' then 1 when 'practice' then 2 when 'certification' then 3"
            + " when 'exam' then 4 else 5 end";

    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** kind : genre de la version (course, practice, certification, exam, mock). */
    public record VersionSummary(UUID id, int number, String status, String publishedAt, String retiredAt, String updatedAt,
                                 String kind) {}

    /** certificates : équivalences indicatives avec les certificats connus (EVO-019), [] si aucune. */
    public record LevelView(String id, String code, String title, String description, Integer position, String status,
                     String prerequisiteLevelId, String prerequisiteLevelCode, List<VersionSummary> versions,
                     List<LevelCertificates.Certificate> certificates) {}

    public record Published(VersionSummary version, List<MediaRef> media) {}

    /**
     * Préfixe des leçons d'une version : <niveau>-v<n>- (cours), <niveau>-x<n>- (entraînement), <niveau>-c<n>-
     * (certification), <niveau>-e<n>- (banque d'examens), <niveau>-m<n>- (banque d'examens blancs) : ces deux banques
     * n'ont jamais de leçon.
     */
    static String lessonPrefix(String levelId, String kind, int number) {
        String letter = switch (kind) {
            case VersionDocument.PRACTICE -> "x";
            case VersionDocument.CERTIFICATION -> "c";
            case VersionDocument.EXAM -> "e";
            case VersionDocument.MOCK -> "m";
            default -> "v";
        };
        return levelId + "-" + letter + number + "-";
    }

    List<LevelView> levels() {
        return read("list levels", this::levels);
    }

    /** Niveaux et leurs versions, tous genres, le cours d'abord puis les plus récentes. */
    List<LevelView> levels(Connection connection) throws SQLException {
        Map<String, LevelView> levels = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select l.id, l.code, l.title, l.description, l.position, l.status, l.prerequisite_level_id,
                       p.code as prerequisite_code, l.certificates::text as certificates
                from catalogue.levels l left join catalogue.levels p on p.id = l.prerequisite_level_id
                order by l.position nulls last, l.code
                """); var rows = query.executeQuery()) {
            while (rows.next()) {
                levels.put(rows.getString("id"), new LevelView(rows.getString("id"), rows.getString("code"),
                        rows.getString("title"), rows.getString("description"), (Integer) rows.getObject("position"),
                        rows.getString("status"), rows.getString("prerequisite_level_id"),
                        rows.getString("prerequisite_code"), new ArrayList<>(),
                        LevelCertificates.read(rows.getString("certificates"))));
            }
        }
        try (var query = connection.prepareStatement("""
                select id, level_id, number, status, published_at, retired_at, updated_at, kind
                from catalogue.track_versions order by level_id, %s, number desc
                """.formatted(KIND_ORDER)); var rows = query.executeQuery()) {
            while (rows.next()) {
                LevelView level = levels.get(rows.getString("level_id"));
                if (level != null) level.versions().add(summary(rows));
            }
        }
        return List.copyOf(levels.values());
    }

    /** Genre d'une version (404 si elle n'existe pas). */
    String kind(UUID versionId) {
        return read("read version kind", connection -> {
            try (var query = connection.prepareStatement("select kind from catalogue.track_versions where id = ?")) {
                query.setObject(1, versionId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Version introuvable.");
                    return rows.getString(1);
                }
            }
        });
    }

    /** Ordre, titre et prérequis d'un niveau (DEV-047). */
    void updateLevel(String levelId, String title, String description, Integer position, String prerequisiteLevelId) {
        updateLevel(levelId, title, description, position, prerequisiteLevelId, null);
    }

    /**
     * Ordre, titre, prérequis et équivalences d'un niveau (DEV-047, EVO-019). certificates null : liste inchangée (import,
     * déplacement d'un niveau) ; [] la vide. La liste reçue est déjà contrôlée (LevelCertificates.normalize).
     */
    void updateLevel(String levelId, String title, String description, Integer position, String prerequisiteLevelId,
                     List<LevelCertificates.Certificate> certificates) {
        transaction("update level", connection -> {
            updateLevel(connection, levelId, title, description, position, prerequisiteLevelId, certificates);
            return null;
        });
    }

    void updateLevel(Connection connection, String levelId, String title, String description, Integer position,
                     String prerequisiteLevelId, List<LevelCertificates.Certificate> certificates) throws SQLException {
        if (prerequisiteLevelId != null && wouldLoop(connection, levelId, prerequisiteLevelId)) {
            throw HttpError.badRequest("Ce prérequis créerait une boucle entre niveaux.");
        }
        try (var update = connection.prepareStatement("""
                update catalogue.levels set title = ?, description = ?, position = ?, prerequisite_level_id = ?,
                    certificates = coalesce(?::jsonb, certificates)
                where id = ?
                """)) {
            update.setString(1, title);
            update.setString(2, description);
            update.setObject(3, position);
            update.setString(4, prerequisiteLevelId);
            update.setString(5, certificates == null ? null : LevelCertificates.write(certificates));
            update.setString(6, levelId);
            if (update.executeUpdate() == 0) throw HttpError.notFound("Niveau introuvable.");
        }
    }

    /**
     * Nouveau brouillon du genre demandé (null : celui de la version copiée, sinon un cours) : vide, ou copie d'une
     * version du même niveau et du même genre (contenus recopiés sous de nouveaux identifiants). Un brouillon par niveau
     * et par genre ; la numérotation est propre au genre.
     */
    UUID createDraft(String levelId, String kind, UUID fromVersionId, UUID createdBy) {
        return transaction("create draft", connection -> createDraft(connection, levelId, kind, fromVersionId, createdBy));
    }

    UUID createDraft(Connection connection, String levelId, String kind, UUID fromVersionId, UUID createdBy)
            throws SQLException {
        VersionDocument source = fromVersionId == null ? null : document(connection, fromVersionId);
        if (source != null && !source.levelId().equals(levelId)) {
            throw HttpError.badRequest("La version copiée appartient à un autre niveau.");
        }
        String target = kind != null ? VersionDocument.kind(kind) : source != null ? source.kind() : VersionDocument.COURSE;
        if (source != null && !source.kind().equals(target)) {
            throw HttpError.badRequest("La version copiée est d’un autre genre : un cours, une banque d’entraînement, des"
                    + " modèles de certification, une banque d’examens de passage et une banque d’examens blancs ne se"
                    + " copient pas l’un dans l’autre.");
        }
        try (var lock = connection.prepareStatement("select id from catalogue.levels where id = ? for update")) {
            lock.setString(1, levelId);
            try (var rows = lock.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Niveau introuvable.");
            }
        }
        try (var existing = connection.prepareStatement(
                "select 1 from catalogue.track_versions where level_id = ? and kind = ? and status = 'draft'")) {
            existing.setString(1, levelId);
            existing.setString(2, target);
            try (var rows = existing.executeQuery()) {
                if (rows.next()) {
                    throw HttpError.conflict(VersionDocument.COURSE.equals(target)
                            ? "Un brouillon existe déjà pour ce niveau : reprenez-le."
                            : "Un brouillon de ce genre existe déjà pour ce niveau : reprenez-le.");
                }
            }
        }
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into catalogue.track_versions (level_id, kind, number, created_by)
                select ?, ?, coalesce(max(number), 0) + 1, ? from catalogue.track_versions where level_id = ? and kind = ?
                returning id
                """)) {
            insert.setString(1, levelId);
            insert.setString(2, target);
            insert.setObject(3, createdBy);
            insert.setString(4, levelId);
            insert.setString(5, target);
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        if (source != null) {
            save(connection, id, source.settings(), source.diagnostic(), source.modules(), source.assessments(),
                    source.variants());
        }
        return id;
    }

    VersionDocument document(UUID versionId) {
        return read("read version", connection -> document(connection, versionId));
    }

    VersionDocument document(Connection connection, UUID versionId) throws SQLException {
        String levelId;
        String levelCode;
        String levelTitle;
        int number;
        String status;
        String kind;
        String publishedAt;
        String updatedAt;
        String diagnosticLesson;
        Settings settings;
        try (var query = connection.prepareStatement("""
                select v.level_id, l.code, l.title, v.number, v.status, v.kind, v.published_at, v.updated_at,
                       v.expected_competences, v.success_criteria, v.pass_percent, v.review_minutes,
                       v.midterm_minutes, v.final_minutes, v.diagnostic_lesson_id
                from catalogue.track_versions v join catalogue.levels l on l.id = v.level_id where v.id = ?
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Version introuvable.");
                levelId = rows.getString("level_id");
                levelCode = rows.getString("code");
                levelTitle = rows.getString("title");
                number = rows.getInt("number");
                status = rows.getString("status");
                kind = rows.getString("kind");
                publishedAt = text(rows.getObject("published_at", OffsetDateTime.class));
                updatedAt = text(rows.getObject("updated_at", OffsetDateTime.class));
                diagnosticLesson = rows.getString("diagnostic_lesson_id");
                settings = new Settings(texts(rows.getArray("expected_competences")), rows.getString("success_criteria"),
                        rows.getInt("pass_percent"), rows.getInt("review_minutes"), rows.getInt("midterm_minutes"),
                        rows.getInt("final_minutes"));
            }
        }
        Diagnostic diagnostic = null;
        if (diagnosticLesson != null) {
            try (var query = connection.prepareStatement("select title, description from catalogue.lessons where id = ?")) {
                query.setString(1, diagnosticLesson);
                try (var rows = query.executeQuery()) {
                    if (rows.next()) {
                        diagnostic = new Diagnostic(rows.getString("title"), rows.getString("description"),
                                QuestionViews.read(connection, diagnosticLesson));
                    }
                }
            }
        }
        Map<String, List<Placement>> placements = placements(connection, versionId);
        Map<String, List<Question>> versionQuestions = versionQuestions(connection, versionId);
        Map<String, List<Activity>> activities = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select a.module_id, a.id, a.kind, a.title, a.title_de, a.estimated_minutes, a.competences, a.lesson_id,
                       a.mission::text as mission, a.practice::text as practice, l.title as lesson_title,
                       l.description, l.description_de, l.transcript
                from catalogue.activities a left join catalogue.lessons l on l.id = a.lesson_id
                where a.version_id = ? order by a.module_id, a.position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    String lessonId = rows.getString("lesson_id");
                    String activityKind = rows.getString("kind");
                    Lesson lesson = lessonId == null ? null : new Lesson(rows.getString("lesson_title"),
                            rows.getString("description"), rows.getString("transcript"), rows.getString("description_de"));
                    List<Question> questions = lessonId == null || "lesson".equals(activityKind)
                            || "mission".equals(activityKind) ? List.of() : versionQuestions.getOrDefault(lessonId, List.of());
                    // La consigne, le texte à lire et la transcription d'un exercice sont rendus comme ceux d'une leçon :
                    // une nouvelle version les reprend et l'éditeur les affiche.
                    activities.computeIfAbsent(rows.getString("module_id"), key -> new ArrayList<>())
                            .add(new Activity(rows.getString("id"), activityKind, rows.getString("title"),
                                    rows.getInt("estimated_minutes"), texts(rows.getArray("competences")), lesson, questions,
                                    placements.getOrDefault(rows.getString("id"), List.of()),
                                    readJson(rows.getString("mission"), Mission.class),
                                    readJson(rows.getString("practice"), ActivityPractice.class), rows.getString("title_de")));
                }
            }
        }
        List<Module> modules = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, title, objective, prerequisites, vocabulary::text as vocabulary, practice::text as practice
                from catalogue.modules where version_id = ? order by position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    modules.add(new Module(rows.getString("id"), rows.getString("title"), rows.getString("objective"),
                            texts(rows.getArray("prerequisites")), activities.getOrDefault(rows.getString("id"), List.of()),
                            vocabulary(rows.getString("vocabulary")),
                            readJson(rows.getString("practice"), ModulePractice.class)));
                }
            }
        }
        List<Assessment> assessments = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select kind, title, description, parts::text from catalogue.version_assessments
                where version_id = ? order by case kind when 'midterm' then 1 else 2 end
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    assessments.add(new Assessment(rows.getString("kind"), rows.getString("title"),
                            rows.getString("description"), parts(rows.getString("parts"))));
                }
            }
        }
        return new VersionDocument(versionId, levelId, levelCode, levelTitle, number, status, kind, publishedAt,
                updatedAt, settings, diagnostic, modules, List.copyOf(assessments), variants(connection, versionId));
    }

    /** Sujets d'une banque d'examens ou d'examens blancs (avec leur format), par numéro (vide pour les autres genres). */
    List<ExamVariant> variants(Connection connection, UUID versionId) throws SQLException {
        List<ExamVariant> variants = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select number, title, description, sections::text as sections, parts::text as parts,
                       format::text as format
                from catalogue.exam_variants where version_id = ? order by number
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    try {
                        variants.add(new ExamVariant(rows.getInt("number"), rows.getString("title"),
                                rows.getString("description"),
                                json.readValue(rows.getString("sections"), new TypeReference<List<PracticeSection>>() {}),
                                json.readValue(rows.getString("parts"), new TypeReference<List<ExamPart>>() {}),
                                rows.getString("format") == null ? null
                                        : json.readValue(rows.getString("format"), VersionDocument.MockFormat.class)));
                    } catch (JsonProcessingException error) {
                        throw new SQLException("Sujet d’examen illisible", "XX000", error);
                    }
                }
            }
        }
        return List.copyOf(variants);
    }

    /** Remplace le contenu d'un brouillon : rien n'est enregistré si une écriture échoue. */
    void save(UUID versionId, Settings settings, Diagnostic diagnostic, List<Module> modules, List<Assessment> assessments) {
        save(versionId, settings, diagnostic, modules, assessments, List.of());
    }

    /** Remplace le contenu d'un brouillon, sujets d'examen compris (banque d'examens) ; tout ou rien. */
    void save(UUID versionId, Settings settings, Diagnostic diagnostic, List<Module> modules, List<Assessment> assessments,
              List<ExamVariant> variants) {
        transaction("save draft", connection -> {
            save(connection, versionId, settings, diagnostic, modules, assessments, variants);
            return null;
        });
    }

    void save(Connection connection, UUID versionId, Settings settings, Diagnostic diagnostic, List<Module> modules,
              List<Assessment> assessments) throws SQLException {
        save(connection, versionId, settings, diagnostic, modules, assessments, List.of());
    }

    void save(Connection connection, UUID versionId, Settings settings, Diagnostic diagnostic, List<Module> modules,
              List<Assessment> assessments, List<ExamVariant> variants) throws SQLException {
        // Une banque d'examens n'envoie pas forcément de réglages : ils ne servent à aucun calcul.
        if (settings == null) settings = VersionDocument.EXAM_SETTINGS;
        String levelId;
        int number;
        String kind;
        try (var lock = connection.prepareStatement(
                "select level_id, number, status, kind from catalogue.track_versions where id = ? for update")) {
            lock.setObject(1, versionId);
            try (var rows = lock.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Version introuvable.");
                if (!"draft".equals(rows.getString("status"))) {
                    throw HttpError.conflict("Cette version est publiée : créez un nouveau brouillon pour la modifier.");
                }
                levelId = rows.getString("level_id");
                number = rows.getInt("number");
                kind = rows.getString("kind");
            }
        }
        for (String sql : List.of(
                "delete from catalogue.exam_variants where version_id = ?",
                "delete from catalogue.version_assessments where version_id = ?",
                "delete from catalogue.media_placements where version_id = ?",
                "delete from catalogue.activities where version_id = ?",
                "delete from catalogue.modules where version_id = ?",
                "delete from catalogue.options where lesson_id in (select id from catalogue.lessons where version_id = ?)",
                "delete from catalogue.questions where lesson_id in (select id from catalogue.lessons where version_id = ?)",
                "update catalogue.track_versions set diagnostic_lesson_id = null where id = ?",
                "delete from catalogue.lessons where version_id = ?")) {
            try (var statement = connection.prepareStatement(sql)) {
                statement.setObject(1, versionId);
                statement.executeUpdate();
            }
        }
        String prefix = lessonPrefix(levelId, kind, number);
        String diagnosticLesson = diagnostic == null ? null : prefix + "diagnostic";
        // Un niveau complet compte des milliers de lignes : chaque table est écrite en un lot (un aller-retour avec
        // la base), dans l'ordre imposé par les clés étrangères.
        try (var lessons = connection.prepareStatement("""
                     insert into catalogue.lessons (id, level_id, title, description, transcript, media_ids, version_id,
                         description_de)
                     values (?, ?, ?, ?, ?, '{}', ?, ?)
                     """);
             var questions = connection.prepareStatement(QUESTION_INSERT);
             var options = connection.prepareStatement("""
                     insert into catalogue.options (lesson_id, question_id, id, position, label, correct, feedback)
                     values (?, ?, ?, ?, ?, ?, ?)
                     """);
             var moduleRows = connection.prepareStatement("""
                     insert into catalogue.modules (version_id, id, position, title, objective, prerequisites, vocabulary,
                         practice)
                     values (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb)
                     """);
             var activityRows = connection.prepareStatement("""
                     insert into catalogue.activities (version_id, id, module_id, position, kind, title,
                         estimated_minutes, competences, lesson_id, mission, practice, title_de)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?)
                     """);
             var placementRows = connection.prepareStatement("""
                     insert into catalogue.media_placements (version_id, activity_id, position, asset_id,
                         asset_version, usage, alt, caption, transcript_visibility, decorative, question_id, option_id)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                     """);
             var assessmentRows = connection.prepareStatement("""
                     insert into catalogue.version_assessments (version_id, kind, title, description, parts)
                     values (?, ?, ?, ?, ?::jsonb)
                     """);
             var variantRows = connection.prepareStatement("""
                     insert into catalogue.exam_variants (version_id, number, title, description, sections, parts,
                         format)
                     values (?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb)
                     """)) {
            if (diagnostic != null) {
                addLesson(lessons, diagnosticLesson, levelId, versionId, diagnostic.title(), diagnostic.description(), "", null);
                addQuestions(questions, options, diagnosticLesson, diagnostic.questions(), true);
            }
            int modulePosition = 0;
            for (Module module : modules) {
                moduleRows.setObject(1, versionId);
                moduleRows.setString(2, module.id());
                moduleRows.setInt(3, ++modulePosition);
                moduleRows.setString(4, VersionDocument.text(module.title()));
                moduleRows.setString(5, VersionDocument.text(module.objective()));
                moduleRows.setArray(6, connection.createArrayOf("text", VersionDocument.nonNull(module.prerequisites()).toArray()));
                moduleRows.setString(7, writeJson(vocabulary(module.vocabulary())));
                moduleRows.setString(8, module.practice() == null ? null : writeJson(module.practice().normalized()));
                moduleRows.addBatch();
                int activityPosition = 0;
                for (Activity activity : VersionDocument.nonNull(module.activities())) {
                    String lessonId = null;
                    boolean graded = "exercise".equals(activity.kind()) || "assessment".equals(activity.kind());
                    boolean mission = "mission".equals(activity.kind());
                    // Une mission a toujours sa leçon : la situation et la consigne lues par l'élève.
                    if (activity.lesson() != null || graded || mission) {
                        lessonId = prefix + activity.id();
                        Lesson lesson = activity.lesson();
                        addLesson(lessons, lessonId, levelId, versionId,
                                lesson == null ? activity.title() : orPlaceholder(lesson.title(), activity.title()),
                                lesson == null ? "" : VersionDocument.text(lesson.description()),
                                lesson == null ? "" : VersionDocument.text(lesson.transcript()),
                                lesson == null ? null : VersionDocument.german(lesson.descriptionDe()));
                        if (graded) addQuestions(questions, options, lessonId, activity.questions(), false);
                    }
                    activityRows.setObject(1, versionId);
                    activityRows.setString(2, activity.id());
                    activityRows.setString(3, module.id());
                    activityRows.setInt(4, ++activityPosition);
                    activityRows.setString(5, activity.kind());
                    activityRows.setString(6, VersionDocument.text(activity.title()));
                    activityRows.setInt(7, activity.estimatedMinutes());
                    activityRows.setArray(8, connection.createArrayOf("text", VersionDocument.nonNull(activity.competences()).toArray()));
                    activityRows.setString(9, lessonId);
                    activityRows.setString(10, mission && activity.mission() != null
                            ? writeJson(activity.mission().normalized()) : null);
                    activityRows.setString(11, activity.practice() == null ? null
                            : writeJson(activity.practice().normalized()));
                    activityRows.setString(12, VersionDocument.german(activity.titleDe()));
                    activityRows.addBatch();
                    int placementPosition = 0;
                    for (Placement placement : VersionDocument.nonNull(activity.placements())) {
                        placementRows.setObject(1, versionId);
                        placementRows.setString(2, activity.id());
                        placementRows.setInt(3, ++placementPosition);
                        placementRows.setString(4, placement.assetId());
                        placementRows.setInt(5, placement.assetVersion());
                        placementRows.setString(6, placement.usage());
                        placementRows.setString(7, placement.decorative() ? "" : VersionDocument.text(placement.alt()));
                        placementRows.setString(8, blankToNull(placement.caption()));
                        placementRows.setString(9, placement.transcriptVisibility());
                        placementRows.setBoolean(10, placement.decorative());
                        placementRows.setString(11, placement.questionId());
                        placementRows.setString(12, placement.optionId());
                        placementRows.addBatch();
                    }
                }
            }
            for (Assessment assessment : VersionDocument.nonNull(assessments)) {
                assessmentRows.setObject(1, versionId);
                assessmentRows.setString(2, assessment.kind());
                assessmentRows.setString(3, VersionDocument.text(assessment.title()));
                assessmentRows.setString(4, VersionDocument.text(assessment.description()));
                assessmentRows.setString(5, write(VersionDocument.nonNull(assessment.parts())));
                assessmentRows.addBatch();
            }
            for (ExamVariant variant : VersionDocument.nonNull(variants)) {
                variantRows.setObject(1, versionId);
                variantRows.setInt(2, variant.number());
                variantRows.setString(3, VersionDocument.text(variant.title()));
                variantRows.setString(4, VersionDocument.text(variant.description()));
                variantRows.setString(5, writeJson(VersionDocument.nonNull(variant.sections()).stream()
                        .map(section -> new PracticeSection(section.section(), VersionDocument.text(section.label()),
                                section.minutes(), section.maxPoints(), section.passPercent(),
                                VersionDocument.text(section.strategies())))
                        .toList()));
                variantRows.setString(6, writeJson(VersionDocument.nonNull(variant.parts()).stream()
                        .map(part -> new ExamPart(part.id(), part.section(), part.teil(), part.maxPoints(), part.competence(),
                                part.mode(), VersionDocument.text(part.title()), VersionDocument.text(part.instructions()),
                                VersionDocument.nonNull(part.questions()), VersionDocument.nonNull(part.criteria()),
                                VersionDocument.nonNull(part.placements()), part.skill(), part.sharedOptions() == null ? null
                                        : part.sharedOptions().stream().map(option -> new VersionDocument.SharedOption(
                                                option.id(), VersionDocument.text(option.label()))).toList(),
                                VersionDocument.german(part.instructionsDe())))
                        .toList()));
                variantRows.setString(7, variant.format() == null ? null : writeJson(variant.format()));
                variantRows.addBatch();
            }
            for (var batch : List.of(lessons, questions, options, moduleRows, activityRows, placementRows, assessmentRows,
                    variantRows)) {
                batch.executeBatch();
            }
        }
        try (var update = connection.prepareStatement("""
                update catalogue.track_versions set expected_competences = ?, success_criteria = ?, pass_percent = ?,
                    review_minutes = ?, midterm_minutes = ?, final_minutes = ?, diagnostic_lesson_id = ?, updated_at = now()
                where id = ?
                """)) {
            update.setArray(1, connection.createArrayOf("text", VersionDocument.nonNull(settings.expectedCompetences()).toArray()));
            update.setString(2, VersionDocument.text(settings.successCriteria()));
            update.setInt(3, settings.passPercent());
            update.setInt(4, settings.reviewMinutes());
            update.setInt(5, settings.midtermMinutes());
            update.setInt(6, settings.finalMinutes());
            update.setString(7, diagnosticLesson);
            update.setObject(8, versionId);
            update.executeUpdate();
        }
    }

    /**
     * Publie un brouillon complet : la version publiée précédente du même niveau et du même genre est retirée des
     * nouvelles attributions. Seule la publication d'un cours rend le niveau « publié » ; une banque d'entraînement ou des
     * modèles de certification accompagnent un cours publié (409 sinon) et ne touchent jamais au cours ni au niveau.
     * Les versions de médias référencées ont été publiées au préalable par Médias.
     */
    Published publish(UUID versionId, List<MediaRef> media) {
        return transaction("publish version", connection -> publish(connection, versionId, media));
    }

    Published publish(Connection connection, UUID versionId, List<MediaRef> media) throws SQLException {
        String levelId;
        String kind;
        try (var lock = connection.prepareStatement(
                "select level_id, status, kind from catalogue.track_versions where id = ? for update")) {
            lock.setObject(1, versionId);
            try (var rows = lock.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Version introuvable.");
                if (!"draft".equals(rows.getString("status"))) throw HttpError.conflict("Seul un brouillon se publie.");
                levelId = rows.getString("level_id");
                kind = rows.getString("kind");
            }
        }
        boolean course = VersionDocument.COURSE.equals(kind);
        // Verrou du niveau : un retrait simultané du cours ne laisse pas une banque publiée sur un niveau sans cours.
        try (var lock = connection.prepareStatement("select id from catalogue.levels where id = ? for update")) {
            lock.setString(1, levelId);
            lock.executeQuery().close();
        }
        if (!course) {
            try (var query = connection.prepareStatement("""
                    select 1 from catalogue.track_versions
                    where level_id = ? and kind = 'course' and status = 'published'
                    """)) {
                query.setString(1, levelId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) {
                        throw HttpError.conflict(VersionDocument.EXAM.equals(kind)
                                ? "Publiez d’abord le cours de ce niveau : une banque d’examens de passage accompagne un"
                                        + " cours publié."
                                : VersionDocument.MOCK.equals(kind)
                                ? "Publiez d’abord le cours de ce niveau : une banque d’examens blancs accompagne un cours"
                                        + " publié."
                                : "Publiez d’abord le cours de ce niveau : une banque d’exercices accompagne un cours publié.");
                    }
                }
            }
        }
        if (VersionDocument.EXAM.equals(kind) || VersionDocument.MOCK.equals(kind)) {
            List<Integer> changed = changedVariants(connection, versionId);
            if (!changed.isEmpty()) throw HttpError.conflict(changedVariantsMessage(changed));
        }
        try (var retire = connection.prepareStatement("""
                update catalogue.track_versions set status = 'retired', retired_at = now()
                where level_id = ? and kind = ? and status = 'published'
                """)) {
            retire.setString(1, levelId);
            retire.setString(2, kind);
            retire.executeUpdate();
        }
        try (var publish = connection.prepareStatement("""
                update catalogue.track_versions set status = 'published', published_at = now(), updated_at = now()
                where id = ?
                """)) {
            publish.setObject(1, versionId);
            publish.executeUpdate();
        }
        if (course) {
            try (var level = connection.prepareStatement("update catalogue.levels set status = 'published' where id = ?")) {
                level.setString(1, levelId);
                level.executeUpdate();
            }
            // EVO-157 : réservoir des jeux du niveau recalculé depuis le cours publié (jamais bloquant).
            GamePoolStore.rebuildOnPublish(connection, json, versionId);
        }
        return new Published(summary(connection, versionId), media);
    }

    /**
     * Sujets d'un brouillon de banque d'examens (ou d'examens blancs) dont le numéro a déjà été publié (version publiée ou
     * retirée du même niveau et du même genre) avec d'autres épreuves, d'autres parties ou un autre format : un numéro
     * publié ne change jamais de contenu, un sujet renouvelé prend un nouveau numéro (le tirage d'Évaluations et les
     * tentatives d'examens blancs reposent sur cette clé). La forme bilingue des consignes (EVO-128) et la mention de
     * non-affiliation d'un format ne font pas un autre sujet (ExamSubjects).
     */
    List<Integer> changedVariants(UUID versionId) {
        return read("check exam variants", connection -> changedVariants(connection, versionId));
    }

    List<Integer> changedVariants(Connection connection, UUID versionId) throws SQLException {
        java.util.SortedSet<Integer> numbers = new java.util.TreeSet<>();
        try (var query = connection.prepareStatement("""
                select d.number, p.parts::text, p.sections::text, p.format::text,
                       d.parts::text, d.sections::text, d.format::text
                from catalogue.exam_variants d
                join catalogue.track_versions dv on dv.id = d.version_id
                join catalogue.exam_variants p on p.number = d.number
                join catalogue.track_versions pv on pv.id = p.version_id
                where d.version_id = ? and pv.level_id = dv.level_id and pv.kind = dv.kind
                  and pv.status in ('published', 'retired') and pv.id <> dv.id
                  and (p.parts <> d.parts or p.sections <> d.sections or p.format is distinct from d.format)
                order by d.number
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    int number = rows.getInt(1);
                    if (numbers.contains(number)) continue;
                    if (!ExamSubjects.same(tree(rows.getString(2)), tree(rows.getString(3)), tree(rows.getString(4)),
                            tree(rows.getString(5)), tree(rows.getString(6)), tree(rows.getString(7)))) {
                        numbers.add(number);
                    }
                }
            }
        }
        return List.copyOf(numbers);
    }

    private com.fasterxml.jackson.databind.JsonNode tree(String text) throws SQLException {
        if (text == null) return null;
        try {
            return json.readTree(text);
        } catch (JsonProcessingException error) {
            throw new SQLException("Sujet d'examen illisible.", error);
        }
    }

    static String changedVariantsMessage(List<Integer> numbers) {
        String list = String.join(", ", numbers.stream().map(String::valueOf).toList());
        return (numbers.size() == 1 ? "Le sujet " + list + " a déjà été publié avec un autre contenu"
                : "Les sujets " + list + " ont déjà été publiés avec un autre contenu")
                + " : un sujet renouvelé prend un nouveau numéro.";
    }

    /**
     * Retire une version des nouvelles attributions ; les élèves inscrits gardent l'accès à leur version. Le niveau
     * reflète la disponibilité de son cours : au retrait d'un cours sans autre cours publié, il repasse en brouillon
     * (GET /levels ne le propose plus, GET /languages le marque non publié) jusqu'à la prochaine publication. Retirer une
     * banque ne change jamais le niveau.
     */
    VersionSummary retire(UUID versionId) {
        return transaction("retire version", connection -> retire(connection, versionId));
    }

    VersionSummary retire(Connection connection, UUID versionId) throws SQLException {
        String levelId;
        String kind;
        try (var update = connection.prepareStatement("""
                update catalogue.track_versions set status = 'retired', retired_at = now()
                where id = ? and status = 'published'
                returning level_id, kind
                """)) {
            update.setObject(1, versionId);
            try (var rows = update.executeQuery()) {
                if (!rows.next()) throw HttpError.conflict("Seule une version publiée peut être retirée.");
                levelId = rows.getString("level_id");
                kind = rows.getString("kind");
            }
        }
        if (VersionDocument.COURSE.equals(kind)) {
            try (var level = connection.prepareStatement("""
                    update catalogue.levels l set status = 'draft'
                    where l.id = ? and l.status = 'published'
                      and not exists (select 1 from catalogue.track_versions v
                                      where v.level_id = l.id and v.kind = 'course' and v.status = 'published')
                    """)) {
                level.setString(1, levelId);
                level.executeUpdate();
            }
        }
        return summary(connection, versionId);
    }

    private List<Part> parts(String value) throws SQLException {
        try {
            return json.readValue(value, new TypeReference<List<Part>>() {});
        } catch (JsonProcessingException error) {
            throw new SQLException("Parties d’évaluation illisibles", "XX000", error);
        }
    }

    private String write(List<Part> parts) throws SQLException {
        try {
            return json.writeValueAsString(parts);
        } catch (JsonProcessingException error) {
            throw new SQLException("Parties d’évaluation non sérialisables", "XX000", error);
        }
    }

    private static void addLesson(PreparedStatement lessons, String id, String levelId, UUID versionId, String title,
                                  String description, String transcript, String descriptionDe) throws SQLException {
        lessons.setString(1, id);
        lessons.setString(2, levelId);
        lessons.setString(3, title);
        lessons.setString(4, description);
        lessons.setString(5, transcript);
        lessons.setObject(6, versionId);
        lessons.setString(7, descriptionDe);
        lessons.addBatch();
    }

    /** Insertion d'une question (versions de parcours et séquences de film), énoncé allemand compris (EVO-128). */
    static final String QUESTION_INSERT = """
            insert into catalogue.questions (lesson_id, id, position, prompt, module_ref, type, explanation, spec, prompt_de)
            values (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?)
            """;

    static void addQuestions(PreparedStatement questionRows, PreparedStatement optionRows, String lessonId,
                                     List<Question> questions, boolean diagnostic) throws SQLException {
        int position = 0;
        for (Question question : VersionDocument.nonNull(questions)) {
            QuestionSpecs.Spec spec = QuestionSpecs.specOf(question);
            questionRows.setString(1, lessonId);
            questionRows.setString(2, question.id());
            questionRows.setInt(3, ++position);
            questionRows.setString(4, VersionDocument.text(question.prompt()));
            questionRows.setString(5, diagnostic ? question.moduleRef() : null);
            questionRows.setString(6, QuestionSpecs.typeOf(question));
            questionRows.setString(7, blankToNull(question.explanation()));
            questionRows.setString(8, spec == null ? null : QuestionSpecs.write(spec));
            questionRows.setString(9, VersionDocument.german(question.promptDe()));
            questionRows.addBatch();
            int optionPosition = 0;
            boolean correctSeen = false;
            for (Option option : VersionDocument.nonNull(question.options())) {
                // Un brouillon peut porter plusieurs bonnes réponses le temps de l'édition : seule la première est gardée,
                // et le contrôle de publication signale l'écart.
                boolean correct = option.correct() && !correctSeen;
                correctSeen |= correct;
                optionRows.setString(1, lessonId);
                optionRows.setString(2, question.id());
                optionRows.setString(3, option.id());
                optionRows.setInt(4, ++optionPosition);
                optionRows.setString(5, VersionDocument.text(option.label()));
                optionRows.setBoolean(6, correct);
                optionRows.setString(7, blankToNull(option.feedback()));
                optionRows.addBatch();
            }
        }
    }

    /** Questions de toutes les leçons d'une version, en une requête, rangées par leçon. */
    private Map<String, List<Question>> versionQuestions(Connection connection, UUID versionId) throws SQLException {
        Map<String, Map<String, Question>> byLesson = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select q.lesson_id, q.id, q.type, q.prompt, q.prompt_de, q.module_ref, q.explanation, q.spec::text as spec,
                       o.id as option_id, o.label, o.correct, o.feedback
                from catalogue.questions q
                join catalogue.lessons l on l.id = q.lesson_id
                left join catalogue.options o on o.lesson_id = q.lesson_id and o.question_id = q.id
                where l.version_id = ? order by q.lesson_id, q.position, o.position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    collect(byLesson.computeIfAbsent(rows.getString("lesson_id"), key -> new LinkedHashMap<>()), rows);
                }
            }
        }
        Map<String, List<Question>> result = new LinkedHashMap<>();
        byLesson.forEach((lessonId, questions) -> result.put(lessonId, List.copyOf(questions.values())));
        return result;
    }

    private static void collect(Map<String, Question> questions, ResultSet rows) throws SQLException {
        String id = rows.getString("id");
        Question question = questions.get(id);
        if (question == null) {
            question = new Question(id, rows.getString("type"), rows.getString("prompt"), rows.getString("module_ref"),
                    rows.getString("explanation"), new ArrayList<>(), QuestionSpecs.read(rows.getString("spec")),
                    rows.getString("prompt_de"));
            questions.put(id, question);
        }
        if (rows.getString("option_id") != null) {
            question.options().add(new Option(rows.getString("option_id"), rows.getString("label"),
                    rows.getBoolean("correct"), rows.getString("feedback")));
        }
    }

    /** Vocabulaire enregistré (jsonb), dans l'ordre du module. */
    private List<VocabularyEntry> vocabulary(String value) throws SQLException {
        if (value == null || value.isBlank()) return List.of();
        try {
            return json.readValue(value, new TypeReference<List<VocabularyEntry>>() {});
        } catch (JsonProcessingException error) {
            throw new SQLException("Vocabulaire illisible", "XX000", error);
        }
    }

    /** Vocabulaire à enregistrer : textes sans espaces de bord, champs facultatifs vides à null. */
    private static List<VocabularyEntry> vocabulary(List<VocabularyEntry> entries) {
        return VersionDocument.nonNull(entries).stream().map(entry -> new VocabularyEntry(entry.id(),
                VersionDocument.text(entry.word()), entry.article(), blankToNull(entry.plural()), entry.partOfSpeech(),
                VersionDocument.text(entry.translation()), blankToNull(entry.example()), blankToNull(entry.note()),
                entry.audio(), blankToNull(entry.translationEn()))).toList();
    }

    private <T> T readJson(String value, Class<T> type) throws SQLException {
        if (value == null || value.isBlank()) return null;
        try {
            return json.readValue(value, type);
        } catch (JsonProcessingException error) {
            throw new SQLException("Contenu illisible", "XX000", error);
        }
    }

    private String writeJson(Object value) throws SQLException {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new SQLException("Contenu non sérialisable", "XX000", error);
        }
    }

    private Map<String, List<Placement>> placements(Connection connection, UUID versionId) throws SQLException {
        Map<String, List<Placement>> placements = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select activity_id, asset_id, asset_version, usage, alt, caption, transcript_visibility, decorative,
                       question_id, option_id
                from catalogue.media_placements where version_id = ? order by activity_id, position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    placements.computeIfAbsent(rows.getString("activity_id"), key -> new ArrayList<>())
                            .add(new Placement(rows.getString("asset_id"), rows.getInt("asset_version"), rows.getString("usage"),
                                    rows.getString("alt"), rows.getString("caption"), rows.getString("transcript_visibility"),
                                    rows.getBoolean("decorative"), rows.getString("question_id"), rows.getString("option_id")));
                }
            }
        }
        return placements;
    }

    private boolean wouldLoop(Connection connection, String levelId, String prerequisiteId) throws SQLException {
        String current = prerequisiteId;
        for (int depth = 0; current != null && depth < 20; depth++) {
            if (current.equals(levelId)) return true;
            try (var query = connection.prepareStatement("select prerequisite_level_id from catalogue.levels where id = ?")) {
                query.setString(1, current);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.badRequest("Le niveau prérequis est introuvable.");
                    current = rows.getString(1);
                }
            }
        }
        return false;
    }

    private VersionSummary summary(Connection connection, UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select id, number, status, published_at, retired_at, updated_at, kind from catalogue.track_versions where id = ?
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return summary(rows);
            }
        }
    }

    private static VersionSummary summary(java.sql.ResultSet rows) throws SQLException {
        return new VersionSummary(rows.getObject("id", UUID.class), rows.getInt("number"), rows.getString("status"),
                text(rows.getObject("published_at", OffsetDateTime.class)), text(rows.getObject("retired_at", OffsetDateTime.class)),
                text(rows.getObject("updated_at", OffsetDateTime.class)), rows.getString("kind"));
    }

    private static String orPlaceholder(String value, String fallback) {
        String text = VersionDocument.text(value);
        return text.isEmpty() ? fallback : text;
    }

    private static String blankToNull(String value) {
        String text = VersionDocument.text(value);
        return text.isEmpty() ? null : text;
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

    private <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    private <T> T transaction(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    private static RuntimeException failure(String operation, SQLException error) {
        LOG.errorf("Catalogue database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        if ("P0001".equals(error.getSQLState())) {
            return HttpError.conflict("Cette version du parcours est publiée : créez une nouvelle version pour la modifier.");
        }
        return HttpError.unavailable("Le catalogue est temporairement indisponible.");
    }
}
