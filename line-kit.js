import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {worldFx} from './world.js'

const dark=0x0d1230,steel=0x4f5f94,white=0xf4ffff,deep=0x060a1e

export const LANE_X=[-1.56,-.52,.52,1.56]
export const LANE_COLORS=[0x2df6ff,0xb96eff,0xffca3a,0xff2864]

function createKitMaterial({nearFade=false,focusBoost=false}={}){
 return new T.ShaderMaterial({
  vertexColors:true,
  transparent:nearFade,
  depthWrite:true,
  uniforms:{
   uFogColor:worldFx.uFogColor,
   uPulse:worldFx.uPulse,
   uNearFade:{value:nearFade?1.0:0.0},
   uFocusBoost:{value:focusBoost?1.0:0.0}
  },
  vertexShader:`
   varying vec3 vColor;
   varying vec3 vWorldPos;
   varying vec3 vNormalW;
   void main(){
    vColor=color.rgb;
    vec4 wp=modelMatrix*vec4(position,1.0);
    vWorldPos=wp.xyz;
    vNormalW=normalize(mat3(modelMatrix)*normal);
    gl_Position=projectionMatrix*viewMatrix*wp;
   }
  `,
  fragmentShader:`
   uniform vec3 uFogColor;
   uniform float uPulse;
   uniform float uNearFade;
   uniform float uFocusBoost;
   varying vec3 vColor;
   varying vec3 vWorldPos;
   varying vec3 vNormalW;
   void main(){
    vec3 c=vColor;
    float luma=dot(c,vec3(0.299,0.587,0.114));
    float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
    float isGlow=clamp(smoothstep(0.28,0.68,sat)+smoothstep(0.65,0.9,luma),0.0,1.0);
    c+=vec3(0.015,0.042,0.088)*max(0.0,vNormalW.y)*(1.0-isGlow);
    if(uFocusBoost>0.5){
     float approach=smoothstep(-14.0,-3.2,vWorldPos.z)*(1.0-smoothstep(-0.8,0.2,vWorldPos.z));
     c*=(1.0+isGlow*(0.2+0.32*approach+0.16*uPulse));
    }
    float dist=distance(cameraPosition,vWorldPos);
    float fog=smoothstep(7.5,48.0,dist);
    c=mix(c,uFogColor,fog*(uFocusBoost>0.5?mix(0.55,0.12,isGlow):mix(0.72,0.28,isGlow)));
    float alpha=1.0;
    if(uNearFade>0.5){
     alpha=mix(0.1,1.0,smoothstep(-2.4,-6.4,vWorldPos.z));
    }
    gl_FragColor=vec4(c,alpha);
    #include <colorspace_fragment>
   }
  `
 })
}

export function kit(opts){
 const parts=[]
 function piece(geom,c,x,y,z,rz=0,rx=0){
  const g=geom.index?geom.toNonIndexed():geom
  if(g!==geom)geom.dispose()
  g.rotateX(rx).rotateZ(rz).translate(x,y,z)
  const a=g.attributes.position,n=g.attributes.normal,colors=[]
  const tint=new T.Color(c)
  for(let i=0;i<a.count;i++){
   const shade=.48+.52*Math.max(0,n.getZ(i),n.getY(i))
   colors.push(tint.r*shade,tint.g*shade,tint.b*shade)
  }
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  parts.push(g)
 }
 function bar(c,x,y,z,w,h,d,r=0){piece(new T.BoxGeometry(w,h,d),c,x,y,z,r)}
 function arc(c,x,y,z,r,w,offset,length,segments=28){
  piece(new T.TorusGeometry(r,w,5,segments,length),c,x,y,z,offset)
 }
 function oct(c,x,y,z,r,rz=0){
  piece(new T.OctahedronGeometry(r),c,x,y,z,rz)
 }
 function build(){
  const merged=mergeGeometries(parts)
  parts.forEach(p=>p.dispose())
  return new T.Mesh(merged,createKitMaterial(opts))
 }
 return {bar,arc,oct,build}
}

// D/F/J/K 四种高对比赛博目标（K 也可由 track.js 替换为强化鬼面）
export function hazard(key,c){
 const {bar,arc,oct,build}=kit({focusBoost:true})
 if(key==='D'){
  // D：青色菱切能量核心 + 横向双翼光刃
  bar(deep,0,.78,-.04,.84,.48,.22)
  oct(c,0,.78,.06,.34,Math.PI/4)
  oct(white,0,.78,.14,.17,Math.PI/4)
  for(const s of [-1,1]){
   bar(dark,s*.36,.78,0,.28,.16,.18)
   bar(c,s*.38,.78,.1,.32,.07,.04)
   bar(white,s*.36,.78,.125,.18,.025,.02)
  }
  bar(c,0,.05,0,.78,.06,.24)
 }else if(key==='F'){
  // F：紫色双斜刃十字棱柱核心
  bar(deep,0,.82,-.04,.74,.74,.2)
  bar(c,0,.82,.04,.64,.16,.14,Math.PI/4)
  bar(c,0,.82,.04,.64,.16,.14,-Math.PI/4)
  bar(white,0,.82,.11,.36,.07,.06,Math.PI/4)
  bar(white,0,.82,.11,.36,.07,.06,-Math.PI/4)
  arc(c,0,.82,.06,.36,.035,0,Math.PI*2,20)
  bar(c,0,.05,0,.78,.06,.24)
 }else if(key==='J'){
  // J：金色跃斩向上双折箭光核
  bar(deep,0,.86,-.04,.8,.68,.2)
  for(const s of [-1,1]){
   bar(c,s*.16,.76,.06,.42,.12,.14,-s*.68)
   bar(white,s*.16,.96,.1,.42,.1,.1,-s*.68)
   bar(steel,s*.38,.42,0,.08,.76,.14)
  }
  bar(c,0,.18,.06,.76,.09,.12)
  bar(white,0,.22,.12,.56,.03,.03)
 }else{
  // K：绯红居合靶环（备用/叠加）
  arc(deep,0,.86,-.03,.44,.11,0,Math.PI*2,24)
  arc(c,0,.86,.06,.4,.055,0,Math.PI*2,24)
  oct(white,0,.86,.1,.22,Math.PI/4)
  for(const s of [-1,1])bar(c,s*.38,.86,.08,.3,.08,.06,s*.24)
  bar(c,0,.05,0,.78,.06,.24)
 }
 return build()
}

function fourLaneDeckMaterial(){
 // 高可读性深黑半透明透视梯形赛道底板：与背后雨夜霓虹强烈拉开对比，10-12+ NPS 绝不糊成一片
 return new T.ShaderMaterial({
  transparent:true,
  depthWrite:false,
  uniforms:{
   uTime:worldFx.uTime,
   uFogColor:worldFx.uFogColor,
   uPulse:worldFx.uPulse
  },
  vertexShader:`
   varying vec3 vLocalPos;
   varying vec3 vWorldPos;
   void main(){
    vLocalPos=position;
    vec4 wp=modelMatrix*vec4(position,1.0);
    vWorldPos=wp.xyz;
    gl_Position=projectionMatrix*viewMatrix*wp;
   }
  `,
  fragmentShader:`
   uniform float uTime;
   uniform vec3 uFogColor;
   uniform float uPulse;
   varying vec3 vLocalPos;
   varying vec3 vWorldPos;

   void main(){
    float x=vLocalPos.x;
    float z=vLocalPos.y; // PlaneGeometry lies in local XY before rotation.
    float z4=fract(z*0.25)*4.0;

    float dist=distance(cameraPosition,vWorldPos);
    // 将 [-2.08, 2.08] 均分为 4 条赛道，每条宽 1.04m
    float lf=clamp((x+2.08)/1.04,0.0,3.999);
    float u=fract(lf)-0.5; // [-0.5, 0.5]

    // 压暗深黑靛透视底板，确保冷青光刃在亮霓虹反光背景里依然一眼清晰
    vec3 col=vec3(0.008,0.013,0.030);
    // 细亮冷青白分轨线（极简干净）
    float divLine=smoothstep(0.472,0.494,abs(u));
    vec3 railTint=mix(vec3(0.28,0.84,1.0),vec3(0.92,0.28,0.62),smoothstep(0.0,1.0,(x+2.08)/4.16));
    col+=railTint*divLine*(0.36+0.12*uPulse);

    // 极轻度 4m 节拍小节横线（不抢音符）
    float beatLine=1.0-smoothstep(0.010,0.032,min(z4,4.0-z4));
    col+=vec3(0.14,0.28,0.46)*beatLine*(0.13+0.08*uPulse);

    // 外缘左右霓虹边线（左冷青 / 右霓虹粉）
    float outerEdge=smoothstep(1.94,2.06,abs(x));
    vec3 sideTint=x<0.0?vec3(0.16,0.92,1.0):vec3(1.0,0.22,0.52);
    col+=sideTint*outerEdge*(0.46+0.20*uPulse);

    float fog=smoothstep(12.0,46.0,dist);
    col=mix(col,uFogColor,fog*0.52);
    float alpha=mix(0.93,0.80,fog);

    gl_FragColor=vec4(col,alpha);
    #include <colorspace_fragment>
   }
  `
 })
}

export function floorKit(){
 const group=new T.Group()
 const {bar,build}=kit()
 for(let j=-1;j<12;j++){
  const z=-j*4
  // 两侧低矮赛博护边
  for(const s of [-1,1]){
   const a=s*2.16
   bar(dark,a,.08,z,.14,.18,3.99)
   bar(steel,a,.175,z,.1,.02,3.88)
   bar(s<0?LANE_COLORS[0]:LANE_COLORS[3],a,.188,z,.05,.014,3.76)
   bar(white,a,.196,z,.08,.02,.28)
  }
 }
 group.add(build())

 // 4 轨共享深黑半透明透视底板（仅 1 次绘制）
 const deck=new T.Mesh(new T.PlaneGeometry(4.16,52),fourLaneDeckMaterial())
 deck.rotation.x=-Math.PI/2
 deck.position.set(0,.022,-20)
 deck.renderOrder=1
 group.add(deck)
 return group
}

export function gateway(color){
 const {bar,build}=kit({nearFade:true})
 for(const s of [-1,1]){
  bar(dark,s*2.42,1.95,0,.19,3.9,.29)
  bar(color,s*2.42,2.05,.156,.048,3.25,.03)
  bar(steel,s*2.1,3.86,0,1.02,.19,.3,s*-.72)
  bar(color,s*2.1,3.86,.16,.94,.052,.03,s*-.72)
  bar(dark,s*2.26,4.52,0,1.4,.14,.32,s*.12)
  bar(color,s*2.26,4.52,.17,1.4,.043,.02,s*.12)
  for(let j=0;j<3;j++){
   bar(dark,s*2.38,1+j*.31,0,.37,.21,.46)
   bar(color,s*2.38,1+j*.31,.239,.287,.066,.027)
  }
 }
 bar(dark,0,4.3,0,5.34,.24,.31)
 bar(color,0,4.175,.158,5.34,.038,.015)
 return build()
}
