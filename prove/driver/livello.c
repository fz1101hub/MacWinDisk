/* Prova dello strato che parla con il disco (rawcache.h), senza montare niente.
 *   livello stress FILE SEME N   operazioni casuali confrontate con una copia in memoria
 *   livello guasto FILE          le scritture falliscono: da quel momento tutto deve dirlo
 *   livello settore FILE         un settore guasto (BAD=40960 con spia.so): il resto deve arrivare sul disco
 *   livello cache FILE           il disco non svuota la sua cache (BADFSYNC=1 con spia.so): si lavora lo stesso
 * FILE deve essere lungo un multiplo di 512, come un disco vero. */
#include "config.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "types.h"
#include "device.h"
#include "logging.h"

#define KO(...) do { printf("FAIL " __VA_ARGS__); putchar('\n'); exit(1); } while (0)
static volatile int guasto;
static int scritture;
ssize_t __real_pwrite(int, const void *, size_t, off_t);
ssize_t __wrap_pwrite(int f, const void *b, size_t n, off_t o)
{
	__sync_fetch_and_add(&scritture, 1);
	if (guasto) {
		errno = EIO;
		return -1;
	}
	return __real_pwrite(f, b, n, o);
}
ssize_t __wrap_pwrite64(int f, const void *b, size_t n, off_t o) { return __wrap_pwrite(f, b, n, o); }

static struct ntfs_device *apri(const char *f)
{
	struct ntfs_device *d = ntfs_device_alloc(f, 0, &ntfs_device_default_io_ops, NULL);

	if (!d || d->d_ops->open(d, O_RDWR))
		KO("apertura: %s", strerror(errno));
	return d;
}

static void uguale(const char *nome, const u8 *rif, s64 D, const char *quando)
{
	u8 *z = malloc(D);
	int f = open(nome, O_RDONLY);

	if (read(f, z, D) != D || memcmp(z, rif, D))
		KO("il disco e' diverso: %s", quando);
	close(f);
	free(z);
}

static void stress(const char *nome, unsigned seme, int N)
{
	struct stat st;
	s64 D, mb = 0;
	u8 *rif, *b = malloc(3 << 20);
	struct ntfs_device *d;
	int f = open(nome, O_RDONLY), i;

	fstat(f, &st);
	D = st.st_size;
	if (D % 512)
		KO("il file non e' lungo un multiplo di 512");
	rif = malloc(D);
	if (read(f, rif, D) != D)
		KO("lettura iniziale");
	close(f);
	srandom(seme);
	d = apri(nome);
	for (i = 0; i < N; i++) {
		int t = random() % 100;
		s64 n = t % 3 == 0 ? 1 + random() % 700 : t % 3 == 1 ? 4096 * (1 + random() % 8) : 4096 * (s64)(1 + random() % 600);
		s64 o = random() % D, m;

		if (random() % 3)
			o &= ~4095LL;
		if (random() % 4 == 0)
			o %= 1 << 20;
		m = n > D - o ? D - o : n;
		if (t < 45) {
			if (ntfs_pread(d, o, n, b) != m || memcmp(b, rif + o, m))
				KO("operazione %d: lettura diversa a %lld+%lld", i, (long long)o, (long long)m);
		} else if (t < 97) {
			for (s64 k = 0; k < m; k += 64)
				*(int *)(b + k) = random();
			if (ntfs_pwrite(d, o, m, b) != m)
				KO("scrittura: %s", strerror(errno));
			memcpy(rif + o, b, m);
			mb += m;
		} else if (ntfs_device_sync(d))
			KO("sync: %s", strerror(errno));
		else if (t == 98)
			uguale(nome, rif, D, "dopo un sync");
	}
	if (d->d_ops->close(d))
		KO("chiusura: %s", strerror(errno));
	uguale(nome, rif, D, "alla fine");
	free(rif);
	free(b);
	printf("ok   %d operazioni casuali (seme %u): %lld MB in %d scritture\n", N, seme, (long long)mb >> 20, scritture);
}

static void prova_guasto(const char *nome)
{
	struct ntfs_device *d = apri(nome);
	u8 b[512] = { 7 };

	guasto = 1;
	if (ntfs_pwrite(d, 8192, 512, b) != 512)
		KO("la prima scrittura resta in memoria e va accettata");
	sleep(2);
	if (ntfs_pwrite(d, 9000, 10, b) >= 0)
		KO("scrittura accettata dopo il guasto");
	if (!ntfs_device_sync(d))
		KO("sync dice che va tutto bene dopo il guasto");
	guasto = 0;		/* anche se poi il disco si riprende, va detto */
	if (!d->d_ops->close(d))
		KO("la chiusura dice che va tutto bene dopo il guasto");
	puts("ok   scritture fallite: lo dicono scrittura, sync e chiusura");
}

static void prova_settore(const char *nome)
{
	struct ntfs_device *d = apri(nome);
	u8 b[4096], z;
	int i, f, buone = 0;

	memset(b, 0x66, sizeof(b));
	ntfs_pwrite(d, 40960, 512, b);
	for (i = 0; i < 20; i++)
		ntfs_pwrite(d, 81920 + i * 8192, 4096, b);
	if (!ntfs_device_sync(d) | !d->d_ops->close(d))
		KO("un settore guasto non viene segnalato");
	f = open(nome, O_RDONLY);
	for (i = 0; i < 20; i++)
		buone += pread(f, &z, 1, 81920 + i * 8192) == 1 && z == 0x66;
	if (buone != 20)
		KO("per un settore guasto si perdono anche gli altri: %d su 20", buone);
	puts("ok   un settore guasto: segnalato, e tutto il resto e' sul disco");
}

static void prova_cache(const char *nome)
{
	struct ntfs_device *d = apri(nome);
	u8 b[512] = { 5 };
	int i;

	for (i = 0; i < 3; i++) {
		if (ntfs_pwrite(d, 40960, 512, b) != 512 || ntfs_device_sync(d))
			KO("scrittura rifiutata al giro %d: %s", i, strerror(errno));
		usleep(1500000);
	}
	if (d->d_ops->close(d))
		KO("la chiusura si lamenta: %s", strerror(errno));
	puts("ok   disco che non svuota la sua cache: si lavora lo stesso");
}

int main(int c, char **v)
{
	setvbuf(stdout, NULL, _IOLBF, 0);
	ntfs_log_set_handler(ntfs_log_handler_null);
	if (c > 4 && !strcmp(v[1], "stress"))
		stress(v[2], atoi(v[3]), atoi(v[4]));
	else if (c > 2 && !strcmp(v[1], "guasto"))
		prova_guasto(v[2]);
	else if (c > 2 && !strcmp(v[1], "settore"))
		prova_settore(v[2]);
	else if (c > 2 && !strcmp(v[1], "cache"))
		prova_cache(v[2]);
	else
		return 2;
	return 0;
}
