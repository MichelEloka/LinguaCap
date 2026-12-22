package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Cefr;
import org.linguacap.common.Parallel;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.CardRules.AudioRef;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.CardRules.Reconciliation;
import org.linguacap.learning.CardRules.Settings;
import org.linguacap.learning.CardRules.Sources;
import org.linguacap.learning.CardRules.TodayLog;
import org.linguacap.learning.CineRules.LearnerWord;
import org.linguacap.learning.LexiconContent.ModuleRef;

/**
 * Jeu de cartes d'un élève (EVO-047) et ses sources : 1) le lexique des modules commencés — une activité terminée dans
 * son parcours (ajouts du professeur compris) ou un exercice de la bibliothèque remis (résultats d'Évaluations) — ;
 * 2) les mots de son carnet qui ont une note (traduction). Un mot du carnet identique à une entrée de lexique (même
 * mot, casse et article ignorés) se rattache à l'entrée (article, son) : celle d'un module du jeu (aucune carte en
 * double), sinon celle du module d'où il a été noté. Le contenu d'une entrée se lit dans la version publiée de son
 * niveau, à défaut dans la version d'une inscription de l'élève ; une entrée absente de cette version suspend ses
 * cartes (« retirée du cours »). Le jeu se complète à la lecture : un catalogue indisponible fait échouer la lecture
 * (503) sans rien suspendre ; Évaluations indisponible ne retarde que les modules de la bibliothèque.
 */
@ApplicationScoped
class CardDeck {
    private static final Logger LOG = Logger.getLogger(CardDeck.class);
    /** Référence d'un mot noté depuis un lexique : « <version>/<module> » (study-lexicon.tsx, moduleWordSource). */
    private static final Pattern MODULE_SOURCE = Pattern.compile(
            "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/([a-z0-9]+(?:-[a-z0-9]+)*)");
    private static final Pattern MODULE_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    /** Les mots du carnet passent après tout le lexique, du plus ancien au plus récent. */
    static final long WORD_ORDER = 100_000_000_000L;
    private static final int MAX_STRUCTURES = 64;

    @Inject ServiceClient services;
    @Inject LexiconContent lexicons;
    @Inject CardStore store;
    @Inject CineStore notebook;

    @ConfigProperty(name = "lingua.services.catalogue")
    String catalogueUrl;
    @ConfigProperty(name = "lingua.services.assessment")
    String assessmentUrl;

    /** Structures de versions (modules, activités) : le contenu d'une version publiée ou retirée ne change plus. */
    private final Map<UUID, JsonNode> structures = new ConcurrentHashMap<>();

    /** Module d'un niveau, indépendant de la version. */
    record ModuleKey(String levelCode, String moduleId) {
        String prefix() {
            return CardRules.modulePrefix(levelCode, moduleId);
        }
    }

    /** Module retenu dans une version : position et titre dans cette version. */
    record Located(UUID versionId, String levelCode, String moduleId, int position, String title) {}

    /**
     * Jeu lu : cartes de la langue, contenus de leurs sources (null : jeu lu en base seulement), réglages effectifs,
     * notes du jour, série de jours. active() : cartes non suspendues, aux faces actives et dont la source est lisible.
     */
    record Deck(String languageId, List<CardRow> cards, Map<String, Content> contents, Settings settings,
                List<TodayLog> today, int streak) {
        List<CardRow> active() {
            return cards.stream().filter(card -> !card.suspended() && settings.facets().contains(card.facet())
                    && (contents == null || CardRules.available(card, contents))).toList();
        }

        Map<String, Long> order() {
            Map<String, Long> order = new HashMap<>();
            if (contents != null) contents.forEach((key, content) -> order.put(key, content.order()));
            return order;
        }
    }

    /**
     * Jeu de l'élève dans sa langue. discover : sources recherchées (modules commencés, carnet) et jeu complété avant
     * la lecture ; sinon (réponse à une révision), seuls les contenus des cartes existantes sont lus.
     */
    Deck deck(UUID learnerId, String languageId, Instant now, boolean discover) {
        // Versions publiées (catalogue) et exercices remis (Évaluations) : lus pendant les lectures en base.
        CompletableFuture<JsonNode> tracksRead = Parallel.start(() ->
                services.request(catalogueUrl, "/v1/tracks", "GET", learnerId, null));
        CompletableFuture<JsonNode> gradesRead = discover ? Parallel.start(() -> grades(learnerId)) : null;
        CardStore.Snapshot snapshot = store.snapshot(learnerId, languageId, now);
        Settings settings = effective(snapshot);
        List<CardStore.StartedActivity> activities = discover ? store.started(learnerId) : List.of();
        Map<String, List<UUID>> candidates = candidates(Parallel.join(tracksRead), languageId, snapshot.enrollments());

        Set<ModuleKey> started = new LinkedHashSet<>();
        if (discover) {
            started.addAll(pathModules(learnerId, activities));
            started.addAll(libraryModules(learnerId, Parallel.join(gradesRead), candidates));
        }
        Set<ModuleKey> wanted = new LinkedHashSet<>(started);
        for (CardRow card : snapshot.cards()) {
            ModuleKey key = moduleOf(card);
            if (key != null) wanted.add(key);
        }
        Map<ModuleKey, Located> located = new LinkedHashMap<>();
        for (ModuleKey key : wanted) {
            Located place = locate(learnerId, key, candidates.getOrDefault(key.levelCode(), List.of()));
            if (place != null) located.put(key, place);
        }
        Map<String, JsonNode> vocabularies = lexicons.vocabularies(learnerId, located.values().stream()
                .map(place -> new ModuleRef(place.versionId(), place.moduleId())).toList());

        Map<String, Content> contents = new LinkedHashMap<>();
        Set<String> creatable = new LinkedHashSet<>();
        for (Map.Entry<ModuleKey, Located> entry : located.entrySet()) {
            Located place = entry.getValue();
            JsonNode vocabulary = vocabularies.get(new ModuleRef(place.versionId(), place.moduleId()).key());
            for (Content content : lexiconContents(place, vocabulary)) {
                contents.put(content.key(), content);
                if (started.contains(entry.getKey())) creatable.add(content.key());
            }
        }
        List<LearnerWord> words = notebook.words(learnerId).stream()
                .filter(word -> languageId.equals(word.languageId())).toList();
        Map<String, JsonNode> noted = lexicons.vocabularies(learnerId, notedModules(words));
        Map<String, Content> deckEntries = byWord(contents.values());
        for (Content content : wordContents(words, deckEntries, noted)) {
            contents.put(content.key(), content);
            if (!deckEntries.containsKey(wordKey(content.word()))) creatable.add(content.key());
        }

        List<CardRow> cards = snapshot.cards();
        if (discover) {
            Reconciliation changes = CardRules.reconcile(cards, new Sources(contents, creatable), settings.facets(),
                    snapshot.totalCards());
            if (!changes.isEmpty()) cards = store.apply(learnerId, languageId, changes);
        }
        return new Deck(languageId, List.copyOf(cards), Map.copyOf(contents), settings, snapshot.today(),
                CardRules.streak(snapshot.days(), CardRules.day(now)));
    }

    /** Jeu lu en base seulement (résumé en lecture seule de l'équipe pédagogique) : aucune source, aucun contenu. */
    Deck stored(UUID learnerId, String languageId, Instant now) {
        CardStore.Snapshot snapshot = store.snapshot(learnerId, languageId, now);
        return new Deck(languageId, snapshot.cards(), null, effective(snapshot), snapshot.today(),
                CardRules.streak(snapshot.days(), CardRules.day(now)));
    }

    /**
     * Contenus du lexique des références données (« A1/module/entrée »), lus dans les versions publiées de la langue
     * (mot mystère d'une école, EVO-123) ; une référence absente du catalogue est ignorée.
     */
    Map<String, Content> lexicon(UUID callerId, String languageId, Collection<String> refs) {
        Map<String, List<UUID>> candidates = candidates(services.request(catalogueUrl, "/v1/tracks", "GET", callerId, null),
                languageId, List.of());
        Set<ModuleKey> keys = new LinkedHashSet<>();
        for (String ref : refs) {
            String[] parts = ref.split("/");
            if (parts.length == 3) keys.add(new ModuleKey(parts[0], parts[1]));
        }
        List<Located> located = new ArrayList<>();
        for (ModuleKey key : keys) {
            Located place = locate(callerId, key, candidates.getOrDefault(key.levelCode(), List.of()));
            if (place != null) located.add(place);
        }
        Set<String> wanted = Set.copyOf(refs);
        Map<String, Content> contents = new LinkedHashMap<>();
        for (Content content : contents(callerId, located)) {
            if (wanted.contains(content.ref())) contents.put(content.ref(), content);
        }
        return contents;
    }

    /** Lexique des premiers modules d'un niveau publié de la langue (repli du mot mystère), dans l'ordre du cours. */
    List<Content> firstModules(UUID callerId, String languageId, String levelCode, int count) {
        Map<String, List<UUID>> candidates = candidates(services.request(catalogueUrl, "/v1/tracks", "GET", callerId, null),
                languageId, List.of());
        List<UUID> versions = candidates.getOrDefault(levelCode, List.of());
        if (versions.isEmpty()) return List.of();
        JsonNode structure = structure(callerId, versions.get(0));
        if (structure == null) return List.of();
        List<JsonNode> modules = new ArrayList<>();
        structure.path("modules").forEach(modules::add);
        modules.sort(java.util.Comparator.comparingInt(module -> module.path("position").asInt()));
        List<Located> located = new ArrayList<>();
        for (JsonNode module : modules.subList(0, Math.min(count, modules.size()))) {
            located.add(new Located(versions.get(0), levelCode, module.path("id").asText(), module.path("position").asInt(),
                    module.path("title").asText("")));
        }
        return contents(callerId, located);
    }

    private List<Content> contents(UUID callerId, List<Located> located) {
        Map<String, JsonNode> vocabularies = lexicons.vocabularies(callerId, located.stream()
                .map(place -> new ModuleRef(place.versionId(), place.moduleId())).toList());
        List<Content> contents = new ArrayList<>();
        for (Located place : located) {
            contents.addAll(lexiconContents(place, vocabularies.get(new ModuleRef(place.versionId(), place.moduleId()).key())));
        }
        return contents;
    }

    /** Réglages de l'élève ; sans ligne, les réglages par défaut de son niveau le plus avancé. */
    static Settings effective(CardStore.Snapshot snapshot) {
        if (snapshot.settings() != null) return snapshot.settings();
        return CardRules.defaultSettings(levelRank(snapshot.enrollments(), snapshot.cards()));
    }

    /** Rang du niveau le plus avancé de l'élève : ses inscriptions et le lexique de ses cartes. */
    static int levelRank(List<CardStore.Enrollment> enrollments, List<CardRow> cards) {
        int rank = 0;
        for (CardStore.Enrollment enrollment : enrollments) rank = Math.max(rank, Cefr.rank(enrollment.levelCode()));
        for (CardRow card : cards) rank = Math.max(rank, Cefr.rank(CardRules.levelOf(card.sourceKind(), card.sourceRef())));
        return rank;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Catalogue

    /**
     * Versions où lire le lexique de chaque niveau : la version publiée de la langue d'abord, puis les versions des
     * inscriptions de l'élève (la plus récente d'abord).
     */
    private static Map<String, List<UUID>> candidates(JsonNode tracks, String languageId,
                                                      List<CardStore.Enrollment> enrollments) {
        Map<String, List<UUID>> candidates = new LinkedHashMap<>();
        for (JsonNode track : tracks == null || !tracks.isArray() ? List.<JsonNode>of() : iterable(tracks)) {
            String level = track.path("levelCode").asText();
            if (!languageId.equals(LibraryContent.languageOf(track)) || !Cefr.isLevel(level)) continue;
            add(candidates, level, uuid(track.path("versionId").asText()));
        }
        for (CardStore.Enrollment enrollment : enrollments) add(candidates, enrollment.levelCode(), enrollment.versionId());
        return candidates;
    }

    private static void add(Map<String, List<UUID>> candidates, String level, UUID versionId) {
        if (versionId == null) return;
        List<UUID> versions = candidates.computeIfAbsent(level, key -> new ArrayList<>());
        if (!versions.contains(versionId)) versions.add(versionId);
    }

    /** Structure d'une version (modules et activités), ou null si le catalogue ne la sert plus. */
    JsonNode structure(UUID callerId, UUID versionId) {
        JsonNode cached = structures.get(versionId);
        if (cached != null) return cached;
        JsonNode track;
        try {
            track = services.request(catalogueUrl, "/v1/internal/tracks/" + versionId, "GET", callerId, null);
        } catch (WebApplicationException error) {
            if (error.getResponse().getStatus() == 404) return null;
            throw error;
        }
        if (structures.size() >= MAX_STRUCTURES) structures.clear();
        structures.put(versionId, track);
        return track;
    }

    /** Première version candidate qui contient le module, ou null (module retiré du cours). */
    private Located locate(UUID callerId, ModuleKey key, List<UUID> versions) {
        for (UUID versionId : versions) {
            Located place = locate(structure(callerId, versionId), versionId, key);
            if (place != null) return place;
        }
        return null;
    }

    static Located locate(JsonNode structure, UUID versionId, ModuleKey key) {
        if (structure == null || !key.levelCode().equals(structure.path("levelCode").asText())) return null;
        for (JsonNode module : structure.path("modules")) {
            if (key.moduleId().equals(module.path("id").asText())) {
                return new Located(versionId, key.levelCode(), key.moduleId(), module.path("position").asInt(),
                        module.path("title").asText(""));
            }
        }
        return null;
    }

    /** Modules des activités terminées dans le parcours (version de l'inscription, ou version source d'un ajout). */
    private Set<ModuleKey> pathModules(UUID callerId, List<CardStore.StartedActivity> activities) {
        Set<ModuleKey> modules = new LinkedHashSet<>();
        for (CardStore.StartedActivity activity : activities) {
            boolean added = activity.sourceVersionId() != null && activity.sourceActivityId() != null;
            UUID versionId = added ? activity.sourceVersionId() : activity.versionId();
            ModuleKey key = moduleOfActivity(structure(callerId, versionId),
                    added ? activity.sourceActivityId() : activity.activityId());
            if (key != null) modules.add(key);
        }
        return modules;
    }

    /** Module d'une activité dans une structure de version, ou null. */
    static ModuleKey moduleOfActivity(JsonNode structure, String activityId) {
        if (structure == null || activityId == null) return null;
        for (JsonNode module : structure.path("modules")) {
            for (JsonNode activity : module.path("activities")) {
                if (activityId.equals(activity.path("id").asText())) {
                    return new ModuleKey(structure.path("levelCode").asText(), module.path("id").asText());
                }
            }
        }
        return null;
    }

    /** Résultats remis de l'élève chez Évaluations, ou null s'il ne répond pas (aucun module de plus cette fois). */
    private JsonNode grades(UUID learnerId) {
        try {
            return services.request(assessmentUrl, "/v1/assessments/results", "GET", learnerId, null);
        } catch (WebApplicationException error) {
            LOG.warnf("Assessment results unavailable for the review cards (HTTP %d)", error.getResponse().getStatus());
            return null;
        }
    }

    /**
     * Modules des exercices remis (bibliothèque ou séance), d'après les leçons de leurs résultats, dans les versions
     * publiées et celles des inscriptions. Évaluations indisponible : aucun module de plus cette fois.
     */
    private Set<ModuleKey> libraryModules(UUID learnerId, JsonNode grades, Map<String, List<UUID>> candidates) {
        Set<String> lessons = submittedLessons(grades);
        if (lessons.isEmpty()) return Set.of();
        Set<ModuleKey> modules = new LinkedHashSet<>();
        for (List<UUID> versions : candidates.values()) {
            for (UUID versionId : versions) modules.addAll(modulesOfLessons(structure(learnerId, versionId), lessons));
        }
        return modules;
    }

    /** Leçons des exercices remis (résultats de quiz ou d'exercices typés ; diagnostics et examens exclus). */
    static Set<String> submittedLessons(JsonNode grades) {
        Set<String> lessons = new LinkedHashSet<>();
        if (grades == null || !grades.isArray()) return lessons;
        for (JsonNode grade : grades) {
            String lessonId = grade.path("lessonId").asText("");
            if (!lessonId.isEmpty() && CourseRules.isExerciseGrade(grade)) lessons.add(lessonId);
        }
        return lessons;
    }

    /** Modules d'une structure dont une activité porte l'une des leçons. */
    static Set<ModuleKey> modulesOfLessons(JsonNode structure, Set<String> lessons) {
        Set<ModuleKey> modules = new LinkedHashSet<>();
        if (structure == null) return modules;
        String level = structure.path("levelCode").asText();
        for (JsonNode module : structure.path("modules")) {
            for (JsonNode activity : module.path("activities")) {
                if (lessons.contains(activity.path("lessonId").asText(""))) {
                    modules.add(new ModuleKey(level, module.path("id").asText()));
                    break;
                }
            }
        }
        return modules;
    }

    /** Module d'une carte de lexique (« A1/module/entrée »), ou null. */
    static ModuleKey moduleOf(CardRow card) {
        if (!CardRules.LEXICON.equals(card.sourceKind())) return null;
        String[] parts = card.sourceRef().split("/");
        return parts.length == 3 ? new ModuleKey(parts[0], parts[1]) : null;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Cartes servies

    /**
     * Cartes servies avec leur contenu, le segment de son de leur entrée (adresse temporaire demandée à Médias avec le
     * jeton de l'élève, en une demande ; sans Médias, le segment reste sans adresse) et l'issue de chaque note.
     */
    List<CardResource.CardView> views(UUID callerId, List<CardRow> cards, Map<String, Content> contents, Instant now) {
        return views(callerId, cards, contents, now, null);
    }

    /**
     * Cartes servies ; avec les réglages de l'élève, l'aperçu des notes suit l'algorithme en vigueur (FSRS et son
     * exigence, EVO-124), sinon SM-2.
     */
    List<CardResource.CardView> views(UUID callerId, List<CardRow> cards, Map<String, Content> contents, Instant now,
                                      Settings settings) {
        String mode = settings == null ? CardRules.SM2 : store.mode();
        double retention = settings == null ? CardFsrs.DEFAULT_RETENTION : settings.retention();
        Map<String, Map<String, Object>> wanted = new LinkedHashMap<>();
        for (CardRow card : cards) {
            Content content = contents == null ? null : contents.get(card.sourceKey());
            if (content != null && content.audio() != null) {
                wanted.put(content.audio().key(), Map.of("assetId", content.audio().assetId(),
                        "version", content.audio().assetVersion()));
            }
        }
        Map<String, JsonNode> files = lexicons.files(callerId, wanted);
        return cards.stream().map(card -> view(card, contents == null ? null : contents.get(card.sourceKey()), files, now,
                mode, retention)).toList();
    }

    /** Carte servie ; sans contenu (source disparue), le mot et la traduction restent vides. */
    static CardResource.CardView view(CardRow card, Content content, Map<String, JsonNode> files, Instant now) {
        return view(card, content, files, now, CardRules.SM2, CardFsrs.DEFAULT_RETENTION);
    }

    static CardResource.CardView view(CardRow card, Content content, Map<String, JsonNode> files, Instant now, String mode,
                                      double retention) {
        CardResource.CardSource source;
        if (content != null) {
            source = new CardResource.CardSource(content.kind(), content.levelCode(), content.moduleId(),
                    content.moduleTitle(), content.entryId(), content.wordId());
        } else if (CardRules.LEXICON.equals(card.sourceKind())) {
            String[] parts = card.sourceRef().split("/");
            source = new CardResource.CardSource(card.sourceKind(), parts[0], parts.length > 1 ? parts[1] : null, null,
                    parts.length > 2 ? parts[2] : null, null);
        } else {
            source = new CardResource.CardSource(card.sourceKind(), null, null, null, null, uuid(card.sourceRef()));
        }
        LexiconContent.LexiconAudio audio = null;
        if (content != null && content.audio() != null) {
            JsonNode file = files.get(content.audio().key());
            audio = new LexiconContent.LexiconAudio(file == null ? null : file.path("url").asText(null),
                    content.audio().start(), content.audio().end());
        }
        return new CardResource.CardView(card.id(), card.facet(), card.state(), text(card.dueAt()), card.intervalDays(),
                source, content == null ? "" : content.word(), content == null ? null : content.article(),
                content == null ? null : content.plural(), content == null ? null : content.partOfSpeech(),
                content == null || content.translation() == null ? "" : content.translation(),
                content == null ? null : content.translationEn(), content == null ? null : content.example(), audio,
                outcomes(card, now, mode, retention));
    }

    /** Issue de chaque note (état, échéance, intervalle), pour les boutons « dans 10 min », « dans 3 j ». */
    static CardResource.CardOutcomes outcomes(CardRow card, Instant now) {
        return outcomes(card, now, CardRules.SM2, CardFsrs.DEFAULT_RETENTION);
    }

    /** Issue de chaque note selon l'algorithme (fsrs : mémoire de la carte, estimée si elle n'est pas convertie). */
    static CardResource.CardOutcomes outcomes(CardRow card, Instant now, String mode, double retention) {
        if (card.suspended()) return null;
        boolean fsrs = CardRules.FSRS.equals(mode);
        CardFsrs.Memory memory = fsrs ? card.memory() : null;
        if (fsrs && memory == null && !CardRules.NEW.equals(card.state())) memory = CardRules.convert(card, List.of());
        CardResource.CardOutcome[] outcomes = new CardResource.CardOutcome[CardRules.GRADES.size()];
        for (int i = 0; i < outcomes.length; i++) {
            CardRules.Schedule next = fsrs
                    ? CardRules.fsrsReview(card, memory, CardRules.GRADES.get(i), now, retention).schedule()
                    : CardRules.review(card.schedule(), CardRules.GRADES.get(i), card.id(), now);
            outcomes[i] = new CardResource.CardOutcome(next.state(), text(next.dueAt()), next.intervalDays());
        }
        return new CardResource.CardOutcomes(outcomes[0], outcomes[1], outcomes[2], outcomes[3]);
    }

    private static String text(java.time.OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Contenus

    /** Entrées d'un vocabulaire (catalogue) en contenus de cartes, dans l'ordre du module. */
    static List<Content> lexiconContents(Located place, JsonNode vocabulary) {
        List<Content> contents = new ArrayList<>();
        if (vocabulary == null || vocabulary.isNull()) return contents;
        long base = Math.max(0, Cefr.rank(place.levelCode())) * 1_000_000_000L + Math.max(0, place.position()) * 100_000L;
        int index = 0;
        String title = place.title().isEmpty() ? vocabulary.path("moduleTitle").asText("") : place.title();
        for (JsonNode entry : vocabulary.path("entries")) {
            String entryId = entry.path("id").asText("");
            if (!MODULE_ID.matcher(entryId).matches() || entryId.length() > 64) continue;
            contents.add(new Content(CardRules.LEXICON, CardRules.modulePrefix(place.levelCode(), place.moduleId()) + entryId,
                    place.levelCode(), place.moduleId(), title, entryId, null, entry.path("word").asText(""),
                    article(entry.path("article")), text(entry.path("plural")), text(entry.path("partOfSpeech")),
                    text(entry.path("translation")), text(entry.path("example")), audio(entry.path("audio")),
                    base + index++, text(entry.path("translationEn"))));
        }
        return contents;
    }

    /** Modules d'où des mots ont été notés (« <version>/<module> »), pour rattacher ces mots à leur entrée. */
    static List<ModuleRef> notedModules(List<LearnerWord> words) {
        Set<ModuleRef> modules = new LinkedHashSet<>();
        for (LearnerWord word : words) {
            ModuleRef ref = notedModule(word);
            if (ref != null) modules.add(ref);
        }
        return List.copyOf(modules);
    }

    private static ModuleRef notedModule(LearnerWord word) {
        if (!CineRules.ACTIVITY.equals(word.sourceKind()) || word.sourceId() == null) return null;
        Matcher matcher = MODULE_SOURCE.matcher(word.sourceId());
        if (!matcher.matches() || matcher.group(2).length() > 64) return null;
        return new ModuleRef(UUID.fromString(matcher.group(1)), matcher.group(2));
    }

    /**
     * Mots du carnet qui ont une note (la traduction de l'élève), du plus ancien au plus récent. Un mot identique à une
     * entrée du jeu s'y rattache ; à défaut, à l'entrée du module d'où il a été noté (vocabulaires noted, clé
     * « version/module »). Rattaché, il reprend l'article, le pluriel, la nature, l'exemple et le son de l'entrée.
     */
    static List<Content> wordContents(List<LearnerWord> words, Map<String, Content> deckEntries,
                                      Map<String, JsonNode> noted) {
        List<LearnerWord> oldestFirst = new ArrayList<>(words);
        oldestFirst.sort(java.util.Comparator.comparing(LearnerWord::createdAt, java.util.Comparator.nullsFirst(
                java.util.Comparator.naturalOrder())).thenComparing(word -> word.id().toString()));
        List<Content> contents = new ArrayList<>();
        long index = 0;
        for (LearnerWord word : oldestFirst) {
            if (word.note() == null || word.note().isBlank()) continue;
            String key = wordKey(word.word());
            Content entry = deckEntries.get(key);
            if (entry == null) {
                ModuleRef module = notedModule(word);
                JsonNode vocabulary = module == null ? null : noted.get(module.key());
                if (vocabulary != null && !vocabulary.isNull()) {
                    Located place = new Located(module.versionId(), vocabulary.path("levelCode").asText(""),
                            module.moduleId(), 0, vocabulary.path("moduleTitle").asText(""));
                    entry = byWord(lexiconContents(place, vocabulary)).get(key);
                }
            }
            String ref = word.id().toString();
            contents.add(entry == null
                    ? new Content(CardRules.WORD, ref, null, null, null, null, word.id(), word.word().strip(), null, null,
                            null, word.note().strip(), null, null, WORD_ORDER + index++)
                    : new Content(CardRules.WORD, ref, entry.levelCode(), entry.moduleId(), entry.moduleTitle(),
                            entry.entryId(), word.id(), entry.word(), entry.article(), entry.plural(),
                            entry.partOfSpeech(), word.note().strip(), entry.example(), entry.audio(),
                            WORD_ORDER + index++));
        }
        return contents;
    }

    /** Entrées de lexique par mot (casse et article ignorés) ; la première dans l'ordre d'introduction l'emporte. */
    static Map<String, Content> byWord(Collection<Content> contents) {
        Map<String, Content> entries = new HashMap<>();
        contents.stream().filter(content -> CardRules.LEXICON.equals(content.kind()))
                .sorted(java.util.Comparator.comparingLong(Content::order))
                .forEach(content -> entries.putIfAbsent(wordKey(content.word()), content));
        return entries;
    }

    /** Clé de comparaison d'un mot : minuscules, espaces réduits, article défini initial (der, die, das) retiré. */
    static String wordKey(String word) {
        if (word == null) return "";
        String key = word.strip().replaceAll("\\s+", " ").toLowerCase(Locale.GERMAN);
        for (String article : CardRules.ARTICLES) {
            if (key.startsWith(article + " ") && key.length() > article.length() + 1) {
                return key.substring(article.length() + 1);
            }
        }
        return key;
    }

    private static String article(JsonNode node) {
        String article = text(node);
        return article != null && CardRules.ARTICLES.contains(article) ? article : null;
    }

    private static AudioRef audio(JsonNode audio) {
        if (audio == null || !audio.isObject() || audio.path("assetId").asText("").isEmpty()) return null;
        double start = audio.path("start").asDouble();
        double end = audio.path("end").asDouble();
        if (!(end > start)) return null;
        return new AudioRef(audio.path("assetId").asText(), audio.path("assetVersion").asInt(), start, end);
    }

    private static String text(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode() || node.asText().isBlank() ? null : node.asText();
    }

    private static UUID uuid(String value) {
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException error) {
            return null;
        }
    }

    private static List<JsonNode> iterable(JsonNode array) {
        List<JsonNode> items = new ArrayList<>();
        array.forEach(items::add);
        return items;
    }
}
