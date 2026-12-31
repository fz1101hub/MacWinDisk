#!/bin/bash
# Compila i due driver per Linux (originale e modificato) e lancia tutte le prove.   Uso: sudo prove/tutto.sh [cartella di lavoro]
# Servono: gcc make autoconf automake libtool pkg-config libfuse-dev libgcrypt20-dev fuse3 (o fuse) curl python3, node con playwright; root per montare.
set -u; Q=$(cd "$(dirname "$0")" && pwd); W=$(mkdir -p "${1:-/tmp/dischi-windows-prove}" && cd "${1:-/tmp/dischi-windows-prove}" && pwd); cd "$W"; export LAVORO=$W
V=2026.12.17; [ -f ntfs.tar.gz ] || curl -sSL -o ntfs.tar.gz https://github.com/tuxera/ntfs-3g/archive/refs/tags/$V.tar.gz
echo "ef5265214fb71bcd3afebc03f6b2da613431d15c6500c3135a2dcf45591e026a  ntfs.tar.gz" | sha256sum -c - || exit 1
OPZ="--with-fuse=external --disable-fuse3 --disable-shared --enable-static --disable-plugins --disable-ldconfig --disable-library"
prepara() { # nome sorgenti cflags bersagli...
  n=$1; s=$2; f=$3; shift 3; mkdir -p "$n"; (cd "$n" && { [ -f Makefile ] || CFLAGS="$f" ../$s/configure $OPZ; } && make -j3 -C include && make -j3 -C libntfs-3g && for b in "$@"; do make -C "${b%/*}" "${b#*/}" || exit 1; done) > "$n.log" 2>&1 || { echo "compilazione di $n non riuscita: vedi $W/$n.log"; exit 1; }
}
P=$(cat "$Q/../sorgenti/ntfs-3g-macos-utente.patch.txt" | sha256sum | cut -c1-12)     # sorgenti nuovi se cambia la modifica
if [ ! -f "pronto-$P" ]; then
  mkdir -p "$P" && tar xzf ntfs.tar.gz -C "$P" && mv "$P/ntfs-3g-$V" "originale-$P" && tar xzf ntfs.tar.gz -C "$P" && mv "$P/ntfs-3g-$V" "nuovo-$P" && rmdir "$P" || exit 1
  (cd "nuovo-$P" && patch -p1 < "$Q/../sorgenti/ntfs-3g-macos-utente.patch.txt") > /dev/null || exit 1
  for s in originale nuovo; do (cd $s-$P && autoreconf -fi) > autoreconf-$s.log 2>&1 & done; wait
  (prepara o-$P originale-$P "-O2" src/ntfs-3g ntfsprogs/mkntfs ntfsprogs/ntfsresize) & (prepara n-$P nuovo-$P "-O2" src/ntfs-3g) & wait
  (prepara a-$P nuovo-$P "-O1 -g -fsanitize=address,undefined") & (prepara t-$P nuovo-$P "-O1 -g -fsanitize=thread") & wait
  [ -x o-$P/src/ntfs-3g ] && [ -x o-$P/ntfsprogs/mkntfs ] && [ -x n-$P/src/ntfs-3g ] && : > "pronto-$P" || exit 1
fi
ln -sfn "o-$P" originale; ln -sfn "n-$P" nuovo; ln -sfn "a-$P" asan; ln -sfn "t-$P" tsan
compila() { gcc -w -DHAVE_CONFIG_H -g -I$2 -I"nuovo-$P/include/ntfs-3g" $4 -o "$1" "$Q/driver/$3" $2/libntfs-3g/.libs/libntfs-3g.a -lpthread || exit 1; }
AVV="-Wl,--wrap=pwrite,--wrap=pwrite64"
compila livello nuovo livello.c "-O1"' '"$AVV"; compila livello-asan asan livello.c "-fsanitize=address,undefined $AVV"; compila livello-tsan tsan livello.c "-fsanitize=thread $AVV"; compila interruzioni nuovo interruzioni.c -O1
gcc -shared -fPIC -O1 -o spia.so "$Q/driver/spia.c" -ldl || exit 1
export DRIVER=$W/nuovo/src/ntfs-3g MKNTFS=$W/originale/ntfsprogs/mkntfs SPIA=$W/spia.so; cd "$Q"
# Ogni serie ha i suoi /dev e i suoi processi: possono girare insieme senza disturbarsi.
bash isola.sh ./prova-motore.sh dash > "$W/motore-dash.out" 2>&1 &
bash isola.sh ./prova-motore.sh "${BASH32:-bash}" > "$W/motore-bash.out" 2>&1 &
bash isola.sh node prova-app.cjs "$W" > "$W/app.out" 2>&1 & wait
node prova-pagina.cjs > "$W/pagina.out" 2>&1; bash isola.sh ./prova-driver.sh > "$W/driver.out" 2>&1
R=0; for x in motore-dash motore-bash app pagina driver; do printf '%-12s %s\n' $x "$(tail -1 "$W/$x.out")"; grep -A8 -E '^FAIL' "$W/$x.out" && R=1; grep -q 'tutti riusciti' "$W/$x.out" || R=1; done
[ $R = 0 ] && echo "TUTTO A POSTO" || echo "CI SONO ERRORI (dettagli in $W)"; exit $R
