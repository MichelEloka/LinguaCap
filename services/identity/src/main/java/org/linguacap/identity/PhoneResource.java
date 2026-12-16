package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import org.linguacap.common.HttpError;
import org.linguacap.identity.IdentityResource.CurrentProfile;

/**
 * Vérification du numéro de téléphone par un code SMS (EVO-096), pour le compte connecté dont l'accès est ouvert : il
 * demande un code pour son numéro, puis saisit le code reçu. Le SMS part d'Identités par Twilio Verify ; les débits de
 * {@link PhoneRules} protègent le crédit Twilio. Tant que Twilio n'est pas configuré, la fonction est en sommeil : les
 * deux routes répondent 503, rien n'est envoyé ni écrit. Seule l'administration lit le numéro d'un autre compte.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class PhoneResource {
    @Inject Accounts accounts;
    @Inject PhoneStore store;
    @Inject TwilioVerify twilio;
    @Inject IdentityResource profiles;

    /**
     * Demande d'un code pour un numéro : { "phone": "+33 6 12 34 56 78" }. Le numéro normalisé devient le numéro en
     * attente du compte et Twilio lui envoie un code, dans la langue de l'interface du compte. 204. 400 pour un numéro
     * incomplet, qui ne peut pas recevoir de SMS, ou un champ inconnu ; 409 pour un numéro déjà vérifié par ce compte,
     * déjà porté par cinq comptes, ou un débit atteint (le message dit quand réessayer) ; 503 en sommeil ou si Twilio
     * ne répond pas.
     */
    @POST
    @Path("/me/phone/code")
    @Consumes(MediaType.APPLICATION_JSON)
    public void requestCode(JsonNode body) {
        Account caller = accounts.current();
        requireAvailable();
        String phone = PhoneRules.normalize(PhoneRules.field(body, "phone"));
        PhoneRules.checkNotVerified(caller.phone(), phone);
        PhoneStore.Attempt attempt = store.reserveSend(caller.id(), phone);
        switch (twilio.send(phone, PhoneRules.locale(caller.nativeLanguage()))) {
            case SENT -> { }
            case INVALID_NUMBER -> {
                store.sendFailed(attempt, caller.id(), true);
                throw HttpError.badRequest(PhoneRules.UNREACHABLE_NUMBER);
            }
            case RATE_LIMITED -> {
                // Un code envoyé plus tôt à ce numéro reste valable : il attend toujours sa vérification.
                store.sendFailed(attempt, caller.id(), false);
                throw HttpError.conflict(PhoneRules.PROVIDER_SEND_LIMIT);
            }
            case UNAVAILABLE -> {
                store.sendFailed(attempt, caller.id(), true);
                throw HttpError.unavailable(PhoneRules.UNAVAILABLE);
            }
        }
    }

    /**
     * Saisie du code reçu : { "code": "123456" }. Code accepté : le numéro en attente devient le numéro vérifié du
     * compte ; renvoie le profil comme {@code GET /me}. 400 pour un code qui n'a pas 4 à 10 chiffres ou un champ
     * inconnu ; 409 sans code demandé, pour un code incorrect ou expiré, ou trop d'essais ; 503 en sommeil ou si Twilio
     * ne répond pas.
     */
    @POST
    @Path("/me/phone/verification")
    @Consumes(MediaType.APPLICATION_JSON)
    public CurrentProfile verify(JsonNode body) {
        Account caller = accounts.current();
        requireAvailable();
        String code = PhoneRules.checkCode(PhoneRules.field(body, "code"));
        PhoneStore.Attempt attempt = store.reserveCheck(caller.id());
        switch (twilio.check(attempt.phone(), code)) {
            case APPROVED -> store.approve(attempt, caller.id());
            // L'essai reste inscrit « refused » : il compte dans le débit des essais.
            case REFUSED -> throw HttpError.conflict(PhoneRules.WRONG_CODE);
            case EXPIRED -> {
                store.checkFailed(attempt, caller.id());
                throw HttpError.conflict(PhoneRules.EXPIRED_CODE);
            }
            case RATE_LIMITED -> {
                store.checkFailed(attempt, caller.id());
                throw HttpError.conflict(PhoneRules.PROVIDER_CHECK_LIMIT);
            }
            case UNAVAILABLE -> {
                store.checkFailed(attempt, caller.id());
                throw HttpError.unavailable(PhoneRules.UNAVAILABLE);
            }
        }
        accounts.forget();
        return profiles.me();
    }

    /** En sommeil sans la configuration de Twilio : 503, avant toute lecture du corps. */
    private void requireAvailable() {
        if (!twilio.configured()) throw HttpError.unavailable(PhoneRules.UNAVAILABLE);
    }
}
