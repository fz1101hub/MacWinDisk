# Dischi Windows

App per Mac che permette di scrivere sui dischi esterni NTFS, che macOS apre in sola lettura. Funziona senza estensioni del kernel: usa il driver ntfs-3g (modificato) e macFUSE 5.5 o successivo, su macOS 15.4 o successivo.

**Non è ancora stata provata su un Mac vero.** Tutte le prove girano su Linux, con dischi NTFS veri e i comandi di macOS simulati.

## Com'è fatta

| Cosa | Dove |
|---|---|
| Pagina e logica dell'app | `index.html`, `app.js` |
| Tutte le operazioni sui dischi | `motore/motore.sh.txt` |
| Driver già compilati (Apple Silicon e Intel) | `motore/ntfs-3g-*.b64.txt`; le impronte SHA-256 sono in cima ad `app.js` |
| Disco finto per la prova iniziale | `motore/prova-vuota.json` |
| Modifiche al driver, come ricostruirlo, licenza | `sorgenti/` |
| Prove automatiche | `prove/` |

## Regole che non vanno mai infrante

1. Non formattare, riparare o "forzare" un disco. Se Windows l'ha lasciato aperto, resta in sola lettura.
2. Toccare solo volumi NTFS su dischi esterni.
3. Non scrivere su un disco vero finché la prova sul disco finto non è riuscita con questa versione di macOS, macFUSE e driver.
4. Dire "puoi staccare il cavo" solo se il driver ha confermato di aver scritto tutto, è uscito, e macOS ha espulso il disco. In ogni altro caso dire che dei file potrebbero mancare.

## Comandi del motore

`stato`, `elenco`, `monta diskXsY`, `espelli diskX`, `libera diskXsY` (toglie quello che resta di un disco staccato o di un driver fermato), `prova`, `registri`, `rimuovi`. Rispondono con righe `chiave=valore`; l'ultima parola è in `esito`.

La password serve solo per dare all'utente l'accesso alla singola partizione. L'accesso torna all'amministratore appena il driver l'ha aperta, o dopo circa un minuto se il driver non parte.

La velocità mostrata viene dai byte che macOS conta per ogni disco (`ioreg`), letti ogni 4 secondi mentre la finestra è visibile.

Stati di un disco attivo: `rw`, `ro`, `chiusura` (sta finendo di scrivere), `staccato` (cavo tirato), `interrotto` (driver fermato senza conferma).

## Provare

```
sudo prove/tutto.sh
```

Scarica ntfs-3g, compila la versione originale e quella modificata, e lancia cinque serie: motore con due shell, app completa, casi difficili della pagina, driver. Va rifatto dopo ogni modifica. Nella copia allegata alla pagina i file di `prove/` hanno `.txt` in fondo al nome: va tolto prima di usarli.

## Cambiare il driver

1. Modificare i sorgenti e rigenerare `sorgenti/ntfs-3g-macos-utente.patch.txt`.
2. `prove/tutto.sh`
3. `sorgenti/costruisci.sh.txt <cartella nuova>` produce i due file per Mac.
4. Metterli in `motore/` con `base64 -w 0` e aggiornare le due impronte in `app.js`.

## Limiti noti

- Più lento di un disco in formato Mac: macFUSE passa dal sistema a ogni operazione.
- macFUSE ha un problema aperto (numero 1246): dopo scritture molto pesanti può rallentare o tardare a smontare.
- Se si tira il cavo durante una copia, i file in quel momento a metà si perdono. Le prove ripetono l'interruzione dopo ogni scrittura: il disco resta apribile tranne che per qualche millesimo di secondo, e i file che c'erano già restano tutti nell'elenco. Solo con cartelle enormi, nomi lunghissimi e cancellazioni continue può mancarne qualcuno, per meno di un millesimo di secondo alla volta; i dati restano sul disco e il controllo errori di Windows di solito li rimette nell'elenco.
- L'ordine di scrittura è spiegato all'inizio di `rawcache.h`, dentro la modifica al driver: chi lo cambia deve rilanciare le prove `cavo` e `duro`.
- I registri: il driver si ferma dopo 5000 righe e poi scrive solo gli errori di scrittura e la chiusura; quelli dei dischi non usati da un mese vengono tolti alla prossima attivazione.
- Da verificare su un Mac: velocità, adattatori USB diversi, stop e ripresa del Mac, le voci delle estensioni su macOS 15.
