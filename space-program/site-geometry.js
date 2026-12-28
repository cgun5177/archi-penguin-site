"use strict";
const siteGeometry=(()=>{
  const units = {
    1:{label:"인치 (in)",factor:.0254},2:{label:"피트 (ft)",factor:.3048},
    4:{label:"밀리미터 (mm)",factor:.001},5:{label:"센티미터 (cm)",factor:.01},
    6:{label:"미터 (m)",factor:1},7:{label:"킬로미터 (km)",factor:1000},
    10:{label:"야드 (yd)",factor:.9144},14:{label:"데시미터 (dm)",factor:.1},
    21:{label:"미국 측량 피트 (US ft)",factor:1200/3937}
  };
  const validPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=1e8&&Math.abs(p.y)<=1e8;
  function extent(points) {
    let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
    for(const p of points) {x=Math.min(x,p.x);y=Math.min(y,p.y);r=Math.max(r,p.x);b=Math.max(b,p.y);}
    return Number.isFinite(x)?{x,y,r,b}:null;
  }
  function union(rectangles) {
    return extent(rectangles.filter(Boolean).flatMap(box=>[{x:box.x,y:box.y},{x:box.r,y:box.b}]));
  }
  function outlineArea(vertices) {
    if(vertices.length<3)return 0;
    const origin=vertices[0];
    let total=0;
    for(let i=1;i<vertices.length-1;i++) {
      const p=vertices[i],q=vertices[i+1];
      total+=(p.x-origin.x)*(q.y-origin.y)-(p.y-origin.y)*(q.x-origin.x);
    }
    return Math.abs(total)/2;
  }
  function isInside(point,loop) {
    let inside=false;
    for(let i=0;i<loop.length;i++) {
      const a=loop[i],b=loop[(i+1)%loop.length];
      if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
  }
  function edgeDistance(p,a,b) {
    const x=b.x-a.x,y=b.y-a.y,denominator=x*x+y*y;
    const t=denominator?Math.min(1,Math.max(0,((p.x-a.x)*x+(p.y-a.y)*y)/denominator)):0;
    return Math.hypot(a.x+t*x-p.x,a.y+t*y-p.y);
  }
  function rectangleFits(box,loop) {
    const corners=[{x:box.x,y:box.y},{x:box.r,y:box.y},{x:box.r,y:box.b},{x:box.x,y:box.b}];
    return polygonFits(corners,loop);
  }
  function polygonFits(corners,loop) {
    const edges=loop.map((a,i)=>[a,loop[(i+1)%loop.length]]);
    const samples=[...corners,...corners.map((a,i)=>{
      const b=corners[(i+1)%corners.length];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    })];
    if(samples.some(p=>!isInside(p,loop)&&!edges.some(([a,b])=>edgeDistance(p,a,b)<1e-7)))return false;
    const sign=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
    return !corners.some((a,i)=>{
      const b=corners[(i+1)%corners.length];
      return edges.some(([c,d])=>sign(a,b,c)*sign(a,b,d)<-1e-10&&sign(c,d,a)*sign(c,d,b)<-1e-10);
    });
  }
  function findRoomPosition(room,loop,occupied) {
    const frame=extent(loop), right=frame.r-room.w, bottom=frame.b-room.h;
    if(right<frame.x||bottom<frame.y)return null;
    const steps=(low,high,desired)=>{
      const values=[Math.min(high,Math.max(low,desired))];
      for(let i=0;i<=16;i++)values.push(low+(high-low)*i/16);
      return [...new Set(values)].sort((a,b)=>Math.abs(a-desired)-Math.abs(b-desired));
    };
    const xs=steps(frame.x,right,room.x),ys=steps(frame.y,bottom,room.y);
    for(const y of ys)for(const x of xs) {
      const box={x,y,r:x+room.w,b:y+room.h};
      if(!occupied.some(o=>box.x<o.r&&box.r>o.x&&box.y<o.b&&box.b>o.y) && rectangleFits(box,loop))return {x,y};
    }
    return null;
  }
  function findOutline(paths,p,tolerance) {
    let nearest=null, distance=tolerance, inner=null, minArea=Infinity;
    for(const line of paths) {
      const points=line.points;
      if(!line.closed||points.length<3||points.length>2000)continue;
      const box=extent(points);
      if(p.x<box.x-tolerance||p.x>box.r+tolerance||p.y<box.y-tolerance||p.y>box.b+tolerance)continue;
      for(let i=0;i<points.length;i++) {
        const candidate=edgeDistance(p,points[i],points[(i+1)%points.length]);
        if(candidate<distance) {nearest=points;distance=candidate;}
      }
      if(isInside(p,points)) {
        const area=outlineArea(points);
        if(area>.001&&area<minArea){minArea=area;inner=points;}
      }
    }
    return nearest||inner;
  }
  function cadSite(data,unitCode,label) {
    if(!Object.hasOwn(units,unitCode))throw Error("도면 단위를 먼저 선택하세요.");
    const {factor}=units[unitCode];
    const envelope=union(data.paths.map(line=>extent(line.points)));
    if(!envelope)throw Error("DWG에서 사용할 선을 찾지 못했습니다.");
    const center={x:(envelope.x+envelope.r)/2,y:(envelope.y+envelope.b)/2};
    const paths=data.paths.map(line=>({...line,points:line.points.map(p=>({
      x:Math.round((p.x-center.x)*factor*10000)/10000,
      y:Math.round((center.y-p.y)*factor*10000)/10000
    }))}));
    const normalized=read({...data,kind:"dwg",label,unitCode,origin:{x:center.x*factor,y:center.y*factor},paths});
    if(!normalized)throw Error("도면의 좌표나 치수를 불러올 수 없습니다. 사용 단위를 확인하세요.");
    return normalized;
  }
  function read(value) {
    if(!value||!["map","dwg"].includes(value.kind)||typeof value.label!=="string"||
      !Array.isArray(value.paths)||value.paths.length>12000)return undefined;
    let count=0;
    for(const path of value.paths) {
      if(!path||typeof path.layer!=="string"||!Array.isArray(path.points)||path.points.length<2||
        (count+=path.points.length)>140000||!path.points.every(validPoint))return undefined;
    }
    const polygon=vertices=>Array.isArray(vertices)&&vertices.length>=3&&vertices.length<=2000&&vertices.every(validPoint)&&outlineArea(vertices)>.001;
    const paths=value.paths;
    const frame=polygon(value.frame)?value.frame:undefined;
    const boundary=polygon(value.boundary)?value.boundary:undefined;
    let parcels;
    if(value.parcels!==undefined) {
      if(!Array.isArray(value.parcels)||value.parcels.length<1||value.parcels.length>50||
        value.parcels.some(parcel=>!parcel||typeof parcel.pnu!=='string'||!/^\d{19}$/.test(parcel.pnu)||typeof parcel.label!=='string'||!polygon(parcel.boundary))||
        new Set(value.parcels.map(parcel=>parcel.pnu)).size!==value.parcels.length)return undefined;
      parcels=value.parcels.map(parcel=>({pnu:parcel.pnu,label:parcel.label.slice(0,240),boundary:parcel.boundary}));
      if(!boundary)return undefined;
    } else if(boundary&&typeof value.parcelId==='string'&&/^\d{19}$/.test(value.parcelId))parcels=[{pnu:value.parcelId,label:value.label.slice(0,240),boundary}];
    const bounds=frame?extent(frame):union(paths.map(path=>extent(path.points)));
    if(!bounds&&!boundary)return undefined;
    const origin=validPoint(value.origin)?value.origin:undefined;
    return {kind:value.kind,label:value.label.slice(0,240),paths,frame,boundary,parcels,bounds:bounds||extent(boundary),origin,
      parcelId:parcels?.length===1?parcels[0].pnu:parcels?.length>1?undefined:typeof value.parcelId==="string"&&/^\d{19}$/.test(value.parcelId)?value.parcelId:undefined,
      unitCode:Object.hasOwn(units,value.unitCode)?value.unitCode:undefined,
      coordinates:Array.isArray(value.coordinates)&&value.coordinates.length===2&&value.coordinates.every(Number.isFinite)?value.coordinates:undefined,
      radius:Number.isInteger(value.radius)?value.radius:undefined,
      failures:Number.isInteger(value.failures)?value.failures:0,
      skipped:Array.isArray(value.skipped)?value.skipped.filter(type=>typeof type==="string").slice(0,100):[],
      hiddenLayers:Array.isArray(value.hiddenLayers)?value.hiddenLayers.filter(layer=>typeof layer==="string").slice(0,12000):[],
      hidden:value.hidden===true,truncated:value.truncated===true};
  }
  return {units,extent,union,outlineArea,isInside,rectangleFits,polygonFits,findRoomPosition,findOutline,cadSite,read};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=siteGeometry;

