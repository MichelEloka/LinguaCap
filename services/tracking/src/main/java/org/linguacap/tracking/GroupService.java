package org.linguacap.tracking;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;

/** Groupes de discussion (EVO-129) : actions sur les messages d'un groupe (à compléter avec les groupes). */
@ApplicationScoped
class GroupService {
    void typing(Caller caller, UUID groupId) {
        throw HttpError.notFound("Groupe introuvable.");
    }

    void checkReaction(Caller caller, UUID messageId) {
        throw HttpError.notFound("Ce message est introuvable.");
    }

    void deleteMessage(Caller caller, UUID messageId) {
        throw HttpError.notFound("Ce message est introuvable.");
    }
}
