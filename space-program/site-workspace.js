"use strict";
const siteWorkspace=(()=>{
  const credit="© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap";
  const mapStyles={
    "공원·녹지":["#e4e5dc","#c6c8bb"],"하천·수면":["#deebef","#a9c5ce"],
    "건물 윤곽":["#e0deda","#ada9a3"]
  };
  const boundaryColor="#a83720";
  let draftDwg, mapChoice, request, cachedSite, cachePaths, lastLayersSite;
  const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes("Files");
  // 공개판: 로컬 서버 대신 browser-api.js가 처리합니다.
  async function api(route,body,signal) {
    if(!window.spaceApi)throw Error("조회 기능을 불러오지 못했습니다. 페이지를 새로고침해 주세요.");
    return window.spaceApi(route,body,signal);
  }
  function status(text) {$("siteStatus").textContent=text;}
  function tab(mode) {
    const address=mode==="address";
    $("siteAddressPanel").hidden=!address;
    $("siteDwgPanel").hidden=address;
    $("siteAddressTab").setAttribute("aria-pressed",String(address));
    $("siteDwgTab").setAttribute("aria-pressed",String(!address));
    status("");
  }
  function open(mode="address") {
    tab(mode);
    if(!$("siteDialog").open)$("siteDialog").showModal();
  }
  function beginRequest() {
    request?.abort();
    request=new AbortController();
    return request;
  }
  function mapButtons(results,pointOnly=false) {
    const box=$("siteResults");
    box.replaceChildren();
    for(const result of results) {
      const button=element("button",undefined,"siteResult");
      button.type="button";
      button.append(element("strong",result.name),
        element("small",[result.approximate?"도로 주변 · 건물 번호 미확인":"",result.location].filter(Boolean).join(" · ")));
      button.onclick=()=>loadMap({...result,cadastral:!pointOnly&&result.cadastral,addressSearch:!pointOnly});
      box.append(button);
    }
  }
  async function findAddress(event) {
    event.preventDefault();
    const pointOnly=event.submitter?.id==="sitePointButton";
    const query=$("siteQuery").value.trim();
    if(!query)return;
    const pair=query.match(/^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/);
    mapButtons([]);mapChoice=null;
    if(pair) {
      const lat=Number(pair[1]),lon=Number(pair[2]);
      if(Math.abs(lat)>80||Math.abs(lon)>180) {status("좌표 범위를 확인하세요. 위도 ±80°, 경도 ±180°를 지원합니다.");return;}
      await loadMap({name:"좌표로 지정한 대지",location:lat.toFixed(5)+", "+lon.toFixed(5),lat,lon});
      return;
    }
    const task=beginRequest();
    status("주소를 검색하는 중입니다.");
    try {
      const response=await api("/site/search",{query,pointOnly},task.signal);
      if(task.signal.aborted)return;
      mapButtons(response.results,pointOnly);
      status(response.results.length?(pointOnly?"표시할 위치를 선택하세요.":"경계를 불러올 주소를 선택하세요."):
        (pointOnly?"지도 검색 결과가 없습니다. 위도, 경도를 입력해 보세요.":"일치하는 필지 주소가 없습니다. 도로명과 건물 번호 또는 동·리와 지번을 확인해 주세요."));
    } catch(error){if(!task.signal.aborted)status(error.message);}
  }
  async function loadMap(result) {
    const task=beginRequest(),owner=project,radius=Number($("siteRadius").value);
    const append=$('siteLoadMode').value==='append',baseSite=project.site;
    if(append&&(!result.cadastral||!siteParcels.entries(baseSite).length||baseSite.kind!=='map')) {
      status('먼저 필지 검색으로 기준 필지를 불러오세요. 필지 추가에는 정확한 지번 주소가 필요합니다.');return;
    }
    if(result.addressSearch&&!result.cadastral) {
      status("브이월드에서 확인된 주소가 필요합니다. 브이월드 인증 설정을 확인하거나 정확한 지번 주소로 다시 검색하세요.");
      return;
    }
    status(result.cadastral?"브이월드에서 필지 경계를 불러오는 중입니다.":"선택한 좌표 주변 지도를 불러오는 중입니다.");
    try {
      const data=await api("/site/map",{lat:result.lat,lon:result.lon,radius,parcel:result.cadastral===true,pnu:result.pnu,
        referenceCoordinates:append?baseSite.coordinates:undefined},task.signal);
      if(task.signal.aborted||owner!==project)return;
      const site=siteGeometry.read({...data,kind:"map",label:result.name,
        coordinates:data.coordinates||[result.lat,result.lon],radius});
      if(result.cadastral&&(!site?.parcelId||!site.boundary||!validSharedShape(site.boundary)))throw Error("사용할 수 있는 필지 경계를 받지 못했습니다.");
      if(!site)throw Error("현재 범위에서 사용할 배경을 찾지 못했습니다.");
      if(append) {
        if(project.site!==baseSite){status('대지가 변경되어 추가를 취소했습니다. 다시 검색하세요.');return;}
        const combined=siteParcels.append(baseSite,site);
        project.site=combined;mapChoice=null;stopDraw();commit();fitSite();
        status(result.name+' 추가 완료 · 총 '+combined.parcels.length+'필지 · 통합 면적 '+areaText(siteGeometry.outlineArea(combined.boundary))+' · 다음 인접 필지를 계속 검색할 수 있습니다.');
        message(combined.label+' · 설계용 통합 경계');return;
      }
      mapChoice=result;
      applySite(site);
    } catch(error){if(!task.signal.aborted)status(error.message);}
  }
  async function readDwg(file) {
    if(!file)return;
    open("dwg");
    draftDwg=null;
    $("dwgReady").hidden=true;
    const extension=file.name.match(/\.(dxf)$/i)?.[1].toLowerCase();
    if(!extension){status("DXF 파일을 선택하세요. DWG는 CAD에서 텍스트(ASCII) DXF로 저장한 뒤 불러와 주세요.");return;}
    if(file.size>25*1024*1024){status("CAD 파일은 최대 25MB까지 불러올 수 있습니다.");return;}
    const task=beginRequest(),owner=project;
    status(extension.toUpperCase()+"의 모델 공간을 읽는 중입니다.");
    try {
      const data=await api("/site/"+extension,file,task.signal);
      if(task.signal.aborted)return;
      draftDwg={data,fileName:file.name,owner};
      const unit=$("siteDwgUnit");
      unit.value=Object.hasOwn(siteGeometry.units,data.unitCode)?String(data.unitCode):"";
      $("dwgSummary").textContent=file.name+" · "+format(data.paths.length)+"개 선"+
        (unit.value?" · 도면 머리말 단위를 선택했습니다.":" · 원본 단위를 직접 선택하세요.");
      $("dwgReady").hidden=false;
      $("applyDwg").disabled=!unit.value;
      status(["원본 단위를 확인하고 아래 적용 버튼을 누르세요.",data.truncated?"도면 규모 제한으로 일부 선을 생략했습니다.":"",
        data.skipped.length?"가져오지 못한 객체 유형: "+data.skipped.join(", "):""].filter(Boolean).join(" "));
    } catch(error){if(!task.signal.aborted)status(error.message);}
  }
  function applyDwg() {
    if(!draftDwg||draftDwg.owner!==project||!$("siteDwgUnit").value)return;
    try {
      const site=siteGeometry.cadSite(draftDwg.data,Number($("siteDwgUnit").value),draftDwg.fileName);
      if(site.paths.length===1&&site.paths[0].closed&&site.paths[0].points.length<=2000&&validSharedShape(site.paths[0].points)) {
        site.boundary=site.paths[0].points;
      }
      applySite(site);
    } catch(error){status(error.message);}
  }
  function applySite(site) {
    if(project.site&&!confirm("현재 대지 배경을 새 배경으로 바꿀까요? 배치한 실과 공용면적은 그대로 둡니다.")) {
      status("현재 대지 배경을 유지했습니다.");return;
    }
    project.site=site;
    stopDraw();commit();fitSite();
    $("siteDialog").close();
    const partial=site.failures?" 일부 지도 자료를 받지 못했습니다.":site.truncated?" 일부 선은 생략되었습니다.":"";
    message(site.label+" 대지를 불러왔습니다."+partial);
  }
  function fitSite() {
    if(!project.site)return;
    fit(project.site.boundary?siteGeometry.extent(project.site.boundary):project.site.bounds);
  }
  function setOutline(vertices) {
    if(!project.site||vertices.length>2000||!validSharedShape(vertices)) {
      message("닫힌 대지 경계에 자기 교차 또는 잘못된 점이 있습니다.");return false;
    }
    delete project.site.parcelId;
    delete project.site.parcels;
    project.site.boundary=vertices.map(p=>({x:p.x,y:p.y}));
    stopDraw();commit();message("대지 경계 "+areaText(siteGeometry.outlineArea(vertices))+"를 지정했습니다.");
    return true;
  }
  function pickOutline(p) {
    const site=project.site;
    if(!site||site.hidden)return false;
    const hidden=new Set(site.hiddenLayers);
    const vertices=siteGeometry.findOutline(site.paths.filter(line=>!hidden.has(line.layer)),p,9/view.s);
    if(!vertices) {message("닫힌 폴리라인의 선 또는 내부를 클릭하세요. 열린 선은 직접 그리기로 연결할 수 있습니다.");return false;}
    return setOutline(vertices);
  }
  function layers(site) {
    if(lastLayersSite===site)return;
    lastLayersSite=site;
    const list=$("siteLayerList");
    list.replaceChildren();
    if(!site)return;
    const hidden=new Set(site.hiddenLayers);
    const names=[...new Set(site.paths.map(path=>path.layer))].sort((a,b)=>a.localeCompare(b));
    for(const name of names) {
      const label=element("label",name);
      const input=element("input");
      input.type="checkbox";input.checked=!hidden.has(name);
      input.onchange=()=>{
        const next=new Set(site.hiddenLayers);
        input.checked?next.delete(name):next.add(name);
        site.hiddenLayers=[...next];persist();paint();
      };
      label.append(input);list.append(label);
    }
  }
  function update() {
    const site=project.site, label=$("siteBadgeName"),badge=$("siteBadge");
    badge.hidden=$("siteControls").hidden=!site;
    layers(site);
    $('parcelList').replaceChildren();
    if(!site)return;
    const parcels=siteParcels.entries(site);
    $('addParcel').disabled=site.kind!=='map'||!parcels.length;
    if(parcels.length) {
      $('parcelList').append(element('strong',parcels.length+'필지 · 설계용 대지'));
      for(const parcel of parcels) {
        const row=element('div',undefined,'parcelRow');
        row.append(element('span',parcel.label+' · '+areaText(siteGeometry.outlineArea(parcel.boundary))));
        const law=element('button','법규');law.type='button';law.onclick=()=>openParcelRegulations(parcel.pnu);row.append(law);
        if(parcels.length>1) {
          const remove=element('button','제외');remove.type='button';remove.setAttribute('aria-label',parcel.label+' 통합 대지에서 제외');
          remove.onclick=()=>{
            request?.abort();
            try {project.site=siteParcels.remove(project.site,parcel.pnu);stopDraw();commit();fitSite();message(parcel.label+' 필지를 통합 대지에서 제외했습니다. 배치한 실은 유지됩니다.');}
            catch(error){message(error.message);}
          };row.append(remove);
        }
        $('parcelList').append(row);
      }
    }
    const point=site.coordinates?.map(n=>n.toFixed(5)).join(", ");
    $("siteInfo").textContent=(site.kind==="map"?`주소 주변 · ${point} · ±${site.radius}m`:
      `CAD 도면 · ${siteGeometry.units[site.unitCode]?.label||"미터"} · ${format(site.paths.length)}개 선`)+
      (site.skipped.length?" · 일부 객체 표시 제외":"");
    $("siteVisible").checked=!site.hidden;
    $("chooseOutline").hidden=site.kind!=="dwg";
    $("chooseOutline").disabled=site.hidden||!site.paths.some(line=>line.closed);
    $("clearSiteOutline").disabled=!site.boundary;
    label.textContent=site.label;
    badge.toggleAttribute("data-boundary",Boolean(site.boundary));
    const eum=$("siteEumLink");
    eum.hidden=!site.parcelId;
    if(site.parcelId) {
      const pnu=site.parcelId;
      const params=new URLSearchParams({add:"land",isNoScr:"script",mode:"search",pnu,s_type:"1",
        selSido:pnu.slice(0,2),selSgg:pnu.slice(2,5),selUmd:pnu.slice(5,9),selRi:pnu.slice(8,10),
        landGbn:pnu[10],bobn:String(Number(pnu.slice(11,15))),bubn:String(Number(pnu.slice(15))),selGbn:"umd"});
      eum.href="https://www.eum.go.kr/web/ar/lu/luLandDet.jsp?"+params;
    }
    const areaLabel=site.boundary?(parcels.length>1?'통합 '+parcels.length+'필지 · ':site.parcelId?"지적 경계 ":"경계 ")+areaText(siteGeometry.outlineArea(site.boundary)):"작업 범위 · 경계 미지정";
    const outside=site.boundary?project.objects.filter(obj=>obj.type==="room"&&!siteGeometry.polygonFits(objectVertices(obj),site.boundary)).length:0;
    $("siteBadgeInfo").textContent=areaLabel+(outside?" · 경계 밖으로 나온 실 "+outside+"개":"")+(site.parcelId?" · 브이월드 연속지적도":"")+(site.kind==="map"&&site.paths.length?" · "+credit:"");
  }
  function pathFor(points,closed) {
    const result=new Path2D();
    result.moveTo(points[0].x,points[0].y);
    for(const p of points.slice(1))result.lineTo(p.x,p.y);
    if(closed)result.closePath();
    return result;
  }
  function groups(site) {
    if(cachedSite===site)return cachePaths;
    cachedSite=site;
    const grouped=new Map();
    for(const line of site.paths) {
      const key=line.layer;
      const group=grouped.get(key)||{fill:new Path2D(),edges:new Path2D(),roads:new Map()};
      const shape=pathFor(line.points,line.closed);
      if(site.kind==="map"&&key==="도로"&&!line.closed) {
        const width=Number.isFinite(line.roadWidth)?Math.max(1.5,Math.min(20,line.roadWidth)):6;
        const streets=group.roads.get(width)||new Path2D();
        streets.addPath(shape);
        group.roads.set(width,streets);
      } else {
        group.edges.addPath(shape);
        if(line.closed)group.fill.addPath(shape);
      }
      grouped.set(key,group);
    }
    cachePaths=grouped;
    return grouped;
  }
  function paintBackground(context,v) {
    const site=project.site;
    if(!site||site.hidden)return;
    context.save();
    context.translate(v.x,v.y);context.scale(v.s,v.s);
    if(site.frame) {
      const frame=pathFor(site.frame,true);
      context.clip(frame);
      context.fillStyle="#f2f1ee";context.fill(frame);
    }
    const visible=groups(site), hidden=new Set(site.hiddenLayers);
    const order=site.kind==="map"?["공원·녹지","하천·수면","도로","건물 윤곽"]:[...visible.keys()];
    context.lineWidth=1/v.s;
    context.lineJoin="round";
    for(const key of order) {
      const data=visible.get(key);
      if(!data||hidden.has(key))continue;
      if(site.kind==="map"&&key==="도로") {
        paintRoads(context,data,v.s);
        continue;
      }
      const [fill,stroke]=mapStyles[key]||[null,"#84807a"];
      if(fill&&site.kind==="map"){context.fillStyle=fill;context.fill(data.fill);}
      context.strokeStyle=stroke;context.stroke(data.edges);
    }
    if(site.kind==="map"&&!site.boundary) {
      context.beginPath();context.arc(0,0,4/v.s,0,Math.PI*2);
      context.fillStyle="#a83720";context.fill();context.strokeStyle="#fff";context.stroke();
    }
    context.restore();
    if(site.boundary) {
      context.save();
      path(context,site.boundary,v,true);
      context.fillStyle="rgba(168,55,32,.10)";
      context.fill();
      context.restore();
    }
  }
  function paintRoads(context,data,scale) {
    context.save();
    context.lineCap="round";
    context.fillStyle="#fbfaf8";context.fill(data.fill);
    context.strokeStyle="#928e88";context.stroke(data.edges);
    for(const [color,casing] of [["#928e88",true],["#fbfaf8",false]]) {
      context.strokeStyle=color;
      for(const [metres,shape] of data.roads) {
        const surface=Math.max(metres<3?1.4:3,metres*scale);
        context.lineWidth=(surface+(casing?(metres<3?1.5:2.4):0))/scale;
        context.stroke(shape);
      }
    }
    context.restore();
  }
  function paintOutline(context,v) {
    const site=project.site;
    if(!site?.boundary)return;
    context.save();
    context.lineJoin="round";
    context.setLineDash([18,5,2,5,2,5]);
    context.lineCap="butt";
    path(context,site.boundary,v,true);
    context.lineWidth=6.5;context.strokeStyle="#fff9ef";context.stroke();
    context.lineWidth=3;context.strokeStyle=boundaryColor;context.stroke();
    context.restore();
  }
  function regulationLink(label,url) {
    const link=element("a",label);
    link.href=url;link.target="_blank";link.rel="noopener noreferrer";
    return link;
  }
  function lawReference(item) {
    const section=/^제\s*\d+조(?:의\d+)?$/.test(item.article)?"/"+encodeURIComponent(item.article.replace(/\s+/g,"")):"";
    const category=item.law.includes("조례")?"자치법규":"법령";
    return regulationLink(item.law+" "+item.article,"https://www.law.go.kr/"+category+"/"+encodeURIComponent(item.law.replace(/\s+/g,""))+section);
  }
  function appendLawReferences(parent,items,label) {
    if(!items?.length)return;
    const details=element("details",undefined,"regulationReferences");
    details.append(element("summary",label||"관련 법령 "+items.length+"건"));
    const list=element("ul");
    for(const item of items) {
      const row=element("li");
      if(item.subject)row.append(element("span",item.subject));
      row.append(lawReference(item));list.append(row);
    }
    details.append(list);parent.append(details);
  }
  function groupOneLine(group) {
    const subjects=[...new Set(group.articles.map(item=>item.subject.replace(/^\(|\)$/g,"")).filter(Boolean))];
    const relevant=subjects.filter(subject=>/건축제한|건축할 수 없는|건폐율|용적률|건축선|대지안의 공지|높이|도로|개발행위|가축사육/.test(subject));
    return (relevant.length?relevant:subjects).slice(0,3).join(" · ")||"지정에 따른 관련 조문이 확인되었습니다.";
  }
  function showRegulations(data,useResult) {
    const box=$("regulationsResults");
    box.replaceChildren();
    box.append(element("h3",data.address));
    const meta=element("div",undefined,"regulationMeta");
    meta.append(element("span","PNU "+data.pnu));
    const intendedUse=project.intendedUse?.trim();
    if(intendedUse)meta.append(element("span","계획 용도 "+intendedUse));
    if(data.landType)meta.append(element("span","지목 "+data.landType));
    if(data.area)meta.append(element("span","토지이음 면적 "+data.area));
    box.append(meta);
    const insight=data.insights||{},areaNumber=Number(String(data.area).replace(/[^\d.]/g,''));
    const dashboard=element('div',undefined,'parcelDashboard');
    const addMetric=(title,value,note)=>{const card=element('article');card.append(element('small',title),element('strong',value),element('span',note||''));dashboard.append(card);};
    const ratio=data.controls?.coverage?.[0];
    addMetric('대지 면적',data.area||'조회 중','토지이음 토지대장');
    addMetric('건폐율 · 용적률',ratio?ratio.coverage+' · '+ratio.floorAreaRatio:'자료 미수신',ratio?.zone||'');
    // "800% 600% (서울도심)"처럼 기준이 여럿이면 각각 계산해 범위로 보여 줍니다.
    const allowed=s=>{
      const rates=[...new Set([...String(s||'').matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map(m=>Number(m[1])))].sort((a,b)=>a-b);
      if(!areaNumber||!rates.length)return '자료 미수신';
      return [...new Set([rates[0],rates.at(-1)])].map(rate=>(areaNumber*rate/100).toLocaleString('ko-KR',{maximumFractionDigits:1})).join(' ~ ')+'㎡';
    };
    addMetric('조례 기준 건축면적',allowed(ratio?.coverage),'대지면적 × 건폐율 · 추가 규제 반영 전');
    addMetric('조례 기준 연면적',allowed(ratio?.floorAreaRatio),'용적률 산정 연면적 · 추가 규제 반영 전');
    addMetric('공시지가',insight.landPrice?insight.landPrice.toLocaleString('ko-KR')+'원/㎡':'조회 자료 없음',insight.landPriceDate||'브이월드');
    addMetric('주변 건물',insight.buildings!==undefined?insight.buildings.toLocaleString('ko-KR')+'동':'조회 자료 없음','대지 중심 ±500m 사각 범위'+(insight.buildingLimit?' · 1,000건 조회 한도':''));
    addMetric('평균 층수',insight.averageFloors?insight.averageFloors+'층':'층수 자료 없음','최고 '+(insight.maxFloors||'—')+'층 · 유효 표본 '+(insight.floorSamples||0)+'동');
    addMetric('대지 표고',Number.isFinite(insight.elevation)?insight.elevation+'m':'표고 조회 자료 없음','지형 모델 기준 · 현황측량과 차이 있음');
    const transit=insight.transit||{};
    addMetric('평균 준공연도',transit.averageYear?transit.averageYear+'년':'등록된 준공연도 없음',transit.yearSamples?'OSM '+transit.yearSamples+'개 표본 · 30년 이상 '+transit.oldRatio+'%':'OSM 준공연도 등록 표본 기준');
    const useLabels={residential:'주거',apartments:'공동주택',house:'단독주택',commercial:'상업',retail:'판매',industrial:'공업',office:'업무',school:'학교'};
    addMetric('주변 주용도',transit.mainUse?(useLabels[transit.mainUse.name]||transit.mainUse.name):'등록된 용도 없음',transit.mainUse?'OSM '+transit.mainUse.samples+'개 용도 표본 중 '+Math.round(transit.mainUse.count/transit.mainUse.samples*100)+'%':'OSM 등록 표본 기준');
    addMetric('가장 가까운 역',transit.station?transit.station.name+' '+transit.station.distance+'m':'역 검색 자료 없음','직선거리 · OSM 반경 5km 검색');
    addMetric('버스 정류장',Number.isFinite(transit.busStops)?transit.busStops+'곳':'교통 자료 미수신','반경 500m · OSM 등록 정류장');
    box.append(dashboard);
    if(insight.boundary?.length){
      const panel=element('section',undefined,'parcelFrontage');panel.append(element('h3','대지 변별 도로·건축선 검토'));
      const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
      const pts=insight.boundary,xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),minX=Math.min(...xs)-15,minY=Math.min(...ys)-15,w=Math.max(...xs)-minX+15,h=Math.max(...ys)-minY+15;
      svg.setAttribute('viewBox',`${minX} ${minY} ${w} ${h}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','필지 경계와 도로 인접 추정 변');
      const polygon=document.createElementNS(ns,'polygon');polygon.setAttribute('points',pts.map(p=>p.x+','+p.y).join(' '));polygon.setAttribute('fill','#f2f1ef');polygon.setAttribute('stroke','#635f5a');polygon.setAttribute('stroke-width','0.7');svg.append(polygon);
      for(const edge of insight.frontages||[]){const line=document.createElementNS(ns,'line');for(const [k,v] of Object.entries({x1:edge.a.x,y1:edge.a.y,x2:edge.b.x,y2:edge.b.y,stroke:'#a83720','stroke-width':1.5}))line.setAttribute(k,v);svg.append(line);const label=document.createElementNS(ns,'text');label.setAttribute('x',(edge.a.x+edge.b.x)/2);label.setAttribute('y',(edge.a.y+edge.b.y)/2-2);label.setAttribute('font-size','3');label.textContent='변 '+edge.edge;svg.append(label);}
      panel.append(svg);
      for(const edge of insight.frontages||[])panel.append(element('p',`변 ${edge.edge} · 경계 변 전체 길이 ${edge.length}m (접도 길이 미확정) · 지도 도로 표현 폭 ${edge.roadWidth}m · 법정 접도·후퇴 미판정`));
      panel.append(element('p','붉은 선은 지도 도로와 인접한 것으로 추정한 대지 변입니다. 도로 폭은 도로 등급별 지도 표현값이며, 표시된 변 전체 길이는 실제 접도 길이와 다를 수 있습니다. 이 그림은 확정 건축선이 아닙니다. 실제 지정 도로 경계와 별도 지정 건축선이 확보되면 후퇴 위치를 보정해야 합니다.','siteNote'));box.append(panel);
    }
    if(insight.error)box.append(element('p','주변 정보 조회: '+insight.error,'siteNote'));
    const controls=data.controls||{};
    box.append(element("h3","건축 규모 기준"));
    const metrics=element("div",undefined,"regulationMetrics");
    if(controls.coverage?.length)for(const item of controls.coverage) {
      const card=element("article",undefined,"regulationMetric");
      card.append(element("small",item.zone),element("strong","건폐율 상한 "+item.coverage),element("strong","용적률 상한 "+item.floorAreaRatio));
      metrics.append(card);
    } else metrics.append(element("p","토지이음 응답에서 건폐율·용적률 수치를 받지 못했습니다.","siteNote"));
    box.append(metrics);
    if(controls.checkedAt)box.append(element("p","토지이음 규제 법령 기준일 "+controls.checkedAt+" · 조례 분석 수치","siteNote"));
    const building=element("section",undefined,"regulationSetback");
    building.append(element("h3","건축선·높이·도로 조건"));
    building.append(element("p","토지이음이 제공한 조문 조건입니다. 한 조문에 여러 지역·용도·규모의 기준이 함께 포함될 수 있으므로 각 조건의 적용 범위를 확인하세요. 최신 조문과 부속 표·도면은 법령 링크에서 확인할 수 있습니다.","siteNote"));
    if(controls.error)building.append(element('p',controls.error,'regulationWarning'));
    const controlRow=(key,title,context,missing,extra=[])=>{
      const row=element('article',undefined,'regulationControlRow');
      row.append(element('strong',title),element('p',context));
      const pattern={buildingLine:/건축선|지구단위계획/,height:/고도|높이|경관지구|대공방어|군사|문화.*보존|지구단위계획|정비구역/,road:/도로|접도/}[key];
      // Additional parcel designations may require separate notices beyond the analysis tab.
      const designations=(data.designations||[]).flat().flatMap(text=>{
        let depth=0,start=0;const parts=[];
        for(let i=0;i<text.length;i++) {
          if(text[i]==='(')depth++;else if(text[i]===')')depth=Math.max(0,depth-1);
          if(text[i]===','&&!depth){parts.push(text.slice(start,i));start=i+1;}
        }
        parts.push(text.slice(start));return parts.map(part=>part.trim());
      }).filter(text=>pattern?.test(text));
      for(const designation of new Set(designations))row.append(element('p','필지 지정 현황: '+designation,'regulationFact'));
      for(const fact of key==='height'?controls.heightFacts||[]:[])row.append(element('p',fact.label+' · '+fact.value,'regulationFact'));
      const keys=[key,...extra],items=keys.flatMap(name=>controls[name]||[]);
      const zones=[...new Set(items.map(item=>item.zone).filter(Boolean))];
      if(zones.length)row.append(element('p','조회된 적용 지정: '+zones.join(' · '),'regulationFact'));
      for(const name of keys) {
        const status=controls.status?.[name];
        if(status?.state==='empty')row.append(element('p',name==='roadDefinition'?'도로의 정의: 토지이음에서 관련 조문을 받지 못했습니다. 건축법상 도로 지정 여부는 별도 확인해야 합니다.':'이 항목의 조문 목록을 받지 못했습니다. 제한이 없다는 뜻은 아닙니다.','siteNote'));
        if(status?.state==='failed')row.append(element('p','조회 실패: '+status.message+' · 재조회하거나 토지이음 원문을 확인하세요.','regulationWarning'));
        if(status?.checkedAt)row.append(element('small','토지이음 규제 법령 기준일 '+status.checkedAt));
      }
      if(!items.length&&!controls.error&&!keys.some(name=>controls.status?.[name]?.state==='failed'))row.append(element('p','관련 조문을 받지 못했습니다. 제한이 없다는 뜻은 아닙니다.','regulationWarning'));
      const seen=new Set();
      for(const item of items) {
        const id=JSON.stringify([item.law,item.article,item.zone,item.version]);if(seen.has(id))continue;seen.add(id);
        const card=element('section',undefined,'regulationRule');card.append(lawReference(item));
        if(item.subject)card.append(element('strong',item.subject));
        if(item.zone)card.append(element('small',item.zone+(item.version?' · 제공 조문 기준 '+item.version.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1.$2.$3'):'')));
        if(item.paragraphs?.length) {
          const content=item.paragraphs.filter(text=>!/^제\s*\d+조(?:의\d+)?\s*[（(][^）)]+[）)]$/.test(text));
          // Show complete conditions, including later numerical requirements and qualifications.
          if(!/적용 제외/.test(item.subject))for(const text of content.filter((text,i)=>i<2||/[0-9천백]\s*(?:미터|제곱미터|층)|상업지역|지구단위계획/.test(text))) {
            if(!/[┌│─]/.test(text))card.append(element('p',text));
          }
          const full=element('details',undefined,'regulationLawBody');
          full.append(element('summary','수집된 조문·별표 전체 · 조건·예외 확인'));
          for(const text of item.paragraphs)full.append(element(/[┌│─]/.test(text)?'pre':'p',text));
          if(item.source)full.append(regulationLink('토지이음 수집 원문',item.source));
          card.append(full);
        } else card.append(element('p','조문 본문 조회 실패: '+(item.detailError||'본문을 받지 못했습니다.')+' · 위 법령 링크에서 확인하세요.','regulationWarning'));
        row.append(card);
      }
      row.append(element('p','필지 판정에 필요한 자료: '+missing,'regulationPending'));building.append(row);
    };
    controlRow('buildingLine','건축선 위치',
      '아래 조문에서 도로 경계 기준, 소요 너비 미달 도로의 후퇴, 반대편 지형·모퉁이 및 별도 지정선의 조건을 확인할 수 있습니다. 확정 건축선 좌표는 제공되지 않았습니다.',
      '법정 도로 경계·지정 폭, 도로 반대편 현황, 모퉁이 형상, 건축선 지정 고시·지구단위계획 결정도. 지도상 도로 폭과 인접 추정 변만으로 후퇴선을 확정할 수 없습니다.');
    controlRow('height','높이 제한',
      controls.heightFacts?.length?'토지이음 분석표의 수치와 아래 조문 조건을 함께 검토하세요. 일조 이격거리와 최고높이는 서로 다른 기준입니다.':
      '필지별 확정 최고높이 수치는 분석표에서 확인되지 않았습니다. 아래에는 조회된 높이 규제의 종류와 실제 조문 조건을 표시합니다. 수치 미수신은 높이 제한이 없다는 뜻이 아닙니다.',
      '높이 지정 고시·지구단위계획의 해당 구역 수치, 계획 건물의 용도·높이·층수, 정북 방향과 인접대지 경계·레벨. 적용되는 기준을 모두 확인해야 허용 높이를 판단할 수 있습니다.');
    controlRow('road','도로 접도·도로의 정의',
      '접도 길이, 건물 규모에 따른 도로 조건, 막다른 도로 등의 기준을 조문 본문에서 확인할 수 있습니다. 지도상의 길이·도로 등급은 법정 접도 판정 자료가 아닙니다.',
      '건축법상 도로 지정 여부, 지정 폭·현황 폭, 대지와 도로가 실제로 접한 길이, 막다른 도로 길이, 계획 연면적·용도 및 예외 적용 여부. 도로대장·지정 공고와 측량 자료가 필요합니다.',['roadDefinition']);
    controlRow('buildingClearance','대지 안의 공지',
      '건축선 후퇴와 별도로 검토하는 이격 기준입니다. 조회된 조례 본문의 용도·규모 조건과 별표 위임 내용을 확인하세요.',
      '계획 용도·연면적·층수, 인접대지 경계, 해당 지자체 조례 별표의 용도별 이격거리. 수신된 별표는 펼쳐서 확인할 수 있습니다. 별표·부속 표가 누락된 항목은 원문 확인이 필요합니다.');
    box.append(building);
    if(intendedUse) {
      box.append(element("h3",intendedUse+" · 행위가능여부 요약"));
      if(useResult?.error)box.append(element("p","용도별 판정 조회 실패: "+useResult.error,"siteNote"));
      else if(!useResult?.matches?.length)box.append(element("p",useResult?.message||"토지이음 분석표에서 일치하는 세부 시설을 찾지 못했습니다.","siteNote"));
      else {
        const stats={가능:0,조건부:0,불가:0,"결과 확인":0};
        for(const item of useResult.matches)stats[item.status]=(stats[item.status]||0)+1;
        const summary=element("div",undefined,"useSummary");
        for(const key of ["가능","조건부","불가","결과 확인"])if(stats[key])summary.append(element("span",key+" "+stats[key]+"개","useStatus useStatus-"+key.replace(/\s+/g,"-")));
        box.append(summary);
        const chooser=element("details",undefined,"useChooser");
        chooser.append(element("summary","세부 시설 판정 선택 · "+useResult.matches.length+"개"));
        chooser.append(element("p","계획하는 세부 시설을 선택하면 해당 시설의 지정별 결과만 보여줍니다.","siteNote"));
        const select=element("select",undefined,"useFacilitySelect");
        const empty=element("option","세부 시설 선택");empty.value="";empty.disabled=true;empty.selected=true;select.append(empty);
        useResult.matches.forEach((item,index)=>{const option=element("option",item.name+" · "+item.status);option.value=String(index);select.append(option);});
        chooser.append(select);
        const detailResult=element("div",undefined,"useDetailContent");chooser.append(detailResult);
        select.addEventListener("change",async()=>{
          const item=useResult.matches[Number(select.value)];if(!item?.actionCodes)return;
          detailResult.replaceChildren(element("p","토지이음 상세 조건 조회 중…","siteNote"));
          try {
            const info=await api("/site/use-detail",{pnu:data.pnu,actionCodes:item.actionCodes});detailResult.replaceChildren();
            if(useResult.matches[Number(select.value)]!==item)return;
            for(const ground of info.rows) {
              const card=element("article",undefined,"useGround"),heading=element("div",undefined,"useVerdictHead");
              const statusClass=ground.status.includes("검색결과 없음")?"결과-확인":ground.status.includes("불가")?"불가":ground.status.includes("조건부")?"조건부":"가능";
              heading.append(element("strong",ground.zone),element("span",ground.status,"useStatus useStatus-"+statusClass));card.append(heading);
              if(ground.conditions.length)card.append(element("p",ground.conditions.join(" ")));
              if(ground.legalBasis.length&&ground.legalBasis[0]!=="내용이 없습니다.")card.append(element("small","근거: "+ground.legalBasis.join(" / ")));
              detailResult.append(card);
            }
            if(info.message)detailResult.append(element("p",info.message,"siteNote"));
          } catch(error) {detailResult.replaceChildren(element("p","상세 판정 조회 실패: "+error.message,"siteNote"));}
        });
        box.append(chooser);
      }
    }
    box.append(element("h3","지정 항목·법적 근거 요약"));
    for(const group of data.groups) {
      const row=element("article",undefined,"regulationGroup"),head=element("div",undefined,"regulationGroupHead");
      head.append(element("strong",group.title),element("span",group.articles.length+"개 근거"));row.append(head);
      row.append(element("p",groupOneLine(group),"regulationOneLine"));
      appendLawReferences(row,group.articles,"관련 법령·조례 "+group.articles.length+"건 보기");box.append(row);
    }
    const sources=element("div",undefined,"regulationSource");
    sources.append(regulationLink("토지이음 조회 원문",data.source));
    if(controls.source)sources.append(regulationLink("건폐율·용적률 근거 분석",controls.source+"#act_rusult"));
    box.append(sources);
    if(!data.groups.length)box.append(element("p","앱에서 조문 목록을 확인하지 못했습니다. 토지이음 원문을 열어 확인하세요.","siteNote"));
  }
  let regulationRequest;
  function beginRegulations() {
    regulationRequest?.abort();
    regulationRequest=new AbortController();
    $("regulationsCandidates").replaceChildren();
    $("regulationsResults").replaceChildren();
    $("regulationsStatus").textContent="조회 중입니다.";
    return regulationRequest.signal;
  }
  async function readRegulations(pnu) {
    const signal=beginRegulations();
    try {
      const data=await api("/site/regulations",{pnu},signal);
      if(signal.aborted)return;
      let useResult;
      if(project.intendedUse?.trim()) {
        try {useResult=await api("/site/use-analysis",{pnu,intendedUse:project.intendedUse.trim()},signal);}
        catch(error) {useResult={error:error.message};}
      }
      if(signal.aborted)return;
      showRegulations(data,useResult);
      const count=data.groups.reduce((n,g)=>n+g.articles.length,0);
      $("regulationsStatus").textContent=count?"토지이음 · 조문 참조 "+count+"건":"토지이음 · 필지 지정 현황";
    } catch(error) {if(!signal.aborted)$("regulationsStatus").textContent=error.message;}
  }
  async function findRegulations(event) {
    event.preventDefault();
    const query=$("regulationsQuery").value.trim();
    if(/^\d{19}$/.test(query)){await readRegulations(query);return;}
    const signal=beginRegulations();
    try {
      const data=await api("/site/search",{query},signal);
      if(signal.aborted)return;
      const matches=data.results.filter(hit=>hit.pnu);
      if(matches.length===1){await readRegulations(matches[0].pnu);return;}
      for(const hit of matches) {
        const button=element("button",undefined,"siteResult");
        button.type="button";
        button.append(element("strong",hit.name),element("small",hit.location));
        button.onclick=()=>readRegulations(hit.pnu);
        $("regulationsCandidates").append(button);
      }
      $("regulationsStatus").textContent=matches.length?"열람할 필지를 선택하세요.":"필지 고유번호가 확인되는 주소가 없습니다. 지번 또는 PNU를 입력해 주세요.";
    } catch(error) {if(!signal.aborted)$("regulationsStatus").textContent=error.message;}
  }
  function openParcelRegulations(pnu) {
    const dialog=$('regulationsDialog');
    $('regulationsQuery').value=pnu||'';
    $('regulationsCandidates').replaceChildren();$('regulationsResults').replaceChildren();$('regulationsStatus').textContent='';
    if(!dialog.open)dialog.showModal();
    if(pnu){readRegulations(pnu);return;}
    const parcels=siteParcels.entries(project.site);
    if(parcels.length>1) {
      $('regulationsStatus').textContent='통합 대지의 법규는 필지별로 확인하세요. 면적 합산으로 규제나 허용 규모가 통합 판정되는 것은 아닙니다.';
      for(const parcel of parcels) {
        const button=element('button',parcel.label,'siteResult');button.type='button';
        button.onclick=()=>readRegulations(parcel.pnu);$('regulationsCandidates').append(button);
      }
    }
  }
  function install() {
    const regulations=$("regulationsDialog");
    $("openRegulations").onclick=()=>openParcelRegulations(project.site?.parcelId);
    $("closeRegulations").onclick=()=>regulations.close();
    regulations.addEventListener("close",()=>{if(!regulations.open)regulationRequest?.abort();});
    $("regulationsForm").onsubmit=findRegulations;
    const unit=$("siteDwgUnit");
    const placeholder=element("option","단위 선택");
    placeholder.value="";
    unit.append(placeholder);
    for(const [code,definition] of Object.entries(siteGeometry.units)) {
      const option=element("option",definition.label);
      option.value=code;unit.append(option);
    }
    $("openSite").onclick=()=>{$("siteLoadMode").value="replace";open();};
    $("addParcel").onclick=()=>{$("siteLoadMode").value="append";mapChoice=null;$("siteResults").replaceChildren();open("address");status("추가할 인접 필지의 지번 주소를 검색하세요.");};
    $("closeSite").onclick=()=>$("siteDialog").close();
    $("siteDialog").addEventListener("close",()=>{if(!$("siteDialog").open)request?.abort();});
    $("siteAddressTab").onclick=()=>{request?.abort();tab("address");};
    $("siteDwgTab").onclick=()=>{request?.abort();tab("dwg");};
    $("siteSearchForm").onsubmit=findAddress;
    $("siteRadius").onchange=()=>{if(mapChoice&&!$("siteResults").children.length)loadMap(mapChoice);};
    $("siteDwgFile").onchange=e=>{const file=e.target.files[0];e.target.value="";readDwg(file);};
    $("siteDwgUnit").onchange=()=>$("applyDwg").disabled=!$("siteDwgUnit").value;
    $("applyDwg").onclick=applyDwg;
    $("dwgDrop").ondragover=e=>{if(hasFiles(e))e.preventDefault();};
    document.addEventListener("dragover",e=>{if(hasFiles(e))e.preventDefault();});
    document.addEventListener("drop",e=>{
      if(e.defaultPrevented||!e.dataTransfer?.files.length)return;
      e.preventDefault();
      readDwg(e.dataTransfer.files[0]);
    });
    $("fitSite").onclick=fitSite;
    $("chooseOutline").onclick=()=>beginDraw("site-pick","도면에서 대지로 사용할 닫힌 선 또는 선 내부를 클릭하세요.");
    $("drawSiteOutline").onclick=()=>beginDraw("site","대지 경계의 꼭짓점을 찍고 도형 닫기를 누르세요.");
    $("clearSiteOutline").onclick=()=>{if(project.site){delete project.site.boundary;delete project.site.parcelId;delete project.site.parcels;stopDraw();commit();message("대지 경계를 해제했습니다.");}};
    $("siteVisible").onchange=e=>{if(project.site){project.site.hidden=!e.target.checked;stopDraw();commit();}};
    $("removeSite").onclick=()=>{
      if(!project.site||!confirm("대지 배경과 경계를 제거할까요? 배치된 실과 공용면적은 유지됩니다."))return;
      delete project.site;stopDraw();commit();fit();message("대지 배경을 제거했습니다.");
    };
  }
  return {install,update,fitSite,paintBackground,paintOutline,pickOutline,setOutline,readDwg,credit};
})();

