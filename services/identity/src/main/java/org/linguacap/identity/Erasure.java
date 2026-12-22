package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.ServiceClient;
import org.linguacap.identity.AdminUserResource.AdminDeletion;

/**
 * Suppression orchestrée d'un compte (EVO-049, §5.4). Identités, seul service qui détient la clé d'administration
 * Supabase, appelle les routes internes d'effacement idempotentes des autres services
 * ({@code POST /v1/internal/<service>/erasure { userId, role } → { counts }}), efface dans Storage les seuls chemins
 * listés par Médias (aucune suppression par préfixe), confirme à Médias (409 : un dépôt a été ouvert après la liste,
 * l'étape est relancée), supprime l'utilisateur Supabase Auth puis anonymise ses propres tables. Chaque étape est rejouable : une exécution
 * en échec reprend au passage quotidien suivant, sans erreur ni doublon. Les étapes et erreurs enregistrées ne
 * contiennent que des nombres et des noms d'étape.
 */
@ApplicationScoped
class Erasure {
    private static final Logger LOG = Logger.getLogger(Erasure.class);
    /** Services appelés pour effacer, dans cet ordre (Médias ensuite, avec Storage). */
    static final List<String> SERVICES = List.of("tracking", "assessments", "learning");
    static final String PRODUCTIONS = "linguacap-productions";
    /**
     * Espaces où Identités accepte d'effacer les objets listés par Médias (pièces d'identité des suiveurs : EVO-102 ;
     * pièces jointes de la messagerie : EVO-129).
     */
    static final Set<String> BUCKETS = Set.of(PRODUCTIONS, "linguacap-avatars", "linguacap-resources",
            IdentityDocuments.BUCKET, "linguacap-message-files");
    /** Passages liste → effacement → confirmation de l'étape Médias avant de la reporter au traitement suivant. */
    static final int MEDIA_ROUNDS = 3;
    private static final Pattern OBJECT_PATH = Pattern.compile("(?!/)(?!.*\\.\\.)(?!.*//)[A-Za-z0-9._/-]{1,512}");

    enum Outcome { DONE, WAITING, FAILED, SKIPPED }

    /** Objet Storage à effacer, tel que listé par Médias. */
    record StoredObject(String bucket, String path) {}

    /** Registre de l'exécution (base d'Identités). */
    interface Ledger {
        DeletionStore.Claim claim(UUID deletionId);
        void step(UUID deletionId, String step, Map<String, Object> report);
        void waiting(UUID deletionId, Map<String, Object> blocked);
        void failed(UUID deletionId, String error);
        void done(UUID deletionId);
    }

    /** Actions de l'exécution, chacune rejouable. */
    interface Ports {
        Map<String, Object> blocker(UUID userId, String role);
        Map<String, Object> eraseService(String service, UUID userId, String role, UUID actorId);
        /** Médias ferme les lignes du compte et liste ses objets Storage. */
        List<StoredObject> eraseMedia(UUID userId, String role, UUID actorId);
        int deleteObjects(String bucket, List<String> paths);
        /** Médias supprime ses lignes : comptes rendus, ou null (409) si un dépôt a été ouvert après la liste. */
        Map<String, Object> confirmMedia(UUID userId, UUID actorId);
        void deleteAuthUser(UUID userId);
        Map<String, Object> anonymize(UUID userId, UUID actorId);
        void mailDone(UUID userId, String email);
    }

    /** Échec d'une étape, décrit sans donnée personnelle. */
    static final class StepFailure extends RuntimeException {
        StepFailure(String message) {
            super(message, null, false, false);
        }
    }

    /** Moteur de l'exécution, sans dépendance au conteneur : testé unitairement (ErasureTest). */
    static final class Engine {
        private final Ledger ledger;
        private final Ports ports;

        Engine(Ledger ledger, Ports ports) {
            this.ledger = ledger;
            this.ports = ports;
        }

        Outcome run(UUID deletionId) {
            DeletionStore.Claim claim = ledger.claim(deletionId);
            if (claim == null) return Outcome.SKIPPED;
            String step = "check";
            // Un compte qui n'a jamais été ouvert (inscription refusée ou retirée) n'a de données nulle part ailleurs.
            boolean neverOpened = "pending".equals(claim.accountStatus());
            try {
                Map<String, Object> blocked = ports.blocker(claim.userId(), claim.role());
                if (blocked != null) {
                    ledger.waiting(deletionId, blocked);
                    return Outcome.WAITING;
                }
                for (String service : SERVICES) {
                    step = service;
                    ledger.step(deletionId, service, neverOpened ? Map.of("skipped", "never_opened")
                            : ports.eraseService(service, claim.userId(), claim.role(), claim.requestedBy()));
                }
                step = "media";
                ledger.step(deletionId, "media", neverOpened ? Map.of("skipped", "never_opened") : eraseFiles(claim));
                step = "auth";
                ports.deleteAuthUser(claim.userId());
                ledger.step(deletionId, "auth", Map.of("deleted", true));
                step = "identity";
                ledger.step(deletionId, "identity", ports.anonymize(claim.userId(), claim.requestedBy()));
                ledger.done(deletionId);
            } catch (RuntimeException error) {
                ledger.failed(deletionId, describe(step, error));
                return Outcome.FAILED;
            }
            if (!neverOpened && claim.email() != null) {
                try {
                    ports.mailDone(claim.userId(), claim.email());
                } catch (RuntimeException error) {
                    LOG.warnf("Deletion mail not sent (%s)", error.getClass().getSimpleName());
                }
            }
            return Outcome.DONE;
        }

        /**
         * Médias ferme les lignes du compte et liste ses objets ; Identités efface exactement ces chemins puis
         * confirme à Médias, qui supprime ses lignes. Un 409 à la confirmation (dépôt ouvert après la liste) relance
         * la liste ; après {@link #MEDIA_ROUNDS} passages, l'étape échoue et reprend au traitement suivant.
         */
        private Map<String, Object> eraseFiles(DeletionStore.Claim claim) {
            int deleted = 0;
            for (int round = 1; round <= MEDIA_ROUNDS; round++) {
                List<StoredObject> listed = ports.eraseMedia(claim.userId(), claim.role(), claim.requestedBy());
                Map<String, Set<String>> byBucket = new TreeMap<>();
                for (StoredObject object : listed) {
                    checkObject(object, claim.userId());
                    byBucket.computeIfAbsent(object.bucket(), bucket -> new LinkedHashSet<>()).add(object.path());
                }
                for (var entry : byBucket.entrySet()) {
                    deleted += ports.deleteObjects(entry.getKey(), new ArrayList<>(entry.getValue()));
                }
                Map<String, Object> confirmed = ports.confirmMedia(claim.userId(), claim.requestedBy());
                if (confirmed != null) {
                    Map<String, Object> report = new LinkedHashMap<>();
                    report.put("objects", listed.size());
                    report.put("deleted", deleted);
                    report.put("rounds", round);
                    report.put("rows", confirmed);
                    return report;
                }
            }
            throw new StepFailure("HTTP 409");
        }
    }

    /**
     * Objet que la clé d'administration peut effacer : espace connu, chemin sans remontée ni double barre, et, dans
     * l'espace des productions, sous le dossier de la personne.
     */
    static void checkObject(StoredObject object, UUID userId) {
        if (object == null || object.bucket() == null || !BUCKETS.contains(object.bucket())
                || object.path() == null || !OBJECT_PATH.matcher(object.path()).matches()
                || PRODUCTIONS.equals(object.bucket()) && !object.path().startsWith(userId + "/")) {
            throw new StepFailure("chemin de fichier refusé");
        }
    }

    /** Message d'échec enregistré : étape et statut seulement. */
    static String describe(String step, RuntimeException error) {
        String detail;
        if (error instanceof StepFailure failure) {
            detail = failure.getMessage();
        } else if (error instanceof WebApplicationException web) {
            detail = "HTTP " + web.getResponse().getStatus();
        } else {
            detail = error.getClass().getSimpleName();
        }
        return "Étape « " + step + " » : " + detail + ".";
    }

    @Inject DeletionStore store;
    @Inject ServiceClient services;
    @Inject SupabaseInvites supabase;
    @Inject Mailer mailer;
    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.services.tracking") String trackingUrl;
    @ConfigProperty(name = "lingua.services.assessment") String assessmentUrl;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;
    @ConfigProperty(name = "lingua.services.media") String mediaUrl;

    /** Exécute une demande échue (si elle peut l'être) ; jamais d'exception : l'état est enregistré. */
    Outcome run(UUID deletionId) {
        try {
            Outcome outcome = new Engine(ledger(), ports()).run(deletionId);
            if (outcome != Outcome.SKIPPED) LOG.infof("Account deletion %s: %s", deletionId, outcome);
            return outcome;
        } catch (RuntimeException error) {
            // Registre indisponible (base) : la demande reste à reprendre au passage suivant.
            LOG.warnf("Account deletion %s interrupted (%s)", deletionId, error.getClass().getSimpleName());
            return Outcome.FAILED;
        }
    }

    /** Demande du titulaire : 14 jours de grâce, courriel « suppression programmée ». */
    DeletionStore.Scheduled scheduleBySelf(Account caller, String confirmEmail, String requestId) {
        AccountRules.checkSelfDeletion(caller, confirmEmail);
        DeletionStore.Scheduled scheduled = store.requestBySelf(caller.id(), requestId);
        if (scheduled.created()) mailScheduled(scheduled);
        return scheduled;
    }

    /** Demande de l'administration : « grace » (courriel au titulaire) ou « now » (exécutée aussitôt). */
    AdminDeletion scheduleByAdmin(Account admin, UUID targetId, String when, String reason, String requestId) {
        DeletionStore.Scheduled scheduled = store.requestByAdmin(admin.id(), targetId, when, reason, requestId);
        if (scheduled.created() && !scheduled.run()) mailScheduled(scheduled);
        if (scheduled.run()) run(scheduled.id());
        return store.view(scheduled.id());
    }

    private void mailScheduled(DeletionStore.Scheduled scheduled) {
        mailer.send(Mailer.Kind.DELETION_SCHEDULED, scheduled.userId(), scheduled.email(),
                Map.of("scheduledFor", Mailer.frenchDate(scheduled.scheduledFor()),
                        "requestedBy", scheduled.requestedBy()), true);
    }

    private Ledger ledger() {
        return new Ledger() {
            @Override public DeletionStore.Claim claim(UUID deletionId) { return store.claim(deletionId); }
            @Override public void step(UUID deletionId, String step, Map<String, Object> report) {
                store.step(deletionId, step, report);
            }
            @Override public void waiting(UUID deletionId, Map<String, Object> blocked) {
                store.waiting(deletionId, blocked);
            }
            @Override public void failed(UUID deletionId, String error) { store.failed(deletionId, error); }
            @Override public void done(UUID deletionId) { store.done(deletionId); }
        };
    }

    private Ports ports() {
        return new Ports() {
            @Override public Map<String, Object> blocker(UUID userId, String role) { return store.blocker(userId, role); }

            @Override public Map<String, Object> eraseService(String service, UUID userId, String role, UUID actorId) {
                JsonNode body = post(baseOf(service), "/v1/internal/" + service + "/erasure", userId, role, actorId);
                return report(body.path("counts"));
            }

            @Override public List<StoredObject> eraseMedia(UUID userId, String role, UUID actorId) {
                JsonNode body = post(mediaUrl, "/v1/internal/media/erasure", userId, role, actorId);
                JsonNode objects = body.path("objects");
                if (!objects.isMissingNode() && !objects.isArray()) throw new StepFailure("réponse de Médias illisible");
                List<StoredObject> list = new ArrayList<>();
                for (JsonNode object : objects) {
                    list.add(new StoredObject(object.path("bucket").asText(null), object.path("path").asText(null)));
                }
                return list;
            }

            @Override public int deleteObjects(String bucket, List<String> paths) {
                return supabase.deleteObjects(bucket, paths);
            }

            @Override public Map<String, Object> confirmMedia(UUID userId, UUID actorId) {
                ServiceClient.Result result = services.exchange(mediaUrl, "/v1/internal/media/erasure/confirm", "POST",
                        actorId, Map.of("userId", userId.toString()), "", "", false, "");
                if (result.status() == 409) return null;
                return report(check(result).path("counts"));
            }

            @Override public void deleteAuthUser(UUID userId) { supabase.deleteUser(userId); }

            @Override public Map<String, Object> anonymize(UUID userId, UUID actorId) {
                return store.anonymize(userId, actorId, "");
            }

            @Override public void mailDone(UUID userId, String email) {
                mailer.send(Mailer.Kind.DELETION_DONE, userId, email, Map.of(), false);
            }
        };
    }

    private String baseOf(String service) {
        return switch (service) {
            case "tracking" -> trackingUrl;
            case "assessments" -> assessmentUrl;
            case "learning" -> learningUrl;
            default -> throw new IllegalArgumentException(service);
        };
    }

    /** Appel interne d'effacement { userId, role } : 200 ou 201 attendu, sinon échec de l'étape (statut seul). */
    private JsonNode post(String base, String path, UUID userId, String role, UUID actorId) {
        return check(services.exchange(base, path, "POST", actorId,
                Map.of("userId", userId.toString(), "role", role), "", "", false, ""));
    }

    private JsonNode check(ServiceClient.Result result) {
        if (result.status() != 200 && result.status() != 201) {
            throw new StepFailure("HTTP " + result.status());
        }
        return result.body() == null ? json.nullNode() : result.body();
    }

    /** Compte rendu d'un service : nombres seulement (table → lignes), le reste est ignoré. */
    static Map<String, Object> report(JsonNode counts) {
        Map<String, Object> report = new LinkedHashMap<>();
        if (counts != null && counts.isObject()) {
            counts.fields().forEachRemaining(entry -> {
                if (entry.getValue().isNumber() && entry.getKey().matches("[A-Za-z0-9_.]{1,80}")) {
                    report.put(entry.getKey(), entry.getValue().numberValue());
                }
            });
        }
        return report;
    }
}
