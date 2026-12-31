# esegue un comando con /dev e processi propri, cosi' le serie non si disturbano
T=$(mktemp -d); exec unshare -m -p -f --mount-proc bash -c 'mount -t tmpfs -o dev tmpfs "$0"; cp -a /dev/{null,zero,full,random,urandom,tty,fuse,fd,stdin,stdout,stderr} "$0"/; mkdir "$0/shm" "$0/pts"; mount -t tmpfs tmpfs "$0/shm"; mount --bind /dev/pts "$0/pts"; mount --rbind "$0" /dev; exec "$@"' "$T" "$@"
