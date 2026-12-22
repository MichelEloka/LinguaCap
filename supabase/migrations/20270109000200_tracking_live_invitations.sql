-- EVO-140 · Quiz « LinguaKlar » ; EVO-141 · Parties rapides : invitations, par Suivi, à partir des événements
-- d'Évaluations (migration 20270109000100).
--
-- - Quiz LinguaKlar (assessment.live_level_opened) : avis de la cloche « game_linguaklar » aux élèves dont l'objectif
--   en cours est de ce niveau (2 000 au plus, les plus récemment actifs) ; notification push par la file commune des
--   avis (EVO-078, EVO-135 : rien pour un compte connecté, catégorie « Jeux et défis » masquable, rafales regroupées),
--   limitée aux 200 élèves les plus récemment actifs par quiz (les autres gardent l'avis seul) et gardée 30 minutes.
-- - Partie rapide (assessment.live_match_waiting) : tout de suite, avis « game_match_invite » aux élèves du niveau
--   connectés (20 au plus, sans push) ; après 30 s sans adversaire, push « game_match » (sans avis, gardé 3 minutes) aux
--   élèves du niveau non connectés qui ont un appareil (10 au plus par salle), jamais de 21 h à 8 h (Paris), 2 par
--   élève et par jour au plus, rien si « Jeux et défis » est masqué. Jamais deux invitations à la même personne pour
--   la même salle, jamais à un joueur de la salle.
--
-- tracking.game_invitations : une ligne par salle et par élève invité (canal app ou push), pour le « jamais deux fois »
-- et la limite quotidienne ; purgée après 7 jours par le traitement de 15 minutes. Sort à l'effacement : lignes du
-- compte supprimées (E) ; export (gameInvitations).
--
-- Déclencheur des parties de quiz en direct (20270105000100) : réservé aux parties d'une classe ou d'une école. Les
-- quiz LinguaKlar (« level ») passent par les avis ci-dessus, les parties rapides et les rejeux se lancent depuis
-- l'appli par les joueurs eux-mêmes (rien à annoncer).
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql).

create table tracking.game_invitations (
    match_id uuid not null,
    recipient_id uuid not null,
    channel text not null constraint game_invitations_channel_check check (channel in ('app', 'push')),
    level_code text not null constraint game_invitations_level_check check (level_code ~ '^[ABC][12]$'),
    invited_at timestamptz not null default now(),
    primary key (match_id, recipient_id)
);
create index game_invitations_push_idx on tracking.game_invitations (recipient_id, invited_at) where channel = 'push';
create index game_invitations_at_idx on tracking.game_invitations (invited_at);

revoke all on tracking.game_invitations from public, anon, authenticated;

create or replace function tracking.queue_live_game_pushes() returns trigger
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
    -- EVO-140/141 : parties d'une classe ou d'une école seulement (quiz LinguaKlar, parties rapides et rejeux : non).
    where a.status = 'lobby' and a.scope_kind in ('class', 'school') and r.player <> a.host_id
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = r.player);
    return null;
exception when others then
    -- Au mieux : la partie s'ouvre toujours (le bandeau « Quiz en direct » reste là).
    return null;
end;
$$;

revoke all on function tracking.queue_live_game_pushes() from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.game_invitations to lingua_tracking;
    end if;
end;
$$;
