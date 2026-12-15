-- EVO-065 · Temps réel. Chaque écriture qui compte pour quelqu'un lui envoie un signal « ceci a changé » par Supabase
-- Realtime (diffusion depuis la base, canaux privés) : l'interface relit alors seulement ce qui a changé, sans
-- interrogation périodique ni rechargement de page.
--
-- - Un canal privé par compte, « user:<id> » ; la politique linguacap_own_topic de realtime.messages n'y admet que le
--   compte lui-même (auth.uid()). Aucun autre canal n'est ouvert.
-- - Signal sans contenu : { kind, learner?, types? } (genre de donnée, élève concerné, types d'événements métier). Ni texte,
--   ni nom, ni note : l'écran relit la donnée par l'API, avec ses droits habituels.
-- - Déclencheurs par instruction (tables de transition « changed », et « previous » pour une mise à jour) : une écriture en
--   lot (avis marqués lus, rappels du traitement périodique) envoie un seul signal par destinataire.
-- - Destinataires : users (comptes désignés), admins (administration + comptes désignés), team (élève, professeur,
--   correcteur, administration), family (team + suiveurs), d'après les projections de Suivi (learner_contacts, people).
-- - Sans Realtime (base locale sans le service, fonction realtime.send absente) : rien n'est envoyé. Une erreur d'envoi
--   n'annule jamais l'écriture métier.
-- - lingua_realtime.ensure() pose la politique dès que realtime.messages existe : ici, puis à chaque traitement
--   périodique de Suivi (Realtime peut créer sa table après les migrations, en local).
-- - lingua_realtime.outbox_pending() : Suivi sait sans lire les tables des autres services qu'un événement attend son
--   import, et le rattrape dès qu'un écran le consulte (avis et projections en quelques secondes).
-- - Pour une fonctionnalité nouvelle : select lingua_realtime.watch('<table>', 'changed', array['<genre>', '<public>',
--   '<requête sur changed rendant un uuid[]>']) ; l'interface relit les écrans abonnés à ce genre.
-- Droits : USAGE sur le schéma et EXECUTE sur ensure() et outbox_pending() à lingua_tracking (aussi dans
-- infra/pilot/db-grants.sql) ; aucune table nouvelle.

create schema if not exists lingua_realtime;
revoke all on schema lingua_realtime from public, anon, authenticated;

-- Envoi d'un signal à chaque destinataire (canal privé user:<id>), si Realtime est là.
create function lingua_realtime.publish(recipients uuid[], kind text, learner uuid default null, types text[] default null)
    returns void
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    recipient uuid;
    payload jsonb;
begin
    if recipients is null or cardinality(recipients) = 0
       or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
        return;
    end if;
    payload := jsonb_strip_nulls(jsonb_build_object('kind', kind, 'learner', learner, 'types', to_jsonb(types)));
    for recipient in select distinct r from unnest(recipients) as r where r is not null loop
        execute 'select realtime.send($1, $2, $3, true)' using payload, 'change', 'user:' || recipient::text;
    end loop;
exception when others then
    -- Le temps réel ne fait jamais échouer l'écriture : l'écran se remet à jour à son prochain affichage.
    return;
end;
$$;

create function lingua_realtime.admins() returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select coalesce(array_agg(p.id), '{}') from tracking.people p where p.role = 'admin'
$$;

-- Élève, professeur référent, correcteur désigné, administration ; suiveurs actifs si followers.
create function lingua_realtime.audience(learner uuid, followers boolean) returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select array(
        select $1
        union select c.teacher_id from tracking.learner_contacts c where c.learner_id = $1 and c.teacher_id is not null
        union select c.reviewer_id from tracking.learner_contacts c where c.learner_id = $1 and c.reviewer_id is not null
        union select f.id from tracking.learner_contacts c cross join unnest(c.follower_ids) as f(id)
              where $2 and c.learner_id = $1
        union select p.id from tracking.people p where p.role = 'admin'
    )
$$;

-- Déclencheur générique : tg_argv[0] genre, tg_argv[1] public (users, admins, team, family), tg_argv[2] requête sur
-- « changed » (et « previous » pour une mise à jour) qui rend un uuid[] : comptes (users, admins) ou élèves (team, family).
create function lingua_realtime.changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    ids uuid[];
    id uuid;
begin
    execute tg_argv[2] into ids;
    if tg_argv[1] = 'users' then
        perform lingua_realtime.publish(ids, tg_argv[0]);
    elsif tg_argv[1] = 'admins' then
        perform lingua_realtime.publish(lingua_realtime.admins() || coalesce(ids, '{}'), tg_argv[0]);
    else
        foreach id in array coalesce(ids, '{}') loop
            perform lingua_realtime.publish(lingua_realtime.audience(id, tg_argv[1] = 'family'), tg_argv[0], id);
        end loop;
    end if;
    return null;
exception when others then
    return null;
end;
$$;

-- Tables de sortie des services : un signal « learner » par élève, avec les types d'événements (séance terminée, planning
-- validé, copie corrigée…), à l'élève, son équipe, ses suiveurs et l'administration.
create function lingua_realtime.outbox_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
begin
    for item in
        select o.learner_id, array_agg(distinct o.type order by o.type) as types
        from changed o where o.learner_id is not null group by o.learner_id
    loop
        perform lingua_realtime.publish(lingua_realtime.audience(item.learner_id, true), 'learner', item.learner_id, item.types);
    end loop;
    return null;
exception when others then
    return null;
end;
$$;

-- Messagerie : les deux côtés du fil (élève ; professeur, correcteur, administration ou suiveur selon le canal) et
-- l'auteur ou le lecteur. tg_argv[0] : requête sur « changed » qui rend (learner_id, channel, follower_id, actor_id).
create function lingua_realtime.thread_changed() returns trigger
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
            when 'teacher' then array(select c.teacher_id from tracking.learner_contacts c where c.learner_id = item.learner_id)
            when 'reviewer' then array(select c.reviewer_id from tracking.learner_contacts c where c.learner_id = item.learner_id)
            when 'follower' then array[item.follower_id]
            else lingua_realtime.admins() end;
        perform lingua_realtime.publish(array[item.learner_id, item.actor_id] || other, 'messages', item.learner_id);
    end loop;
    return null;
exception when others then
    return null;
end;
$$;

-- Pose des déclencheurs d'une table : un par opération, par instruction, avec ses tables de transition.
create function lingua_realtime.watch(target regclass, handler text, args text[],
                                      events text[] default array['insert', 'update', 'delete'])
    returns void
    language plpgsql
    set search_path = ''
as $$
declare
    event text;
begin
    foreach event in array events loop
        execute format('drop trigger if exists %I on %s', 'realtime_' || event, target);
        execute format('create trigger %I after %s on %s referencing %s for each statement execute function lingua_realtime.%I(%s)',
            'realtime_' || event, event, target,
            case event when 'insert' then 'new table as changed' when 'update' then 'old table as previous new table as changed'
                       else 'old table as changed' end,
            handler, coalesce((select string_agg(quote_literal(a), ', ') from unnest(args) as a), ''));
    end loop;
end;
$$;

-- Politique du canal privé : chaque compte n'écoute que « user:<son id> ». Sans effet tant que Realtime n'a pas créé sa
-- table ; un refus (droits) est signalé sans bloquer la migration.
create function lingua_realtime.ensure() returns boolean
    language plpgsql
    security definer
    set search_path = ''
as $$
begin
    if to_regclass('realtime.messages') is null or to_regprocedure('realtime.topic()') is null
       or to_regprocedure('auth.uid()') is null then
        return false;
    end if;
    if not exists (select 1 from pg_catalog.pg_policies
                   where schemaname = 'realtime' and tablename = 'messages' and policyname = 'linguacap_own_topic') then
        execute $policy$
            create policy linguacap_own_topic on realtime.messages for select to authenticated
            using (realtime.messages.extension = 'broadcast'
                   and (select realtime.topic()) = 'user:' || (select auth.uid())::text)
        $policy$;
    end if;
    return true;
exception when others then
    raise warning 'Politique temps réel non posée (SQLSTATE %)', sqlstate;
    return false;
end;
$$;

-- Événements pas encore importés par Suivi (projections ou avis), transactions terminées seulement, comme sa lecture.
create function lingua_realtime.outbox_pending() returns boolean
    language sql
    stable
    security definer
    set search_path = ''
as $$
    with cursors as (
        select p.producer,
               coalesce(c.last_tx, 0) as c_tx, coalesce(c.last_sequence, 0) as c_seq,
               coalesce(n.last_tx, 0) as n_tx, coalesce(n.last_sequence, 0) as n_seq
        from (values ('identity'), ('learning'), ('assessment')) as p(producer)
        left join tracking.checkpoints c on c.producer = p.producer
        left join tracking.notification_cursors n on n.producer = p.producer
    ), low as (
        select producer,
               case when (c_tx, c_seq) <= (n_tx, n_seq) then c_tx else n_tx end as tx,
               case when (c_tx, c_seq) <= (n_tx, n_seq) then c_seq else n_seq end as seq
        from cursors
    )
    select exists (select 1 from low l join identity.outbox_events o on l.producer = 'identity'
                   and (o.tx, o.sequence) > (l.tx::text::xid8, l.seq) and o.tx < pg_snapshot_xmin(pg_current_snapshot()))
        or exists (select 1 from low l join learning.outbox_events o on l.producer = 'learning'
                   and (o.tx, o.sequence) > (l.tx::text::xid8, l.seq) and o.tx < pg_snapshot_xmin(pg_current_snapshot()))
        or exists (select 1 from low l join assessment.outbox_events o on l.producer = 'assessment'
                   and (o.tx, o.sequence) > (l.tx::text::xid8, l.seq) and o.tx < pg_snapshot_xmin(pg_current_snapshot()))
$$;

revoke all on all functions in schema lingua_realtime from public, anon, authenticated;

-- Avis, réglages des avis.
select lingua_realtime.watch('tracking.notifications', 'changed',
    array['notifications', 'users', 'select array_agg(distinct recipient_id) from changed']);
select lingua_realtime.watch('tracking.notification_settings', 'changed',
    array['notifications', 'users', 'select array_agg(distinct user_id) from changed']);

-- Messagerie (messages, accusés « Lu »).
select lingua_realtime.watch('tracking.encouragements', 'thread_changed',
    array['select distinct learner_id, channel, follower_id, author_id as actor_id from changed']);
select lingua_realtime.watch('tracking.message_reads', 'thread_changed',
    array['select distinct learner_id, channel, null::uuid as follower_id, reader_id as actor_id from changed']);
select lingua_realtime.watch('tracking.follower_message_reads', 'thread_changed',
    array['select distinct learner_id, ''follower''::text as channel, follower_id, reader_id as actor_id from changed']);

-- Questions sur le cours.
select lingua_realtime.watch('tracking.course_questions', 'changed',
    array['questions', 'team', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('tracking.course_question_messages', 'changed',
    array['questions', 'team', 'select array_agg(distinct q.learner_id) from changed m join tracking.course_questions q on q.id = m.question_id']);

-- Élèves en alerte : seulement quand l'alerte change vraiment (le contrôle périodique la réécrit à l'identique).
select lingua_realtime.watch('tracking.alerts', 'changed',
    array['alerts', 'team', 'select array_agg(distinct learner_id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('tracking.alerts', 'changed',
    array['alerts', 'team', 'select array_agg(distinct c.learner_id) from changed c join previous b on b.id = c.id
      where (c.status, c.reason, c.late_sessions, c.next_milestone, c.next_milestone_due_at, c.midterm_overdue, c.encouraged_at)
            is distinct from (b.status, b.reason, b.late_sessions, b.next_milestone, b.next_milestone_due_at, b.midterm_overdue, b.encouraged_at)'],
    array['update']);

-- Signalements et retours des testeurs : l'administration et l'auteur.
select lingua_realtime.watch('tracking.reports', 'changed',
    array['reports', 'admins', 'select array_agg(distinct reporter_id) from changed']);
select lingua_realtime.watch('tracking.report_events', 'changed',
    array['reports', 'admins', 'select array_agg(distinct r.reporter_id) from changed e join tracking.reports r on r.id = e.report_id']);
select lingua_realtime.watch('tracking.test_results', 'changed',
    array['tests', 'admins', 'select array_agg(distinct tester_id) from changed']);
select lingua_realtime.watch('tracking.module_reviews', 'changed',
    array['tests', 'admins', 'select array_agg(distinct reviewer_id) from changed']);

-- Comptes : inscriptions, suppressions, invitations, demandes de suivi, suiveurs, rattachements, fiches des professeurs.
select lingua_realtime.watch('identity.signup_requests', 'changed',
    array['signups', 'admins', 'select null::uuid[]']);
select lingua_realtime.watch('identity.account_deletions', 'changed',
    array['deletions', 'admins', 'select array_agg(distinct user_id) from changed']);
select lingua_realtime.watch('identity.invitations', 'changed',
    array['accounts', 'admins', 'select array_agg(distinct x) from changed cross join unnest(array[invited_by, teacher_id]) as x']);
select lingua_realtime.watch('identity.teacher_requests', 'changed',
    array['directory', 'admins', 'select array_agg(distinct x) from changed cross join unnest(array[learner_id, teacher_id]) as x']);
select lingua_realtime.watch('identity.follower_links', 'changed',
    array['followers', 'users', 'select array_agg(distinct x) from changed cross join unnest(array[learner_id, follower_id]) as x']);
select lingua_realtime.watch('identity.teacher_assignments', 'changed',
    array['assignments', 'admins', 'select array_agg(distinct x) from changed cross join unnest(array[learner_id, teacher_id]) as x']);
select lingua_realtime.watch('identity.reviewer_assignments', 'changed',
    array['assignments', 'admins', 'select array_agg(distinct x) from changed cross join unnest(array[learner_id, reviewer_id]) as x']);
select lingua_realtime.watch('identity.teacher_profiles', 'changed',
    array['accounts', 'admins', 'select array_agg(distinct profile_id) from changed']);

-- Parcours : contrats, ajouts et ajustements, recommandations, félicitations de série (autres appareils).
select lingua_realtime.watch('learning.contracts', 'changed',
    array['contracts', 'team', 'select array_agg(distinct p.learner_id) from changed c join learning.paths p on p.id = c.path_id']);
select lingua_realtime.watch('learning.path_additions', 'changed',
    array['path', 'team', 'select array_agg(distinct p.learner_id) from changed c join learning.paths p on p.id = c.path_id']);
select lingua_realtime.watch('learning.path_adjustments', 'changed',
    array['path', 'team', 'select array_agg(distinct p.learner_id) from changed c join learning.paths p on p.id = c.path_id']);
select lingua_realtime.watch('learning.course_recommendations', 'changed',
    array['recommendations', 'team', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.practice_recommendations', 'changed',
    array['recommendations', 'team', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.film_recommendations', 'changed',
    array['recommendations', 'team', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.streak_celebrations', 'changed',
    array['streak', 'users', 'select array_agg(distinct learner_id) from changed']);

-- Événements métier des trois services producteurs (séances, plannings, pauses, copies, rattachements…).
select lingua_realtime.watch('identity.outbox_events', 'outbox_changed', '{}', array['insert']);
select lingua_realtime.watch('learning.outbox_events', 'outbox_changed', '{}', array['insert']);
select lingua_realtime.watch('assessment.outbox_events', 'outbox_changed', '{}', array['insert']);


select lingua_realtime.ensure();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant usage on schema lingua_realtime to lingua_tracking;
        grant execute on function lingua_realtime.ensure(), lingua_realtime.outbox_pending() to lingua_tracking;
    end if;
end;
$$;
