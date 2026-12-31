/* interruzioni IMMAGINE-DI-PARTENZA REGISTRO : ripete sull'immagine le scritture registrate da spia.so, una alla volta,
 * e dopo ognuna prova ad aprire il volume, come se il cavo fosse stato tirato proprio li', e a rileggere i file
 * che c'erano gia' prima (o001... e vecchi/o001..., ognuno contiene il suo nome).
 * Dopo REGISTRO: quante scritture al massimo; ogni quante si accetta un punto con dei file spariti (0: mai). */
#include "config.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "types.h"
#include "volume.h"
#include "device.h"
#include "logging.h"
#include "inode.h"
#include "attrib.h"
#include "dir.h"

static int spariti(ntfs_volume *vol)
{
	char p[40], q[40];
	int i, m = 0;

	for (i = 0; i < 160; i++) {
		ntfs_inode *ni;
		int l = snprintf(p, sizeof(p), "%so%03d", i & 1 ? "/vecchi/" : "/", i / 2 + 1), ok = 0;

		ni = ntfs_pathname_to_inode(vol, NULL, p);
		if (ni) {
			ntfs_attr *na = ntfs_attr_open(ni, AT_DATA, AT_UNNAMED, 0);

			if (na) {
				ok = ntfs_attr_pread(na, 0, 4, q) == 4 && !memcmp(q, p + l - 4, 4);
				ntfs_attr_close(na);
			}
			ntfs_inode_close(ni);
		}
		m += !ok;
	}
	return m;
}

int main(int c, char **v)
{
	int f, l, rotto = 0, persi = 0, peggio = 0;
	long n = 0, punti = 0, vuoti = 0, max = c > 3 ? atol(v[3]) : 4000, ogni = c > 4 ? atol(v[4]) : 0;
	int64_t h[3], prima = 0, t0 = 0, ms = 0, msv = 0;
	char *b = malloc(4 << 20);

	unsetenv("NTFS3G_RAW");
	ntfs_log_set_handler(ntfs_log_handler_null);
	f = open(v[1], O_RDWR);
	l = open(v[2], O_RDONLY);
	while (n < max && read(l, h, sizeof(h)) == sizeof(h)) {
		ntfs_volume *vol;
		long g = 0, k;

		if (!t0)
			t0 = h[2];
		if (rotto)
			ms += h[2] - prima;
		if (persi)
			msv += h[2] - prima;
		prima = h[2];
		if (h[0] < 0)
			continue;
		while (g < h[1] && (k = read(l, b + g, h[1] - g)) > 0)
			g += k;
		if (pwrite(f, b, g, h[0]) != g)
			return 2;
		n++;
		vol = ntfs_mount(v[1], NTFS_MNT_RDONLY);
		rotto = !vol;
		punti += rotto;
		persi = 0;
		if (vol) {
			persi = spariti(vol);
			vuoti += !!persi;
			if (persi > peggio)
				peggio = persi;
			if (persi && getenv("DOVE"))
				fprintf(stderr, "scrittura %ld: %d spariti, byte %lld lunga %lld\n", n, persi, (long long)h[0], (long long)h[1]);
			ntfs_umount(vol, FALSE);
		}
	}
	if (n < 100 || rotto || persi || vuoti > (ogni ? n / ogni : 0) || ms > (prima - t0) / 200)
		printf("FAIL ");
	else
		printf("ok   ");
	printf("cavo tirato dopo ognuna di %ld scritture: disco non apribile in %ld punti, %lld ms su %lld; file gia' salvati spariti in %ld punti, %lld ms, al massimo %d%s\n",
		n, punti, (long long)ms, (long long)(prima - t0), vuoti, (long long)msv, peggio, rotto || persi ? ", anche alla fine" : "");
	return 0;
}
