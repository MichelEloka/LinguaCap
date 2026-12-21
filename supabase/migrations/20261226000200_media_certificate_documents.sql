-- EVO-109 · scans des certificats de langue externes des professeurs (Goethe, telc, ÖSD, TestDaF, DSH, autre).
--
-- Même espace privé que les pièces d'identité des suiveurs (linguacap-identity-documents, EVO-102), mêmes règles :
-- réservation de 30 minutes, dépôt direct du navigateur avec le jeton de l'auteur, contrôle du type réel lu dans les
-- octets par Médias, lecture par l'administration seule (droit certificates.verify contrôlé par Identités) avec une
-- autorisation de 60 secondes, fichier effacé par Identités dès la décision ou le retrait.
-- purpose distingue les deux usages : identity (pièce d'identité d'un suiveur) ou certificate (scan d'un certificat).
-- Une pièce d'identité reçue jamais rattachée est retirée à 31 jours (traitement quotidien) ; un scan de certificat
-- attend, lui, la décision de l'administration, sans délai : Identités le retire à la décision, au retrait ou quand
-- le dépôt n'a jamais été finalisé.
-- Sort à l'effacement d'un compte (EVO-049) : inchangé, E (fichiers listés par Médias, effacés par Identités, lignes
-- supprimées par Médias).
-- Additive : colonne avec valeur par défaut ; l'ancien service Médias ne la lit pas (ses pièces restent identity).

alter table media.identity_documents
    add column purpose text not null default 'identity'
        constraint identity_documents_purpose_check check (purpose in ('identity', 'certificate'));
