// Satellite check (node tools/sat-check.js): runs the real update loop with 8 agents in every expression and
// measures, on every 6th frame, the gap between each satellite's surface and every vertex of the notebook,
// timer, badge, the hands and the glass shell, idle fidgets (wave, stretch, yawn...) included. Any gap below 0 = a satellite passing through something.
const path=require("path"),fs=require("fs");
const R=path.join(__dirname,"..","renderer");
const ctx=new Proxy({},{get:(t,k)=>k==="measureText"?()=>({width:0}):(k==="createRadialGradient"||k==="createLinearGradient")?()=>({addColorStop(){}}):()=>{} ,set:()=>true});
global.window=global;global.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})};
global.THREE=require(path.join(R,"three.min.js"));
const SRC=fs.readFileSync(path.join(R,"vulqen.js"),"utf8");eval(SRC);
const T=THREE,v=new window.VulqenKit.Vulqen();
const kinds=["claude","codex","chatgpt"],sts=["run","wait","run","err","run","wait","run","run"].slice(0,+process.env.N||8);   /* N=4 or 6: fewer planets */
v.setAgents(sts.map((s,i)=>({id:"a"+i,kind:kinds[i%3],name:"x",state:s})));
const cam=new T.PerspectiveCamera(27,1,.1,50);cam.position.set(0,.1,7.4);cam.lookAt(0,-.1,0);cam.updateMatrixWorld(true);
let fail=0,t=1,edge=0,pair=9;const gaps=[];const P1=new T.Vector3(),P2=new T.Vector3();const E=new T.Vector3();const inv=new T.Matrix4(),W=new T.Vector3(),Q=new T.Vector3(),M=new T.Matrix4();
for(const s of ["repos","focus","fait","colere","pause"]){
  v.setState(s);let worst=9,who="",shell=9,shrunk=0,frames=0;
  for(let f=0;f<1900;f++){t+=1/60;if(f%320===100)v.fidget(["wave","stretch","yawn","hop","spin","look"][(f/320|0)%6]);v.update(1/60,t);if(f<60||f%6)continue;frames++;
    v.world.updateMatrixWorld(true);inv.copy(v.rig.matrixWorld).invert();
    v.sat.forEach(p=>{const r=v.SAT_R*p.m.scale.x;if(p.m.scale.x<.9*(p.k||1))shrunk++;if(r<.002)return;W.setFromMatrixPosition(p.m.matrixWorld).applyMatrix4(inv);
      shell=Math.min(shell,W.length()-r-1.035);
      E.setFromMatrixPosition(p.m.matrixWorld);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const q=E.clone().add(new T.Vector3(dx*r,dy*r,0)).project(cam);edge=Math.max(edge,Math.abs(q.x),Math.abs(q.y));}
      for(const [name,g] of [["note",v.note],["timer",v.timer],["badge",v.badge]]){if(!g.visible||g.scale.x<.05)continue;
        g.traverse(o=>{if(!o.isMesh||!o.visible)return;const P=o.geometry.attributes.position;M.multiplyMatrices(inv,o.matrixWorld);
          for(let i=0;i<P.count;i++){const d=Q.fromBufferAttribute(P,i).applyMatrix4(M).distanceTo(W)-r;if(d<worst){worst=d;who=name;}}});}
      v.hands.forEach((h,i)=>{const d=h.position.distanceTo(W)-r-.15*h.scale.x;if(d<worst){worst=d;who="hand"+i;}});});
    /* planets side by side on screen: the gap between two of them, in planet radii (below 0 = one hides part of the other) */
    const L=[...v.sat.values()].filter(p=>p.m.scale.x>.5);let fm=9;for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){
      const a=L[i].m,b=L[j].m;P1.setFromMatrixPosition(a.matrixWorld);P2.setFromMatrixPosition(b.matrixWorld);const ra=v.SAT_R*a.getWorldScale(new T.Vector3()).x,rb=v.SAT_R*b.getWorldScale(new T.Vector3()).x;
      const pa=P1.clone().project(cam),pb=P2.clone().project(cam),qa=P1.clone().add(new T.Vector3(ra,0,0)).project(cam),qb=P2.clone().add(new T.Vector3(rb,0,0)).project(cam);
      const Ra=Math.abs(qa.x-pa.x),Rb=Math.abs(qb.x-pb.x),g=(Math.hypot(pa.x-pb.x,pa.y-pb.y)-Ra-Rb)/Math.max(Ra,Rb);if(g<pair)pair=g;if(g<fm)fm=g;}if(L.length>1)gaps.push(fm);
  }
  console.log("   edge so far",edge.toFixed(3));
  const ok=worst>-.01&&shell>-.005;if(!ok)fail++;
  console.log(s.padEnd(7),"min gap",worst.toFixed(3),"("+who+")  shell gap",shell.toFixed(3),"  shrunk",(100*shrunk/(frames*8)).toFixed(0)+"% of samples ",ok?"ok":"CLASH");
}
console.log("furthest satellite edge in the canvas (1 = border):",edge.toFixed(3));if(edge>.97)fail++;
gaps.sort((a,b)=>a-b);const p5=gaps.length?gaps[Math.floor(gaps.length*.05)]:9,cover=gaps.filter(g=>g<0).length/Math.max(1,gaps.length);
console.log("two planets side by side on screen, gap in planet radii: worst",pair.toFixed(2),"(spins and hops included), 5th percentile",p5.toFixed(2),", one covering another",(cover*100).toFixed(1)+"% of the time");
if(p5<0||cover>.02)fail++;
process.exit(fail?1:0);
