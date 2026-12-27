import bpy, math, random, os
from mathutils import Vector as V
from math import sin,cos,pi
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(23)
R=random.random
ink='090b1c'; steel='273453'; ash='485471'; red='a00d3c'; pink='!ff124f'; ice='!42faff'; blue='!1284ba'; white='!ffe3e8'
parts={};rig=[];joint='hips'
def face(points,c):
    if group=='Ronin':rig.append((joint,points,c))
    part = 'Ronin'+joint if group=='Ronin' and joint.endswith(('Leg','Foot','Arm','Hand')) else group
    key=(part,c.startswith('!'))
    verts,faces,colors=parts.setdefault(key,([],[],[]))
    n=len(verts)
    verts.extend((x,-z,y) for x,y,z in points)
    faces.append(tuple(range(n,len(verts))))
    colors.extend([tuple((i/255)**2.2 for i in bytes.fromhex(c.strip('!')))+(1,)]*len(points))
def rod(a,b,r,c,t=None,n=8,wide=1):
    a,b=V(a),V(b)
    d=(b-a).normalized()
    u=V((0,0,1)).cross(d).normalized() if abs(d.z)<.99 else V((1,0,0))
    v=d.cross(u)
    rays=[cos(2*pi*i/n)*u*wide+sin(2*pi*i/n)*v for i in range(n)]
    A=[a+r*q for q in rays]; B=[b+(r if t==None else t)*q for q in rays]
    face(A[::-1],c);face(B,c)
    for i in range(n):face([A[i-1],A[i],B[i],B[i-1]],c)
def box(x,y,z,w,h,l,c):
    p=[V((x+i*w/2,y+j*h/2,z+k*l/2)) for i in (-1,1) for j in (-1,1) for k in (-1,1)]
    for ids in ('0132','4675','0451','2376','0264','1573'):face([p[int(i)] for i in ids],c)
def arc(x,y,z,r,c,s=.01):
    for i in range(48):
        def p(j):return(x+r*cos(j*pi/24),y,z+r*sin(j*pi/24))
        rod(p(i),p(i+1),s,c,n=4)
group='Ronin'
def band(y,h,r,t,c,z=0,w=1.4,n=10):rod((0,y,z),(0,y+h,z),r,c,t,n,w)
for i in (-1,1):
    side='right' if i<0 else 'left'
    joint=side+'Foot'
    x=i*.31;z=-i*.16
    box(x,.082,z+.065,.206,.155,.38,ink)
    box(x,.034,z+.067,.212,.04,.39,steel)
    joint=side+'LowerLeg'
    rod((x,.13,z),(x*.84,.58,z+.06),.086,steel,.145)
    for j in range(4):
        rod((x,.19+j*.08,z+.022+j*.012),(x,.26+j*.08,z+.03+j*.012),.094+j*.011,ink,.11+j*.011)
    joint=side+'UpperLeg'
    rod((x*.84,.52,z+.06),(i*.14,1,0),.133,ink,.186)
    rod((x*.83,.46,z+.156),(x*.8,.62,z+.16),.083,ash,.107)
    for j in range(4):
        rod((i*(.31-j*.04),.62+j*.089,0),(i*(.27-j*.04),.76+j*.089,0),.192,steel if j%2 else ink,.15,6,.85)
        box(i*(.31-j*.04),.65+j*.089,.173,.082,.014,.021,red)
joint='spine'
band(.91,.54,.157,.224,ink)
for j in range(4):band(1.07+j*.084,.077,.17+j*.014,.19+j*.014,steel)
band(.948,.115,.19,.196,red)
band(.99,.036,.204,.204,ink)
box(0,1,.208,.1,.085,.02,ash)
for i in (-1,1):
    side='right' if i<0 else 'left'
    joint=side+'UpperArm'
    rod((i*.265,1.425,0),(i*.424,1.15,.06),.136,ink,.108)
    for j in range(3):
        rod((i*(.427-j*.034),1.235+j*.083,0),(i*(.373-j*.034),1.344+j*.083,0),.173,steel if j!=1 else ink,.14,6)
        box(i*(.43-j*.034),1.27+j*.083,.148,.082,.02,.017,pink if j==2 else ash)
    joint=side+'LowerArm'
    hand=(i*.405,.856,.25)
    rod((i*.424,1.16,.06),hand,.12,ink,.079)
    for j in range(3):rod((i*.416,.93+j*.063,.22-j*.04),(i*.418,.985+j*.063,.184-j*.04),.102,ash if j==2 else steel,.113)
    joint=side+'Hand'
    rod(hand,(i*.404,.776,.29),.089,ink,.079)
    joint='spine'
    rod((i*.08,1.3,.218),(i*.286,1.432,.144),.018,ice)
joint='head'
band(1.49,.35,.154,.169,ink,w=1.06)
for i in (-1,1):
    rod((i*.014,1.706,.166),(i*.15,1.755,.103),.017,pink,.008)
    rod((i*.022,1.6,.166),(i*.14,1.686,.127),.024,ash,.034)
    rod((i*.13,1.63,.083),(i*.17,1.81,.06),.043,steel,.054)
for j in range(3):band(1.426+j*.045,.068,.219,.22-j*.01,red if j!=1 else 'e90a44',w=1.19)
group='Scarf'
for k in (0,1):
    coords=[(0,1.54,-.14),(.41,1.55,-.25),(.69,1.45+k*.12,-.46),(1,1.54+k*.14,-.56),(1.35,1.5+k*.11,-.66),(1.74-k*.3,1.61+k*.16,-.81)]
    for j,(a,b) in enumerate(zip(coords,coords[1:])):
        rod(a,b,.063*(1-j*.16),red if k else 'df093f',.049*(1-j*.21),4)
group='Ronin'
# lacquered kasa
band(1.828,.255,.536,.074,ink,w=1,n=48)
arc(0,1.828,0,.537,pink,.012)
arc(0,1.855,0,.495,red)
for j in range(24):
    a=j*pi/12
    rod((.522*cos(a),1.838,.522*sin(a)),(.066*cos(a),2.09,.066*sin(a)),.007,steel,.003,4)
band(2.073,.045,.078,.056,red,w=1,n=48)
group='Katana'
a=V((-.405,.82,.27));d=V((-.89,-.43,.18)).normalized()
def blade(u):return a+d*u+V((0,.056*u*u,0))
rod(blade(-.34),blade(.15),.036,ink)
for j in range(9):rod(blade(-.321+j*.043),blade(-.305+j*.043),.037,red)
rod(blade(.12),blade(.16),.098,ash)
for j in range(14):
    u=.16+j*.104
    rod(blade(u),blade(u+.105),.027,pink,.026 if j<13 else .001,4)
    rod(blade(u)+V((0,-.015,.015)),blade(u+.104)+V((0,-.015,.015)),.009,white,.008,4)
for i in (-1,1):
    group='OniLeft' if i<0 else 'OniRight'
    rod((i*.071,-.33,0),(i*.21,.195,0),.076,ash,.182,6)
    rod((i*.18,.13,0),(i*.33,.48,.05),.085,pink,.004)
    rod((i*.027,-.01,.17),(i*.299,.106,.145),.036,pink,.012)
    rod((i*.19,-.11,.05),(i*.12,-.32,.14),.053,white,.002)
    for j in range(3):rod((i*.31,.14-j*.085,0),(i*(.57-j*.055),.22-j*.16,-.08),.078,steel,.018)
    # Closed half-frustum, seam on the local YZ plane.
    def half(y,r):
        return [V((i*(.0003+r*sin(j*pi/8)),y,r*cos(j*pi/8))) for j in range(9)][::i]
    A,B=half(-.16,.17),half(.28,.21)
    face(A[::-1],ink);face(B,ink)
    for j in range(9):face([A[j-1],A[j],B[j],B[j-1]],red if j==0 else ink)
group='Horizon'
box(0,-.12,-14,8,.2,48,ink)
for i in (-1,1):
    group='Horizon'
    box(i*3,.068,-13,1.04,.136,44,steel)
    for j in range(11):
        group="Alley" if j<8 else "Horizon"
        z=3-j*4.25
        col=random.choice([ink,steel,'162847','312443'])
        box(i*5.49,6,z,4,12,4.23,col)
        for h in (3.4,6.8,10.2):
            box(i*3.37,h,z,.4,.16,4.24,ink)
            for k in range(5):
                box(i*3.468,h+1.56,z-1.62+.8*k,.07,1.62,.728,random.choice([ink,steel,ink,blue,'!b2326f','!226091']))
            box(i*3.25,h+1.1,z,.09,.09,4.2,ink)
        box(i*3.425,1.45,z,.16,2.88,3.4,ink)
        for k in range(23):box(i*3.33,.23+k*.117,z,.08,.028,3.3,steel)
        for k in range(2):rod((i*(3.19+k*.139),.13,z+1.84),(i*(3.19+k*.139),9,z+1.84),.054,ash)
        box(i*3.19,3,z,.15,.074,2.83,ice if j%3 else pink)
        if j%3!=1 and not (i==1 and j in (3,5)):
            for h in (.38,.91):rod((i*2.52,h,z-1.99),(i*2.52,h,z+2),.034,ash)
            for k in (-1,0,1):rod((i*2.52,.13,z+1.99*k),(i*2.52,.95,z+1.99*k),.047,steel)
        if j%2:
            box(i*2.63,4.46,z,.935,3.18,.32,ink)
            box(i*2.63,4.46,z+.164,.886,3.106,.022,pink if (j+i)%4 else blue)
            for y in (3.2,5.7):box(i*3.23,y,z,.68,.104,.15,steel)
        for k in range(2):
            box(i*3.15,3.93,z+k*1.28,.6,.59,1.16,ash)
            for q in range(7):box(i*2.84,3.72+q*.065,z+k*1.28,.04,.033,.95,ink)
        if j%4==0:
            rod((i*2.87,0,z),(i*2.87,9,z),.085,steel)
            box(i*2.87,5,z,.6,.09,2,ink)
            for k in range(3):
                def wire(t):return(i*2.87*(1-2*t),5+k*.211-5.2*t*(1-t),z+.28*k-3*t)
                for q in range(16):rod(wire(q/16),wire((q+1)/16),.017,ink,n=4)
group="Alley"
for j in range(28):
    for i in (-1,1):box(i*2.04,.003,4-j*(34/28),.048,.004,.88,ash)
for x,z in [(2.78,-9.75),(-2.77,-4.67),(2.77,-17)]:
    box(x,1.34,z,1.32,2.4,.88,'670c31')
    box(x,.082,z,1.31,.152,.87,ink)
    box(x,1.88,z+.45,1.18,1.17,.042,ice)
    for j in range(3):
        box(x,1.38+j*.36,z+.49,1.17,.054,.066,steel)
        for k in range(8):
            u=x-.485+k*.139
            y=1.439+j*.36
            rod((u,y,z+.49),(u,y+.19,z+.49),.056,random.choice([pink,blue,red,ash,'!fd9933']))
            rod((u,y+.13,z+.49),(u,y+.154,z+.49),.057,white)
    box(x,.49,z+.449,.91,.27,.04,ink)
    box(x+.34,1,z+.47,.31,.345,.07,ink)
    box(x+.34,1.07,z+.51,.21,.067,.017,ice)
    box(x-.22,1.03,z+.451,.66,.034,.02,white)
group="Horizon"
for j in range(16):
    x=(-1 if j%2 else 1)*(3.6+1.32*(j//2)+.4*R())
    box(x,8,-42-R()*8,2,6+abs(x)*1.36+R()*7,4,steel)
for (name,lit),(verts,faces,colors) in parts.items():
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    assert not mesh.validate()
    attr=mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',[v for rgba in colors for v in rgba])
    obj=bpy.data.objects.new(name+('Light' if lit else 'Solid'),mesh)
    bpy.context.collection.objects.link(obj)
    print(obj.name,tuple(round(x,2) for x in obj.dimensions),sum(len(f)-2 for f in faces))
out=os.path.join(os.path.dirname(__file__),'public','rain.glb')
assert bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True)=={'FINISHED'}
print(os.stat(out).st_size)


import sys
if '--sample' in sys.argv:
    sys.path.insert(0,os.path.dirname(__file__))
    from sample import write_sample
    write_sample(rig,os.path.join(os.path.dirname(out),'avatar.vrm'))

