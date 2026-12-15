-- EVO-078 · Notifications push immédiates. Jusqu'ici, le traitement périodique de Suivi (toutes les 15 minutes, rien de
-- 21 h à 8 h) relisait avis et messages arrivés depuis un curseur, avec 2 minutes de retard volontaire. Désormais, chaque
-- avis de la cloche et chaque message destinés à un compte qui a un appareil entrent dans une file, remplie par la base
-- au moment de l'écriture : Suivi la vide aussitôt (après un message envoyé, après l'import des avis, à la demande de
-- l'interface après une action), et le traitement périodique rattrape ce qui resterait. À toute heure : les rappels
-- gardent leurs propres heures.
--
-- tracking.push_queue : un élément par destinataire (avis ou message), visible seulement une fois l'écriture validée (pas
-- de retard nécessaire) ; un passage prend les éléments (FOR UPDATE SKIP LOCKED, jamais deux fois), puis relit avant
-- l'envoi s'ils sont toujours non lus, non masqués et de moins de 12 heures. Seuls les comptes qui ont un appareil
-- entrent dans la file.
-- tracking.push_cursor n'est plus lu par la nouvelle version (gardé pour l'ancienne pendant le déploiement).
-- Sort à l'effacement : lignes du compte supprimées (destinataire ou auteur), comme push_subscriptions.
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql).
create table tracking.push_queue (
    id bigint generated always as identity primary key,
    recipient_id uuid not null,
    notification_id uuid,
    message_id uuid,
    to_learner boolean not null default false,
    queued_at timestamptz not null default now(),
    check (num_nonnulls(notification_id, message_id) = 1)
);
create index push_queue_recipient_idx on tracking.push_queue (recipient_id);

revoke all on tracking.push_queue from public, anon, authenticated;

-- Avis de la cloche : un élément par avis dont le destinataire a un appareil.
create function tracking.queue_notification_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, notification_id)
    select a.recipient_id, a.id from added a
    where a.read_at is null
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = a.recipient_id);
    return null;
end;
$$;

create trigger notifications_push_queue after insert on tracking.notifications
    referencing new table as added for each statement execute function tracking.queue_notification_pushes();

-- Messages : destinataires comme dans la messagerie. Message de l'équipe ou d'un proche → l'élève ; message de l'élève →
-- son professeur, son correcteur ou le proche du fil, ou toute l'administration pour le fil de l'équipe.
create function tracking.queue_message_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, message_id, to_learner)
    select m.recipient, m.id, m.to_learner from (
        select a.id, a.author_id, a.learner_id as recipient, true as to_learner
        from added a where a.hidden_at is null and a.author_role <> 'learner'
        union all
        select a.id, a.author_id,
               case a.channel when 'teacher' then c.teacher_id when 'reviewer' then c.reviewer_id else a.follower_id end,
               false
        from added a left join tracking.learner_contacts c on c.learner_id = a.learner_id
        where a.hidden_at is null and a.author_role = 'learner' and a.channel in ('teacher', 'reviewer', 'follower')
        union all
        select a.id, a.author_id, p.id, false
        from added a join tracking.people p on p.role = 'admin'
        where a.hidden_at is null and a.author_role = 'learner' and a.channel = 'team'
    ) m
    where m.recipient is not null and m.recipient <> m.author_id
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = m.recipient);
    return null;
end;
$$;

create trigger encouragements_push_queue after insert on tracking.encouragements
    referencing new table as added for each statement execute function tracking.queue_message_pushes();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.push_queue to lingua_tracking;
    end if;
end;
$$;
