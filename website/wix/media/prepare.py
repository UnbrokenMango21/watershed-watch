"""Makes the website's images from media/src and media/iphone-*.png. Crops, and one gentle grade on photographs: calmer blues, shadows a touch toward teal. Nothing in a picture is added, moved or removed."""
import cv2, numpy as np, os
H=os.path.dirname(os.path.abspath(__file__)); S=H+'/src/'; O=H+'/web/'
def grade(i):
    h=cv2.cvtColor(i,cv2.COLOR_BGR2HSV); hue=h[...,0].astype(int); blue=np.clip(1-np.abs(hue-108)/24,0,1)
    h[...,1]=(h[...,1]*(1-0.42*blue)).astype(np.uint8); i=cv2.cvtColor(h,cv2.COLOR_HSV2BGR)
    x=np.arange(256)/255; w=(1-x)**3
    lut=np.dstack([np.clip(x+d*w,0,1)*255 for d in (0.022,0.018,-0.006)]).astype(np.uint8)
    return cv2.LUT(i,lut)
def out(n,i,w=2400,q=84):
    if i.shape[1]>w: i=cv2.resize(i,(w,round(i.shape[0]*w/i.shape[1])),interpolation=cv2.INTER_AREA)
    cv2.imwrite(O+n+'.jpg',i,[cv2.IMWRITE_JPEG_QUALITY,q]); print(n,i.shape[1],i.shape[0],os.path.getsize(O+n+'.jpg')//1000,'kB')
for n in os.listdir(S):
    i=grade(cv2.imread(S+n)); n='ww-'+n[:-4]
    if 'sampling-upstream' in n: out(n+'-wide',i[740:1860],2560)
    out(n,i,2400)
for f in sorted(os.listdir(H)):
    if f.startswith('iphone-'): out('ww-'+f[:-4],cv2.imread(H+'/'+f),900,90)
if os.path.exists('/tmp/shots/dash-site.png'):
    d=cv2.imread('/tmp/shots/dash-site.png'); out('ww-dashboard-map',d,2600,88); c=cv2.imread('/tmp/shots/dash-charts.png'); out('ww-dashboard-chart',c,2600,90)
