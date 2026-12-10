package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.linguacap.learning.Planner.Day;
import org.linguacap.learning.Planner.Item;

/**
 * Planning global d'un parcours multi-niveaux, sans accès à la base : éléments de chaque niveau dans l'ordre
 * (contenu de la version, révisions, bilan, examen blanc, puis cours ajoutés), répartition dans les créneaux sans
 * jamais mélanger deux niveaux dans une séance, étendue de chaque niveau et projection verrouillée des niveaux futurs.
 * Les modifications du professeur (EVO-014) sont des entrées du calcul : activités retirées, nouvel ordre, ajouts
 * « avant telle activité », ressources du professeur et exceptions de jour ; elles survivent donc à chaque
 * replanification.
 */
final class PathPlanner {
    static final String ADDITION_PREFIX = "ajout-";
    /** Genre d'une activité de séance qui présente une ressource du professeur. */
    static final String RESOURCE = "resource";
    /** Activité source unique d'un ajout de ressource : identifiant de séance « ajout-xxxxxx-ressource ». */
    static final String RESOURCE_ACTIVITY = "ressource";

    private PathPlanner() {}

    /** Activité d'une version source, telle que publiée. */
    record SourceActivity(String id, String kind, String title, int minutes) {}

    /**
     * Cours ajouté à un niveau : un module entier (plusieurs activités), une seule activité d'une version source, ou une
     * ressource du professeur (resourceId : une activité de genre « resource »). placement : next (en tête du niveau),
     * end_of_level (juste avant l'examen blanc) ou before (juste avant beforeActivityId, en tête si cette activité n'est
     * plus à planifier, terminée ou retirée).
     */
    record Addition(String id, String placement, String sourceVersionId, String moduleId, String moduleTitle,
                    List<SourceActivity> activities, String beforeActivityId, String resourceId) {
        /** Ajout d'un contenu du catalogue, placé en tête ou en fin de niveau (forme d'avant EVO-014). */
        Addition(String id, String placement, String sourceVersionId, String moduleId, String moduleTitle,
                 List<SourceActivity> activities) {
            this(id, placement, sourceVersionId, moduleId, moduleTitle, activities, null, null);
        }

        boolean resource() {
            return resourceId != null;
        }
    }

    /**
     * Nouvel ordre décidé par le professeur : une activité (activityId), ou toutes les activités restantes d'un module
     * du niveau avec sa révision (moduleId), placées juste avant beforeActivityId, en tête des éléments restants si
     * null ou si cette activité n'est plus à planifier.
     */
    record Order(String activityId, String moduleId, String beforeActivityId) {}

    /**
     * Niveau à planifier : contenu de sa version, modules acquis et activités terminées de son inscription, ajouts,
     * activités retirées par le professeur (skipped, traitées comme terminées) et nouveaux ordres dans l'ordre où ils
     * ont été décidés.
     */
    record Level(int position, String levelCode, String status, List<Planner.ModuleContent> modules, Set<String> acquired,
                 Set<String> completed, int reviewMinutes, int midtermMinutes, int finalMinutes, List<Addition> additions,
                 Set<String> skipped, List<Order> orders, Mocks mocks, String finalTitle) {
        /** Niveau sans modification du professeur. */
        Level(int position, String levelCode, String status, List<Planner.ModuleContent> modules, Set<String> acquired,
              Set<String> completed, int reviewMinutes, int midtermMinutes, int finalMinutes, List<Addition> additions) {
            this(position, levelCode, status, modules, acquired, completed, reviewMinutes, midtermMinutes, finalMinutes,
                    additions, Set.of(), List.of());
        }

        /** Niveau sans examen blanc au format, créneau final au titre par défaut (forme d'avant EVO-021). */
        Level(int position, String levelCode, String status, List<Planner.ModuleContent> modules, Set<String> acquired,
              Set<String> completed, int reviewMinutes, int midtermMinutes, int finalMinutes, List<Addition> additions,
              Set<String> skipped, List<Order> orders) {
            this(position, levelCode, status, modules, acquired, completed, reviewMinutes, midtermMinutes, finalMinutes,
                    additions, skipped, orders, null, null);
        }

        boolean open() {
            return "planned".equals(status) || "active".equals(status);
        }
    }

    /**
     * Deux examens blancs au format du certificat visé (EVO-021, §6.5 du plan), dans le dernier niveau seulement :
     * famille d'examens blancs, durée de chacun (épreuves écrites du sujet le plus long) et dernier jour possible du
     * second (une semaine avant la session d'examen, null sans session).
     */
    record Mocks(String family, int minutes, LocalDate deadline) {}

    /** Séance proposée, rattachée à un seul niveau. */
    record PlannedSession(LocalDate date, int slot, String dueAt, String title, String moduleId, int minutes, int capacity,
                          String levelCode, List<Item> items) {}

    /** Étendue d'un niveau dans le planning : premières et dernières dates, minutes et nombre de séances. */
    record Span(String levelCode, int stepPosition, String firstDate, String lastDate, int minutes, int sessionCount) {}

    /** Ajustement proposé ; repousser la date cible d'un parcours démarré demande un avenant au contrat. */
    record Suggestion(String kind, String label, List<Day> availability, String targetDate, boolean requiresAmendment) {}

    record Result(Planner.Plan plan, List<PlannedSession> sessions, List<Span> levels, List<Suggestion> suggestions) {}

    /** Activité d'une séance du parcours, réelle ou projetée. */
    record SessionActivity(String id, int position, String kind, String title, int estimatedMinutes, String status,
                           String completedAt, boolean added, String mockFamily) {}

    /**
     * Séance du parcours : réelle pour un niveau ouvert, projetée et verrouillée (sans identifiant) pour un niveau futur.
     * modified : une modification active du professeur touche la séance (jour, note, ordre, activité ajoutée).
     */
    record PathSession(UUID id, UUID enrollmentId, int stepPosition, String levelCode, boolean locked, int position,
                       String date, int slot, String dueAt, String moduleId, String title, String status,
                       int estimatedMinutes, String startedAt, String completedAt, List<SessionActivity> activities,
                       boolean modified) {
        PathSession withModified(boolean value) {
            return value == modified ? this : new PathSession(id, enrollmentId, stepPosition, levelCode, locked, position,
                    date, slot, dueAt, moduleId, title, status, estimatedMinutes, startedAt, completedAt, activities, value);
        }
    }

    /** Identifiant d'une activité ajoutée : « ajout- », six caractères de l'ajout, puis l'activité source. */
    static String additionItemId(String additionId, String activityId) {
        String compact = additionId.replace("-", "").toLowerCase();
        return ADDITION_PREFIX + compact.substring(0, Math.min(6, compact.length())) + "-" + activityId;
    }

    static boolean isAddition(String activityId) {
        return activityId != null && activityId.startsWith(ADDITION_PREFIX);
    }

    /**
     * Éléments d'un ajout, sans les activités déjà terminées (ou retirées) ; ils portent leur version et leur activité
     * source, ou leur ressource.
     */
    static List<Item> additionItems(Addition addition, String levelCode, Set<String> completed) {
        List<Item> items = new ArrayList<>();
        for (SourceActivity activity : addition.activities()) {
            String id = additionItemId(addition.id(), activity.id());
            if (completed.contains(id)) continue;
            if (addition.resource()) {
                items.add(new Item(id, RESOURCE, activity.title(), Math.max(1, activity.minutes()), null, levelCode, null,
                        null, addition.id(), addition.resourceId()));
                continue;
            }
            items.add(new Item(id, activity.kind(), activity.title(), Math.max(1, activity.minutes()), addition.moduleId(),
                    levelCode, addition.sourceVersionId(), activity.id(), addition.id()));
        }
        return items;
    }

    /**
     * Éléments restants d'un niveau : ceux du planning de la version (Planner.items, sans les activités terminées ni
     * retirées), précédés des ajouts « next », les ajouts « end_of_level » juste avant l'examen blanc, les ajouts
     * « before » juste avant leur activité (en tête si elle n'est plus à planifier) ; puis les nouveaux ordres, dans
     * l'ordre où ils ont été décidés.
     */
    static List<Item> levelItems(Level level) {
        Set<String> done = new HashSet<>(level.completed());
        done.addAll(level.skipped());
        List<Item> base = new ArrayList<>();
        for (Item item : Planner.items(level.modules(), level.acquired(), done, level.reviewMinutes(),
                level.midtermMinutes(), level.finalMinutes())) {
            Item placed = item.withLevel(level.levelCode());
            if (Planner.FINAL.equals(item.id()) && level.finalTitle() != null) placed = placed.withTitle(level.finalTitle());
            base.add(placed);
        }
        List<Item> next = new ArrayList<>();
        List<Item> end = new ArrayList<>();
        List<Addition> before = new ArrayList<>();
        for (Addition addition : level.additions()) {
            if ("before".equals(addition.placement())) {
                before.add(addition);
                continue;
            }
            List<Item> added = additionItems(addition, level.levelCode(), done);
            if ("next".equals(addition.placement())) next.addAll(added);
            else end.addAll(added);
        }
        List<Item> items = new ArrayList<>(next);
        int finalIndex = -1;
        for (int index = 0; index < base.size(); index++) {
            if (Planner.FINAL.equals(base.get(index).id())) finalIndex = index;
        }
        if (finalIndex < 0) {
            items.addAll(base);
            items.addAll(end);
        } else {
            items.addAll(base.subList(0, finalIndex));
            items.addAll(end);
            items.addAll(base.subList(finalIndex, base.size()));
        }
        int head = next.size();
        insertMocks(items, level, done, head);
        for (Addition addition : before) {
            List<Item> added = additionItems(addition, level.levelCode(), done);
            if (added.isEmpty()) continue;
            int index = indexOf(items, addition.beforeActivityId());
            if (index < 0) {
                items.addAll(head, added);
                head += added.size();
            } else {
                items.addAll(index, added);
                if (index < head) head += added.size();
            }
        }
        for (Order order : level.orders()) items = applyOrder(items, order);
        return items;
    }

    /**
     * Examens blancs au format (EVO-021) d'un niveau qui en porte : le premier juste après le bilan intermédiaire (en
     * tête des éléments restants si le bilan est déjà fait ou retiré, au milieu, après une révision, si le niveau n'en a
     * pas), le second juste
     * avant l'examen de fin de niveau, donc après les ajouts « fin de niveau » (en fin s'il n'est plus à planifier).
     * Un examen blanc fait ou retiré n'est plus planifié ; le professeur peut les déplacer (ce ne sont pas des jalons).
     */
    static void insertMocks(List<Item> items, Level level, Set<String> done, int head) {
        Mocks mocks = level.mocks();
        if (mocks == null || mocks.family() == null || mocks.minutes() <= 0) return;
        if (!done.contains(CertificateRules.FIRST_MOCK)) {
            int midterm = indexOf(items, Planner.MIDTERM);
            int index;
            if (midterm >= 0) index = midterm + 1;
            else if (level.midtermMinutes() > 0) index = head;
            else {
                // Sans bilan : au milieu des éléments restants, à la fin d'un module (après sa révision) si possible.
                int end = indexOf(items, Planner.FINAL);
                if (end < 0) end = items.size();
                int middle = head + Math.max(0, end - head) / 2;
                index = middle;
                for (int candidate = middle; candidate > head && candidate < end; candidate++) {
                    if ("review".equals(items.get(candidate - 1).kind())) {
                        index = candidate;
                        break;
                    }
                }
            }
            items.add(Math.min(index, items.size()), mockItem(CertificateRules.FIRST_MOCK, mocks, level.levelCode()));
        }
        if (!done.contains(CertificateRules.SECOND_MOCK)) {
            int end = indexOf(items, Planner.FINAL);
            items.add(end < 0 ? items.size() : end, mockItem(CertificateRules.SECOND_MOCK, mocks, level.levelCode()));
        }
    }

    static Item mockItem(String id, Mocks mocks, String levelCode) {
        return new Item(id, CertificateRules.MOCK, CertificateRules.mockTitle(id, mocks.family(), levelCode),
                mocks.minutes(), null, levelCode, null, null, null, null, mocks.family());
    }

    /**
     * Le second examen blanc tombe au plus tard une semaine avant la session d'examen : s'il est planifié plus tard, il
     * remonte dans l'ordre de son niveau (jamais avant le premier) jusqu'à la dernière place qui respecte cette date,
     * cherchée par dichotomie (plus tôt dans l'ordre, jamais plus tard dans le calendrier). Sans place qui la respecte, il
     * suit directement le premier. Sans session, sans place ou si le planning déborde, l'ordre ne change pas.
     */
    static List<Item> withMockDeadline(LocalDate from, LocalDate target, List<Day> availability, List<Level> levels,
                                       List<Item> items, Map<LocalDate, Day> exceptions) {
        Level carrier = levels.stream().filter(level -> level.open() && level.mocks() != null
                && level.mocks().deadline() != null).reduce((first, second) -> second).orElse(null);
        if (carrier == null) return items;
        int index = indexOf(items, CertificateRules.SECOND_MOCK);
        if (index < 0) return items;
        LocalDate deadline = carrier.mocks().deadline();
        LocalDate planned = mockDate(from, target, availability, items, exceptions);
        if (planned == null || !planned.isAfter(deadline)) return items;
        Item second = items.get(index);
        List<Item> rest = new ArrayList<>(items);
        rest.remove(index);
        int firstMock = indexOf(rest, CertificateRules.FIRST_MOCK);
        int low = firstMock >= 0 ? firstMock + 1 : firstOfLevel(rest, second.levelCode());
        if (low < 0 || low > index) return items;
        // Plus grande place p de [low, index) dont la date tient ; à défaut, low.
        int best = low;
        int lo = low;
        int hi = index - 1;
        while (lo <= hi) {
            int middle = (lo + hi) >>> 1;
            LocalDate date = mockDate(from, target, availability, insert(rest, middle, second), exceptions);
            if (date != null && !date.isAfter(deadline)) {
                best = middle;
                lo = middle + 1;
            } else {
                hi = middle - 1;
            }
        }
        return insert(rest, best, second);
    }

    private static List<Item> insert(List<Item> items, int index, Item item) {
        List<Item> copy = new ArrayList<>(items);
        copy.add(index, item);
        return copy;
    }

    private static int firstOfLevel(List<Item> items, String levelCode) {
        for (int index = 0; index < items.size(); index++) {
            if (Objects.equals(levelCode, items.get(index).levelCode())) return index;
        }
        return -1;
    }

    /** Jour prévu du second examen blanc, null s'il déborde ou si le planning ne tient pas. */
    private static LocalDate mockDate(LocalDate from, LocalDate target, List<Day> availability, List<Item> items,
                                      Map<LocalDate, Day> exceptions) {
        Planner.Plan plan = Planner.schedule(from, target, availability, items, PathRules.MAX_PATH_DAYS, exceptions);
        if (!plan.fits()) return null;
        for (Planner.Session session : plan.sessions()) {
            for (Item item : session.items()) if (CertificateRules.SECOND_MOCK.equals(item.id())) return session.date();
        }
        return null;
    }

    /**
     * Applique un nouvel ordre : les éléments visés (l'activité, ou les activités et la révision du module, hors cours
     * ajoutés) sont retirés puis replacés juste avant beforeActivityId, en tête si null ou absent. Le bilan et l'examen
     * blanc ne se déplacent jamais ; un ordre dont les éléments ne sont plus à planifier ne change rien.
     */
    static List<Item> applyOrder(List<Item> items, Order order) {
        List<Item> moved = items.stream().filter(item -> moves(item, order)).toList();
        if (moved.isEmpty()) return items;
        Set<String> movedIds = new HashSet<>();
        moved.forEach(item -> movedIds.add(item.id()));
        List<Item> rest = new ArrayList<>(items.stream().filter(item -> !movedIds.contains(item.id())).toList());
        int index = order.beforeActivityId() == null || movedIds.contains(order.beforeActivityId()) ? 0
                : Math.max(0, indexOf(rest, order.beforeActivityId()));
        rest.addAll(index, moved);
        return rest;
    }

    private static boolean moves(Item item, Order order) {
        if (Planner.MIDTERM.equals(item.id()) || Planner.FINAL.equals(item.id())) return false;
        if (order.activityId() != null) return order.activityId().equals(item.id());
        return order.moduleId() != null && order.moduleId().equals(item.moduleId()) && item.additionId() == null;
    }

    static int indexOf(List<Item> items, String id) {
        if (id == null) return -1;
        for (int index = 0; index < items.size(); index++) if (id.equals(items.get(index).id())) return index;
        return -1;
    }

    /**
     * Couples (module, prérequis) dont l'ordre est rompu dans une liste d'éléments : une activité ou la révision d'un
     * module passe avant une activité restante d'un de ses modules prérequis, non acquis, du même niveau. Les cours
     * ajoutés et les ressources n'entrent pas dans le contrôle. Clé « module<prérequis ».
     */
    static Set<String> prerequisiteBreaks(Level level, List<Item> items) {
        Map<String, Planner.ModuleContent> modules = new HashMap<>();
        for (Planner.ModuleContent module : level.modules()) modules.put(module.id(), module);
        Map<String, Integer> first = new HashMap<>();
        Map<String, Integer> last = new HashMap<>();
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            if (item.additionId() != null || item.moduleId() == null || !modules.containsKey(item.moduleId())) continue;
            first.putIfAbsent(item.moduleId(), index);
            last.put(item.moduleId(), index);
        }
        Set<String> breaks = new HashSet<>();
        for (Map.Entry<String, Integer> entry : first.entrySet()) {
            for (String prerequisite : modules.get(entry.getKey()).prerequisites()) {
                if (level.acquired().contains(prerequisite) || !last.containsKey(prerequisite)) continue;
                if (last.get(prerequisite) > entry.getValue()) breaks.add(entry.getKey() + "<" + prerequisite);
            }
        }
        return breaks;
    }

    /**
     * Activités qu'un niveau peut comporter, avec leur titre : celles des modules de sa version, leurs révisions, le
     * bilan, l'examen blanc et les activités de ses ajouts (terminées ou non).
     */
    static Map<String, String> activityTitles(Level level) {
        Map<String, String> titles = new LinkedHashMap<>();
        for (Planner.ModuleContent module : level.modules()) {
            for (Item activity : module.activities()) titles.put(activity.id(), activity.title());
            titles.put("revision-" + module.id(), "Révision · " + module.title());
        }
        titles.put(Planner.MIDTERM, "Bilan intermédiaire");
        titles.put(Planner.FINAL, level.finalTitle() != null ? level.finalTitle() : Planner.FINAL_TITLE);
        if (level.mocks() != null && level.mocks().family() != null) {
            for (String id : List.of(CertificateRules.FIRST_MOCK, CertificateRules.SECOND_MOCK)) {
                titles.put(id, CertificateRules.mockTitle(id, level.mocks().family(), level.levelCode()));
            }
        }
        for (Addition addition : level.additions()) {
            for (Item item : additionItems(addition, level.levelCode(), Set.of())) titles.put(item.id(), item.title());
        }
        return titles;
    }

    /** Éléments de tous les niveaux prévus ou en cours, dans l'ordre des niveaux. */
    static List<Item> items(List<Level> levels) {
        List<Item> items = new ArrayList<>();
        for (Level level : levels) if (level.open()) items.addAll(levelItems(level));
        return items;
    }

    /** Minutes restantes du parcours : la somme des éléments à planifier. */
    static int requiredMinutes(List<Level> levels) {
        return items(levels).stream().mapToInt(Item::minutes).sum();
    }

    /** Minutes prévues pour un niveau, d'après le contenu de sa version seul (estimation avant tout démarrage). */
    static int levelMinutes(Level level) {
        return levelItems(level).stream().mapToInt(Item::minutes).sum();
    }

    /**
     * Planning global entre deux dates. {@code started} : le parcours est démarré, repousser la date cible passe par
     * un avenant au contrat.
     */
    static Result plan(LocalDate from, LocalDate target, List<Day> availability, List<Level> levels, boolean started) {
        return plan(from, target, availability, levels, started, Map.of());
    }

    /** Même calcul avec les exceptions de jour du professeur (créneaux d'une date à la place de ceux de la semaine). */
    static Result plan(LocalDate from, LocalDate target, List<Day> availability, List<Level> levels, boolean started,
                       Map<LocalDate, Day> exceptions) {
        List<Item> items = withMockDeadline(from, target, availability, levels, items(levels), exceptions);
        Planner.Plan plan = Planner.plan(from, target, availability, items, PathRules.MAX_PATH_DAYS, exceptions);
        List<PlannedSession> sessions = sessions(plan, titles(levels));
        List<Suggestion> suggestions = plan.suggestions().stream()
                .map(suggestion -> new Suggestion(suggestion.kind(), suggestion.label(), suggestion.availability(),
                        suggestion.targetDate().toString(), started && "target_date".equals(suggestion.kind())))
                .toList();
        return new Result(plan, sessions, spans(levels, sessions, plan.overflow()), suggestions);
    }

    /** Titres des modules : par niveau pour le contenu de la version, par version source pour un ajout. */
    static Map<String, String> titles(List<Level> levels) {
        Map<String, String> titles = new HashMap<>();
        for (Level level : levels) {
            for (Planner.ModuleContent module : level.modules()) titles.put(level.levelCode() + "/" + module.id(), module.title());
            for (Addition addition : level.additions()) {
                if (addition.resource()) continue;
                titles.put(addition.sourceVersionId() + "/" + addition.moduleId(), addition.moduleTitle());
            }
        }
        return titles;
    }

    static List<PlannedSession> sessions(Planner.Plan plan, Map<String, String> titles) {
        return plan.sessions().stream().map(session -> {
            // Une ressource du professeur placée en tête ne donne ni son titre ni son module à la séance.
            Item first = session.items().stream().filter(item -> !RESOURCE.equals(item.kind())).findFirst()
                    .orElse(session.items().get(0));
            String moduleId = first.moduleId() != null ? first.moduleId()
                    : RESOURCE.equals(first.kind()) ? RESOURCE_ACTIVITY : "evaluation";
            String key = (first.sourceVersionId() != null ? first.sourceVersionId() : first.levelCode()) + "/" + first.moduleId();
            String title = first.moduleId() == null ? first.title() : titles.getOrDefault(key, first.title());
            return new PlannedSession(session.date(), session.slot(), dueAt(session.date()), title, moduleId,
                    session.minutes(), session.capacity(), first.levelCode(), session.items());
        }).toList();
    }

    static String dueAt(LocalDate date) {
        return date.atTime(CourseRules.DUE_TIME).atZone(CourseRules.PILOT_ZONE).toOffsetDateTime().toString();
    }

    /** Étendue de chaque niveau ouvert : minutes planifiées et débordantes, dates et nombre de séances. */
    static List<Span> spans(List<Level> levels, List<PlannedSession> sessions, List<Item> overflow) {
        List<Span> spans = new ArrayList<>();
        for (Level level : levels) {
            if (!level.open()) continue;
            List<PlannedSession> own = sessions.stream().filter(session -> level.levelCode().equals(session.levelCode())).toList();
            int minutes = own.stream().mapToInt(PlannedSession::minutes).sum()
                    + overflow.stream().filter(item -> level.levelCode().equals(item.levelCode())).mapToInt(Item::minutes).sum();
            spans.add(new Span(level.levelCode(), level.position(),
                    own.isEmpty() ? null : own.get(0).date().toString(),
                    own.isEmpty() ? null : own.get(own.size() - 1).date().toString(), minutes, own.size()));
        }
        return spans;
    }

    /** Étendues reconstituées à partir des séances seules (révisions reprises de l'ancien planning). */
    static List<Span> spans(List<PlannedSession> sessions, Map<String, Integer> positions) {
        Map<String, List<PlannedSession>> byLevel = new LinkedHashMap<>();
        for (PlannedSession session : sessions) {
            byLevel.computeIfAbsent(session.levelCode(), key -> new ArrayList<>()).add(session);
        }
        List<Span> spans = new ArrayList<>();
        for (Map.Entry<String, List<PlannedSession>> entry : byLevel.entrySet()) {
            List<PlannedSession> own = entry.getValue();
            spans.add(new Span(entry.getKey(), positions.getOrDefault(entry.getKey(), 1), own.get(0).date().toString(),
                    own.get(own.size() - 1).date().toString(), own.stream().mapToInt(PlannedSession::minutes).sum(),
                    own.size()));
        }
        return spans;
    }

    /** Séances d'un niveau dans une proposition. */
    static List<PlannedSession> ofLevel(List<PlannedSession> sessions, String levelCode) {
        return sessions.stream().filter(session -> Objects.equals(levelCode, session.levelCode())).toList();
    }

    /**
     * Échéance d'un niveau : le jour de son examen blanc, sinon de sa dernière séance ; null si rien n'est planifié.
     * Le dernier niveau du parcours a pour échéance la date cible.
     */
    static LocalDate levelEnd(List<PlannedSession> sessions, String levelCode) {
        LocalDate last = null;
        for (PlannedSession session : ofLevel(sessions, levelCode)) {
            last = session.date();
            if (session.items().stream().anyMatch(item -> Planner.FINAL.equals(item.id()))) return session.date();
        }
        return last;
    }

    /** Projection d'un niveau futur : séances sans identifiant ni lien, verrouillées jusqu'à l'ouverture du niveau. */
    static List<PathSession> locked(List<PlannedSession> sessions, String levelCode, int stepPosition) {
        List<PathSession> locked = new ArrayList<>();
        int position = 0;
        for (PlannedSession session : ofLevel(sessions, levelCode)) {
            List<SessionActivity> activities = new ArrayList<>();
            int index = 0;
            for (Item item : session.items()) {
                activities.add(new SessionActivity(item.id(), ++index, item.kind(), item.title(), item.minutes(), "todo",
                        null, isAddition(item.id()), item.mockFamily()));
            }
            locked.add(new PathSession(null, null, stepPosition, levelCode, true, ++position, session.date().toString(),
                    session.slot(), session.dueAt(), session.moduleId(), session.title(), "locked", session.minutes(),
                    null, null, List.copyOf(activities), false));
        }
        return locked;
    }

    /** Séance réelle d'un niveau ouvert ou terminé. */
    static PathSession actual(CourseResource.SessionSummary session, UUID enrollmentId, int stepPosition, String levelCode) {
        List<SessionActivity> activities = session.activities().stream()
                .map(activity -> new SessionActivity(activity.id(), activity.position(), activity.kind(), activity.title(),
                        activity.estimatedMinutes(), activity.status(), activity.completedAt(), isAddition(activity.id()),
                        activity.mockFamily()))
                .toList();
        String date = OffsetDateTime.parse(session.dueAt()).atZoneSameInstant(CourseRules.PILOT_ZONE).toLocalDate().toString();
        return new PathSession(session.id(), enrollmentId, stepPosition, levelCode, false, session.position(), date,
                session.slot(), session.dueAt(), session.moduleId(), session.title(), session.status(),
                session.estimatedMinutes(), session.startedAt(), session.completedAt(), activities, session.modified());
    }

    // --- Lecture des révisions enregistrées (y compris celles reprises de l'ancien planning par inscription) -----

    static List<PlannedSession> parseSessions(JsonNode sessions, String defaultLevel) {
        List<PlannedSession> parsed = new ArrayList<>();
        if (sessions == null || !sessions.isArray()) return parsed;
        for (JsonNode session : sessions) {
            String level = text(session.path("levelCode"));
            if (level == null) level = defaultLevel;
            List<Item> items = parseItems(session.path("items"), level);
            LocalDate date = LocalDate.parse(session.path("date").asText());
            String dueAt = text(session.path("dueAt"));
            parsed.add(new PlannedSession(date, session.path("slot").asInt(1), dueAt == null ? dueAt(date) : dueAt,
                    session.path("title").asText(""), session.path("moduleId").asText("evaluation"),
                    session.path("minutes").asInt(items.stream().mapToInt(Item::minutes).sum()),
                    session.path("capacity").asInt(0), level, items));
        }
        return parsed;
    }

    static List<Item> parseItems(JsonNode items, String defaultLevel) {
        List<Item> parsed = new ArrayList<>();
        if (items == null || !items.isArray()) return parsed;
        for (JsonNode item : items) {
            String level = text(item.path("levelCode"));
            parsed.add(new Item(item.path("id").asText(), item.path("kind").asText(), item.path("title").asText(""),
                    item.path("minutes").asInt(), text(item.path("moduleId")), level == null ? defaultLevel : level,
                    text(item.path("sourceVersionId")), text(item.path("sourceActivityId")), text(item.path("additionId")),
                    text(item.path("resourceId")), text(item.path("mockFamily"))));
        }
        return parsed;
    }

    static List<Suggestion> parseSuggestions(JsonNode suggestions) {
        List<Suggestion> parsed = new ArrayList<>();
        if (suggestions == null || !suggestions.isArray()) return parsed;
        for (JsonNode suggestion : suggestions) {
            List<Day> days = new ArrayList<>();
            for (JsonNode day : suggestion.path("availability")) {
                days.add(new Day(day.path("weekday").asInt(), day.path("sessions").asInt(), day.path("minutes").asInt()));
            }
            parsed.add(new Suggestion(suggestion.path("kind").asText(), suggestion.path("label").asText(""), List.copyOf(days),
                    suggestion.path("targetDate").asText(), suggestion.path("requiresAmendment").asBoolean(false)));
        }
        return parsed;
    }

    static List<Span> parseSpans(JsonNode levels) {
        List<Span> parsed = new ArrayList<>();
        if (levels == null || !levels.isArray()) return parsed;
        for (JsonNode level : levels) {
            parsed.add(new Span(level.path("levelCode").asText(), level.path("stepPosition").asInt(1),
                    text(level.path("firstDate")), text(level.path("lastDate")), level.path("minutes").asInt(),
                    level.path("sessionCount").asInt()));
        }
        return parsed;
    }

    static List<Day> parseDays(JsonNode days) {
        List<Day> parsed = new ArrayList<>();
        if (days == null || !days.isArray()) return parsed;
        for (JsonNode day : days) {
            parsed.add(new Day(day.path("weekday").asInt(), day.path("sessions").asInt(), day.path("minutes").asInt()));
        }
        return parsed;
    }

    private static String text(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode() || node.asText().isEmpty() ? null : node.asText();
    }
}
