package org.linguacap.catalogue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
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
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Réserve du quiz en direct (EVO-122, §4.4 du plan) : route interne lue par Évaluations, jamais exposée par la passerelle.
 * Pour un cours publié ou retiré (jamais un brouillon, une banque d'entraînement, d'examens ni d'examens blancs) :
 * modules, lexique des modules (mot, article, nature, traduction), et questions à choix des exercices et des révisions,
 * avec leur corrigé (Évaluations le garde côté serveur, comme pour une remise), sans support audio placé sur l'activité
 * ni sur la question, d'un énoncé de 200 caractères au plus, avec 2 réponses au moins, sans renvoi à un texte, un document
 * ou un son. modules : identifiants séparés par des virgules (30 au plus) ; absent : tout le cours.
 */
@Path("/v1/internal/tracks/{versionId}/quiz-pool")
@Produces(MediaType.APPLICATION_JSON)
public class QuizPoolResource {
    private static final Pattern MODULE_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    /** Énoncés qui renvoient à un support absent du quiz (même liste qu'Évaluations, LiveGenerator). */
    static final Pattern NEEDS_SUPPORT = Pattern.compile(
            "(?iU)\\b(écoutez|écoute|entendez|audio|enregistrement|le texte|ce texte|du texte|le document|ce document"
                    + "|le dialogue|ce dialogue|l[’']annonce|le message|ce message|l[’']image|la photo|d[’']après|selon le)\\b");
    private static final int MAX_VOCABULARY = 2000;
    private static final int MAX_QUESTIONS = 1000;

    @Inject AgroalDataSource dataSource;
    @Inject Actor actor;
    @Inject ObjectMapper json;

    @GET
    public Pool pool(@PathParam("versionId") UUID versionId, @QueryParam("modules") String modules) {
        actor.id();
        Set<String> wanted = modules(modules);
        try (Connection connection = dataSource.getConnection()) {
            String levelCode = levelOf(connection, versionId);
            List<ModuleRef> moduleRefs = new ArrayList<>();
            List<Word> vocabulary = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select id, title, vocabulary::text as vocabulary from catalogue.modules where version_id = ? order by position
                    """)) {
                query.setObject(1, versionId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        String id = rows.getString("id");
                        if (!wanted.isEmpty() && !wanted.contains(id)) continue;
                        moduleRefs.add(new ModuleRef(id, rows.getString("title")));
                        String stored = rows.getString("vocabulary");
                        List<VocabularyEntry> entries = stored == null ? List.of()
                                : json.readValue(stored, new TypeReference<List<VocabularyEntry>>() {});
                        for (VocabularyEntry entry : entries) {
                            Word word = word(id, entry);
                            if (word != null && vocabulary.size() < MAX_VOCABULARY) vocabulary.add(word);
                        }
                    }
                }
            }
            if (!wanted.isEmpty() && moduleRefs.isEmpty()) throw HttpError.notFound("Aucun de ces modules n’est dans ce cours.");
            return new Pool(versionId, levelCode, List.copyOf(moduleRefs), List.copyOf(vocabulary),
                    questions(connection, versionId, wanted));
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable("Les contenus du cours sont temporairement indisponibles.");
        }
    }

    static Set<String> modules(String value) {
        Set<String> modules = new LinkedHashSet<>();
        if (value == null || value.isBlank()) return modules;
        for (String part : value.split(",")) {
            String id = part.strip();
            if (!MODULE_ID.matcher(id).matches() || id.length() > 64) throw HttpError.badRequest("Identifiant de module invalide.");
            modules.add(id);
        }
        if (modules.size() > 30) throw HttpError.badRequest("30 modules au plus.");
        return modules;
    }

    /** Niveau d'un cours publié ou retiré ; 404 pour un brouillon, une banque ou une version inconnue. */
    private static String levelOf(Connection connection, UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select l.code from catalogue.track_versions v join catalogue.levels l on l.id = v.level_id
                where v.id = ? and v.status in ('published', 'retired') and v.kind = 'course'
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Parcours introuvable.");
                return rows.getString(1);
            }
        }
    }

    /** Entrée du lexique gardée : un mot et sa traduction, l'article seulement s'il est der, die ou das. */
    static Word word(String moduleId, VocabularyEntry entry) {
        if (entry == null) return null;
        String word = VersionDocument.text(entry.word());
        String translation = VersionDocument.text(entry.translation());
        if (word.isEmpty() || translation.isEmpty() || entry.id() == null) return null;
        String article = VersionDocument.text(entry.article());
        return new Word(moduleId, entry.id(), word, Set.of("der", "die", "das").contains(article) ? article : null,
                VersionDocument.text(entry.partOfSpeech()), translation);
    }

    /** Question gardée : énoncé court et autonome, 2 réponses au moins, une bonne réponse au moins. */
    static boolean accepted(String prompt, List<Choice> options, List<String> correctIds) {
        return prompt != null && !prompt.isBlank() && prompt.length() <= 200 && options.size() >= 2 && !correctIds.isEmpty()
                && !NEEDS_SUPPORT.matcher(prompt).find();
    }

    private static List<PoolQuestion> questions(Connection connection, UUID versionId, Set<String> wanted)
            throws SQLException {
        Map<String, PoolQuestion> questions = new LinkedHashMap<>();
        Map<String, List<Choice>> options = new LinkedHashMap<>();
        Map<String, List<String>> correct = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select a.module_id, a.id as activity_id, a.lesson_id, a.competences, q.id as question_id, q.prompt,
                       o.id as option_id, o.label, o.correct
                from catalogue.activities a
                join catalogue.questions q on q.lesson_id = a.lesson_id
                join catalogue.options o on o.lesson_id = q.lesson_id and o.question_id = q.id
                where a.version_id = ? and a.kind in ('exercise', 'review') and coalesce(nullif(q.type, ''), 'choice') = 'choice'
                  and not exists (select 1 from catalogue.media_placements p
                                  where p.version_id = a.version_id and p.activity_id = a.id
                                    and (p.usage = 'audio' or p.question_id = q.id))
                order by a.position, q.position, o.position
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    String moduleId = rows.getString("module_id");
                    if (!wanted.isEmpty() && !wanted.contains(moduleId)) continue;
                    String key = rows.getString("lesson_id") + "/" + rows.getString("question_id");
                    if (!questions.containsKey(key)) {
                        if (questions.size() >= MAX_QUESTIONS) break;
                        List<String> competences = texts(rows.getArray("competences"));
                        questions.put(key, new PoolQuestion(moduleId, rows.getString("activity_id"), rows.getString("lesson_id"),
                                rows.getString("question_id"), competences.isEmpty() ? null : competences.get(0),
                                VersionDocument.text(rows.getString("prompt")), List.of(), List.of()));
                        options.put(key, new ArrayList<>());
                        correct.put(key, new ArrayList<>());
                    }
                    String label = VersionDocument.text(rows.getString("label"));
                    if (label.isEmpty()) continue;
                    options.get(key).add(new Choice(rows.getString("option_id"), label));
                    if (rows.getBoolean("correct")) correct.get(key).add(rows.getString("option_id"));
                }
            }
        }
        List<PoolQuestion> kept = new ArrayList<>();
        for (var entry : questions.entrySet()) {
            PoolQuestion question = entry.getValue();
            List<Choice> choices = options.get(entry.getKey());
            List<String> right = correct.get(entry.getKey());
            if (!accepted(question.prompt(), choices, right)) continue;
            kept.add(new PoolQuestion(question.moduleId(), question.activityId(), question.lessonId(), question.questionId(),
                    question.competence(), question.prompt(), List.copyOf(choices), List.copyOf(right)));
        }
        return List.copyOf(kept);
    }

    private static List<String> texts(Array array) throws SQLException {
        if (array == null) return List.of();
        List<String> values = new ArrayList<>();
        for (Object value : (Object[]) array.getArray()) values.add(String.valueOf(value));
        return values;
    }

    public record ModuleRef(String id, String title) {}

    public record Word(String moduleId, String entryId, String word, String article, String partOfSpeech, String translation) {}

    public record Choice(String id, String label) {}

    public record PoolQuestion(String moduleId, String activityId, String lessonId, String questionId, String competence,
                               String prompt, List<Choice> options, List<String> correctIds) {}

    public record Pool(UUID versionId, String levelCode, List<ModuleRef> modules, List<Word> vocabulary,
                       List<PoolQuestion> questions) {}
}
