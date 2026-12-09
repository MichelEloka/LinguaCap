// Banque d'essai de la recette (lot C0) : niveau A1, deux types (grammaire, production écrite) et un modèle réduit de
// certification (une partie par épreuve). Construite par « node infra/content/build-exercices.mjs --essai » dans
// content/exercices/essai, importée par infra/pilot/smoke.mjs ; jamais importée en production.
import base from '../../a1/_level.mjs';

export default {
  ...base,
  entrainement: { ...base.entrainement, title: 'Exercices A1 · banque d’essai', order: ['gram', 'ecrit'] },
  certification: { ...base.certification, title: 'Préparer une certification A1 · modèle d’essai', models: [1] },
};
