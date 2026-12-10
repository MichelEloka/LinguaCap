package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.common.HttpError;

/**
 * Moteur de la suppression orchestrée (§5.4), avec un registre et des services simulés : exécution complète,
 * exécution rejouée sans erreur ni doublon, professeur avec élèves et dernier administrateur en attente, échec
 * repris au passage suivant, dépôt ouvert après la liste de Médias (409 : liste relancée), chemins de fichiers
 * refusés, compte jamais ouvert. Seuls les chemins listés par Médias sont effacés.
 */
class ErasureTest {
    private static final UUID ADMIN = UUID.fromString("00000000-0000-4000-8000-0000000000ad");

    /** Base et services simulés : chaque étape est rejouable comme les vraies routes internes. */
    static final class World implements Erasure.Ledger, Erasure.Ports {
        final UUID deletionId = UUID.randomUUID();
        final UUID userId = UUID.randomUUID();
        String role = "learner";
        String accountStatus = "active";
        String email = "lea@example.org";
        UUID requestedBy;
        String status = "scheduled";
        boolean profileErased;
        boolean authUser = true;
        int learners;
        boolean lastAdmin;
        final Map<String, Integer> serviceRows = new HashMap<>(Map.of("tracking", 4, "assessments", 2, "learning", 7));
        final Map<String, Set<String>> storage = new HashMap<>();
        /** Lignes de Médias (fermées par erasure, supprimées par confirm). */
        final List<Erasure.StoredObject> mediaListing = new ArrayList<>();
        boolean mediaConfirmed;
        /** Confirmations refusées (409) : un dépôt ouvert après la liste ajoute un objet à la liste suivante. */
        int reopened;
        int mediaRounds;
        final Map<String, Map<String, Object>> steps = new LinkedHashMap<>();
        Map<String, Object> blocked;
        String lastError;
        final List<String> events = new ArrayList<>();
        final List<String> calls = new ArrayList<>();
        int mails;
        RuntimeException failAuthOnce;

        World() {
            requestedBy = userId;
            storage.put(Erasure.PRODUCTIONS, new LinkedHashSet<>(Set.of(
                    userId + "/attempt-1/a.webm", userId + "/attempt-2/b.webm", "autre/attempt-3/c.webm")));
            storage.put("linguacap-avatars", new LinkedHashSet<>(Set.of(userId + "/photo.webp")));
            mediaListing.add(new Erasure.StoredObject(Erasure.PRODUCTIONS, userId + "/attempt-1/a.webm"));
            mediaListing.add(new Erasure.StoredObject("linguacap-avatars", userId + "/photo.webp"));
        }

        @Override public DeletionStore.Claim claim(UUID id) {
            if (!Set.of("scheduled", "waiting", "failed").contains(status)) return null;
            status = "processing";
            return new DeletionStore.Claim(id, userId, requestedBy, role, accountStatus, email);
        }

        @Override public void step(UUID id, String step, Map<String, Object> report) { steps.put(step, report); }

        @Override public void waiting(UUID id, Map<String, Object> blocked) {
            status = "waiting";
            this.blocked = blocked;
        }

        @Override public void failed(UUID id, String error) {
            status = "failed";
            lastError = error;
        }

        @Override public void done(UUID id) {
            status = "done";
            lastError = null;
            blocked = null;
        }

        @Override public Map<String, Object> blocker(UUID id, String role) {
            if ("teacher".equals(role) && learners > 0) return Map.of("learners", learners);
            if ("admin".equals(role) && lastAdmin) return Map.of("reason", "last_admin");
            return null;
        }

        @Override public Map<String, Object> eraseService(String service, UUID id, String role, UUID actorId) {
            calls.add(service);
            int rows = serviceRows.put(service, 0);
            return Map.of("rows", rows);
        }

        @Override public List<Erasure.StoredObject> eraseMedia(UUID id, String role, UUID actorId) {
            calls.add("media");
            mediaRounds++;
            // Médias liste ses objets tant qu'il n'a pas supprimé ses lignes (confirmation) : la liste se rejoue.
            return mediaConfirmed ? List.of() : List.copyOf(mediaListing);
        }

        @Override public int deleteObjects(String bucket, List<String> paths) {
            int deleted = 0;
            for (String path : paths) if (storage.getOrDefault(bucket, new LinkedHashSet<>()).remove(path)) deleted++;
            return deleted;
        }

        @Override public Map<String, Object> confirmMedia(UUID id, UUID actorId) {
            if (reopened > 0) {
                reopened--;
                String late = userId + "/attempt-" + (9 - reopened) + "/late.webm";
                storage.get(Erasure.PRODUCTIONS).add(late);
                mediaListing.add(new Erasure.StoredObject(Erasure.PRODUCTIONS, late));
                return null;
            }
            int rows = mediaConfirmed ? 0 : mediaListing.size();
            mediaConfirmed = true;
            return Map.of("productions", rows);
        }

        @Override public void deleteAuthUser(UUID id) {
            if (failAuthOnce != null) {
                RuntimeException error = failAuthOnce;
                failAuthOnce = null;
                throw error;
            }
            authUser = false; // 404 compte déjà supprimé : aucune erreur
        }

        @Override public Map<String, Object> anonymize(UUID id, UUID actorId) {
            if (!profileErased) events.add("identity.account_erased");
            profileErased = true;
            return Map.of("profile", 1);
        }

        @Override public void mailDone(UUID id, String address) { mails++; }

        Erasure.Outcome run() {
            return new Erasure.Engine(this, this).run(deletionId);
        }
    }

    private static int objects(World world) {
        return world.storage.values().stream().mapToInt(Set::size).sum();
    }

    @Test
    void uneExecutionCompleteEffaceTout() {
        World world = new World();
        assertEquals(Erasure.Outcome.DONE, world.run());
        assertEquals("done", world.status);
        assertEquals(List.of("tracking", "assessments", "learning", "media"), world.calls);
        assertEquals(Set.of(world.userId + "/attempt-2/b.webm", "autre/attempt-3/c.webm"),
                world.storage.get(Erasure.PRODUCTIONS));
        assertTrue(world.storage.get("linguacap-avatars").isEmpty());
        assertTrue(world.mediaConfirmed);
        assertFalse(world.authUser);
        assertTrue(world.profileErased);
        assertEquals(List.of("identity.account_erased"), world.events);
        assertEquals(1, world.mails);
        assertEquals(List.of("tracking", "assessments", "learning", "media", "auth", "identity"),
                List.copyOf(world.steps.keySet()));
        assertEquals(Map.of("objects", 2, "deleted", 2, "rounds", 1, "rows", Map.of("productions", 2)),
                world.steps.get("media"));
        // Aucune suppression par préfixe : un objet de la personne que Médias ne liste pas reste en place.
        assertTrue(world.storage.get(Erasure.PRODUCTIONS).contains(world.userId + "/attempt-2/b.webm"));
    }

    @Test
    void uneExecutionRejoueeNeProduitNiErreurNiDoublon() {
        World world = new World();
        assertEquals(Erasure.Outcome.DONE, world.run());
        // Demande terminée : un nouveau passage ne la reprend pas.
        assertEquals(Erasure.Outcome.SKIPPED, world.run());
        // Exécution figée reprise (processing de plus de 30 minutes) : toutes les étapes sont rejouées.
        world.status = "failed";
        assertEquals(Erasure.Outcome.DONE, assertDoesNotThrow(world::run));
        assertEquals(List.of("identity.account_erased"), world.events);
        assertEquals(Map.of("rows", 0), world.steps.get("tracking"));
        assertEquals(Map.of("objects", 0, "deleted", 0, "rounds", 1, "rows", Map.of("productions", 0)),
                world.steps.get("media"));
        assertEquals(2, objects(world));
    }

    @Test
    void unProfesseurAvecDesElevesAttendLeurReaffectation() {
        World world = new World();
        world.role = "teacher";
        world.learners = 2;
        assertEquals(Erasure.Outcome.WAITING, world.run());
        assertEquals("waiting", world.status);
        assertEquals(Map.of("learners", 2), world.blocked);
        assertTrue(world.calls.isEmpty(), "aucun service appelé tant que les élèves ne sont pas réaffectés");
        assertTrue(world.authUser);
        assertEquals(Erasure.Outcome.WAITING, world.run());
        world.learners = 0;
        assertEquals(Erasure.Outcome.DONE, world.run());
        assertNull(world.blocked);
    }

    @Test
    void leDernierAdministrateurActifAttend() {
        World world = new World();
        world.role = "admin";
        world.lastAdmin = true;
        assertEquals(Erasure.Outcome.WAITING, world.run());
        assertEquals(Map.of("reason", "last_admin"), world.blocked);
        assertFalse(world.profileErased);
    }

    @Test
    void unEchecEstEnregistreSansDonneePersonnelleEtRepris() {
        World world = new World();
        world.failAuthOnce = HttpError.unavailable("Supabase indisponible pour " + world.email);
        assertEquals(Erasure.Outcome.FAILED, world.run());
        assertEquals("failed", world.status);
        assertEquals("Étape « auth » : HTTP 503.", world.lastError);
        assertFalse(world.lastError.contains(world.email));
        assertFalse(world.lastError.contains(world.userId.toString()));
        assertEquals(0, world.mails);
        assertFalse(world.profileErased);
        // Passage quotidien suivant : reprise complète, sans doublon.
        assertEquals(Erasure.Outcome.DONE, world.run());
        assertNull(world.lastError);
        assertEquals(List.of("identity.account_erased"), world.events);
        assertEquals(1, world.mails);
    }

    @Test
    void unDepotOuvertApresLaListeRelanceLEtapeMedias() {
        World world = new World();
        world.reopened = 1;
        assertEquals(Erasure.Outcome.DONE, world.run());
        assertEquals(2, world.mediaRounds);
        assertEquals(Map.of("objects", 3, "deleted", 3, "rounds", 2, "rows", Map.of("productions", 3)),
                world.steps.get("media"));
        assertFalse(world.storage.get(Erasure.PRODUCTIONS).stream().anyMatch(path -> path.endsWith("late.webm")));

        // Dépôts répétés : l'étape échoue après trois passages (sans erreur fatale) et reprend au traitement suivant.
        World busy = new World();
        busy.reopened = Erasure.MEDIA_ROUNDS;
        assertEquals(Erasure.Outcome.FAILED, busy.run());
        assertEquals("Étape « media » : HTTP 409.", busy.lastError);
        assertTrue(busy.authUser);
        assertFalse(busy.profileErased);
        assertEquals(Erasure.Outcome.DONE, busy.run());
        assertFalse(busy.storage.get(Erasure.PRODUCTIONS).stream().anyMatch(path -> path.endsWith("late.webm")));
        assertEquals(List.of("identity.account_erased"), busy.events);
    }

    @Test
    void unCheminDeFichierSuspectArreteLEtapeSansRienEffacer() {
        World world = new World();
        world.mediaListing.add(new Erasure.StoredObject(Erasure.PRODUCTIONS, "autre/attempt-3/c.webm"));
        int before = objects(world);
        assertEquals(Erasure.Outcome.FAILED, world.run());
        assertEquals("Étape « media » : chemin de fichier refusé.", world.lastError);
        assertEquals(before, objects(world));
        assertFalse(world.mediaConfirmed);
        assertTrue(world.authUser);

        World traversal = new World();
        traversal.mediaListing.add(new Erasure.StoredObject("linguacap-avatars", traversal.userId + "/../autre.webp"));
        assertEquals(Erasure.Outcome.FAILED, traversal.run());
        World bucket = new World();
        bucket.mediaListing.add(new Erasure.StoredObject("autre-espace", bucket.userId + "/x.webm"));
        assertEquals(Erasure.Outcome.FAILED, bucket.run());
    }

    @Test
    void unCompteJamaisOuvertNAppelleAucunService() {
        World world = new World();
        world.accountStatus = "pending";
        world.requestedBy = ADMIN;
        assertEquals(Erasure.Outcome.DONE, world.run());
        assertTrue(world.calls.isEmpty());
        assertEquals(Map.of("skipped", "never_opened"), world.steps.get("tracking"));
        assertEquals(Map.of("skipped", "never_opened"), world.steps.get("media"));
        assertFalse(world.authUser);
        assertTrue(world.profileErased);
        assertEquals(0, world.mails, "le refus a déjà fait l'objet de son propre courriel");
    }

    @Test
    void lesObjetsAdmisSontBornes() {
        UUID user = UUID.randomUUID();
        assertDoesNotThrow(() -> Erasure.checkObject(new Erasure.StoredObject(Erasure.PRODUCTIONS, user + "/a/b.webm"), user));
        assertDoesNotThrow(() -> Erasure.checkObject(new Erasure.StoredObject("linguacap-resources", "lesson/x.pdf"), user));
        for (Erasure.StoredObject object : List.of(
                new Erasure.StoredObject(Erasure.PRODUCTIONS, UUID.randomUUID() + "/a/b.webm"),
                new Erasure.StoredObject("linguacap-avatars", "/" + user + ".webp"),
                new Erasure.StoredObject("linguacap-avatars", user + "//x.webp"),
                new Erasure.StoredObject("linguacap-avatars", user + "/a b.webp"),
                new Erasure.StoredObject("linguacap-avatars", null),
                new Erasure.StoredObject(null, user + "/x.webp"))) {
            assertThrows(Erasure.StepFailure.class, () -> Erasure.checkObject(object, user), String.valueOf(object));
        }
    }

    @Test
    void lesComptesRendusNeGardentQueDesNombres() {
        ObjectMapper json = new ObjectMapper();
        var counts = json.createObjectNode().put("messages", 3).put("email", "lea@example.org").put("bad key", 1);
        assertEquals(Map.of("messages", 3), Erasure.report(counts));
        assertEquals(Map.of(), Erasure.report(json.nullNode()));
        assertEquals("Étape « tracking » : HTTP 500.", Erasure.describe("tracking", new Erasure.StepFailure("HTTP 500")));
        assertEquals("Étape « learning » : IllegalStateException.",
                Erasure.describe("learning", new IllegalStateException("lea@example.org")));
        assertEquals("Étape « auth » : HTTP 409.",
                Erasure.describe("auth", new WebApplicationException(409)));
    }
}
