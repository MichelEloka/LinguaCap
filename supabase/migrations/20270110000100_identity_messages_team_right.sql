-- EVO-144 · Droit délégable « messages.team » : écrire aux utilisateurs au nom de l'équipe LinguaKlar (n'importe quel
-- compte, dans sa conversation « L'équipe LinguaKlar »). Supra et chef administrateur d'office (comme tous les droits) ;
-- un administrateur ne l'a que si l'un d'eux le lui donne (identity.account_rights). Sans ce droit, un administrateur lit
-- ces conversations sans y écrire.
-- Additif : contrainte élargie seulement (l'ancienne version d'Identités ignore un écart sur un droit qu'elle ne connaît
-- pas). Tous les droits de 20270109000300 sont gardés. Droits : aucun droit de table nouveau.

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate', 'schools.manage', 'identities.verify', 'certificates.verify',
        'certificates.grade', 'certificates.exempt', 'quizzes.linguaklar', 'messages.team'));
