-- EVO-140 · Droit délégable « quizzes.linguaklar » : programmer et annuler les quiz « LinguaKlar » ouverts à tout un
-- niveau, au nom de LinguaKlar. Supra et chef administrateur par défaut (comme tous les droits) ; un administrateur ne
-- l'a que si l'un d'eux le lui donne (identity.account_rights).
-- Additif : contrainte élargie seulement (l'ancienne version d'Identités ignore un écart sur un droit qu'elle ne connaît
-- pas). Droits : aucun droit de table nouveau.

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate', 'schools.manage', 'identities.verify', 'certificates.verify',
        'certificates.grade', 'certificates.exempt', 'quizzes.linguaklar'));
