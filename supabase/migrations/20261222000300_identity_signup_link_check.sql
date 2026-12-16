-- Correctif : le contrôle du lien professionnel d'une demande d'inscription (identity.signup_requests.link) s'écrivait
-- « ^https://[^\s]{4,300}$ ». PostgreSQL limite les répétitions d'une expression régulière à 255 : toute demande d'un
-- professeur avec un lien échouait (SQLSTATE 2201B, « invalid regular expression »), par e-mail comme avec Google. Même
-- règle, réécrite : https://, puis 4 caractères au moins sans espace, 308 caractères au plus en tout (300 après https://).
-- Aucune donnée touchée (aucune demande avec lien n'a pu être enregistrée) ; sort à l'effacement inchangé.

alter table identity.signup_requests drop constraint if exists signup_requests_link_check;
alter table identity.signup_requests add constraint signup_requests_link_check
    check (link ~ '^https://[^\s]{4,}$' and length(link) <= 308);
