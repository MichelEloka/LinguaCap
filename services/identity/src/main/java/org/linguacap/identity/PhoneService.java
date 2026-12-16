package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.Optional;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * Vérification du téléphone (EVO-096) vue des réglages : le service de SMS est-il configuré ? Tant qu'il ne l'est pas,
 * la vérification dort : rien n'est exigé de personne et le réglage « téléphone exigé » ne peut pas être activé.
 */
@ApplicationScoped
class PhoneService {
    @ConfigProperty(name = "lingua.twilio.account-sid") Optional<String> accountSid;
    @ConfigProperty(name = "lingua.twilio.auth-token") Optional<String> authToken;
    @ConfigProperty(name = "lingua.twilio.verify-service-sid") Optional<String> serviceSid;

    /** Les trois valeurs de Twilio Verify sont présentes. */
    boolean available() {
        return present(accountSid) && present(authToken) && present(serviceSid);
    }

    private static boolean present(Optional<String> value) {
        return value != null && value.filter(text -> !text.isBlank()).isPresent();
    }
}
