-- EVO-144 · « L'équipe LinguaKlar » écrit à tout compte ; EVO-145 · conversations en trois onglets.
--
-- 1. Fil « team » de tout compte : tracking.encouragements.learner_id désigne le titulaire du fil, élève ou non
--    (professeur, principal d'école, suiveur, personnel ; jamais un administrateur, qui fait partie de l'équipe). Le
--    titulaire qui n'est pas élève écrit avec le rôle d'auteur « account », seulement dans son fil de l'équipe. Les
--    anciennes versions de Suivi n'écrivent jamais ce rôle (aucune ligne existante ne change).
-- 2. Droit « messages.team » (Écrire aux utilisateurs, Identités 20270110000100) projeté dans tracking.account_flags
--    (team_writer) : d'après /v1/me de l'administrateur à chacune de ses requêtes et d'après les événements
--    identity.rights_changed, identity.admin_rank_changed, identity.role_changed, identity.super_admin_*. Il décide qui
--    reçoit sur son appareil les messages écrits à l'équipe ; le droit d'écrire, lui, est relu en direct chez Identités.
--    Amorçage : supra et chef administrateurs actuels (droit d'office), et tout écart déjà donné.
-- 3. File des envois push (20261218000100) : message de l'équipe au titulaire du fil, quel qu'il soit ; message du
--    titulaire (élève ou autre compte) aux administrateurs qui ont le droit messages.team seulement.
-- 4. Messages entre élèves (20261228000200) : le lien de l'envoi push ouvre la conversation dans « Messages », onglet
--    « Personnes » (/espace/messages?onglet=personnes&eleve=<auteur>).
-- 5. Non-lus du fil de l'école (onglet « École ») : tracking.school_wall_reads, jusqu'où chaque membre a lu le fil.
--    Effacement d'un compte : ses lignes supprimées (sort E) ; d'une école : ses lignes supprimées avec ses messages.
--
-- Additif : contraintes élargies, colonne à valeur par défaut, table nouvelle, fonctions remplacées à l'identique hors
-- règles décrites. Droits : tracking.school_wall_reads à lingua_tracking (aussi dans infra/pilot/db-grants.sql).

-- 1. Rôle d'auteur « account » ---------------------------------------------------------------------------------------
alter table tracking.encouragements drop constraint encouragements_author_role_check;
alter table tracking.encouragements drop constraint encouragements_author_check;
alter table tracking.encouragements
    add constraint encouragements_author_role_check
        check (author_role in ('learner', 'teacher', 'reviewer', 'admin', 'follower', 'account')),
    add constraint encouragements_author_check check ((author_role in ('learner', 'account')) = (author_id = learner_id)),
    add constraint encouragements_account_check check (author_role <> 'account' or channel = 'team');

-- 2. Droit messages.team projeté ---------------------------------------------------------------------------------------
alter table tracking.account_flags add column team_writer boolean not null default false;
create index account_flags_team_writer_idx on tracking.account_flags (account_id) where team_writer;

insert into tracking.account_flags (account_id, team_writer)
select p.id, true
from identity.profiles p
where p.role = 'admin' and p.status = 'active'
  and (p.admin_rank in ('super', 'chief')
       and not exists (select 1 from identity.account_rights r
                       where r.profile_id = p.id and r.right_name = 'messages.team' and not r.granted)
       or exists (select 1 from identity.account_rights r
                  where r.profile_id = p.id and r.right_name = 'messages.team' and r.granted))
on conflict (account_id) do update set team_writer = true, updated_at = now();

-- 3. Envois push des messages ------------------------------------------------------------------------------------------
create or replace function tracking.queue_message_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, message_id, to_learner)
    select m.recipient, m.id, m.to_learner from (
        -- Professeur, correcteur, suiveur ou équipe : au titulaire du fil (élève, ou tout compte pour le fil de l'équipe).
        select a.id, a.author_id, a.learner_id as recipient, true as to_learner
        from added a where a.hidden_at is null and a.author_role not in ('learner', 'account')
        union all
        select a.id, a.author_id,
               case a.channel when 'teacher' then c.teacher_id when 'reviewer' then c.reviewer_id else a.follower_id end,
               false
        from added a left join tracking.learner_contacts c on c.learner_id = a.learner_id
        where a.hidden_at is null and a.author_role = 'learner' and a.channel in ('teacher', 'reviewer', 'follower')
        union all
        -- Le titulaire écrit à l'équipe : aux administrateurs qui écrivent aux utilisateurs (droit messages.team).
        select a.id, a.author_id, p.id, false
        from added a
        join tracking.people p on p.role = 'admin'
        join tracking.account_flags f on f.account_id = p.id and f.team_writer
        where a.hidden_at is null and a.author_role in ('learner', 'account') and a.channel = 'team'
    ) m
    where m.recipient is not null and m.recipient <> m.author_id
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = m.recipient);
    return null;
end;
$$;

-- 4. Messages entre élèves : la conversation dans « Messages » ---------------------------------------------------------
create or replace function tracking.queue_peer_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, kind, title, body, link)
    select a.recipient_id, 'peer_message',
           left('Nouveau message de ' || coalesce(nullif(btrim(p.display_name), ''), 'un camarade'), 160),
           'Ouvrez vos messages pour le lire et répondre.',
           '/espace/messages?onglet=personnes&eleve=' || a.sender_id::text
    from added a left join tracking.people p on p.id = a.sender_id
    where a.hidden_at is null
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = a.recipient_id);
    return null;
end;
$$;

-- 5. Lecture du fil de l'école -----------------------------------------------------------------------------------------
create table tracking.school_wall_reads (
    school_id uuid not null,
    reader_id uuid not null,
    read_until timestamptz not null,
    updated_at timestamptz not null default now(),
    primary key (school_id, reader_id)
);
create index school_wall_reads_reader_idx on tracking.school_wall_reads (reader_id);

revoke all on tracking.school_wall_reads from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.school_wall_reads to lingua_tracking;
    end if;
end;
$$;
