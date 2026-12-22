package org.linguacap.media;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Pièces jointes de la messagerie (EVO-129) : types acceptés, taille (10 Mo au plus par fichier), nom affiché et
 * contrôle du type réel lu dans les octets (jamais le seul type annoncé par le navigateur).
 *
 * <p>Images (JPEG, PNG, WebP, GIF : aperçu dans le fil), PDF (fin %%EOF vérifiée), sons (MP3, WAV, OGG, M4A, WebM) et
 * documents courants : Word, Excel, PowerPoint (formats Office ouverts : archive ZIP portant
 * {@code [Content_Types].xml}), OpenDocument (archive ZIP dont la première entrée « mimetype » donne le type), anciens
 * formats Office (conteneur OLE2) et texte brut (UTF-8 sans octet nul). Tout autre fichier est refusé.
 */
final class MessageFileRules {
    static final long MAX_BYTES = 10L * 1024 * 1024;
    /** Octets lus au début du fichier pour reconnaître son type. */
    static final int HEAD_BYTES = 4096;
    static final int NAME_MAX = 120;

    /** Type annoncé → [genre (image, pdf, audio, document), extension du nom réservé]. */
    private static final Map<String, String[]> TYPES = Map.ofEntries(
            Map.entry("image/jpeg", new String[] {"image", "jpg"}),
            Map.entry("image/png", new String[] {"image", "png"}),
            Map.entry("image/webp", new String[] {"image", "webp"}),
            Map.entry("image/gif", new String[] {"image", "gif"}),
            Map.entry("application/pdf", new String[] {"pdf", "pdf"}),
            Map.entry("audio/mpeg", new String[] {"audio", "mp3"}),
            Map.entry("audio/wav", new String[] {"audio", "wav"}),
            Map.entry("audio/ogg", new String[] {"audio", "ogg"}),
            Map.entry("audio/mp4", new String[] {"audio", "m4a"}),
            Map.entry("audio/webm", new String[] {"audio", "weba"}),
            Map.entry("application/vnd.openxmlformats-officedocument.wordprocessingml.document", new String[] {"document", "docx"}),
            Map.entry("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", new String[] {"document", "xlsx"}),
            Map.entry("application/vnd.openxmlformats-officedocument.presentationml.presentation", new String[] {"document", "pptx"}),
            Map.entry("application/vnd.oasis.opendocument.text", new String[] {"document", "odt"}),
            Map.entry("application/vnd.oasis.opendocument.spreadsheet", new String[] {"document", "ods"}),
            Map.entry("application/vnd.oasis.opendocument.presentation", new String[] {"document", "odp"}),
            Map.entry("application/msword", new String[] {"document", "doc"}),
            Map.entry("application/vnd.ms-excel", new String[] {"document", "xls"}),
            Map.entry("application/vnd.ms-powerpoint", new String[] {"document", "ppt"}),
            Map.entry("text/plain", new String[] {"document", "txt"}));
    /** Noms usuels donnés par les navigateurs et les systèmes aux mêmes formats. */
    private static final Map<String, String> ALIASES = Map.of(
            "image/jpg", "image/jpeg", "image/pjpeg", "image/jpeg", "audio/mp3", "audio/mpeg", "audio/x-wav", "audio/wav",
            "audio/wave", "audio/wav", "audio/x-m4a", "audio/mp4", "audio/m4a", "audio/mp4", "application/x-pdf", "application/pdf",
            "text/csv", "text/plain");
    private static final Set<String> AUDIO_MP4_BRANDS = Set.of("M4A ", "M4B ", "mp41", "mp42", "isom", "iso2", "iso4", "iso5", "iso6");
    private static final Set<String> OOXML = Set.of(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    private static final Set<String> OLE = Set.of("application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint");

    static final String TYPES_TEXT = "Formats acceptés : images (JPEG, PNG, WebP, GIF), PDF, sons (MP3, WAV, OGG, M4A), documents"
            + " Word, Excel, PowerPoint, OpenDocument et texte.";

    private MessageFileRules() {}

    /** Type canonique d'un type annoncé, ou null s'il n'est pas accepté. */
    static String mime(String declared) {
        if (declared == null) return null;
        String type = declared.split(";", 2)[0].strip().toLowerCase(Locale.ROOT);
        type = ALIASES.getOrDefault(type, type);
        return TYPES.containsKey(type) ? type : null;
    }

    /** image, pdf, audio ou document. */
    static String kind(String mime) {
        String[] type = mime == null ? null : TYPES.get(mime);
        return type == null ? null : type[0];
    }

    static String extension(String mime) {
        String[] type = mime == null ? null : TYPES.get(mime);
        return type == null ? null : type[1];
    }

    /** Raison du refus d'une réservation (type, taille annoncés), ou null. */
    static String reservationRefusal(String declaredMime, long size) {
        if (mime(declaredMime) == null) return TYPES_TEXT;
        if (size <= 0) return "Le fichier annoncé est vide.";
        if (size > MAX_BYTES) return "Un fichier joint pèse 10 Mo au plus.";
        return null;
    }

    /**
     * Nom affiché d'un fichier : sans chemin ni caractère de contrôle, espaces réduites, 120 caractères au plus ; à
     * défaut « Fichier joint » et l'extension du type.
     */
    static String fileName(String value, String mime) {
        String name = value == null ? "" : value.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1);
        StringBuilder clean = new StringBuilder();
        name.codePoints().filter(code -> !Character.isISOControl(code) && code != 0x202E && code != 0x202D)
                .forEach(clean::appendCodePoint);
        String result = clean.toString().replaceAll("\\s+", " ").strip();
        if (result.isEmpty() || result.equals(".") || result.equals("..")) result = "Fichier joint." + extension(mime);
        if (result.codePointCount(0, result.length()) > NAME_MAX) {
            String extension = "." + extension(mime);
            result = result.substring(0, result.offsetByCodePoints(0, NAME_MAX - extension.length())).strip() + extension;
        }
        return result;
    }

    /** Type réel lu dans les premiers octets (et la première entrée d'une archive), ou null s'il n'est pas reconnu. */
    static String detect(byte[] head) {
        if (head == null || head.length < 4) return null;
        String media = MediaRules.detect(head);
        if (media != null) {
            if (!"audio/mp4".equals(media)) return media;
            if (head.length < 12) return null;
            String brand = new String(head, 8, 4, StandardCharsets.US_ASCII);
            return AUDIO_MP4_BRANDS.contains(brand) ? media : null;
        }
        if (starts(head, 'G', 'I', 'F', '8') && head.length >= 6 && (head[4] == '7' || head[4] == '9') && head[5] == 'a') {
            return "image/gif";
        }
        if (starts(head, 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1)) return "ole";
        if (starts(head, 'P', 'K', 0x03, 0x04)) {
            String text = new String(head, StandardCharsets.ISO_8859_1);
            // OpenDocument : première entrée « mimetype », non compressée, suivie de son type.
            if (head.length > 38 && text.startsWith("mimetype", 30)) {
                String type = text.substring(38, Math.min(text.length(), 38 + 80)).split("[^a-z0-9./+-]", 2)[0];
                return TYPES.containsKey(type) ? type : null;
            }
            return text.contains("[Content_Types].xml") ? "ooxml" : null;
        }
        return text(head) ? "text/plain" : null;
    }

    /**
     * Raison du refus d'un fichier reçu, ou null : taille reçue, type réel conforme au type annoncé (famille Office ouvert,
     * ancien Office ou OpenDocument reconnue) et, pour un PDF, marqueur de fin.
     */
    static String refusal(String mime, long declaredSize, long size, byte[] head, byte[] tail) {
        if (kind(mime) == null) return TYPES_TEXT;
        if (size <= 0) return "Le fichier reçu est vide.";
        if (size > MAX_BYTES) return "Un fichier joint pèse 10 Mo au plus.";
        if (size != declaredSize) return "Le fichier reçu ne correspond pas au fichier annoncé : relancez l’envoi.";
        String detected = detect(head);
        boolean matches = mime.equals(detected) || "ooxml".equals(detected) && OOXML.contains(mime)
                || "ole".equals(detected) && OLE.contains(mime);
        if (!matches) return "Le contenu du fichier ne correspond pas à son type : choisissez un autre fichier.";
        if ("application/pdf".equals(mime) && !MediaRules.pdfComplete(tail)) {
            return "Ce PDF est incomplet ou endommagé : choisissez un autre fichier.";
        }
        return null;
    }

    /** Texte brut : aucun octet nul ni caractère de contrôle (hors tabulation et sauts de ligne), UTF-8 valide. */
    private static boolean text(byte[] head) {
        for (byte value : head) {
            int code = value & 0xFF;
            if (code == 0 || code < 0x20 && code != '\t' && code != '\n' && code != '\r' && code != 0x0C) return false;
        }
        var decoder = StandardCharsets.UTF_8.newDecoder();
        try {
            // La fin du bloc lu peut couper un caractère : seuls les 3 derniers octets sont tolérés.
            int length = head.length;
            for (int cut = 0; cut <= Math.min(3, length); cut++) {
                try {
                    decoder.reset().decode(java.nio.ByteBuffer.wrap(head, 0, length - cut));
                    return true;
                } catch (java.nio.charset.CharacterCodingException tooShort) {
                    // essai suivant
                }
            }
            return false;
        } finally {
            decoder.reset();
        }
    }

    private static boolean starts(byte[] head, int... expected) {
        if (head.length < expected.length) return false;
        for (int index = 0; index < expected.length; index++) {
            if ((head[index] & 0xFF) != expected[index]) return false;
        }
        return true;
    }
}
