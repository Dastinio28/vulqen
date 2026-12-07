// Penetration check: every prop vertex must stay outside Vulqen's glass shell (node tools/clip-check.js)
const path=require("path"),fs=require("fs");
const R=process.argv[2]||path.join(__dirname,"..","renderer");
const ctx=new Proxy({},{get:(t,k)=>k==="measureText"?()=>({width:0}):(k==="createRadialGradient"||k==="createLinearGradient")?()=>({addColorStop(){}}):()=>{} ,set:()=>true});
global.window=global;global.document={createElement:()=>({width:0,height:0,getContext:()=>ctx})};
global.THREE=require(path.join(R,"three.min.js"));
eval(fs.readFileSync(path.join(R,process.argv[3]||"vulqen.js"),"utf8"));
const Kit=window.VulqenKit;const T=THREE;
const v=new Kit.Vulqen();
const states=["repos","focus","fait","pause"];
const shellR=1.0, margin=1.035; // core scale can swell ~3%
for(const s of states){
  v.setState(s,true);v.update(0.016,1);
  for(const [name,g] of [["note",v.note],["timer",v.timer],["badge",v.badge]]){
    if(!g.visible)continue;
    v.rig.updateMatrixWorld(true);
    const inv=new T.Matrix4().copy(v.rig.matrixWorld).invert();
    let worst=9,wp=null;
    g.traverse(o=>{if(!o.isMesh||!o.visible)return;const p=o.geometry.attributes.position,m=new T.Matrix4().multiplyMatrices(inv,o.matrixWorld),q=new T.Vector3();
      for(let i=0;i<p.count;i++){q.fromBufferAttribute(p,i).applyMatrix4(m);const d=q.length();if(d<worst){worst=d;wp=q.clone();}}});
    console.log(s.padEnd(6),name.padEnd(6),"min dist",worst.toFixed(3),worst<margin?"PENETRATES at "+wp.toArray().map(x=>x.toFixed(2)).join(","):"ok");
  }
  v.hands.forEach((h,i)=>{const d=h.position.length();console.log(s.padEnd(6),"hand"+i," centre dist",d.toFixed(3),"(r .15)");});
}
