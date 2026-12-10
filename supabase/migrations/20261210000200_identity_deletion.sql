-- Vague 3 · EVO-049 suppression d'un compte : demande, délai de grâce, effacement orchestré par Identités, courriels.
-- Migration additive, compatible avec la version précédente du service Identités pendant le déploiement : colonne
-- facultative, contrainte satisfaite par toutes les lignes existantes (aucune n'est « erased »), nouvelles tables.
-- Sort à l'effacement d'un compte : account_deletions gardée (G, motif vidé), mail_log effacée (E) ; les invitations
-- de la personne sont effacées (E), d'où le droit DELETE sur identity.invitations.

-- Pierre tombale : la ligne du profil reste (clés étrangères des invitations, permissions et rattachements), ses
-- données personnelles sont vidées et erased_at marque l'effacement.
alter table identity.profiles add column erased_at timestamptz;
alter table identity.profiles add constraint profiles_erased_check check ((status = 'erased') = (erased_at is not null));

-- Demande de suppression et étapes de son exécution. « deletion_scheduled » n'est pas un statut du profil : l'état
-- d'accès se calcule d'après la demande ouverte (scheduled, waiting, processing ou failed).
-- waiting : exécution échue mais bloquée (professeur qui a encore des élèves, dernier administrateur actif).
-- steps : compte rendu par étape (nombres de lignes, d'objets), jamais de donnée personnelle.
create table identity.account_deletions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references identity.profiles(id),
    requested_by uuid not null,
    requested_by_role text not null check (requested_by_role in ('self', 'admin')),
    reason text not null default '' check (length(reason) <= 500),
    requested_at timestamptz not null default now(),
    scheduled_for timestamptz not null,
    status text not null default 'scheduled'
        check (status in ('scheduled', 'cancelled', 'waiting', 'processing', 'failed', 'done')),
    steps jsonb not null default '{}' check (jsonb_typeof(steps) = 'object'),
    last_error text check (length(last_error) <= 500),
    cancelled_at timestamptz,
    cancelled_by uuid,
    completed_at timestamptz,
    -- Dernier changement d'état : une exécution interrompue (processing figé) est reprise après un délai.
    updated_at timestamptz not null default now(),
    check ((status = 'cancelled') = (cancelled_at is not null)),
    check ((status = 'done') = (completed_at is not null))
);
create unique index account_deletions_open_idx on identity.account_deletions (user_id)
    where status in ('scheduled', 'waiting', 'processing', 'failed');
create index account_deletions_status_idx on identity.account_deletions (status, scheduled_for);
create index account_deletions_user_idx on identity.account_deletions (user_id, requested_at desc);

-- Journal des courriels transactionnels (Resend) : genre, date et identifiant du fournisseur, sans adresse ni contenu.
create table identity.mail_log (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    kind text not null check (kind ~ '^[a-z_]{3,40}$'),
    provider_id text check (length(provider_id) <= 120),
    sent_at timestamptz not null default now()
);
create index mail_log_user_kind_idx on identity.mail_log (user_id, kind, sent_at);
create index mail_log_sent_idx on identity.mail_log (sent_at);

-- Débit de l'export des données personnelles (3 par jour), compté sur les événements du compte.
create index outbox_events_exports_idx on identity.outbox_events (subject_id, occurred_at)
    where type = 'identity.data_exported';

revoke all on identity.account_deletions, identity.mail_log from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update on identity.account_deletions to lingua_identity;
        grant select, insert, delete on identity.mail_log to lingua_identity;
        grant delete on identity.invitations to lingua_identity;
    end if;
end;
$$;
