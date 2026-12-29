import * as T from 'three'

// Profile colours also drive the two banks of instanced rail lights.
// Period in beats, with a slower pulse for Rocket and a waltz for Frog.
export const palettes={
 'minato-penguin':[0x29eaff,0x847cff,4],
 thanos:[0xff8ecf,0xc889ff,4],
 rocket:[0x8ce6ae,0xffb066,8],
 frog:[0x69efff,0xffedaa,3],
 matina:[0xff3854,0xff974c,2]
}
export function createRainStage(scene,actor){
 const uniforms={phase:{value:0},level:{value:0},leftTint:{value:new T.Color()},rightTint:{value:new T.Color()}}
 // Six soft-edged shafts in one draw. The inner edge stays beyond the rails.
 const xyz=[],uv=[]
 for(const side of [-1,1])for(let i=0;i<3;i++){
   for(const [u,v] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
     xyz.push(side*(2.35+u*(.55+v*1.15)+v*.22),v*6,-2-i*5.4)
     uv.push(u,v)
   }
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 const additive={transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms}
 const beams=new T.Mesh(geo,new T.ShaderMaterial({...additive,side:T.DoubleSide,forceSinglePass:true,
   vertexShader:`varying vec2 coord;varying vec2 bank;
    void main(){coord=uv;bank=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`uniform vec3 leftTint,rightTint; uniform float level,phase;
    varying vec2 coord,bank;
    void main(){
     float v=coord.y;
     float axis=coord.x-.5-.14*v*sin(phase+bank.y);
     float beam=exp(-axis*axis*36.)+.34*exp(-axis*axis*13.);
     float air=(1.-smoothstep(.2,1.,v))*smoothstep(0.,.07,v);
     vec3 tint=mix(leftTint,rightTint,step(0.,bank.x));
     gl_FragColor=vec4(tint,level*air*beam*(.11+.025*cos(phase+bank.y)));
    }`
 }))
 const sparks=new T.BufferGeometry(), seeds=[]
 for(let i=0;i<96;i++)seeds.push((i%2?1:-1)*(2.29+((i*37)%97)/95),i*.618%1,-1-(i*43%97)*.17)
 sparks.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
 const motes=new T.Points(sparks,new T.ShaderMaterial({...additive,
   vertexShader:`uniform float phase,level;uniform vec3 leftTint,rightTint;varying vec4 glow;
   void main(){
    vec3 p=position; float age=fract(p.y+phase*.15915494);
    p.y=.06+age*3.7;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(36./(-mv.z),1.,7.);
    glow=vec4(mix(leftTint,rightTint,step(0.,p.x)),level*sin(age*3.14159));
   }`,fragmentShader:`varying vec4 glow;void main(){
    gl_FragColor=glow*(1.-smoothstep(.04,.5,length(gl_PointCoord-.5)));}`
 }))
 motes.frustumCulled=false
 // Analytic contact shadow. No extra shadow-map pass or animated lights.
 const contact=new T.Mesh(new T.PlaneGeometry(1.9,1.15),new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  vertexShader:`varying vec2 v;void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 v;void main(){gl_FragColor=vec4(.004,.007,.025,.66*exp(-21.*dot(v,v)));}`
 }))
 contact.rotation.x=-Math.PI/2
 scene.add(beams,motes,contact)
 return (palette,phase,level,low,quiet,showTrack)=>{
   beams.visible=level>.001
   motes.visible=beams.visible&&!low&&!quiet
   uniforms.leftTint.value.setHex(palette[0])
   uniforms.rightTint.value.setHex(palette[1])
   uniforms.level.value=level
   uniforms.phase.value=quiet?0:phase
   contact.visible=!showTrack&&!low
   contact.position.set(actor.position.x,.012,actor.position.z)
   return {shafts:beams.visible?6:0,motes:motes.visible?96:0,contact:contact.visible}
 }
}
