package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.CardRules.Content;

/**
 * Réservoirs des jeux (EVO-157), lus au Catalogue ({@code /v1/internal/game-pools}) : tout ce que les jeux tirent pour un
 * niveau, construit depuis la version publiée de son cours (mots et leur genre, pluriels, verbes, rections, phrases des
 * exemples et des exercices). Le réservoir d'une version est figé : il est gardé en mémoire par version ; la version
 * publiée d'un niveau est relue toutes les 10 minutes (une nouvelle publication est prise en compte ensuite). Sert aux
 * jeux seuls « sur tout le niveau », aux parties en direct et au défi LinguaKlar du jour ; exploitable tel quel par les
 * jeux suivants (classements, grilles, lettres).
 */
@ApplicationScoped
public class GamePools {
    static final Duration LEVEL_TTL = Duration.ofMinutes(10);
    private static final int MAX_CACHED = 40;

    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.catalogue")
    String catalogueUrl;

    private record Cached(Pool pool, long until) {}

    private final Map<String, Cached> levels = new ConcurrentHashMap<>();
    private final Map<UUID, Pool> versions = new ConcurrentHashMap<>();

    /** Réservoir d'un cours publié. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Pool(int format, UUID versionId, String languageId, String levelCode, String builtAt, Counts counts,
                       List<ModuleRef> modules, List<Word> words, List<Sentence> sentences) {
        /** Titre d'un module du cours (« » s'il est inconnu). */
        String moduleTitle(String moduleId) {
            if (modules == null) return "";
            return modules.stream().filter(module -> module.id().equals(moduleId)).map(ModuleRef::title).findFirst().orElse("");
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ModuleRef(String id, String title, int position) {}

    /**
     * Mot (voir le Catalogue, GamePoolBuilder.Word) : ref « module/entrée » ; audio (EVO-147) : son du mot dans le cours,
     * absent d'un réservoir du format 1.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Word(String ref, String moduleId, String entryId, String word, String article, String plural,
                       String partOfSpeech, String translation, String translationEn, String example, Verb verb,
                       List<Government> governs, int order, Audio audio) {
        /** Mot sans son. */
        public Word(String ref, String moduleId, String entryId, String word, String article, String plural,
                    String partOfSpeech, String translation, String translationEn, String example, Verb verb,
                    List<Government> governs, int order) {
            this(ref, moduleId, entryId, word, article, plural, partOfSpeech, translation, translationEn, example, verb, governs,
                    order, null);
        }
    }

    /** Son d'un mot (EVO-147) : fichier de Médias et passage en secondes. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Audio(String assetId, int assetVersion, double start, double end) {
        /** Référence du son comme celle d'une carte du lexique ; null si le fichier ou le passage manque. */
        CardRules.AudioRef ref() {
            return assetId == null || assetId.isBlank() || !(end > start) ? null : new CardRules.AudioRef(assetId, assetVersion, start, end);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Verb(String infinitive, boolean reflexive, Boolean separable, String prefix, String auxiliary,
                       String participle, String preterite, Map<String, String> present) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Government(String preposition, @JsonProperty("case") String grammaticalCase, String question) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Sentence(String ref, String moduleId, String text, List<String> tokens, String source, String wordRef,
                           String hint, String hintTranslation) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Counts(int modules, int words, int nouns, int plurals, int verbs, int participles, int separable,
                         int governments, int sentences, int exerciseSentences) {}

    /** Résumé d'un réservoir (administration des défis). */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Summary(String levelCode, UUID versionId, String builtAt, Counts counts) {}

    /** Réservoir du cours publié du niveau ; null si le niveau n'a pas de cours publié ; 503 si le Catalogue manque. */
    Pool level(UUID callerId, String languageId, String levelCode) {
        if (!Cefr.isLevel(levelCode)) return null;
        String language = languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId;
        String key = language + "|" + levelCode;
        long now = System.nanoTime();
        Cached cached = levels.get(key);
        if (cached != null && cached.until() - now > 0) return cached.pool();
        Pool pool;
        try {
            JsonNode body = services.request(catalogueUrl, "/v1/internal/game-pools?languageId=" + language + "&level="
                    + levelCode, "GET", callerId, null);
            pool = parse(body);
        } catch (WebApplicationException error) {
            if (error.getResponse().getStatus() == 404) {
                pool = null;
            } else if (cached != null) {
                return cached.pool();
            } else {
                throw HttpError.unavailable("Les jeux du niveau sont temporairement indisponibles.");
            }
        }
        if (pool != null) {
            Pool known = versions.get(pool.versionId());
            if (known != null && known.format() >= pool.format()) pool = known;
            else {
                if (versions.size() >= MAX_CACHED) versions.clear();
                versions.put(pool.versionId(), pool);
            }
        }
        if (levels.size() >= MAX_CACHED) levels.clear();
        levels.put(key, new Cached(pool, now + LEVEL_TTL.toNanos()));
        return pool;
    }

    /**
     * EVO-158 : réservoirs des niveaux d'avant ({@code A1} … le niveau qui précède), pour les règles des jeux de
     * classement (un nom composé de B2 se reconnaît à un nom vu en A1) ; un niveau sans cours publié ou un Catalogue
     * absent est simplement sauté.
     */
    List<Pool> earlier(UUID callerId, String languageId, String levelCode) {
        List<Pool> list = new ArrayList<>();
        int rank = Cefr.rank(levelCode);
        for (int before = 1; before < rank; before++) {
            try {
                Pool pool = level(callerId, languageId, Cefr.levelOfRank(before));
                if (pool != null) list.add(pool);
            } catch (WebApplicationException unavailable) {
                // Les règles se passent alors des mots de ce niveau.
            }
        }
        return List.copyOf(list);
    }

    /** Résumés des réservoirs des cours publiés de la langue, dans l'ordre des niveaux ; [] si le Catalogue manque. */
    List<Summary> summaries(UUID callerId, String languageId) {
        String language = languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId;
        try {
            JsonNode body = services.request(catalogueUrl, "/v1/internal/game-pools/summary?languageId=" + language, "GET",
                    callerId, null);
            List<Summary> summaries = new ArrayList<>();
            if (body != null && body.isArray()) {
                for (JsonNode node : body) summaries.add(GameStore.JSON.treeToValue(node, Summary.class));
            }
            return List.copyOf(summaries);
        } catch (WebApplicationException | JsonProcessingException | IllegalArgumentException error) {
            return List.of();
        }
    }

    static Pool parse(JsonNode body) {
        if (body == null || !body.isObject()) throw HttpError.unavailable("Les jeux du niveau sont temporairement indisponibles.");
        try {
            Pool pool = GameStore.JSON.treeToValue(body, Pool.class);
            return new Pool(pool.format(), pool.versionId(), pool.languageId(), pool.levelCode(), pool.builtAt(), pool.counts(),
                    pool.modules() == null ? List.of() : pool.modules(), pool.words() == null ? List.of() : pool.words(),
                    pool.sentences() == null ? List.of() : pool.sentences());
        } catch (JsonProcessingException | IllegalArgumentException error) {
            throw HttpError.unavailable("Les jeux du niveau sont temporairement indisponibles.");
        }
    }

    /**
     * Mots du réservoir vus comme les contenus du jeu de cartes (même clé « lexicon|NIVEAU/module/entrée » que les cartes
     * du lexique : la règle des révisions des parties en direct s'applique telle quelle), son du cours compris (EVO-147).
     */
    static List<Content> contents(Pool pool) {
        if (pool == null) return List.of();
        List<Content> contents = new ArrayList<>();
        long base = Math.max(0, Cefr.rank(pool.levelCode())) * 1_000_000_000L;
        for (Word word : pool.words()) {
            if (word.word() == null || word.translation() == null || word.moduleId() == null || word.entryId() == null) continue;
            contents.add(new Content(CardRules.LEXICON, CardRules.modulePrefix(pool.levelCode(), word.moduleId()) + word.entryId(),
                    pool.levelCode(), word.moduleId(), pool.moduleTitle(word.moduleId()), word.entryId(), null, word.word(),
                    word.article(), word.plural(), word.partOfSpeech(), word.translation(), word.example(),
                    word.audio() == null ? null : word.audio().ref(), base + word.order(), word.translationEn()));
        }
        return contents;
    }
}
