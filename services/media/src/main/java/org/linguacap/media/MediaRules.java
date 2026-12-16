package org.linguacap.media;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Règles des fichiers : types acceptés, tailles maximales et signature du contenu des médias pédagogiques (DEV-051),
 * des productions orales, des photos de profil (EVO-015, métadonnées EXIF lues pour l'orientation) et des fichiers
 * des ressources du professeur (EVO-014 : PDF, images, sons ; quotas par professeur).
 */
final class MediaRules {
    static final long IMAGE_MAX_BYTES = 5L * 1024 * 1024;
    static final long AUDIO_MAX_BYTES = 15L * 1024 * 1024;
    static final int HEAD_BYTES = 16;
    /** Ressources du professeur : un document PDF pèse 10 Mo au plus (images 5 Mo, sons 15 Mo comme la médiathèque). */
    static final long DOCUMENT_MAX_BYTES = 10L * 1024 * 1024;
    /** Fin d'un PDF relue pour y trouver le marqueur %%EOF (la norme le place dans les 1 024 derniers octets). */
    static final int PDF_TAIL_BYTES = 1024;
    /** Espace d'un professeur : 500 Mo et 300 fichiers disponibles ou en cours de dépôt. */
    static final long RESOURCE_QUOTA_BYTES = 500L * 1024 * 1024;
    static final int RESOURCE_QUOTA_FILES = 300;
    /** Débits (précédent MediaStore : 20 dépôts en attente, 409) et dépôts sur 24 heures glissantes. */
    static final int RESOURCE_MAX_PENDING = 20;
    static final int RESOURCE_DAILY_UPLOADS = 100;
    /** Image d'une ressource : réencodée à 2 000 pixels de côté au plus ; l'original est borné contre les bombes. */
    static final int RESOURCE_IMAGE_SIDE = 2000;
    static final int RESOURCE_IMAGE_MAX_SIDE = 12_000;
    static final long RESOURCE_IMAGE_MAX_PIXELS = 64_000_000L;
    /** Productions orales des élèves : enregistrement du navigateur (WebM, Ogg, MP4) ou fichier MP3 ou WAV. */
    static final long PRODUCTION_MAX_BYTES = 25L * 1024 * 1024;
    /**
     * Photos de profil (EVO-015) : original JPEG ou PNG de 512 Ko au plus, d'au moins 128 pixels de côté, réencodé en
     * JPEG carré de 256 pixels sans métadonnées. Les dimensions bornées protègent des bombes de décompression.
     */
    static final long PHOTO_MAX_BYTES = 512L * 1024;
    static final int PHOTO_SIZE = 256;
    static final int PHOTO_MIN_SIDE = 128;
    static final int PHOTO_MAX_SIDE = 6000;
    static final long PHOTO_MAX_PIXELS = 36_000_000L;
    /**
     * Pièce d'identité d'un suiveur (EVO-102) : photo JPEG ou PNG, ou PDF, de 5 Mo au plus, gardée telle quelle dans
     * l'espace privé (ni réencodée ni copiée) et effacée dès la décision de l'administration.
     */
    static final long IDENTITY_MAX_BYTES = 5L * 1024 * 1024;
    private static final Map<String, String> PRODUCTION_EXTENSIONS = Map.of(
            "audio/webm", "webm", "audio/ogg", "ogg", "audio/mp4", "m4a", "audio/mpeg", "mp3", "audio/wav", "wav");

    private static final Map<String, String> KINDS = Map.of(
            "image/jpeg", "image", "image/png", "image", "image/webp", "image",
            "audio/mpeg", "audio", "audio/wav", "audio");
    private static final Map<String, String> EXTENSIONS = Map.of(
            "image/jpeg", "jpg", "image/png", "png", "image/webp", "webp", "audio/mpeg", "mp3", "audio/wav", "wav");
    /** Segments de chemin réservés par les routes de la médiathèque. */
    private static final Set<String> RESERVED = Set.of("uploads", "publish", "internal", "versions", "profile-photo",
            "resource-files");

    /** Ressources du professeur : genre de la ressource (Apprentissage) selon le type de fichier. */
    private static final Map<String, String> RESOURCE_KINDS = Map.of(
            "application/pdf", "document", "image/jpeg", "image", "image/png", "image", "image/webp", "image",
            "audio/mpeg", "audio", "audio/wav", "audio", "audio/mp4", "audio");
    private static final Map<String, String> RESOURCE_EXTENSIONS = Map.of(
            "application/pdf", "pdf", "image/jpeg", "jpg", "image/png", "png", "image/webp", "webp",
            "audio/mpeg", "mp3", "audio/wav", "wav", "audio/mp4", "m4a");
    /** Noms usuels donnés par les navigateurs et les systèmes aux mêmes formats. */
    private static final Map<String, String> RESOURCE_ALIASES = Map.of(
            "application/x-pdf", "application/pdf", "image/jpg", "image/jpeg", "image/pjpeg", "image/jpeg",
            "audio/mp3", "audio/mpeg", "audio/x-wav", "audio/wav", "audio/wave", "audio/wav",
            "audio/vnd.wave", "audio/wav", "audio/x-m4a", "audio/mp4", "audio/m4a", "audio/mp4");
    /**
     * Marques d'un fichier MP4 audio (M4A d'iTunes ou d'un dictaphone, MP4 générique) ; HEIC, AVIF, 3GP ou QuickTime
     * partagent l'en-tête « ftyp » mais ne sont pas des sons acceptés.
     */
    private static final Set<String> AUDIO_MP4_BRANDS = Set.of(
            "M4A ", "M4B ", "mp41", "mp42", "isom", "iso2", "iso4", "iso5", "iso6");

    /** Occupation de l'espace d'un professeur, lue avant chaque réservation. */
    record ResourceUsage(int files, long bytes, int pending, long pendingBytes, int recent) {}

    private MediaRules() {}

    /** « image » ou « audio », ou null si le type n'est pas accepté. */
    static String kind(String mimeType) {
        return mimeType == null ? null : KINDS.get(mimeType);
    }

    static String extension(String mimeType) {
        return EXTENSIONS.get(mimeType);
    }

    static long maxBytes(String kind) {
        return "image".equals(kind) ? IMAGE_MAX_BYTES : AUDIO_MAX_BYTES;
    }

    /** Type réel déduit des premiers octets, indépendamment du nom et du type déclarés par le navigateur. */
    static String detect(byte[] head) {
        if (head == null || head.length < 4) return null;
        if (starts(head, 0xFF, 0xD8, 0xFF)) return "image/jpeg";
        if (starts(head, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)) return "image/png";
        if (head.length >= 12 && starts(head, 'R', 'I', 'F', 'F')) {
            String format = new String(head, 8, 4, java.nio.charset.StandardCharsets.US_ASCII);
            if (format.equals("WEBP")) return "image/webp";
            if (format.equals("WAVE")) return "audio/wav";
            return null;
        }
        if (starts(head, 0x1A, 0x45, 0xDF, 0xA3)) return "audio/webm";
        if (starts(head, 'O', 'g', 'g', 'S')) return "audio/ogg";
        if (head.length >= 8 && head[4] == 'f' && head[5] == 't' && head[6] == 'y' && head[7] == 'p') return "audio/mp4";
        if (starts(head, '%', 'P', 'D', 'F', '-')) return "application/pdf";
        if (starts(head, 'I', 'D', '3')) return "audio/mpeg";
        // Trame MPEG audio sans étiquette ID3 : 11 bits de synchronisation à 1.
        if ((head[0] & 0xFF) == 0xFF && (head[1] & 0xE0) == 0xE0) return "audio/mpeg";
        return null;
    }

    /** Raison du refus, ou null si le fichier reçu respecte les règles du type déclaré. */
    static String refusal(String declaredMime, long declaredSize, long size, byte[] head) {
        String kind = kind(declaredMime);
        if (kind == null) return "Ce type de fichier n’est pas accepté.";
        if (size <= 0) return "Le fichier reçu est vide.";
        if (size > maxBytes(kind)) {
            return "Le fichier dépasse la taille maximale de " + maxBytes(kind) / (1024 * 1024) + " Mo pour " +
                    ("image".equals(kind) ? "une image." : "un son.");
        }
        if (size != declaredSize) return "Le fichier reçu ne correspond pas au fichier annoncé : relancez le dépôt.";
        String detected = detect(head);
        if (!declaredMime.equals(detected)) {
            return "Le contenu du fichier ne correspond pas à son type (" + label(declaredMime) + " attendu).";
        }
        return null;
    }

    static String productionExtension(String mimeType) {
        return mimeType == null ? null : PRODUCTION_EXTENSIONS.get(mimeType);
    }

    /** Raison du refus d'un enregistrement d'élève, ou null s'il est conforme. */
    static String productionRefusal(String declaredMime, long declaredSize, long size, byte[] head) {
        if (productionExtension(declaredMime) == null) return "Ce format d’enregistrement n’est pas accepté.";
        if (size <= 0) return "L’enregistrement reçu est vide.";
        if (size > PRODUCTION_MAX_BYTES) return "L’enregistrement dépasse 25 Mo.";
        if (size != declaredSize) return "L’enregistrement reçu ne correspond pas à celui annoncé : relancez l’envoi.";
        if (!declaredMime.equals(detect(head))) return "Le fichier n’est pas un enregistrement audio lisible.";
        return null;
    }

    /** Extension de l'original d'une photo de profil (JPEG ou PNG), ou null si le type n'est pas accepté. */
    static String photoExtension(String mimeType) {
        if ("image/jpeg".equals(mimeType)) return "jpg";
        if ("image/png".equals(mimeType)) return "png";
        return null;
    }

    /** Raison du refus de la réservation d'une photo de profil, ou null. */
    static String photoReservationRefusal(String mimeType, long size) {
        if (photoExtension(mimeType) == null) return "Choisissez une photo JPEG ou PNG.";
        if (size <= 0 || size > PHOTO_MAX_BYTES) return "Une photo de profil pèse 512 Ko au plus.";
        return null;
    }

    /**
     * Raison du refus de la photo reçue (fichier complet), ou null : taille, type réel lu dans les octets. Les
     * métadonnées (EXIF, position) ne sont pas un motif de refus : la photo est toujours réencodée sans elles.
     */
    static String photoRefusal(String declaredMime, long declaredSize, byte[] file) {
        if (photoExtension(declaredMime) == null) return "Choisissez une photo JPEG ou PNG.";
        if (file == null || file.length == 0) return "La photo reçue est vide.";
        if (file.length > PHOTO_MAX_BYTES) return "La photo dépasse 512 Ko.";
        if (file.length != declaredSize) return "La photo reçue ne correspond pas à celle annoncée : relancez l’envoi.";
        if (!declaredMime.equals(detect(file))) return "Ce fichier n’est pas une " + label(declaredMime) + ".";
        return null;
    }

    /**
     * Type canonique d'un fichier de ressource du professeur (alias des navigateurs ramenés au nom usuel, paramètres
     * retirés), ou null si le format n'est pas accepté.
     */
    static String resourceMime(String declared) {
        if (declared == null) return null;
        String type = declared.split(";", 2)[0].strip().toLowerCase(Locale.ROOT);
        type = RESOURCE_ALIASES.getOrDefault(type, type);
        return RESOURCE_KINDS.containsKey(type) ? type : null;
    }

    /** « document », « image » ou « audio » pour un type canonique, ou null. */
    static String resourceKind(String mimeType) {
        return mimeType == null ? null : RESOURCE_KINDS.get(mimeType);
    }

    static String resourceExtension(String mimeType) {
        return mimeType == null ? null : RESOURCE_EXTENSIONS.get(mimeType);
    }

    /** Taille maximale d'un fichier de ressource selon son genre. */
    static long resourceMaxBytes(String kind) {
        return switch (kind) {
            case "document" -> DOCUMENT_MAX_BYTES;
            case "image" -> IMAGE_MAX_BYTES;
            default -> AUDIO_MAX_BYTES;
        };
    }

    /** Raison du refus de la réservation d'un fichier de ressource (type et taille annoncés), ou null. */
    static String resourceReservationRefusal(String declaredMime, long size) {
        String mimeType = resourceMime(declaredMime);
        if (mimeType == null) {
            return "Formats acceptés : document PDF, image JPEG, PNG ou WebP, son MP3, WAV ou M4A.";
        }
        if (size <= 0) return "Le fichier annoncé est vide.";
        return size > resourceMaxBytes(resourceKind(mimeType)) ? tooLarge(resourceKind(mimeType)) : null;
    }

    /**
     * Type réel d'un fichier de ressource lu dans ses premiers octets : celui de detect, sauf pour un MP4 dont la
     * marque n'est pas celle d'un son (image HEIC, vidéo 3GP ou QuickTime).
     */
    static String resourceDetect(byte[] head) {
        String detected = detect(head);
        if (!"audio/mp4".equals(detected)) return detected;
        if (head.length < 12) return null;
        String brand = new String(head, 8, 4, java.nio.charset.StandardCharsets.US_ASCII);
        return AUDIO_MP4_BRANDS.contains(brand) ? detected : null;
    }

    /**
     * Raison du refus d'un document PDF ou d'un son reçu, servis tels quels aux élèves, ou null : taille reçue, type
     * réel lu dans les premiers octets et type enregistré par Storage (celui que recevra le navigateur du lecteur).
     */
    static String resourceRefusal(String mimeType, long declaredSize, long size, byte[] head, String storedType) {
        String kind = resourceKind(mimeType);
        if (kind == null) return "Ce type de fichier n’est pas accepté.";
        if (size <= 0) return "Le fichier reçu est vide.";
        if (size > resourceMaxBytes(kind)) return tooLarge(kind);
        if (size != declaredSize) return "Le fichier reçu ne correspond pas au fichier annoncé : relancez l’envoi.";
        if (!mimeType.equals(resourceDetect(head))) {
            return "Le contenu du fichier ne correspond pas à son type (" + resourceLabel(mimeType) + " attendu).";
        }
        if (storedType != null && !storedType.isBlank() && !mimeType.equals(resourceMime(storedType))) {
            return "Le fichier a été envoyé avec un autre type que celui annoncé : relancez l’envoi.";
        }
        return null;
    }

    /** Vrai si la fin d'un PDF porte le marqueur %%EOF : un fichier qui commence seulement par « %PDF- » est refusé. */
    static boolean pdfComplete(byte[] tail) {
        if (tail == null) return false;
        byte[] marker = {'%', '%', 'E', 'O', 'F'};
        outer:
        for (int index = tail.length - marker.length; index >= 0; index--) {
            for (int k = 0; k < marker.length; k++) if (tail[index + k] != marker[k]) continue outer;
            return true;
        }
        return false;
    }

    /** Raison du refus de l'original d'une image de ressource (fichier complet), ou null : taille, type réel. */
    static String resourceImageRefusal(String mimeType, long declaredSize, byte[] file) {
        if (!"image".equals(resourceKind(mimeType))) return "Choisissez une image JPEG, PNG ou WebP.";
        if (file == null || file.length == 0) return "L’image reçue est vide.";
        if (file.length > IMAGE_MAX_BYTES) return tooLarge("image");
        if (file.length != declaredSize) return "L’image reçue ne correspond pas à celle annoncée : relancez l’envoi.";
        if (!mimeType.equals(detect(file))) return "Ce fichier n’est pas une " + resourceLabel(mimeType) + ".";
        return null;
    }

    /** Raison du refus d'une nouvelle réservation au regard de l'espace du professeur (409), ou null. */
    static String resourceQuotaRefusal(ResourceUsage usage, long size) {
        if (usage.pending() >= RESOURCE_MAX_PENDING) {
            return "Trop de dépôts en attente : finalisez ou attendez l’expiration des précédents.";
        }
        if (usage.recent() >= RESOURCE_DAILY_UPLOADS) {
            return "Vous avez déposé " + RESOURCE_DAILY_UPLOADS + " fichiers en 24 heures : réessayez demain.";
        }
        if (usage.files() + usage.pending() >= RESOURCE_QUOTA_FILES) {
            return "Votre espace de ressources contient déjà " + RESOURCE_QUOTA_FILES + " fichiers.";
        }
        if (usage.bytes() + usage.pendingBytes() + size > RESOURCE_QUOTA_BYTES) {
            return "Votre espace de ressources est plein (" + RESOURCE_QUOTA_BYTES / (1024 * 1024)
                    + " Mo) : ce fichier ne tient plus.";
        }
        return null;
    }

    static String resourceLabel(String mimeType) {
        return switch (mimeType) {
            case "application/pdf" -> "document PDF";
            case "audio/mp4" -> "son M4A";
            default -> label(mimeType);
        };
    }

    private static String tooLarge(String kind) {
        return switch (kind) {
            case "document" -> "Un document PDF pèse " + DOCUMENT_MAX_BYTES / (1024 * 1024) + " Mo au plus.";
            case "image" -> "Une image pèse " + IMAGE_MAX_BYTES / (1024 * 1024) + " Mo au plus.";
            default -> "Un son pèse " + AUDIO_MAX_BYTES / (1024 * 1024) + " Mo au plus.";
        };
    }

    /** Vrai si le fichier JPEG ou PNG porte des métadonnées EXIF (segment APP1 Exif, bloc eXIf ou profil brut). */
    static boolean hasExif(byte[] file) {
        return exif(file) != null;
    }

    /**
     * Orientation EXIF de la photo (1 à 8, 1 par défaut) : les appareils enregistrent l'image telle que captée et
     * indiquent comment la tourner. Le réencodage l'applique aux pixels avant de retirer les métadonnées.
     */
    static int exifOrientation(byte[] file) {
        byte[] tiff = exif(file);
        if (tiff == null || tiff.length < 8) return 1;
        boolean little;
        if (tiff[0] == 'I' && tiff[1] == 'I') little = true;
        else if (tiff[0] == 'M' && tiff[1] == 'M') little = false;
        else return 1;
        if (unsigned16(tiff, 2, little) != 42) return 1;
        long ifd = unsigned32(tiff, 4, little);
        if (ifd < 8 || ifd + 2 > tiff.length) return 1;
        int count = unsigned16(tiff, (int) ifd, little);
        for (int index = 0; index < count; index++) {
            int entry = (int) ifd + 2 + index * 12;
            if (entry + 12 > tiff.length) return 1;
            // Étiquette 0x0112 (Orientation), de type SHORT : valeur dans les deux premiers octets du champ.
            if (unsigned16(tiff, entry, little) == 0x0112 && unsigned16(tiff, entry + 2, little) == 3) {
                int value = unsigned16(tiff, entry + 8, little);
                return value >= 1 && value <= 8 ? value : 1;
            }
        }
        return 1;
    }

    /** Données TIFF du bloc EXIF (après « Exif\0\0 » pour un JPEG), un tableau vide pour un profil brut, ou null. */
    private static byte[] exif(byte[] file) {
        if (file == null || file.length < 8) return null;
        if (starts(file, 0xFF, 0xD8)) return jpegExif(file);
        if (starts(file, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)) return pngExif(file);
        return null;
    }

    /** Parcourt les segments du JPEG, y compris ceux placés entre les balayages d'une image progressive. */
    private static byte[] jpegExif(byte[] file) {
        int offset = 2;
        while (offset + 4 <= file.length) {
            if ((file[offset] & 0xFF) != 0xFF) return null;
            int marker = file[offset + 1] & 0xFF;
            if (marker == 0xFF) { offset++; continue; }
            if (marker == 0xD9) return null;
            if (marker == 0x01 || marker >= 0xD0 && marker <= 0xD8) { offset += 2; continue; }
            int length = unsigned16(file, offset + 2, false);
            if (length < 2 || offset + 2 + length > file.length) return null;
            int data = offset + 4;
            if (marker == 0xE1 && length >= 8 && file[data] == 'E' && file[data + 1] == 'x' && file[data + 2] == 'i'
                    && file[data + 3] == 'f' && file[data + 4] == 0 && file[data + 5] == 0) {
                return java.util.Arrays.copyOfRange(file, data + 6, offset + 2 + length);
            }
            offset += 2 + length;
            if (marker == 0xDA) {
                // Données compressées : jusqu'au prochain marqueur qui n'est ni un octet échappé ni une reprise.
                while (offset + 1 < file.length) {
                    int next = file[offset + 1] & 0xFF;
                    if ((file[offset] & 0xFF) == 0xFF && next != 0x00 && !(next >= 0xD0 && next <= 0xD7)) break;
                    offset++;
                }
            }
        }
        return null;
    }

    private static byte[] pngExif(byte[] file) {
        int offset = 8;
        while (offset + 12 <= file.length) {
            long length = unsigned32(file, offset, false);
            if (length > file.length - offset - 12) return null;
            String type = new String(file, offset + 4, 4, java.nio.charset.StandardCharsets.US_ASCII);
            int data = offset + 8;
            if (type.equals("eXIf")) return java.util.Arrays.copyOfRange(file, data, data + (int) length);
            // Profil EXIF brut des outils d'image, rangé dans un bloc de texte.
            if ((type.equals("tEXt") || type.equals("zTXt") || type.equals("iTXt")) && length >= 21) {
                String keyword = new String(file, data, (int) Math.min(length, 32), java.nio.charset.StandardCharsets.ISO_8859_1);
                if (keyword.startsWith("Raw profile type exif") || keyword.startsWith("Raw profile type APP1")) {
                    return new byte[0];
                }
            }
            if (type.equals("IEND")) return null;
            offset = data + (int) length + 4;
        }
        return null;
    }

    private static int unsigned16(byte[] data, int offset, boolean little) {
        int first = data[offset] & 0xFF;
        int second = data[offset + 1] & 0xFF;
        return little ? first | second << 8 : first << 8 | second;
    }

    private static long unsigned32(byte[] data, int offset, boolean little) {
        long value = 0;
        for (int index = 0; index < 4; index++) {
            int shift = little ? 8 * index : 8 * (3 - index);
            value |= (long) (data[offset + index] & 0xFF) << shift;
        }
        return value;
    }

    /** Extension d'une pièce d'identité (JPEG, PNG ou PDF), ou null si le type n'est pas accepté. */
    static String identityExtension(String mimeType) {
        if ("image/jpeg".equals(mimeType)) return "jpg";
        if ("image/png".equals(mimeType)) return "png";
        if ("application/pdf".equals(mimeType)) return "pdf";
        return null;
    }

    /** Raison du refus de la réservation d'une pièce d'identité, ou null. */
    static String identityReservationRefusal(String mimeType, long size) {
        if (identityExtension(mimeType) == null) return "Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.";
        if (size <= 0 || size > IDENTITY_MAX_BYTES) return "Une pièce d’identité pèse 5 Mo au plus.";
        return null;
    }

    /**
     * Raison du refus de la pièce reçue (fichier complet), ou null : taille, type réel lu dans les octets et, pour un
     * PDF, marqueur de fin (un fichier tronqué ne se lirait pas à la vérification).
     */
    static String identityRefusal(String declaredMime, long declaredSize, byte[] file) {
        if (identityExtension(declaredMime) == null) return "Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.";
        if (file == null || file.length == 0) return "La pièce reçue est vide.";
        if (file.length > IDENTITY_MAX_BYTES) return "La pièce dépasse 5 Mo.";
        if (file.length != declaredSize) return "La pièce reçue ne correspond pas à celle annoncée : relancez l’envoi.";
        if (!declaredMime.equals(detect(file))) {
            return "Le contenu du fichier ne correspond pas à son type (" + resourceLabel(declaredMime) + " attendu).";
        }
        if ("application/pdf".equals(declaredMime)) {
            byte[] tail = java.util.Arrays.copyOfRange(file, Math.max(0, file.length - PDF_TAIL_BYTES), file.length);
            if (!pdfComplete(tail)) return "Le PDF reçu est incomplet : relancez l’envoi.";
        }
        return null;
    }

    static String label(String mimeType) {
        return switch (mimeType) {
            case "image/jpeg" -> "image JPEG";
            case "image/png" -> "image PNG";
            case "image/webp" -> "image WebP";
            case "audio/mpeg" -> "son MP3";
            case "audio/wav" -> "son WAV";
            default -> mimeType;
        };
    }

    /** Identifiant lisible tiré du titre : minuscules sans accents, chiffres et tirets. */
    static String slug(String title) {
        String plain = Normalizer.normalize(title == null ? "" : title, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
        if (plain.length() > 48) plain = plain.substring(0, 48).replaceAll("-+$", "");
        if (plain.isEmpty() || RESERVED.contains(plain)) plain = "media" + (plain.isEmpty() ? "" : "-" + plain);
        return plain;
    }

    private static boolean starts(byte[] head, int... expected) {
        if (head.length < expected.length) return false;
        for (int index = 0; index < expected.length; index++) {
            if ((head[index] & 0xFF) != expected[index]) return false;
        }
        return true;
    }
}
