"""Làm hình cho bản đồ từng bài, ra assets/ban-do/the-gioi/. Cần thư mục tranh gốc và kho pixel của skill /lam-video-code.
python scripts/lam-ban-do.py quai                  46 quái và 10 trùm: dải khung ngang từ kho, in bảng bề rộng để chép vào the-gioi.js
python scripts/lam-ban-do.py canh <thư mục tranh>  do-<mã>.png (12 món), dich-N.png (4 nhà đích), nen-N.png (4 nền đất) -> webp
python scripts/lam-ban-do.py nen <thư mục tranh>   chỉ làm lại nền đất (chỉnh đậm nhạt)
python scripts/lam-ban-do.py lat <thư mục tranh>   viên lát đường: lat-N.png, 5 hàng là 5 thế giới, 3 cột"""
import sys,os,json,glob,numpy as np
from PIL import Image
sys.stdout.reconfigure(encoding='utf8'); G=os.path.normpath(os.path.dirname(os.path.abspath(__file__))+'/..'); R=G+'/assets/ban-do/the-gioi'; os.makedirs(R,exist_ok=True)
K=os.path.expanduser('~/Documents/GitHub/antigravity-config/skills/lam-video-code/assets/kho')
MA=['phao-dai','vuon-lon','deo-gio','hang-ong','thac-lu','banh-keo','mo-sat','nui-lua','ong-nuoc','dam-lay']
C={'soi':'measles-villain','gan-b':'hepatitis-b-villain','ho-ga':'pertussis-villain','sieu-vi':'virus-green','phe-cau':'pneumococcus','rsv':'rsv','lien-cau':'strep','mast':'mast-cell-villain','dau-phong':'peanut-villain','rota':'rotavirus','ecoli':'ecoli','ly':'shigella','tao-bon':'hard-stool-villain','sua-bo':'cow-milk-villain','keo':'sweets-villain','doi':'hunger-villain','hepcidin':'hepcidin-villain','sat-thua':'excess-iron-villain','lo-ro':'vessel-hole-villain','tu-khang-the':'autoantibody-villain','iga':'iga-villain','giot-phu':'edema-drop'}
Q={a:b+'-smirking' for a,b in C.items()}|{a+'-nhot':b+'-jailed' for a,b in C.items()}|{'dengue':'dengue-villain','cuc-mau':'blood-clot-surfing','khuan-que':'bacteria-green-villain','ecoli-giap':'ecoli-armored-resistant','ecoli-leo':'ecoli-climbing-rope','ecoli-chay':'ecoli-fleeing','man-hinh':'screen-villain','can-gian':'scale-villain','muong':'picky-spoon-villain','gai':'thorn-villain',
 'trum-rong':'boss-virus-dragon','trum-ti-vi':'boss-lazy-television','trum-yeti':'boss-phlegm-yeti','trum-bach-tuoc':'boss-wheeze-octopus','trum-thuy-quai':'boss-drain-serpent','trum-vua-banh':'boss-candy-king','trum-doi':'boss-anemia-bat','trum-golem':'boss-cracked-golem','trum-vua-ecoli':'boss-ecoli-king','trum-ca-noc':'boss-puffer-fish'}
def quai():
    J=json.load(open(K+'/khung.json',encoding='utf8')); W={}
    for a,t in Q.items():
        if t not in J: print('thiếu',t); continue
        F=J[t]; cao=230 if a.startswith('trum') else 144; im=[Image.open(f'{K}/v/{t}/{i}.webp').convert('RGBA') for i in range(len(F))]
        D=[(m.width-f['w'])/2 for m,f in zip(im,F)]  # số điểm đệm quanh hình
        tr=max(f['ax']+d for f,d in zip(F,D)); ph=max(m.width-f['ax']-d for m,f,d in zip(im,F,D)); tren=max(f['h']+f['up']+2*d for f,d in zip(F,D))
        s=cao/tren; w=round((tr+ph)*s); o=Image.new('RGBA',(w*len(F),cao))
        for i,(m,f,d) in enumerate(zip(im,F,D)):
            m=m.resize((round(m.width*s),round(m.height*s)),Image.LANCZOS); o.alpha_composite(m,(min(max(0,round((tr-f['ax']-d)*s)),w-m.width)+i*w,max(0,round(cao-m.height-f['up']*s))))
        o.save(f'{R}/quai-{a}.webp',quality=80,method=6); W[a]=[w,cao,len(F)]
    print('export const KHO_QUAI = '+json.dumps(W,separators=(',',':'))+';')
def sach(m):  # bỏ rìa mờ còn dính màu nền
    a=np.asarray(m.convert('RGBA')).copy(); al=a[...,3].astype(float); t=max(110,np.percentile(al[:12],90)+50); a[...,3]=np.clip((al-t)/(250-t),0,1)*255; return Image.fromarray(a,'RGBA')
def bo_vun(m):  # mẩu của món bên cạnh lọt qua mép ô: bỏ mảnh nhỏ chạm mép
    from scipy import ndimage as nd
    a=np.asarray(m).copy(); L,n=nd.label(a[...,3]>40,np.ones((3,3)))
    if n<2: return m
    c=np.bincount(L.ravel()); c[0]=0; to=c.max(); mep=set(np.concatenate([L[:3].ravel(),L[-3:].ravel(),L[:,:3].ravel(),L[:,-3:].ravel()]))
    for i in range(1,n+1):
        if c[i]<to*.004 or (i in mep and c[i]<to*.2): a[L==i]=0
    return Image.fromarray(a,'RGBA')
def gon(m,c):
    m=bo_vun(m)
    m=m.crop(m.getchannel('A').point(lambda v:255*(v>90)).getbbox()); m.thumbnail((c,c),Image.LANCZOS); return m
def canh(d):
    for k in MA:
        f=f'{d}/do-{k}.png'
        if not os.path.exists(f): print('thiếu',f); continue
        a=sach(Image.open(f)); w,h=a.width/4,a.height/3; o=Image.new('RGBA',(640,480))
        for i in range(12):
            x,y=i%4,i//4; m=gon(a.crop((round(x*w),round(y*h),round(x*w+w),round(y*h+h))),152); o.alpha_composite(m,(x*160+(160-m.width)//2,y*160+156-m.height))
        o.save(f'{R}/do-{k}.webp',quality=84,method=6)
    for n in range(3):
        f=f'{d}/dich-{n}.png'
        if not os.path.exists(f): print('thiếu',f); continue
        a=sach(Image.open(f)); L=MA[n*4:n*4+4]; w,h=a.width/2,a.height/2
        for i,k in enumerate(L): gon(a.crop((round(i%2*w),round(i//2*h),round(i%2*w+w),round(i//2*h+h))),440).save(f'{R}/dich-{k}.webp',quality=84,method=6)
    nen(d)
def lat(d):  # viên lát đường: hàng = thế giới, cột = hai bản thường và bản sáng
    for n in range(2):
        a=sach(Image.open(f'{d}/lat-{n}.png')); w,h=a.width/3,a.height/5
        for r in range(5):
            o=Image.new('RGBA',(360,120))
            for c in range(3): m=gon(a.crop((round(c*w),round(r*h),round(c*w+w),round(r*h+h))),118); o.alpha_composite(m,(c*120+(120-m.width)//2,(120-m.height)//2))
            o.save(f'{R}/lat-{MA[n*5+r]}.webp',quality=84,method=6)
def nen(d):
    for n in range(5):
        f=f'{d}/nen-{n}.png'
        if not os.path.exists(f): print('thiếu',f); continue
        a=Image.open(f).convert('RGB').resize((1040,1040),Image.LANCZOS)
        for i,t in enumerate([f'{MA[n*2]}-a',f'{MA[n*2]}-b',f'{MA[n*2+1]}-a',f'{MA[n*2+1]}-b']):
            x,y=i%2*520+8,i//2*520+8; m=np.asarray(a.crop((x,y,x+504,y+504))).astype(float); B=72; v=np.linspace(0,1,B)
            for _ in range(2):  # trộn mép này vào mép kia theo từng chiều để lát không lộ đường nối
                m=m.transpose(1,0,2); e=m[-B:]; m=m[:-B].copy(); m[:B]=e*(1-v)[:,None,None]+m[:B]*v[:,None,None]
            tb=m.mean((0,1)); m=tb+(m-tb)*(.25 if t=='banh-keo-b' else .5); m=255-(255-m)*min(1,50/max(1,255-m.mean()))  # nền gần như trơn và nhạt: hình bìa tập mới là thứ phải thấy trước
            Image.fromarray(m.clip(0,255).astype('uint8')).save(f'{R}/nen-{t}.webp',quality=72,method=6)
{'quai':quai,'canh':lambda:canh(sys.argv[2]),'nen':lambda:nen(sys.argv[2]),'lat':lambda:lat(sys.argv[2])}.get(sys.argv[1] if len(sys.argv)>1 else '',lambda:print(__doc__))()
