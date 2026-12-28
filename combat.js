import {BufferGeometry,Float32BufferAttribute,Mesh,MeshBasicMaterial,DoubleSide,
  Vector3,Matrix4,Sprite,SpriteMaterial,CanvasTexture} from 'three'

// Sample the support surface once in normalized actor space. One lowest
// point per cell keeps foot contact cheap even on dense unrigged GLBs.
export function support(model) {
  model.updateMatrixWorld(true)
  const cells=new Map(), v=new Vector3()
  model.traverse(o=>{
    if (!o.isMesh) return
    const p=o.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld)
      if(v.y>.65) continue
      const key=Math.round(v.x*64)*1024+Math.round(v.z*64)
      const prev=cells.get(key)
      if(!prev || prev.y>v.y) cells.set(key,v.clone())
    }
  })
  const points=[...cells.values()], matrix=new Matrix4()
  return (root,parent)=>{
    // Include the runner's lean in the contact plane as well.
    parent.updateMatrix()
    root.position.y=0
    root.updateMatrix()
    const e=matrix.multiplyMatrices(parent.matrix,root.matrix).elements
    let min=Infinity
    for(const p of points) min=Math.min(min,e[1]*p.x+e[5]*p.y+e[9]*p.z)
    return Number.isFinite(min)?(-min+.002+(Math.abs(e[1])+Math.abs(e[9]))/64)/parent.matrix.elements[5]:0
  }
}

export function bindRig(model, mixer, rigid=false) {
  const find=pattern=>{
    let match
    model.traverse(o=>{ if(!match && pattern.test(o.name))match=o })
    return match
  }
  const hand=find(/SOCKET_Katana/i) ?? find(/RightHand$|RightHand_0|R-Hand_/i)
  const arm=find(/RightForeArm|R-Forearm_/i)
  // Penguin's separate mixer owns the head track. Apply a relative
  // nod there via the body pose without overwriting its native clip.
  const head=mixer && find(/^Head$|Head_0|:Head$|mixamorigHead/i)
  const armRest=arm?.quaternion.clone(),headRest=head?.quaternion.clone()
  const armInit=arm?.quaternion.clone(),headInit=head?.quaternion.clone()
  return {
    hand, support:rigid?support(model):null,
    reset(){
      if(arm){ armRest.copy(armInit); arm.quaternion.copy(armInit) }
      if(head){ headRest.copy(headInit); head.quaternion.copy(headInit) }
    },
    update(dt,cut,nod,wave){
      // Undo procedural offsets before sampling a clip, including unkeyed bones.
      if(arm) arm.quaternion.copy(armRest)
      if(head) head.quaternion.copy(headRest)
      mixer?.update(dt)
      if(arm) {
        armRest.copy(arm.quaternion)
        arm.rotateZ(wave+.36*cut)
        arm.rotateX(-.3*cut)
      }
      if(head) {
        headRest.copy(head.quaternion)
        head.rotateX(nod)
      }
    }
  }
}

// A flared blade with a hot cutting edge, expressed in the katana's
// grip-to-tip coordinates. Both forms share one socket and trail.
export function weapon(parent,blade,grip,root) {
  const tip=new Vector3(-1.85,.27,.56)
  const dir=tip.clone().sub(grip).normalize()
  const normal=new Vector3(-dir.y,dir.x,0).normalize()
  const geo=new BufferGeometry()
  const pos=[],colors=[]
  for(const [u,w,k] of [[.14,0,.5],[.28,.125,.9],[1.32,.092,.8],[1.56,0,1],
    [1.32,-.14,1],[.28,-.13,1],[.28,-.082,.3],[1.32,-.1,.45]]) {
    pos.push(...grip.clone().addScaledVector(dir,u).addScaledVector(normal,w).toArray())
    colors.push(k,k*k*.7,k*k)
  }
  geo.setAttribute('position',new Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new Float32BufferAttribute(colors,3))
  geo.setIndex([0,1,6,1,2,6,6,2,7,7,2,3,7,3,4,5,6,7,5,7,4,0,6,5])
  const broad=new Mesh(geo,new MeshBasicMaterial({vertexColors:true,side:DoubleSide}))
  blade.add(broad)
  const anchor=new Vector3(),offset=new Vector3()
  let angle=-.6,from=angle,to=angle,side=1
  function reset(){
    angle=from=to=-.6
    side=1
    broad.visible=false
    blade.quaternion.identity()
  }
  reset()
  return {
    reset,
    start(kind){
      from=angle
      side=kind==='tap'?-side:1
      to=kind==='chord'?.12:kind==='flick'?-2.28:side>0?-.12:-2.25
      return side
    },
    draw(c,hand,kind,age,quiet,lift,chop,energy){
      const heavy=kind==='chord', air=kind==='flick'
      const t=Math.min(1,age/(heavy?.072:.062))
      const hold=heavy?.035:air?.018:0
      const recover=Math.min(1,Math.max(0,(age-.08-hold)/.17))
      const rest=c.id==='frog'?-.95:c.id==='rocket'?-.38:-.6
      let goal=from+(to-from)*t*(2-t)
      if(heavy) goal-=1.56*Math.sin(t*Math.PI)
      if(kind==='tap' && side>0)goal-=.92*Math.sin(t*Math.PI)
      if(air) goal=-.55-1.72*lift+.32*chop
      goal+=(rest-goal)*recover*recover
      angle=quiet?rest:goal
      if(hand){
        hand.getWorldPosition(anchor)
        parent.worldToLocal(anchor)
      }else{
        // Unrigged meshes have no reliable wrist node. Keep the hilt
        // outside the torso, moving with the foot-anchored model.
        const shy=c.id==='thanos'
        anchor.set(shy?-.57:-.6,shy?.92:1.03,shy?.18:.22)
        anchor.y+=.08*energy
        anchor.z+=.16*energy
        anchor.applyMatrix4(root.matrix)
      }
      broad.visible=heavy && age<.21
      const size=(c.height*.4)*(broad.visible?1.14:1)
      blade.scale.setScalar(size)
      blade.rotation.set(.18,root.rotation.y-.26-.21*energy,angle,'YXZ')
      // Guard the tip against the floor, including low hand sockets.
      offset.copy(tip).sub(grip).applyQuaternion(blade.quaternion).multiplyScalar(size)
      if(anchor.y+offset.y<.055) blade.rotation.z-=Math.min(.65,(.055-anchor.y-offset.y)/size)
      blade.position.copy(anchor).sub(offset.copy(grip).applyQuaternion(blade.quaternion).multiplyScalar(size))
      blade.visible=true
    }
  }
}

export function hearts(root){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=64
  const g=canvas.getContext('2d')
  g.fillStyle='#ff81bb'
  g.beginPath()
  g.moveTo(32,59)
  g.bezierCurveTo(-32,17,21,-12,32,12)
  g.bezierCurveTo(43,-12,96,17,32,59)
  g.fill()
  const tex=new CanvasTexture(canvas)
  const sprites=[-1,1].map(()=>{
    const p=new Sprite(new SpriteMaterial({map:tex,transparent:true,depthWrite:false}))
    root.add(p)
    return p
  })
  return (active,time)=>{
    sprites.forEach((p,i)=>{
      p.visible=active
      if(!active)return
      const f=(time*1.32+.5*i)%1
      p.position.set((i?1:-1)*(.64+.12*f),1.65+.62*f,.16)
      p.scale.setScalar(.115+.08*f)
      p.material.opacity=Math.sin(Math.PI*f)
    })
  }
}
