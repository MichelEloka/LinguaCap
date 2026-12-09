-- P2 · profil modifiable (EVO-015) : adresse vérifiée recopiée, présentation et photo du compte.
-- Migration additive, compatible avec la version précédente du service Identités pendant le déploiement :
-- colonnes facultatives ou avec valeur par défaut, aucune contrainte existante modifiée. Droits existants suffisants
-- (lingua_identity lit et modifie déjà identity.profiles, db-grants.sql).

alter table identity.profiles
    -- Copie de l'adresse confirmée dans Supabase Auth, recopiée par Identités à chaque /v1/me après un changement
    -- (double confirmation) ; aucun service n'écrit l'adresse dans Supabase Auth.
    add column email text check (email = lower(btrim(email)) and length(email) between 3 and 254),
    -- Présentation : 300 caractères pour un élève (règle du service), 500 pour un professeur.
    add column bio text not null default '' check (length(bio) <= 500),
    -- Photo finalisée par Médias (fichier réencodé à nom aléatoire) et son adresse publique.
    add column photo_id uuid,
    add column photo_url text check (photo_url ~ '^https://[^\s]+$'
                                     or photo_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?/[^\s]*$'),
    add column updated_at timestamptz,
    add constraint profiles_photo_complete check ((photo_id is null) = (photo_url is null));

-- La présentation du professeur est unique : celle du questionnaire d'accueil devient celle du profil.
update identity.profiles p
   set bio = tp.bio
  from identity.teacher_profiles tp
 where tp.profile_id = p.id and tp.bio <> '';

-- Adresse connue à l'activation : celle de l'invitation acceptée, jusqu'à la prochaine connexion vérifiée.
update identity.profiles p
   set email = i.email
  from identity.invitations i
 where i.invited_user_id = p.id and i.accepted_at is not null and p.email is null;

-- Débit des modifications de profil (30 par heure), compté sur les événements du compte.
create index outbox_events_profile_changes_idx on identity.outbox_events (subject_id, occurred_at)
    where type in ('identity.profile_updated', 'identity.teacher_profile_updated');
