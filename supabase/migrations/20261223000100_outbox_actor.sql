-- Traçabilité « qui a fait quoi » (écoles et administration) : chaque événement métier des producteurs porte l'auteur
-- de l'action, le compte dont la requête a écrit l'événement (vérifié par le service avec le secret interne). Null
-- pour un traitement planifié et pour les événements antérieurs. Additif : l'ancienne version des services écrit sans
-- auteur pendant le déploiement. Sort à l'effacement d'un compte : inchangé (identifiant seulement, devenu orphelin, G).

alter table identity.outbox_events add column actor_id uuid;
alter table learning.outbox_events add column actor_id uuid;
alter table assessment.outbox_events add column actor_id uuid;
create index identity_outbox_actor_idx on identity.outbox_events (actor_id) where actor_id is not null;
create index learning_outbox_actor_idx on learning.outbox_events (actor_id) where actor_id is not null;
create index assessment_outbox_actor_idx on assessment.outbox_events (actor_id) where actor_id is not null;
