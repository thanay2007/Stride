"""Artist-authored sample last fitted to chicago.webp. Unseen regions are estimates."""
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
import trimesh

photo = Image.open('public/chicago.webp').convert('RGB')
skin = trimesh.visual.material.PBRMaterial(baseColorTexture=photo, metallicFactor=0,
                                           roughnessFactor=.8, doubleSided=True)
scene = trimesh.Scene()


def curve(anchors):
    return PchipInterpolator(*np.array(anchors).T)


# Geometry uses the source's lateral pixel coordinates until export.
front = curve([(0, 890), (148, 886), (270, 817), (330, 763), (400, 711),
               (515, 566), (590, 406), (641, 310), (680, 170), (725, 79),
               (780, 36), (830, 32), (870, 11), (930, 23), (980, 60)])
back = curve([(0, 1420), (145, 1433), (380, 1465), (520, 1489),
              (780, 1505), (800, 1521), (955, 1516), (980, 1498)])
width = curve([(0, 100), (95, 199), (310, 269), (470, 276), (700, 245),
               (920, 207), (1170, 221), (1330, 215), (1525, 150)])
bottom = curve([(0, 906), (100, 958), (300, 993), (620, 1000),
                (920, 989), (1280, 967), (1525, 952)])
seam = curve([(0, 822), (170, 885), (420, 895), (790, 885), (1150, 866), (1525, 811)])
top = curve([(0, 815), (80, 724), (290, 656), (480, 581), (680, 457),
             (824, 302), (885, 103), (942, 29), (1012, 39), (1125, 108),
             (1350, 167), (1445, 182), (1525, 850)])
N = 192
angle = np.arange(N)*np.pi*2/N
t = (1-np.cos(angle))/2
rows, uvs = [], []


def add(x, y, z, uvx=None, uvy=None):
    rows.append(np.column_stack((x-768, 510-y, z))/760)
    if uvx is None:
        uvx, uvy = x, y
    uvs.append(np.column_stack((uvx/1536, 1-uvy/1024)))


# Rounded outsole and sidewall.
for v, swell in [(0,.92),(.04,.99),(.1,1),(.23,1),(.26,1.01),(.9,1.01),(1,.985)]:
    x = 14 + 1500*t
    y = bottom(x)*(1-v)+seam(x)*v
    z = width(x)*np.sign(np.sin(angle))*abs(np.sin(angle))**.79
    add(x, y, z*swell, x.clip(85,1480), y.clip(0,bottom(x.clip(85,1480))-6))
for h in np.linspace(820, 140, 108):
    left, right = front(h), back(h)
    x = left+(right-left)*t
    # Flatten the tongue, keep room around the toe box and taper the ankle.
    power = .82 - .25*np.clip((790-h)/240,0,1)
    z = width(x)*np.sign(np.sin(angle))*abs(np.sin(angle))**power
    z *= 1 - .095*np.exp(-((h-330)/130)**2)
    y = h+(seam(x)-820)*np.clip((h-675)/145,0,1)
    y += (top(x)-140)*np.clip((285-h)/145,0,1)**2
    y -= 53*np.exp(-(z/108)**2)*np.clip((255-h)/115,0,1)**2*(x<996)
    # Project the photographed side while keeping texture samples inside its outline.
    ux = x.clip(46,1498)
    uy = np.maximum(y,top(ux)+5)
    add(x,y,z,ux,uy)

def surface(vertices, faces, color, uv=None):
    m=trimesh.Trimesh(vertices, faces, process=False)
    m.fix_normals()
    if uv is not None:
        m.visual=trimesh.visual.TextureVisuals(uv=uv,material=skin)
    else:
        material=trimesh.visual.material.PBRMaterial(baseColorFactor=color,metallicFactor=0,
                                                     roughnessFactor=.76,doubleSided=True)
        m.visual=trimesh.visual.TextureVisuals(material=material)
    scene.add_geometry(m)


def strips(count):
    i=np.arange((count-1)*N)
    j=(i//N)*N+(i+1)%N
    return np.vstack((np.stack((i,j,j+N),axis=1),np.stack((i,j+N,i+N),axis=1)))


def panels():
    verts, faces, uv = np.vstack(rows), strips(len(rows)), np.vstack(uvs)
    x,y,z = (verts*760).T
    x,y = x+768,510-y
    cx,cy,cz = (p[faces].mean(axis=1) for p in (x,y,z))
    # Separate projections for the toe cap, tongue, heel and inner leather.
    zone=np.zeros(len(faces),int)
    zone[(cz<0)&(cy<443)&(cx>1010)&(cy>194)] = 1
    zone[(cx>back(cy)-18)&(cy<797)]=2
    zone[(cx>back(cy)-38)&(cy>209)&(cy<413)] = 1
    zone[(cx<front(cy)+46)&(cy<612)] = 3
    zone[(cx<front(cy)+31)&(cy>=612)&(cy<731)] = 4
    zone[(cx<front(cy)+12)&(cy>=731)&(cy<818)] = 5
    zone[(cx<front(cy)+34)&(cy<151)] = 6
    zone[(cy<185)&(cx<1045)&(zone==0)] = 7
    key,inv=np.unique((faces*8+zone[:,None]).ravel(),return_inverse=True)
    indices,part=divmod(key,8)
    out=uv[indices].copy()
    def paint(n,u,v):
        mask=part==n
        out[mask]=np.column_stack([u/1536,1-v/1024])[indices[mask]]
    paint(1,1290+(x-1210)*.26,721+(y-300)*.28)
    paint(2,1400+z*.2,y.clip(185,793))
    paint(3,820+z*.14,358+y*.064)
    paint(4,983+z*.15,499+(y-616)*.15)
    paint(5,1270+z*.40,700+(y-738)*.72)
    paint(6,956+z*.39,33+(y-40)*.77)
    paint(7,1040+z*.09,122+y*.12)
    surface(verts[indices],inv.reshape(-1,3),None,out)


panels()
black = [4,4,5,255]
red = [87,3,6,255]
# A padded collar and recessed footbed inside the open throat.
rim=rows[-1]
inside=[]
for radius, depth in [(1,0),(.94,-.019),(.86,-.02),(.78,.01),(.75,.1),(.72,.51),(.001,.55)]:
    ring=rim.copy()
    ring[:,0]=.53+(rim[:,0]-.53)*radius
    ring[:,1]-=depth
    ring[:,2]*=radius
    inside.append(ring)
surface(np.vstack(inside),strips(len(inside)),black)
sole=rows[0]
surface(np.vstack([sole,sole*[1,1,0]]),strips(2),red)
# Raised transverse rubber ribs follow the inferred footprint.
ribs=[]
for x in np.linspace(110,1450,36):
    half=np.interp(x,sole[:97,0]*760+768,sole[:97,2])*0.9
    rib=trimesh.creation.box([.027,.019,half*2])
    rib.apply_translation([(x-768)/760,(510-bottom(x))/760,0])
    ribs.append(rib)
tread=trimesh.util.concatenate(ribs)
surface(tread.vertices,tread.faces,red)
# Raised lace runs bridge the two eyestays.
for i,h in enumerate([596,551,504,454,398,337,272,207]):
    s=np.linspace(-1,1,28)
    y=h+(-1)**i*10*s
    x=front(y)-9+68*s**2
    points=np.stack((x-768,510-y,150*s),axis=1)/760
    pieces=[trimesh.creation.cylinder(.021,segment=seg,sections=12)
            for seg in np.stack([points[:-1],points[1:]],axis=1)]
    lace=trimesh.util.concatenate(pieces)
    surface(lace.vertices,lace.faces,black)
scene.export('public/chicago.glb')
