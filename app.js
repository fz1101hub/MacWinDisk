{
// Dischi Windows: interfaccia. Le operazioni sui dischi stanno tutte in motore/motore.sh.txt.
const CARTELLA = '~/Library/Application Support/Dischi Windows';
const SHA = {
  arm64: 'b5d37b510a20d731b66325922c335b23504bd39904c63a82991e75463ace1148',
  x86_64: '458e33629cf7178207b24fd972ca0fb59638afae274c564358f91d57852e9efa',
};
const $ = (id) => document.getElementById(id);
const h = (tag, p = {}, ...figli) => {
  const e = document.createElement(tag); e._on = {};
  for (const [k, v] of Object.entries(p)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) { e._on[k.slice(2)] = v; e.addEventListener(k.slice(2), (ev) => e._on[k.slice(2)]?.(ev)); }
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...figli.flat(9).filter((f) => f != null && f !== false));
  return e;
};
// Aggiorna la pagina cambiando solo cio' che e' diverso: chi usa la tastiera non perde il posto e un clic non va a vuoto.
const chiaveDi = (n) => `${n.nodeName}|${n.dataset?.k ?? (n.nodeName === 'BUTTON' ? n.textContent : '')}`;
const riempi = (padre, nuovi) => {
  const vecchi = [...padre.childNodes];
  const finali = nuovi.map((n) => {
    const j = vecchi.findIndex((v) => v && chiaveDi(v) === chiaveDi(n)); if (j < 0) return n;
    const a = vecchi[j]; vecchi[j] = null;
    if (a.nodeType === 3) { if (a.data !== n.data) a.data = n.data; return a; }
    for (const { name } of [...a.attributes]) if (!n.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of n.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    a._on = n._on; riempi(a, [...n.childNodes]); return a;
  });
  vecchi.forEach((v) => v?.remove());
  finali.forEach((e, i) => { if (padre.childNodes[i] !== e) padre.insertBefore(e, padre.childNodes[i] ?? null); });
};
const almeno = (v, min) => {
  const a = String(v || '0').split('.').map(Number), b = min.split('.').map(Number);
  for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
};
const peso = (n) => {
  if (!n) return '0 GB';
  const u = ['byte', 'kB', 'MB', 'GB', 'TB', 'PB']; let i = 0;
  while (Math.round(n) >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return n.toLocaleString('it-IT', { maximumFractionDigits: i > 3 || n < 10 ? 1 : 0 }) + ' ' + u[i];
};

/* ---------- stato dell'app ---------- */
const A = {
  modo: 'avvio',          // avvio | anteprima | mac | altro
  permesso: 'prompt', installa: null,
  s: null,                // ultimo "stato" del motore
  dischi: [], lavori: {}, // lavori: id -> {modo, motivo, punto}
  corso: null,            // {id, testo} operazione in corso
  esiti: {},              // id -> {esito, dettaglio, chi} ultimo problema su quel volume
  prova: null,            // ultimo problema della prova
  avviso: null, chiedi: null, conferma: null,
  lettura: null,          // i dischi non si leggono: messaggio a parte, non deve coprire gli altri
  velocita: {},           // disco -> [byte letti, byte scritti] al secondo
  gravi: [],              // scritture forse perse: restano finche' non si preme "Ho capito", anche riaprendo l'app
};
let desktop = null;
const righe = [];
const annota = (t) => { righe.push(`[${new Date().toLocaleTimeString('it-IT')}] ${t}`); if (righe.length > 200) righe.shift(); $('registro').textContent = righe.join('\n'); };
const ricorda = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* senza memoria si chiede di nuovo */ } } };
try { A.gravi = JSON.parse(ricorda.get('gravi')) || []; } catch { /* niente di salvato */ }
const grave = (testo) => { if (testo && !A.gravi.includes(testo)) A.gravi.push(testo); ricorda.set('gravi', JSON.stringify(A.gravi)); };
const annuncia = (t) => { $('voce').textContent = t; };

/* ---------- lettura dei plist di diskutil ---------- */
const valore = (n) => {
  switch (n.tagName) {
    case 'dict': { const o = {}; const c = [...n.children]; for (let i = 0; i + 1 < c.length; i += 2) o[c[i].textContent] = valore(c[i + 1]); return o; }
    case 'array': return [...n.children].map(valore);
    case 'integer': case 'real': return Number(n.textContent);
    case 'true': return true;
    case 'false': return false;
    default: return n.textContent;
  }
};
const plist = (testo) => testo.split(/(?=<\?xml)/).filter((t) => t.includes('<plist')).map((t) => {
  // un nome con caratteri di controllo renderebbe illeggibile l'intero elenco
  const r = new DOMParser().parseFromString(t.trim().replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, ''), 'text/xml').querySelector('plist > dict');
  return r ? valore(r) : null;
}).filter((d) => d?.DeviceIdentifier);

const FORMATI = { ntfs: 'NTFS', exfat: 'exFAT', msdos: 'FAT32' };
const NOME_PROVA = 'Prova Dischi Windows';
// Da un elenco di "diskutil info" ai dischi fisici con i loro volumi Windows.
const raggruppa = (info) => {
  const interi = {}, dischi = {};
  for (const d of info) if (d.WholeDisk || !/s\d+$/.test(d.DeviceIdentifier)) interi[d.DeviceIdentifier] = d;
  for (const d of info) {
    const id = d.DeviceIdentifier, intero = id.replace(/s\d+$/, '');
    const nota = d.FilesystemType === 'msdos' ? /FAT(12|16|32)/.exec(`${d.FilesystemName} ${d.FilesystemUserVisibleName}`)?.[0] ?? 'FAT32' : FORMATI[d.FilesystemType];
    if (d.VolumeName === NOME_PROVA && d.BusProtocol === 'Disk Image') continue;
    const muto = !d.FilesystemType && /Microsoft Basic Data|Windows_NTFS/.test(d.Content || '');
    if (/Recovery/.test(d.Content || '') || d.VirtualOrPhysical === 'Virtual' && !nota || !nota && !muto) continue;
    const w = interi[intero] || {}, est = d.RemovableMediaOrExternalDevice !== false && (d.RemovableMediaOrExternalDevice || !d.Internal);
    const g = dischi[intero] ||= { id: intero, modello: (w.MediaName || d.MediaName || w.IORegistryEntryName || 'Disco').trim(), dim: w.Size || w.TotalSize || d.Size, bus: d.BusProtocol, esterno: est, volumi: [] };
    g.volumi.push({ id, nome: d.VolumeName || (muto ? 'Senza nome' : nota), formato: nota || null, dim: d.VolumeSize || d.TotalSize || d.Size, libero: d.FreeSpace ?? null,
      punto: d.MountPoint || '', scrivibile: !!d.WritableVolume, chiave: d.VolumeUUID || d.DiskUUID || `${d.VolumeName}-${d.Size}`, chi: `${g.modello}|${d.VolumeName}|${d.Size}`, esterno: est });
  }
  return Object.values(dischi).filter((g) => g.id !== 'disk0' || g.volumi.some((v) => v.formato === 'NTFS'));
};

/* ---------- motore vero (Mac) ---------- */
const mac = {
  async esegui(cmd, arg = '', ms = 60000) {
    if (arg && !/^disk\d+(s\d+)?$/.test(arg)) throw new Error('identificativo non valido');
    const r = await desktop.childProcess.exec(`/bin/sh "$HOME/Library/Application Support/Dischi Windows/motore.sh" ${cmd} ${arg}`, { timeout: ms });
    if (cmd !== 'stato' && cmd !== 'elenco') annota(`${cmd} ${arg}\n${(r.stdout + r.stderr).trim()}`);
    if (r.truncated) throw new Error('risposta incompleta dal comando ' + cmd);
    if (r.code !== 0) throw new Error((r.stderr || `il comando ${cmd} si è interrotto`).trim());
    return r.stdout;
  },
  righe(t) {
    const o = { lavori: {}, spazi: {}, traffico: {}, dettaglio: [] };
    for (const l of t.split('\n')) {
      const i = l.indexOf('='); if (i < 1) continue;
      const k = l.slice(0, i), v = l.slice(i + 1);
      if (k === 'lavoro') { const [id, modo, motivo, , ...p] = v.split('|'); o.lavori[id] = { modo, motivo, punto: p.join('|') }; }
      else if (k === 'spazio') { const [id, tot, lib] = v.split('|'); o.spazi[id] = { tot: tot * 1024, lib: lib * 1024 }; }
      else if (k === 'traffico') { const [id, l, s] = v.split('|'); o.traffico[id] = [+l, +s]; }
      else if (k === 'dettaglio') o.dettaglio.push(v); else o[k] = v;
    }
    o.dettaglio = o.dettaglio.join('\n').trim();
    return o;
  },
  async scarica(f) { const r = await fetch(f); if (!r.ok) throw new Error(`non riesco a scaricare ${f.split('/').pop()}`); return r; },
  async installaScript() {
    const nuovo = await (await this.scarica('motore/motore.sh.txt')).text();
    if (!nuovo.startsWith('#!/bin/sh')) throw new Error('file del motore non disponibile');
    const f = CARTELLA + '/motore.sh';
    const vecchio = await desktop.fs.readFile(f, 'utf8').catch(() => '');
    if (vecchio === nuovo) return;
    await desktop.fs.mkdir(CARTELLA, { recursive: true });
    await desktop.fs.writeFile(f + '.nuovo', nuovo, 'utf8'); await desktop.fs.rename(f + '.nuovo', f);
  },
  // Prima il disco finto, per ultimo il driver: se qualcosa si interrompe a meta', al prossimo avvio si ricomincia da capo.
  async installaDriver(arch) {
    const im = await (await this.scarica('motore/prova-vuota.json')).json(), b = new Uint8Array(im.dimensione);
    for (const [o, x, n] of im.blocchi) if (n !== undefined) b.fill(n, o, o + x); else b.set(Uint8Array.from(atob(x), (c) => c.charCodeAt(0)), o);
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (sha !== im.sha256) throw new Error('il disco finto scaricato non è integro');
    await desktop.fs.writeFile(CARTELLA + '/prova-vuota.img', b);
    const b64 = (await (await this.scarica(`motore/ntfs-3g-${arch}.b64.txt`)).text()).trim();
    const f = CARTELLA + '/ntfs-3g';
    await desktop.fs.writeFile(f + '.nuovo', b64, 'base64');
    const r = await desktop.childProcess.exec('cd "$HOME/Library/Application Support/Dischi Windows" && chmod 755 ntfs-3g.nuovo && shasum -a 256 ntfs-3g.nuovo');
    if (!r.stdout.startsWith(SHA[arch])) { await desktop.fs.rm(f + '.nuovo', { force: true }); throw new Error('il driver scaricato non è integro'); }
    await desktop.fs.rename(f + '.nuovo', f);
    annota(`driver ntfs-3g ${arch} installato`);
  },
  async stato() { return this.righe(await this.esegui('stato')); },
  async elenco() { return raggruppa(plist(await this.esegui('elenco'))); },
  async azione(cmd, id) { return this.righe(await this.esegui(cmd, id, 900000)); },
  apri: (p) => desktop.shell.openPath(p),
  async impostazioni(q) { const r = await desktop.childProcess.exec(`open "x-apple.systempreferences:${q}"`); if (r.code) throw new Error('non riesco ad aprire le Impostazioni di Sistema'); },
  mostraDriver: () => desktop.shell.showItemInFolder(CARTELLA + '/ntfs-3g'),
};

/* ---------- anteprima (browser): dischi di esempio, nessun comando ---------- */
const GB = 1e9;
const finto = {
  st: { macos: '27.2', arch: 'arm64', macfuse: '5.5.0', motore: SHA.arm64, immagine: 'ok', prova: 'ok', lavori: { disk6s1: { modo: 'rw', motivo: '', punto: '/Volumes/Archivio foto' } }, spazi: {} },
  d: [
    { id: 'disk5', modello: 'Samsung T7', dim: 1000 * GB, esterno: true, volumi: [{ id: 'disk5s2', nome: 'Lavoro', formato: 'NTFS', dim: 1000 * GB, libero: 388 * GB, punto: '/Volumes/Lavoro', scrivibile: false, chiave: 'a', esterno: true }] },
    { id: 'disk6', modello: 'WD Elements', dim: 2000 * GB, esterno: true, volumi: [{ id: 'disk6s1', nome: 'Archivio foto', formato: 'NTFS', dim: 2000 * GB, libero: 540 * GB, punto: '', scrivibile: false, chiave: 'b', esterno: true }] },
    { id: 'disk7', modello: 'SanDisk Ultra', dim: 64 * GB, esterno: true, volumi: [{ id: 'disk7s1', nome: 'CHIAVETTA', formato: 'exFAT', dim: 64 * GB, libero: 51 * GB, punto: '/Volumes/CHIAVETTA', scrivibile: true, chiave: 'c', esterno: true }] },
  ],
  async stato() { return structuredClone(this.st); },
  async elenco() { return structuredClone(this.d); },
  async azione(cmd, id) {
    await new Promise((r) => setTimeout(r, 900));
    annota(`anteprima: ${cmd} ${id || ''}`);
    if (cmd === 'monta') { this.st.lavori[id] = { modo: 'rw', motivo: '', punto: '/Volumes/Esempio' }; return { esito: 'scrittura' }; }
    if (cmd === 'espelli') { const w = id.replace(/s\d+$/, ''); for (const x of Object.keys(this.st.lavori)) if (x.startsWith(w + 's')) delete this.st.lavori[x]; this.d = this.d.filter((x) => x.id !== w); return { esito: 'espulso' }; }
    return { esito: 'ok' };
  },
  apri() {}, impostazioni() {}, mostraDriver() {},
};
const M = () => (A.modo === 'mac' ? mac : finto);

/* ---------- testi ---------- */
const PERCHE = {
  aperto: 'Windows non ha chiuso bene questo disco: è stato staccato senza espellerlo, o il PC si è spento di colpo.',
  ibernato: 'Windows è ibernato su questo disco, spesso per colpa dell\'avvio rapido.',
  annullato: 'Hai annullato la richiesta della password. Non è cambiato nulla.',
  occupato: 'Un programma sta usando il disco. Chiudi i file e le finestre aperte da lì, poi riprova.',
  in_scrittura: 'Il driver sta ancora scrivendo. Non staccare il cavo: aspetta e premi di nuovo Espelli.',
  dati_persi: 'Il disco ha rifiutato alcune scritture: i file copiati per ultimi potrebbero mancare o essere incompleti. Tieni gli originali e controlla il disco su Windows con chkdsk.',
  accesso: 'macOS ha impedito al driver di aprire il disco. Va autorizzato una volta in Accesso completo al disco.',
  permesso: 'macOS non ha concesso l\'accesso alla partizione.',
  estensione: 'L\'estensione di macFUSE è spenta. Accendila nelle Impostazioni di Sistema, come spiegato nella preparazione qui sotto, poi riprova.',
  rovinato: 'Il driver ha trovato errori nel disco. Va controllato da Windows con chkdsk prima di scriverci.',
  macfuse: 'Il driver non trova macFUSE. Reinstallalo e riprova.',
  protetto: 'Il disco è protetto da scrittura: controlla se ha un interruttore di blocco.',
  prova_mancante: 'Prima serve la prova su un disco finto, qui sotto.',
  interno: 'È un disco interno: l\'app scrive solo su quelli esterni.',
  immagine: 'Non è stato possibile creare il disco finto.',
  scrittura_fallita: 'Il disco finto si è aperto ma la scrittura non è riuscita.',
  rilettura_fallita: 'I file scritti sul disco finto non sono stati riletti identici. La scrittura resta bloccata.',
  chiusura_fallita: 'Il disco finto non si è chiuso correttamente.',
  launchd: 'macOS non ha avviato il driver.',
  cambiato: 'Mentre aspettavo la password il disco è cambiato o è stato staccato. Per sicurezza non ho attivato nulla: riprova.',
  staccato: 'Il disco non è più collegato.',
  in_corso: 'Un\'altra finestra di questa app sta lavorando sui dischi. Aspetta qualche secondo e riprova.',
  non_ntfs: 'Questo volume non è più in formato NTFS.',
  ignoto: 'Il driver lo ha aperto in sola lettura senza dire perché. Spesso dipende da come è stato chiuso su Windows.',
};
const spiega = (e) => PERCHE[e] || 'Qualcosa non ha funzionato. Apri Dettagli tecnici in fondo per vedere il messaggio originale.';
const RIPARABILE = new Set(['aperto', 'ibernato', 'rovinato', 'ignoto']);

/* ---------- azioni ---------- */
const ESTENSIONI = 'com.apple.LoginItems-Settings.extension?ExtensionItems';
const DISCO_COMPLETO = 'com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles';
let firma = '', leggendo = null, conti = null;
// Dai byte contati da macOS fra due letture. Se l'app e' rimasta nascosta la media non direbbe nulla: si riparte.
const misura = (t) => {
  const ora = performance.now(), dt = conti ? (ora - conti.ora) / 1000 : 0;
  if (conti && dt < 2) return;
  const v = {}; if (dt && dt < 12) for (const [id, n] of Object.entries(t || {})) { const p = conti.t[id]; if (p) v[id] = n.map((x, i) => Math.max(0, x - p[i]) / dt); }
  A.velocita = v; conti = { ora, t: t || {} };
};
const leggi = async (forza) => {
  while (leggendo) { await leggendo; if (!forza) return; }     // dopo un'azione serve una lettura nuova, non quella gia' in corso
  let fatto; leggendo = new Promise((r) => { fatto = r; });
  try {
    const s = await M().stato();
    const f = `${s.montaggi}/${s.dischi}`;
    if (forza || f !== firma || A.modo !== 'mac') { A.dischi = await M().elenco(); firma = f; }
    A.s = s; A.lavori = s.lavori; A.lettura = null; misura(s.traffico);
    // Gli errori valgono per quel disco, non per il prossimo che prende lo stesso posto.
    const v = Object.fromEntries(A.dischi.flatMap((g) => g.volumi).map((x) => [x.id, x.chi]));
    for (const [id, e] of Object.entries(A.esiti)) if (v[id] !== e.chi || e.esito === 'in_scrittura' && !s.lavori[id]) delete A.esiti[id];
  } catch (e) { annota('lettura: ' + e.message); A.lettura = 'Non riesco a leggere i dischi: ' + e.message; }
  finally { leggendo = null; fatto(); }
};
const durante = async (id, testo, f) => {
  if (A.corso) return;
  Object.assign(A, { corso: { id, testo }, avviso: null, conferma: null }); disegna();
  try { await f(); } catch (e) { annota('errore: ' + e.message); A.avviso = { male: true, testo: 'Operazione non riuscita: ' + e.message }; }
  if (A.rimosso) Object.assign(A, { s: null, dischi: [], lavori: {} });
  else if (A.modo !== 'mac' || A.permesso === 'granted') {
    const prima = { ...A.esiti }; await leggi(true);
    // Il disco non c'e' piu': il problema si dice in alto, altrimenti non lo vedrebbe nessuno.
    for (const [k, e] of Object.entries(prima)) if (!A.esiti[k] && e.esito !== 'in_scrittura') A.avviso ||= { male: true, testo: spiega(e.esito) };
    if (A.modo === 'mac') { await sistema(); if (!A.avviso?.male) await aggiornaDriver().catch((e) => { annota('driver: ' + e.message); A.avviso ||= { male: true, testo: 'Driver non installato: ' + e.message }; }); }
  }
  A.corso = null; disegna();
};
const attiva = (v, sicuro) => {
  if (!sicuro && ricorda.get('visto-' + v.chiave) !== '1') { A.chiedi = v.id; delete A.esiti[v.id]; disegna(); return $('lista').querySelector('.avviso button')?.focus(); }
  A.chiedi = null; ricorda.set('visto-' + v.chiave, '1');
  return durante(v.id, 'Attivo la scrittura. macOS chiederà la password di un amministratore.', async () => {
    delete A.esiti[v.id]; const r = await M().azione('monta', v.id);
    if (!['scrittura', 'sola_lettura', 'gia_attivo'].includes(r.esito)) A.esiti[v.id] = { ...r, chi: v.chi };
    else annuncia(r.esito === 'sola_lettura' ? `«${v.nome}» resta in sola lettura.` : `Ora puoi salvare file su «${v.nome}».`);
    if (r.avviso === 'doppio') A.avviso = { testo: `macOS ha riaperto anche una seconda copia di «${v.nome}» in sola lettura. Se nel Finder ne vedi due, espelli il disco e ricollegalo.` };
  });
};
const espelli = (g) => durante(g.id, 'Chiudo il disco. Non staccare ancora il cavo.', async () => {
  const v = g.volumi[0], nomi = `«${g.volumi.map((x) => x.nome).join('», «')}»`, r = await M().azione('espelli', g.id);
  if (r.esito === 'espulso') { A.avviso = { testo: `${nomi} è chiuso. Puoi staccare il cavo.` }; delete A.esiti[v.id]; }
  else if (r.esito === 'dati_persi') grave(`${nomi} è chiuso, ma non tutto è stato scritto. ${PERCHE.dati_persi}`);
  else if (r.esito === 'staccato') { if (!g.volumi.some((x) => A.lavori[x.id])) A.avviso = { testo: `${nomi} non è più collegato.` }; }
  else A.esiti[v.id] = { ...r, chi: v.chi };
});
// Un disco attivo staccato senza espellerlo, o un driver che si e' fermato da solo: si libera quello che resta e lo si dice.
const provati = new Set();
const sistema = async () => {
  for (const [id, l] of Object.entries(A.lavori)) {
    if (l.modo !== 'staccato' && l.modo !== 'interrotto' || provati.has(id + l.punto)) continue;
    provati.add(id + l.punto); const nome = l.punto.split('/').pop(), r = await mac.azione('libera', id).catch((e) => ({ esito: e.message }));
    if (l.modo === 'staccato') grave(`«${nome}» è stato staccato mentre era attivo. I file copiati per ultimi potrebbero mancare o essere incompleti: ricollegalo e controllali. La prossima volta premi prima Espelli.`);
    else if (r.esito !== 'ok') grave(`Il driver di «${nome}» si è fermato senza confermare di aver scritto tutto. I file copiati per ultimi potrebbero mancare o essere incompleti: controllali e tieni gli originali.`);
    if (r.esito === 'ok' || r.esito === 'dati_persi') provati.delete(id + l.punto);
    await leggi(true);
  }
};
const prova = () => durante('prova', 'Scrivo e rileggo su un disco finto…', async () => {
  const r = await M().azione('prova'); A.prova = r.esito === 'ok' ? null : r;
  if (r.esito === 'ok') A.avviso = { testo: r.veloce === '0' ? 'Prova riuscita, ma su questo Mac la scrittura veloce non funziona: l\'app userà quella normale, più lenta.' : 'Prova riuscita: il driver scrive e rilegge correttamente su questo Mac.' };
});
const consenti = () => durante('permesso', 'Rispondi alla richiesta di Claude.', async () => { await desktop.permissions.request(['full-access']); await avviaMac(); });

const driverOk = () => A.s && SHA[A.s.arch] === A.s.motore && A.s.immagine === 'ok';
// Il driver si aggiorna solo quando nessun disco lo sta usando.
const aggiornaDriver = async () => {
  if (!A.s || driverOk() || Object.keys(A.s.lavori).length) return;
  const nuovo = !!A.s.motore, prima = A.corso; A.corso = { id: 'driver', testo: 'Installo il driver…' }; disegna();
  try { await mac.installaDriver(A.s.arch); } finally { A.corso = prima; }
  await leggi(true);
  if (nuovo && A.s?.prova !== 'ok') A.avviso ||= { testo: 'Il driver è stato aggiornato: rifai la prova qui sotto prima di attivare i dischi.' };
};
const avviaMac = async () => {
  A.permesso = await desktop.permissions.state('full-access');
  if (A.permesso !== 'granted') return Object.assign(A, { s: null, dischi: [], lavori: {} });
  await mac.installaScript(); provati.clear();
  await leggi(true); await sistema(); await aggiornaDriver();
};

/* ---------- disegno ---------- */
const pronto = () => A.s && A.s.prova === 'ok' && almeno(A.s.macfuse, '5.5.0') && almeno(A.s.macos, '15.4');
const errore = (e) => { annota('errore: ' + e.message); A.avviso = { male: true, testo: 'Operazione non riuscita: ' + e.message }; disegna(); };
const bott = (t, f, p = {}) => h('button', { type: 'button', onclick: async (e) => { try { await f(e); } catch (x) { errore(x); } }, disabled: !!A.corso, ...p }, t);
const bottAccesso = () => [bott('Apri le impostazioni', () => M().impostazioni(DISCO_COMPLETO)), bott('Mostra ntfs-3g', () => M().mostraDriver(), { class: 'sec' })];
const COME_ACCESSO = 'Premi i due pulsanti qui sotto, trascina il file ntfs-3g dalla finestra del Finder nell\'elenco di Accesso completo al disco, poi riprova.';

const volume = (v) => {
  const l = A.lavori[v.id], corso = A.corso?.id === v.id, e = A.esiti[v.id];
  let c = '', stato, az = [], sotto = null;
  if (corso) { c = 'attesa'; stato = A.corso.testo; }
  else if (l?.modo === 'rw') { c = 'rw'; stato = 'Lettura e scrittura'; az = [bott('Apri nel Finder', () => M().apri(l.punto))]; }
  else if (l?.modo === 'ro') { c = 'ro'; stato = 'Sola lettura'; sotto = spiega(l.motivo || 'ignoto'); az = [bott('Apri nel Finder', () => M().apri(l.punto), { class: 'sec' })]; }
  else if (l?.modo === 'interrotto' || l?.modo === 'staccato') { c = 'ro'; stato = 'Il driver si è fermato'; }
  else if (l) { c = 'attesa'; stato = 'Sta finendo di scrivere: non staccare il cavo'; }
  else if (!v.formato) { stato = 'Contenuto non riconosciuto'; sotto = 'Può essere protetto da BitLocker, in formato ReFS o danneggiato: questa app non lo apre. Se macOS propone di inizializzarlo, scegli Ignora, altrimenti cancelli tutto.'; }
  else if (v.formato !== 'NTFS') { c = v.scrivibile ? 'rw' : ''; stato = v.scrivibile ? 'Lettura e scrittura, ci pensa già macOS' : v.punto ? 'Sola lettura' : 'Non montato'; if (v.punto) az = [bott('Apri nel Finder', () => M().apri(v.punto), { class: 'sec' })]; }
  else if (!v.esterno) { c = 'ro'; stato = 'Sola lettura: è un disco interno, l\'app non ci scrive'; }
  else {
    c = v.punto ? 'ro' : ''; stato = v.punto ? 'Sola lettura: puoi aprire i file, non salvarli' : 'Non montato';
    az = [bott('Attiva scrittura', () => attiva(v), { disabled: !!A.corso || !pronto(), title: pronto() ? null : 'Completa prima la preparazione qui sotto' })];
  }
  const sp = l && A.s?.spazi?.[v.id]; if (sp?.tot) v = { ...v, dim: sp.tot, libero: sp.lib };
  const usato = v.libero != null && v.dim ? Math.max(0, Math.min(100, 100 * (1 - v.libero / v.dim))) : null;
  return h('div', { class: 'vol ' + c, 'data-k': v.id },
    h('div', {}, h('h3', {}, v.nome), h('p', { class: 'spazio' }, [v.formato, usato == null || (!v.punto && !v.libero) ? peso(v.dim) : `${peso(v.libero)} liberi su ${peso(v.dim)}`].filter(Boolean).join(', '))),
    h('div', { class: 'az' }, az),
    usato != null && (v.punto || v.libero) ? h('div', { class: 'barra largo', style: 'max-width:none', role: 'img', 'aria-label': `Spazio usato: ${Math.round(usato)}%` }, h('i', { style: `width:${usato}%` })) : null,
    h('p', { class: 'stato largo' }, h('span', { class: 'luce' }), h('span', {}, stato)),
    sotto && h('p', { class: 'largo' }, sotto, l?.modo === 'ro' && RIPARABILE.has(l.motivo || 'ignoto') ? [' ', h('a', { href: '#rimedi', style: 'color:#0a4a50' }, 'Come si risolve')] : null),
    A.chiedi === v.id && h('div', { class: 'avviso largo' }, h('p', {}, `Prima volta con «${v.nome}». Userai un driver che non è di Apple né di Microsoft: se qui c'è l'unica copia di file importanti, copiali prima da un'altra parte.`),
      h('div', { class: 'az' }, bott('Ho capito, attiva', () => attiva(v, true)), bott('Annulla', () => { A.chiedi = null; disegna(); }, { class: 'sec' }))),
    e && h('div', { class: 'avviso largo', role: 'alert' }, h('p', {}, spiega(e.esito)),
      e.esito === 'accesso' && h('p', { style: 'margin-top:8px' }, COME_ACCESSO),
      h('div', { class: 'az' },
        e.esito === 'accesso' && bottAccesso(),
        e.esito === 'estensione' && bott('Apri le impostazioni', () => M().impostazioni(ESTENSIONI)),
        bott('Chiudi', () => { delete A.esiti[v.id]; disegna(); }, { class: 'sec' }))));
};

const velocita = (id) => {
  const [l, s] = (A.velocita[id] || [0, 0]).map((x) => (x < 5e5 ? '' : (x / 1e6).toLocaleString('it-IT', { maximumFractionDigits: x < 1e7 ? 1 : 0 })));
  return s && l ? `Scrive a ${s} e legge a ${l} MB al secondo` : s ? `Scrive a ${s} MB al secondo` : l ? `Legge a ${l} MB al secondo` : '';
};
const unita = (g) => h('article', { class: 'unita', 'data-k': g.id },
  h('div', { class: 'testa' },
    h('p', {}, A.corso?.id === g.id ? A.corso.testo : `${g.modello}, ${peso(g.dim)}`),
    A.corso?.id !== g.id && velocita(g.id) && h('p', { class: 'vel' }, velocita(g.id)),
    g.esterno && bott('Espelli', () => espelli(g), { class: 'sec' })),
  g.volumi.map(volume));

const SEGNO = {
  fatto: '<circle cx="13" cy="13" r="12" fill="#0f8f80"/><path d="M7.5 13.5l3.7 3.7 7.3-8" fill="none" stroke="#fff" stroke-width="2.4"/>',
  fare: '<circle cx="13" cy="13" r="11" fill="none" stroke="currentColor" stroke-width="2"/>',
  male: '<circle cx="13" cy="13" r="12" fill="#e2563a"/><path d="M13 6.5v8M13 18v2" stroke="#fff" stroke-width="2.6"/>',
};
const passi = () => {
  const mac = A.modo === 'mac', s = mac ? A.s : null, perm = mac && A.permesso === 'granted', p = [];
  const mos = s && almeno(s.macos, '15.4'), mf = s && almeno(s.macfuse, '5.5.0'), dr = mac && driverOk(), vecchio = s && !dr && s.motore && !!Object.keys(A.lavori).length;
  p.push({ t: 'Permesso all\'app', d: 'Serve per vedere i dischi e avviare il driver. Lo chiede Claude, una volta per ogni versione dell\'app.', ok: perm, male: A.permesso === 'denied',
    az: mac && !perm && [A.permesso === 'denied' ? bott('Cambia il permesso', () => durante('permesso', '', async () => { await desktop.permissions.manage(); await avviaMac(); }), { class: 'pr' }) : A.permesso === 'prompt' && bott('Consenti', consenti, { class: 'pr' })] });
  p.push({ t: s ? `macOS ${s.macos}` : 'macOS 15.4 o successivo', d: s && !mos ? 'Questa versione è troppo vecchia: serve macOS 15.4 o successivo.' : 'Da questa versione i driver dei dischi funzionano senza estensioni del kernel: non devi abbassare la sicurezza del Mac.', ok: mos, male: s && !mos });
  p.push({ t: s?.macfuse ? `macFUSE ${s.macfuse}` : 'macFUSE 5.5 o successivo', d: s?.macfuse && !mf ? 'Va aggiornato almeno alla 5.5, che riduce il rischio di dati rovinati su macOS 26 e 27.' : 'Gratuito. Scarica il file .dmg, aprilo e segui l\'installazione, poi torna qui.', ok: mf, male: s?.macfuse && !mf,
    az: !mac ? [h('a', { class: 'btn sec', style: 'color:var(--link)', href: 'https://github.com/macfuse/macfuse/releases/latest' }, 'Scarica macFUSE')] : s && !mf && [h('a', { class: 'btn', style: 'background:#0a4a50;color:#fff', href: 'https://github.com/macfuse/macfuse/releases/latest' }, 'Scarica macFUSE'), bott('Ricontrolla', () => durante('x', '', async () => {}), { class: 'sec' })] });
  if (mac && s) p.push({ t: 'Driver ntfs-3g', d: dr ? 'Installato nella cartella dell\'app.' : A.corso?.id === 'driver' ? 'Lo sto installando…' : vecchio ? 'C\'è una versione nuova. Si installa da sola appena espelli i dischi attivi, poi va rifatta la prova.' : 'Non è ancora installato: serve la connessione a Internet.', ok: dr, male: !dr && !vecchio && A.corso?.id !== 'driver',
    az: !dr && !vecchio && [bott('Installa', () => durante('x', '', avviaMac), { class: 'pr' })] });
  p.push({ t: 'Estensioni di macFUSE accese', d: `In Impostazioni di Sistema, Generali, Elementi login ed estensioni, Estensioni file system: accendi ${s && !almeno(s.macos, '26') ? '"macFUSE (local)"' : '"macFUSE" e "macFUSE (local)"'}.`, ok: s?.prova === 'ok', male: A.prova?.esito === 'estensione',
    az: mf && s.prova !== 'ok' && [bott('Apri le impostazioni', () => M().impostazioni(ESTENSIONI), { class: 'sec' })] });
  p.push({ t: 'Prova su un disco finto', d: A.corso?.id === 'prova' ? A.corso.testo : A.prova ? spiega(A.prova.esito) + (A.prova.esito === 'accesso' ? ' ' + COME_ACCESSO : '') : 'Scrive e rilegge alcuni file su un piccolo disco NTFS finto. Finché non riesce, l\'app non tocca i tuoi dischi. Va rifatta quando cambia la versione di macOS, di macFUSE o del driver.', ok: s?.prova === 'ok', male: !!A.prova,
    az: mf && mos && (dr || vecchio) && [A.prova?.esito === 'accesso' && bottAccesso(), bott(s.prova === 'ok' ? 'Ripeti' : 'Fai la prova', prova, { class: s.prova === 'ok' ? '' : 'pr', disabled: !!A.corso || !!Object.keys(A.lavori).length && s.prova === 'ok' })] });
  let prima = true;
  return p.map((x) => {
    const tipo = x.ok ? 'fatto' : x.male ? 'male' : 'fare', poi = mac && !x.ok && !prima; if (!x.ok) prima = false;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); g.setAttribute('viewBox', '0 0 26 26'); g.setAttribute('role', 'img');
    g.setAttribute('aria-label', x.ok ? 'Fatto' : x.male ? 'Da risolvere' : 'Da fare'); g.innerHTML = SEGNO[tipo];
    return h('li', { 'data-k': x.k ?? x.t.split(' ')[0], class: (x.ok ? 'fatto' : '') + (poi && !x.az ? ' poi' : '') }, g, h('div', {}, h('h3', {}, x.t), h('p', {}, x.d)), h('div', { class: 'az' }, x.az || []));
  });
};

const nota = (testo, male, ...b) => h('div', { class: 'nota' + (male ? ' male' : ''), 'data-k': testo }, h('p', {}, testo), ...b);
// Dove si trovava la tastiera: se quel pulsante sparisce o si spegne, ci si resta vicini.
let posto = null;
document.addEventListener('focusin', (e) => { posto = e.target.closest('[data-k]')?.dataset.k ?? null; });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('button,a,summary')) posto = null; });
const disegna = () => {
  const n = [], chiudi = (t, f, p = { class: 'sec' }) => bott(t, () => { f(); disegna(); }, { disabled: false, ...p });
  if (A.modo === 'altro') n.push(nota('Questa app serve solo su Mac: Windows legge e scrive già i dischi NTFS da solo.', true));
  if (A.modo === 'anteprima') {
    const i = A.installa, b = i === 'available' ? bott('Installa sul Mac', async () => { const r = await desktop.install.request(); A.installa = r === 'cancelled' || r === 'failed' ? 'available' : r === 'unavailable' ? null : 'installed'; disegna(); })
      : i === 'installed' && desktop?.install?.open ? bott('Apri l\'app', () => desktop.install.open()) : null;
    n.push(nota('Questa è un\'anteprima con dischi di esempio. ' + (i === 'installed' ? 'L\'app è già installata: aprila per usare i tuoi dischi.' : b ? 'Per usare i tuoi dischi, installa l\'app.' : 'Per usare i tuoi dischi apri questa pagina in Claude per Mac e scegli Installa come app.'), false, b));
  }
  for (const t of A.gravi) n.push(nota(t, true, chiudi('Ho capito', () => { A.gravi = A.gravi.filter((x) => x !== t); grave(); })));
  if (A.modo === 'mac' && A.permesso !== 'granted') n.push(nota(A.corso?.id === 'permesso' && A.corso.testo ? A.corso.testo
    : (A.permesso === 'unavailable' ? 'Claude non può dare a questa app l\'accesso ai dischi su questo account o in questo momento.' : 'Per vedere i dischi l\'app ha bisogno del tuo permesso.') + ' Se avevi attivato dei dischi sono ancora attivi: non staccarli prima di averli espulsi.', false, A.permesso === 'prompt' ? bott('Consenti', consenti) : null));
  else if (A.corso?.id === 'driver') n.push(nota(A.corso.testo));
  else if (A.modo === 'mac' && A.s && !pronto()) n.push(nota('I tuoi dischi sono qui sotto. Per poterci scrivere completa la preparazione.', false, h('a', { class: 'btn', href: '#preparazione', style: 'background:#0a4a50;color:#fff' }, 'Vai alla preparazione')));
  if (A.lettura) n.push(nota(A.lettura, true));
  if (A.conferma) n.push(nota(A.conferma.testo, true, h('div', { class: 'fila', style: 'margin:0' }, bott(A.conferma.si, A.conferma.f), chiudi('Annulla', () => { A.conferma = null; }))));
  if (A.avviso) n.push(nota(A.avviso.testo, A.avviso.male, chiudi('Chiudi', () => { A.avviso = null; })));
  riempi($('avvisi'), n);
  const vedo = A.modo === 'anteprima' || A.modo === 'mac' && A.permesso === 'granted' && A.s;
  const [t, d] = vedo ? ['Nessun disco Windows collegato', 'Collega un disco NTFS, exFAT o FAT: compare qui da solo. I dischi in formato Mac non vengono mostrati.']
    : A.modo === 'avvio' || A.modo === 'mac' && A.permesso === 'granted' && A.corso ? ['Cerco i dischi…', 'Ci vuole qualche secondo.'] : ['I tuoi dischi compariranno qui', 'NTFS, exFAT e FAT32, con lo spazio libero e lo stato di ciascuno.'];
  riempi($('lista'), vedo && A.dischi.length ? A.dischi.map(unita) : A.modo === 'altro' ? [] : [h('div', { class: 'vuoto', 'data-k': 'vuoto' }, h('h2', {}, t), h('p', {}, d))]);
  riempi($('passi'), passi());
  $('tpassi').textContent = pronto() && A.modo === 'mac' ? 'Preparazione completata' : 'Preparazione, una volta sola';
  $('preparazione').hidden = A.modo === 'altro';
  for (const id of ['raccogli', 'rimuovi']) { $(id).hidden = !(A.modo === 'mac' && A.s); $(id).disabled = !!A.corso; }
  $('aggiorna').disabled = !!A.corso;
  const qui = document.activeElement;
  if (posto && (qui === document.body || qui?.disabled)) [...document.querySelectorAll('[data-k]')].find((e) => e.dataset.k === posto)?.querySelector('button:not(:disabled),a')?.focus({ preventScroll: true });
};

/* ---------- parti fisse ---------- */
$('formati').append(...[['Formato', 'macOS da solo', 'Con questa app'],
  ['NTFS', 'Legge, non scrive', 'Legge e scrive'],
  ['exFAT', 'Legge e scrive', 'Non serve'],
  ['FAT32', 'Legge e scrive, ma ogni file può arrivare al massimo a 4 GB', 'Non serve'],
  ['ReFS', 'Non lo riconosce', 'Non supportato'],
  ['BitLocker', 'Non lo apre', 'Non supportato: disattiva BitLocker da Windows (decifra il disco)'],
].map(([a, b, c], i) => (i ? h('div', {}, h('b', {}, a), h('span', { 'data-l': 'macOS da solo' }, b), h('span', { 'data-l': 'Con questa app' }, c)) : h('div', { class: 't' }, h('span', {}, a), h('span', {}, b), h('span', {}, c)))));
const copia = async (t, b) => { b.dataset.t ||= b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = 'Copiato'; } catch { b.textContent = 'Copia non riuscita'; } clearTimeout(b._t); b._t = setTimeout(() => { b.textContent = b.dataset.t; }, 1600); };
$('lrimedi').append(...[
  ['Spegni Windows del tutto', 'Il normale Arresta spesso iberna. Con il disco collegato al PC, salva e chiudi i lavori aperti, poi apri il Prompt dei comandi e scrivi:', 'shutdown /s /t 0'],
  ['Controlla il disco', 'Al posto di E: metti la lettera del tuo disco. Apri il Prompt come amministratore:', 'chkdsk E: /f'],
  ['Evita che ricapiti', 'Questo comando, sempre come amministratore, spegne l\'avvio rapido e anche l\'ibernazione. E usa Rimozione sicura prima di staccare il disco:', 'powercfg /h off'],
].map(([t, d, c]) => h('li', {}, h('h3', {}, t), h('p', {}, d), h('div', { class: 'cmd' }, h('code', {}, c), h('button', { type: 'button', class: 'sec', onclick: (e) => copia(c, e.currentTarget) }, 'Copia')))));
$('copia').onclick = (e) => copia(righe.join('\n') || 'Nessuna operazione', e.currentTarget);
$('raccogli').onclick = () => durante('registri', '', async () => { await mac.esegui('registri'); });
$('rimuovi').onclick = () => {
  A.conferma = { testo: 'Tolgo il driver e i file dell\'app da questo Mac? I tuoi dischi non vengono toccati, ma torneranno in sola lettura.', si: 'Sì, rimuovi', f: () => durante('rimuovi', '', async () => {
    const r = await mac.azione('rimuovi');
    A.avviso = r.esito === 'ok' ? { testo: 'Driver e file rimossi. macFUSE si disinstalla dal suo file .dmg. Riaprendo l\'app il driver verrà reinstallato.' } : { male: true, testo: r.esito === 'dischi_attivi' ? 'Prima espelli i dischi attivi.' : spiega(r.esito) };
    A.rimosso = r.esito === 'ok';
  }) };
  disegna(); $('dischi').scrollIntoView(); [...$('avvisi').querySelectorAll('button')].find((b) => b.textContent === 'Annulla')?.focus({ preventScroll: true });
};
$('aggiorna').onclick = () => durante('x', '', async () => { if (A.modo === 'mac') { A.rimosso = false; await avviaMac(); } });
for (const [id, f] of [['patch', 'ntfs-3g-macos-utente.patch.txt'], ['licenza', 'LICENZA-ntfs-3g.txt']]) fetch('sorgenti/' + f).then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => { $(id).textContent = t; }).catch(() => { $(id).textContent = 'Non disponibile.'; });

const icona = () => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const r = (a, b, l, k, q, f) => { x.fillStyle = f; x.beginPath(); x.roundRect(a, b, l, k, q); x.fill(); };
  let g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#11717a'); g.addColorStop(1, '#083b40'); r(12, 12, 232, 232, 54, g);
  r(119, 172, 18, 80, 0, '#052225'); r(108, 168, 40, 26, 6, '#9aa5a4');
  g = x.createLinearGradient(0, 60, 0, 176); g.addColorStop(0, '#f7f9f8'); g.addColorStop(1, '#bcc5c4'); r(44, 58, 168, 116, 24, g);
  r(64, 132, 128, 14, 7, '#9aa5a4'); r(64, 132, 82, 14, 7, '#0b5d63'); x.fillStyle = '#19c7ae'; x.beginPath(); x.arc(76, 92, 10, 0, 7); x.fill();
  return c.toDataURL('image/png');
};

/* ---------- avvio ---------- */
(async () => {
  disegna();
  // I dischi di esempio si mostrano solo quando e' certo che non siamo nell'app: i loro pulsanti non devono mai toccare dischi veri.
  desktop = await self.claude?.use?.('desktop') ?? null;
  if (!desktop?.fs) { A.installa = await desktop?.install?.state().catch(() => null) ?? null; A.modo = 'anteprima'; await leggi(true); return disegna(); }
  desktop.app.dock.setIcon(icona()).catch((e) => annota('icona: ' + e.message));
  if (await desktop.os.platform() !== 'darwin') { A.modo = 'altro'; return disegna(); }
  A.modo = 'mac'; A.corso = { id: 'avvio', testo: '' };
  desktop.window.setOptions({ width: 980, height: 820, minWidth: 420, minHeight: 480 }).catch((e) => annota('finestra: ' + e.message));
  const avvio = async () => { try { await avviaMac(); } catch (e) { annota('avvio: ' + e.message); A.avviso = { male: true, testo: 'Avvio non riuscito: ' + e.message }; } A.corso = null; disegna(); };
  await avvio();
  let giro = 0;
  setInterval(async () => {
    if (A.corso || A.rimosso || document.visibilityState !== 'visible') return;
    // Il permesso si puo' dare o togliere dalle impostazioni mentre l'app e' aperta.
    const p = await desktop.permissions.state('full-access').catch(() => A.permesso);
    if (A.corso) return;
    if (p !== A.permesso) { A.corso = { id: 'avvio', testo: '' }; return avvio(); }
    if (p !== 'granted') return;
    await leggi(++giro % 15 === 0);       // una volta al minuto si rilegge tutto, anche lo spazio libero dei dischi gestiti da macOS
    if (A.corso) return;
    if (Object.entries(A.lavori).some(([id, l]) => /^(staccato|interrotto)$/.test(l.modo) && !provati.has(id + l.punto))) await durante('libera', '', async () => {});
    else disegna();
  }, 4000);
})();
}
