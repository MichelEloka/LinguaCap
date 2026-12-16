/**
 * Préférence de l'élève (EVO-101, Mon profil › Préférences) : « Ne pas apparaître dans le classement » de son école.
 * Retiré, il s'y voit toujours ; ses camarades ne le voient plus, ni dans le classement ni dans la liste des camarades.
 */
import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { Callout, Card } from '../../design/kit';
import { fetchRankingSetting, saveRankingSetting } from '../../integration/schools';
import { errorText } from '../exchanges/common';
import './school.css';

export function RankingPreference({ token }: { token: string }) {
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchRankingSetting(token).then((value) => { if (active) setHidden(value); }).catch((failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token]);

  async function change(value: boolean) {
    const before = hidden;
    // Affiché tout de suite ; rétabli si l'enregistrement échoue.
    setHidden(value);
    setBusy(true);
    setError('');
    try {
      setHidden(await saveRankingSetting(token, value));
    } catch (failure) {
      setHidden(before);
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Classement de l’école" icon={<Trophy size={18} />}
      description="Si vous faites partie d’une école, vos camarades vous voient dans le classement de votre niveau visé.">
      <label className="sc-switch-row">
        <span className="sc-switch-text">
          <strong>Ne pas apparaître dans le classement</strong>
          <small>Vous continuez à voir le classement et votre place ; vos camarades ne vous y voient plus.</small>
        </span>
        <input type="checkbox" className="sc-switch" checked={hidden === true} disabled={hidden === null || busy}
          onChange={(event) => void change(event.target.checked)} />
      </label>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
    </Card>
  );
}
