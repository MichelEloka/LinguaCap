-- EVO-135 · Avis et rappels aussi en notification push quand l'utilisateur n'est pas connecté (décision du 22/12/2026).
--
-- Tous les avis de la cloche (planning, contrats, corrections, écoles, certificats, suiveurs, rappels…, déjà mis en file
-- par 20261218000100) et les messages partent sur les appareils ; s'y ajoutent ici les éléments sans avis : réponses et
-- questions sur le cours, messages entre élèves d'une école, et les « À traiter » annoncés par un événement (demande
-- d'inscription vérifiée, compte invité à valider, demande de suivi reçue). Les réglages d'avis (catégories masquées)
-- s'appliquent comme avant.
--
-- tracking.presence.active_at : dernier battement où la personne se servait de LinguaKlar (activité depuis moins de
--   2 minutes, page visible). Connectée = ouverte (battement de moins de 150 s) et active depuis moins de 2 minutes :
--   la cloche suffit, rien ne part sur ses appareils. Null : interface antérieure qui ne l'envoie pas (le battement
--   « online » vaut alors activité, côté service).
-- tracking.push_queue.kind, title, body, link : élément sans avis ni message de la messagerie, dont le contenu est posé à
--   l'entrée dans la file (titre sans le texte des messages ; lien sous /espace). Un élément est soit un avis, soit un
--   message, soit un tel élément.
-- tracking.push_bursts : rafale en cours de chaque compte (début, dernier envoi, nombre d'éléments, trois derniers
--   titres) : des envois rapprochés de moins de 2 minutes ne font qu'une notification sur l'appareil, qui les résume et se
--   remplace en silence.
-- Additif : l'ancienne version de Suivi ignore les nouvelles colonnes et la table ; un élément « contenu » mis en file
-- pendant le déploiement est sauté par elle (ni avis ni message).
-- Sort à l'effacement : presence et push_bursts du compte supprimées (E) ; éléments de file du compte supprimés, comme
-- avant.
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql).

alter table tracking.presence add column active_at timestamptz;

alter table tracking.push_queue
    add column kind text check (kind is null or kind ~ '^[a-z_]{1,40}$'),
    add column title text check (title is null or char_length(title) between 1 and 160),
    add column body text check (body is null or char_length(body) <= 300),
    add column link text check (link is null or (link ~ '^/espace' and char_length(link) <= 300));
alter table tracking.push_queue drop constraint if exists push_queue_check;
alter table tracking.push_queue add constraint push_queue_item_check
    check (num_nonnulls(notification_id, message_id, title) = 1);

create table tracking.push_bursts (
    user_id uuid primary key,
    started_at timestamptz not null,
    last_sent_at timestamptz not null,
    items integer not null check (items > 0),
    titles text[] not null default '{}'
);

revoke all on tracking.push_bursts from public, anon, authenticated;

-- Questions sur le cours : la question d'un élève va à son professeur et à son correcteur (à l'administration s'il n'a
-- ni l'un ni l'autre) ; la réponse de l'équipe va à l'élève. Seuls les comptes qui ont un appareil entrent dans la file.
create function tracking.queue_question_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, kind, title, body, link)
    select r.recipient, 'question', left(r.title, 160), left(r.body, 300), '/espace/questions'
    from (
        select q.learner_id as recipient, a.author_id, 'Réponse à votre question' as title,
               'Sur « ' || left(q.activity_title, 120) || ' » : ouvrez vos questions pour la lire.' as body
        from added a join tracking.course_questions q on q.id = a.question_id
        where a.author_role <> 'learner'
        union all
        select s.recipient, a.author_id,
               'Nouvelle question de ' || coalesce(nullif(btrim(p.display_name), ''), 'votre élève'),
               'Sur « ' || left(q.activity_title, 120) || ' » : ouvrez les questions pour répondre.'
        from added a
        join tracking.course_questions q on q.id = a.question_id
        left join tracking.people p on p.id = q.learner_id
        left join tracking.learner_contacts c on c.learner_id = q.learner_id
        cross join lateral (
            select c.teacher_id as recipient where c.teacher_id is not null
            union select c.reviewer_id where c.reviewer_id is not null
            union select o.id from tracking.people o
                  where o.role = 'admin' and c.teacher_id is null and c.reviewer_id is null
        ) s
        where a.author_role = 'learner'
    ) r
    where r.recipient is not null and r.recipient <> r.author_id
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = r.recipient);
    return null;
end;
$$;

create trigger course_question_messages_push_queue after insert on tracking.course_question_messages
    referencing new table as added for each statement execute function tracking.queue_question_pushes();

-- Messages entre élèves d'une école (EVO-100) : le destinataire, sans le texte du message.
create function tracking.queue_peer_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, kind, title, body, link)
    select a.recipient_id, 'peer_message',
           left('Nouveau message de ' || coalesce(nullif(btrim(p.display_name), ''), 'un camarade'), 160),
           'Ouvrez les messages de votre école pour le lire et répondre.', '/espace/ecole?onglet=messages'
    from added a left join tracking.people p on p.id = a.sender_id
    where a.hidden_at is null
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = a.recipient_id);
    return null;
end;
$$;

create trigger peer_messages_push_queue after insert on tracking.peer_messages
    referencing new table as added for each statement execute function tracking.queue_peer_pushes();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.push_bursts to lingua_tracking;
    end if;
end;
$$;
