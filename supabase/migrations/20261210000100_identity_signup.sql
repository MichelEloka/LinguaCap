-- Vague 3 · EVO-016 inscription publique validée par l'administration ; statuts de compte communs à EVO-016 et EVO-049.
-- Migration additive, compatible avec la version précédente du service Identités pendant le déploiement : l'ancien
-- service ne lit que les statuts active et disabled (tout autre statut est refusé comme un compte désactivé) et ne crée
-- jamais d'invitation d'inscription ; nouvelles tables réservées au nouveau service.
-- Sort à l'effacement d'un compte (EVO-049) : signup_requests et terms_acceptances sont effacées (E).

-- Statuts : pending (inscription publique vérifiée, en attente de la validation par l'administration) et erased
-- (pierre tombale après l'effacement d'un compte, posée par 20261210000200).
alter table identity.profiles drop constraint profiles_status_check;
alter table identity.profiles add constraint profiles_status_check
    check (status in ('active', 'disabled', 'pending', 'erased'));

-- Demande d'inscription publique. email_pending : lien d'activation envoyé, adresse non vérifiée ; awaiting_approval :
-- adresse vérifiée et mot de passe choisi, compte « pending » en attente de l'administration. Aucune adresse IP.
create table identity.signup_requests (
    id uuid primary key default gen_random_uuid(),
    email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
    display_name text not null check (length(btrim(display_name)) between 2 and 80),
    role text not null check (role in ('learner', 'teacher')),
    language_id text check (language_id ~ '^[a-z]{2}$'),
    languages text[] not null default '{}'
        check (array_to_string(languages, ',') ~ '^([a-z]{2}(,[a-z]{2})*)?$'),
    motivation text not null default '' check (length(motivation) <= 1000),
    link text check (link ~ '^https://[^\s]{4,300}$'),
    terms_version text not null check (terms_version ~ '^[0-9]{4}-[0-9]{2}$'),
    privacy_version text not null check (privacy_version ~ '^[0-9]{4}-[0-9]{2}$'),
    accepted_at timestamptz not null,
    status text not null default 'email_pending'
        check (status in ('email_pending', 'awaiting_approval', 'approved', 'rejected', 'expired', 'withdrawn')),
    invitation_id uuid references identity.invitations(id),
    user_id uuid,
    email_verified_at timestamptz,
    decided_by uuid references identity.profiles(id),
    decided_at timestamptz,
    decision_note text check (length(decision_note) <= 500),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((role = 'learner') = (language_id is not null)),
    check (role = 'learner' or cardinality(languages) between 1 and 5),
    check (role = 'teacher' or cardinality(languages) = 0),
    check (status not in ('awaiting_approval', 'approved') or (user_id is not null and email_verified_at is not null)),
    check (decided_at is null or status in ('approved', 'rejected'))
);
-- Une seule demande ouverte par adresse.
create unique index signup_requests_open_idx on identity.signup_requests (email)
    where status in ('email_pending', 'awaiting_approval');
-- Débits : trois demandes par adresse sur 30 jours, plafond global par heure ; listes et traitement quotidien.
create index signup_requests_email_idx on identity.signup_requests (email, created_at);
create index signup_requests_status_idx on identity.signup_requests (status, created_at);
create index signup_requests_created_idx on identity.signup_requests (created_at);
create index signup_requests_user_idx on identity.signup_requests (user_id) where user_id is not null;

-- Invitation née d'une inscription : sans auteur, reliée à sa demande (une invitation par demande au plus).
alter table identity.invitations add column signup_request_id uuid references identity.signup_requests(id);
alter table identity.invitations drop constraint invitations_inviter_check;
alter table identity.invitations add constraint invitations_inviter_check
    check (invited_by is not null or role = 'admin' or signup_request_id is not null);
create unique index invitations_signup_request_idx on identity.invitations (signup_request_id)
    where signup_request_id is not null;

-- Versions des conditions d'utilisation et de la politique de confidentialité acceptées par un compte.
create table identity.terms_acceptances (
    user_id uuid not null,
    document text not null check (document in ('terms', 'privacy')),
    version text not null check (version ~ '^[0-9]{4}-[0-9]{2}$'),
    accepted_at timestamptz not null default now(),
    primary key (user_id, document, version)
);

revoke all on identity.signup_requests, identity.terms_acceptances from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.signup_requests, identity.terms_acceptances to lingua_identity;
    end if;
end;
$$;
