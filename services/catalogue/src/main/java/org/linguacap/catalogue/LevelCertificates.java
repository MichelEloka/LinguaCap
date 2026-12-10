package org.linguacap.catalogue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Équivalences d'un niveau avec les certificats connus (EVO-019) : liste ordonnée d'examens reconnus qui visent ce niveau
 * (coverage « level ») ou le couvrent parmi d'autres (« range »), portée par le niveau du catalogue
 * (catalogue.levels.certificates). Ni lien ni logo : aucun lien mort à surveiller, aucune apparence de partenariat.
 * Toujours affichées comme indicatives, avec la mention de non-affiliation (interface).
 */
final class LevelCertificates {
    static final int MAX_ENTRIES = 12;
    static final int MIN_TEXT = 2;
    static final int MAX_NAME = 80;
    static final int MAX_ISSUER = 80;
    static final int MAX_NOTE = 160;
    /** Taille de la liste enregistrée, bornée aussi par la base (levels_certificates_check). */
    static final int MAX_BYTES = 4096;
    static final String LEVEL = "level";
    static final String RANGE = "range";
    private static final Set<String> COVERAGES = Set.of(LEVEL, RANGE);
    /** Un lien, une adresse ou une balise n'ont pas leur place dans une équivalence. */
    private static final Pattern LINK = Pattern.compile("(?i)(://|www\\.|[<>]|\\.(com|org|net|de|at|ch|fr)(/|\\b))");
    private static final Pattern SPACES = Pattern.compile("\\s+");
    private static final ObjectMapper JSON = new ObjectMapper();

    private LevelCertificates() {}

    /**
     * Examen reconnu : intitulé exact publié par l'organisme (2 à 80 caractères), organisme (2 à 80), portée (level :
     * l'examen vise ce niveau ; range : il couvre plusieurs niveaux, dont celui-ci) et précision courte (160 au plus).
     */
    public record Certificate(String name, String issuer, String coverage, String note) {}

    /**
     * Liste à enregistrer : espaces de bord et doublés retirés, portée « level » par défaut, note vide par défaut. 400 si
     * une entrée est vide, trop longue, porte un lien, une portée inconnue ou un intitulé déjà présent (casse ignorée),
     * ou si la liste dépasse 12 entrées ou 4 Ko.
     */
    static List<Certificate> normalize(List<Certificate> entries) {
        if (entries == null) return null;
        if (entries.size() > MAX_ENTRIES) {
            throw HttpError.badRequest("Un niveau compte " + MAX_ENTRIES + " équivalences au plus.");
        }
        List<Certificate> normalized = new ArrayList<>();
        Set<String> names = new HashSet<>();
        for (int index = 0; index < entries.size(); index++) {
            Certificate entry = entries.get(index);
            String position = "l’équivalence " + (index + 1);
            if (entry == null) throw HttpError.badRequest("Complétez " + position + ".");
            String name = clean(entry.name());
            String issuer = clean(entry.issuer());
            String note = clean(entry.note());
            String coverage = entry.coverage() == null ? LEVEL : entry.coverage().strip();
            if (name.length() < MIN_TEXT || name.length() > MAX_NAME) {
                throw HttpError.badRequest("L’intitulé de " + position + " compte de " + MIN_TEXT + " à " + MAX_NAME + " caractères.");
            }
            if (issuer.length() < MIN_TEXT || issuer.length() > MAX_ISSUER) {
                throw HttpError.badRequest("L’organisme de " + position + " compte de " + MIN_TEXT + " à " + MAX_ISSUER + " caractères.");
            }
            if (note.length() > MAX_NOTE) {
                throw HttpError.badRequest("La précision de " + position + " compte " + MAX_NOTE + " caractères au plus.");
            }
            if (!COVERAGES.contains(coverage)) {
                throw HttpError.badRequest("Portée de " + position + " : « level » (ce niveau) ou « range » (plusieurs niveaux).");
            }
            if (LINK.matcher(name).find() || LINK.matcher(issuer).find() || LINK.matcher(note).find()) {
                throw HttpError.badRequest("Une équivalence ne porte ni lien, ni adresse, ni balise (" + position + ").");
            }
            if (!names.add(name.toLowerCase(Locale.ROOT))) {
                throw HttpError.badRequest("L’intitulé « " + name + " » figure deux fois dans les équivalences de ce niveau.");
            }
            normalized.add(new Certificate(name, issuer, coverage, note));
        }
        if (write(normalized).getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw HttpError.badRequest("La liste des équivalences est trop longue : raccourcissez les précisions.");
        }
        return List.copyOf(normalized);
    }

    /** Forme enregistrée (jsonb) : [{name, issuer, coverage, note}]. */
    static String write(List<Certificate> certificates) {
        try {
            return JSON.writeValueAsString(certificates);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Équivalences non sérialisables", error);
        }
    }

    /** Liste lue en base ; une entrée illisible est ignorée (la base garantit un tableau). */
    static List<Certificate> read(String stored) {
        if (stored == null || stored.isBlank()) return List.of();
        try {
            JsonNode array = JSON.readTree(stored);
            List<Certificate> certificates = new ArrayList<>();
            for (JsonNode entry : array) {
                if (!entry.isObject() || !entry.path("name").isTextual()) continue;
                certificates.add(new Certificate(entry.path("name").asText(), entry.path("issuer").asText(""),
                        RANGE.equals(entry.path("coverage").asText()) ? RANGE : LEVEL, entry.path("note").asText("")));
            }
            return List.copyOf(certificates);
        } catch (JsonProcessingException error) {
            return List.of();
        }
    }

    private static String clean(String value) {
        return value == null ? "" : SPACES.matcher(value.strip()).replaceAll(" ");
    }
}
