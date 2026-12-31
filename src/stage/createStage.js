// The 3D studio: light, camera, touch, taking apart. The products themselves are in ../products
import { stepsOf } from '../guide.js';
import { floorGrid } from './floorGrid.js';
import { bake } from './colourZones.js';
import * as T from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import{animateUsdz}from'./animateUsdz';
import{slimUsdz}from'./slimUsdz';

export function createStage(el){
const V=(x,y,z)=>new T.Vector3(x,y,z),ENV=1;
T.ColorManagement.legacyMode=false;T.ColorManagement.enabled=true;
const ren=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
ren.outputEncoding=T.sRGBEncoding;ren.toneMapping=T.ACESFilmicToneMapping;ren.toneMappingExposure=.88;
ren.shadowMap.enabled=true;ren.shadowMap.type=T.PCFShadowMap;
// Soft shadows: 10 taps on a turned spiral instead of a fixed grid
{const c=T.ShaderChunk,k='shadowmap_pars_fragment',a=c[k].indexOf('#if defined( SHADOWMAP_TYPE_PCF )'),b=c[k].indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
 c[k]=c[k].slice(0,a)+`#if defined( SHADOWMAP_TYPE_PCF )
 vec2 px=shadowRadius/shadowMapSize;float t0=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));shadow=0.;
 for(int i=0;i<10;i++){float q=float(i),r=sqrt((q+.5)/10.),h=q*2.39996+t0;shadow+=texture2DCompare(shadowMap,shadowCoord.xy+vec2(cos(h),sin(h))*r*px,shadowCoord.z);}shadow/=10.;
`+c[k].slice(b)}
const scene=new T.Scene(),cam=new T.PerspectiveCamera(30,1,.05,40);
// Photo studio: a big soft box above, a strip on the left, a weak fill on the right, a dark floor
{const e=new T.Scene();
 const wall=new T.Mesh(new T.SphereGeometry(20,48,24),new T.ShaderMaterial({side:1,vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 d;void main(){float y=normalize(d).y;gl_FragColor=vec4(mix(vec3(.30,.285,.27),vec3(.62,.62,.625),smoothstep(-.25,.7,y)),1.);}'}));e.add(wall);
 const p=(x,y,z,w,h,i,soft=.22)=>{const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.ShaderMaterial({side:2,transparent:true,uniforms:{i:{value:i},s:{value:soft}},vertexShader:'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform float i,s;varying vec2 u;void main(){vec2 q=smoothstep(vec2(0.),vec2(s),u)*smoothstep(vec2(0.),vec2(s),1.-u);gl_FragColor=vec4(vec3(i),q.x*q.y);}'}));m.position.set(x,y,z);m.lookAt(0,0,0);e.add(m)};
 p(-1,7,-1,7,5,4.6);p(-7,2.6,2,2.6,6,7);p(7,2.4,3,1.8,5,3.4);p(2,3,-8,7,2.4,2.6);p(3,1.6,8,1.2,3.4,2.2);
 const g=new T.PMREMGenerator(ren);scene.environment=g.fromScene(e,.012,.1,60).texture}
const KEY=new T.Vector3(-2.4,4.6,2.6),key=new T.DirectionalLight(0xfff3e4,1.28);key.position.copy(KEY);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.radius=10;key.shadow.bias=-.0003;key.shadow.normalBias=.015;
Object.assign(key.shadow.camera,{left:-3.4,right:3.4,top:3,bottom:-3,near:.5,far:12});scene.add(key,key.target);
// Light from the whole room. Low hemisphere fill preserves depth and texture contrast; back-rim defines edges.
const SKY=.85,sky=new T.DirectionalLight(0xf3f6ff,SKY/4),fill=new T.HemisphereLight(0xf3f6ff,0x9e958b,SKY*.16),rim=new T.DirectionalLight(0xf4f7ff,.42);rim.position.set(2.4,2.2,-3.2);sky.position.set(0,5,0);sky.castShadow=true;sky.shadow.mapSize.set(1024,1024);sky.shadow.radius=14;sky.shadow.bias=-.0006;sky.shadow.normalBias=.012;
Object.assign(sky.shadow.camera,{left:-3,right:3,top:3,bottom:-3,near:.3,far:12});scene.add(sky,sky.target,fill,rim);
const dark={value:new T.Vector2(.12,0)},floor=new T.Mesh(new T.PlaneGeometry(40,40),new T.ShadowMaterial({opacity:1,color:0x1a1512}));floor.rotation.x=-Math.PI/2;floor.position.y=.002;floor.receiveShadow=true;scene.add(floor);const squares=floorGrid();scene.add(squares);
floor.material.onBeforeCompile=c=>{c.uniforms.dark=dark;c.fragmentShader=c.fragmentShader.replace('void main','uniform vec2 dark;\n#define SH(n) (1.-getShadow(directionalShadowMap[n],directionalLightShadows[n].shadowMapSize,directionalLightShadows[n].shadowBias,directionalLightShadows[n].shadowRadius,vDirectionalShadowCoord[n]))\nvoid main').replace('( 1.0 - getShadowMask() )','dot(dark,vec2(SH(0),SH(1)))')};
// Smooth normals across small angles, keep real edges
const soft=(g,deg=42)=>{g=g.index?g.toNonIndexed():g;const p=g.attributes.position,n=p.count,c=Math.cos(deg*Math.PI/180),A=V(),B=V(),C=V(),F=[],U=[],H=new Map,out=new Float32Array(n*3);
 for(let i=0;i<n;i+=3){A.fromBufferAttribute(p,i);B.fromBufferAttribute(p,i+1).sub(A);C.fromBufferAttribute(p,i+2).sub(A);const f=B.clone().cross(C);F.push(f);U.push(f.clone().normalize());for(let k=0;k<3;k++){const q=Math.round(p.getX(i+k)*2e5)+'_'+Math.round(p.getY(i+k)*2e5)+'_'+Math.round(p.getZ(i+k)*2e5);(H.get(q)||H.set(q,[]).get(q)).push(i+k)}}
 for(const L of H.values())for(const i of L){const u=U[i/3|0];A.set(0,0,0);for(const j of L)if(U[j/3|0].dot(u)>c)A.add(F[j/3|0]);A.normalize();out.set([A.x,A.y,A.z],i*3)}g.setAttribute('normal',new T.BufferAttribute(out,3));return g};
const rbox=(w,h,d,r=.004)=>{const s=new T.Shape(),x=w/2-r,y=d/2-r;s.absarc(x,y,r,0,1.5708);s.absarc(-x,y,r,1.5708,3.1416);s.absarc(-x,-y,r,3.1416,4.7124);s.absarc(x,-y,r,4.7124,6.2832);const b=Math.min(.002,h/5,r*.9),g=new T.ExtrudeGeometry(s,{depth:h-2*b,bevelThickness:b,bevelSize:b,bevelOffset:-b,bevelSegments:r<.0045?1:2,curveSegments:r<.0045?2:r<.009?4:6});g.rotateX(-Math.PI/2);g.translate(0,-h/2+b,0);return soft(g)};

// Materials. Each part gets its own copy, so one part can stay solid while the rest turns to glass
const KIND={paint:{color:0xd8d8d6,roughness:.34,metalness:.1,clearcoat:.8,clearcoatRoughness:.16},black:{color:0x2b2c2e,roughness:.52},gloss:{color:0x1d1e21,roughness:.36,clearcoat:.55,clearcoatRoughness:.22},rubber:{color:0x252525,roughness:.82},steel:{color:0xb4b7ba,roughness:.34,metalness:1},chrome:{color:0xe2e4e6,roughness:.12,metalness:1},iron:{color:0x4a4b4e,roughness:.56,metalness:.75},grey:{color:0x5c6064,roughness:.5,metalness:.2},fabric:{color:0x303236,roughness:.95},glass:{color:0x9fb2ba,roughness:.06,transparent:true,opacity:.22},red:{color:0xb3140c,roughness:.3},amber:{color:0xe07a08,roughness:.3},brass:{color:0xb58a3c,roughness:.35,metalness:1},copper:{color:0xb06a3c,roughness:.35,metalness:1},white:{color:0xecebe6,roughness:.5},wood:{color:0x9a6b40,roughness:.6},lamp:{color:0xf4f2ea,roughness:.15,emissive:0xfff0cf,emissiveIntensity:0},hot:{color:0x2b2523,roughness:.6,emissive:0xff4a10,emissiveIntensity:0},flame:{color:0x2060ff,roughness:.5,emissive:0x3a7bff,emissiveIntensity:0,transparent:true,opacity:0},screen:{color:0x0a0d10,roughness:.1,emissive:0x9fdcf0,emissiveIntensity:.15}};
// Surface of each material: [how fine, how strong, how uneven the shine]. Drawn by the graphics card, so it needs no picture files
const SKIN={paint:[260,.02,.05],black:[1500,.13,.2],gloss:[420,.03,.06],rubber:[600,.16,.25],steel:[700,.03,.35],chrome:[90,.004,.12],iron:[380,.2,.35],grey:[1300,.1,.2],fabric:[1100,.42,.1],red:[900,.04,.1],copper:[900,.05,.2],brass:[700,.04,.3]};
const skin=(m,k)=>{const q=SKIN[k];if(!q)return;m.onBeforeCompile=c=>{c.vertexShader=c.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>','#include <begin_vertex>\nvO=position;');
 c.fragmentShader=c.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 vO;float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
 .replace('#include <roughnessmap_fragment>',`float wear=n3(vO*9.)*.6+n3(vO*31.)*.4;float roughnessFactor=clamp(roughness*(1.+${q[2].toFixed(3)}*(wear*2.-1.)),.05,1.);`)
 .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
{vec3 q=vO*${q[0].toFixed(1)};float w=1.-smoothstep(.35,1.1,max(max(fwidth(q.x),fwidth(q.y)),fwidth(q.z)));if(w>0.){float n0=n3(q);vec3 g=vec3(n3(q+vec3(.4,0,0)),n3(q+vec3(0,.4,0)),n3(q+vec3(0,0,.4)))-n0;normal=normalize(normal-w*${(q[1]*2.5).toFixed(4)}*g);}}`)};m.customProgramCacheKey=()=>'skin-'+k};
const rad=Math.PI/180;
// Closed outline with rounded corners. Points are [x,y] or [x,y,radius]
const outline=(pts,r=.01,s=new T.Shape())=>{const n=pts.length;pts.forEach((p,i)=>{const a=pts[(i+n-1)%n],b=pts[(i+1)%n],q=p[2]??r,A=Math.hypot(a[0]-p[0],a[1]-p[1]),B=Math.hypot(b[0]-p[0],b[1]-p[1]),k=Math.min(q,A/2.01,B/2.01),x1=p[0]+(a[0]-p[0])/A*k,y1=p[1]+(a[1]-p[1])/A*k,x2=p[0]+(b[0]-p[0])/B*k,y2=p[1]+(b[1]-p[1])/B*k;i?s.lineTo(x1,y1):s.moveTo(x1,y1);if(k>1e-5)s.quadraticCurveTo(p[0],p[1],x2,y2)});s.closePath();return s};
const E=new T.Euler,Q=new T.Quaternion,ONE=V(1,1,1);
// A node collects shapes, then becomes one mesh for each material
class Node{constructor(part,x=0,y=0,z=0){this.part=part;this.g=new T.Group;this.g.position.set(x,y,z);this.home=V(x,y,z);this.L={};this.kids={};this.raw=[]}
 attach(obj){this.raw.push(obj);return this}
 add(m,geo,x=0,y=0,z=0,o={}){if(geo.index)geo=geo.toNonIndexed();geo.applyMatrix4(new T.Matrix4().compose(V(x,y,z),Q.setFromEuler(E.set(o.rx||0,o.ry||0,o.rz||0)),ONE));(this.L[m]=this.L[m]||[]).push(geo);return this}
 box(m,w,h,d,x,y,z,o={}){return this.add(m,rbox(w,h,d,Math.min(o.r??.006,w/2.1,d/2.1)),x,y,z,o)}
 // axis: which way the round part points
 cyl(m,r,h,x,y,z,o={}){const a=o.axis;return this.add(m,new T.CylinderGeometry(o.r2??r,r,h,o.seg||28),x,y,z,{rz:a=='x'?-Math.PI/2:o.rz,rx:a=='z'?Math.PI/2:o.rx,ry:o.ry})}
 lathe(m,p,x,y,z,o={}){const a=o.axis;return this.add(m,new T.LatheGeometry(p.map(q=>new T.Vector2(...q)),o.seg||48),x,y,z,{rz:a=='x'?-Math.PI/2:0,rx:a=='z'?Math.PI/2:0})}
 ring(m,R,r,x,y,z,o={}){return this.add(m,new T.TorusGeometry(R,r,o.rs||12,o.seg||56,o.arc||Math.PI*2),x,y,z,{ry:o.axis=='x'?Math.PI/2:0,rx:o.axis=='y'?Math.PI/2:0,rz:o.rz||0})}
 ball(m,r,x,y,z){return this.add(m,new T.SphereGeometry(r,24,16),x,y,z)}
 tube(m,p,r,o={}){return this.add(m,new T.TubeGeometry(new T.CatmullRomCurve3(p.map(q=>V(...q)),!!o.loop,'catmullrom',o.t??.3),o.seg||Math.max(16,p.length*10),r,o.rs||12,!!o.loop))}
 rod(m,a,b,r,r2){const A=V(...a),B=V(...b),d=B.clone().sub(A),g=new T.CylinderGeometry(r2??r,r,d.length(),20);g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0,1,0),d.clone().normalize()));const c=A.addScaledVector(d,.5);return this.add(m,g,c.x,c.y,c.z)}
 // Flat outline with thickness, centred on z. o.turn: outline x runs along world z. o.flat: outline lies on the floor
 plate(m,pts,d,x=0,y=0,z=0,o={}){const s=outline(pts,o.r);for(const h of o.holes||[])s.holes.push(h.length==3&&!Array.isArray(h[0])?new T.Path().absarc(h[0],h[1],h[2],0,6.2832,true):outline(h,o.hr??.01,new T.Path()));const b=Math.min(o.b??.003,d/3),g=new T.ExtrudeGeometry(s,{depth:d-2*b,bevelThickness:b,bevelSize:b,bevelOffset:-b,bevelSegments:b>.008?5:2,curveSegments:o.cs||(b>.02?18:12)});g.translate(0,0,-d/2+b);return this.add(m,soft(g,34),x,y,z,o.turn?{ry:-Math.PI/2}:o.flat?{rx:Math.PI/2}:o)}
 sub(name,x=0,y=0,z=0){const n=new Node(this.part,x,y,z);this.kids[name]=n;this.g.add(n.g);return n}
 done(){for(const m in this.L){const G=this.L[m],n=G.reduce((a,g)=>a+g.attributes.position.count,0),p=new Float32Array(n*3),q=new Float32Array(n*3);let i=0;for(const g of G){p.set(g.attributes.position.array,i);q.set(g.attributes.normal.array,i);i+=g.attributes.position.count*3;g.dispose()}
   const g=new T.BufferGeometry;g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('normal',new T.BufferAttribute(q,3));const o=new T.Mesh(g,this.part.mat(m));o.castShadow=!KIND[m].transparent;o.receiveShadow=true;o.userData.part=this.part;this.g.add(o)}
  for(const obj of this.raw){let idx=0;obj.updateMatrixWorld(true);obj.traverse(m=>{if(!m.isMesh)return;const fixMat=(src)=>{const mat=src?src.clone():new T.MeshStandardMaterial({color:0xd8d8d6,roughness:.45,metalness:.1});if(!mat.emissive)mat.emissive=new T.Color(0);const label=((mat.name||'')+' '+(m.name||'')).toLowerCase(),textured=!!(mat.map||mat.specularColorMap);
   if(mat.map)mat.map.anisotropy=Math.min(8,ren.capabilities.getMaxAnisotropy());
   if(mat.aoMap&&m.geometry?.attributes?.uv&&!m.geometry.attributes.uv2)m.geometry.setAttribute('uv2',m.geometry.attributes.uv);
   // Opacity set in the model file wins over our guesses. Glass is often textured, so a glass material name counts even with a map
   const authored=mat.transparent&&mat.opacity<1?mat.opacity:null,namedGlass=/(^|[^a-z])(glass|windshield|windscreen|visor)([^a-z]|$)/i.test(mat.name||'');
   if(mat.transmission>0){mat.transparent=true;mat.opacity=authored??Math.max(.2,Math.min(.38,1-mat.transmission*.72));mat.transmission=0;mat.roughness=Math.max(.06,mat.roughness);mat.clearcoat=1;mat.depthWrite=false}
   if(/mirror/.test(label)){mat.color.setHex(0xd8dce0);mat.metalness=1;mat.roughness=.04;mat.transparent=false;mat.opacity=1;mat.envMapIntensity=1.8}
   else if(/display|screen|dash|speedo|meter/.test(label)&&!textured){mat.color.setHex(0x10151b);mat.roughness=.08;mat.metalness=.15;mat.clearcoat=1;mat.transparent=true;mat.opacity=.68;mat.depthWrite=false}
   else if(/oil|fluid|reservoir|brake_cup/.test(label)&&!textured){mat.color.setHex(0xf2ece0);mat.transparent=true;mat.opacity=.32;mat.roughness=.24;mat.depthWrite=false}
   else if(namedGlass||/glass|lens|indicator|blinker|windshield|visor/.test(label)&&!textured){mat.transparent=true;mat.opacity=authored??Math.min(mat.opacity??1,.26);mat.roughness=.08;mat.clearcoat=1;mat.depthWrite=false}
   mat.envMapIntensity=Math.min(1.8,Math.max(mat.envMapIntensity??1,1.15));mat.needsUpdate=true;mat.userData={o:mat.opacity??1,t:!!mat.transparent,ei:mat.emissiveIntensity||0,em:mat.emissive.clone(),col:mat.color.clone()};this.part.mats['raw_'+(idx++)]=mat;return mat};
   m.material=Array.isArray(m.material)?m.material.map(fixMat):fixMat(m.material);const firstMat=Array.isArray(m.material)?m.material[0]:m.material;m.castShadow=!firstMat.transparent;m.receiveShadow=true;m.userData.part=this.part});this.g.add(obj)}
  for(const k in this.kids)this.kids[k].done()}}
class Part{constructor(id,def){this.id=id;this.def=def;this.mats={};this.root=new Node(this);this.e=V(...(def.e||[0,0,0]))}
 mat(k){if(!this.mats[k]){const m=new T.MeshPhysicalMaterial(KIND[k]);m.envMapIntensity=k=='paint'?.72:ENV;skin(m,k);m.userData={o:KIND[k].opacity??1,t:!!KIND[k].transparent,ei:KIND[k].emissiveIntensity||0,em:m.emissive.clone()};this.mats[k]=m}return this.mats[k]}}
const holder=new T.Group,ruler=new T.Group;scene.add(holder,ruler);
let W=0,Hh=0,dirty=true,now=null,parts=[],sel=new Set,clock=0,framing=false,asmStep=-1,asmT=0,order=[],when=new Map,aside;const made={};
const cur={v:[0,.5,0,4,.6,.3],az:0,el:0,zoom:1.15,ex:0,gh:0,wk:0,pad:[0,0,0,0]},goal={v:[0,.5,0,4,.6,.3],az:0,el:0,zoom:1,ex:0,gh:0,wk:0,pad:[0,0,0,0]},red=new T.Color(0xe8400a);
function make(p){if(made[p.id])return made[p.id];const g=new T.Group,map={};for(const d of p.parts)map[d.id]=new Part(d.id,d);p.build(id=>map[id].root,{rad,V,T,outline});for(const id in map){map[id].root.done();g.add(map[id].root.g)}g.scale.setScalar(p.scale||1);if(p.imported){g.updateMatrixWorld(true);const b=new T.Box3;g.traverse(m=>{if(!m.isMesh)return;const fm=Array.isArray(m.material)?m.material[0]:m.material;if(fm?.transparent)return;if(!m.isSkinnedMesh)return b.expandByObject(m,true);
 // A skinned mesh is drawn where its bones put it
 m.skeleton.update();const v=new T.Vector3();for(let i=0;i<m.geometry.attributes.position.count;i++){v.fromBufferAttribute(m.geometry.attributes.position,i);m.boneTransform(i,v);b.expandByPoint(v.applyMatrix4(m.matrixWorld))}});if(b.isEmpty())b.setFromObject(g,true);if(Number.isFinite(b.min.y))g.position.y=-b.min.y}return made[p.id]={g,map,p}}
function open(p,first){const m=make(p);if(now!=m){fade();if(now)holder.remove(now.g);holder.add(m.g);now=m;parts=Object.values(m.map);clock=0;goal.wk=0}asmStep=-1;asmT=0;order=stepsOf(m.p);when=moves(order);aside=beside(m.p);clearRuler();rulerMid=rulerPx=rulerBox=null;color(p.colours[p.colour]);sel=new Set;frameUp();if(first)snap();posed='';dirty=true}
// The steps at which each piece moves: the first brings it in, later ones carry its group along
function moves(steps){const out=new Map;steps.forEach((s,i)=>{for(const id of[...s.parts,...s.move||[]]){if(!out.has(id))out.set(id,[]);out.get(id).push({i,aside:!!s.aside})}});return out}
// Where a group is put together before it is fitted: a model's width to one side
const ZERO=V(),beside=p=>V((p.size?.x||1)*1.05/(p.scale||1),0,0);
// Work done beside the model is out of the usual view, so the camera goes to it
function followAside(step){const s=order[step],fromAside=(s.move||[]).some(id=>(when.get(id)||[]).filter(e=>e.i<step).pop()?.aside);if(!s.aside&&!fromAside)return;
 const box=new T.Box3,one=new T.Box3;for(const t of[0,1]){asmT=t;pose();now.g.updateMatrixWorld(true);for(const q of parts)if(q.root.g.visible&&(sel.has(q.id)||(s.aside&&q.root.g.position.equals(aside))))box.union(one.setFromObject(q.root.g))}
 asmT=0;pose();if(box.isEmpty())return;const v=now.p.view,c=box.getCenter(V()),r=box.getBoundingSphere(new T.Sphere).radius;goal.v=[c.x,c.y,c.z,Math.min(v.d*1.25,Math.max(v.d*.45,r*4)),v.az,v.el]}
function color(c){if(now){for(const q of parts)if(q.mats.paint)q.mats.paint.color.set(c)}dirty=true}
function pose(){if(asmStep>=0){for(let i=0;i<parts.length;i++){const q=parts[i],ev=when.get(q.id)||[],at=ev.findLastIndex?ev.findLastIndex(e=>e.i<=asmStep):ev.map(e=>e.i<=asmStep).lastIndexOf(true);if(ev.length&&at<0){q.root.g.visible=false;continue}q.root.g.visible=true;if(at<0)q.root.g.position.set(0,0,0);else{const to=ev[at].aside?aside:ZERO;if(ev[at].i<asmStep)q.root.g.position.copy(to);else{const ease=1-Math.pow(1-asmT,3),from=at?(ev[at-1].aside?aside:ZERO):V().copy(q.e.lengthSq()>.0001?q.e:V(0,.35,0)).add(to);q.root.g.position.copy(from).lerp(to,ease)}}for(const m of Object.values(q.mats)){const u=m.userData;if(m.transparent!=u.t){m.transparent=u.t;m.needsUpdate=true}m.depthWrite=!u.t;m.opacity=u.o;m.emissive.copy(u.em);m.emissiveIntensity=u.ei}}return}
 const k=cur.ex;for(const q of parts){q.root.g.visible=true;q.root.g.position.copy(q.e).multiplyScalar(k)}now.p.work?.(cur.wk,clock,(id,n)=>{let o=now.map[id].root;for(const x of(n||'').split('.').filter(Boolean))o=o.kids[x];return o},(id,m,v)=>{const q=now.map[id].mats[m];if(q)q.userData.glow=v});
 const glassy=now.p.glass||[];for(const q of parts){const on=sel.has(q.id),fade=on||!sel.size?0:.87*cur.gh,g=Math.max(fade,glassy.includes(q.id)?.8*cur.wk*(1-cur.gh):0);for(const m of Object.values(q.mats)){const u=m.userData,op=(u.lit&&u.glow>0?Math.max(u.o,u.lit):u.o)*(1-g)+(u.o==0?(u.glow||0)*.75*(1-g):0),tr=u.t||g>.005;if(m.transparent!=tr){m.transparent=tr;m.needsUpdate=true}m.depthWrite=!tr;m.opacity=op;if(on&&sel.size>1){m.emissive.copy(red);m.emissiveIntensity=.25*cur.gh}else{if(u.glow>0&&u.glowHex!==undefined){m.emissive.setHex(u.glowHex);if(u.col)m.color.setHex(u.glowHex)}else{m.emissive.copy(u.em);if(u.col)m.color.copy(u.col)}m.emissiveIntensity=(u.ei+(u.glow||0))*(1-g)}}}}
let posed='';key.shadow.autoUpdate=sky.shadow.autoUpdate=false;
const fitted=()=>{const[pt,pr,pb,pl]=cur.pad,fw=Math.max(80,W-pl-pr),fh=Math.max(80,Hh-pt-pb);return Math.max(Hh/fh,1.12*Hh/fw)};
function draw(){const t=[cur.ex,cur.wk,clock,now.p.id].join();if(t!=posed)key.shadow.needsUpdate=sky.shadow.needsUpdate=true;posed=t;const[pt,pr,pb,pl]=cur.pad,[x,y,z,d,az,e]=cur.v,A=az+cur.az,El=Math.max(-.12,Math.min(1.45,e+cur.el)),D=d*fitted()*cur.zoom;
 cam.setViewOffset(W,Hh,(pr-pl)/2,(pb-pt)/2,W,Hh);cam.position.set(x+Math.sin(A)*Math.cos(El)*D,Math.max(.03,y+Math.sin(El)*D),z+Math.cos(A)*Math.cos(El)*D);cam.lookAt(x,y,z);cam.updateMatrixWorld();layRuler();placeLabels();ren.render(scene,cam)}
// When nothing moves, many pictures are averaged. Each one uses a slightly different light and camera position,
// so shadows, corners and edges become as soft as in a real photo. It costs nothing once it is done.
const DONE=matchMedia('(pointer:coarse)').matches?64:96,SHOWN=20,still={n:0,t:0,wait:0,max:ren.extensions.has('EXT_color_buffer_half_float')||ren.extensions.has('EXT_color_buffer_float')?DONE:0};let one,sum,mix,out;const quad=new T.Mesh(new T.PlaneGeometry(2,2)),qs=new T.Scene(),qc=new T.OrthographicCamera(-1,1,1,-1,0,1);quad.frustumCulled=false;qs.add(quad);
const hal=(i,b)=>{let f=1,r=0;while(i){f/=b;r+=f*(i%b);i=i/b|0}return r};
function setup(){const o={type:T.HalfFloatType,minFilter:T.NearestFilter,magFilter:T.NearestFilter},vs='varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';one=new T.WebGLRenderTarget(1,1,{...o,stencilBuffer:true});sum=new T.WebGLRenderTarget(1,1,{...o,depthBuffer:false});
 mix=new T.ShaderMaterial({uniforms:{t:{value:one.texture},k:{value:1}},vertexShader:vs,fragmentShader:'uniform sampler2D t;uniform float k;varying vec2 u;void main(){gl_FragColor=min(texture2D(t,u),vec4(12.))*k;}',blending:T.CustomBlending,blendEquation:T.AddEquation,blendSrc:T.OneFactor,blendDst:T.OneFactor,blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneFactor,depthTest:false,depthWrite:false,toneMapped:false});
 out=new T.ShaderMaterial({uniforms:{t:{value:sum.texture},k:{value:1}},vertexShader:vs,fragmentShader:'uniform sampler2D t;uniform float k;varying vec2 u;void main(){vec4 c=texture2D(t,u)*k;gl_FragColor=vec4(c.rgb/max(c.a,.0001),c.a);\n#include <tonemapping_fragment>\n#include <encodings_fragment>\ngl_FragColor.rgb*=c.a;}',blending:T.NoBlending,depthTest:false,depthWrite:false})}
function sample(){if(!one)setup();const w=ren.domElement.width,h=ren.domElement.height,i=still.n+1;if(one.width!=w||one.height!=h){one.setSize(w,h);sum.setSize(w,h)}
 const pr=w/W,[pt,pR,pb,pl]=cur.pad;cam.setViewOffset(W,Hh,(pR-pl)/2+(hal(i,2)-.5)/pr,(pb-pt)/2+(hal(i,3)-.5)/pr,W,Hh);
 const a=hal(i,5)*6.2832,r=Math.sqrt(hal(i,7))*.75;key.position.set(KEY.x+Math.cos(a)*r*.87,KEY.y+Math.sin(a)*r*.4,KEY.z+Math.cos(a)*r*.45-Math.sin(a)*r*.4);
 const z=Math.sqrt(.16+.84*(i*.754877%1)),q=i*.569840%1*6.2832,c=Math.sqrt(1-z*z);sky.position.set(Math.cos(q)*c*5,z*5,Math.sin(q)*c*5);sky.intensity=SKY/2/z;fill.intensity=0;const kr=key.shadow.radius,sr=sky.shadow.radius;key.shadow.radius=4.5;sky.shadow.radius=14;dark.value.set(.10,.22);
 key.shadow.needsUpdate=sky.shadow.needsUpdate=true;posed='';ren.setRenderTarget(one);ren.setClearColor(0,0);ren.clear();ren.render(scene,cam);
 quad.material=mix;ren.setRenderTarget(sum);const ac=ren.autoClear;ren.autoClear=!still.n;ren.render(qs,qc);ren.autoClear=ac;ren.setRenderTarget(null);still.n=i;
 key.position.copy(KEY);sky.position.set(0,5,0);sky.intensity=SKY/4;fill.intensity=SKY*.16;key.shadow.radius=kr;sky.shadow.radius=sr;dark.value.set(.12,0);
 if(i>=Math.min(SHOWN,still.max)){if(i==Math.min(SHOWN,still.max))fade();out.uniforms.k.value=1/i;quad.material=out;ren.render(qs,qc)}}
function settle(dt){if(!W||still.n>=still.max||(still.wait+=dt)<.12)return;const t=performance.now();sample();
 // Slow phone: make fewer pictures
 still.t+=t-(still.last||t);still.last=t;if(still.n==12&&still.t/11>55)still.max=32}

function size(){W=el.clientWidth;Hh=el.clientHeight;if(!W)return;ren.setPixelRatio(Math.min(2,devicePixelRatio||1));ren.setSize(W,Hh,false);cam.aspect=W/Hh;cam.updateProjectionMatrix();dirty=true}
const stageRO=new ResizeObserver(size);stageRO.observe(el);
const canvas=ren.domElement;el.prepend(canvas);canvas.setAttribute('aria-label','3D view of the product. Drag to turn, pinch or scroll to zoom, tap a part to choose it.');canvas.setAttribute('role','img');
{const P=new Map;let gap=0,sx=0,sy=0,tap=false;const c=canvas;
 c.addEventListener('pointerdown',e=>{framing=false;P.set(e.pointerId,e);c.setPointerCapture(e.pointerId);gap=0;sx=e.clientX;sy=e.clientY;tap=P.size==1});
 c.addEventListener('pointermove',e=>{const o=P.get(e.pointerId);if(!o)return;if(Math.hypot(e.clientX-sx,e.clientY-sy)>6&&tap){tap=false;c.dispatchEvent(new Event('turned'))}if(P.size==1){goal.az-=(e.clientX-o.clientX)*.008;goal.el+=(e.clientY-o.clientY)*.006}P.set(e.pointerId,e);if(P.size==2){const[a,b]=[...P.values()],g=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);if(gap)zoom(gap/g);gap=g}dirty=true});
 for(const n of['pointerup','pointercancel'])c.addEventListener(n,e=>{if(tap&&n=='pointerup')c.dispatchEvent(new CustomEvent('tap',{detail:[e.offsetX,e.offsetY]}));tap=false;P.delete(e.pointerId);gap=0});
 c.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(e.deltaY*.001),e.offsetX,e.offsetY)},{passive:false})}
function zoom(k){goal.zoom=Math.max(.22,Math.min(1.8,goal.zoom*k));dirty=true}
const calm=matchMedia('(prefers-reduced-motion: reduce)');
// A copy of the last frame fades out over the new one, so jumps never cut hard
const ghost=document.createElement('canvas');ghost.className='ghost';ghost.setAttribute('aria-hidden','true');canvas.after(ghost);
function fade(){if(calm.matches||!W)return;ghost.width=canvas.width;ghost.height=canvas.height;ghost.getContext('2d').drawImage(canvas,0,0);ghost.animate([{opacity:1},{opacity:0}],{duration:420,easing:'ease-out',fill:'both'})}

function snap(){for(const k in goal)cur[k]=Array.isArray(goal[k])?[...goal[k]]:goal[k];dirty=true}
// Move in on the chosen parts, or back to the whole product, and keep the angle the person turned to
function frameUp(home){if(!now)return;const p=now.p,v=p.view;goal.zoom=1;framing=true;if(home){goal.az=goal.el=0;cur.az=Math.atan2(Math.sin(cur.az),Math.cos(cur.az))}if(!sel.size)goal.v=[...v.at,v.d*(goal.ex>.5?p.apart||1.3:1),v.az,v.el];else{const k=cur.ex,w=cur.wk;cur.ex=goal.ex;cur.wk=goal.wk;pose();now.g.updateMatrixWorld(true);const b=new T.Box3;for(const q of parts)if(sel.has(q.id))b.expandByObject(q.root.g);cur.ex=k;cur.wk=w;const c=b.getCenter(V()),r=b.getBoundingSphere(new T.Sphere).radius;goal.v=[...v.at,Math.min(v.d,Math.max(v.d*.72,r*5)),v.az,v.el];const dir=c.clone().sub(V(...v.at));if(Math.hypot(dir.x,dir.z)>.04){const targetAz=Math.atan2(dir.x,dir.z)-v.az;const dAz=((targetAz-cur.az+Math.PI)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)-Math.PI;goal.az=cur.az+dAz}const targetEl=dir.y>.15?.34:dir.y<-.15?.12:.22;goal.el=targetEl-v.el}
 dirty=true;if(calm.matches)snap()}
function choose(ids){sel=new Set(ids||[]);goal.gh=sel.size?1:0;frameUp()}
const ray=new T.Raycaster();function pick(x,y){ray.setFromCamera(new T.Vector2(x/W*2-1,1-y/Hh*2),cam);const h=ray.intersectObject(now.g,true).find(h=>h.object.material.opacity>.05&&!(now.p.glass||[]).includes(h.object.userData.part.id&&cur.wk>.5?h.object.userData.part.id:''));return h?h.object.userData.part.id:null}
function tick(dt){if(!now||!W)return;let mv=0;const kCam=1-Math.exp(-dt*2.2),kOrb=framing?kCam:1-Math.exp(-dt*6.5),step=(a,b,k,w=1)=>{mv+=Math.abs(b-a)*w;return a+(b-a)*k};
 cur.v=cur.v.map((x,i)=>step(x,goal.v[i],kCam));cur.pad=cur.pad.map((x,i)=>step(x,goal.pad[i],kOrb,.004));for(const q of['az','el']){cur[q]=step(cur[q],goal[q],kOrb);if(Math.abs(cur[q]-goal[q])<.0005)cur[q]=goal[q]}for(const q of['zoom','ex','gh','wk']){cur[q]=step(cur[q],goal[q],kCam);if(Math.abs(cur[q]-goal[q])<.0005)cur[q]=goal[q]}
 if(asmStep>=0&&asmT<1){asmT=Math.min(1,asmT+dt/1.35);dirty=true}
 if(goal.wk>0){clock+=dt;dirty=true}if(dirty||mv>.0004){pose();draw();dirty=mv>.0004;still.n=still.t=still.wait=still.last=0}else settle(dt)}
// Small pictures of each part, from the same models
function thumbs(p){const m=make(p),out={},s=new T.Scene;s.environment=scene.environment;s.add(new T.HemisphereLight(0xffffff,0xb8b0a6,.35));const l=new T.DirectionalLight(0xffffff,1.3);l.position.set(-2,4,3);s.add(l);const c=new T.PerspectiveCamera(25,1.25,.01,40),par=m.g.parent;
 const L=Object.values(m.map);for(const q of L){q.root.g.position.set(0,0,0);for(const x of Object.values(q.mats)){const u=x.userData;x.opacity=u.t&&u.o>0?Math.max(u.o,.35):u.o;x.transparent=u.t;x.needsUpdate=true;if(q.mats.paint)q.mats.paint.color.set(p.colours[p.colour])}}s.add(m.g);m.g.updateMatrixWorld(true);ren.setPixelRatio(1);ren.setSize(200,160,false);const sh=ren.shadowMap.enabled;ren.shadowMap.enabled=false;
 for(const id of L.map(q=>q.id)){const b=new T.Box3;for(const q of L){q.root.g.visible=q.id==id;if(q.root.g.visible)b.expandByObject(q.root.g)}const o=b.getCenter(V()),r=b.getBoundingSphere(new T.Sphere).radius,A=p.view.az,e=.35;c.position.set(o.x+Math.sin(A)*Math.cos(e)*r*4.5,o.y+Math.sin(e)*r*4.3,o.z+Math.cos(A)*Math.cos(e)*r*4.5);c.lookAt(o);ren.render(s,c);out[id]=canvas.toDataURL()}
 for(const q of L)q.root.g.visible=true;s.remove(m.g);if(par)par.add(m.g);ren.shadowMap.enabled=sh;posed='';size();return out}
function dispose(){stageRO.disconnect();canvas.remove();ghost.remove();ren.dispose();ren.forceContextLoss()}
function assemble(step){if(!now)return;if(step<0||step>=order.length){asmStep=-1;asmT=0;sel=new Set;goal.gh=0;frameUp(true);dirty=true;return}asmStep=step;asmT=0;goal.ex=0;goal.wk=0;goal.gh=0;sel=new Set([...order[step].parts,...order[step].move||[]]);frameUp(false);followAside(step);sel=new Set();dirty=true}
let sized=null;
function measure(){if(!now)return null;const key=[now.p.id,cur.wk>0].join();if(sized?.key===key)return sized.value;
 // The size is that of the whole product, whatever is hidden or apart on screen just now
 const shown=parts.map(q=>({g:q.root.g,on:q.root.g.visible,at:q.root.g.position.clone()}));for(const{g}of shown){g.visible=true;g.position.set(0,0,0)}
 now.g.updateMatrixWorld(true);const b=new T.Box3,one=new T.Box3;
 // Hidden pieces, and ones collapsed to a point, would push the lines away from the model
 now.g.traverseVisible(o=>{if(!o.isMesh||(o.material.userData?.o??1)<.02)return;one.setFromObject(o,true);if(!o.isSkinnedMesh&&one.getSize(V()).length()<.003)return;b.union(one)});
 for(const{g,on,at}of shown){g.visible=on;g.position.copy(at)}now.g.updateMatrixWorld(true);
 const s=b.getSize(V()),f=sizeFactor(now.p,Math.max(s.x,s.y,s.z)),value={x:Number((s.x*f).toFixed(2)),y:Number((s.y*f).toFixed(2)),z:Number((s.z*f).toFixed(2)),box:b};sized={key,value};return value}
let rulerMid=null,rulerPx=null,rulerBox=null,rulerSides='';
// The studio shows an imported model enlarged or shrunk to fit. This gives back the file's own size, when that
// is a believable one, so that Size and AR agree
function sizeFactor(p,longest){if(!p.imported||!p.normScale)return 1;const real=longest/p.normScale;return real>.15&&real<8?1/p.normScale:1}
// The product as plain files for a phone: at rest, put together, solid, standing on the floor in metres
async function exportModel(p){const m=make(p),L=Object.values(m.map),out=new T.Group;
 for(const q of L){q.root.g.visible=true;q.root.g.position.set(0,0,0)}
 const held=new Map(); // part -> its own group, so that the assembly can move it
 p.work?.(0,0,(id,n)=>{let o=m.map[id].root;for(const x of(n||'').split('.').filter(Boolean))o=o.kids[x];return o},()=>{});
 m.g.updateMatrixWorld(true);
 m.g.traverseVisible(o=>{if(!o.isMesh)return;const src=Array.isArray(o.material)?o.material[0]:o.material,mat=src.clone(),u=src.userData;mat.userData={};
  if(u.o!==undefined){mat.opacity=u.o||0;mat.transparent=u.t;mat.depthWrite=!u.t;if(u.em){mat.emissive.copy(u.em);mat.emissiveIntensity=u.ei}if(u.col)mat.color.copy(u.col)}
  if(mat.opacity<.02)return;
  // A piece collapsed to a point cannot be seen, and would move the phone viewer's turning point
  if(!o.isSkinnedMesh&&new T.Box3().setFromObject(o).getSize(V()).length()<.003)return;
  if(p.imported)bake(src,mat);
  let geo=o.geometry;
  // Skin and morphs are frozen in the shape they rest in
  if(o.isSkinnedMesh){o.skeleton.update();geo=geo.clone();const a=geo.attributes.position,v=new T.Vector3,pos=new Float32Array(a.count*3);for(let i=0;i<a.count;i++){v.fromBufferAttribute(a,i);o.boneTransform(i,v);v.toArray(pos,i*3)}geo.setAttribute('position',new T.BufferAttribute(pos,3));geo.deleteAttribute('skinIndex');geo.deleteAttribute('skinWeight');geo.computeVertexNormals()}
  else if(Object.keys(geo.morphAttributes).length){geo=geo.clone();geo.morphAttributes={}}
  if(!geo.attributes.normal){geo=geo.clone();geo.computeVertexNormals()}
  const copy=new T.Mesh(geo,mat);o.matrixWorld.decompose(copy.position,copy.quaternion,copy.scale);
  const part=o.userData.part;let group=held.get(part);if(!group){group=new T.Group;held.set(part,group);out.add(group)}group.add(copy)});
 posed='';dirty=true;
 if(!held.size)throw new Error('There is nothing to show for this product.');
 // Real size where the file gives a believable one, otherwise the size it has in the studio
 const box=new T.Box3().setFromObject(out),size=box.getSize(V()),longest=Math.max(size.x,size.y,size.z);
 const k=p.imported&&p.normScale?sizeFactor(p,longest):1/(p.scale||1)
 const c=box.getCenter(V()),root=new T.Group,inner=new T.Group;inner.position.set(-c.x,-box.min.y,-c.z);while(out.children.length)inner.add(out.children[0]);
 const{clip,steps}=assemblyClip(p,m.map,held);root.add(inner);root.scale.setScalar(k);const scene=new T.Scene;scene.add(root);scene.updateMatrixWorld(true);
 const glb=await new Promise((ok,no)=>new GLTFExporter().parse(scene,ok,no,{binary:true,maxTextureSize:2048,animations:clip?[clip]:[]}));
 let usdz=null;try{usdz=await new USDZExporter().parse(scene)}catch(e){console.warn('No iPhone file:',e)}
 if(usdz)try{usdz=await slimUsdz(usdz)}catch(e){console.warn('iPhone file left full size:',e)}
 // A second iPhone file that plays the assembly, since Apple's AR viewer has no room for buttons
 let usdzSteps=null;if(usdz&&clip)try{usdzSteps=animateUsdz(usdz,scene,clip)}catch(e){console.warn('No iPhone assembly:',e)}
 return{glb,usdz,usdzSteps,steps,focus:clip?sideViews(p,m.map,held,scene,k):[],intro:INTRO,seconds:STEP}}
// One animation that builds the product part by part. It starts and ends put together
const INTRO=.5,STEP=1.6;
function assemblyClip(p,map,held){const scale=p.scale||1,shown=s=>[...s.parts,...s.move||[]].map(id=>map[id]).filter(q=>held.has(q));
 // A step from a steps file may only give an instruction. It stays, with nothing moving
 const used=stepsOf(p).filter(s=>p.imported||shown(s).length),steps=used.map(s=>s.text);
 if(!used.some(s=>shown(s).length))return{clip:null,steps:[]};
 const end=INTRO+used.length*STEP,tracks=[],away=beside(p),spot=e=>(e.aside?away:ZERO).clone().multiplyScalar(scale);
 for(const[id,ev]of moves(used)){const q=map[id];if(!q||!held.has(q))continue;const g=held.get(q),
  from=(q.e.lengthSq()>.0001?q.e:V(0,.35,0)).clone().multiplyScalar(scale).add(spot(ev[0])),times=[0,.2,.201],at=[ZERO,ZERO,from],size=[1,1,0];
  ev.forEach((e,n)=>{const t=INTRO+e.i*STEP,was=n?spot(ev[n-1]):from;times.push(t,t+.001,t+STEP*.8);at.push(was,was,spot(e));size.push(n?1:0,1,1)});
  times.push(end);at.push(spot(ev[ev.length-1]));size.push(1);
  tracks.push(new T.VectorKeyframeTrack(g.uuid+'.position',times,at.flatMap(v=>[v.x,v.y,v.z])),
   new T.VectorKeyframeTrack(g.uuid+'.scale',times,size.flatMap(s=>[s,s,s])))}
 return{clip:new T.AnimationClip('assembly',end,tracks),steps}}
// Where a phone should look at each step that is worked beside the model, and how close. Others are null
function sideViews(p,map,held,scene,k){const away=beside(p).multiplyScalar((p.scale||1)*k),boxes=new Map([...held].map(([q,g])=>[q,new T.Box3().setFromObject(g)])),all=new T.Box3;boxes.forEach(b=>all.union(b));
 const size=b=>b.getBoundingSphere(new T.Sphere).radius,whole=size(all),used=stepsOf(p).filter(s=>p.imported||s.parts.some(id=>held.has(map[id]))),events=moves(used);
 return used.map((s,i)=>{const ids=[...s.parts,...s.move||[]],box=new T.Box3,add=(q,aside)=>{const b=boxes.get(q);if(b)box.union(aside?b.clone().translate(away):b)};
  const wasAside=id=>(events.get(id)||[]).filter(e=>e.i<i).pop()?.aside;
  if(!s.aside&&!(s.move||[]).some(wasAside))return null;
  for(const id of ids){add(map[id],s.aside);if(wasAside(id))add(map[id],true)}
  if(s.aside)for(const id of events.keys())if(wasAside(id))add(map[id],true);
  if(box.isEmpty())return null;const c=box.getCenter(V());return[...c.toArray().map(n=>+n.toFixed(3)),Math.round(Math.min(130,Math.max(24,size(box)/whole*115)))]})}
function setRuler(on){clearRuler();rulerMid=null;rulerPx=null;rulerBox=on&&now?measure().box:null;rulerSides='';goal.zoom=on?1.2:1;dirty=true}
function clearRuler(){for(const line of ruler.children)line.geometry.dispose();ruler.clear()}
// The lines stand just outside the model, on the sides that face the camera: width and depth along the
// floor in front, height at whichever side corner is further right, so that it never crosses the model
function layRuler(){if(!rulerBox)return;const{min,max}=rulerBox,pad=.09,y0=.005,tk=.03,cx=(min.x+max.x)/2,cz=(min.z+max.z)/2;
 const X=s=>s>0?max.x+pad:min.x-pad,Z=s=>s>0?max.z+pad:min.z-pad,sx=cam.position.x>=cx?1:-1,sz=cam.position.z>=cz?1:-1;
 const across=(a,b)=>V(X(a),min.y,Z(b)).project(cam).x,[hx,hz]=across(sx,-sz)>across(-sx,sz)?[sx,-sz]:[-sx,sz];
 const sides=[sx,sz,hx,hz].join();if(sides===rulerSides)return;rulerSides=sides;clearRuler();
 const mat=new T.LineBasicMaterial({color:0x151210,transparent:true,opacity:.8}),addLine=(a,b)=>ruler.add(new T.Line(new T.BufferGeometry().setFromPoints([V(...a),V(...b)]),mat));
 const front=Z(sz),side=X(sx),x=X(hx),z=Z(hz);
 addLine([min.x,y0,front],[max.x,y0,front]);for(const e of[min.x,max.x])addLine([e,y0,front-tk],[e,y0,front+tk]);
 addLine([side,y0,min.z],[side,y0,max.z]);for(const e of[min.z,max.z])addLine([side-tk,y0,e],[side+tk,y0,e]);
 addLine([x,min.y,z],[x,max.y,z]);for(const e of[min.y,max.y])addLine([x-tk,e,z],[x+tk,e,z]);
 rulerMid={x:V(cx,y0,front),y:V(x,(min.y+max.y)/2,z),z:V(side,y0,cz)}}
function rulerScreen(){return rulerPx}
function placeLabels(){if(!rulerMid||!W||!Hh)return;const proj=p=>{const v=p.clone().project(cam);return[Math.round((v.x*.5+.5)*W),Math.round((-v.y*.5+.5)*Hh)]};rulerPx={x:proj(rulerMid.x),y:proj(rulerMid.y),z:proj(rulerMid.z)}}
return{canvas,open,color,grid(x){squares.visible=x;dirty=true},choose,pick,thumbs,tick,snap,dispose,assemble,measure,exportModel,setRuler,rulerScreen,home(){frameUp(true)},pad(...p){goal.pad=p;dirty=true},get apart(){return goal.ex},set apart(x){goal.ex=x;if(x)goal.wk=0;frameUp()},get work(){return goal.wk},set work(x){goal.wk=x;if(x){goal.ex=0;clock=0}frameUp()},still(n){while(still.n<Math.min(n,still.max)){still.wait=1;sample()}}}
}
