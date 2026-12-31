#!/bin/bash
# Prova di motore.sh con i comandi di macOS simulati e immagini NTFS vere.
# Uso: DRIVER=<ntfs-3g per Linux> MKNTFS=<mkntfs> prova-motore.sh [dash|bash]      (di solito si lancia con tutto.sh)
: "${DRIVER:?manca}" "${MKNTFS:?manca}"; Q=$(cd "$(dirname "$0")" && pwd); SH=${1:-dash}; export FINTO=$(mktemp -d); mkdir -p "$FINTO/bin" "$FINTO/Volumes" "$FINTO/base"
for c in diskutil launchctl hdiutil osascript mount plutil sw_vers sysctl iconv chown ioreg id; do ln -s "$Q/finto-mac.py" "$FINTO/bin/$c"; done
export DISCHI_PATH="$FINTO/bin:/usr/bin:/bin:/usr/sbin:/sbin" DISCHI_BASE="$FINTO/base" DISCHI_VOLUMI="$FINTO/Volumes" DISCHI_MACFUSE="$FINTO/macfuse.plist"
python3 -c "import plistlib,sys;plistlib.dump({'CFBundleShortVersionString':'5.5.0'},open('$FINTO/macfuse.plist','wb'))"
cp "$DRIVER" "$FINTO/base/ntfs-3g"; L="$FINTO/base/lavori"
img() { truncate -s ${3:-24M} "$FINTO/$1"; $MKNTFS -F -Q -q -L "$2" "$FINTO/$1" >/dev/null 2>&1; }
img vuota Prova 8M; mv "$FINTO/vuota" "$FINTO/base/prova-vuota.img"
NOME='Archivio è <Foto> & video'; V="$FINTO/Volumes/$NOME"
img buono "$NOME"; img altra Seconda; img aperto Backup; python3 "$Q/sporca.py" log "$FINTO/aperto"
collega() { for x in disk4s1:buono disk4s2:altra disk5s1:aperto disk8:buono; do ln -sfn "$FINTO/${x#*:}" "/dev/${x%:*}"; done; }
stato() { python3 - "$FINTO" "$1" <<P
import json,sys,os;F=sys.argv[1]; n='$NOME'
s={'build':'27C50','dischi':{'disk4':{'info':{'FilesystemType':'','Content':'GUID_partition_scheme','MediaName':'Samsung T7'}},'disk4s1':{'info':{'VolumeName':n,'DiskUUID':'A'},'nativo':F+'/Volumes/'+n},'disk4s2':{'info':{'VolumeName':'Seconda','DiskUUID':'B'}},'disk5':{'info':{'FilesystemType':'','Content':'FDisk_partition_scheme'}},'disk5s1':{'info':{'VolumeName':'Backup'}},'disk6s1':{'info':{'VolumeName':'Dati','FilesystemType':'exfat'}},'disk7':{'info':{'FilesystemType':'','RemovableMediaOrExternalDevice':False}},'disk7s1':{'info':{'VolumeName':'BOOTCAMP','RemovableMediaOrExternalDevice':False}},'disk8':{'info':{'VolumeName':'Chiavetta'}}}}
x=json.loads(sys.argv[2]); d=x.pop('info',{})
for k,v in d.items(): s['dischi'][k]['info'].update(v)
if x.pop('smontato',0): del s['dischi']['disk4s1']['nativo']
else: os.makedirs(F+'/Volumes/'+n,exist_ok=True)
s.update(x); json.dump(s,open(F+'/stato.json','w'))
P
}
M() { $SH "$Q/../motore/motore.sh.txt" "$@" 2>&1; }
# cavo tirato: per macOS il disco non c'e' piu', ma /dev/disk4s1 resta finche' il driver lo tiene aperto
strappa() { python3 -c "import json;p='$FINTO/stato.json';s=json.load(open(p));[s['dischi'].pop(k) for k in ('disk4','disk4s1','disk4s2')];json.dump(s,open(p,'w'))"; }
vivo() { pgrep -f "ntfs-3g /dev/$1 " >/dev/null; }
uccidi() { pkill -KILL -f "ntfs-3g /dev/$1 "; for i in $(seq 50); do vivo "$1" || break; sleep .1; done; }
di() { cat "$FINTO/di/disk4s1" 2>/dev/null; }      # di chi e' la partizione
aspetta_root() { for i in $(seq 90); do [ "$(di)" = 0 ] && return 0; sleep .1; done; return 1; }
KO=0; N=0; dice() { N=$((N+1)); if [ "$2" = 0 ]; then echo "ok   $1"; else echo "FAIL $1"; echo "$OUT" | sed 's/^/     /'; KO=1; fi; }
atteso() { printf '%s' "$OUT" | grep -qE -- "$2"; dice "$1" $?; }
mai() { ! printf '%s' "$OUT" | grep -qE -- "$2"; dice "$1" $?; }
pulito() { for x in disk4s1 disk4s2 disk5s1 disk8 disk9; do vivo $x && { OUT="$x"; dice "driver rimasto vivo dopo: $1" 1; pkill -f "ntfs-3g /dev/$x "; }; done; sleep .2; collega; }
collega; stato '{}'

# ---- prova e controlli prima di scrivere
OUT=$(M monta disk4s1); atteso "senza prova non si scrive" 'esito=prova_mancante'
OUT=$(M prova); atteso "prova su disco finto" 'esito=ok$'; [ ! -e /dev/disk9 ]; dice "  il disco finto viene staccato" $?
OUT=$(M stato); atteso "stato dopo la prova" 'prova=ok'; atteso "  con la via veloce" 'veloce=1'; atteso "  e il disco finto pronto" 'immagine=ok'
OUT=$(M monta 'disk4s1; touch /tmp/x'); atteso "identificativo non valido" 'esito=non_valido'
OUT=$(M espelli '../disk4'); atteso "identificativo non valido per espelli" 'esito=non_valido'
OUT=$(M monta disk4); atteso "disco con partizioni rifiutato" 'esito=non_ntfs'
OUT=$(M monta disk6s1); atteso "exFAT rifiutato" 'esito=non_ntfs'
OUT=$(M monta disk7s1); atteso "disco interno rifiutato" 'esito=interno'
OUT=$(M espelli disk7s1); atteso "disco interno non si espelle" 'esito=interno'
stato '{"info":{"disk4s1":{"WritableMedia":false}}}'; OUT=$(M monta disk4s1); atteso "disco con il blocco fisico" 'esito=protetto'
stato '{"annulla":1}'; OUT=$(M monta disk4s1); atteso "password annullata" 'esito=annullato'; OUT=$("$FINTO/bin/mount"); atteso "  e macOS lo riapre in lettura" 'disk4s1 on .*ntfs.*read-only'
stato '{"occupato":1}'; OUT=$(M monta disk4s1); atteso "disco in uso" 'esito=occupato'
stato '{"errore_driver":["Error opening /dev/disk4s1: Operation not permitted",19]}'; OUT=$(M monta disk4s1); atteso "accesso negato da macOS" 'esito=accesso'
stato '{"errore_driver":["File system extension not enabled",21]}'; OUT=$(M monta disk4s1); atteso "estensione macFUSE spenta" 'esito=estensione'; aspetta_root; dice "  dopo un'attivazione fallita la partizione torna di root" $?
OUT=$(M stato); mai "  senza dischi attivi non si contano i byte" 'traffico='
stato '{"gancio":{"osascript":"python3 -c \"import json,os;p=os.environ[\\\"FINTO\\\"]+\\\"/stato.json\\\";s=json.load(open(p));s[\\\"dischi\\\"][\\\"disk4s1\\\"][\\\"info\\\"].update(DiskUUID=\\\"Z\\\",VolumeName=\\\"Altro disco\\\");json.dump(s,open(p,\\\"w\\\"))\""}}'
OUT=$(M monta disk4s1); atteso "disco scambiato durante la password: non si scrive" 'esito=cambiato'; vivo disk4s1; [ $? = 1 ]; dice "  e nessun driver parte" $?

# ---- uso normale
touch -d '40 days ago' "$L/disk77s1.log"; touch "$L/disk78s1.log"; stato '{}'; OUT=$(M monta disk4s1); atteso "scrittura attivata" 'esito=scrittura'
echo nuovo > "$V/nota è.txt"; dice "  file scritto" $?
OUT=$(grep '^chown 501' "$FINTO/chiamate.log" | tail -1); atteso "  permesso sui due nomi della sola partizione" 'chown 501 /dev/disk4s1 /dev/rdisk4s1$'
aspetta_root; dice "  poi la partizione torna di root" $?; vivo disk4s1; dice "  e il driver continua" $?; echo ancora > "$V/dopo.txt"; dice "  e scrive ancora" $?
OUT=$(M stato; sleep .5; M stato); atteso "stato con disco attivo" 'lavoro=disk4s1\|rw\|\|1\|.*Archivio'; atteso "  con lo spazio libero" 'spazio=disk4s1\|[0-9]+\|[0-9]+$'; atteso "  e i byte passati" 'traffico=disk4\|123456\|7890000$'
OUT=$(ls "$L"); mai "  i registri vecchi se ne vanno" 'disk77s1'; atteso "  quelli recenti no" 'disk78s1'
OUT=$(M monta disk4s1); atteso "seconda attivazione ignorata" 'esito=gia_attivo'; vivo disk4s1; dice "  e il driver resta vivo" $?
OUT=$(M rimuovi); atteso "non si rimuove con dischi attivi" 'esito=dischi_attivi'
exec 7>"$V/aperto.txt"; OUT=$(M espelli disk4s1); atteso "espulsione con file aperto" 'esito=occupato'; exec 7>&-
OUT=$(M espelli disk4); atteso "espulsione" 'esito=espulso'; pulito espulsione
mkdir "$FINTO/m"; "$DRIVER" "$FINTO/buono" "$FINTO/m" -o ro,no_detach >/dev/null 2>&1 & sleep .7; OUT=$(cat "$FINTO/m/nota è.txt"); atteso "  il file e' davvero sul disco" '^nuovo$'; umount "$FINTO/m"; wait
stato '{}'; OUT=$(M monta disk5s1); atteso "disco non chiuso da Windows: sola lettura" 'esito=sola_lettura'; atteso "  con il motivo" 'motivo=aperto'
OUT=$(M stato); atteso "  ricordato nello stato" 'lavoro=disk5s1\|ro\|aperto'
OUT=$(M espelli disk5s1); atteso "  e si espelle" 'esito=espulso'; pulito "sola lettura"
stato '{}'; OUT=$(M monta disk8); atteso "chiavetta senza partizioni" 'esito=scrittura'; OUT=$(M espelli disk8); atteso "  e si espelle" 'esito=espulso'; pulito chiavetta
for n in 'Dati (ntfs, vecchi)' 'Backup (Read-Only' 'WD is hibernated' ' ' 'x:/y' "$(printf 'è%.0s' $(seq 150))"; do
  stato "{\"smontato\":1,\"info\":{\"disk4s1\":{\"VolumeName\":$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$n")}}}"
  OUT=$(M monta disk4s1); atteso "nome difficile «$(printf %.24s "$n")»" 'esito=scrittura'; OUT=$(M stato); atteso "  riconosciuto" 'lavoro=disk4s1\|rw'; OUT=$(M espelli disk4s1); atteso "  espulso" 'esito=espulso'
done; pulito nomi

# ---- quando qualcosa va storto non si dice mai "espulso"
stato '{"scritture_perse":1}'; M monta disk4s1 >/dev/null; OUT=$(M espelli disk4s1); atteso "scritture rifiutate: lo dice" 'esito=dati_persi'; atteso "  con il messaggio" 'dettaglio=Failed to sync'; pulito perse
stato '{"scritture_perse":1}'; M monta disk4s1 >/dev/null; "$FINTO/bin/diskutil" unmount "$V"; for i in $(seq 50); do vivo disk4s1 || break; sleep .1; done
OUT=$(M stato); atteso "chiuso da fuori con scritture perse: lo stato lo ricorda" 'lavoro=disk4s1\|interrotto'; OUT=$(M espelli disk4s1); atteso "  e l'espulsione lo dice" 'esito=dati_persi'; pulito fuori
stato '{}'; M monta disk4s1 >/dev/null; "$FINTO/bin/diskutil" unmount "$V"; for i in $(seq 50); do vivo disk4s1 || break; sleep .1; done; OUT=$(M stato); mai "chiuso bene da fuori: nessun allarme" 'lavoro='; pulito fuoribene
stato '{}'; M monta disk4s1 >/dev/null; echo x > "$V/x.txt"; uccidi disk4s1; OUT=$(M stato); atteso "driver ucciso: lo stato lo dice" 'lavoro=disk4s1\|interrotto'; OUT=$(M stato); atteso "  e continua a dirlo" 'interrotto'
OUT=$(M espelli disk4s1); atteso "  l'espulsione avverte" 'esito=dati_persi'; atteso "  spiegando" 'senza confermare'; umount -l "$V" 2>/dev/null; pulito ucciso
stato '{}'; M monta disk4s1 >/dev/null; uccidi disk4s1; OUT=$(M libera disk4s1); atteso "libera dopo un driver ucciso" 'esito=dati_persi'; OUT=$(M stato); mai "  e non resta nulla" 'lavoro='; pulito libera
stato '{}'; M monta disk4s1 >/dev/null; strappa; OUT=$(M stato); atteso "disco staccato mentre e' attivo" 'lavoro=disk4s1\|staccato'; OUT=$(M libera disk4s1); atteso "  si libera" 'esito=(ok|dati_persi)'; OUT=$(M stato); mai "  e non resta nulla" 'lavoro='; pulito staccato
stato '{}'; M monta disk4s1 >/dev/null; exec 7>"$V/b.txt"; strappa; OUT=$(M espelli disk4s1); atteso "Espelli dopo aver tirato il cavo" 'esito=staccato'; exec 7>&-; OUT=$(M libera disk4s1); atteso "  poi si libera" 'esito=(ok|dati_persi)'; pulito strappato
stato '{}'; M monta disk4s1 >/dev/null; M monta disk4s2 >/dev/null; OUT=$(M stato); atteso "due partizioni attive" 'disk4s2\|rw'
uccidi disk4s1; exec 7>"$FINTO/Volumes/Seconda/a"; OUT=$(M espelli disk4s1); atteso "  la seconda e' in uso" 'esito=occupato'; exec 7>&-
OUT=$(M espelli disk4s2); atteso "  poi si espelle, ma il problema della prima non si dimentica" 'esito=dati_persi'; pulito due
stato '{"scritture_perse":1,"eject_no":1}'; M monta disk4s1 >/dev/null; OUT=$(M espelli disk4s1); atteso "macOS non espelle" 'esito=occupato'; stato '{}'; OUT=$(M espelli disk4s1); atteso "  al secondo tentativo dice ancora delle scritture" 'esito=dati_persi'; pulito eject
stato '{}'; OUT=$(M espelli disk4s1); atteso "dopo, un'espulsione normale e' pulita" 'esito=espulso$'
printf '{"dischi":{}}' > "$FINTO/niente"; stato '{"dischi":{}}'; OUT=$(M espelli disk4s1); atteso "disco gia' staccato" 'esito=staccato'

if [ -n "${SPIA:-}" ]; then      # un settore che rifiuta davvero le scritture, dal driver fino al messaggio
  stato '{}'; export GUASTO=$SPIA IMG=$FINTO/buono BAD=20480 BADLEN=4096; M monta disk4s1 >/dev/null; echo y > "$V/y.txt" 2>/dev/null; OUT=$(M espelli disk4s1); atteso "settore guasto vero: niente 'puoi staccare'" 'esito=dati_persi'; unset GUASTO IMG BAD BADLEN; pulito settore
  cp "$FINTO/altra" "$FINTO/buono"
fi

# ---- piu' comandi insieme
stato '{"ritardo":1}'; M monta disk4s1 > "$FINTO/u1" & sleep .3; M monta disk4s1 > "$FINTO/u2" & for i in 1 2 3 4 5; do M stato >/dev/null; done; wait; OUT=$(cat "$FINTO/u1" "$FINTO/u2"); atteso "due attivazioni insieme" 'esito=scrittura'; mai "  nessuna si rompe" 'esito=(sconosciuto|launchd)'
vivo disk4s1; dice "  il driver e' vivo" $?; OUT=$(M stato); atteso "  e lo stato lo vede" 'lavoro=disk4s1\|rw'; OUT=$(M espelli disk4s1); atteso "  e si espelle" 'esito=espulso'; pulito insieme
mkdir -p "$L/blocco"; echo 999999 > "$L/blocco/pid"; stato '{}'; OUT=$(M espelli disk4s1); atteso "un blocco lasciato da un comando morto non ferma niente" 'esito=espulso'
OUT=$(grep -c 'FERMATO UN DRIVER VIVO' "$FINTO/chiamate.log"); atteso "nessun driver vivo e' mai stato fermato a forza" '^0$'
OUT=$(cat "$FINTO/chiamate.log"); mai "nessun comando pericoloso" '(eraseDisk|eraseVolume|repairVolume|partitionDisk|zeroDisk| force|recover,|remove_hiberfile)'

# ---- la prova quando le cose non vanno
stato '{"veloce_rotto":1}'; OUT=$(M prova); atteso "via veloce guasta: la prova riesce con quella normale" 'veloce=0'; atteso "  e riesce" 'esito=ok$'
OUT=$(M registri; echo "uscita $?"); atteso "  il motivo resta nel registro" 'Inappropriate ioctl'; atteso "  e i registri escono bene" 'uscita 0'
OUT=$(M monta disk4s1); atteso "  e il disco si attiva" 'esito=scrittura'; OUT=$(grep '^chown 501' "$FINTO/chiamate.log" | tail -1); atteso "  con un solo nome" 'chown 501 /dev/disk4s1$'; OUT=$(M espelli disk4s1); atteso "  e si espelle" 'esito=espulso'; pulito normale
stato '{"occupato_volte":2}'; OUT=$(M prova); atteso "macOS occupato un momento durante la prova: resta la via veloce" 'veloce=1'
stato '{}'; $SH "$Q/../motore/motore.sh.txt" prova >/dev/null 2>&1 & P=$!; for i in $(seq 80); do vivo disk9 && [ -d "$FINTO/Volumes/Prova Dischi Windows" ] && break; sleep .05; done; kill -KILL $P; pkill -KILL -P $P 2>/dev/null; pkill -KILL -f "motore.sh.txt prova"; wait 2>/dev/null; sleep .3
OUT=$(M stato); mai "prova interrotta: il disco finto non si mostra" 'lavoro='; OUT=$(M prova); atteso "  e la prova successiva riesce" 'esito=ok$'; [ ! -e /dev/disk9 ]; dice "  senza lasciare resti" $?; pulito interrotta
stato '{"build":"27D10"}'; OUT=$(M stato); atteso "macOS aggiornato: prova da rifare" 'prova=no'
stato '{}'; OUT=$(M elenco | grep -c '<key>DeviceIdentifier'); atteso "elenco dischi" '^9$'
OUT=$(M registri >/dev/null; echo $?); atteso "registri" '^0$'
OUT=$(M rimuovi); atteso "rimozione" 'esito=ok'; OUT=$(ls -R "$FINTO/base" 2>&1); [ ! -e "$FINTO/base" ]; dice "  non resta nessun file" $?
for i in disk4s1 disk4s2 disk5s1 disk8; do unlink /dev/$i; done; echo "$N controlli, $([ $KO = 0 ] && echo 'tutti riusciti' || echo 'CON ERRORI') ($SH)"; exit $KO
