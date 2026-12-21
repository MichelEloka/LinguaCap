-- LinguaCap devient LinguaKarl (21/12/2026) : seuls les messages de la fonction du premier administrateur nomment
-- l'application. Même corps que dans 20261121000100_identity_accounts.sql, nouveaux messages ; les noms des politiques
-- déjà créées (« LinguaCap … ») sont internes et restent inchangés.
create or replace function identity.bootstrap_admin_invitation(p_email text, p_display_name text) returns uuid
    language plpgsql
    set search_path = ''
as $$
declare
    invitation_id uuid;
    normalized text := lower(btrim(p_email));
begin
    if exists (select 1 from identity.profiles where role = 'admin' and status = 'active') then
        raise exception 'Un administrateur actif existe déjà : invitez les autres comptes depuis LinguaKarl.';
    end if;
    insert into identity.invitations (id, email, display_name, role, teacher_id, invited_by, expires_at)
    values (gen_random_uuid(), normalized, btrim(p_display_name), 'admin', null, null, now() + interval '7 days')
    on conflict (email) do update
        set display_name = excluded.display_name, role = 'admin', teacher_id = null,
            cancelled_at = null, expires_at = excluded.expires_at
        where identity.invitations.accepted_at is null
    returning id into invitation_id;
    if invitation_id is null then
        raise exception 'Cette adresse correspond déjà à un compte LinguaKarl.';
    end if;
    return invitation_id;
end;
$$;
revoke all on function identity.bootstrap_admin_invitation(text, text) from public;
