-- EVO-146 · Notification d'un message entre élèves : elle ouvre la conversation elle-même.
--
-- Jusqu'ici, le lien de la notification poussée d'un message entre élèves d'une école menait à l'onglet « Messages » de
-- « Mon école » (/espace/ecole?onglet=messages). Les conversations entre élèves rejoignent la page des messages
-- (EVO-145) : la notification ouvre désormais la conversation avec l'expéditeur,
-- /espace/messages?onglet=personnes&eleve=<expéditeur> (adresse convenue avec la messagerie ; l'ancienne adresse y
-- redirige). Titre inchangé ; texte « Ouvrez la conversation… », toujours sans le texte du message.
-- Additif : seule la fonction du déclencheur change (même nom, même signature) ; aucune table ni droit nouveau.

create or replace function tracking.queue_peer_pushes() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    insert into tracking.push_queue (recipient_id, kind, title, body, link)
    select a.recipient_id, 'peer_message',
           left('Nouveau message de ' || coalesce(nullif(btrim(p.display_name), ''), 'un camarade'), 160),
           'Ouvrez la conversation pour le lire et répondre.',
           '/espace/messages?onglet=personnes&eleve=' || a.sender_id::text
    from added a left join tracking.people p on p.id = a.sender_id
    where a.hidden_at is null
      and exists (select 1 from tracking.push_subscriptions s where s.user_id = a.recipient_id);
    return null;
end;
$$;
