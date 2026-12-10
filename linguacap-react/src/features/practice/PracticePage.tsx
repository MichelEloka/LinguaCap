/**
 * Espace exercices de l'élève (EVO-045), monté sur /espace/exercices/* : accueil par niveau, séries d'un type, série,
 * modèle de certification et partie, examens blancs (EVO-018 : /<niveau>/blancs/<clé>, présentation, tentative et
 * résultat). Les données viennent de GET /learning/practice ; lecture, remise et corrigé des séries passent par les routes
 * de la bibliothèque et des évaluations ; les examens blancs par /assessments/mock-exams.
 */
import { Navigate, Route, Routes } from 'react-router-dom';
import { CertificationModelPage } from './practice-certification';
import { MockExamPage } from './mock-exam-page';
import { PracticeHome } from './practice-home';
import { CertificationPartPage, PracticeSeriesPage } from './practice-reader';
import { PracticeSkillPage } from './practice-skill';
import './practice.css';

export function PracticePage({ token }: { token: string }) {
  return (
    <Routes>
      <Route index element={<PracticeHome token={token} />} />
      <Route path=":level" element={<PracticeHome token={token} />} />
      <Route path=":level/certification" element={<Navigate to=".." relative="path" replace />} />
      <Route path=":level/certification/:model" element={<CertificationModelPage token={token} />} />
      <Route path=":level/certification/:model/:activityId" element={<CertificationPartPage token={token} />} />
      {/* Avant « :level/:skill » : « blancs » n'est pas un type d'exercices. */}
      <Route path=":level/blancs" element={<Navigate to="..#examens-blancs" relative="path" replace />} />
      <Route path=":level/blancs/:key" element={<MockExamPage token={token} />} />
      <Route path=":level/:skill" element={<PracticeSkillPage token={token} />} />
      <Route path=":level/:skill/:activityId" element={<PracticeSeriesPage token={token} />} />
      <Route path="*" element={<Navigate to="/espace/exercices" replace />} />
    </Routes>
  );
}
