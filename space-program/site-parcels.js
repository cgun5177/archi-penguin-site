"use strict";
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('clipper-lib'),require('./site-geometry.js'));
  else root.siteParcels=factory(root.ClipperLib,siteGeometry);
})(typeof globalThis!=='undefined'?globalThis:this,function(C,geometry){
  const scale=1000;
  function mergeBoundaries(boundaries) {
    const paths=boundaries.map(points=>{
      if(!Array.isArray(points)||points.length<3||points.length>2000||!points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=1e8&&Math.abs(p.y)<=1e8))throw Error('필지 경계 좌표를 확인하세요.');
      const path=points.map(p=>({X:Math.round(p.x*scale),Y:Math.round(p.y*scale)}));
      return C.Clipper.Orientation(path)?path:path.reverse();
    });
    const engine=new C.Clipper(),result=[];
    engine.StrictlySimple=true;
    engine.AddPaths(paths,C.PolyType.ptSubject,true);
    engine.Execute(C.ClipType.ctUnion,result,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero);
    if(result.length!==1)throw Error('필지들이 하나의 면으로 이어지지 않거나 내부에 빈 영역이 있습니다. 서로 붙은 필지를 추가하세요. 틈·도로·다른 필지는 자동으로 메우지 않습니다.');
    const boundary=C.Clipper.CleanPolygon(result[0],.01).map(p=>({x:p.X/scale,y:p.Y/scale}));
    if(boundary.length>2000||geometry.outlineArea(boundary)<=.001)throw Error('통합 대지 경계가 너무 복잡하거나 면적이 올바르지 않습니다.');
    return boundary;
  }
  function entries(site) {
    if(site?.parcels?.length)return site.parcels;
    return site?.parcelId&&site.boundary?[{pnu:site.parcelId,label:site.label,boundary:site.boundary}]:[];
  }
  function rebuild(site,parcels) {
    const boundary=mergeBoundaries(parcels.map(parcel=>parcel.boundary));
    const next=geometry.read({...site,parcels,boundary,parcelId:parcels.length===1?parcels[0].pnu:undefined,
      label:parcels.length===1?parcels[0].label:parcels.length+'개 필지 통합 대지'});
    if(!next)throw Error('통합 대지를 저장할 수 없습니다.');return next;
  }
  function append(site,incoming) {
    const parcels=entries(site),added=entries(incoming);
    if(site?.kind!=='map'||!parcels.length||!site.coordinates||added.length!==1)throw Error('먼저 필지 검색으로 기준 필지를 불러온 뒤 추가하세요.');
    if(!incoming.coordinates||site.coordinates.some((value,i)=>Math.abs(value-incoming.coordinates[i])>1e-10))throw Error('필지의 좌표 기준이 다릅니다. 현재 대지에 필지 추가로 다시 검색하세요.');
    if(parcels.length>=50)throw Error('필지는 최대 50개까지 함께 사용할 수 있습니다.');
    if(parcels.some(parcel=>parcel.pnu===added[0].pnu))throw Error('이미 추가된 필지입니다.');
    return rebuild(site,[...parcels,...added]);
  }
  function remove(site,pnu) {
    const parcels=entries(site),remaining=parcels.filter(parcel=>parcel.pnu!==pnu);
    if(remaining.length===parcels.length)throw Error('제거할 필지를 찾지 못했습니다.');
    if(!remaining.length)throw Error('마지막 필지는 대지 경계 해제 또는 대지 제거로 정리하세요.');
    return rebuild(site,remaining);
  }
  return {mergeBoundaries,entries,append,remove};
});
