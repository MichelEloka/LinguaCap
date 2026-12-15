package org.linguacap.tracking;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECFieldFp;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPrivateKeySpec;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.EllipticCurve;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Notifications push du Web (EVO-063) avec le seul JDK : identification du serveur par VAPID (RFC 8292, jeton ES256)
 * et chiffrement du contenu pour l'appareil (RFC 8291, « aes128gcm » de la RFC 8188 : ECDH P-256, HKDF-SHA-256,
 * AES-128-GCM). Les adresses d'envoi sont limitées aux services push des navigateurs (Chrome et Android, Firefox,
 * Edge, Safari) : une adresse fournie par un client ne peut viser rien d'autre.
 */
final class WebPush {
    /** Services push acceptés : nom exact, ou suffixe (sous-domaines de Windows et d'Apple). */
    static final Set<String> HOSTS = Set.of("fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com");
    static final List<String> HOST_SUFFIXES = List.of(".notify.windows.com", ".push.apple.com");
    static final int MAX_ENDPOINT = 1024;
    static final int RECORD_SIZE = 4096;
    /** Contenu clair au plus : un seul enregistrement (délimiteur et étiquette GCM compris), marge pour tous les services. */
    static final int MAX_PAYLOAD = 3000;
    private static final byte[] KEY_INFO = "WebPush: info\0".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] CEK_INFO = "Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] NONCE_INFO = "Content-Encoding: nonce\0".getBytes(StandardCharsets.US_ASCII);
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64_IN = Base64.getUrlDecoder();
    private static final SecureRandom RANDOM = new SecureRandom();
    static final ECParameterSpec P256 = p256();

    /** Paire de clés VAPID du serveur ; {@code publicKey} : point non compressé en base64url (clé « k » et applicationServerKey). */
    record Keys(ECPublicKey verifier, ECPrivateKey signer, String publicKey) {}

    private WebPush() {
    }

    private static ECParameterSpec p256() {
        try {
            AlgorithmParameters parameters = AlgorithmParameters.getInstance("EC");
            parameters.init(new ECGenParameterSpec("secp256r1"));
            return parameters.getParameterSpec(ECParameterSpec.class);
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("P-256 indisponible", error);
        }
    }

    static String b64(byte[] bytes) {
        return B64.encodeToString(bytes);
    }

    /** base64url avec ou sans remplissage ; IllegalArgumentException si le texte n'en est pas. */
    static byte[] unb64(String text) {
        if (text == null) throw new IllegalArgumentException("Valeur absente.");
        return B64_IN.decode(text.trim().replace("=", ""));
    }

    // --- Clés -------------------------------------------------------------------------------------------------------

    /**
     * Clés VAPID lues dans la configuration : clé publique (point non compressé, 65 octets) et clé privée (scalaire,
     * 32 octets), en base64url. IllegalArgumentException si elles sont illisibles ou ne forment pas une paire.
     */
    static Keys keys(String publicText, String privateText) {
        try {
            byte[] point = unb64(publicText);
            ECPublicKey verifier = publicKey(point);
            byte[] scalar = unb64(privateText);
            if (scalar.length != 32) throw new IllegalArgumentException("Clé privée VAPID : 32 octets attendus.");
            ECPrivateKey signer = (ECPrivateKey) KeyFactory.getInstance("EC")
                    .generatePrivate(new ECPrivateKeySpec(new BigInteger(1, scalar), P256));
            byte[] probe = "linguacap-vapid".getBytes(StandardCharsets.US_ASCII);
            Signature sign = Signature.getInstance("SHA256withECDSAinP1363Format");
            sign.initSign(signer);
            sign.update(probe);
            Signature verify = Signature.getInstance("SHA256withECDSAinP1363Format");
            verify.initVerify(verifier);
            verify.update(probe);
            if (!verify.verify(sign.sign())) throw new IllegalArgumentException("Les clés VAPID ne forment pas une paire.");
            return new Keys(verifier, signer, b64(point));
        } catch (GeneralSecurityException error) {
            throw new IllegalArgumentException("Clés VAPID illisibles.", error);
        }
    }

    /** Point P-256 non compressé (0x04 ‖ X ‖ Y), vérifié sur la courbe. */
    static ECPublicKey publicKey(byte[] point) {
        if (point == null || point.length != 65 || point[0] != 4) {
            throw new IllegalArgumentException("Clé publique P-256 non compressée attendue (65 octets).");
        }
        BigInteger x = new BigInteger(1, Arrays.copyOfRange(point, 1, 33));
        BigInteger y = new BigInteger(1, Arrays.copyOfRange(point, 33, 65));
        EllipticCurve curve = P256.getCurve();
        BigInteger p = ((ECFieldFp) curve.getField()).getP();
        if (x.compareTo(p) >= 0 || y.compareTo(p) >= 0
                || !y.modPow(BigInteger.TWO, p).equals(x.pow(3).add(curve.getA().multiply(x)).add(curve.getB()).mod(p))) {
            throw new IllegalArgumentException("Point hors de la courbe P-256.");
        }
        try {
            return (ECPublicKey) KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(new ECPoint(x, y), P256));
        } catch (GeneralSecurityException error) {
            throw new IllegalArgumentException("Clé publique P-256 illisible.", error);
        }
    }

    static byte[] encode(ECPublicKey key) {
        byte[] point = new byte[65];
        point[0] = 4;
        copyUnsigned(key.getW().getAffineX(), point, 1);
        copyUnsigned(key.getW().getAffineY(), point, 33);
        return point;
    }

    private static void copyUnsigned(BigInteger value, byte[] target, int offset) {
        byte[] bytes = value.toByteArray();
        int start = Math.max(0, bytes.length - 32);
        int length = bytes.length - start;
        System.arraycopy(bytes, start, target, offset + 32 - length, length);
    }

    static KeyPair ephemeral() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
            generator.initialize(P256, RANDOM);
            return generator.generateKeyPair();
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("Clé éphémère P-256 impossible", error);
        }
    }

    // --- Abonnements ------------------------------------------------------------------------------------------------

    /** Adresse d'un service push connu, en https, sans identifiant ni port autre que 443. */
    static boolean allowedEndpoint(String endpoint) {
        if (endpoint == null || endpoint.isEmpty() || endpoint.length() > MAX_ENDPOINT) return false;
        try {
            URI uri = new URI(endpoint);
            if (!"https".equals(uri.getScheme()) || uri.getRawUserInfo() != null || uri.getHost() == null) return false;
            if (uri.getPort() != -1 && uri.getPort() != 443) return false;
            if (uri.getRawFragment() != null) return false;
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            if (HOSTS.contains(host)) return true;
            for (String suffix : HOST_SUFFIXES) {
                if (host.endsWith(suffix) && host.length() > suffix.length()
                        && host.substring(0, host.length() - suffix.length()).matches("[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*")) {
                    return true;
                }
            }
            return false;
        } catch (URISyntaxException error) {
            return false;
        }
    }

    /** Origine de l'adresse (revendication « aud » du jeton VAPID). */
    static String audience(String endpoint) {
        URI uri = URI.create(endpoint);
        return "https://" + uri.getHost().toLowerCase(Locale.ROOT);
    }

    /** Clé p256dh de l'appareil : point P-256 sur la courbe. */
    static byte[] deviceKey(String p256dh) {
        byte[] point = unb64(p256dh);
        publicKey(point);
        return point;
    }

    /** Secret d'authentification de l'appareil : 16 octets. */
    static byte[] deviceSecret(String auth) {
        byte[] secret = unb64(auth);
        if (secret.length != 16) throw new IllegalArgumentException("Secret d'authentification : 16 octets attendus.");
        return secret;
    }

    // --- VAPID (RFC 8292) -------------------------------------------------------------------------------------------

    /** Jeton ES256 pour un service push : {@code aud} (origine), {@code exp} (au plus 24 h), {@code sub} (contact). */
    static String token(Keys keys, String audience, Instant expires, String subject) {
        String header = b64("{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8));
        String claims = b64(("{\"aud\":\"" + json(audience) + "\",\"exp\":" + expires.getEpochSecond() + ",\"sub\":\""
                + json(subject) + "\"}").getBytes(StandardCharsets.UTF_8));
        try {
            Signature signature = Signature.getInstance("SHA256withECDSAinP1363Format");
            signature.initSign(keys.signer());
            signature.update((header + "." + claims).getBytes(StandardCharsets.US_ASCII));
            return header + "." + claims + "." + b64(signature.sign());
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("Signature VAPID impossible", error);
        }
    }

    /** En-tête Authorization d'un envoi. */
    static String authorization(Keys keys, String token) {
        return "vapid t=" + token + ", k=" + keys.publicKey();
    }

    private static String json(String text) {
        StringBuilder out = new StringBuilder();
        for (char c : text.toCharArray()) {
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.toString();
    }

    // --- Chiffrement (RFC 8291) -------------------------------------------------------------------------------------

    /** Corps chiffré pour l'appareil (sel et clé éphémère neufs à chaque envoi). */
    static byte[] encrypt(byte[] payload, byte[] deviceKey, byte[] deviceSecret) {
        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);
        return encrypt(payload, deviceKey, deviceSecret, ephemeral(), salt);
    }

    /** Chiffrement « aes128gcm » en un seul enregistrement : en-tête (sel, taille, clé éphémère) puis contenu chiffré. */
    static byte[] encrypt(byte[] payload, byte[] deviceKey, byte[] deviceSecret, KeyPair ephemeral, byte[] salt) {
        if (payload.length > MAX_PAYLOAD) throw new IllegalArgumentException("Contenu push trop long.");
        try {
            KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
            agreement.init(ephemeral.getPrivate());
            agreement.doPhase(publicKey(deviceKey), true);
            byte[] shared = agreement.generateSecret();
            byte[] serverKey = encode((ECPublicKey) ephemeral.getPublic());
            byte[] prkKey = hmac(deviceSecret, shared);
            byte[] ikm = hmac(prkKey, concat(KEY_INFO, deviceKey, serverKey, new byte[] {1}));
            byte[] prk = hmac(salt, ikm);
            byte[] cek = Arrays.copyOf(hmac(prk, concat(CEK_INFO, new byte[] {1})), 16);
            byte[] nonce = Arrays.copyOf(hmac(prk, concat(NONCE_INFO, new byte[] {1})), 12);
            Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
            aes.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
            byte[] encrypted = aes.doFinal(concat(payload, new byte[] {2}));
            ByteBuffer header = ByteBuffer.allocate(16 + 4 + 1 + serverKey.length);
            header.put(salt).putInt(RECORD_SIZE).put((byte) serverKey.length).put(serverKey);
            return concat(header.array(), encrypted);
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("Chiffrement push impossible", error);
        }
    }

    static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    static byte[] concat(byte[]... parts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] part : parts) out.writeBytes(part);
        return out.toByteArray();
    }
}
