"""Make test images: 'flag' = VOLUME_IS_DIRTY in $MFT and $MFTMirr; 'log' = $LogFile left open without the clean bit."""
import struct,sys
mode,p=sys.argv[1:3]; f=open(p,'r+b'); b=f.read(512); bps=struct.unpack('<H',b[11:13])[0]; cl=bps*b[13]
mft,mirr=[x*cl for x in struct.unpack('<QQ',b[48:64])]; c=struct.unpack('b',b[64:65])[0]; rs=2**-c if c<0 else c*cl
def attrs(off):
    f.seek(off); r=f.read(rs); a=struct.unpack('<H',r[20:22])[0]
    while struct.unpack('<I',r[a:a+4])[0]!=0xffffffff:
        t,l=struct.unpack('<II',r[a:a+8]); yield t,a,r[a:a+l]; a+=l
if mode=='flag':
    for base in (mft,mirr):
        off=base+3*rs
        for t,a,r in attrs(off):
            if t==0x70:
                v=struct.unpack('<H',r[20:22])[0]; fl=struct.unpack('<H',r[v+10:v+12])[0]; f.seek(off+a+v+10); f.write(struct.pack('<H',fl|1))
else:
    for t,a,r in attrs(mft+2*rs):
        if t==0x80:
            size=struct.unpack('<Q',r[48:56])[0]; m=struct.unpack('<H',r[32:34])[0]; h=r[m]; ln=int.from_bytes(r[m+1:m+1+(h&15)],'little'); lcn=int.from_bytes(r[m+1+(h&15):m+1+(h&15)+(h>>4)],'little',signed=True)
    pg=bytearray(4096); usa=0x1e; ra=0x30; ca=0x30
    clean=2 if mode=='logclean' else 0
    pg[0:0x1e]=struct.pack('<4sHHQIIHhh',b'RSTR',usa,9,0,4096,4096,ra,1,1)
    bits=67-size.bit_length()
    pg[ra:ra+0x30]=struct.pack('<QHHHHIHHqIHHI4x',1000,1,0xffff,0,clean,bits,0xe0,ca,size,0,0x30,0x40,1)[:0x30]
    pg[ra+ca:ra+ca+0xa0]=struct.pack('<QQHHH6sI',900,1000,0xffff,0xffff,0,b'\0'*6,8)+'NTFS'.encode('utf-16le').ljust(128,b'\0')
    usn=1; pg[usa:usa+2]=struct.pack('<H',usn)
    for i in range(8):
        e=512*i+510; pg[usa+2+2*i:usa+4+2*i]=pg[e:e+2]; pg[e:e+2]=struct.pack('<H',usn)
    f.seek(lcn*cl); f.write(pg); f.write(pg)
