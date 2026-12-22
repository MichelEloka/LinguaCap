-- EVO-138 · Tout ce qui s'affiche dans l'appli arrive aussi en notification push quand l'utilisateur n'est pas sur
-- LinguaKlar (EVO-135 envoyait déjà les avis et rappels de la cloche, les messages des fils, les questions sur le cours,
-- les messages entre élèves d'une école et trois « À traiter »). Mêmes règles : rien pour un compte connecté (la
-- cloche suffit), catégories masquées respectées, rafales regroupées (tracking.push_bursts), lien vers le bon écran.
--
-- - tracking.push_queue.ref_id : élément de la file qui renvoie à une donnée à relire avant l'envoi (message d'un groupe :
--   encore visible, non lu, destinataire encore membre ; sinon rien ne part).
-- - Messages des groupes de discussion (EVO-129) : chaque membre, jamais l'auteur, sans le texte du message (« Nouveau
--   message dans « <groupe> » », auteur nommé comme dans le groupe) ; message masqué par la modération ou supprimé : rien.
-- - Début d'un quiz en direct (EVO-122) : chaque élève de la liste figée de la partie (classe ou école), jamais
--   l'animateur, à l'ouverture de la partie, lien vers « Rejoindre » avec son code ; catégorie « game » (masquable).
--   Déclencheur sur assessment.live_games, fonction SECURITY DEFINER (seule écriture dans tracking.push_queue, comme le
--   temps réel lit déjà les parties) ; une erreur n'empêche jamais d'ouvrir la partie. Gardé 30 minutes au plus.
-- - tracking.push_attention : derniers comptes des « À traiter » vus par chaque compte (cloche lue, ou relevé de Suivi
--   hors connexion) : corrections, copies d'examen de passage, signalements, retours des testeurs, avis, contenus mal
--   notés, suppressions de compte, élèves de moins de 15 ans sans suiveur, pièces d'identité, certificats de langue,
--   demandes « Devenir professeur » ; chaque hausse est annoncée une fois au compte qui a le droit de le traiter (les
--   comptes viennent des mêmes règles que la cloche). checked_at : dernier relevé hors connexion.
-- Additif : l'ancienne version de Suivi ignore la colonne et la table ; les nouveaux éléments de la file restent des
-- éléments « contenu » (titre, texte, lien) qu'elle sait déjà envoyer, sans relecture.
-- Sort à l'effacement : push_attention du compte supprimée (E) ; éléments de la file du compte, et ceux qui citent un
-- de ses messages de groupe, supprimés.
-- Droits : SELECT, INSERT, UPDATE, DELETE sur push_attention à lingua_tracking (aussi dans infra/pilot/db-grants.sql).

alter table tracking.push_queue add column ref_id uuid;

create table tracking.push_attention (
    user_id uuid primary key,
    counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
    checked_at timestamptz,
    updated_at timestamptz not null default now()
);

revoke all on tracking.push_attention from public, anon, authenticated;

-- Messages des groupes : chaque membre qui a un appareil, jamais l'auteur ; messages de texte visibles seulement.
create function tracking.queue_group_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, kind, title, body, link, ref_id)
    select m.member_id, 'group_message',
           left('Nouveau message dans « ' || left(btrim(g.name), 80) || ' »', 160),
           left(coalesce(nullif(btrim(p.display_name), ''), 'Un membre')
                || case when a.attachment_count > 0 and btrim(a.text) = '' then ' a envoyé un fichier'
                        else ' a écrit' end
                || ' : ouvrez le groupe pour lire et répondre.', 300),
           '/espace/messages?groupe=' || g.id::text, a.id
    from added a
    join tracking.chat_groups g on g.id = a.group_id
    join tracking.chat_group_members m on m.group_id = a.group_id
    left join tracking.people p on p.id = a.author_id
    where a.kind = 'text' and a.hidden_at is null and a.deleted_at is null and g.closed_at is null
      and a.author_id is not null and m.member_id <> a.author_id
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = m.member_id);
    return null;
end;
$$;

create trigger chat_group_messages_push_queue after insert on tracking.chat_group_messages
    referencing new table as added for each statement execute function tracking.queue_group_pushes();

-- Début d'un quiz en direct : les élèves de la liste figée de la partie, jamais l'animateur.
create function tracking.queue_live_game_pushes() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, kind, title, body, link, ref_id)
    select distinct on (r.player, a.id) r.player, 'game_live',
           left('Un quiz commence : ' || btrim(a.title), 160),
           left(case when a.scope_kind = 'class'
                     then 'Classe ' || coalesce(nullif(btrim(a.scope_name), ''), 'de votre professeur')
                     else coalesce(nullif(btrim(a.scope_name), ''), 'Votre école') end
                || ' : rejoignez la partie maintenant.', 300),
           '/espace/quiz/rejoindre?code=' || a.code, a.id
    from added a
    cross join lateral (
        select (m ->> 'id')::uuid as player from jsonb_array_elements(a.roster) as m
        where (m ->> 'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ) r
    where a.status = 'lobby' and r.player <> a.host_id
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = r.player);
    return null;
exception when others then
    -- Au mieux : la partie s'ouvre toujours (le bandeau « Quiz en direct » reste là).
    return null;
end;
$$;

revoke all on function tracking.queue_live_game_pushes() from public, anon, authenticated;

create trigger live_games_push_queue after insert on assessment.live_games
    referencing new table as added for each statement execute function tracking.queue_live_game_pushes();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.push_attention to lingua_tracking;
    end if;
end;
$$;
