package org.linguacap.learning;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Effacement d'un compte (EVO-049) pour les ressources d'école (EVO-126), appelé par {@link LearningErasure} avant
 * l'effacement des ressources personnelles : une ressource partagée avec une école reste (G) pour ses professeurs, son
 * auteur et ses modifications gardent leur identifiant ; les noms figés de la personne (auteur, dernier à l'avoir
 * modifiée, auteur d'une entrée d'historique) deviennent « Compte supprimé » (A). Rejouable.
 */
final class SchoolResourceErasure {
    static final String ERASED_NAME = "Compte supprimé";

    private SchoolResourceErasure() {}

    static Map<String, Integer> anonymize(Connection connection, UUID userId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        int names = update(connection, """
                update learning.teacher_resources set author_name = ?
                where owner_id = ? and school_id is not null and author_name is distinct from ?
                """, ERASED_NAME, userId, ERASED_NAME);
        names += update(connection, """
                update learning.teacher_resources set updated_by_name = ?
                where updated_by = ? and school_id is not null and updated_by_name is distinct from ?
                """, ERASED_NAME, userId, ERASED_NAME);
        counts.put("school_resource_names", names);
        counts.put("school_resource_revisions", update(connection, """
                update learning.teacher_resource_revisions set editor_name = ?
                where edited_by = ? and editor_name is distinct from ?
                """, ERASED_NAME, userId, ERASED_NAME));
        return counts;
    }

    private static int update(Connection connection, String sql, Object... values) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < values.length; index++) statement.setObject(index + 1, values[index]);
            return statement.executeUpdate();
        }
    }
}
