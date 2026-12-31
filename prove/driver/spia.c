/* Si mette davanti a pwrite e fsync (LD_PRELOAD) per l'immagine indicata da IMG.
 * WLOG=file   registra ogni scrittura (posizione, lunghezza, millisecondi, dati)
 * BAD=n       il tratto da n lungo BADLEN (512) rifiuta le scritture, come un settore guasto
 * BADR=n      il tratto da n lungo BADLEN rifiuta le letture
 * BADFSYNC=1  il disco rifiuta di svuotare la sua cache, come certi adattatori USB */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

static pthread_mutex_t mx = PTHREAD_MUTEX_INITIALIZER;
static ssize_t (*vera_pwrite)(int, const void *, size_t, off_t);
static ssize_t (*vera_pread)(int, void *, size_t, off_t);
static int (*vera_fsync)(int);
static struct stat img;
static int reg = -1, no_fsync;
static long bad = -1, badr = -1, badlen = 512;

static long num(const char *n, long d) { char *e = getenv(n); return e ? atol(e) : d; }

__attribute__((constructor)) static void avvio(void)
{
	vera_pwrite = dlsym(RTLD_NEXT, "pwrite");
	vera_pread = dlsym(RTLD_NEXT, "pread");
	vera_fsync = dlsym(RTLD_NEXT, "fsync");
	if (getenv("IMG"))
		stat(getenv("IMG"), &img);
	if (getenv("WLOG"))
		reg = open(getenv("WLOG"), O_WRONLY | O_CREAT | O_TRUNC, 0644);
	bad = num("BAD", -1);
	badr = num("BADR", -1);
	badlen = num("BADLEN", 512);
	no_fsync = num("BADFSYNC", 0);
}

static int nostro(int f)
{
	struct stat s;

	return !fstat(f, &s) && s.st_dev == img.st_dev && s.st_ino == img.st_ino;
}

static void segna(int64_t off, int64_t len, const void *b)
{
	struct timespec t;
	int64_t h[3] = { off, len, 0 };

	if (reg < 0)
		return;
	clock_gettime(CLOCK_MONOTONIC, &t);
	h[2] = t.tv_sec * 1000LL + t.tv_nsec / 1000000;
	pthread_mutex_lock(&mx);
	if (write(reg, h, sizeof(h)) < 0 || (len && write(reg, b, len) < 0))
		abort();
	pthread_mutex_unlock(&mx);
}

ssize_t pwrite(int f, const void *b, size_t n, off_t o)
{
	ssize_t r;

	if (!nostro(f))
		return vera_pwrite(f, b, n, o);
	if (bad >= 0 && o < bad + badlen && o + (off_t)n > bad) {
		errno = EIO;
		return -1;
	}
	r = vera_pwrite(f, b, n, o);
	if (r > 0)
		segna(o, r, b);
	return r;
}
ssize_t pwrite64(int f, const void *b, size_t n, off_t o) { return pwrite(f, b, n, o); }

ssize_t pread(int f, void *b, size_t n, off_t o)
{
	if (badr >= 0 && o < badr + badlen && o + (off_t)n > badr && nostro(f)) {
		errno = EIO;
		return -1;
	}
	return vera_pread(f, b, n, o);
}
ssize_t pread64(int f, void *b, size_t n, off_t o) { return pread(f, b, n, o); }

int fsync(int f)
{
	if (!nostro(f))
		return vera_fsync(f);
	segna(-1, 0, NULL);
	if (no_fsync) {
		errno = EIO;
		return -1;
	}
	return 0;
}
