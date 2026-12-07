/* Vulqen: 3D model (three.js r128) — Idle, Focus, Done, Angry expressions + click reaction + throwable props */
(function () {
"use strict";
const T = window.THREE;
const P = {lav:"#B9C4EE",core:"#EEF1FF",anger:"#F2A39A",ink:"#262B4A",done:"#3F7666",focus:"#3E6178",gold:"#E8C77A",blush:"#F29BB5",blushA:"#E0525A",mouth:"#5A2E3E",tongue:"#E58C9C",line:"#C8CCE0",bind:"#8E9AD8",steam:"#E9EBF5",vein:"#E0525A",metal:"#9AA0B8",sticky:"#F4D77A"};
const C = h => new T.Color(h).convertSRGBToLinear();
const std = (h,o) => new T.MeshStandardMaterial(Object.assign({color:C(h),roughness:.5,metalness:0},o||{}));
const phys = (h,o) => new T.MeshPhysicalMaterial(Object.assign({color:C(h),roughness:.25,metalness:0,clearcoat:1,clearcoatRoughness:.12},o||{}));
const basic = (h,o) => new T.MeshBasicMaterial(Object.assign({color:C(h)},o||{}));

const TG = {
  repos:{eye:1,happy:0,brow:0,browA:0,browY:0,smile:1,flat:0,open:0,frown:0,blush:.45,anger:0,note:1,timer:0,badge:0,steam:0,bobAmp:.04,bobSpd:1.6,sway:.08,tiltX:.05,yaw:-.1,hop:0,hopSpd:0,shake:0,ringSpd:.35,puff:0,glow:.55,spark:0,mote:.6},
  focus:{eye:.6,happy:0,brow:1,browA:.07,browY:0,smile:0,flat:1,open:0,frown:0,blush:.12,anger:0,note:0,timer:1,badge:0,steam:0,bobAmp:.025,bobSpd:1.1,sway:.03,tiltX:.16,yaw:0,hop:0,hopSpd:0,shake:0,ringSpd:.1,puff:0,glow:.3,spark:0,mote:.25},
  fait:{eye:0,happy:1,brow:0,browA:0,browY:0,smile:0,flat:0,open:1,frown:0,blush:.85,anger:0,note:0,timer:0,badge:1,steam:0,bobAmp:0,bobSpd:2,sway:.1,tiltX:-.12,yaw:-.12,hop:.3,hopSpd:7.4,shake:0,ringSpd:1.8,puff:0,glow:1,spark:1,mote:1.6},
  colere:{eye:.5,happy:0,brow:1,browA:.42,browY:-.03,smile:0,flat:0,open:0,frown:1,blush:.9,anger:1,note:0,timer:0,badge:0,steam:1,bobAmp:.02,bobSpd:2,sway:0,tiltX:.12,yaw:0,hop:.06,hopSpd:11,shake:.07,ringSpd:.7,puff:1,glow:.15,spark:0,mote:2.4},
  pause:{eye:.85,happy:0,brow:0,browA:0,browY:0,smile:1,flat:0,open:0,frown:0,blush:.35,anger:0,note:0,timer:1,badge:0,steam:0,bobAmp:.05,bobSpd:1.2,sway:.12,tiltX:.02,yaw:-.06,hop:0,hopSpd:0,shake:0,ringSpd:.22,puff:0,glow:.45,spark:0,mote:.4}
};
const HANDS = {repos:[[.2,-.96,1.02],[.76,-.82,1.12]],focus:[[-.5,-1.02,.98],[.5,-1.02,.98]],fait:[[-1.02,.2,.42],[1.04,.3,.84]],colere:[[-1.04,-.42,.2],[1.04,-.42,.2]],pause:[[-.5,-1.02,.98],[.5,-1.02,.98]]};
const HELD = [[-1.0,.42,.42],[1.0,.46,.42]], STRETCH = [[-.72,.98,.3],[.72,.98,.3]];
const TINTS = {lavender:"#B9C4EE",mint:"#A8DCC9",sky:"#A9D2F0",peach:"#F5C7A6",rose:"#F1B6CB",lilac:"#CDB8F2"};
/* Soft contact shadow: grounds Vulqen on the desktop */
let shTex=null;
function shadowTexture(){
  if(shTex)return shTex;const c=document.createElement("canvas");c.width=c.height=128;const x=c.getContext("2d");
  const g=x.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,"rgba(22,26,60,.85)");g.addColorStop(.42,"rgba(22,26,60,.42)");g.addColorStop(1,"rgba(22,26,60,0)");
  x.fillStyle=g;x.fillRect(0,0,128,128);shTex=new T.CanvasTexture(c);return shTex;
}

function surf(x,y,off){const z=Math.sqrt(Math.max(0,1-x*x-y*y));const n=new T.Vector3(x,y,z).normalize();const o=new T.Object3D();o.position.copy(n).multiplyScalar(1+(off||0));o.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),n);return o;}
function seg(x1,y1,x2,y2,th,mat,z){const dx=x2-x1,dy=y2-y1,L=Math.hypot(dx,dy);const m=new T.Mesh(new T.BoxGeometry(L+th*.7,th,th*.8),mat);m.position.set((x1+x2)/2,(y1+y2)/2,z||0);m.rotation.z=Math.atan2(dy,dx);return m;}
function check(s,th,mat,z){const g=new T.Group();g.add(seg(-.5*s,0,-.15*s,-.35*s,th,mat,z));g.add(seg(-.15*s,-.35*s,.5*s,.42*s,th,mat,z));return g;}
function rimMat(k){return new T.ShaderMaterial({uniforms:{c:{value:new T.Color(1,1,1)},k:{value:k}},transparent:true,depthWrite:false,
  vertexShader:"varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}",
  fragmentShader:"uniform vec3 c;uniform float k;varying vec3 vN;varying vec3 vV;void main(){float f=pow(1.0-max(dot(vN,vV),0.0),2.3);gl_FragColor=vec4(c,f*k);}"});}
/* Agent satellites (A1): a glossy ball in the agent's state colour, with its app's letter facing the camera */
const SAT_COL={run:"#7C8CF0",wait:"#F2A93B",done:"#3FBF8F",err:"#E5534B",more:"#9EA4C8"};
function agentLetter(a){const k=String(a.kind||"").toLowerCase();if(k==="claude")return"C";if(k==="codex")return"X";if(k==="chatgpt")return"G";if(k==="claudeai")return"C";if(k==="deepseek")return"D";if(k==="grok")return"K";const n=String(a.name||"").trim();return n?n[0].toUpperCase():"";}
const letterTex={};
function letterTexture(l){if(letterTex[l])return letterTex[l];const S=128,c=document.createElement("canvas");c.width=c.height=S;const x=c.getContext("2d");
  const dig=/^[+]?\d+$/.test(l);x.font="800 "+Math.round(S*(dig?(l.length>1?.56:.74):.62))+"px 'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif";x.textAlign="center";x.textBaseline="middle";
  x.lineJoin="round";x.lineWidth=S*.07;x.strokeStyle="rgba(24,28,58,.35)";x.strokeText(l,S/2,S/2+S*.05);x.fillStyle="#fff";x.fillText(l,S/2,S/2+S*.04);
  const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;t.anisotropy=4;return letterTex[l]=t;}
/* 0.7.10: the app's logo on its planet (white, from brands.js) so Claude, ChatGPT, Codex... read at a glance; a letter where no logo is known */
const KIND_BRAND={claude:"claude",claudeai:"claude",codex:"codex",chatgpt:"chatgpt",deepseek:"deepseek",grok:"grok",run:"cli",cli:"cli"};
function agentBrand(a){const B=window.VQBrands;if(!B)return"";const k=String(a.kind||"").toLowerCase(),id=KIND_BRAND[k]||B.id(k)||B.id(a.name);return id&&B.has(id)?id:"";}
function brandTexture(id){const key="@"+id;if(letterTex[key])return letterTex[key];const S=128,c=document.createElement("canvas");c.width=c.height=S;const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;t.anisotropy=4;
  const im=new Image();im.onload=()=>{const o=document.createElement("canvas");o.width=o.height=S;const ox=o.getContext("2d"),q=S*.1,d=S*.012;for(const [dx,dy] of [[0,0],[d,0],[-d,0],[0,d],[0,-d]])ox.drawImage(im,q+dx,q+dy,S-2*q,S-2*q);ox.globalCompositeOperation="source-in";ox.fillStyle="#fff";ox.fillRect(0,0,S,S);
    const x=c.getContext("2d");x.shadowColor="rgba(24,28,58,.55)";x.shadowBlur=S*.04;x.shadowOffsetY=S*.015;x.drawImage(o,0,0);t.needsUpdate=true;};
  im.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(window.VQBrands.svg(id).replace("<svg ",'<svg xmlns="http://www.w3.org/2000/svg" width="'+S+'" height="'+S+'" '));
  return letterTex[key]=t;}
/* its number when the same app runs several conversations at once: a small white disc at the planet's lower right */
function badgeTexture(n){const key="#"+n;if(letterTex[key])return letterTex[key];const S=64,c=document.createElement("canvas");c.width=c.height=S;const x=c.getContext("2d");
  x.beginPath();x.arc(S/2,S/2,S*.44,0,Math.PI*2);x.fillStyle="#fff";x.shadowColor="rgba(24,28,58,.35)";x.shadowBlur=S*.06;x.shadowOffsetY=S*.02;x.fill();x.shadowColor="transparent";
  x.font="800 "+Math.round(S*(n.length>1?.46:.58))+"px 'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif";x.textAlign="center";x.textBaseline="middle";x.fillStyle="#1E2247";x.fillText(n,S/2,S/2+S*.04);
  const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;t.anisotropy=4;return letterTex[key]=t;}
function makeEnv(renderer){
  const pm=new T.PMREMGenerator(renderer),sc=new T.Scene();
  const geo=new T.SphereGeometry(10,32,16),pos=geo.attributes.position,cols=[],lo=C("#2E345C"),hi=C("#F6F7FF");
  for(let i=0;i<pos.count;i++){const t=(pos.getY(i)/10+1)/2;const c=lo.clone().lerp(hi,Math.pow(t,.8));cols.push(c.r,c.g,c.b);}
  geo.setAttribute("color",new T.Float32BufferAttribute(cols,3));
  sc.add(new T.Mesh(geo,new T.MeshBasicMaterial({side:T.BackSide,vertexColors:true})));
  const panel=(w,h,x,y,z,v)=>{const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(v,v,v),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);sc.add(m);};
  panel(5,2.6,-4,5,5,4);panel(2.4,5,6,1,2,1.6);panel(7,1.6,0,-1,-7,1.2);
  const tex=pm.fromScene(sc,.03).texture;pm.dispose();return tex;
}

/* ---------- Props (held by Vulqen, and thrown when she is angry) ---------- */
function makeNote(){
  const white=std("#FFFFFF",{roughness:.55}),grey=basic(P.line),green=basic(P.done),inkB=basic(P.ink),metal=phys(P.metal,{metalness:.6,roughness:.3});
  const n=new T.Group();
  n.add(new T.Mesh(new T.BoxGeometry(.5,.62,.012),new T.MeshStandardMaterial({map:paperTexture(),roughness:.7})));
  const pages=new T.Mesh(new T.BoxGeometry(.49,.61,.03),std("#ECEAE2",{roughness:.9}));pages.position.z=-.02;n.add(pages);
  const back=new T.Mesh(new T.BoxGeometry(.53,.65,.03),std(P.bind,{roughness:.4}));back.position.z=-.045;n.add(back);
  for(let i=0;i<6;i++){const r=new T.Mesh(new T.TorusGeometry(.032,.008,6,16),metal);r.rotation.y=Math.PI/2;r.position.set(-.19+i*.076,.31,0);n.add(r);}
  const ck=check(.15,.028,green,.032);ck.position.set(-.13,.16,0);n.add(ck);
  const ln=(x,y,w)=>{const m=new T.Mesh(new T.BoxGeometry(w,.026,.01),grey);m.position.set(x,y,.026);n.add(m);};
  const box=(x,y)=>{const s=.085,t=.016;[[x,y+s/2,s,t],[x,y-s/2,s,t],[x-s/2,y,t,s],[x+s/2,y,t,s]].forEach(q=>{const m=new T.Mesh(new T.BoxGeometry(q[2],q[3],.01),inkB);m.position.set(q[0],q[1],.027);n.add(m);});};
  ln(.07,.16,.2);box(-.13,.01);ln(.07,.01,.2);box(-.13,-.14);ln(.07,-.14,.2);ln(-.03,-.25,.3);
  const pen=makePencil();pen.position.set(.3,-.04,.06);pen.rotation.z=-.42;n.add(pen);
  return n;
}
function makePencil(){
  const pen=new T.Group(),inkB=basic(P.ink);
  pen.add(new T.Mesh(new T.CylinderGeometry(.026,.026,.46,6),std(P.gold,{roughness:.4})));
  const tip=new T.Mesh(new T.ConeGeometry(.026,.08,6),std("#F3D9B1"));tip.position.y=-.27;tip.rotation.z=Math.PI;pen.add(tip);
  const lead=new T.Mesh(new T.ConeGeometry(.01,.03,6),inkB);lead.position.y=-.305;lead.rotation.z=Math.PI;pen.add(lead);
  const fe=new T.Mesh(new T.CylinderGeometry(.029,.029,.05,16),phys(P.metal,{metalness:.8,roughness:.25}));fe.position.y=.25;pen.add(fe);
  const er=new T.Mesh(new T.CylinderGeometry(.027,.027,.05,12),std(P.blush,{roughness:.8}));er.position.y=.295;pen.add(er);
  return pen;
}
function makeBadge(){
  const b=new T.Group();
  const bd=new T.Mesh(new T.CylinderGeometry(.28,.28,.07,48),phys(P.done,{roughness:.22}));bd.rotation.x=Math.PI/2;b.add(bd);
  b.add(new T.Mesh(new T.TorusGeometry(.28,.026,10,64),phys(P.gold,{roughness:.2,metalness:.3})));
  const bck=check(.26,.05,new T.MeshBasicMaterial({color:0xffffff}),.045);bck.position.x=.01;b.add(bck);
  [-1,1].forEach(s=>{const r=new T.Mesh(new T.BoxGeometry(.1,.3,.02),phys(s<0?P.done:P.gold,{roughness:.3}));r.position.set(s*.09,-.36,-.02);r.rotation.z=s*.32;b.add(r);});
  return b;
}
class ClockFace{
  constructor(){this.c=document.createElement("canvas");this.c.width=this.c.height=256;this.tex=new T.CanvasTexture(this.c);this.tex.encoding=T.sRGBEncoding;this.text=null;this.draw("25:00",false);}
  draw(text,warn){
    if(text===this.text&&warn===this.warn)return;this.text=text;this.warn=warn;
    const x=this.c.getContext("2d");x.clearRect(0,0,256,256);x.fillStyle="#FFFFFF";x.beginPath();x.arc(128,128,127,0,Math.PI*2);x.fill();
    x.fillStyle=warn?"#C9574B":"#262B4A";x.textAlign="center";x.textBaseline="middle";
    let s=118;do{x.font="800 "+s+'px "Segoe UI Variable Display","Segoe UI",Arial,sans-serif';s-=4;}while(x.measureText(text).width>228&&s>40);
    x.fillText(text,128,134);this.tex.needsUpdate=true;
  }
}
function makeTimer(face){
  const t=new T.Group(),white=std("#FFFFFF",{roughness:.55}),inkB=basic(P.ink);
  const disc=new T.Mesh(new T.CylinderGeometry(.27,.27,.08,48),white);disc.rotation.x=Math.PI/2;t.add(disc);
  t.add(new T.Mesh(new T.TorusGeometry(.27,.024,10,64),phys(P.ink,{roughness:.3})));
  const track=new T.Mesh(new T.TorusGeometry(.235,.012,8,64),basic("#DDE2F0"));track.position.z=.044;t.add(track);
  const arc=new T.Mesh(new T.TorusGeometry(.235,.022,10,64,Math.PI*1.5),std(P.focus,{roughness:.35}));arc.rotation.z=Math.PI/2;arc.scale.x=-1;arc.position.z=.048;t.add(arc);
  if(face){const f=new T.Mesh(new T.CircleGeometry(.205,48),new T.MeshBasicMaterial({map:face.tex,transparent:true}));f.position.z=.046;t.add(f);}
  else{const nd=new T.Mesh(new T.BoxGeometry(.022,.15,.02),inkB);nd.position.set(0,.065,.06);t.add(nd);}
  const btn=new T.Mesh(new T.CylinderGeometry(.045,.045,.07,16),phys(P.ink));btn.position.y=.31;t.add(btn);
  [-1,1].forEach(s=>{const b=new T.Mesh(new T.SphereGeometry(.06,16,10,0,Math.PI*2,0,Math.PI/2),phys(P.ink));b.position.set(s*.2,.2,0);b.rotation.z=-s*.6;t.add(b);});
  t.userData.arc=arc;return t;
}
/* Canvas textures: ruled notebook paper, handwritten sticky notes */
let paperTex=null;
function paperTexture(){
  if(paperTex)return paperTex;
  const c=document.createElement("canvas");c.width=c.height=512;const x=c.getContext("2d");
  x.fillStyle="#FBFAF5";x.fillRect(0,0,512,512);
  for(let i=0;i<9000;i++){x.fillStyle="rgba(120,110,90,"+(Math.random()*.05)+")";x.fillRect(Math.random()*512,Math.random()*512,1.5,1.5);}
  x.strokeStyle="rgba(92,128,196,.32)";x.lineWidth=2;for(let y=40;y<512;y+=34){x.beginPath();x.moveTo(0,y);x.lineTo(512,y);x.stroke();}
  x.strokeStyle="rgba(214,84,84,.38)";x.lineWidth=2.2;x.beginPath();x.moveTo(78,0);x.lineTo(78,512);x.stroke();
  x.fillStyle="rgba(38,43,74,.55)";x.font='italic 26px "Ink Free","Segoe Print",cursive';["meeting notes","- budget Q4 ??","- call back","todo: focus"].forEach((t,i)=>x.fillText(t,96,66+i*68));
  paperTex=new T.CanvasTexture(c);paperTex.encoding=T.sRGBEncoding;paperTex.anisotropy=4;return paperTex;
}
const NOTES=["FOCUS!","Back to work","Deadline\ntoday!","Not now,\nYouTube","You said\n25 min…","Close\nthat tab"];
function stickyTexture(text){
  const c=document.createElement("canvas");c.width=c.height=256;const x=c.getContext("2d");
  const g=x.createLinearGradient(0,0,0,256);g.addColorStop(0,"#FBE38C");g.addColorStop(1,"#F2D06A");x.fillStyle=g;x.fillRect(0,0,256,256);
  x.fillStyle="rgba(0,0,0,.05)";x.fillRect(0,0,256,30);
  x.fillStyle="#2E2A4A";x.textAlign="center";x.textBaseline="middle";
  const lines=text.split("\n");let s=58;do{x.font='700 '+s+'px "Ink Free","Segoe Print",cursive';s-=3;}while(lines.some(l=>x.measureText(l).width>218)&&s>24);
  lines.forEach((l,i)=>x.fillText(l,128,140+(i-(lines.length-1)/2)*s*1.05));
  const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;return t;
}
function makeSticky(){
  const g=new T.Group();
  const geo=new T.PlaneGeometry(.52,.52,12,12),p=geo.attributes.position;
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i);const u=(y+.26)/.52;p.setZ(i,Math.pow(Math.max(0,.35-u),2)*.55+Math.pow(Math.max(0,x-.12),2)*.25);}
  geo.computeVertexNormals();
  const mat=new T.MeshStandardMaterial({map:stickyTexture(NOTES[Math.floor(Math.random()*NOTES.length)]),roughness:.75,side:T.DoubleSide});mat.userData.ownMap=true;
  g.add(new T.Mesh(geo,mat));
  return g;
}
/* Crumpled notebook page: coherent folds carved into a sphere, flat facets, darker creases */
function makeBall(){
  const geo=new T.IcosahedronGeometry(.27,3),p=geo.attributes.position,seen={};
  const folds=[];for(let i=0;i<13;i++){const n=new T.Vector3(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize();folds.push({n,o:(Math.random()-.5)*.7,d:.06+Math.random()*.08,w:24+Math.random()*40});}
  const ph=[Math.random()*6,Math.random()*6,Math.random()*6];
  const v=new T.Vector3(),cols=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    v.set(p.getX(i),p.getY(i),p.getZ(i));const key=v.x.toFixed(4)+","+v.y.toFixed(4)+","+v.z.toFixed(4);
    let k=seen[key];
    if(k===undefined){
      const n=v.clone().normalize();
      let r=1+.09*Math.sin(n.x*3.1+ph[0])*Math.sin(n.y*2.7+ph[1])+.06*Math.sin(n.z*4.3+n.x*2+ph[2]);
      for(const f of folds){const s=n.dot(f.n)-f.o;r-=f.d*Math.exp(-s*s*f.w);}
      r+=.035*(Math.abs(Math.sin(n.x*11+n.y*7))-.5);
      k=seen[key]=Math.max(.68,r);
    }
    p.setXYZ(i,v.x*k,v.y*k,v.z*k);
    const sh=.6+.4*Math.min(1,Math.max(0,(k-.74)/.32));cols[i*3]=cols[i*3+1]=cols[i*3+2]=sh;
  }
  geo.setAttribute("color",new T.BufferAttribute(cols,3));
  geo.computeVertexNormals();
  return new T.Mesh(geo,new T.MeshStandardMaterial({map:paperTexture(),vertexColors:true,roughness:.86,flatShading:true}));
}
function makeProp(kind){
  if(kind==="note")return makeNote();
  if(kind==="pencil"){const p=makePencil();p.scale.setScalar(1.6);const g=new T.Group();g.add(p);return g;}
  if(kind==="timer")return makeTimer(null);
  if(kind==="badge")return makeBadge();
  if(kind==="sticky")return makeSticky();
  return makeBall();
}

class Vulqen{
  constructor(){
    this.world=new T.Group();this.root=new T.Group();this.rig=new T.Group();this.core=new T.Group();
    this.world.add(this.root);this.root.add(this.rig);this.rig.add(this.core);
    this.cLav=C(P.lav);this.cAnger=C(P.anger);this.cBlush=C(P.blush);this.cBlushA=C(P.blushA);
    this.shellMat=phys(P.lav,{roughness:.1,clearcoatRoughness:.06,transparent:true,opacity:.8,envMapIntensity:1.15});
    const shell=new T.Mesh(new T.SphereGeometry(1,72,54),this.shellMat);shell.renderOrder=2;this.core.add(shell);
    this.coreMat=new T.MeshBasicMaterial({color:C(P.core),transparent:true,opacity:.5});
    this.heart=new T.Mesh(new T.SphereGeometry(.55,40,28),this.coreMat);this.heart.position.set(-.05,.05,-.1);this.core.add(this.heart);
    this.motes=[];for(let i=0;i<12;i++){const m=new T.Mesh(new T.SphereGeometry(.022+Math.random()*.018,8,6),new T.MeshBasicMaterial({color:0xffffff}));this.core.add(m);this.motes.push({m,a:Math.random()*6.28,b:Math.random()*6.28,r:.62+Math.random()*.22,s:.35+Math.random()*.5});}
    const rim=new T.Mesh(new T.SphereGeometry(1.006,48,36),rimMat(.78));rim.renderOrder=3;this.core.add(rim);this.rimMat=rim.material;   /* T4: pearl rim, colour drifts lilac -> mint -> sky in update(), slowly (each shade ~45 s, 0.8.2) */
    this.nacre=["#CDB8F2","#A8DCC9","#A9D2F0","#E9C9F0"].map(h=>C(h).lerp(C("#E4E2F2"),.5));   /* 0.8.2: half-way to a neutral pearl, so the drift stays subtle */this.cCore=C(P.core);this.cFlash=C("#7FE3B8");this.flashT=-9;
    const tA=new T.Group();tA.rotation.set(Math.PI/2-.34,0,-.3);tA.position.y=-.06;this.rig.add(tA);this.tA=tA;
    this.ringA=new T.Mesh(new T.TorusGeometry(1.17,.02,8,200),new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.85}));tA.add(this.ringA);
    this.planets=[];this.planetAng=[0,2.2,4.1];[[0,.06],[2.2,.036],[4.1,.04]].forEach(([a,r])=>{const s=new T.Mesh(new T.SphereGeometry(r,16,12),new T.MeshBasicMaterial({color:0xffffff}));s.position.set(Math.cos(a)*1.17,Math.sin(a)*1.17,0);this.ringA.add(s);this.planets.push(s);});
    const tB=new T.Group();tB.rotation.set(20*Math.PI/180,0,0);this.rig.add(tB);this.tB=tB;   /* orbit plane chosen by tools/sat-check.js: a halo just outside the silhouette: clears notebook, timer, badge, hands and never crosses the face */
    this.ringB=new T.Mesh(new T.TorusGeometry(1.36,.01,6,240),new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.35}));tB.add(this.ringB);
    this.sat=new Map();this.agentSt=[];this.absorbing=[];this.SAT_R=.23;this.SAT_RING=1.36;this.SAT_TOP=0;this.SAT_SPIN=.07;this.satCeil={y0:.1,z0:7.4,k:.201};this.satE=new T.Vector3();this.satGeo=new T.SphereGeometry(this.SAT_R,32,22);this.satFront=new T.Vector3();this.satV=new T.Vector3();   /* A1: one signed satellite per AI agent on the outer ring; A7: a finished agent dives into the core */
    const ink=phys(P.ink,{roughness:.15,envMapIntensity:1.4}),white=new T.MeshBasicMaterial({color:0xffffff});
    this.eyes=[];this.happy=[];this.brows=[];
    [-1,1].forEach(sx=>{
      const a=surf(.26*sx,.13,-.012);this.core.add(a);
      const eg=new T.Group();a.add(eg);
      const e=new T.Mesh(new T.SphereGeometry(.13,32,20),ink);e.scale.set(.8,1.05,.55);eg.add(e);
      const g1=new T.Mesh(new T.SphereGeometry(.036,12,10),white);g1.position.set(.035,.05,.064);eg.add(g1);
      const g2=new T.Mesh(new T.SphereGeometry(.017,10,8),white);g2.position.set(-.03,-.045,.062);eg.add(g2);
      this.eyes.push(eg);
      const h=new T.Mesh(new T.TorusGeometry(.085,.026,10,32,Math.PI),ink);h.position.set(0,-.03,.03);a.add(h);this.happy.push(h);
      const b=surf(.26*sx,.37,.012);this.core.add(b);
      const piv=new T.Group();piv.userData.sx=sx;b.add(piv);
      const bm=new T.Mesh(new T.CylinderGeometry(.026,.026,.2,12),ink);bm.rotation.z=Math.PI/2;piv.add(bm);this.brows.push(piv);
    });
    const ma=surf(0,-.13,0);this.core.add(ma);
    this.mSmile=new T.Mesh(new T.TorusGeometry(.085,.024,10,32,Math.PI),ink);this.mSmile.rotation.z=Math.PI;this.mSmile.position.z=.012;ma.add(this.mSmile);
    this.mOpen=new T.Group();this.mOpen.position.set(0,.012,.024);ma.add(this.mOpen);
    this.mOpen.add(new T.Mesh(new T.CircleGeometry(.1,32,Math.PI,Math.PI),basic(P.mouth,{side:T.DoubleSide})));
    const tg=new T.Mesh(new T.CircleGeometry(.052,24,0,Math.PI),basic(P.tongue,{side:T.DoubleSide}));tg.position.set(0,-.085,.002);this.mOpen.add(tg);
    this.mFlat=new T.Mesh(new T.CylinderGeometry(.023,.023,.13,12),ink);this.mFlat.rotation.z=Math.PI/2;this.mFlat.position.set(0,-.03,.012);ma.add(this.mFlat);
    this.mFrown=new T.Mesh(new T.TorusGeometry(.07,.024,10,32,Math.PI),ink);this.mFrown.position.set(0,-.08,.012);ma.add(this.mFrown);
    this.mO=new T.Mesh(new T.TorusGeometry(.045,.021,10,24),ink);this.mO.position.set(0,-.04,.015);ma.add(this.mO);
    this.blushMat=new T.MeshBasicMaterial({color:this.cBlush.clone(),transparent:true,opacity:.3,depthWrite:false});
    [-1,1].forEach(sx=>{const a=surf(.46*sx,-.05,.008);this.core.add(a);const m=new T.Mesh(new T.CircleGeometry(.085,24),this.blushMat);m.scale.set(1,.62,1);a.add(m);});
    this.handMat=phys(P.lav,{roughness:.2,envMapIntensity:1.1});
    this.hands=[0,1].map(()=>{const m=new T.Mesh(new T.SphereGeometry(.15,32,20),this.handMat);this.rig.add(m);return m;});
    this.handBase=[new T.Vector3(),new T.Vector3()];this.tmp=new T.Vector3();
    /* props in hand */
    this.note=new T.Group();const nt=makeNote();this.note.add(nt);this.note.position.set(.46,-.68,1.06);this.note.rotation.set(.18,-.2,.04);this.rig.add(this.note);
    this.face=new ClockFace();
    this.timer=new T.Group();const tm=makeTimer(this.face);tm.scale.setScalar(1.55);this.timer.add(tm);this.arc=tm.userData.arc;
    this.timer.position.set(0,-1.02,.92);this.timer.rotation.set(.18,0,0);this.rig.add(this.timer);
    this.badge=new T.Group();this.badge.add(makeBadge());this.badge.position.set(.92,.58,.84);this.badge.rotation.set(0,-.45,.12);this.rig.add(this.badge);
    this.puffs=[0,1,2,3].map(()=>{const m=new T.Mesh(new T.SphereGeometry(.1,16,12),new T.MeshBasicMaterial({color:C(P.steam),transparent:true,opacity:0,depthWrite:false}));this.root.add(m);return m;});
    this.vein=new T.Group();this.vein.position.set(.66,.9,.5);this.root.add(this.vein);
    const vm=basic(P.vein);[[-1,1],[1,1],[1,-1],[-1,-1]].forEach(([sx,sy])=>{const m=new T.Mesh(new T.TorusGeometry(.065,.024,8,16,Math.PI/2),vm);m.position.set(sx*.08,sy*.08,0);const dx=-sx,dy=-sy;m.rotation.z=dx>0&&dy>0?0:dx<0&&dy>0?Math.PI/2:dx<0&&dy<0?Math.PI:-Math.PI/2;this.vein.add(m);});
    this.sparks=[];const sg=new T.OctahedronGeometry(.07,0),sm=basic(P.gold);
    for(let i=0;i<7;i++){const m=new T.Mesh(sg,sm);const a=i/7*Math.PI*2+.3;m.position.set(Math.cos(a)*1.38,Math.sin(a)*1.2+.1,.2);m.scale.y=1.8;this.root.add(m);this.sparks.push(m);}
    this.fx=new T.Group();this.world.add(this.fx);
    const cols=[P.gold,P.anger,"#9FB0EA",P.done,P.focus,P.blush];
    this.conf=[];for(let i=0;i<24;i++){const m=new T.Mesh(new T.PlaneGeometry(.1,.15),basic(cols[i%cols.length],{side:T.DoubleSide}));m.visible=false;this.fx.add(m);this.conf.push({m,v:new T.Vector3(),r:new T.Vector3(),life:9});}
    this.cur={};this.ph=0;this.hp=0;this.time=0;this.lastBurst=-9;this.nextBlink=1.5;this.blinkAt=-9;this.state=null;
    this.sur=0;this.jig=0;this.jigV=0;this.throwT=-9;this.look=new T.Vector2();this.lookT=new T.Vector2();
    this.timerP=null;this.timerText=null;this.timerWarn=false;this.lastP=-1;
    /* contact shadow, drag physics, idle life */
    this.shadowMat=new T.MeshBasicMaterial({map:shadowTexture(),transparent:true,depthWrite:false,opacity:.3});
    this.shadow=new T.Mesh(new T.PlaneGeometry(1.9,.34),this.shadowMat);this.shadow.position.set(0,-1.56,-.3);this.shadow.renderOrder=-1;this.world.add(this.shadow);
    this.shadowOn=true;this.mvx=0;this.mvy=0;this.mvAt=-9;this.heldT=0;this.hold=0;this.lean=0;this.leanV=0;
    this.life=true;this.confetti=true;this.fid=null;this.nextFid=14+Math.random()*8;this.det=null;this.freezeRing=false;this.fidLook=new T.Vector2();this.drowsy=0;this.drowsyT=0;this.dozeUntil=0;this.dozeWake=false;this.rhythm=true;this.hourFn=null;this.lastRhythm=null;this.spawnT=-9;this.override=null;
    this.F={look:0,spin:0,hop:0,stretch:0,wave:0,yawn:0};this.cFocus=C(P.focus);this.cDone=C(P.done);
    this.setState("repos",true);
  }
  setState(s,snap){if(!TG[s])return;const prev=this.state;this.state=s;this.tgt=TG[s];this.handT=HANDS[s];if(this.arc)this.arc.material.color.copy(s==="pause"?this.cDone:this.cFocus);if(s==="fait"&&prev!=="fait")this.burst();if(snap)this.snap();}
  snap(){Object.assign(this.cur,this.tgt);this.handBase.forEach((v,i)=>v.fromArray(this.handT[i]));}
  poke(){this.sur=1;this.jigV+=7;}
  throwAnim(){this.throwT=this.time;this.jigV+=5;}
  setTint(h){this.cLav=C(h||P.lav);}
  setMotion(vx,vy,held){this.mvx=vx||0;this.mvy=vy||0;this.heldT=held?1:0;this.mvAt=this.time;}
  impact(sp){const k=Math.min(1,(sp||800)/1400);this.jigV+=10*k;this.sur=Math.max(this.sur,.55*k);}
  land(){this.jigV+=3.5;}
  spawn(){this.spawnT=this.time;}
  wave(){this.fidget("wave");}
  /* list = agents from main.js ({id,kind,name,state}) or bare states (tests). Finished agents that were on the ring dive into the core. */
  setAgents(list){
    const OK={run:1,wait:1,done:1,err:1,more:1};
    let items=(list||[]).map((a,i)=>typeof a==="string"?{id:"#"+i+":"+a,st:a,letter:"",anon:true}:(()=>{const br=agentBrand(a),num=/^\d+$/.test(a.tag||"")?a.tag:"",lt=agentLetter(a);return{id:String(a.id||a.conv||"#"+i),st:a.state,letter:br?"@"+br:num?lt||num:a.tag||lt,num:br||lt?num:"",n:+a.n||99};})()).filter(a=>OK[a.st]);
    /* eight planets at most, so each mark stays readable: the most urgent seven, and a grey "+N" for the rest (it opens the Agents card) */
    const ring=items.filter(a=>a.st!=="done"||a.anon);
    if(ring.length>8){const U={wait:0,err:1,run:2,done:3};ring.sort((a,b)=>U[a.st]-U[b.st]||a.n-b.n);const rest=ring.length-7;
      items=items.filter(a=>a.st==="done"&&!a.anon).concat(ring.slice(0,7),[{id:"#more",st:"more",letter:"+"+rest,num:"",n:999}]);}
    const keep=new Set();
    items.forEach(a=>{
      const p=this.sat.get(a.id);
      if(a.st==="done"&&!a.anon){if(p){this.sat.delete(a.id);if(p.st!=="done")this.absorb(p);else this.dropSat(p);}return;}
      keep.add(a.id);
      if(p){p.n=a.n;if(p.st!==a.st||p.letter!==a.letter||p.num!==a.num){p.st=a.st;p.letter=a.letter;p.num=a.num;this.paintSat(p);}return;}
      const s={id:a.id,st:a.st,letter:a.letter,num:a.num,n:a.n,ang:null,tgt:0,grow:0};
      s.m=new T.Mesh(this.satGeo,new T.MeshPhysicalMaterial({roughness:.22,metalness:0,clearcoat:1,clearcoatRoughness:.1,envMapIntensity:1.25}));
      s.l=new T.Sprite(new T.SpriteMaterial({transparent:true,depthWrite:false}));s.l.renderOrder=6;s.l.scale.setScalar(this.SAT_R*1.5);
      s.b=new T.Sprite(new T.SpriteMaterial({transparent:true,depthWrite:false}));s.b.renderOrder=7;s.b.visible=false;this.world.add(s.b);
      s.m.scale.setScalar(.001);this.tB.add(s.m);this.world.add(s.l);this.paintSat(s);this.sat.set(a.id,s);});
    [...this.sat.values()].forEach(p=>{if(!keep.has(p.id)){this.sat.delete(p.id);this.dropSat(p);}});
    const orbit=[...this.sat.values()].sort((a,b)=>(a.n||99)-(b.n||99)),n=orbit.length;   /* always in the same order: 1, 2, 3… */
    /* 0.7.10: evenly spread over the whole halo, in number order; the halo carries them slowly round (update loop),
       they shrink out of the way of the props and hands (satClear) and the halo narrows a little over her head (canvas edge) */
    orbit.forEach((p,i)=>{p.tgt=Math.PI/2-i*2*Math.PI/Math.max(1,n);p.k=1;if(p.ang==null)p.ang=p.tgt;});
    this.agentSt=orbit.map(p=>p.st);this.ringB.material.opacity=n?.6:.35;}
  /* M1/M2: where each satellite is on screen (normalised device coordinates), to point at it and click it */
  satScreen(cam){const out=[];this.world.updateMatrixWorld(true);
    this.sat.forEach((p,id)=>{if(p.dying||p.grow<.6)return;const w=p.m.getWorldPosition(new T.Vector3()),sc=p.m.getWorldScale(new T.Vector3()).x,r=this.SAT_R*sc/Math.max(.5,p.hv||1);
      const c=w.clone().project(cam),e=w.clone().add(new T.Vector3(r,0,0)).project(cam);out.push({id,x:c.x,y:c.y,r:Math.abs(e.x-c.x)});});
    return out;}
  paintSat(s){const c=C(SAT_COL[s.st]);s.m.material.color.copy(c);s.m.material.emissive.copy(c).multiplyScalar(.28);
    s.l.material.map=s.letter?(s.letter[0]==="@"?brandTexture(s.letter.slice(1)):letterTexture(s.letter)):null;s.l.material.needsUpdate=true;s.l.visible=!!s.letter;
    s.b.material.map=s.num?badgeTexture(s.num):null;s.b.material.needsUpdate=true;s.b.visible=!!s.num;}
  dropSat(s){s.dying=true;this.absorbing.push({s,t0:this.time,kind:"fade",sc:s.m.scale.x});}
  absorb(s){this.world.updateMatrixWorld(true);const wp=s.m.getWorldPosition(new T.Vector3());s.m.parent.remove(s.m);this.rig.add(s.m);this.rig.worldToLocal(wp);s.m.position.copy(wp);
    s.dying=true;this.absorbing.push({s,t0:this.time,kind:"dive",from:wp.clone(),sc:s.m.scale.x});}
  /* Safety net: a satellite never passes through the notebook, timer, badge or a hand: it shrinks out of the way (rig space) */
  buildObs(){this.world.updateMatrixWorld(true);this.obs=[this.note,this.timer,this.badge].map(g=>{const inv=new T.Matrix4().copy(g.matrixWorld).invert(),pts=[];
      g.traverse(o=>{if(!o.isMesh)return;const P=o.geometry.attributes.position,m=new T.Matrix4().multiplyMatrices(inv,o.matrixWorld),st=Math.max(1,Math.floor(P.count/90));
        for(let i=0;i<P.count;i+=st)pts.push(new T.Vector3().fromBufferAttribute(P,i).applyMatrix4(m));});return{g,pts,M:new T.Matrix4()};});
    this.rigInv=new T.Matrix4();this.satQ=new T.Vector3();this.satW=new T.Vector3();}
  satClear(m){const W=this.satW.setFromMatrixPosition(m.matrixWorld).applyMatrix4(this.rigInv);let best=9;
    for(const o of this.obs){if(!o.g.visible||o.g.scale.x<.05)continue;for(const q of o.pts){const d=this.satQ.copy(q).applyMatrix4(o.M).distanceTo(W);if(d<best)best=d;}}
    for(const h of this.hands){const d=h.position.distanceTo(W)-.15*h.scale.x;if(d<best)best=d;}
    const f=Math.max(0,Math.min(1,(best-.03)/(this.SAT_R*1.12)));const u=m.userData;u.clr=u.clr==null?f:u.clr+(f-u.clr)*.35;return Math.min(u.clr,f/.999);}
  /* 0.7.10: passing over her head while she jumps, a planet ducks (shrinks) rather than leave the window: the window's top edge, as seen by
     app.js's camera (y .1, z 7.4, 27 degrees), is y = y0 + (z0 - z) * k in world space; satCeil = null turns it off */
  satEdge(m){const c=this.satCeil;if(!c)return 1;const w=this.satE.copy(m.position).applyMatrix4(this.tB.matrixWorld),r=this.SAT_R*this.tB.matrixWorld.getMaxScaleOnAxis()*1.3;
    return Math.max(0,Math.min(1,(c.y0+(c.z0-w.z)*c.k-w.y)/(r*1.1)));}
  disposeSat(s){[s.l,s.b].forEach(o=>{if(o.parent)o.parent.remove(o);o.material.dispose();});if(s.m.parent)s.m.parent.remove(s.m);s.m.material.dispose();}
  satLetter(s,vis){const k=s.m.scale.x,on=vis&&k>.2;s.m.getWorldPosition(this.satV);const x=this.satV.x,y=this.satV.y,z=this.satV.z;
    s.l.visible=on&&!!s.letter;if(s.l.visible){this.satV.set(x,y,z+this.SAT_R*1.08*k);this.world.worldToLocal(this.satV);s.l.position.copy(this.satV);s.l.scale.setScalar(this.SAT_R*1.5*k);}
    s.b.visible=on&&!!s.num;if(s.b.visible){this.satV.set(x+this.SAT_R*.74*k,y-this.SAT_R*.74*k,z+this.SAT_R*1.3*k);this.world.worldToLocal(this.satV);s.b.position.copy(this.satV);s.b.scale.setScalar(this.SAT_R*.92*k);}}
  agentStates(){return this.agentSt.slice();}
  /* Opening the menu: the ring speeds up and swings its nearest planet round to its front side (left by default),
     then lets go of it at full speed; app.js turns it into a drop of glass that flows into the bar. */
  frontAngle(side){
    this.world.updateMatrixWorld(true);
    const inv=new T.Matrix4().copy(this.world.matrixWorld).invert(),q=new T.Vector3();let a=0,bs=-9;
    for(let k=0;k<96;k++){const t=k/96*Math.PI*2;q.set(Math.cos(t)*1.17,Math.sin(t)*1.17,0).applyMatrix4(this.ringA.matrixWorld).applyMatrix4(inv);const sc=q.z*.72+side*q.x*.7;if(sc>bs){bs=sc;a=t;}}
    return a;
  }
  ringPoint(a,out){this.world.updateMatrixWorld(true);return (out||new T.Vector3()).set(Math.cos(a)*1.17,Math.sin(a)*1.17,0).applyMatrix4(this.ringA.matrixWorld);}
  launch(side,spin,quick){
    spin=spin<0?-1:1;this.restorePlanet();
    const a=this.frontAngle(side),TAU=Math.PI*2;
    let i=0,dd=9;this.planetAng.forEach((b,k)=>{const d=((spin*(a-b))%TAU+TAU)%TAU;if(d<dd){dd=d;i=k;}});
    const wind=(.1+dd*.05)*(quick||1);
    this.det={i,phase:"wind",t0:this.time,rz0:this.ringA.rotation.z,d:dd*spin,wind};
    return {i,wind};
  }
  release(){if(this.det)this.det.phase="away";}
  /* Closing: the ring turns a little faster or slower so the planet's empty slot is at its front side
     exactly when the drop comes back, and keeps its normal speed at that moment: it catches the planet. */
  catchPlanet(T,side){
    const d=this.det;if(!d)return;
    const a=this.frontAngle(side),rz=this.ringA.rotation.z,TAU=Math.PI*2,w=this.cur.ringSpd||.35;
    let end=a+rz-this.planetAng[d.i];const nat=rz+w*T;end+=Math.round((nat-end)/TAU)*TAU;
    d.w=null;d.catch={t0:this.time,T,rz0:rz,w,extra:end-rz-w*T};
  }
  /* the planet goes back to its slot on the ring, hidden, so its slot can be located; reattach() shows it */
  dock(){const d=this.det;if(!d)return;this.home(d.i);this.planets[d.i].scale.setScalar(.001);d.phase="docked";}
  reattach(){if(this.det){this.home(this.det.i);this.det.phase="back";this.det.t0=this.time;}this.freezeRing=false;}
  home(i){const pl=this.planets[i];if(pl.parent!==this.ringA){this.ringA.add(pl);pl.rotation.set(0,0,0);}const a=this.planetAng[i];pl.position.set(Math.cos(a)*1.17,Math.sin(a)*1.17,0);}
  restorePlanet(){if(this.det){this.home(this.det.i);this.planets[this.det.i].scale.setScalar(1);this.det=null;}this.freezeRing=false;}
  fidget(k){const D={look:2.2,spin:1.4,hop:1.1,stretch:1.7,wave:1.9,yawn:2.4};this.fid={k,t0:this.time,d:D[k]||1.5};if(k==="look")this.fidLook.set((Math.random()<.5?-1:1)*(.6+Math.random()*.3),(Math.random()-.3)*.5);}
  burst(big){if(!this.confetti)return;this.lastBurst=this.time;this.conf.forEach(p=>{p.m.position.set(.6+(Math.random()-.5)*.3,.55+Math.random()*.2,.5);p.v.set((Math.random()-.5)*(big?2.4:1.6),1.3+Math.random()*(big?1.6:1.1),(Math.random()-.2)*1);p.r.set(Math.random()*9,Math.random()*9,Math.random()*9);p.life=0;p.m.visible=true;p.m.scale.setScalar(1);});}
  vis(o,v){o.scale.setScalar(Math.max(.001,v));o.visible=v>.03;}
  setTimer(p){if(Math.abs(p-this.lastP)<.008)return;this.lastP=p;this.arc.geometry.dispose();this.arc.geometry=new T.TorusGeometry(.235,.022,10,64,Math.max(.02,p)*Math.PI*2);}
  update(dt,t){
    const g=this.override?Object.assign({},this.tgt,this.override):this.tgt;
    const c=this.cur,k=1-Math.exp(-dt*7.5);this.time=t;
    for(const key in g)c[key]+=(g[key]-c[key])*k;
    this.handBase.forEach((v,i)=>v.lerp(this.tmp.fromArray(this.handT[i]),k));
    this.sur=Math.max(0,this.sur-dt*1.3);const su=this.sur>0?Math.sin(Math.min(1,this.sur)*Math.PI/2):0;
    this.jigV+=(-170*this.jig-9*this.jigV)*dt;this.jig+=this.jigV*dt;
    /* held and thrown by the user: lean that lags behind the motion, stretch along it */
    if(t-this.mvAt>.25){const f=Math.exp(-dt*6);this.mvx*=f;this.mvy*=f;}
    this.hold+=(this.heldT-this.hold)*(1-Math.exp(-dt*10));
    const tl=Math.max(-.6,Math.min(.6,this.mvx/1500));
    this.leanV+=((tl-this.lean)*120-this.leanV*8)*dt;this.lean+=this.leanV*dt;
    const spd=Math.hypot(this.mvx,this.mvy),st=Math.min(.14,spd/12000);let ux=0,uy=0;if(spd>1){ux=this.mvx/spd;uy=this.mvy/spd;}
    this.drowsy+=(Math.max(this.drowsyT,t<this.dozeUntil?.85:0)-this.drowsy)*(1-Math.exp(-dt*1.2));
    /* idle life: small things she does on her own */
    if(this.life&&this.state==="repos"&&this.hold<.05&&!this.fid&&t>this.nextFid){
      /* M4 (0.8): now and then the hour shows: a stretch in the morning, a yawn in the evening, a short doze at night */
      const h=this.hourFn?this.hourFn():new Date().getHours(),pick=a=>a[Math.floor(Math.random()*a.length)];
      let k=this.drowsy>.5?pick(["yawn","look","yawn"]):pick(["look","look","look","spin","hop","wave","stretch"]);
      if(this.rhythm!==false&&this.drowsy<=.5){const r=Math.random();
        if(h>=6&&h<10&&r<.45)k="stretch";
        else if(h>=19&&h<23&&r<.4)k="yawn";
        else if((h>=23||h<6)&&r<.5){k=r<.3?"doze":"yawn";}}
      if(k==="doze"){this.dozeUntil=t+5+Math.random()*3;this.fid=null;this.dozeWake=true;this.lastRhythm="doze";}
      else{this.fidget(k);this.lastRhythm=k;}
      this.nextFid=t+24+Math.random()*20;
    }
    if(this.dozeWake&&t>=this.dozeUntil){this.dozeWake=false;if(this.drowsyT<.5)this.fidget("stretch");
    }
    const F=this.F;for(const key in F)F[key]=0;let fp=0;
    if(this.fid){fp=(t-this.fid.t0)/this.fid.d;if(fp>=1||fp<0||this.hold>.3)this.fid=null;else F[this.fid.k]=Math.sin(fp*Math.PI);}
    /* entrance: drops in and wobbles into shape */
    const sp=t-this.spawnT;let spawnS=1,spawnY=0;
    if(sp>=0&&sp<1.3){const p=sp/1.3;spawnS=Math.pow(2,-10*p)*Math.sin((p*10-.75)*2.0944)+1;spawnY=(1-Math.min(1,p*2.4))*.9;}
    this.world.scale.setScalar(Math.max(.001,spawnS));
    this.look.lerp(F.look>0?this.fidLook:this.lookT,1-Math.exp(-dt*(F.look>0?3:5)));
    this.ph+=dt*c.bobSpd*(1-.45*this.drowsy);this.hp+=dt*c.hopSpd;
    const hs=Math.abs(Math.sin(this.hp)),hopF=F.hop?.15*Math.abs(Math.sin(fp*Math.PI*2)):0;
    const y=c.bobAmp*Math.sin(this.ph)+c.hop*hs+su*.08+this.hold*.16+hopF+spawnY;
    this.root.position.y=y;
    const sq=Math.min(.12,Math.pow(1-hs,4)*c.hop*1.1),pf=c.puff*.035,j=this.jig*.1,br=.008*Math.sin(t*1.7);
    const stx=1+st*ux*ux-st*.5*uy*uy,sty=1+st*uy*uy-st*.5*ux*ux;
    this.core.scale.set((1+sq*.8+pf+j+br-.03*F.stretch)*stx,(1-sq+pf-j+br+.06*F.stretch+.03*F.yawn)*sty,1+sq*.8+pf+j+br);
    this.rig.rotation.x=c.tiltX-this.look.y*.18-.1*F.stretch+.1*F.yawn;
    this.rig.rotation.y=c.yaw+c.sway*Math.sin(t*.55)+this.look.x*.32;
    this.rig.rotation.z=c.shake*Math.sin(t*31)*(.55+.45*Math.sin(t*2.3))+c.sway*.2*Math.sin(t*.8+1)+this.lean;
    this.tA.rotation.z=-.3+this.lean*.9;this.tB.rotation.z=-this.lean*.7;
    if(t>this.nextBlink){this.blinkAt=t;this.nextBlink=t+2.4+Math.random()*2.8;}
    const bt=t-this.blinkAt,bl=(bt>=0&&bt<.16)?1-.92*Math.sin(bt/.16*Math.PI):1;
    const joy=Math.min(1,F.stretch*1.3+F.wave*.8)*(1-this.hold);
    const eyeOpen=Math.max(c.eye*(1-.6*this.drowsy),su,this.hold)*(1-joy)*(1-.9*F.yawn)*bl,eyeBig=1+.3*su+.16*this.hold;
    this.eyes.forEach(e=>{e.scale.set(eyeBig,Math.max(.001,eyeOpen*eyeBig),1);e.visible=eyeOpen>.03;e.position.set(this.look.x*.035,this.look.y*.03,0);});
    this.happy.forEach(h=>this.vis(h,Math.max(c.happy*(1-su),joy)));
    this.brows.forEach(b=>{b.rotation.z=b.userData.sx*(c.browA*(1-su)+c.anger*.04*Math.sin(t*9));this.vis(b,Math.max(c.brow,su*.8)*(1-this.hold*.6));b.position.y=c.browY+su*.06+this.hold*.05;});
    const ms=(1-su)*(1-this.hold)*(1-F.yawn);
    this.vis(this.mSmile,Math.max(c.smile,joy)*ms);this.vis(this.mFlat,c.flat*ms*(1-joy));this.vis(this.mFrown,c.frown*ms);this.vis(this.mO,Math.max(su*(1-this.hold),F.yawn*1.7));
    const op=Math.max(c.open*ms,this.hold*.8);this.vis(this.mOpen,op);if(this.mOpen.visible)this.mOpen.scale.y=op*(.85+.25*hs);
    this.blushMat.opacity=Math.min(1,c.blush+su*.3+this.hold*.25)*.6;this.blushMat.color.copy(this.cBlush).lerp(this.cBlushA,c.anger);
    this.shellMat.color.copy(this.cLav).lerp(this.cAnger,c.anger*.8);this.handMat.color.copy(this.shellMat.color);
    this.coreMat.opacity=.2+c.glow*.38;this.heart.scale.setScalar(1.15+c.glow*.12+.03*Math.sin(t*2.2));
    {const N=this.nacre,u=(((t*.022)%1+1)%1)*N.length%N.length,i=Math.floor(u),f=u-i,e=f*f*(3-2*f);this.rimMat.uniforms.c.value.copy(N[i]).lerp(N[(i+1)%N.length],e);}   /* T4 */
    {const d=t-this.flashT,fl=d<0?0:d<.16?d/.16:Math.max(0,1-(d-.16)/1.2);this.coreMat.color.copy(this.cCore).lerp(this.cFlash,fl);if(fl>0){this.coreMat.opacity=Math.min(.95,this.coreMat.opacity+.5*fl);this.heart.scale.multiplyScalar(1+.14*fl);}}   /* A7 */
    const mspd=1+Math.min(3,spd/700);
    this.motes.forEach(p=>{const s=p.s*c.mote*mspd;p.a+=dt*s;p.b+=dt*s*1.3;p.m.position.set(Math.cos(p.a)*p.r,Math.sin(p.b)*p.r*.7,Math.sin(p.a)*p.r*.55-.1);});
    this.vis(this.note,c.note);this.vis(this.timer,c.timer);
    this.vis(this.badge,c.badge*(1+.06*Math.sin(t*6)));
    if(this.timer.visible){this.setTimer(this.timerP==null?1:this.timerP);this.face.draw(this.timerText||"25:00",this.timerWarn);}
    this.badge.rotation.y=-.45+.25*Math.sin(t*3.2);this.note.rotation.z=.04+.04*Math.sin(t*1.3)-this.lean*.4;
    const th=t-this.throwT,throwing=th>=0&&th<.35?Math.sin(th/.35*Math.PI):0;
    this.hands.forEach((h,i)=>{
      h.position.copy(this.handBase[i]);h.position.y+=.035*Math.sin(t*2.1+i*1.9)*(1-c.anger)+su*.12+(i===1?throwing*.7:0);if(i===1)h.position.z+=throwing*.4;
      if(F.stretch)h.position.lerp(this.tmp.fromArray(STRETCH[i]),F.stretch);
      if(i===1&&F.wave){h.position.lerp(this.tmp.set(.98,.62,.55),F.wave);h.position.x+=Math.sin(t*14)*.09*F.wave;}
      if(i===0&&F.yawn)h.position.lerp(this.tmp.set(-.12,-.2,1.02),F.yawn);
      if(this.hold>.01){h.position.lerp(this.tmp.fromArray(HELD[i]),this.hold);h.position.y+=Math.sin(t*15+i*2)*.05*this.hold;}
    });
    let winding=false;
    if(this.det){const d=this.det,pl=this.planets[d.i],e=t-d.t0;
      if(d.phase==="wind"){winding=true;
        const q=Math.min(1,e/d.wind);                       /* speeds up all the way: no stop before the release */
        this.ringA.rotation.z=d.rz0+d.d*q*q;pl.scale.setScalar(1+.25*q);
        if(q>=1){                                            /* let go: where the planet is and how fast it moves, in world space */
          d.w=2*d.d/d.wind;
          const p0=new T.Vector3(),p1=new T.Vector3();
          this.world.updateMatrixWorld(true);pl.getWorldPosition(p0);
          this.ringA.rotation.z-=d.w*.01;this.world.updateMatrixWorld(true);pl.getWorldPosition(p1);this.ringA.rotation.z+=d.w*.01;
          d.relPos=p0;d.relVel=p0.clone().sub(p1).multiplyScalar(100);d.relScale=pl.scale.x;
          d.phase="away";pl.scale.setScalar(.001);winding=false;}}
      else if(d.phase==="away"||d.phase==="docked")pl.scale.setScalar(.001);
      else{const q=Math.min(1,e/.3);pl.scale.setScalar(1.12-.12*(1-Math.pow(1-q,3)));if(q>=1){pl.scale.setScalar(1);if(this.det&&this.det.w==null)this.det=null;else d.phase="done";}}}
    if(this.det&&this.det.catch){const k=this.det.catch,e=Math.min(1,(t-k.t0)/k.T),q=e<.5?4*e*e*e:1-Math.pow(2-2*e,3)/2;
      this.ringA.rotation.z=k.rz0+k.w*(t-k.t0)+k.extra*q;winding=true;if(e>=1)this.det.catch=null;}
    const ringW=c.ringSpd*(1+su*4)+8*F.spin+Math.min(6,spd/300);
    if(this.det&&this.det.w!=null){const d=this.det;d.w+=(ringW-d.w)*(1-Math.exp(-dt*3));this.ringA.rotation.z+=dt*d.w;if(Math.abs(d.w-ringW)<.04){d.w=null;if(d.phase==="done")this.det=null;}}   /* the ring slows down smoothly after the throw */
    else if(!(this.freezeRing||winding))this.ringA.rotation.z+=dt*ringW;
    this.ringB.rotation.z-=dt*(c.ringSpd*.6+3*F.spin);
    this.world.updateMatrixWorld(true);if(!this.obs)this.buildObs();this.rigInv.copy(this.rig.matrixWorld).invert();this.obs.forEach(o=>o.M.multiplyMatrices(this.rigInv,o.g.matrixWorld));
    /* 0.7.10: the halo carries its planets slowly round (one turn in about 90 s, the way the halo spins); it holds still while one is pointed at */
    this.satGo=(this.satGo==null?1:this.satGo)+((this.satHover?0:1)-(this.satGo==null?1:this.satGo))*(1-Math.exp(-dt*5));this.satPhase=((this.satPhase||0)-dt*this.SAT_SPIN*this.satGo)%(Math.PI*2);
    this.sat.forEach((p,id)=>{let d=p.tgt-p.ang;d=Math.atan2(Math.sin(d),Math.cos(d));p.ang+=d*(1-Math.exp(-dt*3));p.grow=Math.min(1,p.grow+dt*2.2);
      const a=p.ang+this.satPhase+.03*Math.sin(t*.7+p.tgt*3),R=this.SAT_RING*(1-this.SAT_TOP*Math.pow(Math.max(0,Math.sin(a)),4));p.m.position.set(Math.cos(a)*R,Math.sin(a)*R,0);
      p.hv=(p.hv||1)+((this.satHover===id?1.25:1)-(p.hv||1))*(1-Math.exp(-dt*14));   /* M1: the pointed satellite swells a little */
      const g=1-Math.pow(1-p.grow,3),pul=p.st==="wait"?1+.2*Math.abs(Math.sin(t*3.6)):p.st==="err"?1+.05*Math.sin(t*20):1;p.kk=(p.kk||p.k||1)+((p.k||1)-(p.kk||p.k||1))*(1-Math.exp(-dt*4));p.m.scale.setScalar(Math.max(.001,g*pul*p.hv*p.kk*Math.min(this.satClear(p.m),this.satEdge(p.m))));this.satLetter(p,true);});
    for(let i=this.absorbing.length-1;i>=0;i--){const A=this.absorbing[i],s=A.s,e=t-A.t0;
      if(A.kind==="fade"){const q=Math.min(1,e/.35);s.m.scale.setScalar(Math.max(.001,A.sc*(1-q)));this.satLetter(s,q<1);if(q>=1){this.disposeSat(s);this.absorbing.splice(i,1);}continue;}
      const q=Math.min(1,Math.max(0,(e-.15)/.85)),k=q*q*(3-2*q);s.m.position.copy(A.from).lerp(this.satV.set(0,.02,0),k);s.m.scale.setScalar(Math.max(.001,A.sc*(1-.82*k)));this.satLetter(s,k<.45);
      if(q>=1){this.disposeSat(s);this.absorbing.splice(i,1);this.flashT=t;this.jigV+=2.5;}}
    const lift=Math.max(0,y-spawnY),ss=Math.max(.45,1-lift*1.1)*(1-this.hold*.35);
    this.shadow.scale.set(ss*(1+this.jig*.05),ss,1);
    this.shadowMat.opacity=(this.shadowOn?.3:0)*Math.max(.25,1-lift*1.3)*(1-this.hold*.55)*Math.min(1,spawnS);
    this.puffs.forEach((p,i)=>{const q=(t*.6+i/4)%1,side=i%2?1:-1;p.position.set(side*(.42+q*.25),.88+q*.5,.15);p.scale.setScalar(Math.max(.001,(.35+q*.8)*c.steam));p.material.opacity=(1-q)*.85*c.steam;p.visible=c.steam>.03;});
    this.vis(this.vein,c.anger*(1+.18*Math.max(0,Math.sin(t*5))));
    this.sparks.forEach((m,i)=>{const v=c.spark*Math.max(0,Math.sin(t*3+i*1.7));this.vis(m,v);m.rotation.y=t*2+i;});
    if(this.state==="fait"&&t-this.lastBurst>2.6&&dt>0)this.burst();
    this.conf.forEach(p=>{if(p.life>2)return;p.life+=dt;p.v.y-=4.2*dt;p.v.multiplyScalar(1-dt*.6);p.m.position.addScaledVector(p.v,dt);p.m.rotation.x+=p.r.x*dt;p.m.rotation.y+=p.r.y*dt;if(p.life>1.4)p.m.scale.setScalar(Math.max(.001,(1.9-p.life)/.5));if(p.life>1.9)p.m.visible=false;});
  }
}
window.VulqenKit = { Vulqen, makeEnv, makeProp, TINTS };
})();
