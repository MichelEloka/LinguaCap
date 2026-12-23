/**
 * Fil de l'école (EVO-100) : publications des membres, plus récentes d'abord, 30 par page. Publication idempotente
 * (`clientId`) ; masquage par les professeurs de l'école (texte remplacé pour les élèves) ; signalement d'une
 * publication d'un autre membre à l'équipe LinguaKlar. EVO-145 : onglet « École » des messages
 * (`/espace/messages?onglet=ecole`) ; le fil affiché est marqué lu jusqu'à sa publication la plus récente (non-lus de
 * l'onglet).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { EyeOff, Megaphone, Send } from 'lucide-react';
import { Badge, EmptyState } from '../../components/ui';
import { Avatar, Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { useLive } from '../../integration/live';
import { fetchWall, hideWallPost, markWallRead, publishOnWall, type SchoolDetail, type WallPage, type WallPost } from '../../integration/schools';
import { ModeratedText, ReportLink } from '../reports/ReportActions';
import { notifyAttentionChanged } from '../exchanges/attention';
import { errorText, newClientId, sinceMoment } from '../exchanges/common';
import { ConfirmDialog } from './school-parts';

const WALL_MAX = 2000;

function PostItem({ token, post, onHide }: { token: string; post: WallPost; onHide: (post: WallPost) => void }) {
  return (
    <li className={`sc-post${post.hidden ? ' is-hidden' : ''}`}>
      <div className="sc-post-head">
        <Avatar name={post.authorName} src={post.authorPhotoUrl} id={post.authorId} size={36} />
        <span>
          <strong><span translate="no">{post.authorName}</span>
            {post.authorRole === 'principal' && <Badge tone="green">Principal</Badge>}
            {post.authorRole === 'teacher' && <Badge>Professeur</Badge>}
          </strong>
          <small><time dateTime={post.createdAt}>{sinceMoment(post.createdAt)}</time></small>
        </span>
      </div>
      <div className="sc-post-text"><ModeratedText text={post.text} hidden={post.hidden} /></div>
      {(post.canHide || (!post.mine && !post.hidden)) && (
        <div className="sc-post-foot">
          {post.canHide && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onHide(post)} aria-label={`Masquer la publication de ${post.authorName}`}>
              <EyeOff size={15} aria-hidden="true" /> Masquer
            </button>
          )}
          {!post.mine && !post.hidden && (
            <ReportLink token={token} target={{ kind: 'wall_post', wallPostId: post.id, excerpt: post.text, authorName: post.authorName }}
              description={`Signaler la publication de ${post.authorName}`} />
          )}
        </div>
      )}
    </li>
  );
}

export function WallPanel({ token, school }: { token: string; school: Pick<SchoolDetail, 'id'> }) {
  const live = useLive<WallPage>(`school:wall:${school.id}`, () => fetchWall(token, school.id), { kinds: ['school'] });
  const { mutate } = live;
  // Fil affiché : lu jusqu'à la publication la plus récente.
  const newest = live.data?.posts[0]?.id ?? null;
  const unread = live.data?.unread ?? 0;
  useEffect(() => {
    if (!newest || !unread) return;
    let active = true;
    markWallRead(token, school.id, newest).then((left) => {
      if (!active) return;
      mutate((current) => (current ? { ...current, unread: left } : current as unknown as WallPage));
      notifyAttentionChanged();
    }, () => undefined);
    return () => { active = false; };
  }, [token, school.id, newest, unread, mutate]);
  const [older, setOlder] = useState<{ posts: WallPost[]; nextCursor: string | null } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [hiding, setHiding] = useState<WallPost | null>(null);
  const clientId = useRef(newClientId());
  const toast = useToast();
  const page = live.data;

  async function publish(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError('');
    try {
      const post = await publishOnWall(token, school.id, message, clientId.current);
      clientId.current = newClientId();
      setText('');
      live.mutate((current) => (current ? { ...current, posts: [post, ...current.posts.filter((item) => item.id !== post.id)] } : current as unknown as WallPage));
      toast('Publié sur le fil de l’école.');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function more() {
    const cursor = older ? older.nextCursor : page?.nextCursor;
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const next = await fetchWall(token, school.id, cursor);
      setOlder((current) => ({ posts: [...(current?.posts ?? []), ...next.posts], nextCursor: next.nextCursor }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setLoadingMore(false);
    }
  }

  const replace = (post: WallPost) => {
    live.mutate((current) => (current ? { ...current, posts: current.posts.map((item) => (item.id === post.id ? post : item)) } : current as unknown as WallPage));
    setOlder((current) => (current ? { ...current, posts: current.posts.map((item) => (item.id === post.id ? post : item)) } : current));
  };

  if (live.loading) return <SkeletonCard lines={4} label="Chargement du fil…" />;
  if (!page) return <Callout tone="warning">{live.error ? errorText(live.error) : 'Le fil est momentanément indisponible.'}</Callout>;
  const seen = new Set(page.posts.map((post) => post.id));
  const posts = [...page.posts, ...(older?.posts ?? []).filter((post) => !seen.has(post.id))];
  const nextCursor = older ? older.nextCursor : page.nextCursor;

  return (
    <div className="sc-stack">
      {page.canPost && (
        <Card title="Publier sur le fil" icon={<Megaphone size={18} />}
          description="Tous les membres de l’école lisent le fil. Les professeurs de l’école le modèrent.">
          <form className="sc-composer" onSubmit={(event) => void publish(event)}>
            <label className="sr-only" htmlFor="sc-wall-text">Votre publication</label>
            <textarea id="sc-wall-text" value={text} maxLength={WALL_MAX} rows={3} placeholder="Une réussite, une question, un bon plan…"
              onChange={(event) => setText(event.target.value)} />
            <div className="sc-row is-end">
              <span className="sc-hint" aria-hidden="true">{`${[...text].length} / ${WALL_MAX}`}</span>
              <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}><Send size={16} aria-hidden="true" /> {busy ? 'Publication…' : 'Publier'}</button>
            </div>
          </form>
        </Card>
      )}
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      {posts.length ? (
        <ul className="sc-posts" aria-label="Publications du fil">
          {posts.map((post) => <PostItem key={post.id} token={token} post={post} onHide={setHiding} />)}
        </ul>
      ) : <EmptyState title="Rien sur le fil pour le moment" description="Les publications des membres de l’école apparaîtront ici." icon={<Megaphone size={26} />} />}
      {nextCursor && (
        <div className="sc-row">
          <button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? 'Chargement…' : 'Publications plus anciennes'}</button>
        </div>
      )}
      {hiding && (
        <ConfirmDialog title="Masquer la publication" confirm="Masquer" danger onClose={() => setHiding(null)}
          onConfirm={async () => { replace(await hideWallPost(token, school.id, hiding.id)); toast('Publication masquée.'); }}>
          <p>Les élèves verront « Message masqué par la modération ». Les professeurs de l’école gardent le texte d’origine.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
