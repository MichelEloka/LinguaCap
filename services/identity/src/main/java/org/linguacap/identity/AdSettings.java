package org.linguacap.identity;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

/**
 * Réglage général des publicités (EVO-085, identity.ad_settings), tenu par le supra ou le chef administrateur :
 * enabled coupe ou rétablit les annonces de toute la plateforme ; disabledPlacements liste les emplacements coupés.
 * Emplacements : accueil des espaces, bibliothèque, après une séance ou un module (module), résultats d'examens
 * (examens), fin d'une série de cartes, et les fiches gratuites des pages publiques (fiches, EVO-090), vues par les
 * visiteurs sans compte. Le réglage par compte (Account.adsEnabled) s'ajoute aux emplacements des espaces.
 */
record AdSettings(boolean enabled, Set<String> disabledPlacements, UUID updatedBy, OffsetDateTime updatedAt) {
    static final List<String> PLACEMENTS = List.of("accueil", "bibliotheque", "module", "examens", "cartes", "fiches");
    /** Emplacements des pages publiques (EVO-090) : lus sans compte (GET /public/ads), jamais dans GET /me. */
    static final Set<String> PUBLIC_PLACEMENTS = Set.of("fiches");
    static final AdSettings DEFAULT = new AdSettings(true, Set.of(), null, null);

    AdSettings {
        disabledPlacements = Set.copyOf(disabledPlacements);
    }

    /** Emplacements actifs, dans l'ordre de PLACEMENTS ; aucun quand la plateforme est coupée. */
    List<String> activePlacements() {
        return enabled ? PLACEMENTS.stream().filter(placement -> !disabledPlacements.contains(placement)).toList() : List.of();
    }

    /** Emplacements actifs des espaces connectés (sans ceux des pages publiques). */
    List<String> accountPlacements() {
        return activePlacements().stream().filter(placement -> !PUBLIC_PLACEMENTS.contains(placement)).toList();
    }

    /** Emplacements actifs des pages publiques, pour les visiteurs sans compte (EVO-090). */
    List<String> publicPlacements() {
        return activePlacements().stream().filter(PUBLIC_PLACEMENTS::contains).toList();
    }

    /** Chaque emplacement et son état propre (actif ou coupé), indépendamment de l'interrupteur général. */
    Map<String, Boolean> placements() {
        Map<String, Boolean> states = new LinkedHashMap<>();
        for (String placement : PLACEMENTS) states.put(placement, !disabledPlacements.contains(placement));
        return states;
    }

    /** Changement partiel déjà contrôlé : enabled null laisse l'interrupteur, un emplacement absent garde son état. */
    AdSettings with(Boolean enabled, Map<String, Boolean> placements) {
        Set<String> disabled = new TreeSet<>(disabledPlacements);
        if (placements != null) {
            placements.forEach((placement, active) -> {
                if (active) disabled.remove(placement);
                else disabled.add(placement);
            });
        }
        return new AdSettings(enabled == null ? this.enabled : enabled, disabled, updatedBy, updatedAt);
    }

    boolean sameAs(AdSettings other) {
        return enabled == other.enabled && disabledPlacements.equals(other.disabledPlacements);
    }
}
