-- EVO-081 · « En ligne ». Une personne qui a LinguaCap ouvert est vue « En ligne » par ses contacts : l'élève par son
-- professeur, son correcteur et ses suiveurs (et réciproquement), tout le monde par l'administration. L'administration
-- n'est vue en ligne que par l'administration.
--
-- tracking.presence : une ligne par compte, tenue par l'interface (PUT /presence toutes les 50 s tant que l'application
-- est ouverte ; { online: false } quand elle passe en arrière-plan sur téléphone ou se ferme). Une ligne sans battement
-- depuis 150 s est remise hors ligne par le battement suivant de n'importe quel compte (balayage), ce qui envoie le signal.
-- Signal « presence » (sans contenu) aux contacts à chaque bascule (en ligne ↔ hors ligne), jamais à chaque battement :
-- l'interface relit alors GET /presence (ses seuls contacts en ligne).
-- Sort à l'effacement : ligne du compte supprimée. Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans
-- infra/pilot/db-grants.sql).
create table tracking.presence (
    user_id uuid primary key,
    seen_at timestamptz not null default now(),
    online boolean not null default true
);
create index presence_online_idx on tracking.presence (seen_at) where online;

revoke all on tracking.presence from public, anon, authenticated;

-- Contacts d'un compte : ceux qui voient s'il est en ligne (administration comprise, sauf lui-même).
create function lingua_realtime.presence_audience(person uuid) returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select array(
        select p.id from tracking.people p where p.role = 'admin' and p.id <> $1
        union select c.teacher_id from tracking.learner_contacts c where c.learner_id = $1 and c.teacher_id is not null
        union select c.reviewer_id from tracking.learner_contacts c where c.learner_id = $1 and c.reviewer_id is not null
        union select f.id from tracking.learner_contacts c cross join unnest(c.follower_ids) as f(id) where c.learner_id = $1
        union select c.learner_id from tracking.learner_contacts c
              where c.teacher_id = $1 or c.reviewer_id = $1 or $1 = any(c.follower_ids)
    )
$$;

-- Bascule : tg_argv[0] requête sur « changed » (et « previous ») qui rend les comptes passés en ligne ou hors ligne.
create function lingua_realtime.presence_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
begin
    for item in execute tg_argv[0] loop
        perform lingua_realtime.publish(lingua_realtime.presence_audience(item.user_id), 'presence');
    end loop;
    return null;
exception when others then
    return null;
end;
$$;

revoke all on function lingua_realtime.presence_audience(uuid) from public, anon, authenticated;
revoke all on function lingua_realtime.presence_changed() from public, anon, authenticated;

-- Première apparition ; puis bascule réelle : état changé, ou retour après plus de 150 s sans battement.
select lingua_realtime.watch('tracking.presence', 'presence_changed',
    array['select user_id from changed where online'], array['insert']);
select lingua_realtime.watch('tracking.presence', 'presence_changed',
    array['select c.user_id from changed c join previous b on b.user_id = c.user_id
      where c.online is distinct from b.online or (c.online and b.seen_at < c.seen_at - interval ''150 seconds'')'],
    array['update']);

do $$
begin
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.presence to lingua_tracking;
    end if;
end;
$$;
