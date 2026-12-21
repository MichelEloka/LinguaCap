package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.Signature;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECPrivateKeySpec;
import java.time.Instant;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;

class WebPushTest {
    // RFC 8291, annexe A : valeurs intermédiaires du chiffrement.
    private static final String PLAINTEXT = "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24";
    private static final String AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
    private static final String AS_PUBLIC =
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    private static final String UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
    private static final String UA_PUBLIC =
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
    private static final String SALT = "DGv6ra1nlYgDCS1FRnbzlw";
    private static final String BODY = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmY"
            + "WAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";

    private static ECPrivateKey privateKey(String scalar) throws Exception {
        return (ECPrivateKey) KeyFactory.getInstance("EC")
                .generatePrivate(new ECPrivateKeySpec(new BigInteger(1, WebPush.unb64(scalar)), WebPush.P256));
    }

    /** Déchiffrement côté appareil, écrit à part du chiffrement (RFC 8291, section 3.4). */
    private static byte[] decrypt(byte[] body, String uaPrivate, byte[] uaPublic, byte[] auth) throws Exception {
        ByteBuffer in = ByteBuffer.wrap(body);
        byte[] salt = new byte[16];
        in.get(salt);
        assertEquals(4096, in.getInt(), "Taille d'enregistrement");
        byte[] serverKey = new byte[in.get()];
        in.get(serverKey);
        byte[] ciphertext = new byte[in.remaining()];
        in.get(ciphertext);
        KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
        agreement.init(privateKey(uaPrivate));
        agreement.doPhase(WebPush.publicKey(serverKey), true);
        byte[] shared = agreement.generateSecret();
        byte[] prkKey = WebPush.hmac(auth, shared);
        byte[] info = WebPush.concat("WebPush: info".getBytes(StandardCharsets.US_ASCII), new byte[] {0}, uaPublic, serverKey,
                new byte[] {1});
        byte[] ikm = WebPush.hmac(prkKey, info);
        byte[] prk = WebPush.hmac(salt, ikm);
        byte[] cek = Arrays.copyOf(WebPush.hmac(prk, "Content-Encoding: aes128gcm\0\1".getBytes(StandardCharsets.US_ASCII)), 16);
        byte[] nonce = Arrays.copyOf(WebPush.hmac(prk, "Content-Encoding: nonce\0\1".getBytes(StandardCharsets.US_ASCII)), 12);
        Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
        byte[] padded = aes.doFinal(ciphertext);
        int end = padded.length - 1;
        while (end >= 0 && padded[end] == 0) end--;
        assertEquals(2, padded[end], "Délimiteur du dernier enregistrement");
        return Arrays.copyOf(padded, end);
    }

    @Test
    void leChiffrementSuitLExempleDeLaRfc8291() throws Exception {
        byte[] uaPublic = WebPush.deviceKey(UA_PUBLIC);
        byte[] auth = WebPush.deviceSecret(AUTH);
        ECPublicKey serverPublic = WebPush.publicKey(WebPush.unb64(AS_PUBLIC));
        KeyPair server = new KeyPair(serverPublic, privateKey(AS_PRIVATE));
        byte[] body = WebPush.encrypt(WebPush.unb64(PLAINTEXT), uaPublic, auth, server, WebPush.unb64(SALT));

        assertArrayEquals(WebPush.unb64(SALT), Arrays.copyOf(body, 16));
        assertArrayEquals(new byte[] {0, 0, 0x10, 0, 65}, Arrays.copyOfRange(body, 16, 21), "rs = 4096, idlen = 65");
        assertArrayEquals(WebPush.unb64(AS_PUBLIC), Arrays.copyOfRange(body, 21, 86));
        assertEquals("When I grow up, I want to be a watermelon",
                new String(decrypt(body, UA_PRIVATE, uaPublic, auth), StandardCharsets.UTF_8));
        assertEquals(BODY, WebPush.b64(body), "Corps identique à l'exemple de la RFC");
    }

    @Test
    void chaqueEnvoiAUnSelEtUneCléNeufs() throws Exception {
        byte[] uaPublic = WebPush.deviceKey(UA_PUBLIC);
        byte[] auth = WebPush.deviceSecret(AUTH);
        byte[] payload = "{\"title\":\"Votre séance du jour vous attend\"}".getBytes(StandardCharsets.UTF_8);
        byte[] first = WebPush.encrypt(payload, uaPublic, auth);
        byte[] second = WebPush.encrypt(payload, uaPublic, auth);
        assertNotEquals(WebPush.b64(first), WebPush.b64(second));
        assertArrayEquals(payload, decrypt(first, UA_PRIVATE, uaPublic, auth));
        assertArrayEquals(payload, decrypt(second, UA_PRIVATE, uaPublic, auth));
        assertThrows(IllegalArgumentException.class, () -> WebPush.encrypt(new byte[WebPush.MAX_PAYLOAD + 1], uaPublic, auth));
    }

    @Test
    void leJetonVapidEstSignéEtBorné() throws Exception {
        WebPush.Keys keys = WebPush.keys(AS_PUBLIC, AS_PRIVATE);
        assertEquals(AS_PUBLIC, keys.publicKey());
        Instant expires = Instant.parse("2026-12-15T21:00:00Z");
        String token = WebPush.token(keys, "https://fcm.googleapis.com", expires, "https://linguakarl.emichfer.org");
        String[] parts = token.split("\\.");
        assertEquals(3, parts.length);
        ObjectMapper json = new ObjectMapper();
        JsonNode header = json.readTree(WebPush.unb64(parts[0]));
        assertEquals("ES256", header.path("alg").asText());
        JsonNode claims = json.readTree(WebPush.unb64(parts[1]));
        assertEquals("https://fcm.googleapis.com", claims.path("aud").asText());
        assertEquals(expires.getEpochSecond(), claims.path("exp").asLong());
        assertEquals("https://linguakarl.emichfer.org", claims.path("sub").asText());
        byte[] signature = WebPush.unb64(parts[2]);
        assertEquals(64, signature.length, "R ‖ S de 32 octets chacun (JWS)");
        Signature verify = Signature.getInstance("SHA256withECDSAinP1363Format");
        verify.initVerify(keys.verifier());
        verify.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertTrue(verify.verify(signature));
        assertEquals("vapid t=" + token + ", k=" + AS_PUBLIC, WebPush.authorization(keys, token));
    }

    @Test
    void desClésQuiNeVontPasEnsembleSontRefusées() {
        assertThrows(IllegalArgumentException.class, () -> WebPush.keys(AS_PUBLIC, UA_PRIVATE), "Pas une paire");
        assertThrows(IllegalArgumentException.class, () -> WebPush.keys("pas-une-cle", AS_PRIVATE));
        assertThrows(IllegalArgumentException.class, () -> WebPush.keys(AS_PUBLIC, "AAAA"));
        byte[] offCurve = WebPush.unb64(UA_PUBLIC);
        offCurve[64] ^= 1;
        assertThrows(IllegalArgumentException.class, () -> WebPush.publicKey(offCurve), "Point hors de la courbe");
        assertThrows(IllegalArgumentException.class, () -> WebPush.deviceSecret("AAAA"));
    }

    @Test
    void seulsLesServicesPushDesNavigateursSontAcceptés() {
        assertTrue(WebPush.allowedEndpoint("https://fcm.googleapis.com/fcm/send/abc:APA91b"));
        assertTrue(WebPush.allowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/gAAAA"));
        assertTrue(WebPush.allowedEndpoint("https://wns2-par02p.notify.windows.com/w/?token=BQYAAA%3d%3d"));
        assertTrue(WebPush.allowedEndpoint("https://web.push.apple.com/QGuQyavXutnMH"));
        assertTrue(WebPush.allowedEndpoint("https://api.push.apple.com/3/device/abc"));
        assertEquals("https://fcm.googleapis.com", WebPush.audience("https://fcm.googleapis.com/fcm/send/abc"));

        assertFalse(WebPush.allowedEndpoint("http://fcm.googleapis.com/fcm/send/abc"), "https seulement");
        assertFalse(WebPush.allowedEndpoint("https://fcm.googleapis.com.evil.example/x"));
        assertFalse(WebPush.allowedEndpoint("https://evil.example/fcm.googleapis.com"));
        assertFalse(WebPush.allowedEndpoint("https://user@fcm.googleapis.com/x"), "Identifiant dans l'adresse");
        assertFalse(WebPush.allowedEndpoint("https://fcm.googleapis.com:8443/x"), "Autre port");
        assertFalse(WebPush.allowedEndpoint("https://notify.windows.com/x"), "Suffixe seul");
        assertFalse(WebPush.allowedEndpoint("https://169.254.169.254/latest"));
        assertFalse(WebPush.allowedEndpoint("https://localhost/x"));
        assertFalse(WebPush.allowedEndpoint("https://fcm.googleapis.com/" + "x".repeat(WebPush.MAX_ENDPOINT)));
        assertFalse(WebPush.allowedEndpoint(null));
        assertFalse(WebPush.allowedEndpoint("pas une adresse"));
    }
}
