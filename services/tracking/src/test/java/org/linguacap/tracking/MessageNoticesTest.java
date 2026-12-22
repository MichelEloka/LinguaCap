package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Avis de la messagerie (EVO-145) : genres écrits en entier dans une catégorie connue, liens précis (le groupe, l'onglet
 * « Groupes », la conversation d'un camarade, le fil de l'école), nom du groupe borné.
 */
class MessageNoticesTest {
    private static final UUID GROUP = UUID.fromString("00000000-0000-4000-8000-0000000a0001");

    @Test
    void lesGenresSontÉcritsEnEntierDansLeurCatégorie() {
        assertEquals("group_added", MessageNotices.ADDED_KIND);
        assertEquals("group_removed", MessageNotices.REMOVED_KIND);
        assertEquals("account_message_hidden", MessageNotices.HIDDEN_KIND);
        assertEquals("school_post_hidden", MessageNotices.WALL_HIDDEN_KIND, "Même genre que la modération de l'école");
        // Catégories non masquables : « group » comme les messages des groupes, « account » pour la modération.
        assertTrue(!ExchangeRules.AVIS_KINDS.contains("group") && !ExchangeRules.AVIS_KINDS.contains("account"));
    }

    @Test
    void lesLiensOuvrentLeGroupeOuLOngletDesGroupes() {
        assertEquals("/espace/messages?onglet=groupes&groupe=" + GROUP, MessageNotices.groupLink(GROUP));
        assertEquals("/espace/messages?onglet=groupes", MessageNotices.GROUPS_LINK);
        assertEquals("/espace/messages?onglet=groupes", ReportRules.GROUPS_LINK);
        assertEquals("/espace/messages?onglet=personnes", ReportRules.PEERS_LINK);
        assertEquals("/espace/messages?onglet=ecole", MessageNotices.WALL_LINK);
    }

    @Test
    void leNomDuGroupeEstCitéEtBorné() {
        assertEquals("« Révisions du jeudi »", MessageNotices.groupName("  Révisions du jeudi "));
        assertEquals("« Groupe »", MessageNotices.groupName(" "));
        String long_ = "x".repeat(80);
        assertEquals(64, MessageNotices.groupName(long_).codePointCount(0, MessageNotices.groupName(long_).length()),
                "60 caractères au plus, guillemets compris à part");
    }
}
