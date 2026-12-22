package org.linguacap.learning;

import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Langue des consignes de l'élève (EVO-128), sur tous ses appareils :
 * <ul>
 *   <li>{@code GET /v1/learning/instruction-language} : réglage général (auto : selon le niveau, A1 en français, A2 et
 *   plus en allemand ; de ; fr) et choix mémorisés par cours (module) ou par examen ({scope: de|fr}).</li>
 *   <li>{@code PUT /v1/learning/instruction-language} {@code {scope, language}} : scope absent ou vide pour le réglage
 *   général (auto, de ou fr) ; identifiant d'un module ou d'un examen (exam-a2, mock-b1) pour un choix propre (de ou
 *   fr ; auto le retire : le cours suit à nouveau le réglage général). Répond la nouvelle vue.</li>
 * </ul>
 * Seul l'élève lui-même lit et modifie ses choix ; aucun appel à un autre service.
 */
@Path("/v1/learning/instruction-language")
@Produces(MediaType.APPLICATION_JSON)
public class InstructionLanguageResource {
    private static final Logger LOG = Logger.getLogger(InstructionLanguageResource.class);
    static final Set<String> LANGUAGES = Set.of("auto", "de", "fr");
    static final Pattern SCOPE = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    static final int MAX_SCOPE = 80;
    /** Choix mémorisés au plus par élève : au-delà, les plus anciens sont oubliés. */
    static final int MAX_SCOPES = 400;

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;

    /** general : auto, de ou fr ; scopes : choix propres à un cours ou à un examen (de ou fr). */
    public record InstructionLanguages(String general, Map<String, String> scopes) {}

    /** scope : null ou vide pour le réglage général. */
    public record InstructionLanguageChoice(String scope, String language) {}

    @GET
    public InstructionLanguages read() {
        UUID learnerId = actor.id();
        try (Connection connection = dataSource.getConnection()) {
            return read(connection, learnerId);
        } catch (SQLException error) {
            LOG.errorf("Instruction language read failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("La langue des consignes est temporairement indisponible.");
        }
    }

    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    public InstructionLanguages choose(InstructionLanguageChoice request) {
        UUID learnerId = actor.id();
        String scope = scope(request == null ? null : request.scope());
        String language = language(scope, request == null ? null : request.language());
        try (Connection connection = dataSource.getConnection()) {
            if (!scope.isEmpty() && "auto".equals(language)) {
                try (var delete = connection.prepareStatement(
                        "delete from learning.instruction_languages where learner_id = ? and scope = ?")) {
                    delete.setObject(1, learnerId);
                    delete.setString(2, scope);
                    delete.executeUpdate();
                }
            } else {
                try (var upsert = connection.prepareStatement("""
                        insert into learning.instruction_languages (learner_id, scope, language) values (?, ?, ?)
                        on conflict (learner_id, scope) do update set language = excluded.language, updated_at = now()
                        """)) {
                    upsert.setObject(1, learnerId);
                    upsert.setString(2, scope);
                    upsert.setString(3, language);
                    upsert.executeUpdate();
                }
                // Borne : les choix de cours les plus anciens sont oubliés au-delà de MAX_SCOPES.
                try (var prune = connection.prepareStatement("""
                        delete from learning.instruction_languages where learner_id = ? and scope <> '' and scope in (
                            select scope from learning.instruction_languages where learner_id = ? and scope <> ''
                            order by updated_at desc offset ?)
                        """)) {
                    prune.setObject(1, learnerId);
                    prune.setObject(2, learnerId);
                    prune.setInt(3, MAX_SCOPES);
                    prune.executeUpdate();
                }
            }
            return read(connection, learnerId);
        } catch (SQLException error) {
            LOG.errorf("Instruction language update failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("La langue des consignes est temporairement indisponible.");
        }
    }

    /** Portée d'un choix : vide (réglage général) ou identifiant de cours ou d'examen ; 400 sinon. */
    static String scope(String value) {
        String scope = value == null ? "" : value.strip();
        if (!scope.isEmpty() && (scope.length() > MAX_SCOPE || !SCOPE.matcher(scope).matches())) {
            throw HttpError.badRequest("Cours inconnu : indiquez l’identifiant du module ou de l’examen.");
        }
        return scope;
    }

    /** Langue choisie : auto, de ou fr ; 400 sinon. */
    static String language(String scope, String value) {
        if (value == null || !LANGUAGES.contains(value)) {
            throw HttpError.badRequest("Langue des consignes : allemand (de), français (fr) ou selon le niveau (auto).");
        }
        return value;
    }

    static InstructionLanguages read(Connection connection, UUID learnerId) throws SQLException {
        String general = "auto";
        Map<String, String> scopes = new LinkedHashMap<>();
        try (var query = connection.prepareStatement(
                "select scope, language from learning.instruction_languages where learner_id = ? order by scope")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    if (rows.getString(1).isEmpty()) general = rows.getString(2);
                    else scopes.put(rows.getString(1), rows.getString(2));
                }
            }
        }
        return new InstructionLanguages(general, scopes);
    }
}
