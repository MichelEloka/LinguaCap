package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.jboss.logging.Logger;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;

/**
 * Lexique LinguaKlar (EVO-160) : instantané des lignes du lexique pour les jeux (gardé 60 s, relu après chaque écriture
 * de l'instance), administration (droit « Quiz LinguaKlar », sans droit nouveau) et signalements « ce mot existe » des
 * élèves.
 *
 * <p>Un signalement porte sur un mot écrit et refusé dans une manche terminée de l'élève (jeux de lettres, Stadt, Land,
 * Fluss, mot mystère du jour depuis EVO-147), relu dans la correction enregistrée par le serveur ; un même mot une fois tant qu'il attend ; 10 par jour au
 * plus. Avant d'être accepté, un mot signalé n'est jamais montré aux autres élèves. Une décision vaut pour tous les
 * signalements du même mot et rend chacun anonyme ; l'élève reçoit un avis. Un mot accepté compte pour les parties
 * suivantes de tous les élèves du niveau, jamais pour les scores, records ou classements déjà enregistrés.
 */
@ApplicationScoped
public class LexiconService {
    private static final Logger LOG = Logger.getLogger(LexiconService.class);
    static final String RIGHT = DailyService.RIGHT;
    static final String FORBIDDEN = "Le lexique LinguaKlar demande le droit « Quiz LinguaKlar ».";
    static final Duration TTL = Duration.ofSeconds(60);
    static final Duration REPORT_WITHIN = Duration.ofDays(7);
    static final int REPORTS_PER_DAY = 10;
    static final int MAX_MEANING = 140;
    static final int PAGE = 100;
    /** EVO-147 : aussi le mot mystère du jour (mot refusé sans coûter d'essai, gardé dans la correction de la partie). */
    static final List<String> REPORT_GAMES = List.of(GameRules.CATEGORIES, GameRules.LETTERS, GameRules.LONGEST,
            GameRules.ANAGRAMS, GameRules.MYSTERY);
    /** Motifs d'un refus (liste courte), avec leur texte dans l'avis de l'élève. */
    static final Map<String, String> REASONS = reasons();
    private static final Pattern WORD = Pattern.compile("\\p{L}([\\p{L}'’ -]{0,58}\\p{L})?");
    private static final Pattern SPACES = Pattern.compile("\\s+");

    @Inject GameStore store;
    @Inject GamePools pools;
    @Inject IdentityClient identities;

    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    private record Cached(Lexicon.Extras extras, long until) {}

    private static Map<String, String> reasons() {
        Map<String, String> reasons = new LinkedHashMap<>();
        reasons.put("not_a_word", "Le mot n’existe pas");
        reasons.put("spelling", "Mauvaise orthographe");
        reasons.put("level", "Hors du niveau");
        reasons.put("column", "Ne correspond pas à la colonne");
        reasons.put("proper_noun", "Nom propre");
        reasons.put("inappropriate", "Inapproprié");
        return Map.copyOf(reasons);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Instantané des jeux

    /** Lignes du lexique d'une langue (60 s) ; sans base, les jeux se passent du lexique de l'équipe (jamais bloqués). */
    Lexicon.Extras extras(String languageId) {
        String language = languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId;
        long now = System.nanoTime();
        Cached cached = cache.get(language);
        if (cached != null && cached.until() - now > 0) return cached.extras();
        try {
            Lexicon.Extras extras = new Lexicon.Extras(store.read("read lexicon", connection -> LexiconStore.rows(connection,
                    language)));
            cache.put(language, new Cached(extras, now + TTL.toNanos()));
            return extras;
        } catch (WebApplicationException unavailable) {
            LOG.warn("Lexicon rows unavailable: games keep the course words only");
            return cached != null ? cached.extras() : Lexicon.Extras.NONE;
        }
    }

    void invalidate(String languageId) {
        cache.remove(languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Signalements des élèves

    public record ReportRequest(String itemId, String word, String meaning) {}

    /** Signalement vu par l'élève : mot, statut ; left : signalements encore possibles aujourd'hui. */
    public record LearnerReport(UUID id, String itemId, String word, String status, String createdAt) {}

    public record RoundReports(List<LearnerReport> reports, int left) {}

    /**
     * Signale un mot refusé d'une manche terminée de l'élève (201). 404 : manche introuvable ; 409 : manche trop
     * ancienne, mot non refusé dans cette manche, déjà signalé, déjà dans le lexique, limite du jour atteinte.
     */
    LearnerReport report(UUID learnerId, String languageId, String learnerLevel, UUID roundId, ReportRequest request) {
        if (request == null || request.itemId() == null || request.word() == null || request.word().isBlank()) {
            throw HttpError.badRequest("Indiquez la case (itemId) et le mot (word).");
        }
        String meaning = request.meaning() == null ? null : SPACES.matcher(request.meaning().strip()).replaceAll(" ");
        if (meaning != null && meaning.isEmpty()) meaning = null;
        if (meaning != null && meaning.length() > MAX_MEANING) throw HttpError.badRequest("Le sens : 140 caractères au plus.");
        Instant now = Instant.now();
        String note = meaning;
        Lexicon.Extras extras = extras(languageId);
        LearnerReport created = store.transaction("report word", connection -> {
            GameStore.RoundRow round = GameStore.round(connection, roundId);
            if (round == null || !round.learnerId().equals(learnerId)) throw HttpError.notFound(GameResource.ROUND_NOT_FOUND);
            if (!REPORT_GAMES.contains(round.game())) throw HttpError.conflict("Les mots de ce jeu ne se signalent pas.");
            if (!round.finished() || round.finishedAt() == null) throw HttpError.conflict("Terminez d’abord la partie.");
            if (round.finishedAt().toInstant().isBefore(now.minus(REPORT_WITHIN))) {
                throw HttpError.conflict("Cette partie date de plus de 7 jours : signalez le mot à votre prochaine partie.");
            }
            GameRules.Item item = round.items().stream().filter(candidate -> candidate.id().equals(request.itemId()))
                    .findFirst().orElseThrow(() -> HttpError.notFound("Case introuvable dans cette partie."));
            String word = refused(round, request.itemId(), request.word());
            if (word == null) throw HttpError.conflict("Ce mot n’a pas été refusé dans cette partie.");
            String theme = GameRules.CATEGORIES.equals(round.game()) ? item.kind() : null;
            if (known(extras, word, theme)) {
                throw HttpError.conflict("Ce mot est déjà dans le lexique LinguaKlar : il compte dès votre prochaine partie.");
            }
            String language = round.languageId() == null ? LibraryContent.LEGACY_LANGUAGE : round.languageId();
            GameStore.lock(connection, learnerId);
            LexiconStore.purge(connection, now);
            if (LexiconStore.pendingOf(connection, learnerId, language, word) != null) {
                throw HttpError.conflict("Vous avez déjà signalé ce mot : l’équipe LinguaKlar le relit.");
            }
            if (LexiconStore.today(connection, learnerId, now) >= REPORTS_PER_DAY) {
                throw HttpError.conflict("Vous avez signalé 10 mots aujourd’hui : revenez demain.");
            }
            LexiconStore.countToday(connection, learnerId, now);
            String level = LexiconStore.roundLevel(connection, roundId);
            if (!Cefr.isLevel(level)) level = Cefr.isLevel(learnerLevel) ? learnerLevel : "A1";
            String letter = item.context() == null ? null : GridGames.shorten(item.context(), 20);
            LexiconStore.ReportRow row = LexiconStore.insertReport(connection, new LexiconStore.NewReport(learnerId, language,
                    level, roundId, round.game(), item.id(), theme, letter, word, note), now);
            ObjectNode data = GameStore.JSON.createObjectNode().put("reportId", row.id().toString())
                    .put("game", round.game()).put("levelCode", level);
            LexiconStore.emit(connection, "learning.word_reported", row.id().toString(), learnerId, data);
            return view(row);
        });
        return created;
    }

    /** Signalements en attente de l'élève pour une manche, et ceux qu'il peut encore faire aujourd'hui. */
    RoundReports roundReports(UUID learnerId, UUID roundId) {
        Instant now = Instant.now();
        return store.read("read word reports", connection -> {
            GameStore.RoundRow round = GameStore.round(connection, roundId);
            if (round == null || !round.learnerId().equals(learnerId)) throw HttpError.notFound(GameResource.ROUND_NOT_FOUND);
            List<LearnerReport> reports = LexiconStore.pendingOfRound(connection, learnerId, roundId).stream()
                    .map(LexiconService::view).toList();
            int left = Math.max(0, REPORTS_PER_DAY - LexiconStore.today(connection, learnerId, now));
            return new RoundReports(reports, left);
        });
    }

    private static LearnerReport view(LexiconStore.ReportRow row) {
        return new LearnerReport(row.id(), row.itemId(), row.word(), row.status(),
                row.createdAt() == null ? null : row.createdAt().toInstant().toString());
    }

    /**
     * Mot refusé dans la correction enregistrée de la manche (jamais d'après le client) : Stadt, Land, Fluss — le mot
     * écrit dans la colonne, inconnu ou presque ; jeux de lettres — une proposition absente du lexique. Renvoie le mot
     * tel qu'écrit (sans article), ou null.
     */
    static String refused(GameStore.RoundRow round, String itemId, String typed) {
        String wanted = Lexicon.key(StadtLandFluss.bare(typed));
        if (wanted.isEmpty() || round.result() == null) return null;
        for (JsonNode detail : round.result().path("details")) {
            if (!itemId.equals(detail.path("itemId").asText())) continue;
            if (GameRules.CATEGORIES.equals(round.game())) {
                if (!detail.path("reportable").asBoolean(false)) return null;
                String given = StadtLandFluss.bare(detail.path("given").asText(""));
                return given != null && Lexicon.key(given).equals(wanted) ? clip(given) : null;
            }
            for (JsonNode proposal : detail.path("words")) {
                if (!proposal.path("reportable").asBoolean(false)) continue;
                String text = StadtLandFluss.bare(proposal.path("text").asText(""));
                if (text != null && Lexicon.key(text).equals(wanted)) return clip(text);
            }
            return null;
        }
        return null;
    }

    private static String clip(String word) {
        String clean = Normalizer.normalize(word, Normalizer.Form.NFC).strip();
        return clean.length() > 40 ? clean.substring(0, 40) : clean;
    }

    /** Mot actif de l'équipe ou d'un signalement déjà accepté (Stadt, Land, Fluss : avec le thème de la colonne). */
    static boolean known(Lexicon.Extras extras, String word, String theme) {
        String key = Lexicon.key(word);
        for (Lexicon.Row row : extras.rows()) {
            if (!row.active() || Lexicon.COURSE.equals(row.source()) || !Lexicon.key(row.word()).equals(key)) continue;
            if (theme == null || row.themes().contains(theme)) return true;
        }
        return false;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Administration

    /** Appelant administrateur avec le droit « Quiz LinguaKlar » ; 403 sinon. */
    UUID editor(UUID id) {
        JsonNode me = identities.current(id);
        if (!"admin".equals(me.path("role").asText(""))) throw HttpError.forbidden(FORBIDDEN);
        for (JsonNode right : me.path("rights")) if (RIGHT.equals(right.asText())) return id;
        throw HttpError.forbidden(FORBIDDEN);
    }

    /** Le compte relit-il les signalements (« À traiter ») ? Jamais d'erreur : false si son profil est illisible. */
    boolean reviews(UUID id) {
        try {
            editor(id);
            return true;
        } catch (WebApplicationException refused) {
            return false;
        }
    }

    /** Mots signalés en attente (mots différents), pour « À traiter ». */
    int pendingWords() {
        return store.read("count word reports", LexiconStore::pendingWords);
    }

    /** Mot du lexique vu par l'administration ; id null pour un mot des cours sans réglage ; forms : formes données. */
    public record Entry(UUID id, String key, String word, String article, String plural, String partOfSpeech,
                        String translation, String translationEn, String levelCode, String source, String state,
                        List<String> themes, List<String> forms, String updatedAt) {}

    /** Niveau du lexique : cours publié, mots de l'équipe et des signalements actifs, mots masqués, signalements. */
    public record Level(String levelCode, boolean published, int added, int hidden, int reports) {}

    public record Theme(String id, String label, String labelFr, String labelEn) {}

    public record Reason(String id, String label) {}

    public record Page(List<Level> levels, String levelCode, int total, int offset, int limit, List<Entry> words,
                       List<Theme> themes, List<Reason> reasons, int pendingReports) {}

    /**
     * Mots qui entrent au niveau (ceux des cours publiés du niveau, puis de l'équipe et des signalements acceptés), avec
     * filtres : source, état, thème (« none » : sans thème), texte (mot, pluriel, traductions) ; 100 par page.
     */
    Page page(UUID actorId, String levelValue, String source, String state, String theme, String q, String offsetValue) {
        editor(actorId);
        String language = LibraryContent.LEGACY_LANGUAGE;
        String level = levelValue == null || levelValue.isBlank() ? "A1" : levelValue;
        if (!Cefr.isLevel(level)) throw HttpError.badRequest("Niveau inconnu.");
        if (source != null && !source.isBlank() && !Lexicon.SOURCES.contains(source)) throw HttpError.badRequest("Source inconnue.");
        if (state != null && !state.isBlank() && !Lexicon.STATES.contains(state)) throw HttpError.badRequest("État inconnu.");
        if (theme != null && !theme.isBlank() && !"none".equals(theme) && GridCategories.of(theme) == null) {
            throw HttpError.badRequest("Thème inconnu.");
        }
        int offset = offset(offsetValue);
        Instant now = Instant.now();
        List<GamePools.Summary> summaries = pools.summaries(actorId, language);
        Lexicon.Extras extras = new Lexicon.Extras(store.read("read lexicon", connection -> LexiconStore.rows(connection, language)));
        List<Lexicon.Word> all = levelWords(actorId, language, level, extras);
        String needle = q == null || q.isBlank() ? null : GridGames.fold(q.strip());
        List<Entry> filtered = new ArrayList<>();
        for (Lexicon.Word word : all) {
            if (!level.equals(word.levelCode())) continue;
            if (source != null && !source.isBlank() && !source.equals(word.source())) continue;
            if (state != null && !state.isBlank() && !state.equals(word.state())) continue;
            if ("none".equals(theme) && !word.themes().isEmpty()) continue;
            if (theme != null && !theme.isBlank() && !"none".equals(theme) && !word.themes().contains(theme)) continue;
            if (needle != null && !matches(word, needle)) continue;
            filtered.add(entry(word, extras));
        }
        filtered.sort(Comparator.comparing((Entry entry) -> GridGames.fold(entry.word())).thenComparing(entry -> entry.key()));
        List<Entry> shown = filtered.stream().skip(offset).limit(PAGE).toList();
        Map<String, int[]> counts = store.read("count lexicon", connection -> LexiconStore.levelCounts(connection, language));
        Map<String, Integer> reports = new LinkedHashMap<>();
        int pending = store.read("read word reports", connection -> {
            int total = 0;
            Set<String> words = new LinkedHashSet<>();
            for (LexiconStore.ReportRow row : LexiconStore.queue(connection, language)) {
                if (words.add(row.wordKey())) {
                    reports.merge(row.levelCode(), 1, Integer::sum);
                    total++;
                }
            }
            return total;
        });
        Set<String> codes = new java.util.TreeSet<>(Cefr.ORDER);
        Set<String> published = new LinkedHashSet<>();
        for (GamePools.Summary summary : summaries) {
            codes.add(summary.levelCode());
            published.add(summary.levelCode());
        }
        codes.addAll(counts.keySet());
        codes.add(level);
        List<Level> levels = new ArrayList<>();
        for (String code : codes) {
            if (!Cefr.isLevel(code)) continue;
            int[] count = counts.getOrDefault(code, new int[] {0, 0});
            levels.add(new Level(code, published.contains(code), count[0], count[1], reports.getOrDefault(code, 0)));
        }
        return new Page(List.copyOf(levels), level, filtered.size(), offset, PAGE, shown, themes(), reasonList(), pending);
    }

    private List<Lexicon.Word> levelWords(UUID actorId, String language, String level, Lexicon.Extras extras) {
        List<GamePools.Pool> all = new ArrayList<>();
        try {
            GamePools.Pool pool = pools.level(actorId, language, level);
            if (pool != null) all.add(pool);
            all.addAll(pools.earlier(actorId, language, level));
        } catch (WebApplicationException unavailable) {
            throw HttpError.unavailable("Les cours publiés sont temporairement illisibles : réessayez dans un instant.");
        }
        return Lexicon.words(GridGames.union(all, List.of()), null, extras, level, true);
    }

    private static boolean matches(Lexicon.Word word, String needle) {
        if (GridGames.fold(word.word()).contains(needle)) return true;
        if (word.plural() != null && GridGames.fold(word.plural()).contains(needle)) return true;
        if (word.translation() != null && GridGames.fold(word.translation()).contains(needle)) return true;
        return word.translationEn() != null && GridGames.fold(word.translationEn()).contains(needle);
    }

    private static Entry entry(Lexicon.Word word, Lexicon.Extras extras) {
        Lexicon.Row row = word.rowId() == null ? null : extras.rows().stream().filter(candidate -> candidate.id().equals(word.rowId()))
                .findFirst().orElse(null);
        return new Entry(word.rowId(), word.identity(), word.word(), word.article(), word.plural(), word.partOfSpeech(),
                word.translation(), word.translationEn(), word.levelCode(), word.source(), word.state(), word.themes(),
                word.forms(), row == null || row.updatedAt() == null ? null : row.updatedAt().toString());
    }

    private static Entry entry(Lexicon.Row row) {
        String plural = Lexicon.plural(row.plural());
        return new Entry(row.id(), row.identity(), row.word(), row.article(), plural, row.partOfSpeech(), row.translation(),
                row.translationEn(), row.levelCode(), row.source(), row.state(), Lexicon.themes(row.themes()),
                plural == null ? List.of(row.word()) : List.of(row.word(), plural),
                row.updatedAt() == null ? null : row.updatedAt().toString());
    }

    static List<Theme> themes() {
        List<Theme> themes = new ArrayList<>();
        for (GridCategories.Category category : GridCategories.ALL) {
            themes.add(new Theme(category.id(), category.german(), category.french(), category.english()));
        }
        return List.copyOf(themes);
    }

    static List<Reason> reasonList() {
        List<Reason> list = new ArrayList<>();
        for (String id : List.of("not_a_word", "spelling", "level", "column", "proper_noun", "inappropriate")) {
            list.add(new Reason(id, REASONS.get(id)));
        }
        return List.copyOf(list);
    }

    private static int offset(String value) {
        if (value == null || value.isBlank()) return 0;
        if (!value.matches("\\d{1,5}")) throw HttpError.badRequest("offset : un nombre de 0 à 99 999.");
        return Integer.parseInt(value);
    }

    /** Mot écrit par l'équipe (ajout, modification, acceptation d'un signalement). */
    public record WordRequest(String levelCode, String word, String article, String plural, String partOfSpeech,
                              String translation, String translationEn, List<String> themes) {}

    /** Réglage d'un mot des cours : thèmes de Stadt, Land, Fluss, état (masqué ou actif). */
    public record CourseRequest(String levelCode, String word, String article, List<String> themes, String state) {}

    /** Champs vérifiés d'un mot écrit par l'équipe (400 sinon). */
    static Lexicon.Row checked(WordRequest request, String source, String state) {
        if (request == null) throw HttpError.badRequest("Indiquez le mot, son niveau et sa traduction.");
        if (!Cefr.isLevel(request.levelCode())) throw HttpError.badRequest("Niveau inconnu.");
        String word = text(request.word());
        if (word == null || word.length() > Lexicon.MAX_WORD || !WORD.matcher(word).matches()) {
            throw HttpError.badRequest("Le mot : des lettres seulement (60 au plus), sans article.");
        }
        String article = blank(request.article());
        if (article != null && !GameRules.isArticle(article)) throw HttpError.badRequest("Article : der, die ou das.");
        if (article != null && GameRules.isArticle(word.split(" ")[0].toLowerCase(java.util.Locale.GERMAN))) {
            throw HttpError.badRequest("Écrivez le mot sans son article (choisissez-le à part).");
        }
        String plural = text(request.plural());
        if (plural != null && (plural.length() > Lexicon.MAX_WORD || !WORD.matcher(plural).matches())) {
            throw HttpError.badRequest("Le pluriel : des lettres seulement (60 au plus), sans article.");
        }
        String part = blank(request.partOfSpeech());
        if (part == null) part = article != null ? "noun" : "other";
        if (!Lexicon.PARTS.contains(part)) throw HttpError.badRequest("Nature du mot inconnue.");
        if (article != null && !"noun".equals(part)) throw HttpError.badRequest("Seul un nom a un article.");
        String translation = text(request.translation());
        if (translation == null || translation.length() > Lexicon.MAX_TRANSLATION) {
            throw HttpError.badRequest("La traduction française : 1 à 120 caractères.");
        }
        String english = text(request.translationEn());
        if (english != null && english.length() > Lexicon.MAX_TRANSLATION) {
            throw HttpError.badRequest("La traduction anglaise : 120 caractères au plus.");
        }
        List<String> themes = themes(request.themes(), article);
        return new Lexicon.Row(null, request.levelCode(), word, article, plural, part, translation, english, themes, source,
                state, null);
    }

    /** Thèmes de Stadt, Land, Fluss (liste fermée, 6 au plus), seulement pour un nom avec son article. */
    static List<String> themes(List<String> values, String article) {
        if (values == null || values.isEmpty()) return List.of();
        if (values.size() > Lexicon.MAX_THEMES) throw HttpError.badRequest("6 thèmes au plus.");
        for (String value : values) {
            if (value == null || GridCategories.of(value) == null) throw HttpError.badRequest("Thème inconnu.");
        }
        if (article == null) throw HttpError.badRequest("Les thèmes de Stadt, Land, Fluss ne vont qu’aux noms, avec leur article.");
        return Lexicon.themes(values);
    }

    private static String text(String value) {
        if (value == null) return null;
        String clean = SPACES.matcher(Normalizer.normalize(value, Normalizer.Form.NFC).strip()).replaceAll(" ");
        return clean.isEmpty() ? null : clean;
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    /** Ajoute un mot de l'équipe (201) ; 409 si le mot (même article) est déjà au lexique, cours compris. */
    Entry add(UUID actorId, WordRequest request) {
        editor(actorId);
        Lexicon.Row word = checked(request, Lexicon.TEAM, Lexicon.ACTIVE);
        String language = LibraryContent.LEGACY_LANGUAGE;
        Lexicon.Word course = courseWord(actorId, language, word.levelCode(), word.word(), word.article());
        if (course != null) {
            throw HttpError.conflict("Ce mot est déjà dans les cours (niveau " + course.levelCode() + ") : réglez-le dans la liste.");
        }
        Instant now = Instant.now();
        Entry entry = store.transaction("add lexicon word", connection -> {
            if (LexiconStore.byIdentity(connection, language, word.word(), word.article(), true) != null) {
                throw HttpError.conflict("Ce mot est déjà dans le lexique LinguaKlar.");
            }
            Lexicon.Row row = LexiconStore.insert(connection, language, word, actorId, now);
            LexiconStore.emit(connection, "learning.lexicon_word_added", row.id().toString(), null, wordData(row));
            return entry(row);
        });
        invalidate(language);
        return entry;
    }

    /** Modifie un mot de l'équipe ou d'un signalement (les mots des cours se règlent par {@link #course}). */
    Entry update(UUID actorId, UUID id, WordRequest request) {
        editor(actorId);
        String language = LibraryContent.LEGACY_LANGUAGE;
        Instant now = Instant.now();
        Lexicon.Row before = store.read("read lexicon word", connection -> LexiconStore.row(connection, id, false));
        if (before == null) throw HttpError.notFound(NOT_FOUND);
        if (Lexicon.COURSE.equals(before.source())) throw HttpError.conflict("Un mot des cours se règle depuis la liste (thèmes, masquer).");
        Lexicon.Row word = checked(request, before.source(), before.state());
        Lexicon.Word course = courseWord(actorId, language, word.levelCode(), word.word(), word.article());
        if (course != null) throw HttpError.conflict("Ce mot est déjà dans les cours (niveau " + course.levelCode() + ").");
        Entry entry = store.transaction("update lexicon word", connection -> {
            Lexicon.Row row = LexiconStore.row(connection, id, true);
            if (row == null) throw HttpError.notFound(NOT_FOUND);
            Lexicon.Row other = LexiconStore.byIdentity(connection, language, word.word(), word.article(), false);
            if (other != null && !other.id().equals(id)) throw HttpError.conflict("Ce mot est déjà dans le lexique LinguaKlar.");
            Lexicon.Row updated = LexiconStore.update(connection, id, word, actorId, now);
            LexiconStore.emit(connection, "learning.lexicon_word_updated", id.toString(), null, wordData(updated));
            return entry(updated);
        });
        invalidate(language);
        return entry;
    }

    static final String NOT_FOUND = "Mot introuvable dans le lexique.";

    /** Masque ou rétablit un mot de l'équipe, d'un signalement ou un réglage de mot des cours. */
    Entry state(UUID actorId, UUID id, String state) {
        editor(actorId);
        String language = LibraryContent.LEGACY_LANGUAGE;
        Instant now = Instant.now();
        Entry entry = store.transaction("change lexicon word", connection -> {
            Lexicon.Row row = LexiconStore.row(connection, id, true);
            if (row == null) throw HttpError.notFound(NOT_FOUND);
            if (state.equals(row.state())) return entry(row);
            Lexicon.Row changed = LexiconStore.update(connection, id, withState(row, state), actorId, now);
            LexiconStore.emit(connection, Lexicon.HIDDEN.equals(state) ? "learning.lexicon_word_hidden"
                    : "learning.lexicon_word_restored", id.toString(), null, wordData(changed));
            return entry(changed);
        });
        invalidate(language);
        return entry;
    }

    /** Règle un mot des cours (thèmes, masqué ou actif) : une ligne de source course, créée au premier réglage. */
    Entry course(UUID actorId, CourseRequest request) {
        editor(actorId);
        if (request == null || !Cefr.isLevel(request.levelCode()) || text(request.word()) == null) {
            throw HttpError.badRequest("Indiquez le mot des cours et son niveau.");
        }
        String state = request.state() == null || request.state().isBlank() ? Lexicon.ACTIVE : request.state();
        if (!Lexicon.STATES.contains(state)) throw HttpError.badRequest("État inconnu.");
        String article = blank(request.article());
        if (article != null && !GameRules.isArticle(article)) throw HttpError.badRequest("Article : der, die ou das.");
        String language = LibraryContent.LEGACY_LANGUAGE;
        Lexicon.Word course = courseWord(actorId, language, request.levelCode(), text(request.word()), article);
        if (course == null) throw HttpError.notFound("Ce mot n’est pas dans les cours publiés jusqu’à ce niveau.");
        List<String> themes = request.themes() == null ? null : themes(request.themes(), course.article());
        Instant now = Instant.now();
        Entry entry = store.transaction("set course word", connection -> {
            Lexicon.Row row = LexiconStore.byIdentity(connection, language, course.word(), course.article(), true);
            Lexicon.Row wanted = new Lexicon.Row(null, course.levelCode(), course.word(), course.article(), course.plural(),
                    course.partOfSpeech(), GridGames.shorten(course.translation(), Lexicon.MAX_TRANSLATION),
                    GridGames.shorten(course.translationEn(), Lexicon.MAX_TRANSLATION),
                    themes != null ? themes : row == null ? List.of() : row.themes(), Lexicon.COURSE, state, null);
            Lexicon.Row saved;
            String type;
            if (row == null) {
                saved = LexiconStore.insert(connection, language, wanted, actorId, now);
                type = Lexicon.HIDDEN.equals(state) ? "learning.lexicon_word_hidden" : "learning.lexicon_word_updated";
            } else {
                saved = LexiconStore.update(connection, row.id(), wanted, actorId, now);
                type = !state.equals(row.state()) ? Lexicon.HIDDEN.equals(state) ? "learning.lexicon_word_hidden"
                        : "learning.lexicon_word_restored" : "learning.lexicon_word_updated";
            }
            LexiconStore.emit(connection, type, saved.id().toString(), null, wordData(saved));
            return new Entry(saved.id(), course.identity(), course.word(), course.article(), course.plural(),
                    course.partOfSpeech(), course.translation(), course.translationEn(), course.levelCode(), Lexicon.COURSE,
                    saved.state(), Lexicon.themes(saved.themes()), course.forms(),
                    saved.updatedAt() == null ? null : saved.updatedAt().toString());
        });
        invalidate(language);
        return entry;
    }

    /** Mot des cours publiés jusqu'au niveau (même mot, même article), ou null. */
    private Lexicon.Word courseWord(UUID actorId, String language, String level, String word, String article) {
        String identity = Lexicon.identity(word, article);
        for (Lexicon.Word candidate : levelWords(actorId, language, highest(actorId, language, level), Lexicon.Extras.NONE)) {
            if (Lexicon.COURSE.equals(candidate.source()) && candidate.identity().equals(identity)) return candidate;
        }
        return null;
    }

    /** Plus haut niveau publié (un mot des cours ne s'ajoute à aucun niveau, même plus bas que son cours). */
    private String highest(UUID actorId, String language, String level) {
        String best = level;
        for (GamePools.Summary summary : pools.summaries(actorId, language)) {
            if (Cefr.rank(summary.levelCode()) > Cefr.rank(best)) best = summary.levelCode();
        }
        return best;
    }

    private static Lexicon.Row withState(Lexicon.Row row, String state) {
        return new Lexicon.Row(row.id(), row.levelCode(), row.word(), row.article(), row.plural(), row.partOfSpeech(),
                row.translation(), row.translationEn(), row.themes(), row.source(), state, row.updatedAt());
    }

    private static ObjectNode wordData(Lexicon.Row row) {
        ObjectNode data = GameStore.JSON.createObjectNode().put("wordId", row.id().toString())
                .put("word", row.article() == null ? row.word() : row.article() + " " + row.word())
                .put("levelCode", row.levelCode()).put("source", row.source()).put("state", row.state());
        ArrayNode themes = data.putArray("themes");
        row.themes().forEach(themes::add);
        return data;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // File des signalements

    /** Mot signalé (signalements en attente d'un même mot) : contexte des parties, sens proposés, mot déjà connu. */
    public record ReportGroup(UUID id, String word, String levelCode, int learners, List<String> games, List<String> themes,
                              List<String> letters, List<String> meanings, String firstAt, String lastAt, Entry known) {}

    public record Decided(UUID id, String word, String status, String reason, String levelCode, String game,
                          String decidedAt) {}

    public record Queue(List<ReportGroup> pending, List<Decided> decided, List<Reason> reasons, List<Theme> themes) {}

    /** File de l'équipe : mots signalés en attente (les plus anciens d'abord) et décisions des 30 derniers jours. */
    Queue reports(UUID actorId) {
        editor(actorId);
        String language = LibraryContent.LEGACY_LANGUAGE;
        Instant now = Instant.now();
        Object[] read = store.transaction("read word reports", connection -> {
            LexiconStore.purge(connection, now);
            return new Object[] {LexiconStore.queue(connection, language), LexiconStore.decided(connection, language, now),
                    LexiconStore.rows(connection, language)};
        });
        @SuppressWarnings("unchecked") List<LexiconStore.ReportRow> pending = (List<LexiconStore.ReportRow>) read[0];
        @SuppressWarnings("unchecked") List<LexiconStore.ReportRow> decided = (List<LexiconStore.ReportRow>) read[1];
        @SuppressWarnings("unchecked") List<Lexicon.Row> rows = (List<Lexicon.Row>) read[2];
        Map<String, List<LexiconStore.ReportRow>> groups = new LinkedHashMap<>();
        for (LexiconStore.ReportRow row : pending) groups.computeIfAbsent(row.wordKey(), key -> new ArrayList<>()).add(row);
        List<Lexicon.Word> lexicon = List.of();
        if (!groups.isEmpty()) {
            try {
                lexicon = levelWords(actorId, language, highest(actorId, language, "A1"), new Lexicon.Extras(rows));
            } catch (WebApplicationException unavailable) {
                // Sans cours lisibles, la file se montre sans « déjà dans le lexique ».
            }
        }
        List<ReportGroup> list = new ArrayList<>();
        for (List<LexiconStore.ReportRow> group : groups.values()) {
            LexiconStore.ReportRow first = group.get(0);
            Set<UUID> learners = new LinkedHashSet<>();
            Set<String> games = new LinkedHashSet<>();
            Set<String> themes = new LinkedHashSet<>();
            Set<String> letters = new LinkedHashSet<>();
            List<String> meanings = new ArrayList<>();
            String level = first.levelCode();
            for (LexiconStore.ReportRow row : group) {
                if (row.learnerId() != null) learners.add(row.learnerId());
                games.add(row.game());
                if (row.theme() != null) themes.add(row.theme());
                if (row.letter() != null && GameRules.CATEGORIES.equals(row.game())) letters.add(row.letter());
                if (row.meaning() != null && meanings.size() < 5) meanings.add(row.meaning());
                if (Cefr.rank(row.levelCode()) < Cefr.rank(level)) level = row.levelCode();
            }
            Entry known = null;
            for (Lexicon.Word word : lexicon) {
                if (Lexicon.key(word.word()).equals(first.wordKey())) {
                    known = entry(word, new Lexicon.Extras(rows));
                    break;
                }
            }
            list.add(new ReportGroup(first.id(), first.word(), level, Math.max(1, learners.size()), List.copyOf(games),
                    List.copyOf(themes), List.copyOf(letters), List.copyOf(meanings), first.createdAt().toInstant().toString(),
                    group.get(group.size() - 1).createdAt().toInstant().toString(), known));
        }
        List<Decided> done = decided.stream().map(row -> new Decided(row.id(), row.word(), row.status(), row.reason(),
                row.levelCode(), row.game(), row.decidedAt() == null ? null : row.decidedAt().toInstant().toString())).toList();
        return new Queue(List.copyOf(list), done, reasonList(), themes());
    }

    public record RefuseRequest(String reason) {}

    /** Décision d'un mot signalé : signalements décidés (tous ceux du mot), mot du lexique d'une acceptation. */
    public record Decision(String status, int reports, Entry word) {}

    /**
     * Accepte un mot signalé (tous ses signalements en attente) : mot de l'équipe vérifié (niveau, article, traduction,
     * thèmes) ; un mot des cours reçoit les thèmes donnés (ligne de réglage) ; un mot déjà au lexique est rétabli et
     * complété. Chaque élève qui l'a signalé reçoit un avis.
     */
    Decision accept(UUID actorId, UUID reportId, WordRequest request) {
        editor(actorId);
        String language = LibraryContent.LEGACY_LANGUAGE;
        Lexicon.Row word = checked(request, Lexicon.REPORT, Lexicon.ACTIVE);
        Lexicon.Word course = courseWord(actorId, language, word.levelCode(), word.word(), word.article());
        Instant now = Instant.now();
        Decision decision = store.transaction("accept word report", connection -> {
            LexiconStore.ReportRow report = LexiconStore.report(connection, reportId, true);
            if (report == null || !language.equals(report.languageId())) throw HttpError.notFound("Signalement introuvable.");
            if (!LexiconStore.PENDING.equals(report.status())) throw HttpError.conflict("Ce signalement est déjà décidé.");
            List<LexiconStore.ReportRow> same = LexiconStore.pendingSame(connection, language, report.wordKey());
            Lexicon.Row saved;
            Entry entry;
            if (course != null) {
                Lexicon.Row row = LexiconStore.byIdentity(connection, language, course.word(), course.article(), true);
                List<String> themes = merge(row == null ? List.of() : row.themes(), word.themes());
                Lexicon.Row wanted = new Lexicon.Row(null, course.levelCode(), course.word(), course.article(), course.plural(),
                        course.partOfSpeech(), GridGames.shorten(course.translation(), Lexicon.MAX_TRANSLATION),
                        GridGames.shorten(course.translationEn(), Lexicon.MAX_TRANSLATION), themes, Lexicon.COURSE,
                        Lexicon.ACTIVE, null);
                saved = row == null ? LexiconStore.insert(connection, language, wanted, actorId, now)
                        : LexiconStore.update(connection, row.id(), wanted, actorId, now);
                entry = new Entry(saved.id(), course.identity(), course.word(), course.article(), course.plural(),
                        course.partOfSpeech(), course.translation(), course.translationEn(), course.levelCode(),
                        Lexicon.COURSE, saved.state(), Lexicon.themes(saved.themes()), course.forms(),
                        saved.updatedAt() == null ? null : saved.updatedAt().toString());
            } else {
                Lexicon.Row row = LexiconStore.byIdentity(connection, language, word.word(), word.article(), true);
                if (row == null) {
                    saved = LexiconStore.insert(connection, language, word, actorId, now);
                } else {
                    Lexicon.Row merged = new Lexicon.Row(row.id(), word.levelCode(), word.word(), word.article(),
                            word.plural(), word.partOfSpeech(), word.translation(), word.translationEn(),
                            merge(row.themes(), word.themes()), row.source(), Lexicon.ACTIVE, null);
                    saved = LexiconStore.update(connection, row.id(), merged, actorId, now);
                }
                entry = entry(saved);
            }
            List<UUID> ids = same.stream().map(LexiconStore.ReportRow::id).toList();
            int decided = LexiconStore.decide(connection, ids, LexiconStore.ACCEPTED, null, saved.id(), actorId, now);
            ObjectNode data = decisionData(same, entry.article() == null ? entry.word() : entry.article() + " " + entry.word(),
                    entry.levelCode());
            data.put("wordId", saved.id().toString());
            LexiconStore.emit(connection, "learning.word_report_accepted", report.id().toString(), null, data);
            return new Decision(LexiconStore.ACCEPTED, decided, entry);
        });
        invalidate(language);
        return decision;
    }

    /** Refuse un mot signalé (tous ses signalements en attente), motif de la liste courte ; avis à chaque élève. */
    Decision refuse(UUID actorId, UUID reportId, RefuseRequest request) {
        editor(actorId);
        String reason = request == null ? null : request.reason();
        if (reason == null || !REASONS.containsKey(reason)) throw HttpError.badRequest("Choisissez le motif du refus.");
        String language = LibraryContent.LEGACY_LANGUAGE;
        Instant now = Instant.now();
        return store.transaction("refuse word report", connection -> {
            LexiconStore.ReportRow report = LexiconStore.report(connection, reportId, true);
            if (report == null || !language.equals(report.languageId())) throw HttpError.notFound("Signalement introuvable.");
            if (!LexiconStore.PENDING.equals(report.status())) throw HttpError.conflict("Ce signalement est déjà décidé.");
            List<LexiconStore.ReportRow> same = LexiconStore.pendingSame(connection, language, report.wordKey());
            int decided = LexiconStore.decide(connection, same.stream().map(LexiconStore.ReportRow::id).toList(),
                    LexiconStore.REFUSED, reason, null, actorId, now);
            ObjectNode data = decisionData(same, report.word(), report.levelCode());
            data.put("reason", reason);
            LexiconStore.emit(connection, "learning.word_report_refused", report.id().toString(), null, data);
            return new Decision(LexiconStore.REFUSED, decided, null);
        });
    }

    /** Données d'une décision : mot, niveau, jeux, élèves à prévenir (200 au plus), sans aucun sens proposé. */
    private static ObjectNode decisionData(List<LexiconStore.ReportRow> rows, String word, String level) {
        ObjectNode data = GameStore.JSON.createObjectNode().put("word", word).put("levelCode", level)
                .put("reports", rows.size());
        ArrayNode learners = data.putArray("learnerIds");
        Set<UUID> seen = new LinkedHashSet<>();
        for (LexiconStore.ReportRow row : rows) {
            if (row.learnerId() != null && seen.add(row.learnerId()) && seen.size() <= 200) learners.add(row.learnerId().toString());
        }
        ArrayNode games = data.putArray("games");
        rows.stream().map(LexiconStore.ReportRow::game).distinct().forEach(games::add);
        return data;
    }

    private static List<String> merge(List<String> before, List<String> added) {
        Set<String> all = new LinkedHashSet<>(before == null ? List.of() : before);
        if (added != null) all.addAll(added);
        List<String> themes = Lexicon.themes(all);
        return themes.size() > Lexicon.MAX_THEMES ? themes.subList(0, Lexicon.MAX_THEMES) : themes;
    }
}
