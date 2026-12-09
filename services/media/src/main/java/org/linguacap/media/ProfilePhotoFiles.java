package org.linguacap.media;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.ArrayList;
import java.util.List;
import org.jboss.logging.Logger;

/**
 * Fichiers des photos de profil dans l'espace public linguacap-avatars : adresse publique d'une photo disponible et
 * effacement des fichiers refusés, retirés ou abandonnés avec le jeton de l'utilisateur de la requête (les politiques
 * Storage permettent à tout compte connecté d'effacer un fichier retiré, jamais une photo disponible).
 */
@ApplicationScoped
class ProfilePhotoFiles {
    private static final Logger LOG = Logger.getLogger(ProfilePhotoFiles.class);

    @Inject StorageSigner storage;
    @Inject ProfilePhotoStore store;

    /** Adresse publique de la photo réencodée, ou null tant qu'elle n'est pas disponible. */
    String url(ProfilePhotoStore.Photo photo) {
        return "available".equals(photo.status())
                ? storage.publicUrl(ProfilePhotoStore.BUCKET, photo.objectPath()) : null;
    }

    /** Efface un lot de fichiers en attente d'effacement ; un échec est journalisé et repris au passage suivant. */
    void purge(String token) {
        try {
            erase(store.purgeable(), token);
        } catch (RuntimeException error) {
            LOG.warn("Profile photo purge postponed", error);
        }
    }

    /** Efface l'original et le fichier réencodé de chaque photo, puis le note si Storage a répondu. */
    void erase(List<ProfilePhotoStore.Photo> photos, String token) {
        if (photos.isEmpty()) return;
        List<String> paths = new ArrayList<>();
        for (ProfilePhotoStore.Photo photo : photos) {
            paths.add(photo.uploadPath());
            paths.add(photo.objectPath());
        }
        if (storage.deleteAll(ProfilePhotoStore.BUCKET, paths, token)) {
            store.deleted(photos.stream().map(ProfilePhotoStore.Photo::id).toList());
        }
    }
}
