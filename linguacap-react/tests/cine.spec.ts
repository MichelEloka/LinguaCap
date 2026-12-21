import { expect as baseExpect, test, type Page } from '@playwright/test';

// Ciné-club (EVO-055) sur le simulateur (`npm run dev:mock`, port 5191) : accord avant tout chargement de YouTube, lecteur
// aux bornes de la séquence, carnet de mots (séquence, lexique d'un module, page du carnet), questions corrigées,
// proposition du professeur vue par l'élève, éditeur du catalogue (« Prendre le temps actuel »), barre de commandes de
// LinguaKarl à la place de celles de YouTube (EVO-083) et affichage à 390 px.
// Aucun accès réel à YouTube : toute requête vers ses domaines est interceptée et remplacée par un lecteur local, qui
// répond à l'API postMessage du cadre comme le lecteur officiel et garde la liste des commandes reçues.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const youtubeHosts = /^https:\/\/([^/]*\.)?(youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com|youtu\.be)\//;

/**
 * Lecteur YouTube simulé : répond à « listening » avec son état, applique seekTo, lecture, pause, vitesse et son, et
 * note chaque commande dans `window.commands`. Renvoie les adresses demandées.
 */
async function fakeYoutube(page: Page, currentTime = 431.6) {
  const requested: string[] = [];
  await page.route(youtubeHosts, (route) => {
    requested.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><html><body style="margin:0;background:#111;color:#eee">Lecteur simulé
      <script>
        let time = ${currentTime}, state = 2, rate = 1, muted = false;
        window.commands = [];
        const send = (info) => parent.postMessage(JSON.stringify({ event: 'infoDelivery', info }), '*');
        addEventListener('message', (event) => {
          const data = JSON.parse(event.data);
          if (data.event === 'listening') parent.postMessage(JSON.stringify({ event: 'initialDelivery', id: data.id, info: { currentTime: time, playerState: state, playbackRate: rate, muted } }), '*');
          if (data.event !== 'command') return;
          window.commands.push([data.func, ...data.args]);
          if (data.func === 'seekTo') { time = data.args[0]; send({ currentTime: time }); }
          if (data.func === 'playVideo' || data.func === 'pauseVideo') { state = data.func === 'playVideo' ? 1 : 2; send({ playerState: state }); }
          if (data.func === 'setPlaybackRate') { rate = data.args[0]; send({ playbackRate: rate }); }
          if (data.func === 'mute' || data.func === 'unMute') { muted = data.func === 'mute'; send({ muted }); }
        });
      </script></body></html>` });
  });
  return requested;
}

/** Commandes reçues par le lecteur simulé depuis le chargement du cadre. */
const playerCommands = async (page: Page) => {
  const frame = page.frames().find((candidate) => candidate.url().startsWith('https://www.youtube-nocookie.com/embed/'));
  return frame ? frame.evaluate(() => (window as unknown as { commands: unknown[][] }).commands) : [];
};
const seekTargets = async (page: Page) => (await playerCommands(page)).filter(([func]) => func === 'seekTo').map(([, seconds]) => Math.round(Number(seconds) * 10) / 10);

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('accord YouTube : rien ne part avant le clic, puis lecteur sans cookie aux bornes de la séquence ; choix mémorisé et révocable', async ({ page }) => {
  const requested = await fakeYoutube(page);
  await page.goto('/espace/cine/nicos-weg-a1/nicos-weg-a1-02?as=eleve-suivi&reset=1&etape=regarder');
  await expect(page.getByRole('heading', { name: 'La vidéo est hébergée par YouTube' })).toBeVisible();
  await expect(page.getByText(/Rien ne lui est envoyé avant votre clic/)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(requested, 'aucune requête vers YouTube avant l’accord').toEqual([]);

  await page.getByRole('button', { name: 'Charger la vidéo YouTube' }).click();
  const frame = page.locator('iframe[title^="Lecteur YouTube"]');
  await expect(frame).toBeVisible();
  const src = new URL(await frame.getAttribute('src') ?? '');
  expect(src.origin).toBe('https://www.youtube-nocookie.com');
  expect(src.pathname).toBe('/embed/4-eDoThe6qo');
  expect(Object.fromEntries(src.searchParams)).toMatchObject({ start: '420', end: '930', rel: '0', cc_load_policy: '1', cc_lang_pref: 'de', hl: 'de', enablejsapi: '1',
    controls: '0', disablekb: '1', fs: '0', iv_load_policy: '3' });
  expect(await frame.evaluate((element) => element.hasAttribute('allowfullscreen')), 'pas de plein écran YouTube').toBe(false);
  await expect.poll(() => requested.length).toBeGreaterThan(0);
  expect(requested.every((url) => url.startsWith('https://www.youtube-nocookie.com/embed/')), 'seul le lecteur sans cookie est chargé, sans script externe').toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('lc-youtube-consent'))).toBeNull();
  await expect(page.getByRole('button', { name: 'Revoir la séquence' })).toBeVisible();

  // Accord non mémorisé : demandé de nouveau ; mémorisé : lecteur chargé d'emblée, puis accord retiré.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Charger la vidéo YouTube' })).toBeVisible();
  await page.getByLabel('Se souvenir de mon choix sur cet appareil').check();
  await page.getByRole('button', { name: 'Charger la vidéo YouTube' }).click();
  await expect(frame).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('lc-youtube-consent'))).toBe('granted');
  await page.reload();
  await expect(frame).toBeVisible();
  await page.getByRole('button', { name: 'Retirer mon accord' }).click();
  await expect(page.getByRole('button', { name: 'Charger la vidéo YouTube' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('lc-youtube-consent'))).toBeNull();
});

test('barre de LinguaKarl : lecture, pause, ±10 s bornés à la séquence, curseur, vitesse, sous-titres, son et clavier', async ({ page }) => {
  await fakeYoutube(page, 431.6);
  await page.goto('/espace/cine/nicos-weg-a1/nicos-weg-a1-02?as=eleve-suivi&reset=1&etape=regarder');
  await page.getByRole('button', { name: 'Charger la vidéo YouTube' }).click();
  const bar = page.getByRole('group', { name: 'Commandes du lecteur YouTube' });
  await expect(bar).toBeVisible();
  const play = bar.getByRole('button', { name: 'Lecture' });
  await expect(play).toBeEnabled();
  const seek = bar.getByRole('slider', { name: 'Position dans la séquence' });
  await expect(seek).toHaveValue('12');
  await expect(seek).toHaveAttribute('aria-valuetext', '0:11 sur 8:30');

  // Lecture et pause : la barre suit l'état renvoyé par le lecteur.
  await play.click();
  await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(() => playerCommands(page)).toContainEqual(['playVideo']);

  // Reculer de 10 s deux fois : jamais avant le début de la séquence (7:00) ; avancer de 10 s.
  await bar.getByRole('button', { name: 'Reculer de 10 secondes' }).click();
  await expect(seek).toHaveValue('2');
  await bar.getByRole('button', { name: 'Reculer de 10 secondes' }).click();
  await expect(seek).toHaveValue('0');
  await bar.getByRole('button', { name: 'Avancer de 10 secondes' }).click();
  await expect(seek).toHaveValue('10');
  await expect.poll(() => seekTargets(page)).toEqual([421.6, 420, 430]);

  // Curseur au clavier : fin de la séquence (bornée une demi-seconde avant 15:30), puis retour au début.
  await seek.focus();
  await page.keyboard.press('End');
  await expect.poll(() => seekTargets(page)).toEqual([421.6, 420, 430, 929.5]);
  await page.keyboard.press('Home');
  await expect.poll(() => seekTargets(page)).toEqual([421.6, 420, 430, 929.5, 420]);

  // Vitesse, sous-titres allemands, son.
  await bar.getByLabel('Vitesse de lecture').selectOption('0.75');
  const captions = bar.getByRole('button', { name: 'Sous-titres allemands' });
  await expect(captions).toHaveAttribute('aria-pressed', 'true');
  await captions.click();
  await expect(captions).toHaveAttribute('aria-pressed', 'false');
  await captions.click();
  await expect(captions).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Couper le son' }).click();
  await expect(bar.getByRole('button', { name: 'Remettre le son' })).toBeVisible();
  await expect.poll(() => playerCommands(page)).toEqual(expect.arrayContaining([
    ['setPlaybackRate', 0.75], ['unloadModule', 'captions'], ['loadModule', 'captions'],
    ['setOption', 'captions', 'track', { languageCode: 'de' }], ['mute'],
  ]));

  // Raccourcis : K met en pause, L avance de 10 s.
  await bar.getByRole('button', { name: 'Remettre le son' }).focus();
  await page.keyboard.press('k');
  await expect(bar.getByRole('button', { name: 'Lecture' })).toBeVisible();
  await page.keyboard.press('l');
  await expect(seek).toHaveValue('10');
  await expect.poll(() => playerCommands(page)).toContainEqual(['pauseVideo']);

  // Plein écran sur le lecteur de LinguaKarl (cadre et barre), jamais celui de YouTube.
  const full = bar.getByRole('button', { name: 'Plein écran' });
  if (await full.count()) {
    await full.click();
    await expect(bar.getByRole('button', { name: 'Quitter le plein écran' })).toBeVisible();
    expect(await page.evaluate(() => document.fullscreenElement?.classList.contains('yt-player'))).toBe(true);
    await bar.getByRole('button', { name: 'Quitter le plein écran' }).click();
    await expect(full).toBeVisible();
  }
});

test('règles de YouTube : barre collée sous l’image, rien posé sur le lecteur, atténuée pendant la lecture, lien « Regarder sur YouTube »', async ({ page }) => {
  await fakeYoutube(page, 431.6);
  await page.goto('/espace/cine/nicos-weg-a1/nicos-weg-a1-02?as=eleve-suivi&reset=1&etape=regarder');
  await page.getByRole('button', { name: 'Charger la vidéo YouTube' }).click();
  const frame = page.locator('iframe[title^="Lecteur YouTube"]');
  const bar = page.getByRole('group', { name: 'Commandes du lecteur YouTube' });
  const stage = page.locator('.yt-stage');
  const dimmed = () => bar.locator('.yt-buttons').evaluate((element) => Number(getComputedStyle(element).opacity));
  await expect(bar.getByRole('button', { name: 'Lecture' })).toBeEnabled();

  // Rien sur l'image : au centre comme aux quatre coins, le toucher arrive au cadre de YouTube ; la barre est collée dessous.
  const layout = await stage.evaluate((element) => {
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    const image = element.querySelector('iframe')!.getBoundingClientRect();
    const controls = element.querySelector('.yt-controls')!.getBoundingClientRect();
    const hits = [[.5, .5], [.03, .03], [.97, .03], [.03, .97], [.97, .97]]
      .map(([fx, fy]) => document.elementFromPoint(image.x + image.width * fx, image.y + image.height * fy)?.tagName);
    return { gap: controls.top - image.bottom, hits };
  });
  expect(Math.abs(layout.gap), 'barre collée sous l’image').toBeLessThan(1.5);
  expect(layout.hits, 'aucun élément de LinguaKarl sur le lecteur').toEqual(['IFRAME', 'IFRAME', 'IFRAME', 'IFRAME', 'IFRAME']);

  // Lien vers YouTube, aux couleurs de LinguaKarl, au moment regardé, dans un nouvel onglet.
  const watch = bar.getByRole('link', { name: 'Regarder sur YouTube (nouvel onglet)' });
  await expect(watch).toHaveAttribute('target', '_blank');
  await expect(watch).toHaveAttribute('href', /^https:\/\/www\.youtube\.com\/watch\?v=4-eDoThe6qo.*[?&]t=431s/);

  // Lecture : la barre s'atténue après 3 s sans geste, se rallume au passage de la souris ; en pause, elle reste pleine.
  await bar.getByRole('button', { name: 'Lecture' }).click();
  await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.mouse.move(1, 1);
  await expect(stage).not.toHaveClass(/is-awake/, { timeout: 6000 });
  await expect.poll(dimmed).toBeLessThan(.5);
  await bar.getByRole('button', { name: 'Couper le son' }).hover();
  await expect(stage).toHaveClass(/is-awake/);
  await expect.poll(dimmed).toBe(1);

  // Ouvrir sur YouTube met la lecture en pause ici (l'onglet lui-même n'est pas ouvert par le test).
  await watch.evaluate((link) => link.addEventListener('click', (event) => event.preventDefault(), { once: true }));
  await watch.click();
  await expect(bar.getByRole('button', { name: 'Lecture' })).toBeVisible();
  await expect.poll(() => playerCommands(page)).toContainEqual(['pauseVideo']);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(3500);
  expect(await dimmed(), 'en pause, la barre reste pleine').toBe(1);

  // Plein écran : l'image seule sur fond noir, la barre dessous, effacée après 3 s sans geste pendant la lecture.
  const full = bar.getByRole('button', { name: 'Plein écran' });
  if (await full.count()) {
    await full.click();
    await expect(bar.getByRole('button', { name: 'Quitter le plein écran' })).toBeVisible();
    const fullImage = (await frame.boundingBox())!;
    expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(fullImage.y + fullImage.height);
    await bar.getByRole('button', { name: 'Lecture' }).click();
    await page.mouse.move(fullImage.x + fullImage.width / 2, fullImage.y + fullImage.height / 2);
    await expect.poll(dimmed, { timeout: 6000 }).toBe(0);
    await bar.getByRole('button', { name: 'Quitter le plein écran' }).click();
    await expect(full).toBeVisible();
  }
});

test('carnet : mot noté pendant la séquence et depuis le lexique d’un module, retrouvé, modifié et supprimé dans « Mon carnet de mots »', async ({ page }) => {
  await fakeYoutube(page);
  await page.goto('/espace/cine/nicos-weg-a1/nicos-weg-a1-02?as=eleve-suivi&reset=1&etape=regarder');
  const notebook = page.getByRole('complementary', { name: 'Mon carnet' });
  await notebook.getByLabel('Mot ou expression').fill('die Ampel');
  await notebook.getByLabel(/Traduction ou remarque/).fill('le feu tricolore');
  await notebook.getByRole('button', { name: 'Noter' }).click();
  await expect(page.getByText('« die Ampel » est noté dans votre carnet.')).toBeVisible();
  await expect(notebook.getByRole('list', { name: 'Mots notés pour cette séquence' }).getByText('die Ampel')).toBeVisible();
  await expect(notebook.getByLabel('Mot ou expression')).toHaveValue('');

  // Mot-clé noté avant de regarder : le signet passe à « dans votre carnet ».
  await page.getByRole('tab', { name: /Avant/ }).click();
  await page.getByRole('button', { name: 'Noter « der Bahnhof » dans mon carnet' }).click();
  await expect(page.getByRole('button', { name: '« der Bahnhof » est dans votre carnet' })).toBeVisible();

  // Lexique d'un module : « Noter ce mot ».
  await page.goto('/espace/bibliotheque?niveau=A1&module=a1-hallo');
  await page.getByRole('button', { name: /Lexique du module/ }).click();
  const note = page.getByRole('dialog').getByRole('button', { name: /^Noter ce mot : / }).first();
  const lexiconWord = (await note.getAttribute('aria-label'))?.replace('Noter ce mot : ', '') ?? '';
  await note.click();
  await expect(page.getByRole('dialog').getByRole('button', { name: `« ${lexiconWord} » est dans votre carnet` })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/espace/mots');
  await expect(page.getByRole('heading', { name: 'Mon carnet de mots', level: 1 })).toBeVisible();
  const sequenceGroup = page.getByRole('region', { name: /Nicos Weg A1 · Wo ist/ });
  // L'article est une pastille colorée à côté du nom : « die » + « Ampel ».
  await expect(sequenceGroup.getByText('Ampel', { exact: true })).toBeVisible();
  await expect(sequenceGroup.getByRole('button', { name: 'Modifier « die Ampel »' })).toBeVisible();
  await expect(sequenceGroup.getByText('le feu tricolore')).toBeVisible();
  await expect(sequenceGroup.getByRole('button', { name: 'Modifier « der Bahnhof »' })).toBeVisible();
  await expect(page.getByRole('region', { name: /^A1 · / }).getByText(lexiconWord.replace(/^(der|die|das) /, ''), { exact: true })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Chercher dans mon carnet' }).fill('tricolore');
  await expect(page.getByRole('button', { name: /^Modifier/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Modifier « die Ampel »' }).click();
  await page.getByRole('dialog').getByLabel(/Traduction ou remarque/).fill('le feu (de circulation)');
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Mot modifié.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Chercher dans mon carnet' }).fill('');
  await expect(page.getByText('le feu (de circulation)')).toBeVisible();
  await page.getByRole('button', { name: 'Supprimer « die Ampel »' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByText('« die Ampel » est supprimé du carnet.')).toBeVisible();
  await expect(page.getByText('le feu (de circulation)')).toHaveCount(0);
});

test('questions « après » : remise, corrigé par question avec explications, score repris dans le Ciné-club', async ({ page }) => {
  await page.goto('/espace/cine/nicos-weg-a1/nicos-weg-a1-02?as=eleve-suivi&reset=1&etape=apres');
  await expect(page.getByRole('heading', { name: 'Avez-vous bien compris ?' })).toBeVisible();
  await page.getByRole('radio', { name: 'Entschuldigung, …' }).check();
  for (const [left, right] of [['links', 'à gauche'], ['rechts', 'à droite'], ['geradeaus', 'tout droit'], ['zurück', 'en arrière']]) {
    await page.getByRole('button', { name: `${left}, à associer` }).click();
    await page.getByRole('button', { name: `${right}, à associer` }).click();
  }
  await page.getByRole('textbox', { name: /^Trou/ }).first().fill('wo');
  for (const word of ['Gehen', 'Sie', 'hier', 'links.']) await page.getByRole('button', { name: `Ajouter « ${word} » à la phrase` }).click();
  await page.getByRole('radio', { name: 'Je le sais très bien.' }).check();
  await page.getByRole('button', { name: 'Valider mes réponses' }).click();

  await expect(page.getByText('Résultat enregistré · 4 / 5')).toBeVisible();
  await expect(page.getByText('Questions corrigées : 4 sur 5. Le corrigé est affiché.')).toBeVisible();
  const review = page.getByRole('region', { name: 'Corrigé' });
  await expect(review.getByText('Juste', { exact: true })).toHaveCount(4);
  await expect(review.getByText('Faux', { exact: true })).toHaveCount(1);
  await expect(review.getByText('Pourquoi ?')).toHaveCount(5);
  await expect(review.getByText('« nicht » marque la négation.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refaire les questions' })).toBeVisible();

  await page.getByRole('link', { name: 'Ciné-club', exact: true }).click();
  await expect(page.getByRole('tab', { name: /Ciné-club/, selected: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Wo ist …\? · Où est… \?.*4\/5/ })).toBeVisible();
});

test('le professeur propose une séquence depuis la fiche élève ; l’élève la voit en tête de son Ciné-club et peut la masquer', async ({ page }) => {
  await page.goto(`/espace/eleves/${LEA}?as=professeur&reset=1&onglet=cine`);
  await expect(page.getByRole('heading', { name: 'Ciné-club et mots' })).toBeVisible();
  await expect(page.getByText('Hallo! · Bonjour !')).toBeVisible();
  await page.getByRole('button', { name: 'Proposer une séquence' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Proposer une séquence' });
  await drawer.getByLabel('Film').selectOption({ label: 'A2 · Nicos Weg A2' });
  await drawer.getByRole('radio', { name: /Ein neuer Job/ }).check();
  await drawer.getByLabel(/Mot pour l’élève/).fill('Idéal avant ton entretien de stage.');
  await drawer.getByRole('button', { name: 'Proposer' }).click();
  await expect(page.getByText('Séquence proposée à Léa Durand.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Ein neuer Job' }).getByText('En cours')).toBeVisible();

  // Même session du simulateur : l'élève retrouve la proposition, avec le mot du professeur.
  await page.goto('/espace/bibliotheque?as=eleve-suivi&niveau=A2&vue=cine');
  const proposals = page.getByRole('region', { name: 'Proposées par votre professeur' });
  await expect(proposals.getByRole('heading', { name: 'Ein neuer Job · Un nouveau travail' })).toBeVisible();
  await expect(proposals.getByText('« Idéal avant ton entretien de stage. »')).toBeVisible();
  await proposals.getByRole('link', { name: 'Regarder' }).click();
  await expect(page.getByRole('heading', { name: 'Ein neuer Job · Un nouveau travail', level: 1 })).toBeVisible();
  await expect(page.getByText(/Proposée par votre professeur/)).toBeVisible();

  await page.goto('/espace/bibliotheque?niveau=A2&vue=cine');
  await page.getByRole('button', { name: 'Masquer la proposition : Ein neuer Job · Un nouveau travail' }).click();
  await expect(page.getByText('Proposition masquée. Elle reste accessible dans le Ciné-club.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Proposées par votre professeur' })).toHaveCount(0);
});

test('éditeur du catalogue : « Prendre le temps actuel » dans le lecteur, enregistrement du film au format 1', async ({ page }) => {
  const requested = await fakeYoutube(page, 431.6);
  await page.goto('/espace/catalogue/films?as=admin&reset=1');
  await page.getByRole('link', { name: 'Ouvrir Nicos Weg A1 (A1)' }).click();
  await expect(page.getByRole('heading', { name: 'Nicos Weg A1' })).toBeVisible();
  await page.getByRole('button', { name: /Wo ist …\?/ }).click();
  await page.getByRole('button', { name: 'Charger la vidéo YouTube' }).click();
  await expect(page.locator('iframe[title^="Lecteur YouTube"]')).toBeVisible();
  const start = page.getByLabel('Début', { exact: true });
  await expect(start).toHaveValue('7:00');
  await expect(async () => {
    await page.getByRole('button', { name: 'Prendre le temps actuel du lecteur pour : début' }).click();
    await expect(start).toHaveValue('7:12', { timeout: 1000 });
  }).toPass();
  await expect(page.getByText('Modifications non enregistrées')).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Film enregistré.')).toBeVisible();
  expect(requested.every((url) => url.startsWith('https://www.youtube-nocookie.com/embed/4-eDoThe6qo?'))).toBe(true);

  await page.reload();
  await page.getByRole('button', { name: /Wo ist …\?/ }).click();
  await expect(page.getByLabel('Début', { exact: true })).toHaveValue('7:12');
  await expect(page.getByText('Film publié')).toBeVisible();
});

test('390 px : Ciné-club, séquence, carnet et fiche élève sans débordement horizontal', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeYoutube(page);
  await page.goto('/espace/bibliotheque?as=eleve-suivi&reset=1&vue=cine');
  await expect(page.getByRole('heading', { name: 'Nicos Weg A1' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  for (const step of ['avant', 'regarder', 'apres']) {
    await page.goto(`/espace/cine/nicos-weg-a1/nicos-weg-a1-01?etape=${step}`);
    await expect(page.getByRole('heading', { name: 'Hallo! · Bonjour !', level: 1 })).toBeVisible();
    if (step === 'regarder') {
      await page.getByRole('button', { name: 'Charger la vidéo YouTube' }).click();
      await expect(page.getByRole('button', { name: 'Lecture' })).toBeEnabled();
    }
    if (step === 'apres') await expect(page.getByText('Résultat enregistré · 4 / 5')).toBeVisible();
    expect(await horizontalOverflow(page), `étape ${step}`).toBeLessThanOrEqual(0);
  }
  await page.goto('/espace/mots');
  await expect(page.getByText('gemütlich')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto(`/espace/eleves/${LEA}?as=professeur&onglet=cine`);
  await expect(page.getByRole('heading', { name: 'Ciné-club et mots' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
