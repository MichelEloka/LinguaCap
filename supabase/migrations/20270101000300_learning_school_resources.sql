-- EVO-126 · Ressources partagées entre les professeurs d'une école (Apprentissage), plan .travail/plan-classes-jeux.md
-- §2.1 et §2.3. Additif et compatible avec la version précédente d'Apprentissage pendant le déploiement (colonnes
-- facultatives ou à valeur par défaut, table neuve) : l'ancien service ignore les nouvelles colonnes.
-- - learning.teacher_resources : school_id (ressource de l'école : tout professeur actif de l'école la lit, la modifie,
--   l'ajoute à un parcours et la propose ; null : ressource personnelle), shared_at et shared_by (partage), updated_by
--   (dernier auteur d'une modification), version (contrôle de concurrence : un PUT d'une ressource d'école porte la
--   version lue, 409 si elle est dépassée), author_name et updated_by_name (noms figés à l'écriture, « Compte supprimé »
--   après l'effacement). Rien n'est partagé d'office : les ressources existantes restent personnelles.
-- - learning.teacher_resource_revisions : historique d'une ressource (une version par changement : created, edited,
--   shared, unshared, archived, duplicated), auteur (edited_by, editor_name) et contenu à ce moment (snapshot : genre,
--   titre, consigne, lien, fichier, niveau, minutes). Les ressources existantes reçoivent leur version 1 (created).
-- - temps réel (genre « resources ») : l'auteur, les professeurs de l'école d'une ressource partagée et l'administration.
-- Sort à l'effacement d'un compte (route interne /v1/internal/learning/erasure) :
-- - ressource personnelle : **effacée** (E) avec son historique (citations renommées « Ressource retirée ») ;
-- - ressource d'école : **gardée** (G : owner_id, shared_by, updated_by et edited_by restent des identifiants) ; ses
--   noms figés (author_name, updated_by_name, editor_name) deviennent « Compte supprimé » (A).
-- Droits de lingua_learning aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

alter table learning.teacher_resources
    add column school_id uuid,
    add column shared_at timestamptz,
    add column shared_by uuid,
    add column updated_by uuid,
    add column version integer not null default 1 constraint teacher_resources_version_check check (version > 0),
    add column author_name text constraint teacher_resources_author_name_check check (length(author_name) <= 160),
    add column updated_by_name text constraint teacher_resources_updated_by_name_check check (length(updated_by_name) <= 160),
    add constraint teacher_resources_shared_check check ((school_id is null) = (shared_at is null));
create index teacher_resources_school_idx on learning.teacher_resources (school_id, updated_at desc)
    where school_id is not null and archived_at is null;

-- Noms figés des auteurs actuels (même base que les profils d'Identités).
update learning.teacher_resources r set author_name = left(p.display_name, 160)
from identity.profiles p where p.id = r.owner_id and r.author_name is null;

create table learning.teacher_resource_revisions (
    id uuid primary key default gen_random_uuid(),
    resource_id uuid not null references learning.teacher_resources (id),
    version integer not null check (version > 0),
    edited_by uuid not null,
    editor_name text check (length(editor_name) <= 160),
    edited_at timestamptz not null default now(),
    change text not null check (change in ('created', 'edited', 'shared', 'unshared', 'archived', 'duplicated')),
    snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
    unique (resource_id, version)
);
create index teacher_resource_revisions_editor_idx on learning.teacher_resource_revisions (edited_by);
revoke all on learning.teacher_resource_revisions from public, anon, authenticated;

insert into learning.teacher_resource_revisions (resource_id, version, edited_by, editor_name, edited_at, change, snapshot)
select r.id, 1, r.owner_id, r.author_name, r.created_at, 'created',
       jsonb_build_object('kind', r.kind, 'title', r.title, 'instructions', r.instructions, 'url', r.url,
                          'fileId', r.file_id, 'levelCode', r.level_code, 'estimatedMinutes', r.estimated_minutes)
from learning.teacher_resources r
on conflict (resource_id, version) do nothing;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update, delete on learning.teacher_resource_revisions to lingua_learning;
    end if;
end $$;

-- Temps réel : l'auteur, les professeurs actifs de l'école d'une ressource partagée et l'administration.
select lingua_realtime.watch('learning.teacher_resources', 'changed',
    array['resources', 'admins', 'select array_agg(distinct x) from (select c.owner_id as x from changed c
      union select t.profile_id from changed c join tracking.school_members t on t.school_id = c.school_id
        and t.status = ''active'' and t.role in (''principal'', ''teacher'')) as ids']);
