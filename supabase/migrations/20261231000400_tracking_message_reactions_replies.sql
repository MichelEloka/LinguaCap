-- EVO-129 · Messagerie : réactions par émoji, réponse à un message précis, suppression d'un message par son auteur.
--
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement :
-- - tracking.message_reactions : une réaction par personne et par message (un autre émoji la remplace), messages des
--   fils à deux (tracking.encouragements) et, plus tard, des groupes, repérés par leur seul identifiant (UUID uniques) ;
--   pas de clé étrangère : Suivi efface les réactions avec leur message ;
-- - tracking.encouragements.reply_to_id : message du même fil auquel celui-ci répond (sans clé étrangère : un message
--   cité qui n'existe plus s'affiche « Message supprimé ») ;
-- - tracking.encouragements.deleted_at : message supprimé par son auteur ; son texte est vidé, ses réactions effacées, la
--   ligne reste (fil, accusés de lecture et indicateurs intacts). La contrainte du texte admet désormais un texte vide
--   pour un message supprimé (l'ancienne version de Suivi n'écrit jamais de texte vide).
-- Sort à l'effacement d'un compte (route interne /v1/internal/tracking/erasure) : réactions de la personne **effacées**
-- (E) ; celles posées sur les messages effacés avec elle aussi ; reply_to_id et deleted_at suivent leur message.
-- Temps réel : une réaction ajoutée, changée ou retirée envoie « messages » aux deux côtés du fil, comme un message.
-- Droits de lingua_tracking aussi dans infra/pilot/db-grants.sql.

create table tracking.message_reactions (
    message_id uuid not null,
    user_id uuid not null,
    emoji text not null check (char_length(emoji) between 1 and 16),
    created_at timestamptz not null default now(),
    primary key (message_id, user_id)
);
create index message_reactions_user_idx on tracking.message_reactions (user_id);

revoke all on tracking.message_reactions from public, anon, authenticated;

alter table tracking.encouragements
    add column reply_to_id uuid,
    add column deleted_at timestamptz;
create index encouragements_reply_idx on tracking.encouragements (reply_to_id) where reply_to_id is not null;

alter table tracking.encouragements drop constraint encouragements_text_check;
alter table tracking.encouragements
    add constraint encouragements_text_check check (
        char_length(btrim(text)) between 1 and 2000 or (deleted_at is not null and text = ''));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.message_reactions to lingua_tracking;
    end if;
end;
$$;

-- Les deux côtés d'un fil (comme lingua_realtime.thread_changed, version des écoles) : l'élève, le titulaire du canal
-- (professeur référent et professeurs de son école, correcteur, suiveur) et l'administration.
create function lingua_realtime.thread_audience(learner uuid, channel text, follower uuid) returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select array[$1] || case $2
        when 'teacher' then array(
            select c.teacher_id from tracking.learner_contacts c where c.learner_id = $1 and c.teacher_id is not null
            union select t.profile_id from tracking.school_members l
                  join tracking.schools s on s.id = l.school_id and s.status = 'active'
                  join tracking.school_members t on t.school_id = l.school_id and t.status = 'active'
                       and t.role in ('principal', 'teacher')
                  where l.profile_id = $1 and l.role = 'learner' and l.status = 'active')
        when 'reviewer' then array(select c.reviewer_id from tracking.learner_contacts c
                                   where c.learner_id = $1 and c.reviewer_id is not null)
        when 'follower' then array[$3]
        else '{}'::uuid[] end || lingua_realtime.admins()
$$;
revoke all on function lingua_realtime.thread_audience(uuid, text, uuid) from public, anon, authenticated;

-- Réactions : « messages » aux deux côtés du fil du message (et à la personne qui réagit).
create function lingua_realtime.reactions_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
begin
    for item in
        select distinct e.learner_id, e.channel, e.follower_id, c.user_id
        from changed c join tracking.encouragements e on e.id = c.message_id
    loop
        perform lingua_realtime.publish(lingua_realtime.thread_audience(item.learner_id, item.channel, item.follower_id)
            || item.user_id, 'messages', item.learner_id);
    end loop;
    return null;
exception when others then
    return null;
end;
$$;
revoke all on function lingua_realtime.reactions_changed() from public, anon, authenticated;

select lingua_realtime.watch('tracking.message_reactions', 'reactions_changed', '{}');
