"""Build a VRM 1.0 rigid-weight humanoid from the original armor faces in model.py."""
import json, struct
from mathutils import Vector, Matrix

def write_sample(rig,path):
    nodes=[]; joints={}; bind=[]; binary=bytearray(); views=[]; acc=[]
    def bone(name,parent,x,y,z):
        pos=Vector((x,y,z))
        i=len(nodes)
        joints[name]={'node':i}
        local=pos.copy()
        if parent:
            p=joints[parent]['node']
            nodes[p].setdefault('children',[]).append(i)
            local-=bind[p]
        nodes.append(dict(name=name,translation=list(local)))
        bind.append(pos)
    bone('hips',None,0,.97,0)
    bone('spine','hips',0,1.12,0)
    bone('chest','spine',0,1.34,0)
    bone('neck','chest',0,1.48,0)
    bone('head','neck',0,1.57,0)
    for s,i in [('right',-1),('left',1)]:
        bone(s+'UpperLeg','hips',i*.14,.96,0)
        bone(s+'LowerLeg',s+'UpperLeg',i*.26,.54,-i*.16+.06)
        bone(s+'Foot',s+'LowerLeg',i*.31,.14,-i*.16)
        bone(s+'UpperArm','chest',i*.265,1.425,0)
        bone(s+'LowerArm',s+'UpperArm',i*.57,1.425,.06)
        bone(s+'Hand',s+'LowerArm',i*.886,1.425,.27)
    def accessor(rows,kind,integer=False,bounds=False):
        start=len(binary)
        for row in rows:binary.extend(struct.pack('<'+('B' if integer else 'f')*len(row),*row))
        views.append(dict(buffer=0,byteOffset=start,byteLength=len(binary)-start))
        entry=dict(bufferView=len(views)-1,componentType=5121 if integer else 5126,count=len(rows),type=kind)
        if bounds:entry.update(min=list(map(min,zip(*rows))),max=list(map(max,zip(*rows))))
        acc.append(entry)
        return len(acc)-1
    ibm=accessor([[1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1] for x,y,z in bind],'MAT4')
    points=[];normals=[];colors=[];ids=[]
    for name,polygon,color in rig:
        idx=joints[name]['node']
        poly=list(map(Vector,polygon))
        if name.endswith(('Arm','Hand')):
            s='right' if name.startswith('right') else 'left'
            pivot=bind[joints[s+'UpperArm']['node']]
            unpose=Matrix.Rotation(-1.343 if s=='right' else 1.343,3,'Z')
            poly=[pivot+unpose@(p-pivot) for p in poly]
        normal=(poly[1]-poly[0]).cross(poly[2]-poly[0]).normalized()
        rgb=tuple((v/255)**2.2 for v in bytes.fromhex(color.strip('!')))
        for j in range(2,len(poly)):
            points.extend((poly[0],poly[j-1],poly[j]))
            normals.extend([normal]*3);colors.extend([rgb]*3);ids.extend([(idx,0,0,0)]*3)
    attrs=dict(POSITION=accessor(points,'VEC3',bounds=True),NORMAL=accessor(normals,'VEC3'),
               COLOR_0=accessor(colors,'VEC3'),JOINTS_0=accessor(ids,'VEC4',True),
               WEIGHTS_0=accessor([(1,0,0,0)]*len(points),'VEC4'))
    nodes.append(dict(mesh=0,skin=0,name='Armor'))
    meta=dict(name='Rain Rig',version='1.0',authors=['NEON RAIN project'],
              licenseUrl='https://vrm.dev/licenses/1.0/',avatarPermission='everyone',
              allowRedistribution=True,modification='allowModificationRedistribution',
              commercialUsage='personalNonProfit',creditNotation='required')
    data=dict(asset={'version':'2.0'},scene=0,scenes=[dict(nodes=[0,len(nodes)-1])],
              nodes=nodes,skins=[dict(joints=list(range(len(bind))),inverseBindMatrices=ibm,skeleton=0)],
              buffers=[dict(byteLength=len(binary))],bufferViews=views,accessors=acc,
              meshes=[dict(primitives=[dict(attributes=attrs,material=0)])],
              materials=[dict(pbrMetallicRoughness=dict(metallicFactor=0,roughnessFactor=.8))],
              extensionsUsed=['VRMC_vrm'],extensions={'VRMC_vrm':dict(specVersion='1.0',meta=meta,humanoid=dict(humanBones=joints))})
    raw=json.dumps(data,separators=(',',':')).encode()
    raw+=b' '*(-len(raw)%4)
    with open(path,'xb') as f:
        f.write(struct.pack('<4sIIII',b'glTF',2,28+len(raw)+len(binary),len(raw),0x4e4f534a))
        f.write(raw+struct.pack('<II',len(binary),0x004e4942)+binary)

