#!/usr/bin/env python3
"""Comandi macOS simulati (diskutil, launchctl, hdiutil...) per provare motore.sh su Linux con immagini NTFS vere.
Il nome con cui viene chiamato decide il comando. Stato in $FINTO/stato.json."""
import json, os, plistlib, subprocess, sys, time, fcntl
F = os.environ['FINTO']; S = F + '/stato.json'; cmd = os.path.basename(sys.argv[0]); a = sys.argv[1:]; IO = '501'     # l'utente del Mac, che non e' root
def leggi(): return json.load(open(S))
def scrivi(s): json.dump(s, open(S, 'w'), indent=1)
def montaggi():
    r = []
    for l in open('/proc/mounts'):
        d, p, t, o = l.split()[:4]; p = p.encode().decode('unicode_escape').encode('latin1').decode()
        if p.startswith(F + '/Volumes/'): r.append((d, p, 'macfuse-local, local, synchronous' + (', read-only' if o.startswith('ro') else '')))
    for i, d in leggi()['dischi'].items():
        if d.get('nativo'): r.append(('/dev/' + i, d['nativo'], 'ntfs, local, nodev, nosuid, read-only, noowners'))
    return r
s = leggi()
if s.get('gancio', {}).get(cmd): g = s['gancio'].pop(cmd); scrivi(s); subprocess.run(['sh', '-c', g]); s = leggi()   # qualcosa che succede proprio in quel momento
with open(F + '/chiamate.log', 'a') as f: f.write(cmd + ' ' + ' '.join(a) + '\n')
def info(i):
    if i not in s['dischi']: sys.exit(1)
    d = s['dischi'][i]; k = dict(DeviceIdentifier=i, RemovableMediaOrExternalDevice=True, Internal=False, WritableMedia=True, FilesystemType='ntfs', VolumeName='', Content='Windows_NTFS', Size=64 << 20)
    k.update(d.get('info', {})); m = d.get('nativo')
    if m: k['MountPoint'] = m
    return plistlib.dumps(k)
if cmd == 'sw_vers': print({'-buildVersion': s['build'], '-productVersion': '27.2'}.get(a[0] if a else '', 'ProductName: macOS\nProductVersion: 27.2'))
elif cmd == 'sysctl': print(1)
elif cmd == 'id': print(IO)
elif cmd == 'mount':
    print('/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)')
    if s.get('altro_montaggio'): print(s['altro_montaggio'])
    import unicodedata
    for d, p, o in montaggi(): print(f"{d} on {unicodedata.normalize('NFD', p)} ({o})")
elif cmd == 'plutil':
    d = plistlib.loads(sys.stdin.buffer.read() if a[-1] == '-' else open(a[-1], 'rb').read()); v = d.get(a[1])
    if v is None: print('Could not extract value', file=sys.stderr); sys.exit(1)
    print(str(v).lower() if isinstance(v, bool) else v)
elif cmd == 'diskutil':
    c = a[0]
    if c == 'info': sys.stdout.buffer.write(info(a[2]))
    elif c == 'list': sys.stdout.buffer.write(plistlib.dumps({'AllDisks': list(s['dischi'])}))
    elif c == 'mount': s['dischi'][a[1]]['nativo'] = F + '/Volumes/' + (s['dischi'][a[1]]['info'].get('VolumeName') or 'Untitled'); os.makedirs(s['dischi'][a[1]]['nativo'], exist_ok=True); scrivi(s)
    elif c == 'unmount':
        if s.get('occupato_volte'): s['occupato_volte'] -= 1; scrivi(s); print('Unmount failed: busy'); sys.exit(1)
        if s.get('occupato'): print('Unmount failed for disk: at least one volume could not be unmounted'); sys.exit(1)
        if a[1].startswith('/'): sys.exit(subprocess.run(['/usr/bin/umount', a[1]]).returncode)
        p = s['dischi'][a[1]].pop('nativo', None); p and os.rmdir(p); scrivi(s)
    elif c == 'eject':
        if s.get('eject_no'): print('Volume timed out while waiting to eject'); sys.exit(1)
        if not subprocess.run(['pgrep', '-f', 'ntfs-3g /dev/' + a[1] + '(s[0-9]+)? '], stdout=subprocess.DEVNULL).returncode: print('ESPULSO COL DRIVER VIVO'); sys.exit(1)
        for i in [i for i in s['dischi'] if i == a[1] or i.startswith(a[1] + 's')]:
            if s['dischi'][i].get('nativo'): os.rmdir(s['dischi'][i]['nativo'])
            del s['dischi'][i]
        scrivi(s)
elif cmd == 'osascript':
    for n in __import__('re').findall(r'/dev/r?(disk[0-9]+(?:s[0-9]+)?)', a[1]): n in s['dischi'] or sys.exit(1)
    if s.get('annulla'): print('execution error: User canceled. (-128)', file=sys.stderr); sys.exit(1)
    # il comando viene eseguito davvero, con attese piu' corte e un chown che annota di chi e' ogni disco
    c = __import__('re').search(r'do shell script "(.*)" with prompt "', a[1], 16)[1].replace('\\"', '"')
    for x, y in (('/usr/sbin/chown', F + '/bin/chown'), ('/usr/bin/jot', 'seq'), ('/bin/sleep 15', 'sleep 1'), ('/bin/sleep 1;', 'sleep .1;')): assert x in c, x; c = c.replace(x, y)
    sys.exit(subprocess.run(['sh', '-c', c]).returncode)
elif cmd == 'chown':
    for d in a[1:]: os.makedirs(F + '/di', exist_ok=True); open(F + '/di/' + d.split('/')[-1], 'w').write(a[0])
elif cmd == 'ioreg':
    assert a == ['-r', '-c', 'IOBlockStorageDriver', '-d', '2', '-l', '-w', '0'], a
    for i, (l, w) in s.get('byte', {'disk0': [999, 888], 'disk4': [123456, 7890000]}).items():      # formato di ioreg.c
        print(f'+-o IOBlockStorageDriver  <class IOBlockStorageDriver, id 0x10000054b, registered, matched, active, busy 0 (3 ms), retain 8>\n  | {{\n  |   "IOClass" = "IOBlockStorageDriver"\n  |   "Statistics" = {{"Operations (Write)"=77,"Latency Time (Write)"=0,"Bytes (Read)"={l},"Errors (Write)"=0,"Total Time (Read)"=5,"Bytes (Write)"={w},"Operations (Read)"=9}}\n  | }}\n  | \n  +-o Marca "strana" Media  <class IOMedia, id 0x10000054c, registered, matched, active, busy 0 (2 ms), retain 12>\n      {{\n        "Leaf" = No\n        "BSD Name" = "{i}"\n        "BSD Unit" = {i[4:]}\n      }}\n')
elif cmd == 'iconv':
    import unicodedata
    t = sys.stdin.buffer.read().decode('utf-8', 'ignore' if '-c' in a else 'strict'); sys.stdout.buffer.write((unicodedata.normalize('NFD', t) if a[-1] == 'UTF-8-MAC' else t).encode())
elif cmd == 'hdiutil':
    if a[0] == 'attach':
        os.path.lexists('/dev/disk9') and os.unlink('/dev/disk9'); os.symlink(a[-1], '/dev/disk9'); print('/dev/disk9          \t                    \t')
    else: os.path.lexists('/dev/disk9') and os.unlink('/dev/disk9')
elif cmd == 'launchctl':
    et = a[1].split('/')[-1]
    if a[0] == 'bootstrap':
        p = plistlib.load(open(a[2], 'rb')); et = p['Label']; v = p['ProgramArguments']; log = open(p['StandardErrorPath'], 'a')
        raw = p['EnvironmentVariables']['NTFS3G_RAW']; assert raw in ('0', '1')
        if s.get('veloce_rotto') and raw == '1': log.write('Failed to set up raw access: Inappropriate ioctl for device\n'); s.setdefault('uscite', {})[et] = 1; scrivi(s); sys.exit()
        if s.get('scritture_perse'): log.write('Failed to sync device /dev/disk4s1: Input/output error\n'); log.flush()
        n = v[1].split('/')[-1]; n0 = [n] + (['r' + n] if raw == '1' else [])
        if n in s['dischi'] and not all(open(F + '/di/' + x).read() == IO if os.path.exists(F + '/di/' + x) else False for x in n0): log.write(f"Error opening '{v[1]}': Permission denied\n"); s.setdefault('uscite', {})[et] = 19; scrivi(s); sys.exit()
        if s.get('errore_driver'): log.write(s['errore_driver'][0] + '\n'); s.setdefault('uscite', {})[et] = s['errore_driver'][1]; scrivi(s); sys.exit()
        time.sleep(s.get('ritardo', 0))
        o = ','.join(x for x in v[4].split(',') if x.split('=')[0] not in ('backend', 'local', 'volname'))
        assert 'backend=fskit' in v[4] and 'norecover' in v[4] and 'volname=' in v[4], v
        if os.fork(): sys.exit()
        os.setsid(); os.makedirs(v[2], exist_ok=True)     # il punto di montaggio lo crea il servizio di macFUSE
        n = os.open('/dev/null', os.O_RDWR); [os.dup2(n, i) for i in (0, 1, 2)]
        r = subprocess.run([v[0], v[1], v[2], '-o', o], executable=os.environ['DRIVER'], stdout=log, stderr=log, env={**{k: x for k, x in os.environ.items() if k != 'LD_PRELOAD'}, **({'LD_PRELOAD': os.environ['GUASTO']} if os.environ.get('GUASTO') else {}), 'NTFS3G_RAW': raw, 'NTFS3G_RAW_DIRECT': raw}); os.rmdir(v[2])
        s = leggi(); s.setdefault('uscite', {})[et] = r.returncode; scrivi(s)
    elif a[0] == 'print': print('\tlast exit code =', s.get('uscite', {}).get(et, '(never exited)'))
    elif a[0] == 'bootout':       # come il vero: ferma il driver con SIGTERM e aspetta
        n = 'ntfs-3g /dev/' + et.split('.')[-1] + ' '
        if subprocess.run(['pkill', '-TERM', '-f', n]).returncode: sys.exit(3)
        with open(F + '/chiamate.log', 'a') as f: f.write('FERMATO UN DRIVER VIVO ' + n + '\n')
        for _ in range(60):
            if subprocess.run(['pgrep', '-f', n], stdout=subprocess.DEVNULL).returncode: break
            time.sleep(.1)
