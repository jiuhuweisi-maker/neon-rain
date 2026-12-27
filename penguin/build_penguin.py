"""Blender -b -P penguin/build_penguin.py. Coordinates below use the front
sheet's pixel rows (49..227), 1 cm/px. Depth from side x=308.
Intermediate sections, under-hair skin and toe depth are inferred."""
import math
from math import sin, cos, pi, radians
from pathlib import Path
import bpy, bmesh
import numpy as np
from mathutils import Vector, Euler, Quaternion

HERE = Path(__file__).resolve().parent
BLEND_OUT = HERE / 'minato_penguin.blend'
GLB_OUT = HERE.parent / 'public/characters/minato-penguin.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
parts = []
def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c
low, refs = collection('LOW'), collection('REF')
source = bpy.data.images.load(str(HERE/'ref/turnaround.png'))
sheet = np.array(source.pixels[:],dtype=np.float32).reshape(269,478,4)[::-1]

def bitmap(name,pixels):
    h,w = pixels.shape[:2]
    img = bpy.data.images.new(name,w,h,alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(pixels[::-1],dtype=np.float32).ravel())
    img.pack()
    return img

# Orthographic image planes behind model. Toggle REF for tracing.
for name,cx,angle,pos in [('Front',196,0,(0,.65,.89)),('Side',308,90,(-.65,0,.89)),('Back',411,180,(0,-.65,.89))]:
    obj = bpy.data.objects.new(name,None)
    refs.objects.link(obj)
    obj.empty_display_type='IMAGE'
    obj.data=bitmap(name,sheet[38:238,cx-54:cx+54])
    obj.empty_display_size=2
    obj.location=pos
    obj.rotation_euler=(pi/2,0,radians(angle))
    obj.empty_image_depth='BACK'
    obj.show_empty_image_orthographic=True
    obj.show_empty_image_perspective=False
    obj.show_empty_image_only_axis_aligned=True
    obj.empty_image_side='FRONT'
refs.hide_render=True
refs.hide_viewport=True

def material(name,rgb,glow=.18,image=None):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    color=(*rgb,1)
    m.diffuse_color=color
    for key in ['Base Color','Emission Color']:
        p.inputs[key].default_value=color
    p.inputs['Roughness'].default_value=.82
    p.inputs['Specular IOR Level'].default_value=.18
    p.inputs['Emission Strength'].default_value=glow
    if image:
        t=m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image=image
        t.extension='EXTEND'
        t.location=(-360,250)
        for key in ['Base Color','Emission Color']:
            m.node_tree.links.new(t.outputs[0],p.inputs[key])
    return m

# Trace inside cheek and jaw line. Edge padding is skin, no backdrop,
# alpha rectangle, or filtering of eyes, mouth and chin.
crop=sheet[75:203,13:141].copy()
yy,xx=np.mgrid[75:203,13:141]
edge=[(107,58,96),(124,47,104),(133,36,116),(145,36,117),
      (159,42,111),(175,50,104),(186,64,91),(193,76,80)]
rows,left,right=zip(*edge)
mask=np.minimum(xx-np.interp(yy,rows,left),np.interp(yy,rows,right)-xx)
weight=np.clip(mask/3,0,1)*np.clip((yy-112)/7,0,1)
# Exclude the small photographed fringe tips above the brows.
brow=np.interp(xx,[36,43,48,53,60,65,74,81,90,94,96,99,103,110,117],
                    [131,129,126,120,120,125,134,133,125,122,129,127,122,119,129])
weight*=np.clip((yy-brow+1)/3,0,1)
skin=np.array([249,229,219])/255
crop[:,:,:3]=skin+(crop[:,:,:3]-skin)*weight[:,:,None]
face=material('Porcelain',(1,1,1),.61,bitmap('Portrait',crop))
dark=material('Ink',(.019,.016,.019))

orange=material('Tangerine',(.76,.205,.037))
pearl=material('Pearl',(1,.97,.88),.62)
# One ash-brown atlas for all locks. U follows the curvature of a lock,
# V is registered to the same crown height across the three views.
v,u=np.mgrid[0:512,0:512]/511
depth=np.clip((v-.29)*1.65,0,1)
depth=depth**2*(3-2*depth)
band=np.exp(-((v-.318-.009*np.cos(u*13))/.065)**2)
fibres=(np.sin(77*u)+np.sin(121*u+.7)+np.cos(205*u+.2))*1.45
striations=np.clip((v-.14)*3.5,0,1)
tone=105-52*depth+band*10+striations*(fibres+7*np.cos(6.28*(u-.44))-35*abs(2*u-1)**4)
atlas=np.ones((512,512,4),np.float32)
atlas[:,:,:3]=(tone[:,:,None]+np.array([3,-5,-3]))/255
ash=material('Smoky brown',(1,1,1),.28,bitmap('Ash fibres',atlas))
hair=[ash]*4

def xyz(x,d,y):
    return (x*.01,d*.01,(227-y)*.01)

def mesh(name,bone,rings,mats,pick=None,portrait=False):
    n=len(rings[0])
    pts=sum(rings,[])
    faces=[tuple(range(n))]
    ids=[0]
    for j in range(len(rings)-1):
        for i in range(n):
            a=j*n+i
            b=j*n+(i+1)%n
            faces.append((a,b,b+n,a+n))
            ids.append(pick(j,i) if pick else 0)
    faces.append(tuple(range(len(pts)-n,len(pts))))
    ids.append(0)
    data=bpy.data.meshes.new(name)
    data.from_pydata([xyz(*v) for v in pts],[],faces)
    for m in mats:
        data.materials.append(m)
    for f,idx in zip(data.polygons,ids):
        f.material_index=idx
        f.use_smooth=True
    bm=bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>4])
    bm.to_mesh(data)
    bm.free()
    uv=data.uv_layers.new()
    for loop in data.loops:
        k=loop.vertex_index
        x,d,y=pts[k]
        uv.data[loop.index].uv=((64+x*1.805)/128,1-(141+(y-96)*1.97-75)/128) if portrait and d<-9 else ((.03,.03) if portrait else ((k%n)/n,(k//n)/(len(rings)-1)))
    obj=bpy.data.objects.new(name,data)
    low.objects.link(obj)
    parts.append((obj,bone))
    return obj

def loft(name,bone,profile,mats,n=32,pick=None,portrait=False):
    return mesh(name,bone,[[(x+w*sin(a),d-r*cos(a),y) for a in
        [2*pi*i/n for i in range(n)]] for y,x,d,w,r in profile],mats,pick,portrait)

# Rows, centreline, half-width, depth radius read at shoulder, belly and heel.
torso=[(106,0,-3,8,10),(113,0,-2,12,12),(120,0,-1,15,14),
       (131,0,0,20,19),(145,0,0,25,25),(163,0,-1,29,28.5),
       (180,0,-1,30.5,30),(193,0,0,28,28),(205,0,2,23,24),
       (214,0,3,17,20),(218,0,4,11,14),(219,0,4,6,9)]
# Preserve the existing ring positions and use cylindrical UVs.
body=[]
for (y,x,d,w,r),deg in zip(torso,[42,42,44,47,51,57,65,76,91,109,116,120]):
    theta=radians(deg)
    ring=[]
    for i in range(-24,24):
        a=theta*i/10 if abs(i)<=10 else math.copysign(theta+(pi-theta)*(abs(i)-10)/14,i)
        ring.append((w*sin(a),d-r*cos(a),y))
    body.append(ring)
# Cubic meridian in texture space with a narrow smooth coverage ramp.
# Both panel colours share one material and one continuous UV island.
res=1024
row=106+113*(np.arange(res)+.5)/res
arc=abs((np.arange(res)+.5)*360/res-180)
levels=np.array([v[0] for v in torso])
values=np.array([42,42,44,47,51,57,65,76,91,109,116,120])
slope=np.gradient(values.astype(float),levels)
ix=np.searchsorted(levels,row)-1
span=levels[ix+1]-levels[ix]
u=(row-levels[ix])/span
curve=(values[ix]*(1-u)**2*(1+2*u)+values[ix+1]*u*u*(3-2*u)
    +span*u*(1-u)*((1-u)*slope[ix]-u*slope[ix+1]))
coverage=np.clip(.5+(curve[:,None]-arc[None,:])/2.2,0,1)
coverage=coverage**2*(3-2*coverage)
plumage=np.ones((res,res,4),np.float32)
plumage[:,:,:3]=np.array([37,34,37])/255+coverage[:,:,None]*np.array([218,200,172])/255
coat=material('Plumage',(1,1,1),.3,bitmap('BellyUV',plumage))
mantle=mesh('Mantle','Body',body,[coat]).data
for poly in mantle.polygons:
    seam=any(idx%48==47 for idx in poly.vertices)
    for li in poly.loop_indices:
        j,i=divmod(mantle.loops[li].vertex_index,48)
        x,d,y=body[j][i]
        a=math.atan2(x/torso[j][3],(torso[j][2]-d)/torso[j][4])
        tex_u=(1 if seam else 0) if i==0 else .5+a/(2*pi)
        mantle.uv_layers.active.data[li].uv=(tex_u,(219-y)/113)
for s,label in [(1,'L'),(-1,'R')]:
    loft('Flipper_'+label,'Wing_'+label,[
        (120,13*s,-1,2,4),(127,17*s,0,4,8),(140,25*s,2,5.4,10),
        (155,33*s,5,5.6,9),(171,40*s,10,4,6),(183,46*s,15,1.5,2),
        (186,47*s,16,.28,.45)],[dark],16)
    foot='Foot_'+label
    loft('Palm_'+label,foot,[(207,16*s,0,4,6),(214,17*s,-2,7,10),
        (221,18*s,-6,9,14),(226,18*s,-7,9,14),(227,18*s,-7,7,12)],[orange],16)
    for i in [-1,0,1]:
        loft('Toe_'+label+str(i),foot,[(217,(18+i*4.2)*s,-11,2,4),
            (221,(19+i*6)*s,-16,4.4,8),(225,(20+i*7)*s,-18,4.6,12-abs(i)*3),
            (227,(20+i*7)*s,-18,4,11-abs(i)*3)],[orange],12)

loft('Portrait','Head',[(58,0,-3,9,10),(68,0,-5,22,19),(80,0,-6,26,23),
    (89,0,-7,26,23),(96,0,-7,25.7,23),(102,0,-7,24,22.6),
    (108,0,-7,21,21),(113,0,-8,17,18),(117,0,-9,12,15),
    (121,0,-10,6,10),(123,0,-12,2,5)],[face],48,portrait=True)
for y,r in [(103,1.1),(105,.65),(107,1.55)]:
    loft('PearlDrop','Head',[(y+r*sin(a),22.1,-20,r*cos(a),r*cos(a))
        for a in (-1.45,-.8,0,.8,1.45)],[pearl],12)

# Short bob: crown blends into a recessed lining. Curved blade sections
# overlap at the roots, then turn inward and separate at the nape.
def surface(a,y,offset=0):
    t=max(0,(y-89)/30)
    k=math.sqrt(max(.001,1-(max(0,89-y)/40)**2))-.255*t*t
    return ((33*k+offset)*sin(a),-2-(30*k+offset)*cos(a)+max(0,cos(a))**4*max(0,min(1,(y-70)/19))*3,y)
def hem(a):
    return float(np.interp(abs(a),[0,.67,.86,.98,1.22,1.55,2,pi],[77,75,85,120,118,116,113,111]))
angles=[2*pi*(i/64-.5) for i in range(64)]
cap=[[surface(a,y) for a in angles] for y in [49.02,49.5,50,51,52,53,55,57,59,61,64,67,70]]
for u in [.28,.54,.77,1]:
    cap.append([surface(a,70+(hem(a)-70)*u,-1.7*u-5.2*u**6*min(1,abs(a))) for a in angles])
# close underneath inside skull, avoiding any straight fringe across the eyes
# Roll under the nape into the neck rather than exposing the rear of the face.
cap.append([(x*.83,d*.83,y+(.9 if y>112 else -2)) for x,d,y in cap[-1]])
cap.append([(x*.58,d*.58,y+(1 if y>112 else -3)) for x,d,y in cap[-1]])
cap.append([(x*.42,d*.42,71) for x,d,y in cap[-1]])
crown=mesh('Crown','Head',cap,[ash])
def fibre_uv(obj,steps,number,shade):
    data=obj.data
    for loop in data.loops:
        j,k=divmod(loop.vertex_index,steps)
        y=227-100*data.vertices[loop.vertex_index].co.z
        cross=sin(k*2*pi/steps)
        u=.5 if steps==64 else .5+(.475+.012*(2-shade))*cross+.008*sin(number)
        data.uv_layers.active.data[loop.index].uv=(u,1-(y-49)/76)
fibre_uv(crown,64,0,2)

def lock(num,start,end,tip,width,shade,layer=0,bend=0):
    fringe=abs(start)<55
    if not fringe:
        # Offset the tips on each side independently, with a swept-back nape.
        end+=4.3*sin(num*1.73)
        bend+=2.9*cos(num*.81)
        tip+=1.45*cos(num*1.35)
        if abs(start)>80:
            tip-=2.5
            width*=.94
    rings=[]
    profile=[(0,.17),(.15,.71),(.34,1),(.52,.9),(.68,.68),(.82,.41),(.93,.16),(1,.024)]
    for t in (np.linspace(0,1,16)):
        w=float(np.interp(t,*zip(*profile)))
        y=55+layer*6+(tip-55-layer*6)*t
        a=radians(start+(end-start)*t*t+bend*sin(pi*t))
        row=[]
        for k in range(10):
            f=2*pi*k/10
            angle=a+radians(width)*w*sin(f)
            push=-3.3*(1-t)**3+1.12+layer*1.03+1.16*w*cos(f)
            if 79<=num<=82:
                push+=1.05*sin(pi*t)**2+.15
            if 90<=num<120:
                # Secondary wisps clear the primary locks and curl in at the ends.
                push+=1.2*sin(pi*t)**2-.42*w*cos(f)
            if not fringe:
                push-=.9*sin(pi*t)**2
                push-=max(0,t-.74)**2*(40 if not layer else 14)
            x,d,z=surface(angle,y,push)
            if fringe:
                # Bow the fringe away from the forehead, settling above the brows.
                lift=max(0,min(1,(y-65)/15))
                d-=lift*lift*(3-2*lift)*(1.25+.15*cos(angle))
            row.append((x,d,z))
        rings.append(row)
    obj=mesh('Lock%02d'%num,'Head',rings,[ash])
    fibre_uv(obj,10,num,shade)

for i,(a,b,y,w,shade,bend) in enumerate([
    (-52,-56,99,15,1,2),(-37,-40,91,14,2,2),(-22,-27,87,13,3,-2),
    (-10,-1,91.5,14,2,-5),(7,1,92,13,1,1),(23,9,89,12,3,5),
    (35,26,84,12,2,5),(47,51,91,13,2,-2)]):
    lock(i,a,b,y,w,shade,0,bend)
for s in (-1,1):
    for i,(a,b,y,w) in enumerate([(57,49,116,11),(66,60,118,11),(77,74,117,13),
            (91,88,120,12),(105,111,117,14),(120,128,119,15),
            (137,145,116,14),(154,164,119,15),(173,181,117,14)]):
        lock(20+s*(i+1),s*a,s*b,y,w,[1,2,1,2,2,1,2,1,2][i],0,s*4)
    for i,a in enumerate([64,83,101,117,133,150,166]):
        lock(50+s*(i+1),s*a,s*(a+(-10 if a<100 else 12)),[114,120,114,117,115,119,116][i],9,2+i%2,1,s*3)
    lock(130+s,69*s,67*s,121,13,1,0,-2*s)
    for i,a in enumerate([71,82,96,110,124,140,157,171]):
        lock(100+s*(i+1),s*a,s*(a+(-6 if a<100 else 7)),
             [118,116,117,114,118,115,119,117][i],5,2+i%2,1,s*2)
lock(70,-12,0,92,9,2,1,-2)
lock(74,2,-1,89,7,1,0,1)
lock(71,16,5,91.5,8,2,1,4)
lock(72,-37,-39,93,5,1,1,3)
lock(73,34,23,89,3,1,1,6)
lock(75,-25,-19,87,4,2,1,-4)
lock(76,-18,-9,88,7,2,0,-2)
lock(77,26,16,88.5,6,1,1,4)
lock(78,-29,-33,91,3,1,1,-4)
lock(79,-42,-28,89,2.7,1,1,-3)
lock(80,11,3,92.4,3,1,1,6)
lock(81,28,18,87.6,3,1,1,7)
lock(82,-18,-6,90,3,1,1,-6)

def create_rig_and_bind(parts):
    """构建简洁层级骨骼 PenguinRig + SOCKET_Katana / Chest / Glasses 挂点。"""
    arm_data = bpy.data.armatures.new("PenguinArmature")
    rig = bpy.data.objects.new("PenguinRig", arm_data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones
    b_root = eb.new("Root")
    b_root.head = Vector((0, 0, 0))
    b_root.tail = Vector((0, 0, 0.20))

    b_body = eb.new("Body")
    b_body.head = Vector((0, 0, 0.18))
    b_body.tail = Vector((0, 0, 0.88))
    b_body.parent = b_root
    b_body.use_connect = False

    b_head = eb.new("Head")
    b_head.head = Vector((0, -0.04, 1.10))
    b_head.tail = Vector((0, -0.04, 1.56))
    b_head.parent = b_body
    b_head.use_connect = False

    b_wing_l = eb.new("Wing_L")
    b_wing_l.head = Vector((0.165, 0, 1.00))
    b_wing_l.tail = Vector((0.46, 0.15, 0.44))
    b_wing_l.parent = b_body
    b_wing_l.use_connect = False

    b_wing_r = eb.new("Wing_R")
    b_wing_r.head = Vector((-0.165, 0, 1.00))
    b_wing_r.tail = Vector((-0.46, 0.15, 0.44))
    b_wing_r.parent = b_body
    b_wing_r.use_connect = False

    b_foot_l = eb.new("Foot_L")
    b_foot_l.head = Vector((0.17, 0, 0.12))
    b_foot_l.tail = Vector((0.17, 0, 0.22))
    b_foot_l.parent = b_body
    b_foot_l.use_connect = False

    b_foot_r = eb.new("Foot_R")
    b_foot_r.head = Vector((-0.17, 0, 0.12))
    b_foot_r.tail = Vector((-0.17, 0, 0.22))
    b_foot_r.parent = b_body
    b_foot_r.use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")

    # 统一使用 QUATERNION 避免万向锁
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"

    # 统一使用刚性 Vertex Group + Armature Modifier 绑定（100% 精确位置，彻底杜绝 glTF BONE parent 偏移 bug）
    for obj, bone_name in parts:
        obj.parent = rig
        obj.parent_type = "OBJECT"
        obj.matrix_parent_inverse = rig.matrix_world.inverted()
        vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
        all_idx = [v.index for v in obj.data.vertices]
        vg.add(all_idx, 1.0, "REPLACE")
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = rig

    # 挂点 Empty：使用 Child Of 约束? 不，glTF 导出 Empty 挂在骨骼上用无 inverse 的 bone parent 最稳
    # 直接放在骨骼 tail 对应的世界位置（用 location 偏移）
    def add_socket(name, bone_name, world_pos):
        emp = bpy.data.objects.new(name, None)
        emp.empty_display_type = "ARROWS"
        emp.empty_display_size = 0.14
        bpy.context.collection.objects.link(emp)
        bone = rig.data.bones[bone_name]
        emp.parent = rig
        emp.parent_type = "BONE"
        emp.parent_bone = bone_name
        # bone parent 的原点在 bone tail，将目标世界坐标转到 tail 局部空间
        tail_mat = rig.matrix_world @ bone.matrix_local @ type(bone.matrix_local).Translation((0, bone.length, 0))
        emp.matrix_parent_inverse.identity()
        emp.location = tail_mat.inverted() @ Vector(world_pos)
        return emp

    add_socket("SOCKET_Katana", "Wing_R", (-0.41, 0.09, 0.56))
    add_socket("SOCKET_Chest", "Body", (0.0, -0.31, 0.60))
    add_socket("SOCKET_Glasses", "Head", (0.0, -0.49, 1.47))
    return rig


def create_animations(rig):
    """制作 2 套无缝循环 30fps 动作：idle (61帧) 与 waddle (25帧)，推入 NLA Tracks。"""
    scene = bpy.context.scene
    scene.render.fps = 30
    rig.animation_data_create()

    def key_pose(frame, bone_name, loc=None, euler_deg=None):
        pb = rig.pose.bones[bone_name]
        if loc is not None:
            pb.location = Vector(loc)
            pb.keyframe_insert("location", frame=frame)
        if euler_deg is not None:
            q = Euler(tuple(math.radians(a) for a in euler_deg), "XYZ").to_quaternion()
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=frame)

    def reset_pose():
        for pb in rig.pose.bones:
            pb.location = Vector((0, 0, 0))
            pb.rotation_quaternion = Quaternion((1, 0, 0, 0))

    # --- 1) idle (1..61, 首尾帧严格一致) ---
    act_idle = bpy.data.actions.new("idle")
    act_idle.use_fake_user = True
    rig.animation_data.action = act_idle
    reset_pose()
    idle_frames = [
        (1,  (0, 0, 0.00),  (0, 0, 0),    (0, 0, 0),    (0, 0, 0),   (0, 0, 0)),
        (16, (0, 0, 0.025), (0, 4, 2),    (4, 0, 11),   (0, 0, 6),   (0, 0, -4)),
        (31, (0, 0, 0.00),  (0, 0, 0),    (-1, 0, -3),  (0, 0, 0),   (0, 0, 0)),
        (46, (0, 0, 0.025), (0, -4, -2),  (3, 0, -10),  (0, 0, 4),   (0, 0, -6)),
        (61, (0, 0, 0.00),  (0, 0, 0),    (0, 0, 0),    (0, 0, 0),   (0, 0, 0)),
    ]
    for f, b_loc, b_rot, h_rot, wl_rot, wr_rot in idle_frames:
        scene.frame_set(f)
        key_pose(f, "Body", loc=(0, b_loc[2]*.25, 0), euler_deg=b_rot)
        key_pose(f, "Head", euler_deg=h_rot)
        key_pose(f, "Wing_L", euler_deg=wl_rot)
        key_pose(f, "Wing_R", euler_deg=wr_rot)
        key_pose(f, "Foot_L", loc=(0, 0, 0), euler_deg=(0, 0, 0))
        key_pose(f, "Foot_R", loc=(0, 0, 0), euler_deg=(0, 0, 0))

    t_idle = rig.animation_data.nla_tracks.new()
    t_idle.name = "idle"
    t_idle.strips.new("idle", 1, act_idle)

    # --- 2) waddle (1..25, 首尾帧严格一致) ---
    act_wad = bpy.data.actions.new("waddle")
    act_wad.use_fake_user = True
    rig.animation_data.action = act_wad
    reset_pose()
    wad_frames = [
        # (frame, body_loc, body_rot, head_rot, wingL, wingR, footL_loc, footL_rot, footR_loc, footR_rot)
        (1,  (0, 0, 0.00),  (6,  12,  5),  (-4, -6,  3),  (0, 0, -8), (0, 0,  4), (0,  0.04,  0.09), (-22, 0, 0), (0, -0.04, 0.00), (14, 0, 0)),
        (7,  (0, 0, 0.055), (4,   0,  0),  (-3,  0,  0),  (0, 0, -3), (0, 0,  3), (0,  0.00,  0.00), (0,   0, 0), (0,  0.00, 0.00), (0,  0, 0)),
        (13, (0, 0, 0.00),  (6, -12, -5),  (-4,  6, -3),  (0, 0, -4), (0, 0,  8), (0, -0.04,  0.00), (14,  0, 0), (0,  0.04, 0.09), (-22, 0, 0)),
        (19, (0, 0, 0.055), (4,   0,  0),  (-3,  0,  0),  (0, 0, -3), (0, 0,  3), (0,  0.00,  0.00), (0,   0, 0), (0,  0.00, 0.00), (0,  0, 0)),
        (25, (0, 0, 0.00),  (6,  12,  5),  (-4, -6,  3),  (0, 0, -8), (0, 0,  4), (0,  0.04,  0.09), (-22, 0, 0), (0, -0.04, 0.00), (14, 0, 0)),
    ]
    for f, b_loc, b_rot, h_rot, wl, wr, fl_l, fl_r, fr_l, fr_r in wad_frames:
        scene.frame_set(f)
        key_pose(f, "Body", loc=(0, b_loc[2]*.25, 0), euler_deg=b_rot)
        key_pose(f, "Head", euler_deg=h_rot)
        key_pose(f, "Wing_L", euler_deg=wl)
        key_pose(f, "Wing_R", euler_deg=wr)
        key_pose(f, "Foot_L", loc=(0,fl_l[2],fl_l[1]), euler_deg=fl_r)
        key_pose(f, "Foot_R", loc=(0,fr_l[2],fr_l[1]), euler_deg=fr_r)

    t_wad = rig.animation_data.nla_tracks.new()
    t_wad.name = "waddle"
    t_wad.strips.new("waddle", 1, act_wad)

    # 清除当前活动 action，让 glTF Exporter 完整导出所有 NLA tracks
    rig.animation_data.action = None
    scene.frame_start = 1
    scene.frame_end = 61
    scene.frame_set(1)


# Batch contiguous rigid pieces by bone and material family before binding.
def combine(prefixes,name):
    group=[(o,b) for o,b in parts if o.name.startswith(prefixes)]
    bpy.ops.object.select_all(action='DESELECT')
    for o,b in group:
        o.select_set(True)
        parts.remove((o,b))
    root,bone=group[0]
    bpy.context.view_layer.objects.active=root
    bpy.ops.object.join()
    root.name=name
    parts.append((root,bone))
combine(('Lock','Crown'),'Bob')
# Blend strand-root normals into the crown to keep the parting soft.
bob=bpy.data.objects['Bob'].data
normals=[]
for vert in bob.vertices:
    x,d,z=vert.co
    y=227-100*z
    radial=Vector((x,(d+.02)*1.14,(z-1.38)*.71)).normalized()
    f=max(0,min(1,(y-60)/42))
    normals.append(radial.lerp(vert.normal,.04+.72*f*f*(3-2*f)).normalized())
bob.normals_split_custom_set_from_vertices(normals)
combine('PearlDrop','Earring')
for label in 'LR':
    combine(('Palm_'+label,'Toe_'+label),'Webbed_'+label)
rig=create_rig_and_bind(parts)
create_animations(rig)
for act in bpy.data.actions:
    act['loop']=True
for name,items in [('RIG_DEF',[rig]),('SOCKETS',[o for o in scene.objects if o.name.startswith('SOCKET_')])]:
    c=collection(name)
    for obj in items:
        scene.collection.objects.unlink(obj)
        c.objects.link(obj)
scene.frame_set(1)
rig.animation_data.nla_tracks['waddle'].mute=True
scene.frame_set(1)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_OUT))
rig.animation_data.nla_tracks['waddle'].mute=False
bpy.ops.object.select_all(action='DESELECT')
for o in scene.objects:
    if o.name not in refs.objects:
        o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(GLB_OUT),use_selection=True,
    export_format='GLB',export_animations=True,export_animation_mode='NLA_TRACKS',
    export_force_sampling=True,export_yup=True,export_materials='EXPORT')

