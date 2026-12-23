package org.linguacap.catalogue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.linguacap.catalogue.GamePoolBuilder.Pool;
import org.linguacap.catalogue.GamePoolStore.Course;
import org.linguacap.catalogue.GamePoolStore.Summary;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Réservoirs des jeux (EVO-157) : routes internes lues par Apprentissage (jeux seuls sur tout le niveau, parties en
 * direct, défi LinguaKlar du jour) et par les jeux à venir, jamais exposées par la passerelle. Le réservoir d'un niveau
 * est celui de son cours publié ; il est reconstruit à la lecture s'il manque ou s'il date d'un format plus ancien.
 */
@Path("/v1/internal/game-pools")
@Produces(MediaType.APPLICATION_JSON)
public class GamePoolResource {
    private static final String UNAVAILABLE = "Le réservoir des jeux est temporairement indisponible.";

    @Inject AgroalDataSource dataSource;
    @Inject Actor actor;
    @Inject ObjectMapper json;

    /** Réservoir du cours publié d'un niveau (level : A1…C2) ; 404 si le niveau n'a pas de cours publié. */
    @GET
    public Pool level(@QueryParam("languageId") String languageId, @QueryParam("level") String level) {
        actor.id();
        String code = levelCode(level);
        String language = language(languageId);
        try (Connection connection = dataSource.getConnection()) {
            Course course = GamePoolStore.published(connection, language, code);
            if (course == null) throw HttpError.notFound("Ce niveau n’a pas de cours publié.");
            return GamePoolStore.read(connection, json, course);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable(UNAVAILABLE);
        }
    }

    /** Comptes des réservoirs des cours publiés, dans l'ordre des niveaux (administration des défis). */
    @GET
    @Path("/summary")
    public List<Summary> summary(@QueryParam("languageId") String languageId) {
        actor.id();
        String language = language(languageId);
        try (Connection connection = dataSource.getConnection()) {
            return GamePoolStore.summaries(connection, json, language);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable(UNAVAILABLE);
        }
    }

    /** Réservoir d'un cours publié ou retiré (version suivie par un élève inscrit) ; 404 sinon. */
    @GET
    @Path("/versions/{versionId}")
    public Pool version(@PathParam("versionId") UUID versionId) {
        actor.id();
        try (Connection connection = dataSource.getConnection()) {
            Course course = GamePoolStore.course(connection, versionId);
            if (course == null) throw HttpError.notFound("Parcours introuvable.");
            return GamePoolStore.read(connection, json, course);
        } catch (JsonProcessingException | SQLException error) {
            throw HttpError.unavailable(UNAVAILABLE);
        }
    }

    static String levelCode(String level) {
        String code = level == null ? "" : level.strip().toUpperCase(Locale.ROOT);
        if (!code.matches("[ABC][12]")) throw HttpError.badRequest("Niveau invalide.");
        return code;
    }

    static String language(String languageId) {
        if (languageId == null || languageId.isBlank()) return null;
        String language = languageId.strip().toLowerCase(Locale.ROOT);
        if (!language.matches("[a-z]{2}")) throw HttpError.badRequest("Langue invalide.");
        return language;
    }
}
