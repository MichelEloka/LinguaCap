-- EVO-122 · Quiz en direct : temps réel de la partie (plan des classes et jeux, §4.2).
--
-- Deux familles de canaux privés de diffusion Supabase Realtime, en plus du canal « user:<id> » de chaque compte :
-- - « live:<gameId> », événement « state » : état public de la partie (assessment.live_games.public_state, construit et
--   testé par Évaluations, jamais de corrigé avant la révélation), envoyé par la base à chaque changement d'étape (seq).
--   L'arrivée d'un joueur ne change pas seq : rien n'est envoyé à toute la salle.
-- - « live-host:<gameId> », événement « answers » : { index, answered, players } (réponses reçues à la question en cours,
--   joueurs inscrits non retirés), pour l'animateur seul, à chaque réponse et à chaque arrivée ou retrait d'un joueur.
-- - Signal « live » sur le canal « user:<id> » (création, début et fin d'une partie) à la liste figée des membres de la
--   classe ou de l'école (roster, lue chez Identités à la création ; la liste d'avant la fin pour la fin) et à
--   l'animateur : bandeau « Quiz en direct dans votre classe : Rejoindre ».
-- Une erreur d'envoi n'annule jamais l'écriture (comme lingua_realtime.publish) ; sans Realtime (fonction realtime.send
-- absente), rien n'est envoyé.
--
-- Politique linguacap_live_topic de realtime.messages (lecture, authenticated) : extension broadcast, sujet « live:… » ou
-- « live-host:… », et lingua_realtime_policy.can_listen(sujet) vraie : l'animateur (les deux canaux), un joueur inscrit
-- non retiré (« live: » seulement), tant que la partie n'est pas terminée ou l'est depuis moins d'une heure. La fonction
-- vit dans un schéma dédié (usage et execute à authenticated) : lingua_realtime reste fermé. La politique est posée par
-- lingua_realtime.ensure(), rejouée par le traitement de Suivi (Realtime peut créer sa table après les migrations).
-- Droits : aucun droit de table nouveau ; lingua_tracking garde son EXECUTE sur ensure().

create schema if not exists lingua_realtime_policy;
revoke all on schema lingua_realtime_policy from public, anon, authenticated;
grant usage on schema lingua_realtime_policy to authenticated;

-- Droit d'écoute d'un canal de partie pour le compte de la session (auth.uid()).
create function lingua_realtime_policy.can_listen(topic text) returns boolean
    language plpgsql
    stable
    security definer
    set search_path = ''
as $$
declare
    viewer uuid;
    game uuid;
    host_only boolean;
begin
    if topic is null or to_regprocedure('auth.uid()') is null then
        return false;
    end if;
    if topic like 'live-host:%' then
        host_only := true;
        game := substr(topic, 11)::uuid;
    elsif topic like 'live:%' then
        host_only := false;
        game := substr(topic, 6)::uuid;
    else
        return false;
    end if;
    execute 'select auth.uid()' into viewer;
    if viewer is null then
        return false;
    end if;
    return exists (
        select 1 from assessment.live_games g
        where g.id = game
          and (g.status not in ('finished', 'cancelled') or g.finished_at > now() - interval '1 hour')
          and (g.host_id = viewer
               or not host_only and exists (select 1 from assessment.live_players p
                                            where p.game_id = g.id and p.player_id = viewer and p.removed_at is null)));
exception when others then
    -- Sujet mal formé (identifiant illisible) ou base sans les tables : pas d'écoute.
    return false;
end;
$$;
revoke all on function lingua_realtime_policy.can_listen(text) from public, anon;
grant execute on function lingua_realtime_policy.can_listen(text) to authenticated;

-- État public de la partie, à chaque changement d'étape (seq) : canal « live:<id> », événement « state ».
create function lingua_realtime.live_state() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
begin
    if new.public_state is null or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
        return null;
    end if;
    if tg_op = 'INSERT' or new.seq is distinct from old.seq then
        execute 'select realtime.send($1, $2, $3, true)' using new.public_state, 'state', 'live:' || new.id::text;
    end if;
    return null;
exception when others then
    return null;
end;
$$;

-- Bandeau « Quiz en direct » : signal « live » à la liste des membres et à l'animateur, à la création, au début et à la fin.
create function lingua_realtime.live_signal() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    members jsonb;
begin
    if tg_op = 'UPDATE' and not (old.status = 'lobby' and new.status <> 'lobby'
                                 or new.status in ('finished', 'cancelled') and old.status not in ('finished', 'cancelled')) then
        return null;
    end if;
    members := case when tg_op = 'UPDATE' and jsonb_array_length(new.roster) = 0 then old.roster else new.roster end;
    perform lingua_realtime.publish(array(select (m ->> 'id')::uuid from jsonb_array_elements(members) as m
                                          where (m ->> 'id') ~ '^[0-9a-f-]{36}$') || new.host_id, 'live');
    return null;
exception when others then
    return null;
end;
$$;

-- Réponses reçues et joueurs inscrits, pour l'animateur seul : canal « live-host:<id> », événement « answers ».
-- tg_argv[0] : requête sur « changed » qui rend les parties concernées (uuid[]).
create function lingua_realtime.live_host() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    games uuid[];
    item record;
begin
    if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
        return null;
    end if;
    execute tg_argv[0] into games;
    for item in
        select g.id, g.question_index,
               (select count(*) from assessment.live_answers a
                 where a.game_id = g.id and a.question_index = g.question_index) as answered,
               (select count(*) from assessment.live_players p where p.game_id = g.id and p.removed_at is null) as players
        from assessment.live_games g
        where g.id = any (coalesce(games, '{}')) and g.status not in ('finished', 'cancelled')
    loop
        execute 'select realtime.send($1, $2, $3, true)'
            using jsonb_build_object('index', item.question_index, 'answered', item.answered, 'players', item.players),
                  'answers', 'live-host:' || item.id::text;
    end loop;
    return null;
exception when others then
    return null;
end;
$$;

revoke all on function lingua_realtime.live_state(), lingua_realtime.live_signal(), lingua_realtime.live_host()
    from public, anon, authenticated;

create trigger realtime_live_state after insert or update of seq on assessment.live_games
    for each row execute function lingua_realtime.live_state();
create trigger realtime_live_signal after insert or update of status on assessment.live_games
    for each row execute function lingua_realtime.live_signal();
select lingua_realtime.watch('assessment.live_answers', 'live_host',
    array['select array_agg(distinct game_id) from changed'], array['insert']);
select lingua_realtime.watch('assessment.live_players', 'live_host',
    array['select array_agg(distinct game_id) from changed'], array['insert', 'update']);

-- Politiques des canaux privés : celle du compte (inchangée, 20261216000200), puis celle des parties (EVO-122), posée dès
-- que la fonction de contrôle existe. Seul ajout à la fonction : le second bloc « if not exists … linguacap_live_topic ».
create or replace function lingua_realtime.ensure() returns boolean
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
    -- EVO-122 : canaux d'une partie de quiz en direct (« live:<id> », « live-host:<id> »).
    if to_regprocedure('lingua_realtime_policy.can_listen(text)') is not null
       and not exists (select 1 from pg_catalog.pg_policies
                       where schemaname = 'realtime' and tablename = 'messages' and policyname = 'linguacap_live_topic') then
        execute $policy$
            create policy linguacap_live_topic on realtime.messages for select to authenticated
            using (realtime.messages.extension = 'broadcast'
                   and ((select realtime.topic()) like 'live:%' or (select realtime.topic()) like 'live-host:%')
                   and lingua_realtime_policy.can_listen((select realtime.topic())))
        $policy$;
    end if;
    return true;
exception when others then
    raise warning 'Politique temps réel non posée (SQLSTATE %)', sqlstate;
    return false;
end;
$$;
revoke all on function lingua_realtime.ensure() from public, anon, authenticated;

select lingua_realtime.ensure();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant execute on function lingua_realtime.ensure() to lingua_tracking;
    end if;
end;
$$;
