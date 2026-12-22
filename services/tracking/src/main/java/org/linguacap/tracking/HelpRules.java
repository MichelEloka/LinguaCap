package org.linguacap.tracking;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles de l'aide contextuelle (EVO-119), sans accès à la base : identifiant d'une aide, choix de la personne et date à
 * laquelle une aide remise à plus tard revient. Le catalogue des aides (texte, élément pointé, profil) appartient à
 * l'interface ; le serveur garde seulement les choix de chaque compte, valables sur tous ses appareils.
 */
final class HelpRules {
    static final String LATER = "later";
    static final String MASTERED = "mastered";
    /** « Revoir l'aide plus tard » : elle revient dans quatre jours. */
    static final Duration LATER_DELAY = Duration.ofDays(4);
    /** Choix gardés au plus par compte (le catalogue en compte quelques dizaines). */
    static final int MAX_CHOICES = 300;
    /** Identifiant d'une aide : mots en minuscules et chiffres reliés par un tiret, 60 caractères au plus. */
    static final Pattern TIP_ID = Pattern.compile("[a-z][a-z0-9]*(-[a-z0-9]+)*");
    static final int TIP_ID_MAX = 60;

    private HelpRules() {}

    /** Identifiant d'une aide (400 sinon). */
    static String tipId(String value) {
        if (value == null || value.length() > TIP_ID_MAX || !TIP_ID.matcher(value).matches()) {
            throw HttpError.badRequest("Aide inconnue : identifiant en minuscules et tirets, 60 caractères au plus.");
        }
        return value;
    }

    /** Choix : later (revoir plus tard) ou mastered (je maîtrise déjà) ; 400 sinon. */
    static String choice(String value) {
        if (!LATER.equals(value) && !MASTERED.equals(value)) {
            throw HttpError.badRequest("Choix inconnu : later (revoir plus tard) ou mastered (ne plus revoir).");
        }
        return value;
    }

    /** Date de retour d'une aide remise à plus tard ; null pour « je maîtrise déjà ». */
    static OffsetDateTime until(String choice, OffsetDateTime now) {
        return LATER.equals(choice) ? now.plus(LATER_DELAY) : null;
    }

    /** Réglage « aide activée » : vrai ou faux exigé (400 sinon). */
    static boolean enabled(Boolean value) {
        if (value == null) throw HttpError.badRequest("Indiquez enabled (vrai ou faux).");
        return value;
    }

    /** Une aide est-elle à montrer selon le choix gardé ? Jamais si maîtrisée ; remise à plus tard : à partir de until. */
    static boolean due(String choice, OffsetDateTime until, OffsetDateTime now) {
        if (choice == null) return true;
        if (MASTERED.equals(choice)) return false;
        return until == null || !now.isBefore(until);
    }
}
