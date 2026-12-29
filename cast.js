import {bindRig,weapon,hearts} from './combat.js'
import {Group,Box3,Vector3,AnimationMixer,PointLight} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const entry=(id,label,height,color,tempo,tilt,turn,yaw=0)=>({
 id,label,height,color,tempo,tilt,turn,yaw,material:'original',
 path:(import.meta.env.BASE_URL||'./')+(id==='minato-penguin'?'characters/minato-penguin.glb':'models/'+id+'.glb'),
 clip:id==='frog'?0:null
})
export const cast=[
 entry('minato-penguin','企鹅 · 冷面',2,0x71eaff,1,.045,.02),
 entry('thanos','灭霸 · 害羞',2,0xff80cc,.5,.14,.32),
 entry('rocket','浣熊 · 养生',1.65,0xffbe68,.5,.08,.07,-Math.PI/2),
 entry('frog','奶蛙 · 绅士',1.7,0xb7fff0,2/3,.09,.18),
 entry('matina','Matina · 战神',2,0xff405d,.5,.26,.08,0)
]
// Pitch, yaw, roll, lift, vertical scale. Beats drive ambience, while
// attacks, entrance and result use independent, interruptible local clocks.
export function pose(c,state,phase,high,quiet,age=phase){
 const a=phase*Math.PI*2*c.tempo, w=Math.sin(a), u=.5-.5*Math.cos(a)
 const ease=Math.min(1,Math.max(0,age*1.6))
 const arrive=Math.sin(Math.PI*ease)
 const win=high?1:.6
 let x=0,y=0,z=0,h=0,s=1
 switch(c.id){
 case 'minato-penguin':
   x=-.055+.014*w; s+=.012*u
   if(state==='select') y=.16*w-.32*arrive
   if(state==='intro'){y=.6*arrive;x+=.16*arrive}
   if(state==='chorus') {y=.13*w;z=.055*w}
   if(state==='miss') {x=.16;z=-.1}
   if(state==='result') {y=-.22*ease+.08*w;x=-.04*win;h=.015*u}
   break
 case 'thanos':
   if(state==='select'||state==='result') break
   y=.03*w; z=.015*w; x=.02+.01*u; s+=.008*w
   if(state==='intro'){s-=.1*arrive;x+=.14*arrive}
   if(state==='chorus'){s+=.02*w;z+=.025*w}
   if(state==='miss'){x=.2;s=.88;z=.08*w}
   break
 case 'rocket':
   x=.035; y=0
   if(state==='select'){y=-.08;z=0}
   if(state==='intro'){y=-.34*arrive;h=.05*arrive}
   if(state==='chorus'){y=.17*w;z=.045*w}
   if(state==='miss') z=.14
   if(state==='result'){y=-.28*ease+.06*w;x=.06*win;z=.03*w}
   break
 case 'frog':
   x=.023*u; y=.045*w; s+=.014*w
   if(state==='select') {x=.15*u;y=.24*w}
   if(state==='intro') x=.38*arrive
   if(state==='miss') {x=.32;z=.06}
   if(state==='chorus'){y=.19*w;x=.08*u}
   if(state==='result') {x=.24*win*Math.sin(Math.PI*Math.min(1,age*.75))+.04;y=.10*w}
   break
 case 'matina':
   if(state==='select'){y=-.36;break}
   if(state==='result'){y=-.26;break}
   x=.02*w; z=.018*w; s+=.008*w
   if(state==='intro'){x=.18*arrive;s-=.06*arrive}
   if(state==='chorus'){x=.07*w;z=.035*w;s+=.016*w}
   if(state==='miss'){x=-.16;z=.12}
 }
 const k=quiet?.12:1
 return [x*k,quiet?0:y,z*k,h*k,1+(s-1)*k]
}
const strength={'minato-penguin':.12,thanos:.24,rocket:.085,frog:.15,matina:.35}
function disposeModel(model){
 const mats=new Set(), geos=new Set(), texs=new Set()
 model.traverse(o=>{
   if(!o.isMesh)return
   if(o.geometry) geos.add(o.geometry)
   const list=Array.isArray(o.material)?o.material:[o.material]
   for(const m of list){
     if(!m)continue
     mats.add(m)
     for(const v of Object.values(m)){
       if(v && v.isTexture) texs.add(v)
     }
   }
 })
 for(const t of texs) t.dispose()
 for(const m of mats) m.dispose()
 for(const g of geos) g.dispose()
}
export function mountCast(parent,penguin,blade,grip,penguinMixer=null){
 const blush=hearts(parent)
 const picker=document.querySelector('#actor')
 const root=new Group(), light=new PointLight(0xffffff,0,4)
 light.position.set(.5,1.6,1.4)
 const sword=weapon(parent,blade,grip,root)
 parent.add(root,light)
 root.add(penguin)
 const cache=new Map()
 const lru=[] // Keep resident penguin + at most 2 extra loaded GLBs to avoid mobile GPU OOM
 function measure(model){
   model.updateMatrixWorld(true)
   const box=new Box3().setFromObject(model,true)
   let meshes=0,skin=0,textured=0
   model.traverse(o=>{if(o.isMesh){meshes++;if(o.isSkinnedMesh)skin++;if(o.material.map?.image)textured++}})
   return {size:box.getSize(new Vector3()).toArray(),floor:box.min.y,meshes,skin,textured}
 }
 cache.set(cast[0].id,{model:penguin,info:measure(penguin),mixer:penguinMixer,rig:bindRig(penguin,penguinMixer,false,cast[0].id)})
 let current=cast[0],elapsed=0,state='select',modeBefore='',kind='',age=1,side=1,lastPair=null,width=1
 function touchLru(id){
   if(id===cast[0].id)return
   const idx=lru.indexOf(id)
   if(idx>=0) lru.splice(idx,1)
   lru.push(id)
   while(lru.length>2){
     const evict=lru.shift()
     if(evict===current.id){lru.push(evict);break}
     const old=cache.get(evict)
     if(old){
       old.mixer?.stopAllAction?.()
       disposeModel(old.model)
       cache.delete(evict)
     }
   }
 }
 function reset(){
   elapsed=0;age=1;kind='';side=1;lastPair=null;width=1
   root.rotation.set(0,0,0)
   root.position.y=0
   root.scale.setScalar(1)
   sword.reset()
   blush(false,0)
   light.intensity=0
   cache.get(current.id)?.mixer?.setTime(0)
   cache.get(current.id)?.rig?.reset?.()
 }
 async function load(c){
   const {scene,animations}=await new GLTFLoader().loadAsync(c.path)
   const model=new Group()
   model.add(scene)
   scene.rotation.y+=c.yaw
   const box=new Box3().setFromObject(scene,true), center=box.getCenter(new Vector3())
   const size=box.getSize(new Vector3())
   const scale=Math.min(c.height/size.y,2.6/size.x)
   if(!Number.isFinite(scale)||scale<=0) throw Error('模型尺寸无效')
   model.scale.setScalar(scale)
   scene.position.sub(new Vector3(center.x,box.min.y,center.z))
   const info={...measure(model),clips:animations.map(a=>a.name),scale}
   if(!info.textured||Math.abs(info.floor)>.01) throw Error('贴图或接地校验失败')
   const mixer=new AnimationMixer(scene)
   const multiClip=(c.id==='matina'||c.id==='thanos')
   if(!multiClip){
     const clip=animations[c.clip] ?? animations.find(a=>/idle/i.test(a.name)) ?? animations[0]
     if(clip) mixer.clipAction(clip).play()
   }
   return {model,info,mixer,rig:bindRig(model,mixer,!info.skin,c.id,animations)}
 }
 const showSelection=c=>{
   picker.dataset.current=c.id
   for(const btn of picker.children)btn.setAttribute('aria-pressed',String(btn.dataset.actor===c.id))
   document.querySelector('#actor-name').textContent=c.label
 }
 for(const c of cast){
   const btn=document.createElement('button')
   btn.dataset.actor=c.id
   btn.setAttribute('aria-label',c.label)
   btn.style.setProperty('--tone','#'+c.color.toString(16).padStart(6,'0'))
   btn.innerHTML='<img alt="" src="'+(import.meta.env.BASE_URL||'./')+'portraits/'+c.id+'.webp">'
   btn.onclick=()=>choose(c)
   picker.append(btn)
 }
 showSelection(current)
 picker.disabled=false
 let switching=false
 async function choose(c){
   if(current===c||switching)return
   switching=true
   document.querySelector('#launch').disabled=true
   const watchBtn=document.querySelector('#watch')
   if(watchBtn) watchBtn.disabled=true
   picker.disabled=true
   document.querySelector('#actor-status').textContent='载入中…'
   try{
     if(!cache.has(c.id)) cache.set(c.id,await load(c))
     const stillBrowsing=document.body.classList.contains('browsing')
     if(stillBrowsing && !document.body.classList.contains('reduce-motion')){
       const canvas=document.querySelector('#stage canvas')
       await canvas.animate([{opacity:1},{opacity:.72}],{duration:95}).finished
       canvas.animate([{opacity:.72},{opacity:1}],{duration:220})
     }
     root.remove(cache.get(current.id).model)
     root.add(cache.get(c.id).model)
     current=c
     touchLru(c.id)
     showSelection(c)
     reset()
     light.color.setHex(c.color)
     document.querySelector('#actor-status').textContent=''
   }catch(e){
     showSelection(current)
     document.querySelector('#actor-status').textContent=e.message
   }finally{
     switching=false
     picker.disabled=false
     const busy=document.querySelector('#catalog').disabled
     document.querySelector('#launch').disabled=busy
     if(watchBtn) watchBtn.disabled=busy
   }
 }
 return {
   reset,
   selectById(id){ const target=cast.find(c=>c.id===id); if(target) return choose(target) },
   get id(){return current.id},
   get width(){return width},
   swing(moveKind='tap'){
     kind=moveKind
     side=sword.start(kind)
     age=0
   },
   react(grade,n){
     if(grade==='MISS'||grade==='BAD'){
       kind='miss';age=0
       return
     }
     if(n.chordCount===2){
       if(lastPair===n.at && (kind==='flick'||n.type!=='flick'))return
       lastPair=n.at
     }
     kind=n.type==='flick'?'flick':n.chordCount===2?'chord':'tap'
     side=sword.start(kind)
     age=0
   },
   draw(dt,mode,beat,hot,score,quiet,dim,lift=0,chop=0,entrance=1,bank=0,penguinSpeed=1){
     const item=cache.get(current.id)
     if(mode==='paused'||mode==='countdown')return
     if(mode!==modeBefore){
       if(mode!=='fight')reset()
       modeBefore=mode
     }
     elapsed+=dt
     age+=dt
     const playing=mode==='fight', miss=kind==='miss'
     const heavy=kind==='chord', air=kind==='flick'
     const span=miss?.34:heavy?.27:air?.28:.19
     const t=Math.min(1,age/span)
     state=mode==='end'?'result':!playing?'select':miss&&t<1?'miss':entrance<1&&!quiet?'intro':hot?'chorus':'idle'
     const [x,y,z,h,s]=pose(current,state,playing?beat:elapsed,score>=800000,quiet,state==='intro'?entrance/1.6:elapsed)
     const k=quiet?.12:1
     // Brief impact hold on the actor only. Never touch song, input or track time.
     const stop=heavy?.033:air?.018:0
     const cutAge=age-Math.min(stop,Math.max(0,age-.06))
     const punch=miss?0:k*(heavy?1.5:1)*Math.sin(Math.PI*Math.sqrt(Math.min(1,cutAge/span)))
     const id=current.id
     const wind=0
     const force=strength[id]*punch
     // Local jump accents layer over the shared ballistic root. Following
     // taps interrupt the cut, but cannot restart the flight clock.
     const jumpAccent=k*(lift-chop)
     const pitch=id==='matina'?-.10*jumpAccent:id==='rocket'?-.04*jumpAccent:
       id==='frog'?-.13*jumpAccent:id==='thanos'?.08*jumpAccent:-.08*jumpAccent
     const twist=id==='frog'?1.25:id==='rocket'?.65:.88
     const squash=s-(id==='thanos'?.04:.035)*punch+(id==='thanos'?.045:.04)*jumpAccent
     const follow=1-Math.exp(-dt*32)
     root.rotation.x+=(x+force+pitch-root.rotation.x)*follow
     root.rotation.y+=(y+side*force*twist-root.rotation.y)*follow
     root.rotation.z+=(z+side*.42*force-root.rotation.z)*follow
     const sy=root.scale.y+(squash-root.scale.y)*follow
     root.scale.set(1/Math.sqrt(sy),sy,1/Math.sqrt(sy))
     const cycle=(playing?beat:elapsed)*Math.PI*current.tempo
     // Update root matrix & floor contact BEFORE skeleton update so bone world matrices stay synced
     root.position.y=h+(item.rig.support?.(root,parent)??0)
     root.updateMatrix()
     item.rig.update(dt,{
       playing, state, phase:cycle, elapsed, quiet,
       cut:t, side, heavy, air, miss:miss&&t<1, missFade:1-t,
       lift, chop, bank, energy:punch, penguinSpeed
     })
     sword.draw(current,item.rig,kind,age,quiet,lift,chop,punch,playing)
     width=t<1&&heavy?1.7:t<1&&air?1.4:1
     blush(id==='thanos'&&!quiet&&!dim&&(!playing||hot||miss&&t<1),elapsed)
     light.intensity=dim?0:.22+(hot?.7:0)+punch*.65+(id==='matina'&&state==='result'?1.7:0)
   },
   handTarget(){
     const item=cache.get(current.id)
     const p=new Vector3()
     if(item?.rig?.socket){
       item.rig.socket.updateWorldMatrix(true,false)
       item.rig.socket.getWorldPosition(p)
       return p
     }
     if(item?.rig?.flex){
       root.updateMatrixWorld(true)
       return p.copy(item.rig.flex.palmPos).applyMatrix4(root.matrixWorld)
     }
     return parent.getWorldPosition(p)
   },
   info:()=>({id:current.id,state,action:age<.28?kind:'',width,ground:root.position.y,...cache.get(current.id).info})
 }
}
