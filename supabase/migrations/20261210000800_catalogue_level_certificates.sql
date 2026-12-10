-- Équivalences avec les certificats connus (EVO-019) : liste ordonnée, portée par le niveau du catalogue, des examens
-- reconnus qui visent ou couvrent ce niveau, entrée par entrée {name, issuer, coverage: "level" | "range", note}. Ni lien
-- ni logo. Toujours affichée comme indicative, avec « LinguaCap n’est affilié à aucun organisme certificateur ».
-- Une équivalence décrit le niveau, pas une version du cours : elle se corrige à tout moment dans l'éditeur
-- (PUT /v1/catalogue/levels/{id}, champ certificates ; un champ absent laisse la liste inchangée, ce que font l'import
-- et le déplacement d'un niveau) et elle est servie avec les niveaux (GET /v1/languages, GET /v1/public/languages,
-- GET /v1/catalogue/levels). Contrôle détaillé des entrées dans le service (LevelCertificates : 12 entrées, intitulés
-- uniques, longueurs) ; la base borne la forme et la taille.
-- Additif : la version précédente du service ne lit pas la colonne.
-- Droits : lingua_catalogue modifie déjà catalogue.levels (db-grants.sql) ; aucun droit nouveau.
-- Effacement d'un compte (EVO-049) : aucune donnée personnelle.

alter table catalogue.levels
    add column certificates jsonb not null default '[]'
        constraint levels_certificates_check check (jsonb_typeof(certificates) = 'array'
            and jsonb_array_length(certificates) <= 12 and octet_length(certificates::text) <= 4096);

-- Allemand, A1 à B2 : intitulés stables et publics seulement (plan vague 3, §6.4). Les lignes « à vérifier » (versions
-- pour les jeunes, DTZ, déclinaisons professionnelles, correspondance exacte des niveaux TDN) ne sont pas posées : le
-- responsable produit les contrôle sur le site de l'organisme, puis les saisit dans l'éditeur. TestDaF ne couvre que
-- B2 à C1 : il n'est cité qu'au B2, en « range ». Une liste déjà remplie par un éditeur n'est jamais remplacée.
update catalogue.levels set certificates = '[
    {"name": "Goethe-Zertifikat A1: Start Deutsch 1", "issuer": "Goethe-Institut", "coverage": "level", "note": ""},
    {"name": "telc Deutsch A1", "issuer": "telc", "coverage": "level", "note": ""},
    {"name": "ÖSD Zertifikat A1", "issuer": "ÖSD", "coverage": "level", "note": ""}]'::jsonb
 where language_id = 'de' and code = 'A1' and certificates = '[]'::jsonb;

update catalogue.levels set certificates = '[
    {"name": "Goethe-Zertifikat A2", "issuer": "Goethe-Institut", "coverage": "level", "note": ""},
    {"name": "telc Deutsch A2", "issuer": "telc", "coverage": "level", "note": ""},
    {"name": "ÖSD Zertifikat A2", "issuer": "ÖSD", "coverage": "level", "note": ""}]'::jsonb
 where language_id = 'de' and code = 'A2' and certificates = '[]'::jsonb;

update catalogue.levels set certificates = '[
    {"name": "Goethe-Zertifikat B1", "issuer": "Goethe-Institut", "coverage": "level", "note": ""},
    {"name": "telc Deutsch B1", "issuer": "telc", "coverage": "level", "note": ""},
    {"name": "ÖSD Zertifikat B1", "issuer": "ÖSD", "coverage": "level", "note": ""}]'::jsonb
 where language_id = 'de' and code = 'B1' and certificates = '[]'::jsonb;

update catalogue.levels set certificates = '[
    {"name": "Goethe-Zertifikat B2", "issuer": "Goethe-Institut", "coverage": "level", "note": ""},
    {"name": "telc Deutsch B2", "issuer": "telc", "coverage": "level", "note": ""},
    {"name": "ÖSD Zertifikat B2", "issuer": "ÖSD", "coverage": "level", "note": ""},
    {"name": "TestDaF", "issuer": "TestDaF-Institut", "coverage": "range",
     "note": "Couvre les niveaux B2 à C1 ; le résultat s’exprime en niveaux TDN 3 à 5"}]'::jsonb
 where language_id = 'de' and code = 'B2' and certificates = '[]'::jsonb;
