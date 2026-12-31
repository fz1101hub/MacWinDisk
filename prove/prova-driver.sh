#!/bin/bash
# Prova del driver modificato su Linux: strato del disco, volume montato, interruzioni.
# Uso: LAVORO=<cartella preparata da tutto.sh> prova-driver.sh
: "${LAVORO:?manca}"; Q=$(cd "$(dirname "$0")" && pwd); cd "$LAVORO"; mkdir -p d; cd d; D=$LAVORO/nuovo/src/ntfs-3g; MK=$LAVORO/originale/ntfsprogs
export NTFS3G_RAW=1 NTFS3G_RAW_DIRECT=1 ASAN_OPTIONS=detect_leaks=0; SPIA=$LAVORO/spia.so
casuale() { head -c "$2" /dev/urandom > "$1"; }
strato() { # come i dischi veri: lunghezze multiple di 512, anche con l'ultima pagina incompleta
  casuale s1 30001152; casuale s2 9002496; truncate -s 8M s3
  $LAVORO/livello-asan stress s1 11 4000; $LAVORO/livello-asan stress s2 12 4000; $LAVORO/livello-asan guasto s1
  IMG=$PWD/s3 BAD=40960 LD_PRELOAD=$SPIA $LAVORO/livello settore s3; IMG=$PWD/s3 BADFSYNC=1 LD_PRELOAD=$SPIA $LAVORO/livello cache s3
}
thread() { casuale t1 30001152; $LAVORO/livello-tsan stress t1 21 2500 2> t1.err; $LAVORO/livello-tsan guasto t1 2>> t1.err; [ -s t1.err ] && { echo "FAIL thread"; head -20 t1.err; } || echo "ok   nessun conflitto fra i thread"; }
# su IMMAGINE CARTELLA [spia]: monta e aspetta. giu CARTELLA: smonta e aspetta che il driver esca.
su() { mkdir -p "$2"; env ${3:+LD_PRELOAD=$SPIA IMG=$PWD/$1 WLOG=$PWD/$1.reg} "$D" "$PWD/$1" "$PWD/$2" -o norecover,windows_names,streams_interface=openxattr,no_detach > "$1.log" 2>&1 & PI=$!; for i in $(seq 80); do mountpoint -q "$2" && return; sleep .1; done; echo "FAIL $1 non si monta: $(tail -2 "$1.log")"; exit 1; }
giu() { umount "$1"; wait $PI; }
nuova() { truncate -s "$2" "$1"; $MK/mkntfs -F -Q -q -c "${3:-4096}" -s 512 "$1" >/dev/null 2>&1; }
volume() { # copie, modifiche, poi si rilegge con il driver originale
  nuova v.img 1G; mkdir -p foto; for i in $(seq 200); do head -c $((i * 137 % 40000 + 1)) /dev/urandom > "foto/foto è $i.jpg"; done; casuale grande.bin 40000001
  su v.img mv; cp grande.bin mv/; cp -r foto mv/; giu mv; su v.img mv; mv mv/foto "mv/Città"; for i in $(seq 1 3 200); do rm "mv/Città/foto è $i.jpg" "foto/foto è $i.jpg"; done
  for i in $(seq 2 3 200); do echo coda >> "mv/Città/foto è $i.jpg"; echo coda >> "foto/foto è $i.jpg"; done; for x in mv/grande.bin grande.bin; do truncate -s 7000001 $x; dd if=foto/"foto è 2.jpg" of=$x bs=777 seek=500 conv=notrunc status=none; done; giu mv
  grep -q '^Closed .*all data written' v.img.log && echo "ok   il driver conferma la chiusura" || echo "FAIL il driver non conferma la chiusura"
  D0=$D; D=$LAVORO/originale/src/ntfs-3g; su v.img mv; diff -r foto "mv/Città" && cmp grande.bin mv/grande.bin && echo "ok   il driver originale rilegge tutto identico" || echo "FAIL contenuto diverso"; giu mv; D=$D0
  $MK/ntfsresize -i -f v.img > v.res 2>&1 && echo "ok   controllo NTFS senza errori" || { echo "FAIL controllo NTFS"; tail -5 v.res; }
}
registro() { # un file illeggibile letto 8000 volte: il registro non deve crescere all'infinito, ma la chiusura si deve vedere
  nuova r.img 200M; su r.img mr; head -c 300000 /dev/zero | tr '\0' Q > mr/q; giu mr; p=$(grep -obUa -m1 QQQQQQQQQQQQQQQQ r.img | head -1 | cut -d: -f1)
  export BADR=$p BADLEN=300000; su r.img mr spia; python3 -c "
import os
f=os.open('mr/q',os.O_RDONLY)
for i in range(8000):
    try: os.posix_fadvise(f,0,0,os.POSIX_FADV_DONTNEED); os.pread(f,4096,4096*(i%70))
    except OSError: pass"
  giu mr; unset BADR BADLEN; n=$(wc -l < r.img.log); [ "$n" -gt 1000 ] && [ "$n" -lt 7000 ] && grep -q '^Closed ' r.img.log && echo "ok   disco pieno di errori: il registro si ferma a $n righe, e la chiusura c'e'" || echo "FAIL registro di $n righe"
}
uccidi() { # numero secondi: il driver muore durante una copia; i file di prima devono restare
  n=u$1; nuova $n.img 1G; mkdir -p piccoli; [ -s salvato.bin ] || casuale salvato.bin 20000000; su $n.img m$n; cp salvato.bin m$n/; cp -r "$Q" m$n/prove; sleep 2.5
  (while :; do cp -r "$Q" m$n/a$RANDOM; done > /dev/null 2>&1) & C=$!; sleep "$2"; kill -9 $PI; kill $C; wait 2>/dev/null; umount -l m$n; sleep .3
  su $n.img m$n; cmp salvato.bin m$n/salvato.bin && diff -r "$Q" m$n/prove && r=ok || r=FAIL; giu m$n; $MK/ntfsresize -i -f $n.img > $n.res 2>&1; grep -q 'missing cluster' $n.res && r=FAIL
  printf '%-4s driver ucciso dopo %s s di copia: il disco si riapre e i file di prima sono intatti\n' $r "$2"
}
cavo() { # cluster: registra le scritture di 10 secondi di lavoro e le ripete una alla volta, fra file che c'erano gia'
  n=c$1; nuova $n.img 600M $1; su $n.img m$n; mkdir m$n/vecchi; for i in $(seq -w 1 80); do printf o0$i > m$n/o0$i; printf o0$i > m$n/vecchi/o0$i; done; giu m$n
  cp --sparse=always $n.img $n.base; su $n.img m$n spia; t=0; F=$((SECONDS + 10))
  while [ $SECONDS -lt $F ]; do t=$((t + 1)); r=o0$((RANDOM % 90 + 10))-$t; mkdir m$n/d$t; echo $t > m$n/f$t; echo x > m$n/d$t/a; mv m$n/f$t m$n/d$t/b; head -c 5000 /dev/zero > m$n/z$t; echo x > m$n/vecchi/$r; echo x > m$n/$r; [ $((t % 7)) = 0 ] && rm -r "m$n/d$((t - 3))"; [ $((t % 3)) = 0 ] && rm m$n/vecchi/$r; [ $((t % 5)) = 0 ] && head -c 200000 /dev/zero > m$n/g$t; [ $((t % 50)) = 0 ] && sync m$n/g$t; sleep .005; done
  giu m$n; echo "$(timeout 200 $LAVORO/interruzioni $n.base $n.img.reg 3000) (cluster $1)"
}
# Qui restano rari istanti (sotto 1 ms) in cui manca qualche file: un blocco pieno che riceve una voce mentre si divide.
duro() { # cluster: nomi lunghissimi (cartelle divise di continuo, su piu' livelli), cancellazioni e spostamenti, alla massima velocita'
  n=d$1; nuova $n.img 600M $1; su $n.img m$n; mkdir m$n/vecchi; for i in $(seq -w 1 80); do printf o0$i > m$n/o0$i; printf o0$i > m$n/vecchi/o0$i; done; giu m$n; cp --sparse=always $n.img $n.base; su $n.img m$n spia
  python3 -c "
import os,random,time
L='l'*170; f=time.time()+4; v=[]; n=0; m='m$n/'
def nome(x): return random.choice([m,m+'vecchi/'])+'o0%02d-%s%d-%s'%(random.randrange(1,99),x,n,L)
def via(): return v.pop(random.randrange(len(v)))
while time.time()<f:
    n+=1; v.append(nome('')); open(v[-1],'w').write('x'*random.choice([10,3000]))
    if n%3==0: os.remove(via())
    if n%11==0: a=via(); v.append(nome('r')); os.rename(a,v[-1])"
  giu m$n; r="$(timeout 100 $LAVORO/interruzioni $n.base $n.img.reg 4000 200) (nomi lunghi, cluster $1)"; $MK/ntfsresize -i -f $n.img > $n.res 2>&1 || r="FAIL controllo NTFS dopo: $r"; echo "$r"
}
strato > strato.out 2>&1 & A=$!; thread > thread.out 2>&1 & B=$!; wait $A $B
volume > volume.out 2>&1 & A=$!; registro > registro.out 2>&1 & A="$A $!"; for x in "1 0.4" "2 1.1" "3 1.9"; do set -- $x; (uccidi $1 $2) > u$1.out 2>&1 & A="$A $!"; done; wait $A
A=; for x in 1024 4096 65536; do (cavo $x) > c$x.out 2>&1 & A="$A $!"; done; wait $A
A=; for x in 1024 4096; do (duro $x) > d$x.out 2>&1 & A="$A $!"; done; wait $A
cat strato.out thread.out volume.out registro.out u?.out c1024.out c4096.out c65536.out d1024.out d4096.out > tutto.out; cat tutto.out
o=$(grep -c '^ok' tutto.out); k=$(grep -vc '^ok' tutto.out); [ "$o" = 20 ] && [ "$k" = 0 ] && echo "$o controlli, tutti riusciti" || { echo "$o riusciti su 20, CON ERRORI"; exit 1; }
