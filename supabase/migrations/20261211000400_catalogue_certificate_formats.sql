-- Formats des certificats (EVO-020, EVO-021) · champ facultatif « format » des équivalences de niveau
-- (catalogue.levels.certificates, EVO-019) : famille d'examens blancs qui prépare à ce certificat (goethe, telc, osd,
-- testdaf). Il relie un certificat aux sujets blancs dont le format le prépare (exam_variants.format.prepares) et à
-- l'objectif « certificat » d'un parcours. Contrôlé par le service (LevelCertificates : ^[a-z]{2,20}$), facultatif ; un
-- certificat sans famille connue n'en porte pas.
-- Données : l'allemand reçoit la famille de chaque équivalence d'après son organisme (Goethe-Institut, telc, ÖSD,
-- TestDaF-Institut). Une entrée qui porte déjà un format (saisie d'un éditeur) n'est jamais remplacée ; l'ordre des
-- entrées est gardé ; une liste qui dépasserait la borne de la colonne (4 Ko) reste telle quelle.
-- Compatible avec la version précédente du service : LevelCertificates.read ne lit que name, issuer, coverage et note
-- et ignore une clé inconnue (vérifié avant la migration) ; la colonne garde sa contrainte de forme.
-- Droits : lingua_catalogue modifie déjà catalogue.levels (db-grants.sql) ; aucun droit nouveau.
-- Effacement d'un compte (EVO-049) : aucune donnée personnelle (contenu du catalogue) ; sort G.

with formatted as (
    select l.id,
           (select jsonb_agg(case
                       when jsonb_typeof(entry) <> 'object' or entry ? 'format' then entry
                       when entry->>'issuer' = 'Goethe-Institut' then entry || '{"format": "goethe"}'::jsonb
                       when entry->>'issuer' = 'telc' then entry || '{"format": "telc"}'::jsonb
                       when entry->>'issuer' = 'ÖSD' then entry || '{"format": "osd"}'::jsonb
                       when entry->>'issuer' = 'TestDaF-Institut' then entry || '{"format": "testdaf"}'::jsonb
                       else entry end order by position)
              from jsonb_array_elements(l.certificates) with ordinality as item(entry, position)) as certificates
    from catalogue.levels l
    where l.language_id = 'de' and jsonb_array_length(l.certificates) > 0
)
update catalogue.levels l set certificates = formatted.certificates
  from formatted
 where l.id = formatted.id
   and formatted.certificates is distinct from l.certificates
   and octet_length(formatted.certificates::text) <= 4096;
