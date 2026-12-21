/**
 * Page publique de vérification d'un certificat LinguaKarl (`/certificat` et `/certificat/:code`), ouverte à tous sans
 * compte, dans le cadre de la vitrine. Saisie d'un code (mis en forme à la frappe, minuscules et espaces tolérés) ;
 * l'adresse prend la forme canonique du code. Résultat : bandeau d'attestation (authentique, ou retiré avec la date et le
 * motif), le certificat lui-même, mis à l'échelle de l'écran, et ses exports (PDF, PNG, impression, photos du téléphone).
 * Jamais indexée par les moteurs de recherche (`noindex`) ; aucune publicité. À l'impression (Ctrl+P), la page ne
 * donne que le certificat, sur une feuille A4 paysage sans marge.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Search, ShieldCheck, ShieldX } from 'lucide-react';
import { SkeletonCard } from '../../design/kit';
import {
  ambiguousCharacters, CERTIFICATE_CODE_EXAMPLE, certificateCodeShape, certificatePath, fetchPublicCertificate, normalizeCertificateCode,
  type PublicCertificate,
} from '../../integration/certificates';
import { skillLabels } from './certificate-art';
import { CertificateArt } from './CertificateArt';
import { CertificateActions, type CertificateAction } from './certificate-actions';
import { isTouchDevice } from './certificate-export';
import './certificates.css';

type Lookup =
  | { state: 'idle' }
  | { state: 'invalid'; message: string }
  | { state: 'loading'; code: string }
  | { state: 'found'; certificate: PublicCertificate }
  | { state: 'missing'; code: string; message: string }
  | { state: 'error'; message: string };

/** Page non indexée, titre de l'onglet et feuille A4 paysage sans marge à l'impression, le temps de la visite. */
function usePageSetup(title: string) {
  useEffect(() => {
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.appendChild(robots);
    const page = document.createElement('style');
    page.dataset.certificatePage = '';
    page.textContent = '@page { size: A4 landscape; margin: 0; }';
    document.head.appendChild(page);
    return () => {
      robots.remove();
      page.remove();
    };
  }, []);
  useEffect(() => {
    document.title = `${title} · LinguaKarl`;
  }, [title]);
}

const UNKNOWN_CODE = 'Aucun certificat ne porte ce code.';
const NETWORK_FAILURE = 'La vérification n’a pas abouti. Vérifiez votre connexion, puis réessayez.';
const EMPTY_CODE = 'Saisissez le code inscrit sur le certificat.';

const displayDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

/** Message d'un code mal formé : caractères qui n'existent pas dans les codes, sinon la forme attendue. */
function shapeMessage(code: string): string {
  const wrong = ambiguousCharacters(code);
  if (code.startsWith('LK-') && wrong.length) {
    return `Les codes n’emploient jamais ${wrong.join(', ')} (ni 0, 1, I, L ou O, faciles à confondre) : vérifiez ces caractères.`;
  }
  return `Un code de certificat a la forme ${CERTIFICATE_CODE_EXAMPLE} : LK, le niveau, puis deux groupes de quatre caractères.`;
}

function Attestation({ certificate }: { certificate: PublicCertificate }) {
  const revoked = certificate.status === 'revoked';
  const average = certificate.skills.length
    ? Math.round(certificate.skills.reduce((sum, item) => sum + item.score, 0) / certificate.skills.length) : null;
  return (
    <section className={`cert-verdict${revoked ? ' is-revoked' : ''}`} aria-labelledby="cert-verdict-title">
      <span className="cert-verdict-icon" aria-hidden="true">{revoked ? <ShieldX size={24} strokeWidth={1.75} /> : <ShieldCheck size={24} strokeWidth={1.75} />}</span>
      <div className="cert-verdict-body">
        <h2 id="cert-verdict-title">
          {revoked
            ? (certificate.revokedAt ? `Certificat retiré le ${displayDate(certificate.revokedAt)}` : 'Certificat retiré')
            : 'Certificat authentique délivré par LinguaKarl'}
        </h2>
        {revoked ? (
          <>
            {certificate.revokedReason && <p>{`Motif du retrait : ${certificate.revokedReason}`}</p>}
            <p>{`Ce certificat n’atteste plus le niveau ${certificate.levelCode} de ${certificate.holderName}.`}</p>
          </>
        ) : (
          <p>
            {`${certificate.holderName} a réussi l’examen de niveau ${certificate.levelCode} de LinguaKarl le ${displayDate(certificate.issuedAt)}.`}
            {' '}L’expression écrite et l’expression orale ont été corrigées par un correcteur indépendant.
          </p>
        )}
        <dl className="cert-facts">
          <div><dt>Titulaire</dt><dd translate="no">{certificate.holderName}</dd></div>
          <div><dt>Niveau du CECRL</dt><dd>{certificate.levelCode}</dd></div>
          <div><dt>Délivré le</dt><dd>{displayDate(certificate.issuedAt)}</dd></div>
          <div><dt>Code</dt><dd className="cert-code" translate="no">{certificate.code}</dd></div>
          {average !== null && <div><dt>Moyenne</dt><dd>{average} / 100</dd></div>}
        </dl>
        {certificate.skills.length > 0 && (
          <ul className="cert-scores" aria-label="Résultats par compétence">
            {certificate.skills.map(({ skill, score }) => (
              <li key={skill}><span>{skillLabels[skill].fr}</span><strong>{score} / 100</strong></li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function CertificatePage() {
  const { code: routeCode } = useParams();
  const navigate = useNavigate();
  const [input, setInput] = useState(() => normalizeCertificateCode(routeCode ?? ''));
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  const field = useRef<HTMLInputElement>(null);
  const found = lookup.state === 'found' ? lookup.certificate : null;
  usePageSetup(found ? `Certificat ${found.levelCode} de ${found.holderName}` : 'Vérifier un certificat');

  useEffect(() => {
    if (!routeCode) {
      setLookup({ state: 'idle' });
      return undefined;
    }
    const code = normalizeCertificateCode(routeCode);
    // Adresse saisie à la main (minuscules, espaces) : remplacée par la forme canonique du code.
    if (code !== routeCode) {
      navigate(certificatePath(code), { replace: true });
      return undefined;
    }
    setInput(code);
    if (!certificateCodeShape.test(code)) {
      setLookup({ state: 'invalid', message: shapeMessage(code) });
      return undefined;
    }
    let active = true;
    setLookup({ state: 'loading', code });
    fetchPublicCertificate(code).then((certificate) => {
      if (active) setLookup({ state: 'found', certificate });
    }, (error: unknown) => {
      if (!active) return;
      const failure = error as { status?: number; message?: string };
      if (failure.status === 404) setLookup({ state: 'missing', code, message: failure.message || UNKNOWN_CODE });
      else setLookup({ state: 'error', message: NETWORK_FAILURE });
    });
    return () => { active = false; };
  }, [routeCode, navigate]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = normalizeCertificateCode(input);
    if (!code) {
      setLookup({ state: 'invalid', message: EMPTY_CODE });
      field.current?.focus();
      return;
    }
    if (!certificateCodeShape.test(code)) {
      setLookup({ state: 'invalid', message: shapeMessage(code) });
      field.current?.focus();
      return;
    }
    navigate(certificatePath(code));
  };

  const actions: CertificateAction[] = ['pdf', 'png', 'print', ...(isTouchDevice() ? ['photos' as const] : []), 'copy'];
  const fieldMessage = lookup.state === 'invalid' ? lookup.message : null;

  return (
    <div className="cert-page lc-enter">
      <header className="cert-hero cert-noprint">
        <div className="container cert-hero-inner">
          <p className="eyebrow"><span className="eyebrow-line" /> Certificats LinguaKarl</p>
          <h1>Vérifier un certificat</h1>
          <p className="cert-summary">
            Chaque certificat de langue allemande délivré par LinguaKarl porte un code unique. Saisissez-le pour vérifier qu’il est
            authentique et toujours valable.
          </p>
          <form className="cert-form" onSubmit={submit} noValidate role="search" aria-label="Vérifier un certificat">
            <label htmlFor="cert-code">Code du certificat</label>
            <div className="cert-form-row">
              <input id="cert-code" ref={field} value={input} placeholder={CERTIFICATE_CODE_EXAMPLE} autoComplete="off" autoCapitalize="characters"
                spellCheck={false} inputMode="text" aria-invalid={fieldMessage ? true : undefined}
                aria-describedby={fieldMessage ? 'cert-code-error' : 'cert-code-help'} translate="no"
                onChange={(event) => setInput(normalizeCertificateCode(event.target.value))} />
              <button type="submit" className="btn btn-primary"><Search size={17} strokeWidth={1.75} aria-hidden="true" /> Vérifier</button>
            </div>
            {fieldMessage
              ? <p id="cert-code-error" className="cert-field-error" role="alert">{fieldMessage}</p>
              : <p id="cert-code-help" className="cert-field-help">Le code figure en bas à droite du certificat, sous « Code du certificat », et dans son QR code.</p>}
          </form>
        </div>
      </header>

      <div className="container cert-result" aria-live="polite" aria-busy={lookup.state === 'loading'}>
        {lookup.state === 'loading' && <div className="cert-noprint"><SkeletonCard /></div>}
        {lookup.state === 'missing' && (
          <section className="cert-verdict is-unknown cert-noprint" aria-labelledby="cert-missing-title">
            <span className="cert-verdict-icon" aria-hidden="true"><ShieldX size={24} strokeWidth={1.75} /></span>
            <div className="cert-verdict-body">
              <h2 id="cert-missing-title">{lookup.message}</h2>
              <p>{`Vérifiez chaque caractère du code ${lookup.code} : un certificat que LinguaKarl n’a pas délivré n’apparaît pas ici.`}</p>
            </div>
          </section>
        )}
        {lookup.state === 'error' && <p className="inline-message cert-noprint" role="alert">{lookup.message}</p>}
        {found && (
          <>
            <div className="cert-noprint"><Attestation certificate={found} /></div>
            <figure className="cert-sheet">
              <CertificateArt certificate={found} />
            </figure>
            <div className="cert-noprint cert-toolbar">
              <CertificateActions certificate={found} actions={actions} />
            </div>
          </>
        )}
        {(lookup.state === 'idle' || lookup.state === 'invalid') && (
          <section className="cert-about cert-noprint" aria-labelledby="cert-about-title">
            <h2 id="cert-about-title">Ce que garantit un certificat LinguaKarl</h2>
            <ul>
              <li>Il est délivré automatiquement quand l’élève réussit l’examen d’un niveau (A1, A2, B1 ou B2) du Cadre européen commun de référence pour les langues.</li>
              <li>L’expression écrite et l’expression orale y sont corrigées par un correcteur indépendant.</li>
              <li>Le nom du titulaire, la date et les résultats affichés ici sont ceux enregistrés par LinguaKarl : comparez-les au document reçu.</li>
              <li>Un certificat retiré reste consultable ici, avec la date et le motif du retrait.</li>
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
