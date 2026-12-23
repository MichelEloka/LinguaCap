package org.linguacap.tracking;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Notifications push sur l'appareil (EVO-063, EVO-078) : ce qui part et sous quelle forme, sans base ni réseau.
 * <ul>
 *   <li>Contenu : les nouveaux avis non lus de la cloche (catégories masquées exclues) et les nouveaux messages non lus
 *   (sans leur texte : « Nouveau message de … ») ; un seul envoi par compte et par passage, résumé s'il y a plusieurs
 *   éléments.</li>
 *   <li>Moment : aussitôt, à toute heure (choix du responsable produit, 15 décembre 2026 ; le mode « Ne pas déranger »
 *   du téléphone s'applique). Les rappels (EVO-062, EVO-064) ne sont créés que dans leurs plages horaires.</li>
 *   <li>Priorité : haute pour les messages et les avis (livrés même téléphone en veille), normale pour les rappels.</li>
 *   <li>EVO-135 : rien pour un compte connecté, rafales regroupées ; EVO-138 : messages des groupes, début d'un quiz en
 *   direct, contrats à décider, demandes d'adhésion à une école, propositions d'exercices et du Ciné-club, et chaque
 *   nouvel « À traiter » de la cloche ({@link #WATCHED}) ; catégories masquées respectées pour les éléments sans avis.</li>
 * </ul>
 */
final class PushRules {
    /** Plus ancien élément envoyé : rien de plus vieux après une interruption. */
    static final Duration WINDOW = Duration.ofHours(12);
    /** Durée de garde chez le service push si l'appareil est éteint. */
    static final Duration TTL = Duration.ofHours(12);
    static final int MAX_DEVICES = 10;
    static final int MAX_FAILURES = 10;
    static final int MAX_SENDS = 300;
    static final int SUMMARY_TITLES = 3;
    /** Éléments de la file pris par page. */
    static final int QUEUE_PAGE = 500;
    private static final ObjectMapper JSON = new ObjectMapper();

    /**
     * Élément à annoncer : avis de la cloche, ou message (lien vers les messages) ; urgent : priorité haute ; ttl
     * (EVO-138) : garde chez le service push plus courte que {@link #TTL} (début d'un quiz en direct), null sinon.
     */
    record Item(UUID id, String title, String body, String link, boolean message, boolean urgent, Duration ttl) {
        Item(UUID id, String title, String body, String link, boolean message, boolean urgent) {
            this(id, title, body, link, message, urgent, null);
        }
    }

    /**
     * Contenu chiffré pour l'appareil, lu par le service worker ; urgent n'est pas envoyé (en-tête Urgency). renotify
     * (EVO-135) : faux pour un envoi qui remplace en silence celui d'une même rafale (même tag).
     */
    record Payload(String title, String body, String link, String tag, boolean urgent, boolean renotify, Duration ttl) {
        Payload(String title, String body, String link, String tag, boolean urgent, boolean renotify) {
            this(title, body, link, tag, urgent, renotify, null);
        }

        Payload(String title, String body, String link, String tag, boolean urgent) {
            this(title, body, link, tag, urgent, true);
        }

        /** Garde chez le service push (en-tête TTL) : {@link #TTL}, ou plus court pour un envoi de courte durée. */
        Duration keep() {
            return ttl == null ? TTL : ttl;
        }
    }

    // --- EVO-135 : éléments sans avis, présence et regroupement -------------------------------------------------------

    /**
     * Élément de la file sans avis ni message de la messagerie (question sur le cours, message entre élèves d'une école,
     * « À traiter ») : titre, texte et lien posés à l'entrée dans la file ; priorité haute.
     */
    static Item direct(long queueId, String title, String body, String link) {
        return direct(queueId, null, title, body, link);
    }

    /**
     * Même élément d'après son genre (EVO-138) : un message d'un groupe ou entre élèves compte comme un message (rafale
     * « N nouveaux messages ») ; le début d'un quiz en direct n'est gardé que 30 minutes chez le service push.
     */
    static Item direct(long queueId, String kind, String title, String body, String link) {
        return new Item(UUID.nameUUIDFromBytes(("push-" + queueId).getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                title, body == null ? "" : body, link == null ? "/espace/notifications" : link,
                kind != null && MESSAGE_KINDS.contains(kind), true, ttl(kind));
    }

    /**
     * « À traiter » annoncé sur l'appareil : un compte, toute l'administration (admins) et/ou le principal d'une école
     * ({@code school}, EVO-138) ; jamais {@code exclude} (l'auteur de l'action).
     */
    record Todo(UUID recipient, boolean admins, UUID school, UUID exclude, String kind, String title, String body,
                String link) {
        Todo(UUID recipient, boolean admins, String kind, String title, String body, String link) {
            this(recipient, admins, null, null, kind, title, body, link);
        }
    }

    static final String SIGNUPS_LINK = "/espace/utilisateurs?onglet=demandes";

    /**
     * Événements d'un autre service qui ajoutent un « À traiter » sans créer d'avis (la cloche le compte en direct) :
     * demande d'inscription vérifiée et compte invité à valider (administration, EVO-016, EVO-134), demande de suivi reçue
     * par un professeur (EVO-023). Rien pour les autres.
     */
    static List<Todo> todo(String type, com.fasterxml.jackson.databind.JsonNode data) {
        if (type == null) return List.of();
        return switch (type) {
            case "identity.signup_verified" -> List.of(new Todo(null, true, "todo_signups",
                    "Nouvelle demande d’inscription à examiner",
                    "Ouvrez les demandes d’inscription pour la valider ou la refuser.", SIGNUPS_LINK));
            case "identity.invitation_review_requested" -> List.of(new Todo(null, true, "todo_signups",
                    "Nouveau compte invité à valider",
                    "Un compte invité attend votre décision dans les demandes d’inscription.", SIGNUPS_LINK));
            case "identity.teacher_request_created" -> {
                UUID teacher = data == null ? null : ExchangeRules.uuidOrNull(data.path("teacherId").asText(""));
                yield teacher == null ? List.of() : List.of(new Todo(teacher, false, "todo_teacher_requests",
                        "Nouvelle demande de suivi", "Un élève vous demande de l’accompagner : répondez depuis vos demandes.",
                        "/espace/demandes"));
            }
            default -> List.of();
        };
    }

    // --- EVO-138 : tout ce qui s'affiche dans l'appli -----------------------------------------------------------------

    /** Éléments de la file comptés comme des messages (rafale « N nouveaux messages ») : groupes et messages entre élèves. */
    static final Set<String> MESSAGE_KINDS = Set.of("group_message", "peer_message");
    /** Début d'un quiz en direct : gardé 30 minutes au plus (file et service push), la partie n'attend pas. */
    static final String LIVE_GAME = "game_live";
    static final Duration LIVE_TTL = Duration.ofMinutes(30);

    /**
     * Élément sans avis masqué par les réglages : son genre commence par une catégorie d'avis masquée (« game_live » et
     * « Jeux et défis », « path_recommended » et « Parcours ») ; jamais un « À traiter » (todo_…) ni un message.
     */
    static boolean muted(String kind, java.util.Collection<String> categories) {
        if (kind == null || categories == null || categories.isEmpty()) return false;
        int cut = kind.indexOf('_');
        return categories.contains(cut < 0 ? kind : kind.substring(0, cut));
    }

    /**
     * Annonces d'un événement d'un autre service sans avis (EVO-135, complétées par EVO-138) : celles de
     * {@link #todo(String, JsonNode)}, puis :
     * <ul>
     *   <li>{@code learning.contract_proposed} : proposition de l'équipe qui attend l'élève (pending_learner) ; proposition
     *   de l'élève qui attend son professeur référent, ou l'administration s'il n'en a pas (pending_teacher, hors contrat
     *   soumis par le système, qui a déjà son avis) ;</li>
     *   <li>{@code identity.school_request_created} : le principal de l'école (demande d'adhésion).</li>
     * </ul>
     * Séries d'exercices et séquences du Ciné-club proposées : avis depuis EVO-146 ({@link EventNotices}).
     * Jamais à l'auteur de l'action.
     */
    static List<Todo> todo(TrackingSync.Event event, NotificationFeed.Contacts contacts, String learnerName) {
        if (event == null || event.type() == null) return List.of();
        JsonNode data = event.data();
        UUID learner = event.learnerId();
        UUID actor = data == null ? null : NotificationFeed.actor(data);
        List<Todo> todos = switch (event.type()) {
            case "learning.contract_proposed" -> contractTodo(data, learner, contacts, learnerName);
            case "identity.school_request_created" -> {
                UUID school = data == null ? null : NotificationFeed.uuid(data.path("schoolId"));
                UUID member = data == null ? null : NotificationFeed.uuid(data.path("memberId"));
                yield school == null ? List.of() : List.of(new Todo(null, false, school, member, "todo_school_requests",
                        "teacher".equals(data.path("role").asText("")) ? "Un professeur demande à rejoindre votre école"
                                : "Un élève demande à rejoindre votre école",
                        "Ouvrez les demandes de l’école pour l’accepter ou la refuser.", "/espace/ecole?onglet=demandes"));
            }
            // EVO-146 : séries d'exercices et séquences du Ciné-club proposées ont désormais un avis (EventNotices),
            // envoyé sur l'appareil comme tout avis : plus d'annonce sans avis ici.
            default -> todo(event.type(), data);
        };
        if (actor == null || todos.isEmpty()) return todos;
        List<Todo> kept = new ArrayList<>();
        for (Todo todo : todos) {
            if (actor.equals(todo.recipient())) continue;
            kept.add(todo.exclude() == null && todo.recipient() == null
                    ? new Todo(null, todo.admins(), todo.school(), actor, todo.kind(), todo.title(), todo.body(), todo.link())
                    : todo);
        }
        return kept;
    }

    private static List<Todo> contractTodo(JsonNode data, UUID learner, NotificationFeed.Contacts contacts, String name) {
        if (data == null || learner == null) return List.of();
        String status = data.path("status").asText("");
        UUID proposer = NotificationFeed.uuid(data.path("proposerId"));
        if ("pending_learner".equals(status)) {
            if (learner.equals(proposer)) return List.of();
            return List.of(new Todo(learner, false, "todo_contracts", "Un contrat attend votre réponse",
                    "Ouvrez votre contrat pour accepter cette proposition ou en discuter.", "/espace/contrat"));
        }
        if (!"pending_teacher".equals(status) || "system".equals(data.path("proposedBy").asText(""))) return List.of();
        String who = name == null || name.isBlank() ? "votre élève" : ExchangeRules.truncate(name, 60);
        String title = "Contrat proposé par " + who;
        String body = "Acceptez-le, refusez-le ou proposez d’autres conditions.";
        UUID teacher = contacts == null ? null : contacts.teacherId();
        if (teacher != null) {
            return teacher.equals(proposer) ? List.of() : List.of(new Todo(teacher, false, "todo_contracts", title, body,
                    "/espace/contrats"));
        }
        return List.of(new Todo(null, true, null, proposer, "todo_contracts", title, body, "/espace/contrats"));
    }

    /**
     * « À traiter » suivis par compte (EVO-138) : comptés comme la cloche (mêmes sources, mêmes droits), relevés à chaque
     * lecture de la cloche et, hors connexion, par Suivi ({@link AttentionWatch}) ; chaque hausse est annoncée une fois.
     * Les autres « À traiter » ont leur propre annonce : messages, questions et réponses, messages entre élèves (file
     * remplie par la base), contrats, inscriptions et demandes de suivi (événements), invitations d'école (avis).
     */
    static final List<String> WATCHED = List.of("corrections", "certification_grading", "reports", "tests", "feedback",
            "feedback_low", "deletions", "minors", "identity_checks", "language_certificates", "teacher_applications",
            "word_reports");

    /**
     * Comptes suivis d'un compte d'après les réponses des sources : null = source non interrogée pour lui (pas le droit)
     * ou indisponible ; un champ absent (droit manquant, service antérieur) ou illisible est laissé de côté. corrections
     * (Évaluations : copies, missions, oral, certification), accounts (Identités, administration seulement : suppressions,
     * mineurs, pièces d'identité, certificats de langue, demandes « Devenir professeur »), comptes du Suivi.
     */
    static Map<String, Integer> watched(JsonNode corrections, JsonNode accounts, Integer reports, Integer tests,
                                        Integer feedback, Integer feedbackLow) {
        return watched(corrections, accounts, reports, tests, feedback, feedbackLow, null);
    }

    /** Mêmes comptes, avec les mots signalés à relire (EVO-160, Apprentissage : {@code wordReports}), null sans le droit. */
    static Map<String, Integer> watched(JsonNode corrections, JsonNode accounts, Integer reports, Integer tests,
                                        Integer feedback, Integer feedbackLow, Integer wordReports) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        if (wordReports != null) put(counts, "word_reports", wordReports);
        if (corrections != null) {
            int copies = AttentionClient.count(corrections, "copies");
            int missions = AttentionClient.count(corrections, "missions");
            int oral = AttentionClient.count(corrections, "oral");
            if (copies >= 0 && missions >= 0 && oral >= 0) counts.put("corrections", copies + missions + oral);
            if (corrections.has("certification")) {
                put(counts, "certification_grading", AttentionClient.count(corrections, "certification"));
            }
        }
        if (accounts != null && accounts.isObject() && !accounts.isEmpty()) {
            if (accounts.has("deletionsWaiting")) put(counts, "deletions", AttentionClient.count(accounts, "deletionsWaiting"));
            if (accounts.has("minorsDue")) put(counts, "minors", AttentionClient.count(accounts, "minorsDue"));
            if (accounts.has("identityChecks")) put(counts, "identity_checks", AttentionClient.count(accounts, "identityChecks"));
            if (accounts.has("languageCertificates")) {
                put(counts, "language_certificates", AttentionClient.count(accounts, "languageCertificates"));
            }
            if (accounts.has("teacherApplications")) {
                put(counts, "teacher_applications", AttentionClient.count(accounts, "teacherApplications"));
            }
        }
        if (reports != null) put(counts, "reports", reports);
        if (tests != null) put(counts, "tests", tests);
        if (feedback != null) put(counts, "feedback", feedback);
        if (feedbackLow != null) put(counts, "feedback_low", feedbackLow);
        return counts;
    }

    private static void put(Map<String, Integer> counts, String watched, int count) {
        if (count >= 0) counts.put(watched, count);
    }

    /**
     * Mots signalés à relire d'après la réponse d'Apprentissage (EVO-160) : null si elle manque, si le champ est absent
     * (pas le droit « Quiz LinguaKlar », service antérieur) ou illisible.
     */
    static Integer wordReports(JsonNode learning) {
        if (learning == null || !learning.has("wordReports")) return null;
        int count = AttentionClient.count(learning, "wordReports");
        return count < 0 ? null : count;
    }

    /**
     * Nouveaux éléments par genre : hausse depuis le dernier compte connu. Rien au tout premier relevé du compte
     * ({@code previous} null) ni pour un genre qu'il ne voyait pas encore (droit tout juste reçu) : ce qui attendait déjà
     * n'est pas annoncé. Une baisse (éléments traités) devient le nouveau point de départ.
     */
    static Map<String, Integer> added(Map<String, Integer> previous, Map<String, Integer> current) {
        Map<String, Integer> added = new LinkedHashMap<>();
        if (previous == null || current == null) return added;
        for (Map.Entry<String, Integer> entry : current.entrySet()) {
            Integer before = previous.get(entry.getKey());
            if (before != null && entry.getValue() != null && entry.getValue() > before) {
                added.put(entry.getKey(), entry.getValue() - before);
            }
        }
        return added;
    }

    /** Annonce de {@code count} nouveaux éléments d'un « À traiter » suivi (genre de la file : todo_<genre>), ou null. */
    static Todo attention(UUID recipient, String kind, int count) {
        if (recipient == null || count <= 0 || kind == null) return null;
        boolean one = count == 1;
        // Genre de la file écrit en entier (EVO-146 : relevé par infra/ci/check-notifications.mjs), puis titre, texte, lien.
        String[] text = switch (kind) {
            case "corrections" -> new String[] {"todo_corrections", one ? "Nouvelle remise à corriger"
                    : count + " nouvelles remises à corriger",
                    "Copies, missions ou répétitions orales : ouvrez vos corrections.", "/espace/corrections"};
            case "certification_grading" -> new String[] {"todo_certification_grading", one
                    ? "Copie d’examen de passage à corriger" : count + " copies d’examen de passage à corriger",
                    "Vous en êtes le correcteur indépendant : ouvrez les corrections.", "/espace/corrections?onglet=certification"};
            case "reports" -> new String[] {"todo_reports", one ? "Nouveau signalement à traiter"
                    : count + " nouveaux signalements à traiter",
                    "Ouvrez les signalements pour les prendre en charge.", "/espace/signalements"};
            case "tests" -> new String[] {"todo_tests", one ? "Nouveau retour de test à lire"
                    : count + " nouveaux retours de test à lire",
                    "Retours des testeurs ou avis sur les modules : ouvrez la recette.", "/espace/tests?onglet=retours"};
            case "feedback" -> new String[] {"todo_feedback", one ? "Nouvel avis à traiter" : count + " nouveaux avis à traiter",
                    "Ouvrez la boîte de réception des avis pour répondre.", FeedbackRules.BOX_LINK};
            case "feedback_low" -> new String[] {"todo_feedback_low", one ? "Contenu mal noté à revoir"
                    : count + " contenus mal notés à revoir",
                    "Sa note moyenne passe sous le seuil d’alerte : ouvrez « Contenus à revoir ».", "/espace/avis?onglet=contenus"};
            case "deletions" -> new String[] {"todo_deletions", one ? "Suppression de compte en attente"
                    : count + " suppressions de compte en attente",
                    "Des élèves sont à confier, ou la suppression doit être reprise.", "/espace/utilisateurs?onglet=suppressions"};
            case "minors" -> new String[] {"todo_minors", one ? "Élève de moins de 15 ans sans suiveur"
                    : count + " élèves de moins de 15 ans sans suiveur",
                    "Sans suiveur accepté, le compte sera supprimé dans moins de 7 jours.", "/espace/utilisateurs?onglet=mineurs"};
            case "identity_checks" -> new String[] {"todo_identity_checks", one ? "Pièce d’identité à vérifier"
                    : count + " pièces d’identité à vérifier",
                    "Un suiveur attend la vérification de sa pièce d’identité.", "/espace/utilisateurs?onglet=identites"};
            case "language_certificates" -> new String[] {"todo_language_certificates", one ? "Certificat de langue à vérifier"
                    : count + " certificats de langue à vérifier",
                    "Un professeur attend la vérification de son certificat.", "/espace/utilisateurs?onglet=certificats"};
            case "teacher_applications" -> new String[] {"todo_teacher_applications", one
                    ? "Nouvelle demande pour devenir professeur" : count + " nouvelles demandes pour devenir professeur",
                    "Ouvrez les demandes pour l’accepter ou la refuser.", "/espace/utilisateurs?onglet=demandes"};
            case "word_reports" -> new String[] {"todo_word_reports", one ? "Nouveau mot signalé à relire"
                    : count + " nouveaux mots signalés à relire",
                    "Des élèves pensent que ce mot existe : ouvrez le lexique LinguaKlar.",
                    NotificationResource.WORD_REPORTS_LINK};
            default -> null;
        };
        return text == null ? null : new Todo(recipient, false, text[0], text[1], text[2], text[3]);
    }

    // --- EVO-135 : présence et regroupement ---------------------------------------------------------------------------

    /**
     * Compte « connecté » : LinguaKlar ouvert (battement de moins de 150 s) et utilisé depuis moins de 2 minutes
     * (activité dans l'appli, battement « active »). La cloche suffit alors : rien ne part sur ses appareils.
     */
    static final Duration ACTIVE_WINDOW = Duration.ofMinutes(2);
    static final Duration ONLINE_WINDOW = Duration.ofSeconds(PresenceResource.EXPIRY_SECONDS);
    /**
     * Rafale : des envois rapprochés de moins de 2 minutes pour un même compte ne font qu'une notification sur
     * l'appareil (même tag, remplacée en silence), qui les résume.
     */
    static final Duration GROUP_WINDOW = Duration.ofMinutes(2);

    /** Rafale en cours d'un compte : début, dernier envoi, nombre d'éléments annoncés et derniers titres. */
    record Burst(java.time.OffsetDateTime startedAt, java.time.OffsetDateTime lastSentAt, int items, List<String> titles) {}

    /** Envoi d'un passage pour un compte et rafale à garder. */
    record Grouped(Payload payload, Burst burst) {}

    /** Le compte utilise LinguaKlar en ce moment (voir {@link #ACTIVE_WINDOW}). */
    static boolean connected(boolean online, java.time.OffsetDateTime seenAt, java.time.OffsetDateTime activeAt,
                             java.time.OffsetDateTime now) {
        return online && seenAt != null && !seenAt.isBefore(now.minus(ONLINE_WINDOW))
                && activeAt != null && !activeAt.isBefore(now.minus(ACTIVE_WINDOW));
    }

    /**
     * Envoi des éléments d'un passage, dans la rafale du compte (null : aucune) : un élément seul garde son titre, son
     * texte et son lien ; une rafale résume tout ce qu'elle a annoncé (« N nouvelles notifications », derniers titres,
     * liste des avis ou des messages) et remplace la notification précédente sans sonner de nouveau. null s'il n'y a
     * rien à envoyer.
     */
    static Grouped group(List<Item> items, Burst previous, java.time.OffsetDateTime now) {
        if (items == null || items.isEmpty()) return null;
        boolean continuing = previous != null && previous.lastSentAt() != null
                && previous.lastSentAt().isAfter(now.minus(GROUP_WINDOW));
        java.time.OffsetDateTime started = continuing ? previous.startedAt() : now;
        int total = (continuing ? previous.items() : 0) + items.size();
        List<String> titles = new ArrayList<>(continuing ? previous.titles() : List.of());
        for (Item item : items) titles.add(item.title());
        titles = new ArrayList<>(titles.subList(Math.max(0, titles.size() - SUMMARY_TITLES), titles.size()));
        String tag = "lc-burst-" + started.toEpochSecond();
        boolean urgent = items.stream().anyMatch(Item::urgent);
        Duration ttl = ttl(items);
        Payload payload;
        if (total == 1) {
            Item item = items.get(0);
            payload = new Payload(item.title(), item.body() == null ? "" : item.body(),
                    item.link() == null ? "/espace/notifications" : item.link(), tag, urgent, true, ttl);
        } else {
            boolean messages = !continuing && items.stream().allMatch(Item::message);
            List<String> shown = new ArrayList<>(titles).reversed();
            int others = total - shown.size();
            String body = String.join(" · ", shown) + (others > 0 ? " · et " + others + (others > 1 ? " autres" : " autre") : "");
            // EVO-138 : des messages d'un même groupe ouvrent ce groupe ; de fils différents, la messagerie.
            String link = sameLink(items, continuing, messages ? "/espace/messages" : "/espace/notifications");
            payload = new Payload(messages ? total + " nouveaux messages" : total + " nouvelles notifications",
                    ExchangeRules.truncate(body, 240), link, tag, urgent, !continuing, ttl);
        }
        return new Grouped(payload, new Burst(started, now, total, List.copyOf(titles)));
    }

    /** Lien commun aux éléments d'une première rafale (le bon écran), sinon {@code fallback}. */
    private static String sameLink(List<Item> items, boolean continuing, String fallback) {
        String first = items.get(0).link();
        if (continuing || first == null || items.stream().anyMatch(item -> !first.equals(item.link()))) {
            return fallback;
        }
        return first;
    }

    /** Garde la plus longue des éléments envoyés (null : {@link #TTL}) : courte seulement si tous le sont. */
    private static Duration ttl(List<Item> items) {
        Duration longest = null;
        for (Item item : items) {
            if (item.ttl() == null) return null;
            if (longest == null || item.ttl().compareTo(longest) > 0) longest = item.ttl();
        }
        return longest;
    }

    private PushRules() {
    }

    /**
     * EVO-146 : avis dont le texte cite un texte privé (motif d'un refus, réponse ou message de clôture de l'équipe) :
     * sur l'appareil (écran verrouillé, appareil partagé), une phrase générale à la place ; l'avis de l'appli garde son
     * texte. Voir docs/NOTIFICATIONS.md, colonne « Texte poussé ».
     */
    static final Map<String, String> PRIVATE_BODIES = Map.of(
            "teacher_certificate_refused", "Ouvrez LinguaKlar pour lire le motif et envoyer un autre certificat.",
            "teacher_application_refused", "Ouvrez LinguaKlar pour lire le motif.",
            "report_answered", "Ouvrez LinguaKlar pour lire la réponse de l’équipe.",
            "report_resolved", "Ouvrez LinguaKlar pour lire le message de l’équipe.",
            "feedback_answered", "Ouvrez LinguaKlar pour lire la réponse de l’équipe.",
            "feedback_handled", "Ouvrez LinguaKlar pour lire ce que l’équipe a fait.",
            "game_word_refused", "Ouvrez LinguaKlar pour lire la réponse de l’équipe.");

    /** Avis de la cloche : priorité haute, sauf pour les rappels (catégorie « reminder ») ; texte privé remplacé. */
    static Item notification(UUID id, String kind, String title, String body, String link) {
        boolean reminder = kind != null && kind.startsWith("reminder");
        String pushed = kind == null ? body : PRIVATE_BODIES.getOrDefault(kind, body);
        return new Item(id, title, pushed, link, false, !reminder, ttl(kind));
    }

    /**
     * Garde courte d'un élément de la file (EVO-138, EVO-140/141) : début d'un quiz en direct et invitation à un quiz
     * LinguaKlar, 30 minutes ; invitation à une partie rapide, 3 minutes ; null (12 heures) sinon.
     */
    static Duration ttl(String kind) {
        if (LIVE_GAME.equals(kind) || LiveInviteRules.KIND_LEVEL.equals(kind)) return LIVE_TTL;
        if (LiveInviteRules.KIND_MATCH_PUSH.equals(kind)) return LiveInviteRules.MATCH_PUSH_TTL;
        // EVO-154 : défi en direct, sans objet après les 2 minutes laissées pour accepter.
        if (LiveInviteRules.KIND_DUEL_INVITE.equals(kind)) return LiveInviteRules.DUEL_WINDOW;
        return null;
    }

    /**
     * Message non lu : « Nouveau message de … » sans son texte (écran verrouillé, appareil partagé). {@code toLearner} :
     * l'élève reçoit le message de son équipe ou d'un proche ; sinon un professeur, un correcteur, l'administration ou
     * un proche reçoit le message d'un élève.
     */
    static Item message(UUID id, String channel, boolean toLearner, String authorName) {
        return message(id, channel, toLearner, authorName, MESSAGES_LINK);
    }

    static final String MESSAGES_LINK = "/espace/messages";

    /**
     * Lien d'un fil (EVO-145) : la conversation elle-même dans « Messages », onglet « Personnes »
     * ({@code ?fil=<titulaire>/<canal>}, ou {@code <élève>/follower/<suiveur>}).
     */
    static String threadLink(UUID learnerId, String channel, UUID followerId) {
        if (learnerId == null || channel == null) return MESSAGES_LINK;
        String key = ExchangeRules.FOLLOWER.equals(channel)
                ? followerId == null ? null : learnerId + "/follower/" + followerId
                : learnerId + "/" + channel;
        return key == null ? MESSAGES_LINK : MESSAGES_LINK + "?fil=" + key;
    }

    /** Message non lu, ouvert sur son fil ({@link #threadLink}). */
    static Item message(UUID id, String channel, boolean toLearner, String authorName, String link) {
        String who;
        if (toLearner && ExchangeRules.TEAM.equals(channel)) {
            who = "l’équipe LinguaKlar";
        } else if (authorName != null && !authorName.isBlank()) {
            who = authorName;
        } else if (!toLearner) {
            who = "un élève";
        } else {
            who = switch (channel) {
                case "reviewer" -> "votre correcteur";
                case "follower" -> "un proche";
                default -> "votre professeur";
            };
        }
        return new Item(id, ExchangeRules.truncate("Nouveau message " + ExchangeRules.of(who), 120),
                "Ouvrez vos messages pour le lire et répondre.", link == null ? MESSAGES_LINK : link, true, true);
    }

    /** Un envoi pour les éléments d'un compte (ordre d'arrivée) ; null s'il n'y en a aucun. */
    static Payload payload(List<Item> items) {
        if (items == null || items.isEmpty()) return null;
        if (items.size() == 1) {
            Item item = items.get(0);
            return new Payload(item.title(), item.body() == null ? "" : item.body(),
                    item.link() == null ? "/espace/notifications" : item.link(), "lc-" + item.id(), item.urgent());
        }
        boolean messages = items.stream().allMatch(Item::message);
        String title = messages ? items.size() + " nouveaux messages" : items.size() + " nouvelles notifications";
        List<String> titles = new ArrayList<>();
        for (Item item : items.subList(Math.max(0, items.size() - SUMMARY_TITLES), items.size()).reversed()) {
            titles.add(item.title());
        }
        int others = items.size() - titles.size();
        String body = String.join(" · ", titles) + (others > 0 ? " · et " + others + (others > 1 ? " autres" : " autre") : "");
        return new Payload(title, ExchangeRules.truncate(body, 240), messages ? "/espace/messages" : "/espace/notifications",
                "lc-summary", items.stream().anyMatch(Item::urgent));
    }

    static byte[] json(Payload payload) {
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("title", payload.title());
        fields.put("body", payload.body());
        fields.put("link", payload.link());
        fields.put("tag", payload.tag());
        // EVO-135 : remplacement silencieux d'une notification de la même rafale (absent : le service worker sonne).
        if (!payload.renotify()) fields.put("renotify", false);
        try {
            return JSON.writeValueAsBytes(fields);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Contenu push illisible", error);
        }
    }
}
