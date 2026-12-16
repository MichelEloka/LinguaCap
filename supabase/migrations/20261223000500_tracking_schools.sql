-- EVO-099 à EVO-101 · Écoles dans Suivi : journal « qui a fait quoi », camarades, fil d'école, messages entre élèves,
-- classement par niveau visé (plan .travail/plan-ecoles.md, §4 et §5).
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement (tables nouvelles, colonnes nulles,
-- contraintes élargies) :
-- - tracking.event_log.actor_id : auteur de l'événement (enveloppe « actor », e89df90), null pour un traitement planifié ;
-- - tracking.schools, tracking.school_members : projection des événements d'Identités sur les écoles (plan §1), pour
--   autoriser les routes des écoles sans appeler Identités à chaque requête ; adhésions actives ou en attente seulement ;
-- - tracking.account_flags : élève de moins de 15 ans (identity.learner_under_fifteen_changed, invitation recopiée à
--   l'activation) et supra administrateur (identity.super_admin_claimed, identity.super_admin_transferred), amorcés ici
--   depuis identity.profiles ;
-- - tracking.activity_log : journal « qui a fait quoi », événements des trois producteurs portant un auteur et actions de
--   Suivi (messages, questions, signalements traités, réponses aux avis, fil d'école, messages entre élèves) ; noms
--   figés à l'écriture ; résumé en français, jamais le texte d'un message ; le supra administrateur n'y figure jamais ;
-- - tracking.ranking_settings : élève retiré du classement et de la liste des camarades (PUT /me/ranking) ;
-- - tracking.wall_posts : fil de l'école (masquage par les professeurs de l'école ou l'administration) ;
-- - tracking.peer_messages, tracking.peer_reads : messages entre deux élèves d'une même école et accusés de lecture ;
-- - tracking.encouragements.author_school_name : école du professeur auteur, figée à l'envoi (« Prénom Nom · École ») ;
-- - tracking.reports : cibles « peer_message » et « wall_post » (l'administration lit alors le message signalé).
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) :
-- - **anonymisés** (A) : activity_log (actor_name, learner_name, target_name deviennent « Compte supprimé » et les
--   identifiants passent à null) ;
-- - **effacés** (E) : ses publications du fil (wall_posts), ses messages entre élèves envoyés ou reçus (peer_messages)
--   et leurs accusés (peer_reads), ses adhésions projetées (school_members), son état (account_flags) et son réglage du
--   classement (ranking_settings) ; l'extrait d'un signalement qui citait un message effacé est vidé ;
-- - **gardés** (G) : event_log.actor_id (identifiant seulement), author_school_name (nom d'école).
-- Droits de lingua_tracking aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).
-- Temps réel : signal « school » (fil, membres, réglages, classement) aux membres actifs de l'école, signal « peers »
-- (messages entre élèves, accusés) aux deux élèves ; fil « teacher » : aussi aux professeurs de l'école de l'élève.

alter table tracking.event_log add column actor_id uuid;
create index event_log_identity_subject_idx on tracking.event_log (type, subject_id) where producer = 'identity';

create table tracking.schools (
    id uuid primary key,
    name text not null default '' check (length(name) <= 160),
    status text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
    principal_id uuid,
    wall_enabled boolean not null default true,
    peer_messages boolean not null default true,
    ranking_enabled boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table tracking.school_members (
    school_id uuid not null,
    profile_id uuid not null,
    role text not null check (role in ('principal', 'teacher', 'learner')),
    status text not null check (status in ('pending', 'active')),
    since timestamptz not null default now(),
    primary key (school_id, profile_id)
);
create index school_members_profile_idx on tracking.school_members (profile_id);
create index school_members_active_idx on tracking.school_members (school_id, role) where status = 'active';

create table tracking.account_flags (
    account_id uuid primary key,
    under_15 boolean not null default false,
    super_admin boolean not null default false,
    updated_at timestamptz not null default now()
);
create index account_flags_super_idx on tracking.account_flags (account_id) where super_admin;

-- Amorçage depuis Identités (même base) : moins de 15 ans et supra administrateur actuels.
insert into tracking.account_flags (account_id, under_15, super_admin)
select p.id, coalesce(p.under_15, false), coalesce(p.admin_rank = 'super', false)
from identity.profiles p
where p.under_15 or p.admin_rank = 'super'
on conflict (account_id) do nothing;

create table tracking.activity_log (
    event_id uuid primary key,
    occurred_at timestamptz not null,
    actor_id uuid,                                                    -- null après l'effacement du compte (A)
    actor_name text check (length(actor_name) <= 160),
    actor_role text check (length(actor_role) <= 20),
    actor_school_id uuid,
    learner_id uuid,
    learner_name text check (length(learner_name) <= 160),
    target_id uuid,
    target_name text check (length(target_name) <= 160),
    school_id uuid,
    action text not null check (action ~ '^[a-z]+\.[a-z0-9_]+$' and length(action) <= 80),
    summary text not null check (char_length(btrim(summary)) between 1 and 200),
    admin_only boolean not null default false,
    created_at timestamptz not null default now()
);
create index activity_log_recent_idx on tracking.activity_log (occurred_at desc, event_id desc);
create index activity_log_school_idx on tracking.activity_log (school_id, occurred_at desc) where school_id is not null;
create index activity_log_learner_idx on tracking.activity_log (learner_id, occurred_at desc) where learner_id is not null;
create index activity_log_actor_idx on tracking.activity_log (actor_id, occurred_at desc) where actor_id is not null;
create index activity_log_target_idx on tracking.activity_log (target_id) where target_id is not null;

create table tracking.ranking_settings (
    learner_id uuid primary key,
    hidden boolean not null default false,
    updated_at timestamptz not null default now()
);

create table tracking.wall_posts (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null,
    author_id uuid not null,
    author_role text not null check (author_role in ('principal', 'teacher', 'learner')),
    text text not null check (char_length(btrim(text)) between 1 and 2000),
    client_id uuid not null,
    created_at timestamptz not null default now(),
    hidden_at timestamptz,
    hidden_by uuid,
    unique (author_id, client_id),
    check ((hidden_at is null) = (hidden_by is null))
);
create index wall_posts_school_idx on tracking.wall_posts (school_id, created_at desc, id desc);
create index wall_posts_author_idx on tracking.wall_posts (author_id, created_at desc);

create table tracking.peer_messages (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null,
    sender_id uuid not null,
    recipient_id uuid not null,
    text text not null check (char_length(btrim(text)) between 1 and 2000),
    client_id uuid not null,
    sent_at timestamptz not null default now(),
    hidden_at timestamptz,
    hidden_by uuid,
    unique (sender_id, client_id),
    check (sender_id <> recipient_id),
    check ((hidden_at is null) = (hidden_by is null))
);
create index peer_messages_pair_idx on tracking.peer_messages
    (least(sender_id, recipient_id), greatest(sender_id, recipient_id), sent_at desc, id desc);
create index peer_messages_sender_idx on tracking.peer_messages (sender_id, sent_at desc);
create index peer_messages_recipient_idx on tracking.peer_messages (recipient_id, sent_at desc);

create table tracking.peer_reads (
    reader_id uuid not null,
    other_id uuid not null,
    read_until timestamptz not null,
    updated_at timestamptz not null default now(),
    primary key (reader_id, other_id)
);
create index peer_reads_other_idx on tracking.peer_reads (other_id);

alter table tracking.encouragements add column author_school_name text check (length(author_school_name) <= 160);

-- Signalements : un message entre élèves ou une publication du fil de l'école.
alter table tracking.reports drop constraint reports_target_kind_check;
alter table tracking.reports
    add constraint reports_target_kind_check
        check (target_kind in ('activity', 'message', 'question_message', 'screen', 'feature', 'peer_message', 'wall_post')),
    add column peer_message_id uuid,
    add column wall_post_id uuid,
    add constraint reports_peer_message_check check ((target_kind = 'peer_message') = (peer_message_id is not null)),
    add constraint reports_wall_post_check check ((target_kind = 'wall_post') = (wall_post_id is not null));
create index reports_peer_message_idx on tracking.reports (peer_message_id) where peer_message_id is not null;
create index reports_wall_post_idx on tracking.reports (wall_post_id) where wall_post_id is not null;

revoke all on tracking.schools, tracking.school_members, tracking.account_flags, tracking.activity_log,
    tracking.ranking_settings, tracking.wall_posts, tracking.peer_messages, tracking.peer_reads
    from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.schools, tracking.school_members, tracking.account_flags,
            tracking.activity_log, tracking.ranking_settings, tracking.wall_posts, tracking.peer_messages,
            tracking.peer_reads to lingua_tracking;
    end if;
end;
$$;

-- Membres actifs d'une école (signal « school »).
create function lingua_realtime.school_audience(school uuid) returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select coalesce(array_agg(m.profile_id), '{}') from tracking.school_members m
    where m.school_id = $1 and m.status = 'active'
$$;
revoke all on function lingua_realtime.school_audience(uuid) from public, anon, authenticated;

-- Messagerie : le fil « teacher » d'un élève d'une école active parvient aussi aux professeurs de son école (ils y
-- écrivent). Le reste est inchangé (20261218000300).
create or replace function lingua_realtime.thread_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
    other uuid[];
begin
    for item in execute tg_argv[0] loop
        other := case item.channel
            when 'teacher' then array(
                select c.teacher_id from tracking.learner_contacts c where c.learner_id = item.learner_id
                union select t.profile_id from tracking.school_members l
                      join tracking.schools s on s.id = l.school_id and s.status = 'active'
                      join tracking.school_members t on t.school_id = l.school_id and t.status = 'active'
                           and t.role in ('principal', 'teacher')
                      where l.profile_id = item.learner_id and l.role = 'learner' and l.status = 'active')
            when 'reviewer' then array(select c.reviewer_id from tracking.learner_contacts c where c.learner_id = item.learner_id)
            when 'follower' then array[item.follower_id]
            else '{}'::uuid[] end;
        perform lingua_realtime.publish(array[item.learner_id, item.actor_id] || other || lingua_realtime.admins(),
            'messages', item.learner_id);
    end loop;
    return null;
exception when others then
    return null;
end;
$$;
revoke all on function lingua_realtime.thread_changed() from public, anon, authenticated;

-- Fil de l'école : membres actifs et administration.
select lingua_realtime.watch('tracking.wall_posts', 'changed',
    array['school', 'admins', 'select array_agg(distinct x) from changed w
      cross join unnest(lingua_realtime.school_audience(w.school_id)) as x']);
-- Adhésions, école (nom, réglages, état) et classement : membres de l'école (et le membre qui part).
select lingua_realtime.watch('tracking.school_members', 'changed',
    array['school', 'users', 'select array_agg(distinct x) from (select c.profile_id as x from changed c
      union select y from changed c cross join unnest(lingua_realtime.school_audience(c.school_id)) as y) as ids']);
select lingua_realtime.watch('tracking.schools', 'changed',
    array['school', 'users', 'select array_agg(distinct x) from changed s
      cross join unnest(lingua_realtime.school_audience(s.id)) as x']);
select lingua_realtime.watch('tracking.ranking_settings', 'changed',
    array['school', 'users', 'select array_agg(distinct x) from (select r.learner_id as x from changed r
      union select y from changed r join tracking.school_members m on m.profile_id = r.learner_id and m.status = ''active''
      cross join unnest(lingua_realtime.school_audience(m.school_id)) as y) as ids']);
-- Messages entre élèves et accusés de lecture : les deux élèves.
select lingua_realtime.watch('tracking.peer_messages', 'changed',
    array['peers', 'users', 'select array_agg(distinct x) from changed cross join unnest(array[sender_id, recipient_id]) as x']);
select lingua_realtime.watch('tracking.peer_reads', 'changed',
    array['peers', 'users', 'select array_agg(distinct x) from changed cross join unnest(array[reader_id, other_id]) as x']);
