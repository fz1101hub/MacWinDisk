// Collaudo completo: pagina vera + motore.sh vero + driver vero (Linux) su immagini NTFS, con i comandi macOS simulati.
// Uso: DRIVER=... MKNTFS=... node prova-app.cjs [cartella screenshot]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { execFile, execFileSync } = require('child_process');
const R = path.join(__dirname, '..'), F = fs.mkdtempSync(os.tmpdir() + '/app-'), OUT = process.argv[2] || F, { DRIVER, MKNTFS } = process.env;
const env = { ...process.env, HOME: F + '/home', FINTO: F, DISCHI_PATH: `${F}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, PATH: `${F}/bin:${process.env.PATH}`, DISCHI_VOLUMI: F + '/Volumes', DISCHI_MACFUSE: F + '/macfuse.plist' };
for (const d of ['bin', 'Volumes/Lavoro', 'home']) fs.mkdirSync(`${F}/${d}`, { recursive: true });
for (const c of 'diskutil launchctl hdiutil osascript mount plutil sw_vers sysctl iconv chown ioreg id'.split(' ')) fs.symlinkSync(__dirname + '/finto-mac.py', `${F}/bin/${c}`);
const macfuse = (v) => fs.writeFileSync(F + '/macfuse.plist', `<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${v}</string></dict></plist>`);
for (const [n, l] of [['a', 'Lavoro'], ['b', 'Backup PC']]) { execFileSync('truncate', ['-s', '64M', `${F}/${n}`]); execFileSync(MKNTFS, ['-F', '-Q', '-q', '-L', l, `${F}/${n}`], { stdio: 'ignore' }); }
execFileSync('python3', [__dirname + '/sporca.py', 'log', F + '/b']);
for (const [d, n] of [['disk4s1', 'a'], ['disk5s1', 'b']]) { fs.rmSync('/dev/' + d, { force: true }); fs.symlinkSync(`${F}/${n}`, '/dev/' + d); }
const base = { build: '27C50', dischi: {
  disk4: { info: { WholeDisk: true, FilesystemType: '', Content: 'GUID_partition_scheme', MediaName: 'Samsung T7', Size: 1e12 } },
  disk4s1: { info: { VolumeName: 'Lavoro', Size: 1e12, TotalSize: 1e12, FreeSpace: 4e11 }, nativo: F + '/Volumes/Lavoro' },
  disk5: { info: { WholeDisk: true, FilesystemType: '', Content: 'FDisk_partition_scheme', MediaName: 'WD <b>Elements</b>', Size: 2e12 } }, disk5s1: { info: { VolumeName: 'Backup PC', Size: 2e12 } },
  disk6: { info: { WholeDisk: true, FilesystemType: '', Content: 'GUID_partition_scheme', MediaName: 'Kingston', Size: 5e11 } }, disk6s1: { info: { VolumeName: '', FilesystemType: '', Content: 'Microsoft Basic Data', Size: 5e11 } } } };
const stato = (x) => fs.writeFileSync(F + '/stato.json', JSON.stringify({ ...JSON.parse(fs.existsSync(F + '/stato.json') ? fs.readFileSync(F + '/stato.json') : JSON.stringify(base)), ...x }));
stato({});
const vero = (p) => p.replace(/^~/, F + '/home');
const chiama = {
  exec: (c) => new Promise((r) => execFile('/bin/bash', ['-c', c], { env, maxBuffer: 1e8 }, (e, stdout, stderr) => r({ stdout, stderr, code: e ? e.code ?? 1 : 0 }))),
  readFile: (p) => fs.readFileSync(vero(p), 'utf8'), mkdir: (p) => { fs.mkdirSync(vero(p), { recursive: true }); }, rename: (a, b) => fs.renameSync(vero(a), vero(b)), rm: (p) => fs.rmSync(vero(p), { force: true }),
  writeFile: (p, d, e) => fs.writeFileSync(vero(p), e === 'utf8' ? d : Buffer.from(d, 'base64')),
};
let permesso = 'prompt'; const extra = [];
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(R, decodeURI(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'text/plain; charset=utf-8' }); r.end(b); }); }).listen(0);
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 980, height: 820 } }), errori = [];
  p.on('pageerror', (e) => errori.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/fonts|ERR_/.test(m.text()) && errori.push(m.text()));
  await p.exposeFunction('__c', async (n, ...a) => { try { return { v: await chiama[n](...a) }; } catch (e) { return { e: e.message }; } });
  await p.exposeFunction('__perm', (s) => { if (s) permesso = s; return permesso; }); await p.exposeFunction('__x', (...a) => { extra.push(a); });
  await p.addInitScript(() => {
    const c = (n) => async (...a) => { a = a.map((x) => { if (!(x instanceof Uint8Array)) return x; let s = ''; for (let i = 0; i < x.length; i += 32768) s += String.fromCharCode(...x.subarray(i, i + 32768)); return btoa(s); }); const r = await window.__c(n, ...a); if (r.e) throw new Error(r.e); return r.v; };
    window.claude = { use: async (n) => (n !== 'desktop' ? null : { fs: Object.fromEntries(['readFile', 'writeFile', 'mkdir', 'rename', 'rm'].map((k) => [k, c(k)])), childProcess: { exec: c('exec') },
      permissions: { state: () => window.__perm(), request: () => window.__perm('granted') }, os: { platform: async () => 'darwin' }, app: { dock: { setIcon: async (u) => { window.__x('icona', u.length); } } }, window: { setOptions: async () => ({}) },
      shell: { openPath: async (q) => window.__x('apri', q), showItemInFolder: async (q) => window.__x('mostra', q) }, install: { state: async () => 'installed' } }) };
  });
  let ko = 0, tot = 0; const ok = (n, c) => { tot++; console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) ko = 1; };
  const testo = () => p.locator('main').innerText(), foto = (n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  const vol = (n) => p.locator('.vol', { hasText: n }), aspetta = (t, ms = 40000) => p.getByText(t).first().waitFor({ timeout: ms });
  macfuse('5.4.1'); await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await aspetta('ha bisogno del tuo permesso'); ok('prima del permesso non si vede nessun disco', !(await testo()).includes('Lavoro\n'));
  await p.locator('#avvisi').getByRole('button', { name: 'Consenti' }).click(); await vol('Lavoro').waitFor();
  ok('dischi elencati', (await p.locator('.unita').count()) === 3); ok('nome del disco mostrato come testo', (await testo()).includes('WD <b>Elements</b>'));
  ok('scrittura bloccata senza preparazione', await vol('Lavoro').getByRole('button', { name: 'Attiva scrittura' }).isDisabled());
  ok('macFUSE vecchio segnalato', (await testo()).includes('Va aggiornato almeno alla 5.5')); ok('contenuto sconosciuto: avverte di non inizializzare', (await vol('Senza nome').innerText()).includes('scegli Ignora'));
  await foto('1-preparazione'); macfuse('5.5.0'); await p.getByRole('button', { name: 'Ricontrolla' }).click({ timeout: 5000 }).catch(() => {}); /* l'app puo' accorgersene da sola prima del clic */ await p.getByRole('button', { name: 'Fai la prova' }).waitFor();
  stato({ errore_driver: ['File system extension not enabled', 21] }); await p.getByRole('button', { name: 'Fai la prova' }).click(); await aspetta("L'estensione di macFUSE è spenta"); ok('estensione spenta spiegata', true);
  await p.getByRole('button', { name: 'Apri le impostazioni' }).click();
  stato({ errore_driver: null }); await p.getByRole('button', { name: 'Fai la prova' }).click(); await aspetta('Prova riuscita'); ok('prova riuscita dalla pagina', true);
  await vol('Lavoro').getByRole('button', { name: 'Attiva scrittura' }).click(); await aspetta('Prima volta con'); ok('conferma alla prima scrittura', true); await foto('2-conferma');
  stato({ errore_driver: ['Operation not permitted', 19] }); await p.getByRole('button', { name: 'Ho capito, attiva' }).click(); await aspetta('Accesso completo al disco'); await foto('3-accesso'); ok('accesso negato spiegato', true);
  await p.getByRole('button', { name: 'Mostra ntfs-3g' }).click(); stato({ errore_driver: null });
  await vol('Lavoro').getByRole('button', { name: 'Attiva scrittura' }).click(); await vol('Lavoro').getByText('Lettura e scrittura').waitFor({ timeout: 40000 }); ok('scrittura attivata dalla pagina', true);
  fs.writeFileSync(F + '/Volumes/Lavoro/da mac.txt', 'ciao'); ok('spazio libero del disco attivo', /liberi su 67 MB/.test(await vol('Lavoro').innerText()));
  await vol('Lavoro').getByRole('button', { name: 'Apri nel Finder' }).click(); ok('apre la cartella giusta', extra.some((x) => x[0] === 'apri' && x[1].endsWith('/Volumes/Lavoro')));
  await vol('Backup PC').getByRole('button', { name: 'Attiva scrittura' }).click(); await p.getByRole('button', { name: 'Ho capito, attiva' }).click(); await vol('Backup PC').getByText('Windows non ha chiuso bene').waitFor({ timeout: 40000 }); ok('disco non chiuso da Windows resta in sola lettura', true); await foto('4-attivi');
  execFileSync('pkill', ['-KILL', '-f', 'ntfs-3g /dev/disk4s1 ']); await aspetta('si è fermato senza confermare'); ok('driver ucciso: la pagina lo dice', true); await vol('Lavoro').getByRole('button', { name: 'Attiva scrittura' }).click({ timeout: 30000 }); await vol('Lavoro').getByText('Lettura e scrittura').waitFor({ timeout: 40000 }); ok('  e il disco si riattiva', true); await p.getByRole('button', { name: 'Ho capito', exact: true }).click();
  await p.reload(); await vol('Lavoro').getByText('Lettura e scrittura').waitFor({ timeout: 20000 }); ok('riaprendo la finestra il disco è ancora attivo', true);
  await p.locator('.unita', { hasText: 'Samsung T7' }).getByRole('button', { name: 'Espelli' }).click(); await aspetta('Puoi staccare il cavo'); ok('espulsione dalla pagina', (await p.locator('.unita').count()) === 2);
  await p.locator('.unita', { hasText: 'Elements' }).getByRole('button', { name: 'Espelli' }).click(); await p.waitForFunction(() => document.querySelectorAll('.unita').length === 1);
  await p.locator('summary').first().click(); await p.getByRole('button', { name: 'Rimuovi driver' }).click(); ok('prima di rimuovere chiede conferma', fs.existsSync(F + '/home/Library/Application Support/Dischi Windows/ntfs-3g')); await p.getByRole('button', { name: 'Sì, rimuovi' }).click(); await aspetta('Driver e file rimossi'); ok('rimozione pulita', !fs.existsSync(F + '/home/Library/Application Support/Dischi Windows'));
  ok('icona impostata', extra.some((x) => x[0] === 'icona' && x[1] < 256000)); ok('nessun errore nella pagina' + (errori.length ? ': ' + errori.join(' | ') : ''), !errori.length);
  fs.mkdirSync(F + '/m'); const d = require('child_process').spawn(DRIVER, [F + '/a', F + '/m', '-o', 'ro,no_detach'], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700)); ok('il file scritto è davvero nel disco', fs.existsSync(F + '/m/da mac.txt')); execFileSync('umount', [F + '/m']);
  await b.close(); srv.close(); for (const x of ['disk4s1', 'disk5s1']) fs.unlinkSync('/dev/' + x); console.log(`${tot} controlli, ${ko ? 'CON ERRORI' : 'tutti riusciti'}`); process.exit(ko);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
