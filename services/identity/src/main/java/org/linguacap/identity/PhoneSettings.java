package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.identity.IdentityResource.PhoneStatus;

/**
 * État de la vérification du téléphone (EVO-096) : en service quand Twilio est configuré, exigée de chaque compte
 * quand le réglage le demande. {@link #requiredSetting()} est la seule lecture de ce réglage : il vient pour l'instant
 * de la configuration (PHONE_REQUIRED) et se rebranchera ici, et ici seulement, sur un réglage de l'administration.
 */
@ApplicationScoped
class PhoneSettings {
    @Inject TwilioVerify twilio;

    @ConfigProperty(name = "lingua.phone.required", defaultValue = "false") boolean required;

    /** Twilio est configuré : sans cela rien n'est exigé et les routes du téléphone répondent 503. */
    boolean available() {
        return twilio.configured();
    }

    /** Réglage « chaque compte vérifie son téléphone » ; sans effet tant que la vérification n'est pas en service. */
    boolean requiredSetting() {
        return required;
    }

    /** Téléphone du compte tel que {@code GET /me} le sert. */
    PhoneStatus view(Account account) {
        return PhoneRules.view(account, available(), requiredSetting());
    }
}
