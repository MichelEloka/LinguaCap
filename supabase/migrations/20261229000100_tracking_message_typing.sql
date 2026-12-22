-- EVO-129 · « … est en train d'écrire » dans une conversation ouverte (fil à deux ou groupe).
--
-- Signal éphémère par Supabase Realtime, comme les autres signaux (canal privé « user:<id> », événement « change »), sans
-- aucune table : Suivi l'envoie pendant la frappe, au plus une fois toutes les 2,5 secondes par auteur et par
-- conversation (écart tenu en mémoire par le service ; l'interface n'appelle elle-même qu'une fois toutes les 3 secondes).
-- Aucune écriture métier : seule la file de diffusion de Realtime (realtime.messages, purgée par Supabase) est traversée.
-- L'interface efface la mention après quelques secondes sans nouveau signal.
--
-- Signal { kind: "typing", conversation, user } : conversation « <élève>/<canal> », « <élève>/follower/<suiveur> » ou
-- « group:<groupe> » ; user : l'auteur qui écrit. Jamais de texte ni de nom (l'écran connaît les participants).
-- Destinataires : décidés par Suivi après le contrôle du droit d'écrire (autres participants), plus toute
-- l'administration pour le fil de l'équipe (admins) ; jamais l'auteur lui-même.
-- Droits : EXECUTE à lingua_tracking (aussi dans infra/pilot/db-grants.sql). Sans Realtime (base de test), rien n'est
-- envoyé ; une erreur d'envoi n'est jamais remontée.

create function lingua_realtime.typing(recipients uuid[], admins boolean, conversation text, actor uuid)
    returns void
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    recipient uuid;
    payload jsonb;
begin
    if conversation is null or length(conversation) > 120 or actor is null
       or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
        return;
    end if;
    payload := jsonb_build_object('kind', 'typing', 'conversation', conversation, 'user', actor);
    for recipient in
        select distinct r from unnest(coalesce(recipients, '{}'::uuid[])
            || case when admins then lingua_realtime.admins() else '{}'::uuid[] end) as r
        where r is not null and r <> actor
    loop
        execute 'select realtime.send($1, $2, $3, true)' using payload, 'change', 'user:' || recipient::text;
    end loop;
exception when others then
    return;
end;
$$;

revoke all on function lingua_realtime.typing(uuid[], boolean, text, uuid) from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant usage on schema lingua_realtime to lingua_tracking;
        grant execute on function lingua_realtime.typing(uuid[], boolean, text, uuid) to lingua_tracking;
    end if;
end;
$$;
