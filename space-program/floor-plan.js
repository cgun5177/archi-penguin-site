"use strict";
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('clipper-lib'));
  else root.floorPlan=factory(root.ClipperLib);
})(typeof globalThis!=='undefined'?globalThis:this,function(C){
  const scale=100000;
  const toPath=points=>points.map(p=>({X:Math.round(p.x*scale),Y:Math.round(p.y*scale)}));
  const fromPath=points=>points.map(p=>({x:p.X/scale,y:p.Y/scale}));
  function clip(subject,cut,type) {
    if(!subject.length)return [];
    const engine=new C.Clipper(),out=[];
    engine.AddPaths(subject,C.PolyType.ptSubject,true);
    if(cut.length)engine.AddPaths(cut,C.PolyType.ptClip,true);
    engine.Execute(type,out,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero);
    return out;
  }
  function offset(path,distance) {
    const engine=new C.ClipperOffset(2,.001*scale),out=[];
    if(!C.Clipper.Orientation(path))path=[...path].reverse();
    engine.AddPath(path,C.JoinType.jtMiter,C.EndType.etClosedPolygon);
    engine.Execute(out,distance*scale);return out;
  }
  function build(objects,options={}) {
    const thickness=options.thickness??.2;
    if(!Number.isFinite(thickness)||thickness<.03||thickness>1.2)throw Error('벽 두께는 30~1200mm로 설정하세요.');
    const bands=[],cuts=[],symbols=[],warnings=[],seen=new Set();
    let openingCount=0,roomCount=0;
    for(const obj of objects) {
      if(obj.type==='shared'&&options.includeShared===false)continue;
      if(!obj.vertices||obj.vertices.length<3)continue;
      const path=toPath(obj.vertices),outer=offset(path,thickness/2),inner=offset(path,-thickness/2);
      if(!inner.length)warnings.push('벽 두께에 비해 좁은 공간 '+(obj.name||obj.id||''));
      bands.push(...clip(outer,inner,C.ClipType.ctDifference));roomCount++;
      for(const opening of obj.openings||[]) {
        const [a,b]=opening.edge,length=Math.hypot(b.x-a.x,b.y-a.y);if(length<.001)continue;
        const u={x:(b.x-a.x)/length,y:(b.y-a.y)/length},n={x:-u.y,y:u.x};
        const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        const ends=[a,b].map(p=>Math.round(p.x*10000)+','+Math.round(p.y*10000)).sort();
        const key=[opening.kind,...ends].join(':');
        if(seen.has(key))continue;seen.add(key);openingCount++;
        const half=thickness/2+.0001;
        cuts.push(toPath([{x:a.x+n.x*half,y:a.y+n.y*half},{x:a.x-n.x*half,y:a.y-n.y*half},
          {x:b.x-n.x*half,y:b.y-n.y*half},{x:b.x+n.x*half,y:b.y+n.y*half}]));
        if(opening.kind==='window') {
          for(const distance of [-thickness/4,thickness/4])symbols.push({layer:'WINDOW',closed:false,points:[
            {x:a.x+n.x*distance,y:a.y+n.y*distance},{x:b.x+n.x*distance,y:b.y+n.y*distance}]});
        } else {
          const leaf={x:a.x+n.x*length,y:a.y+n.y*length};
          symbols.push({layer:'DOOR',closed:false,points:[a,leaf]});
          const arc=Array.from({length:13},(_,i)=>{
            const angle=i*Math.PI/24;
            return {x:a.x+length*(u.x*Math.cos(angle)+n.x*Math.sin(angle)),y:a.y+length*(u.y*Math.cos(angle)+n.y*Math.sin(angle))};
          });
          symbols.push({layer:'DOOR',closed:false,points:arc});
        }
      }
    }
    const merged=clip(bands,[],C.ClipType.ctUnion);
    const walls=cuts.length?clip(merged,clip(cuts,[],C.ClipType.ctUnion),C.ClipType.ctDifference):merged;
    return {walls:walls.map(fromPath),symbols,warnings,roomCount,openingCount,thickness};
  }
  return {build};
});
