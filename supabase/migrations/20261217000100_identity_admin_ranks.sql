-- EVO-069 · Supra administrateur, chef administrateur et droits par compte.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (colonne facultative, table neuve) :
-- - identity.profiles.admin_rank : rang d'un administrateur (rôle « admin » inchangé, donc reconnu partout) : « super »
--   (supra administrateur : un seul, transférable, invisible des autres comptes, jamais supprimable ni désactivable) ou
--   « chief » (chef administrateur : facultatif, un seul, nommé et destitué par le supra administrateur) ; null pour un
--   administrateur sans rang et pour les autres rôles ;
-- - identity.account_rights : écarts aux droits par défaut d'un compte (granted vrai : droit donné, faux : droit retiré),
--   par exemple le droit d'inviter retiré à un élève ou celui de supprimer des administrateurs donné à un administrateur.
-- Sort à l'effacement d'un compte : droits supprimés (E), rang remis à null sur la pierre tombale (A).

alter table identity.profiles
    add column admin_rank text,
    add constraint profiles_admin_rank_check check (admin_rank is null or (admin_rank in ('super', 'chief') and role = 'admin'));

-- Un seul supra administrateur et un seul chef administrateur.
create unique index profiles_one_super_admin_idx on identity.profiles ((true)) where admin_rank = 'super';
create unique index profiles_one_chief_admin_idx on identity.profiles ((true)) where admin_rank = 'chief';

create table identity.account_rights (
    profile_id uuid not null references identity.profiles (id) on delete cascade,
    right_name text not null check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage')),
    granted boolean not null,
    set_by uuid references identity.profiles (id) on delete set null,
    set_at timestamptz not null default now(),
    primary key (profile_id, right_name)
);

-- Personne ne supprime, ne désactive, ne rétrograde ni n'efface le supra administrateur : seul un transfert, dans la
-- transaction qui le fait (réglage local lingua.super_transfer), lui retire son rang.
create or replace function identity.protect_super_admin() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    if tg_op = 'DELETE' then
        if old.admin_rank = 'super' then
            raise exception 'Le supra administrateur ne peut pas être supprimé.' using errcode = 'P0001';
        end if;
        return old;
    end if;
    if old.admin_rank = 'super' and (new.status is distinct from 'active' or new.role is distinct from 'admin') then
        raise exception 'Le supra administrateur ne peut être ni désactivé, ni supprimé, ni changé de rôle.' using errcode = 'P0001';
    end if;
    if old.admin_rank = 'super' and new.admin_rank is distinct from 'super'
            and coalesce(current_setting('lingua.super_transfer', true), '') <> 'on' then
        raise exception 'Le rôle de supra administrateur ne se retire que par un transfert.' using errcode = 'P0001';
    end if;
    return new;
end;
$$;

create trigger profiles_protect_super_admin
    before update or delete on identity.profiles
    for each row execute function identity.protect_super_admin();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.account_rights to lingua_identity;
    end if;
end $$;
