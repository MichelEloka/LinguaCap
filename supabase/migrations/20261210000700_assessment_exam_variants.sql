-- Examens de passage de niveau (EVO-017) · tirage d'un sujet, chronomètre par épreuve et décision par épreuve.
-- Règle d'une tentative d'examen de fin de niveau : « course » (examen blanc du cours, règle d'avant, repli d'un niveau
-- sans banque publiée) ou « passage » (sujet tiré d'une banque, quatre épreuves chronométrées côté serveur, 60 % exigés
-- dans chacune). Une tentative de passage porte la version de la banque, la clé de son sujet (<niveau>-<numéro>), l'état
-- de chaque épreuve [{section, label, minutes, maxPoints, passPercent, status, startBy, startedAt, deadline, submittedAt,
-- extraMinutes, reopenedAt, reopenReason, points, max, percent, passed, parts}] et la date du prochain essai permis.
-- Additif : les tentatives existantes et celles ouvertes par la version précédente du service suivent la règle « course »
-- (valeur par défaut) ; la version précédente ignore les nouvelles colonnes.
-- Droits : table déjà ouverte à lingua_assessment (SELECT, INSERT, UPDATE) ; aucun droit nouveau.
-- Effacement d'un compte (EVO-049) : sort A inchangé pour la table (réponses, textes, enregistrements, commentaires et
-- motifs de réouverture vidés ; règle, sujet, épreuves chiffrées et dates gardés), par POST /v1/internal/assessments/erasure.

alter table assessment.exam_attempts
    add column rule text not null default 'course' constraint exam_attempts_rule_check check (rule in ('course', 'passage')),
    add column variant_version_id uuid,
    add column variant_key text constraint exam_attempts_variant_key_check check (variant_key ~ '^[abc][12]-[0-9]{1,2}$'),
    add column sections jsonb not null default '[]'
        constraint exam_attempts_sections_check check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 4),
    add column retake_after timestamptz,
    add constraint exam_attempts_variant_check
        check ((rule = 'passage') = (variant_key is not null) and (rule = 'passage') = (variant_version_id is not null)
               and (rule = 'course' or kind = 'final'));

-- Sujets déjà passés par un élève (tous parcours) : tirage d'un sujet jamais passé.
create index exam_attempts_variant_idx on assessment.exam_attempts (learner_id, variant_key) where variant_key is not null;
