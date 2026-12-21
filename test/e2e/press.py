# กดปุ่มระดับระบบบน X11 เช่น python3 press.py Control_L+Up
import ctypes as c,sys,time
X=c.CDLL("libX11.so.6");T=c.CDLL("libXtst.so.6");X.XOpenDisplay.restype=c.c_void_p;d=c.c_void_p(X.XOpenDisplay(None))
X.XStringToKeysym.restype=c.c_ulong
codes=[X.XKeysymToKeycode(d,c.c_ulong(X.XStringToKeysym(k.encode()))) for k in sys.argv[1].split('+')]
for k in codes:T.XTestFakeKeyEvent(d,k,1,0);X.XFlush(d);time.sleep(.03)
for k in codes[::-1]:T.XTestFakeKeyEvent(d,k,0,0);X.XFlush(d);time.sleep(.03)
