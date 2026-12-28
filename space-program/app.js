"use strict";
const $ = id => document.getElementById(id);
const canvas = $("canvas"), ctx = canvas.getContext("2d");
const palette = [["#dcd9d3","#5f5a54"],["#e8d3c8","#9a5f47"],["#ebe1c6","#8d7a45"],["#d2dadf","#566c7a"],["#dfd6de","#79667a"]];
const defaults = {width:7,grid:1,major:5,showGrid:true,snap:true,objectSnap:true,ortho:true,planMode:false,wallThickness:.2,planFill:true,planLabels:true,planShared:true,planBackground:false};
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(36)).join("-");
const format = n => n.toLocaleString("ko-KR",{maximumFractionDigits:2});
const areaText = n => format(n) + " ㎡";
const makeCatalog = rows => rows.map(([category,name,area,count,width],i) => ({id:"r"+i,category,name,area,count,width}));
const storageKey = "school-space-studio-v1";
let project = presetProject("school");
try {const saved = localStorage.getItem(storageKey); if(saved) project = readProject(saved);} catch {}
let selection = new Set(), folded = new Set(), expandedAreas = new Set(), points = [], preview, drag, drawing = false, drawingGuides = [], pendingRoom = null;
let openingMode=null, openingPreview=null, openingEdit=null;
let view = {x:0,y:0,s:10}, width = 0, height = 0, ratio = 1;
let floorPlanCache;
const room = ref => project.catalog.find(item => item.id === ref);
function color(item) {
  const categories = [...new Set(project.catalog.map(entry => entry.category))];
  return palette[Math.max(0,categories.indexOf(item.category)) % palette.length];
}
function area(obj) {
  if(obj.type === "room" && !obj.points) return obj.w * obj.h;
  return Math.abs(obj.points.reduce((sum,p,i) => {
    const q = obj.points[(i+1)%obj.points.length];
    return sum+p.x*q.y-q.x*p.y;
  },0))/2;
}
const chosen = () => project.objects.filter(obj => selection.has(obj.id));
function rotateVector(x,y,angle) {
  const cos=Math.cos(angle),sin=Math.sin(angle);
  return {x:x*cos-y*sin,y:x*sin+y*cos};
}
function rotatePoint(point,center,angle) {
  const v=rotateVector(point.x-center.x,point.y-center.y,angle);
  return {x:center.x+v.x,y:center.y+v.y};
}
function boxCorners({x,y,r,b}) {
  return [{x,y},{x:r,y},{x:r,y:b},{x,y:b}];
}
function objectVertices(obj) {
  if(obj.points)return obj.points;
  const {x,y,w,h,angle=0}=obj;
  const corners=boxCorners({x,y,r:x+w,b:y+h});
  return angle?corners.map(p=>rotatePoint(p,{x:x+w/2,y:y+h/2},angle)):corners;
}
const bounds = obj => siteGeometry.extent(objectVertices(obj));
function selectionBounds(items) {
  return siteGeometry.union(items.map(bounds));
}
function rotatedObject(obj,original,center,delta) {
  if(original.points) {
    obj.points=original.points.map(p=>rotatePoint(p,center,delta));
    if(obj.type==="room"){const b=bounds(obj);obj.x=b.x;obj.y=b.y;}
  } else {
    const {x,y,w,h,angle=0}=original;
    const c=rotatePoint({x:x+w/2,y:y+h/2},center,delta);
    obj.x=c.x-w/2;obj.y=c.y-h/2;
    obj.angle=Math.atan2(Math.sin(angle+delta),Math.cos(angle+delta));
  }
}
function allBounds() {
  const boxes = project.objects.map(bounds);
  if(project.settings.planMode) {
    const plan=getFloorPlan(),extent=siteGeometry.extent([...plan.walls.flat(),...plan.symbols.flatMap(symbol=>symbol.points)]);
    if(extent)boxes.push(extent);
  }
  if(!project.settings.planMode||project.settings.planBackground) {
    if(project.site&&!project.site.hidden)boxes.push(project.site.bounds);
    else if(project.site?.boundary)boxes.push(siteGeometry.extent(project.site.boundary));
  }
  if(project.site?.boundary)boxes.push(siteGeometry.extent(project.site.boundary));
  if(!boxes.length) return {x:0,y:0,r:35,b:31.5};
  return {x:Math.min(...boxes.map(b=>b.x)),y:Math.min(...boxes.map(b=>b.y)),
    r:Math.max(...boxes.map(b=>b.r)),b:Math.max(...boxes.map(b=>b.b))};
}
function message(text) { $("status").textContent = text; }
function persist() {
  try {localStorage.setItem(storageKey,JSON.stringify(project));}
  catch {message("자동 저장 공간이 부족합니다. 프로젝트 파일로 저장하세요.");}
}
function element(tag,content,className) {
  const el = document.createElement(tag);
  if(content !== undefined) el.textContent = content;
  if(className) el.className = className;
  return el;
}
function counts() {
  const used = new Map();
  for(const obj of project.objects) if(obj.type === "room") used.set(obj.ref,(used.get(obj.ref)||0)+1);
  return used;
}
function renderCatalog() {
  const used = counts(), filter = $("search").value.toLowerCase().trim();
  const model = activeBasis();
  const groups = Map.groupBy(project.catalog, item => item.category);
  $("catalog").replaceChildren();
  for(const [category,items] of groups) {
    const visible = items.filter(item => (category+" "+item.name).toLowerCase().includes(filter));
    if(!visible.length) continue;
    const details = element("details",undefined,"category");
    details.open = Boolean(filter) || !folded.has(category);
    details.ontoggle = () => {if(!$("search").value.trim()) details.open ? folded.delete(category) : folded.add(category);};
    const [wash,tone] = color(items[0]);
    details.style.setProperty("--wash",wash+"80"); details.style.setProperty("--tone",tone);
    const heading = element("summary",category);
    heading.append(element("span",format(items.reduce((n,i)=>n+i.count,0))));
    details.append(heading);
    for(const item of visible) {
      const left = item.count-(used.get(item.id)||0);
      const card = element("div",undefined,"card"), copy = element("div",undefined,"cardText");
      copy.append(element("strong",item.name),element("small",areaText(item.area)+" · 전체 "+areaText(item.area*item.count)));
      const button = element("button","+");
      button.setAttribute("aria-label",item.name+" 배치");
      button.disabled = left <= 0;
      button.onclick = () => addRoom(item);
      card.draggable = left > 0;
      card.ondragstart = e => e.dataTransfer.setData("text/plain",item.id);
      const edit = element("button","편집","cardEdit");
      edit.setAttribute("aria-label",item.name+" 편집");
      edit.onclick = () => openTypeEditor(item);
      card.append(copy,element("span","남음 "+left+"/"+item.count,"stock"),button,edit);
      if(programBasis.match(item,model)) {
        const basis=element("button","근거","cardEdit");
        basis.setAttribute("aria-label",item.name+" 설계 근거");
        basis.onclick=()=>openBasis(model.config.type,item.id);
        card.append(basis);
      }
      details.append(card);
    }
    $("catalog").append(details);
  }
  if(!$("catalog").children.length) $("catalog").append(element("p","검색 결과가 없습니다."));
  const total = project.catalog.reduce((n,i)=>n+i.count,0);
  const placed = [...used.values()].reduce((n,i)=>n+i,0);
  $("inventory").textContent = "전체 "+format(total)+"개 · 남음 "+format(total-placed)+"개";
  $("counts").textContent = "실 "+placed+"개 배치 · 공용면적 "+(project.objects.length-placed)+"개 · 남은 카드 "+format(total-placed)+"개";
}
function renderDetails() {
  const items = chosen(), rows = new Map();
  let total = 0;
  for(const obj of project.objects) {
    const key = obj.type === "room" ? obj.ref : "shared";
    const row = rows.get(key) || {objects:[],area:0};
    row.objects.push(obj); row.area += area(obj); total += area(obj);
    rows.set(key,row);
  }
  $("areaTotal").textContent = areaText(total);
  $("sharedTotal").textContent = "공용 "+areaText(rows.get("shared")?.area||0);
  $("areaRows").replaceChildren();
  if(project.objects.some(obj=>obj.type==="room")) {
    $("areaRows").append(element("p","실 항목을 펼친 뒤 폭 또는 깊이를 입력하고 적용하세요.","areaHelp"));
  }
  for(const [key,row] of rows) {
    const name = row.objects[0].type === "room" ? room(row.objects[0].ref).name : "공용면적";
    const label = name+" × "+row.objects.length;
    const subtotal = element("b",areaText(row.area));
    if(row.objects[0].type !== "room") {
      const line = element("div",undefined,"areaRow");
      line.append(element("span",label),subtotal);$("areaRows").append(line);
      continue;
    }
    const details=element("details",undefined,"areaGroup"), summary=element("summary",label);
    details.open=expandedAreas.has(key);
    details.ontoggle=()=>details.open?expandedAreas.add(key):expandedAreas.delete(key);
    summary.append(subtotal);details.append(summary);
    row.objects.forEach((obj,index)=>details.append(sizeEditor(obj,index)));
    $("areaRows").append(details);
  }
  if(!rows.size) $("areaRows").append(element("p","배치된 공간이 없습니다."));
  const first = items[0];
  $("selected").replaceChildren(element("p",items.length
    ? (items.length === 1 ? (first.type === "room" ? room(first.ref).name : "공용면적") : items.length+"개 공간 선택")
      +" · "+areaText(items.reduce((n,o)=>n+area(o),0))
    : "도면에서 공간을 선택하세요."));
  if(items.length === 1 && first.type === "room") {
    $("selected").append(element("p",format(first.w)+" × "+format(first.h)+" m"));
    const model=activeBasis(), item=room(first.ref);
    if(programBasis.match(item,model)) {
      const review=element("button","이 실의 설계 근거","basisSelection");
      review.onclick=()=>openBasis(model.config.type,item.id);
      $("selected").append(review);
    }
  }
  $("group").disabled = drawing || items.length < 2;
  $("ungroup").disabled = drawing || !items.some(o=>o.group);
  $("rotate").disabled = drawing || !items.length;
  $("remove").disabled = drawing || !items.length;
  $("select").classList.toggle("active",!drawing && !openingMode);
  $("door").classList.toggle("active",openingMode==="door");
  $("windowOpening").classList.toggle("active",openingMode==="window");
  $("eraseOpening").classList.toggle("active",openingMode==="erase");
  $("resizeOpening").classList.toggle("active",openingMode==="resize");
  $("planToggle").classList.toggle("active",project.settings.planMode);
  $("draw").classList.toggle("active",drawing==="shared");
  $("drawRoom").classList.toggle("active",drawing==="room");
  $("cancel").hidden = !drawing;
  $("drawPolygonRoom").classList.toggle("active",drawing==="polygon-room");
  $("closeShape").hidden = !["shared","site","polygon-room"].includes(drawing);
  $("closeShape").disabled = points.length < 3;
  siteWorkspace.update();
}
function commit() {persist();renderCatalog();renderDetails();paint();}
const screen = (p,v=view) => ({x:p.x*v.s+v.x,y:p.y*v.s+v.y});
const world = p => ({x:(p.x-view.x)/view.s,y:(p.y-view.y)/view.s});
const rounded = n => project.settings.snap ? Math.round(n/project.settings.grid)*project.settings.grid : n;
const snapPoint = p => ({x:rounded(p.x),y:rounded(p.y)});
function path(context,vertices,v,close) {
  context.beginPath();
  vertices.forEach((p,i)=>{const q=screen(p,v); if(i) context.lineTo(q.x,q.y); else context.moveTo(q.x,q.y);});
  if(close) context.closePath();
}
function getFloorPlan() {
  const {wallThickness,planShared}=project.settings;
  const key=JSON.stringify([project.objects,wallThickness,planShared]);
  if(floorPlanCache?.key===key)return floorPlanCache.value;
  const objects=project.objects.map(obj=>({id:obj.id,type:obj.type,vertices:objectVertices(obj),
    openings:obj.type==='room'&&!obj.points?(obj.openings||[]).map(mark=>({kind:mark.kind,edge:openingGeometry(obj,mark).edge})):[]}));
  const value=floorPlan.build(objects,{thickness:wallThickness,includeShared:planShared});
  floorPlanCache={key,value};return value;
}
function paintFloorPlan(context,v) {
  const plan=getFloorPlan();
  context.save();context.beginPath();
  for(const vertices of plan.walls) {
    vertices.forEach((point,i)=>{const p=screen(point,v);if(i)context.lineTo(p.x,p.y);else context.moveTo(p.x,p.y);});
    context.closePath();
  }
  if(project.settings.planFill){context.fillStyle='#151515';context.fill('evenodd');}
  context.strokeStyle='#151515';context.lineWidth=1;context.stroke();
  for(const symbol of plan.symbols){path(context,symbol.points,v,false);context.strokeStyle=symbol.layer==='WINDOW'?'#466c7b':'#151515';context.stroke();}
  context.restore();
  $('floorPlanStatus').textContent='벽 두께 '+format(plan.thickness*1000)+'mm · 공간 '+plan.roomCount+'개 · 개구부 '+plan.openingCount+'개'+
    (plan.warnings.length?' · '+plan.warnings.join(' / '):'');
}
function floorPlanCad(reference) {
  const plan=getFloorPlan();
  return [...plan.walls.map(points=>({outline:points.map(reference),symbols:[],closed:true,layer:'WALL'})),
    ...plan.symbols.map(symbol=>({outline:symbol.points.map(reference),symbols:[],closed:false,layer:symbol.layer}))];
}
function render(context,w,h,v,interactive) {
  context.fillStyle=project.settings.planMode?"#fff":"#f7f6f4";context.fillRect(0,0,w,h);
  const planMode=project.settings.planMode;
  if(!planMode||project.settings.planBackground)siteWorkspace.paintBackground(context,v);
  const {grid,major,showGrid}=project.settings;
  if(showGrid&&!planMode) {
    for(const [step,tone] of [[grid,"#e7e6e3"],[grid*major,"#d0cec9"]]) {
      const dx=step*v.s;
      if(dx<(project.site&&!project.site.hidden?12:4)) continue;
      context.beginPath();context.strokeStyle=tone;context.lineWidth=1;
      for(let x=((v.x%dx)+dx)%dx;x<w;x+=dx) {context.moveTo(Math.floor(x)+.5,0);context.lineTo(Math.floor(x)+.5,h);}
      for(let y=((v.y%dx)+dx)%dx;y<h;y+=dx) {context.moveTo(0,Math.floor(y)+.5);context.lineTo(w,Math.floor(y)+.5);}
      context.stroke();
    }
  }
  const ordered = [...project.objects].sort((a,b)=>Number(a.type==="room")-Number(b.type==="room"));
  for(const obj of ordered) {
    const isRoom = obj.type==="room", item=isRoom?room(obj.ref):null;
    const [fill,line] = isRoom ? color(item) : ["#f7f6f4c4","#6f6a64"];
    const b=bounds(obj), p=screen(b,v), w=(b.r-b.x)*v.s, h=(b.b-b.y)*v.s;
    path(context,objectVertices(obj),v,true);
    const active=interactive && selection.has(obj.id);
    context.fillStyle=planMode?"#fff":fill;context.fill();context.strokeStyle=active?"#151515":line;context.lineWidth=active?2:1;if(!planMode||active)context.stroke();
    if(interactive && (!planMode||project.settings.planLabels) && w>32 && h>20) {
      context.save();context.clip();
      context.fillStyle="#373533";context.textAlign="center";context.textBaseline="middle";
      const x=p.x+w/2,y=p.y+h/2, details=h>39;
      context.font="bold "+Math.min(14,Math.max(10,v.s))+"px 'Gothic A1','Malgun Gothic',sans-serif";
      context.fillText(item?.name||"공용면적",x,y-(details?8:0),w-7);
      if(details) {
        context.font="11px 'Gothic A1','Malgun Gothic',sans-serif";context.fillText(areaText(area(obj)),x,y+6,w-7);
        if(isRoom && h>60) context.fillText(format(obj.w)+" × "+format(obj.h)+" m",x,y+20,w-7);
      }
      context.restore();
    }
    if(obj.group && w>14) {context.fillStyle=line;context.fillRect(p.x+w-9,p.y+4,5,5);}
  }
  if(planMode)paintFloorPlan(context,v);
  siteWorkspace.paintOutline(context,v);
  if(!planMode)paintOpenings(context,v,interactive);
  else if(interactive&&openingMode&&openingPreview)paintOpening(context,v,openingPreview.obj,openingPreview.mark,true);
  if(interactive && !drawing) {
    drawSnapGuides(context,v,w,h);
    drawMarquee(context);
    if(drag?.rotation)drawRotationGuide(context,v);
    else drawRoomHandles(context);
  }
  if(interactive && drawing) drawSnapGuides(context,v,w,h);
  if(interactive && points.length) {
    if(drawing==="room" && preview) {
      const box=marqueeBounds(screen(points[0],v),screen(preview,v));
      context.beginPath();context.rect(box.x,box.y,box.r-box.x,box.b-box.y);
      context.fillStyle="#15151518";context.fill();
    } else path(context,preview?[...points,preview]:points,v,false);
    context.strokeStyle="#151515";context.lineWidth=2;context.setLineDash([5,4]);context.stroke();context.setLineDash([]);
    for(const point of points) {
      const p=screen(point,v);context.beginPath();context.arc(p.x,p.y,4,0,Math.PI*2);
      context.fillStyle="#fff";context.fill();context.stroke();
    }
  }
}
function paint() {
  if(!width || !height) return;
  ctx.setTransform(ratio,0,0,ratio,0,0);
  render(ctx,width,height,view,true);
  $("zoom").value=Math.round(view.s/10*100)+"%";
}
function fit(target) {
  if(!width||!height)return;
  const b=target?.r!==undefined?target:allBounds(), margin=width<400?32:65;
  view.s=Math.min(26,Math.max(0.05,Math.min((width-margin*2)/Math.max(1,b.r-b.x),(height-120)/Math.max(1,b.b-b.y))));
  view.x=(width-(b.r+b.x)*view.s)/2;view.y=(height-(b.b+b.y)*view.s)/2;paint();
}
new ResizeObserver(() => {
  const first=!width;
  width=canvas.clientWidth;height=canvas.clientHeight;ratio=devicePixelRatio||1;
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  if(first) {if(project.site?.boundary)siteWorkspace.fitSite();else fit();}else paint();
}).observe(canvas);
function zoom(factor,p={x:width/2,y:height/2}) {
  const base=world(p);
  view.s=Math.min(100,Math.max(.03,view.s*factor));
  view.x=p.x-base.x*view.s;view.y=p.y-base.y*view.s;paint();
}
function addRoom(item,position) {
  if(!item || (counts().get(item.id)||0)>=item.count) return;
  const w=item.width||project.settings.width,h=item.area/w;
  const center=position||world({x:width/2,y:height/2});
  const obj={type:"room",id:uid(),ref:item.id,w,h,x:rounded(center.x-w/2),y:rounded(center.y-h/2)};
  if(!position) {
    if(project.site?.boundary) {
      const location=siteGeometry.findRoomPosition(obj,project.site.boundary,project.objects.filter(o=>o.type==="room").map(bounds));
      if(!location){message("대지 안에서 겹치지 않는 빈자리를 찾지 못했습니다. 배치 위치를 직접 지정하거나 실 치수를 조정하세요.");return;}
      Object.assign(obj,location);
    } else {
      const occupied=project.objects.filter(o=>o.type==="room").map(bounds);
      for(let i=0;i<30&&occupied.some(b=>obj.x<b.r&&obj.x+w>b.x&&obj.y<b.b&&obj.y+h>b.y);i++)obj.x+=w;
    }
    const p=screen({x:obj.x+w/2,y:obj.y+h/2});
    if(p.x<20 || p.x>width-20 || p.y<20 || p.y>height-20) {
      view.x+=width/2-p.x;view.y+=height/2-p.y;
    }
  }
  if(position && project.settings.objectSnap) {
    const x=center.x-w/2, y=center.y-h/2;
    const {shift}=snapToObjects([{...obj,x,y}],project.objects,0,0);
    if(shift.x) obj.x=x+shift.x.delta;
    if(shift.y) obj.y=y+shift.y.delta;
  }
  project.objects.push(obj);selection=new Set([obj.id]);message(item.name+" 배치");commit();
}
function contains(obj,p) {
  const b=bounds(obj);
  if(p.x<b.x || p.x>b.r || p.y<b.y || p.y>b.b) return false;
  return !obj.points&&!obj.angle||siteGeometry.isInside(p,objectVertices(obj));
}
function pointer(e) {const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function snappedPoint(raw,lock={}) {
  const result=snapPoint(raw), guides=[];
  const reference=project.site?.boundary;
  const snapTargets=reference?[...project.objects,{type:"shared",points:reference}]:project.objects;
  const targets=project.settings.objectSnap?objectEdges(snapTargets):[];
  const reach=12/view.s;
  for(const [axis,other] of [["x","y"],["y","x"]]) {
    if(lock[axis]!==undefined) {result[axis]=lock[axis];continue;}
    let edge, score=Infinity;
    for(const target of targets) {
      if(target.axis!==axis)continue;
      const distance=Math.abs(target.line-raw[axis]);
      if(distance>reach)continue;
      const gap=Math.max(target.min-raw[other],raw[other]-target.max,0);
      const rank=distance+Math.min(reach,gap)*.5;
      if(rank<score) {edge=target;score=rank;}
    }
    if(edge) {result[axis]=edge.line;guides.push(edge);}
  }
  return {result,guides};
}
function vertex(p) {
  const raw=world(p),last=points.at(-1),lock={};
  if(last && drawing==="shared" && project.settings.ortho) {
    const axis=Math.abs(raw.x-last.x)>Math.abs(raw.y-last.y)?"y":"x";
    lock[axis]=last[axis];
  }
  if(drawing==="polygon-room"&&project.site?.boundary) {
    let nearest=null,distance=9/view.s;
    for(const [a,b] of sidesOf(project.site.boundary)) {
      const dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.max(0,Math.min(1,((raw.x-a.x)*dx+(raw.y-a.y)*dy)/(dx*dx+dy*dy||1)));
      const p={x:a.x+t*dx,y:a.y+t*dy};
      const d=Math.hypot(raw.x-p.x,raw.y-p.y);
      if(d<distance){nearest=p;distance=d;}
    }
    if(nearest){drawingGuides=[];return nearest;}
  }
  const {result,guides}=snappedPoint(raw,lock);
  drawingGuides=guides;
  return result;
}
function stopDraw() {
  drawing=false;points=[];preview=null;drawingGuides=[];
  openingMode=null;openingPreview=null;canvas.style.cursor="";renderDetails();paint();
}
function finishRoom(point) {
  const b=marqueeBounds(points[0],point),w=b.r-b.x,h=b.b-b.y;
  if(w<.1 || h<.1 || w*h<.01 || w>10000 || h>10000) {
    message("두 변이 0.1m 이상, 10,000m 이하인 상자를 그리세요.");return;
  }
  stopDraw();pendingRoom={x:b.x,y:b.y,w,h};
  openTypeEditor();
  $("typeTitle").textContent="그린 실 상자 저장";
  $("typeArea").value=w*h;$("typeWidth").value=w;
  $("typeArea").readOnly=$("typeWidth").readOnly=true;
}
function segmentIntersects(a,b,c,d) {
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const overlaps=(a,b,c,d)=>Math.max(Math.min(a,b),Math.min(c,d))<=Math.min(Math.max(a,b),Math.max(c,d));
  return overlaps(a.x,b.x,c.x,d.x) && overlaps(a.y,b.y,c.y,d.y)
    && cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
}
function sidesOf(vertices) {
  return vertices.map((a,i)=>[a,vertices[(i+1)%vertices.length]]);
}
function validSharedShape(vertices) {
  if(area({type:"shared",points:vertices})<.001)return false;
  const sides=sidesOf(vertices);
  return !sides.some(([a,b],i)=>sides.some(([c,d],j)=>
    j>i+1 && !(i===0 && j===sides.length-1) && segmentIntersects(a,b,c,d)));
}
function finishShape() {
  if(points.length<3) return;
  if(drawing==="site") {siteWorkspace.setOutline(points);return;}
  if(drawing==="polygon-room") {
    const vertices=points.slice(), b=bounds({points:vertices});
    const measured=area({points:vertices});
    if(vertices.length>2000||measured<.01||!validSharedShape(vertices)||b.r-b.x<.1||b.r-b.x>10000||b.b-b.y>10000) {
      message("교차하지 않고 면적이 0.01㎡ 이상인 실 윤곽을 그리세요.");return;
    }
    if(project.site?.boundary&&!siteGeometry.polygonFits(vertices,project.site.boundary)) {
      message("실 윤곽이 대지 경계를 벗어납니다. 꼭짓점을 조정하세요.");return;
    }
    stopDraw();
    pendingRoom={x:b.x,y:b.y,w:b.r-b.x,h:b.b-b.y,points:vertices};
    openTypeEditor();
    $("typeTitle").textContent="그린 다각형 실 저장";
    $("typeArea").value=measured;$("typeWidth").value=pendingRoom.w;
    $("typeArea").readOnly=$("typeWidth").readOnly=true;
    return;
  }
  const first=points[0], last=points.at(-1);
  const candidates=project.settings.ortho && first.x!==last.x && first.y!==last.y
    ? [[...points,{x:first.x,y:last.y}],[...points,{x:last.x,y:first.y}]] : [points.slice()];
  const vertices=candidates.find(validSharedShape);
  if(!vertices) {message("공용면적의 경계가 겹치거나 교차합니다. 꼭짓점을 다시 지정하세요.");return;}
  const obj={id:uid(),type:"shared",points:vertices};
  project.objects.push(obj);selection=new Set([obj.id]);stopDraw();
  message("공용면적 "+areaText(area(obj))+" 추가");commit();
}
function hitAt(point) {
  const p=world(point), hits=project.objects.filter(o=>contains(o,p)).reverse();
  return hits.find(o=>o.type==="room")||hits[0];
}
function selectObjects(objects,additive) {
  const groups=new Set(objects.filter(o=>o.group).map(o=>o.group));
  const ids=new Set(objects.map(o=>o.id));
  for(const obj of project.objects) if(groups.has(obj.group))ids.add(obj.id);
  if(!additive)selection=ids;
  else if(ids.size && [...ids].every(id=>selection.has(id)))ids.forEach(id=>selection.delete(id));
  else ids.forEach(id=>selection.add(id));
}
function marqueeBounds(start,end) {
  return {x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),
    r:Math.max(start.x,end.x),b:Math.max(start.y,end.y)};
}
function intersectsMarquee(obj,box) {
  const b=bounds(obj);
  if(b.x>box.r || b.r<box.x || b.y>box.b || b.b<box.y)return false;
  if(!obj.points&&!obj.angle)return true;
  const vertices=objectVertices(obj),corners=boxCorners(box);
  return vertices.some(p=>p.x>=box.x&&p.x<=box.r&&p.y>=box.y&&p.y<=box.b) ||
    corners.some(p=>contains(obj,p)) ||
    sidesOf(vertices).some(([a,b])=>sidesOf(corners).some(([c,d])=>segmentIntersects(a,b,c,d)));
}
function drawMarquee(context) {
  if(!drag?.select || !drag.moved)return;
  const b=marqueeBounds(drag.p,drag.end);
  context.save();context.fillStyle="#15151518";context.strokeStyle="#6a6560";
  context.fillRect(b.x,b.y,b.r-b.x,b.b-b.y);
  context.setLineDash([4,3]);context.strokeRect(b.x,b.y,b.r-b.x,b.b-b.y);context.restore();
}
function beginDragCopy() {
  if(project.objects.length+drag.items.length>3000) {
    drag.copyBlocked=true;message("공간은 최대 3,000개까지 배치할 수 있습니다.");return false;
  }
  const groups=new Map();
  drag.items=drag.items.map(([,original])=>{
    const copy=structuredClone(original);copy.id=uid();
    if(copy.group) {
      if(!groups.has(copy.group))groups.set(copy.group,uid());
      copy.group=groups.get(copy.group);
    }
    project.objects.push(copy);
    return [copy,structuredClone(copy)];
  });
  drag.copied=true;
  selection=new Set(drag.items.map(([obj])=>obj.id));
  drag.targets=project.objects.filter(obj=>!selection.has(obj.id));
  canvas.style.cursor="copy";renderDetails();
  return true;
}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(drag || (e.button!==0 && e.button!==2))return;
  canvas.focus({preventScroll:true});const p=pointer(e);
  const left=e.button===0;
  if(left && openingMode) {editOpening(p);return;}
  if(left && drawing==="site-pick") {siteWorkspace.pickOutline(world(p));return;}
  if(drawing && left) {
    if(drawing==="room" && points.length) {finishRoom(vertex(p));return;}
    const start=points[0] && screen(points[0]);
    if(start && points.length>=3 && Math.hypot(start.x-p.x,start.y-p.y)<10) {finishShape();return;}
    const next=vertex(p), last=points.at(-1);
    if(!last || next.x!==last.x || next.y!==last.y) points.push(next);
    preview=null;renderDetails();paint();return;
  }
  if(!left) {
    drag={p,pan:{x:view.x,y:view.y}};
    canvas.style.cursor="grabbing";openingPreview=null;
  } else {
    const control=roomHandleAt(p);
    if(control?.kind==="rotate") {
      const items=chosen().map(o=>[o,structuredClone(o)]);
      const b=selectionBounds(items.map(([o])=>o)),center={x:(b.x+b.r)/2,y:(b.y+b.b)/2};
      const from=world(p);
      drag={p,rotation:{items,center,start:Math.atan2(from.y-center.y,from.x-center.x)}};
      canvas.style.cursor="grabbing";
    } else if(control) {
      drag={p,resize:control,original:structuredClone(control.obj)};
      canvas.style.cursor=control.cursor;
    } else {
      const hit=hitAt(p);
      if(hit) {
        const selectionBefore=new Set(selection);
        const alreadySelected=selection.has(hit.id);
        if(!alreadySelected)selectObjects([hit],false);
        drag={
          p,items:chosen().map(o=>[o,structuredClone(o)]),clickTarget:hit,selectionBefore,
          copyRequested:e.shiftKey||e.altKey,additiveClick:e.shiftKey&&!e.altKey,
          targets:project.objects.filter(o=>!selection.has(o.id))
        };
        renderDetails();paint();
      } else drag={p,select:true,additive:e.shiftKey};
    }
  }
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  const p=pointer(e);
  if(drag) {
    const dx=p.x-drag.p.x,dy=p.y-drag.p.y;
    if(!drag.moved && Math.hypot(dx,dy)<3) return;
    if(drag.copyBlocked)return;
    if(!drag.moved && drag.items && (drag.copyRequested||e.shiftKey||e.altKey) && !beginDragCopy())return;
    drag.moved=true;
    if(drag.select) drag.end=p;
    else if(drag.rotation)rotateOnCanvas(p,e.altKey);
    else if(drag.resize) {resizeOnCanvas(dx,dy);renderDetails();}
    else if(drag.pan) {view.x=drag.pan.x+dx;view.y=drag.pan.y+dy;}
    else {
      const base=bounds(drag.items[0][1]);
      const rawX=dx/view.s,rawY=dy/view.s;
      const {shift,guides}=project.settings.objectSnap
        ? snapToObjects(drag.items.map(([,original])=>original),drag.targets,rawX,rawY)
        : {shift:{},guides:[]};
      drag.guides=guides;
      const x=shift.x?rawX+shift.x.delta:rounded(base.x+rawX)-base.x;
      const y=shift.y?rawY+shift.y.delta:rounded(base.y+rawY)-base.y;
      for(const [obj,old] of drag.items) {
        if(obj.type==="room") {obj.x=old.x+x;obj.y=old.y+y;}
        if(old.points)obj.points=old.points.map(p=>({x:p.x+x,y:p.y+y}));
      }
    }
    paint();
  } else if(openingMode) {openingPreview=openingAt(p);paint();}
  else if(drawing && drawing!=="site-pick") {preview=vertex(p);paint();}
  else if(!drawing) {
    const control=roomHandleAt(p);
    canvas.style.cursor=control?.cursor||"";
    canvas.title=control?.label||"";
  }
};
function endDrag(e) {
  if(!drag)return;
  const completed=drag;drag=null;
  canvas.style.cursor=drawing||openingMode?"crosshair":"";
  if(completed.select) {
    if(e.type==="pointerup") {
      if(completed.moved) {
        const box=marqueeBounds(world(completed.p),world(pointer(e)));
        selectObjects(project.objects.filter(o=>intersectsMarquee(o,box)),completed.additive);
      } else {
        selectObjects([],completed.additive);
      }
      renderDetails();
    }
    paint();
  } else if(completed.rotation) {
    const rotation=completed.rotation;
    if(e.type!=="pointerup")restoreRotation(rotation);
    else if(completed.moved) {
      if(rotation.caption)message(rotation.caption);
      commit();
    }
    renderDetails();paint();
  } else if(completed.resize) {
    if(e?.type!=="pointerup") {Object.assign(completed.resize.obj,completed.original);renderDetails();paint();return;}
    if(completed.moved) {
      const obj=completed.resize.obj;
      message(obj.type==="room" ? room(obj.ref).name+" 크기 변경 · "+areaText(area(obj))+" 유지" : "공용면적 "+areaText(area(obj))+"로 변경");
      commit();
    }
  } else if(completed.items && e.type!=="pointerup") {
    if(completed.copied) {
      const ids=new Set(completed.items.map(([obj])=>obj.id));
      project.objects=project.objects.filter(obj=>!ids.has(obj.id));
    } else for(const [obj,original] of completed.items)Object.assign(obj,original);
    selection=completed.selectionBefore;renderDetails();paint();
  } else if(completed.copyBlocked) {renderDetails();paint();}
  else if(completed.moved && completed.items) {
    if(completed.copied) {
      const used=counts();
      for(const item of project.catalog)item.count=Math.max(item.count,used.get(item.id)||0);
      message(completed.items.length+"개 공간을 복사했습니다.");
    }
    commit();
  }
  else if(completed.clickTarget && e.type==="pointerup") {
    if(completed.additiveClick)selection=completed.selectionBefore;
    selectObjects([completed.clickTarget],completed.additiveClick);renderDetails();paint();
  } else if(drawing) {preview=points.length && e.type==="pointerup"?vertex(pointer(e)):null;paint();}
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=endDrag;
canvas.onpointerleave=()=>{preview=null;drawingGuides=[];openingPreview=null;canvas.title="";paint();};
canvas.addEventListener("wheel",e=>{e.preventDefault();zoom(e.deltaY<0?1.12:1/1.12,pointer(e));},{passive:false});
canvas.ondragover=e=>e.preventDefault();
canvas.ondrop=e=>{
  e.preventDefault();
  if(e.dataTransfer.files.length) {siteWorkspace.readDwg(e.dataTransfer.files[0]);return;}
  addRoom(room(e.dataTransfer.getData("text/plain")),world(pointer(e)));
};
$("select").onclick=()=>{stopDraw();message("");};
function beginDraw(mode,text) {
  openingMode=null;openingPreview=null;
  drawing=mode;points=[];preview=null;drawingGuides=[];canvas.style.cursor="crosshair";
  message(text);renderDetails();paint();
}
$("draw").onclick=()=>beginDraw("shared","꼭짓점을 클릭하고 시작점 또는 도형 닫기를 누르세요.");
$("drawRoom").onclick=()=>beginDraw("room","직사각형의 마주 보는 두 모서리를 클릭하세요.");
$("cancel").onclick=$("select").onclick;
$("drawPolygonRoom").onclick=()=>beginDraw("polygon-room","실의 꼭짓점을 찍으세요. 대지 경계 가까이에서는 선에 맞춰집니다. 시작점 또는 Enter로 닫습니다.");
$("closeShape").onclick=finishShape;
$("group").onclick=()=>{const id=uid();chosen().forEach(o=>o.group=id);message("선택한 공간을 그룹으로 묶었습니다.");commit();};
$("ungroup").onclick=()=>{chosen().forEach(o=>delete o.group);message("그룹을 해제했습니다.");commit();};
$("rotate").onclick=()=>{
  const items=chosen();if(!items.length)return;
  const b=selectionBounds(items),center={x:(b.x+b.r)/2,y:(b.y+b.b)/2};
  for(const o of items)rotatedObject(o,structuredClone(o),center,Math.PI/2);
  commit();
};
$("remove").onclick=()=>{project.objects=project.objects.filter(o=>!selection.has(o.id));selection.clear();message("선택한 공간을 삭제했습니다.");commit();};
$("plus").onclick=()=>zoom(1.2);$("minus").onclick=()=>zoom(1/1.2);$("fit").onclick=fit;
$("search").oninput=renderCatalog;
$("title").oninput=()=>{project.title=$("title").value;persist();};
$("intendedUse").onchange=()=>{
  project.intendedUse=$("intendedUse").value.trim().slice(0,120);
  persist();
  if(project.intendedUse)message("계획 용도를 저장했습니다. 필지 법규 검토에 적용됩니다.");
};
$("planToggle").onclick=()=>{project.settings.planMode=!project.settings.planMode;$("planMode").checked=project.settings.planMode;commit();};
for(const [key,value] of Object.entries(defaults)) {
  $(key).onchange=()=>{
    const input=$(key);
    if(typeof value==="boolean") project.settings[key]=input.checked;
    else if(input.checkValidity() && input.value && Number(input.value)<=(key==="wallThickness"?1200:10000)) project.settings[key]=Number(input.value)/(key==="wallThickness"?1000:1);
    else input.value=project.settings[key]*(key==="wallThickness"?1000:1);
    commit();
  };
}
document.addEventListener("keydown",e=>{
  if(e.target.closest("input,button,summary")) return;
  if(e.key==="Escape") {
    if(drag?.items||drag?.resize){endDrag({type:"pointercancel"});return;}
    if(drag?.rotation){restoreRotation(drag.rotation);drag=null;canvas.style.cursor="";renderDetails();paint();return;}
    stopDraw();selection.clear();message("");renderDetails();paint();
  }
  if(e.key==="Enter" && ["shared","site","polygon-room"].includes(drawing)) finishShape();
  if(e.key==="Backspace" && drawing) {e.preventDefault();points.pop();preview=null;drawingGuides=[];renderDetails();paint();}
  if(e.key==="Delete" && !drawing && selection.size) $("remove").click();
  if(e.key.toLowerCase()==="r" && !drawing && !e.ctrlKey && !e.metaKey) $("rotate").click();
});
function readProject(text) {
  const data=JSON.parse(text);
  const number=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
  const coordinate=n=>number(n,-1e8,1e8);
  const validText=s=>typeof s==="string" && s.trim().length>0;
  if(!data || typeof data.title!=="string" || !Array.isArray(data.catalog) || !Array.isArray(data.objects)
    || data.catalog.length>2000 || data.objects.length>3000) throw Error("프로젝트 파일 형식이 올바르지 않습니다.");
  const ids=new Map(), objectIds=new Set(), used=new Map();
  for(const item of data.catalog) {
    if(!item || !validText(item.id)||ids.has(item.id)||!validText(item.category)||!validText(item.name)
      ||!number(item.area,.01,1e8)||!Number.isSafeInteger(item.count)||!number(item.count,1,100000)
      ||(item.width!=null&&!number(item.width,.1,10000))) throw Error("실 목록에 잘못된 값이 있습니다.");
    ids.set(item.id,item);
  }
  for(const obj of data.objects) {
    if(!obj||!validText(obj.id)||objectIds.has(obj.id)||(obj.group!=null&&!validText(obj.group))) throw Error("배치 식별자가 잘못되었습니다.");
    objectIds.add(obj.id);
    if(obj.type==="room" && ids.has(obj.ref) && coordinate(obj.x) && coordinate(obj.y)
      && number(obj.w,1e-10,1e9) && number(obj.h,1e-10,1e9)) {
      if(obj.angle!==undefined&&!number(obj.angle,-Math.PI,Math.PI))throw Error("실 회전 각도에 잘못된 값이 있습니다.");
      if(obj.points!==undefined&&(!Array.isArray(obj.points)||obj.points.length<3||obj.points.length>2000||
        !obj.points.every(p=>p&&coordinate(p.x)&&coordinate(p.y))||!validSharedShape(obj.points)))
        throw Error("다각형 실 윤곽에 잘못된 값이 있습니다.");
      if(obj.openings!==undefined && (!Array.isArray(obj.openings) || obj.openings.length>500 ||
        obj.openings.some(mark=>!mark || !["door","window"].includes(mark.kind) ||
          !Number.isInteger(mark.side) || !number(mark.side,0,3) || !number(mark.t,0,1) ||
          (mark.width!==undefined && !number(mark.width,1e-10,1e9)))))
        throw Error("문·창 기호에 잘못된 값이 있습니다.");
      const quantity=(used.get(obj.ref)||0)+1;
      if(quantity>ids.get(obj.ref).count) throw Error("배치 수량이 실 목록의 수량보다 많습니다.");
      used.set(obj.ref,quantity);
    } else if(obj.type!=="shared" || !Array.isArray(obj.points) || obj.points.length<3 || obj.points.length>2000
      || !obj.points.every(p=>p&&coordinate(p.x)&&coordinate(p.y)) || area(obj)<.001)
      throw Error("배치 도형에 잘못된 값이 있습니다.");
  }
  const settings={...defaults};
  for(const [key,value] of Object.entries(defaults)) {
    const next=data.settings?.[key];
    if(typeof value==="boolean" ? typeof next==="boolean" : number(next,key==="major"?2:key==="wallThickness"?.03:.1,key==="wallThickness"?1.2:10000)) settings[key]=next;
  }
  return {...data,intendedUse:typeof data.intendedUse==="string"?data.intendedUse.slice(0,120):"",settings,program:programBasis.normalize(data.program?.type,data.program?.values)||undefined,
    site:siteGeometry.read(data.site)};
}
function load(next) {
  project=next;selection.clear();folded.clear();expandedAreas.clear();stopDraw();
  $("title").value=project.title;$("search").value="";
  $("intendedUse").value=project.intendedUse||"";
  for(const [key,value] of Object.entries(project.settings)) {
    const input=$(key);
    if(typeof value==="boolean") input.checked=value;else input.value=value*(key==="wallThickness"?1000:1);
  }
  if(width) {if(project.site?.boundary)siteWorkspace.fitSite();else fit();}
  renderCatalog();renderDetails();paint();
}
function download(name,content,type) {
  const blob=content instanceof Blob?content:new Blob([content],{type});
  const url=URL.createObjectURL(blob), link=element("a");
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const nameFor=ext=>(project.title.trim().replace(/[<>:"/\\|?*]/g,"_").slice(0,100)||"공간설계")+"."+ext;
$("open").onclick=()=>$("projectFile").click();
$("save").onclick=()=>download(nameFor("json"),JSON.stringify(project,null,2),"application/json");
$("import").onclick=()=>$("catalogFile").click();
$("reset").onclick=()=>{
  const choice=$("preset").value;
  if(choice!=="blank") {openBasis(choice,null,true);return;}
  if((project.catalog.length || project.objects.length) && !confirm("현재 프로젝트를 새 프로젝트로 바꿀까요? 필요하면 먼저 프로젝트 파일로 저장하세요.")) return;
  load({...presetProject(choice),site:project.site,intendedUse:project.intendedUse||""});persist();message("새 프로젝트를 열었습니다.");
};
$("projectFile").onchange=async e=>{
  const file=e.target.files[0];e.target.value="";
  if(!file)return;
  try {load(readProject(await file.text()));persist();message("프로젝트를 열었습니다.");}
  catch(err) {message(err.message);}
};
function wrapExportText(context,text,maxWidth) {
  const lines=[];
  let line="";
  for(const char of text) {
    if(line && context.measureText(line+char).width>maxWidth) {
      lines.push(line.trimEnd());line=char.trimStart();
    } else line+=char;
  }
  if(line)lines.push(line.trimEnd());
  return lines;
}
function exportLabels(context,view,minFont) {
  if(project.settings.planMode&&!project.settings.planLabels)return {labels:[],legend:[]};
  const labels=[],legend=[];
  for(const obj of project.objects) {
    const b=bounds(obj),p=screen(b,view),w=(b.r-b.x)*view.s,h=(b.b-b.y)*view.s;
    const width=Math.max(0,w-18),height=Math.max(0,h-14);
    const title=obj.type==="room"?room(obj.ref).name:"공용면적";
    const info=areaText(area(obj));
    const dimensions=obj.type==="room"?format(obj.w)+" × "+format(obj.h)+" m":"";
    const x=p.x+w/2,y=p.y+h/2;
    const maximum=Math.min(minFont*2,Math.floor(height/2.3),Math.floor(width));
    let label;
    for(let size=maximum;size>=minFont;size-=2) {
      context.font="bold "+size+"px 'Gothic A1','Malgun Gothic',sans-serif";
      const lines=wrapExportText(context,title,width);
      if(lines.length>2 || lines.some(line=>context.measureText(line).width>width))continue;
      const detailSize=Math.max(minFont,Math.round(size*.78));
      context.font=detailSize+"px 'Gothic A1','Malgun Gothic',sans-serif";
      const lineHeight=size*1.2, detailHeight=detailSize*1.2;
      const showDimensions=dimensions && context.measureText(dimensions).width<=width &&
        lines.length*lineHeight+2*detailHeight<=height;
      const blockHeight=lines.length*lineHeight+(showDimensions?2:1)*detailHeight;
      if(blockHeight>height || context.measureText(info).width>width)continue;
      if(obj.type==="shared") {
        const corners=[{x:p.x+9,y:y-blockHeight/2},{x:p.x+w-9,y:y-blockHeight/2},
          {x:p.x+9,y:y+blockHeight/2},{x:p.x+w-9,y:y+blockHeight/2}];
        const onShape=corners.every(q=>contains(obj,{x:(q.x-view.x)/view.s,y:(q.y-view.y)/view.s}));
        if(!onShape)continue;
      }
      const top=y-blockHeight/2;
      label={x,y,lines,size,detailSize,lineHeight,top,info,dimensions:showDimensions?dimensions:""};
      break;
    }
    if(label)labels.push(label);
    else {
      const number=legend.length+1;
      legend.push(number+". "+title+" · "+info+(dimensions?" · "+dimensions:""));
      const anchor=obj.type==="shared" && !contains(obj,{x:(b.x+b.r)/2,y:(b.y+b.b)/2})
        ? screen(obj.points[0],view) : {x,y};
      labels.push({...anchor,number});
    }
  }
  return {labels,legend};
}
function paintExportLabels(context,labels,minFont) {
  context.textAlign="center";context.textBaseline="middle";
  for(const label of labels) {
    const {x,y,number,lines,size,detailSize,lineHeight,top,info,dimensions}=label;
    if(number) {
      context.font="bold "+minFont+"px 'Gothic A1','Malgun Gothic',sans-serif";
      const tw=context.measureText(String(number)).width;
      context.fillStyle="#fff";context.fillRect(x-tw/2-5,y-minFont*.64,tw+10,minFont*1.28);
      context.strokeStyle="#151515";context.strokeRect(x-tw/2-5,y-minFont*.64,tw+10,minFont*1.28);
      context.fillStyle="#151515";context.fillText(String(number),x,y);
    } else {
      context.fillStyle="#151515";context.font="bold "+size+"px 'Gothic A1','Malgun Gothic',sans-serif";
      lines.forEach((line,index)=>context.fillText(line,x,top+(index+.5)*lineHeight));
      context.font=detailSize+"px 'Gothic A1','Malgun Gothic',sans-serif";
      const detailY=top+lines.length*lineHeight+detailSize*.6;
      context.fillText(info,x,detailY);
      if(dimensions)context.fillText(dimensions,x,detailY+detailSize*1.2);
    }
  }
}
$("png").onclick=()=>{
  const b=allBounds(),pad=64,scale=Math.min(160,(4000-pad*2)/Math.max(1,b.r-b.x,b.b-b.y));
  const planWidth=Math.max(720,Math.ceil((b.r-b.x)*scale+pad*2));
  const planHeight=Math.ceil((b.b-b.y)*scale+pad*2);
  const v={s:scale,x:(planWidth-(b.r+b.x)*scale)/2,y:pad-b.y*scale};
  const minFont=Math.max(19,Math.round(Math.max(planWidth,planHeight)*.011));
  const image=element("canvas"),context=image.getContext("2d");
  const {labels,legend}=exportLabels(context,v,minFont);
  const inset=24,columns=Math.max(1,Math.floor((planWidth-inset*2)/(minFont*12)));
  const columnWidth=(planWidth-inset*2)/columns,gap=16,lineHeight=minFont*1.35;
  const legendRows=[];
  context.font=minFont+"px 'Gothic A1','Malgun Gothic',sans-serif";
  for(let i=0;i<legend.length;i+=columns) {
    const cells=legend.slice(i,i+columns).map(text=>wrapExportText(context,text,columnWidth-gap));
    legendRows.push({cells,height:Math.max(...cells.map(lines=>lines.length))*lineHeight+8});
  }
  image.width=planWidth;
  const footer=project.site&&!project.site.hidden&&project.site.kind==="map"&&(!project.settings.planMode||project.settings.planBackground)?lineHeight+12:0;
  image.height=Math.ceil(planHeight+(legend.length?inset*2+lineHeight+legendRows.reduce((sum,row)=>sum+row.height,0):0)+footer);
  render(context,planWidth,planHeight,v,false);
  paintExportLabels(context,labels,minFont);
  if(legend.length) {
    context.fillStyle="#fff";context.fillRect(0,planHeight,image.width,image.height-planHeight);
    context.fillStyle="#151515";context.textAlign="left";context.textBaseline="top";
    context.font="bold "+minFont+"px 'Gothic A1','Malgun Gothic',sans-serif";context.fillText("공간 범례",inset,planHeight+inset);
    context.font=minFont+"px 'Gothic A1','Malgun Gothic',sans-serif";
    let y=planHeight+inset+lineHeight;
    for(const row of legendRows) {
      row.cells.forEach((lines,col)=>lines.forEach((line,i)=>context.fillText(line,inset+col*columnWidth,y+i*lineHeight)));
      y+=row.height;
    }
  }
  if(footer) {
    context.fillStyle="#fff";context.fillRect(0,image.height-footer,image.width,footer);
    context.font=Math.min(18,minFont)+"px 'Gothic A1','Malgun Gothic',sans-serif";context.textAlign="left";context.textBaseline="middle";
    context.fillStyle="#45423f";context.fillText(siteWorkspace.credit,12,image.height-footer/2,image.width-24);
  }
  image.toBlob(blob=>{if(blob)download(nameFor("png"),blob);else message("PNG를 생성할 수 없습니다.");});
};
function cadGeometry() {
  const origin=project.site?.origin;
  const reference=p=>origin?{x:p.x+origin.x,y:p.y-origin.y}:p;
  const result=project.settings.planMode?floorPlanCad(reference):project.objects.map(o=>{
    const vertices=objectVertices(o);
    const symbols=(o.openings||[]).flatMap(mark=>openingGeometry(o,mark).lines);
    return {outline:vertices.map(reference),symbols:symbols.map(line=>line.map(reference))};
  });
  if(project.site?.boundary)result.unshift({outline:project.site.boundary.map(reference),symbols:[],layer:"SITE_BOUNDARY"});
  return result;
}
function dxfContent() {
  const entities=cadGeometry();
  const rows=[0,"SECTION",2,"HEADER",9,"$ACADVER",1,"AC1015",9,"$INSUNITS",70,6,0,"ENDSEC"];
  cadLineStyle.tables(rows,[...new Set(["0",...entities.map(entity=>entity.layer||"0")])]);
  rows.push(0,"SECTION",2,"ENTITIES");
  for(const {outline,symbols,layer,closed} of entities) {
    rows.push(0,"LWPOLYLINE",100,"AcDbEntity",8,layer||"0",6,layer==="SITE_BOUNDARY"?cadLineStyle.name:"CONTINUOUS",100,"AcDbPolyline",90,outline.length,70,closed===false?0:layer==="SITE_BOUNDARY"?129:1);
    for(const p of outline) rows.push(10,p.x,20,-p.y);
    for(const [start,end] of symbols) {
      rows.push(0,"LINE",100,"AcDbEntity",8,layer||"0",100,"AcDbLine",10,start.x,20,-start.y,30,0,11,end.x,21,-end.y,31,0);
    }
  }
  rows.push(0,"ENDSEC",0,"EOF");
  return rows.join("\r\n")+"\r\n";
}
$("dxf").onclick=()=>download(nameFor("dxf"),dxfContent(),"application/dxf");
const csvExample="구분,실명,단위면적,수량,폭(m)\r\n일반교실,일반교실,63,41,7\r\n특별교실,과학실,94.5,1,7\r\n";
$("template").onclick=()=>download("공간프로그램_양식.csv","\uFEFF"+csvExample,"text/csv;charset=utf-8");
function parseCSV(text) {
  const rows=[];let row=[], value="", quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"' && quoted && text[i+1]==='"') {value+='"';i++;}
    else if(c==='"') quoted=!quoted;
    else if(!quoted && (c==="," || c==="\n" || c==="\r")) {
      row.push(value);value="";
      if(c!==",") {rows.push(row);row=[];if(c==="\r" && text[i+1]==="\n")i++;}
    } else value+=c;
  }
  if(quoted) throw Error("CSV의 따옴표를 확인하세요.");
  row.push(value);rows.push(row);return rows;
}
async function readWorkbook(buffer) {
  const bytes=new Uint8Array(buffer), d=new DataView(buffer);
  const u16=p=>d.getUint16(p,true),u32=p=>d.getUint32(p,true);
  const utf=new TextDecoder(), members=new Map();
  let end=bytes.length-22;
  while(end>=Math.max(0,bytes.length-65557) && u32(end)!==0x06054b50) end--;
  if(end<Math.max(0,bytes.length-65557)) throw Error("올바른 XLSX 파일이 아닙니다.");
  let p=u32(end+16);
  for(let i=0;i<u16(end+10);i++) {
    if(u32(p)!==0x02014b50) throw Error("XLSX 파일 목록을 읽을 수 없습니다.");
    const size=u16(p+28);
    members.set(utf.decode(bytes.subarray(p+46,p+46+size)),{method:u16(p+10),size:u32(p+20),expanded:u32(p+24),offset:u32(p+42)});
    p+=46+size+u16(p+30)+u16(p+32);
  }
  async function xml(name) {
    const entry=members.get(name);
    if(!entry)return null;
    const o=entry.offset;
    if(u32(o)!==0x04034b50 || entry.expanded>25e6) throw Error("XLSX 내부 파일을 읽을 수 없습니다.");
    const start=o+30+u16(o+26)+u16(o+28);
    let data=bytes.subarray(start,start+entry.size);
    if(entry.method===8) {
      const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      data=new Uint8Array(await new Response(stream).arrayBuffer());
    } else if(entry.method!==0) throw Error("지원하지 않는 XLSX 압축 형식입니다.");
    const parsed=new DOMParser().parseFromString(utf.decode(data),"application/xml");
    if(parsed.querySelector("parsererror")) throw Error("XLSX 내부 문서를 읽을 수 없습니다.");
    return parsed;
  }
  const nodes=(root,name)=>Array.from(root?.getElementsByTagNameNS("*",name)||[]);
  const [workbook,rels,strings]=await Promise.all(["xl/workbook.xml","xl/_rels/workbook.xml.rels","xl/sharedStrings.xml"].map(xml));
  const sheet=nodes(workbook,"sheet")[0];
  const rid=sheet && Array.from(sheet.attributes).find(a=>a.localName==="id")?.value;
  const target=nodes(rels,"Relationship").find(n=>n.getAttribute("Id")===rid)?.getAttribute("Target");
  const sheetName=target?new URL(target,"https://xlsx.invalid/xl/workbook.xml").pathname.slice(1):"xl/worksheets/sheet1.xml";
  const document=await xml(sheetName);
  if(!document)throw Error("엑셀의 첫 시트를 읽을 수 없습니다.");
  const plain=node=>nodes(node,"t").map(t=>t.textContent).join("");
  const shared=nodes(strings,"si").map(plain);
  return nodes(document,"row").map(row=>{
    const values=[];
    for(const cell of nodes(row,"c")) {
      const letters=cell.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
      const index=letters?Array.from(letters).reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1:values.length;
      const value=nodes(cell,"v")[0]?.textContent||"";
      const kind=cell.getAttribute("t");
      values[index]=kind==="s"?shared[Number(value)]||"":kind==="inlineStr"?plain(cell):value;
    }
    return values;
  });
}
function catalogFromRows(rows) {
  const aliases=[["구분","분류","카테고리","category"],["실명","실이름","공간명","name"],
    ["단위면적","단위면적m2","면적","면적m2","area"],["수량","개수","count"],["폭","폭m","너비","width"]];
  const normalize=s=>String(s??"").toLowerCase().replace(/㎡|m²/g,"m2").replace(/[\s()\[\]]/g,"");
  const header=rows.findIndex(row=>aliases.slice(0,4).every(names=>row.some(cell=>names.includes(normalize(cell)))));
  if(header<0)throw Error("첫 시트에서 구분, 실명, 단위면적, 수량 열을 찾을 수 없습니다.");
  const cols=aliases.map(names=>rows[header].findIndex(cell=>names.includes(normalize(cell))));
  const data=[];let lastGroup="";
  for(let i=header+1;i<rows.length;i++) {
    const [category,name,area,count,width]=cols.map(j=>String(rows[i][j]??"").trim());
    if(category)lastGroup=category;
    if(!name && !area && !count && !width)continue;
    const numeric=value=>Number(value.replace(/,/g,"").replace(/\s*(㎡|m²|m2|m)$/i,""));
    const a=numeric(area), n=numeric(count), w=width?numeric(width):undefined;
    if(!lastGroup||!name||!Number.isFinite(a)||a<.01||a>1e8||!Number.isSafeInteger(n)||n<1||n>100000||
      (w!==undefined&&(!Number.isFinite(w)||w<.1||w>10000))) throw Error("표의 "+(i+1)+"번째 데이터 줄에서 실명, 면적, 수량 또는 폭을 확인하세요.");
    data.push([lastGroup,name,a,n,w]);
  }
  if(!data.length||data.length>2000)throw Error("실 목록에 1~2,000개의 항목을 입력하세요.");
  return makeCatalog(data);
}
$("catalogFile").onchange=async e=>{
  const file=e.target.files[0];e.target.value="";
  if(!file)return;
  try {
    if(file.size>20e6)throw Error("20MB 이하의 엑셀 또는 CSV 파일을 선택하세요.");
    const rows=/\.csv$/i.test(file.name)?parseCSV(await file.text()):await readWorkbook(await file.arrayBuffer());
    const catalog=catalogFromRows(rows);
    if(project.objects.length && !confirm("새 실 목록을 불러오면 현재 배치가 초기화됩니다. 계속할까요?"))return;
    load({title:file.name.replace(/\.[^.]+$/,""),catalog,objects:[],settings:{...project.settings},site:project.site});
    persist();message("실 목록 "+catalog.length+"개 항목을 불러왔습니다.");
  } catch(err) {message(err.message);}
};


function dimensionValue(n) {return Number(n.toPrecision(10));}
function resizeRoom(obj,axis,value) {
  const fixedArea=room(obj.ref).area;
  obj[axis]=value;
  obj[axis==="w"?"h":"w"]=fixedArea/value;
  selection=new Set([obj.id]);
  message(room(obj.ref).name+" 크기 변경 · "+areaText(fixedArea)+" 유지");
  commit();
}
function sizeEditor(obj,index) {
  const form=element("form",undefined,"areaSizeRow");
  form.noValidate=true;
  let axis="w";
  const fixedArea=room(obj.ref).area;
  const inputs={};
  for(const [key,title] of [["w","폭"],["h","깊이"]]) {
    const label=element("label",title), field=element("input");
    field.type="number";field.min=".1";field.max="10000";field.step="any";field.required=true;
    field.value=dimensionValue(obj[key]);
    field.setAttribute("aria-label",room(obj.ref).name+" "+(index+1)+"번 "+title+" (m)");
    inputs[key]=field;label.append(field);form.append(label);
    field.oninput=()=>{
      axis=key;
      const value=field.valueAsNumber;
      if(value>0) inputs[key==="w"?"h":"w"].value=dimensionValue(fixedArea/value);
    };
  }
  const apply=element("button",(index+1)+"번 적용");
  form.append(apply);
  form.onsubmit=e=>{
    e.preventDefault();
    if(inputs[axis].reportValidity()) resizeRoom(obj,axis,inputs[axis].valueAsNumber);
  };
  return form;
}

function plannedRoom(item,basisType) {
  const {key,category,name,area,count,width}=item;
  return {id:uid(),basisKey:key,basisType,category,name,area,count,width};
}
function presetProject(type,values) {
  const model=programBasis.resolve(type,values);
  if(!model)return {title:"새 공간 프로그램",catalog:[],objects:[],settings:{...defaults}};
  const catalog=model.rooms.map(item=>plannedRoom(item,type)), placed=new Map(), objects=[];
  for(const [key,x,y] of model.definition.placements) {
    const item=catalog.find(entry=>entry.basisKey===key);
    if(!item || (placed.get(key)||0)>=item.count)continue;
    placed.set(key,(placed.get(key)||0)+1);
    const w=item.width,h=item.area/w;
    let left=x;
    for(const other of objects.filter(obj=>y<obj.y+obj.h&&y+h>obj.y).sort((a,b)=>a.x-b.x)) {
      if(left<other.x+other.w&&left+w>other.x)left=other.x+other.w+1;
    }
    objects.push({id:uid(),type:"room",ref:item.id,x:left,y,w,h});
  }
  return {title:model.definition.title(model.config.values),catalog,objects,settings:{...defaults},program:model.config};
}

let basisItemId=null;
const basisType=$("basisType"), basisDialog=$("basisDialog");
basisType.append(element("option","유형 선택"));
basisType.firstChild.value="";
for(const [key,definition] of Object.entries(programBasis.types)) {
  const option=element("option",definition.label);
  option.value=key;
  basisType.append(option);
}
function activeBasis() {
  const type=project.program?.type||programBasis.infer(project);
  return programBasis.resolve(type,project.program?.values);
}
function openBasis(type, itemId, newProject=false) {
  const active=activeBasis();
  basisItemId=itemId||null;
  basisType.value=type||active?.config.type||"";
  const current=basisType.value===active?.config.type && !newProject?active.config.values:undefined;
  buildBasisFields(current);
  $("basisMessage").textContent=newProject?"유형과 규모를 검토한 뒤 새 프로젝트를 시작하세요.":"";
  if(!basisDialog.open)basisDialog.showModal();
  basisDialog.querySelector(".basisBody").scrollTop=0;
}
function buildBasisFields(values) {
  const config=programBasis.normalize(basisType.value,values);
  const fields=$("basisParameters");
  fields.replaceChildren();
  if(config)for(const item of programBasis.types[config.type].fields) {
    const label=element("label",item.label);
    const box=element("span",undefined,"basisInput");
    const input=element(item.options?"select":"input");
    input.name=item.id;
    if(item.options) for(const value of item.options) {
      const option=element("option",String(value));option.value=value;input.append(option);
    }
    else { input.type="number";input.required=true;input.min=item.min;input.max=item.max;input.step=1; }
    input.value=config.values[item.id];box.append(input,element("small",item.unit));label.append(box);fields.append(label);
  }
  renderBasis();
}
function readBasis() {
  if(!$("basisForm").checkValidity())return null;
  return programBasis.resolve(basisType.value,Object.fromEntries(
    [...$("basisParameters").querySelectorAll("input,select")].map(input=>[input.name,Number(input.value)])
  ));
}
function sourceList(ids) {
  const list=element("ul",undefined,"basisSources");
  for(const id of [...new Set(ids)]) {
    const source=programBasis.sources[id];
    if(!source)continue;
    const [kind,title,where,url]=source;
    const item=element("li");
    const link=element("a",title);
    link.href=url;link.target="_blank";link.rel="noopener noreferrer";
    item.append(element("span",kind,"basisTag"),link,element("small",where));
    list.append(item);
  }
  return list;
}
function reviewRule(rule,placed) {
  const from=placed.get(rule.a)||[], to=placed.get(rule.b)||[];
  const notation=rule.separate?`평면 이격 ${rule.metres}m 미만 확인`:`평면 간격 가정 ${rule.metres}m 이내`;
  if(!from.length||!to.length)return `미배치 · ${notation}`;
  const affected=from.filter(a=>to.some(b=>{
    const gap=Math.hypot(Math.max(0,a.x-b.r,b.x-a.r),Math.max(0,a.y-b.b,b.y-a.b));
    return rule.separate ? gap<rule.metres : gap<=rule.metres;
  })).length;
  const checked=rule.separate?"이격 검토 필요":"인접 후보 확인";
  return `${checked} ${affected}/${from.length}개 · ${notation}`;
}
function basisList(title,items) {
  const section=element("section",undefined,"basisSection");
  section.append(element("h3",title));
  const list=element("ul",undefined,"basisList");
  for(const text of items)list.append(element("li",text));
  section.append(list);
  return section;
}
function basisRow(item,current) {
  const details=element("details",undefined,"basisPlanRow");
  const label=element("summary");
  label.append(element("span",item.name),element("b",`${format(item.area)}㎡ × ${format(item.count)}`));
  details.append(label,element("p",item.formula),element("p",item.plan));
  if(current && (current.area!==item.area||current.count!==item.count)) {
    details.append(element("p",`현재 프로젝트 ${format(current.area)}㎡ × ${format(current.count)} · 위 값은 추천 프로그램입니다.`,"basisOverride"));
  }
  details.append(sourceList(item.sources));
  return details;
}
function renderBasis() {
  const model=readBasis(), result=$("basisResults"), detail=$("basisRoom");
  const actions=[$("connectBasis"),$("appendBasis"),$("startBasis")];
  result.replaceChildren();detail.replaceChildren();detail.hidden=true;
  actions.forEach(button=>button.disabled=!model);
  if(!model) {
    $("basisDescription").textContent=basisType.value?"입력값을 허용 범위 안에서 확인하세요.":"공간 구성과 출처를 볼 프로젝트 유형을 고르세요.";
    return;
  }
  const {definition,rooms,totals,references}=model;
  $("basisDescription").textContent=definition.description;
  const linked=project.catalog.map(item=>[item,programBasis.match(item,model)]).filter(([,match])=>match);
  const byRoom=new Map(linked.map(([item,row])=>[row.key,item]));
  const byId=new Map(linked.map(([item,row])=>[item.id,row.key]));
  const missing=rooms.filter(row=>!byRoom.has(row.key)).length;
  $("appendBasis").textContent=missing?`누락 실 ${missing}종 추가`:"누락 실 추가";
  $("appendBasis").disabled=missing===0;

  const selected=basisItemId?room(basisItemId):null, selectedBasis=programBasis.match(selected,model);
  if(selectedBasis) {
    detail.hidden=false;
    const related=definition.rules.filter(rule=>[rule.a,rule.b].includes(selectedBasis.key));
    detail.append(element("h3",selected.name+" · 실 계획 근거"),element("p",selectedBasis.formula),
      element("p",selectedBasis.plan),
      element("p",`현재 ${areaText(selected.area)} × ${selected.count} · 추천 ${areaText(selectedBasis.area)} × ${selectedBasis.count}`,"basisOverride"));
    if(related.length)detail.append(basisList("연결되는 실·배치 조건",related.map(rule=>rule.text)));
    detail.append(sourceList(selectedBasis.sources));
  }

  const budget=element("section",undefined,"basisSection");
  budget.append(element("h3","추천 프로그램 면적"),element("p","실별 단위면적과 수량을 곱한 합계입니다. 일반 복도·벽체·설비 샤프트 등은 별도 검토 항목입니다.","basisMuted"));
  const summary=element("dl",undefined,"basisTotals");
  for(const [scope,total] of Object.entries(totals)) {
    const row=element("div");row.append(element("dt",scope+" 소계"),element("dd",areaText(total)));summary.append(row);
  }
  budget.append(summary);result.append(budget);
  if(references.length) {
    const standards=element("section",undefined,"basisSection basisStandard");
    standards.append(element("h3","법령 참조값"));
    for(const row of references) {
      standards.append(element("strong",row.label+(row.value===null?"":" · "+areaText(row.value))),
        element("p",row.formula));
      if(row.value!==null&&row.comparisonScopes) {
        const provisional=row.comparisonScopes.reduce((sum,scope)=>sum+(totals[scope]||0),0);
        const difference=provisional-row.value;
        const balance=difference<0?`참조값까지 ${areaText(-difference)} 추가 검토`
          :difference>0?`참조값보다 ${areaText(difference)} 많음`:"참조값과 동일";
        standards.append(element("p",`추천 배정 소계 ${areaText(provisional)} · ${balance}`,"basisOverride"));
      }
      standards.append(element("p",row.text,"basisMuted"),sourceList([row.source]));
    }
    result.append(standards);
  }
  result.append(basisList("이용자·운영 동선",definition.zones));
  const adjacency=element("details",undefined,"basisSection");
  adjacency.open=true;
  adjacency.append(element("summary","실의 인접·분리 관계"));
  adjacency.append(element("p","현재 도면의 상자 가장자리 간 평면 거리로 확인합니다. 동선 길이·문 연결·층·방음은 도면에서 따로 검토하세요.","basisMuted"));
  const placed=new Map();
  for(const object of project.objects) {
    const key=object.type==="room"?byId.get(object.ref):null;
    if(!key)continue;
    if(!placed.has(key))placed.set(key,[]);
    placed.get(key).push(bounds(object));
  }
  const ruleList=element("ul",undefined,"basisRules");
  const available=new Set(rooms.map(row=>row.key));
  for(const rule of definition.rules) {
    if(!available.has(rule.a)||!available.has(rule.b))continue;
    const item=element("li",rule.text);
    item.append(element("small",reviewRule(rule,placed)));
    ruleList.append(item);
  }
  adjacency.append(ruleList);result.append(adjacency);
  const table=element("details",undefined,"basisSection");
  table.open=true;
  table.append(element("summary",`실별 산정 및 근거 ${rooms.length}종`));
  table.append(element("p","실별 수량·면적은 앱의 초기 설계 가정입니다. 출처는 해당 공간의 구성과 계획 고려사항을 뒷받침합니다.","basisMuted"));
  for(const [category,items] of Map.groupBy(rooms,row=>row.category)) {
    const group=element("div",undefined,"basisGroup");
    group.append(element("h4",category));
    for(const item of items)group.append(basisRow(item,byRoom.get(item.key)));
    table.append(group);
  }
  result.append(table,basisList("검토 체크리스트",definition.checks));
  const referencesSection=element("section",undefined,"basisSection");
  referencesSection.append(element("h3","근거 원문"),sourceList(definition.sources));
  result.append(referencesSection);
}
$("openBasis").onclick=()=>openBasis();
$("closeBasis").onclick=()=>basisDialog.close();
$("basisForm").onsubmit=e=>e.preventDefault();
basisType.onchange=()=>{basisItemId=null;$("basisMessage").textContent="";buildBasisFields();};
$("basisParameters").oninput=()=>{
  $("basisMessage").textContent="";
  renderBasis();
};
$("connectBasis").onclick=()=>{
  const model=readBasis();
  if(!model)return;
  project.program=model.config;
  commit();renderBasis();
  $("basisMessage").textContent="현재 프로젝트의 설계 근거를 저장했습니다. 기존 실과 도면을 유지했습니다.";
};
$("appendBasis").onclick=()=>{
  const model=readBasis();
  if(!model)return;
  const existing=new Set(project.catalog.map(item=>programBasis.match(item,model)?.key));
  const missing=model.rooms.filter(item=>!existing.has(item.key));
  if(project.catalog.length+missing.length>2000) {
    $("basisMessage").textContent="실 목록은 최대 2,000개 항목까지 저장할 수 있습니다.";
    return;
  }
  project.program=model.config;
  project.intendedUse=$("intendedUse").value.trim().slice(0,120);
  project.catalog.push(...missing.map(item=>plannedRoom(item,model.config.type)));
  $("search").value="";
  commit();renderBasis();
  $("basisMessage").textContent=`누락 실 ${missing.length}종을 추가했습니다. 기존 수량·면적과 배치를 유지했습니다.`;
};
$("startBasis").onclick=()=>{
  const model=readBasis();
  if(!model)return;
  if((project.catalog.length||project.objects.length)&&!confirm("현재 프로젝트를 새 프로젝트로 바꿀까요? 필요하면 먼저 프로젝트 파일로 저장하세요."))return;
  const next=presetProject(model.config.type,model.config.values);
  next.intendedUse=$("intendedUse").value.trim().slice(0,120);
  if(project.site) {
    next.site=project.site;
    next.objects=[];
  }
  load(next);
  $("preset").value=model.config.type;
  basisDialog.close();
  persist();
  message(model.definition.label+" 설계 근거를 적용한 새 프로젝트를 열었습니다.");
};

let editedType=null;
const typeFields={category:$("typeCategory"),name:$("typeName"),area:$("typeArea"),count:$("typeCount"),width:$("typeWidth")};
function openTypeEditor(item) {
  editedType=item||null;
  $("typeTitle").textContent=item?"실 항목 편집":"실 항목 추가";
  $("deleteType").hidden=!item;
  $("typeFeedback").textContent="";
  $("typeArea").readOnly=$("typeWidth").readOnly=false;
  for(const [key,field] of Object.entries(typeFields)) field.value=item?.[key]??(key==="count"?1:"");
  $("categoryOptions").replaceChildren(...[...new Set(project.catalog.map(entry=>entry.category))].map(category=>{
    const option=element("option");option.value=category;return option;
  }));
  $("typeDialog").showModal();
}
$("addType").onclick=()=>openTypeEditor();
$("typeDialog").addEventListener("close",()=>{pendingRoom=null;});
$("cancelType").onclick=()=>$("typeDialog").close();
$("typeForm").onsubmit=e=>{
  e.preventDefault();
  const category=typeFields.category.value.trim(), name=typeFields.name.value.trim();
  const area=typeFields.area.valueAsNumber, count=typeFields.count.valueAsNumber;
  const width=typeFields.width.value?typeFields.width.valueAsNumber:undefined;
  const placed=editedType?(counts().get(editedType.id)||0):0;
  if(!category || !name) {$("typeFeedback").textContent="구분과 실명을 입력하세요.";return;}
  if(count<placed) {$("typeFeedback").textContent="이미 "+placed+"개가 배치되어 있습니다. 도면에서 먼저 삭제한 후 수량을 줄이세요.";return;}
  const values={category,name,area,count,width};
  if(editedType) {
    if(editedType.area!==area) {
      for(const obj of project.objects) if(obj.type==="room" && obj.ref===editedType.id && !obj.points) obj.h=area/obj.w;
    }
    Object.assign(editedType,values);
  } else {
    const item={id:uid(),...values};
    project.catalog.push(item);
    if(pendingRoom) {
      const box={id:uid(),type:"room",ref:item.id,...pendingRoom};
      project.objects.push(box);selection=new Set([box.id]);
    }
  }
  folded.delete(category);
  $("search").value="";
  $("typeDialog").close();
  message(name+" 항목을 저장했습니다.");
  commit();
};
$("deleteType").onclick=()=>{
  if(!editedType)return;
  const {id,name}=editedType;
  const placed=counts().get(id)||0;
  const detail=placed?" 도면에 배치된 "+placed+"개도 함께 삭제됩니다.":"";
  if(!confirm(name+" 항목을 삭제할까요?"+detail))return;
  project.catalog=project.catalog.filter(item=>item.id!==id);
  project.objects=project.objects.filter(obj=>{
    if(obj.type!=="room"||obj.ref!==id)return true;
    selection.delete(obj.id);return false;
  });
  expandedAreas.delete(id);
  $("typeDialog").close();
  message(name+" 항목을 삭제했습니다.");
  commit();
};



function restoreRotation(rotation) {
  for(const [obj,original] of rotation.items) {
    if(original.angle===undefined)delete obj.angle;
    Object.assign(obj,original);
  }
}
function rotateOnCanvas(pixel,free) {
  const rotation=drag.rotation,{items,center,start}=rotation;
  const p=world(pixel);
  if(Math.hypot(p.x-center.x,p.y-center.y)*view.s<8)return;
  const delta=Math.atan2(p.y-center.y,p.x-center.x)-start;
  let correction=0,snap;
  if(!free&&project.settings.objectSnap) {
    const original=items[0][1];
    const angleOf=([a,b])=>Math.atan2(b.y-a.y,b.x-a.x);
    const edgeLength=([a,b])=>Math.hypot(b.x-a.x,b.y-a.y);
    const source=original.points?sidesOf(original.points).sort((a,b)=>edgeLength(b)-edgeLength(a)).slice(0,8).map(angleOf):[original.angle||0];
    const boundary=project.site?.boundary;
    const targets=[{angle:0,name:"수평·수직"}];
    const movingIds=new Set(items.map(([obj])=>obj.id));
    const nearby=project.objects.filter(obj=>!movingIds.has(obj.id))
      .flatMap(obj=>sidesOf(objectVertices(obj))).filter(edge=>edgeLength(edge)>.05)
      .map(edge=>({edge,distance:distanceToSegment(center,...edge)}))
      .sort((a,b)=>a.distance-b.distance).slice(0,8);
    for(const {edge} of nearby)targets.push({angle:angleOf(edge),name:"객체 변 평행·직각",edge});
    if(boundary) {
      const nearest=sidesOf(boundary).filter(edge=>edgeLength(edge)>.05)
        .map(edge=>({edge,distance:distanceToSegment(center,...edge)}))
        .sort((a,b)=>a.distance-b.distance).slice(0,8);
      for(const {edge} of nearest)targets.push({angle:angleOf(edge),name:"대지 경계 평행·직각",edge});
    }
    const rightAngle=Math.PI/2;
    let best=5*Math.PI/180;
    for(const target of targets)for(const axis of source) {
      const offset=target.angle-axis-delta;
      const shift=offset-rightAngle*Math.round(offset/rightAngle);
      if(Math.abs(shift)<best) {
        best=Math.abs(shift);correction=shift;snap=target;
      }
    }
  }
  for(const [obj,original] of items)rotatedObject(obj,original,center,delta+correction);
  const display=items.length===1&&!items[0][0].points?items[0][0].angle:delta+correction;
  const degrees=Math.round(Math.atan2(Math.sin(display),Math.cos(display))*180/Math.PI*10)/10;
  rotation.pixel=pixel;rotation.snap=snap;
  rotation.caption=degrees+"°"+(snap?" · "+snap.name:"");
}
function drawRotationGuide(context,v) {
  const {center,pixel,snap,caption}=drag.rotation;
  if(!pixel)return;
  const a=screen(center,v);
  context.save();
  if(snap?.edge) {
    path(context,snap.edge,v,false);context.strokeStyle="#167e92";context.lineWidth=4;context.stroke();
  }
  context.setLineDash([5,4]);context.strokeStyle="#167e92";context.lineWidth=1.5;
  context.beginPath();context.moveTo(a.x,a.y);context.lineTo(pixel.x,pixel.y);context.stroke();
  context.setLineDash([]);context.fillStyle="#167e92";
  context.beginPath();context.arc(a.x,a.y,3,0,Math.PI*2);context.fill();
  context.font="bold 12px 'Gothic A1','Malgun Gothic',sans-serif";
  const w=context.measureText(caption).width+14;
  const x=Math.max(4,Math.min(width-w-4,pixel.x+14)),y=Math.max(4,Math.min(height-25,pixel.y-23));
  context.fillStyle="#f9ffff";context.fillRect(x,y,w,21);
  context.fillStyle="#155162";context.textBaseline="middle";context.fillText(caption,x+7,y+10.5);
  context.restore();
}
function roomHandles() {
  const items=chosen(),obj=items[0];
  if(drawing||openingMode||!obj)return [];
  const b=selectionBounds(items),p=screen(b),w=(b.r-b.x)*view.s,h=(b.b-b.y)*view.s;
  const rotateY=p.y>=32?p.y-22:p.y+h+22;
  const rotation={obj,box:b,kind:"rotate",x:p.x+w/2,y:rotateY,cursor:"grab",
    label:"드래그하여 회전 · Alt를 누르면 스냅 해제"};
  if(items.length>1||(obj.type==="room"&&obj.points))return [rotation];
  const middle=(a,b)=>screen({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const vertices=obj.type==="room"?objectVertices(obj):boxCorners(b);
  return [
    rotation,
    {obj,kind:"w",side:1,sign:1,...middle(vertices[1],vertices[2]),cursor:resizeCursor(obj,"w"),label:"오른쪽 변 드래그: 폭 조절 · 객체 스냅"},
    {obj,kind:"h",side:2,sign:1,...middle(vertices[2],vertices[3]),cursor:resizeCursor(obj,"h"),label:"아래쪽 변 드래그: 깊이 조절 · 객체 스냅"},
    {obj,kind:"w",side:3,sign:-1,...middle(vertices[3],vertices[0]),cursor:resizeCursor(obj,"w"),label:"왼쪽 변 드래그: 폭 조절 · 객체 스냅"},
    {obj,kind:"h",side:0,sign:-1,...middle(vertices[0],vertices[1]),cursor:resizeCursor(obj,"h"),label:"위쪽 변 드래그: 깊이 조절 · 객체 스냅"}
  ];
}
function roomHandleAt(point) {
  return roomHandles().find(handle=>Math.hypot(handle.x-point.x,handle.y-point.y)<=12);
}
function drawRoomHandles(context) {
  const handles=roomHandles();
  if(!handles.length)return;
  const [rotate]=handles, b=rotate.box, p=screen(b);
  const bottom=screen({x:b.x,y:b.b}).y;
  context.save();
  context.strokeStyle="#151515";context.lineWidth=1.5;
  context.beginPath();context.moveTo(rotate.x,rotate.y<p.y?p.y:bottom);context.lineTo(rotate.x,rotate.y);
  context.stroke();
  for(const handle of handles) {
    const {kind,x,y}=handle;
    context.fillStyle="#fff";context.beginPath();
    if(kind==="rotate")context.arc(x,y,10,0,Math.PI*2);
    else context.rect(x-5,y-5,10,10);
    context.fill();context.stroke();
    if(kind==="rotate") {
      context.textAlign="center";context.textBaseline="middle";context.font="bold 15px 'Gothic A1','Malgun Gothic',sans-serif";
      context.fillStyle="#151515";context.fillText("↻",x,y+.5);
    }
  }
  context.restore();
}
function resizeCursor(obj,kind) {
  const angle=(obj.type==='room'?obj.angle||0:0)+(kind==='h'?Math.PI/2:0);
  return ['ew-resize','nwse-resize','ns-resize','nesw-resize'][(Math.round(angle/(Math.PI/4))%4+4)%4];
}
function resizeSnap(raw,candidateAt,side,direction,min,max,targets) {
  const reach=12/view.s;
  const vertices=obj=>obj.type==='shared'?boxCorners(bounds(obj)):objectVertices(obj);
  const source=vertices(candidateAt(raw)),a=source[side],b=source[(side+1)%4];
  const middle={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  let best;
  for(const target of targets)for(const [c,d] of sidesOf(objectVertices(target))) {
    const length=Math.hypot(d.x-c.x,d.y-c.y);if(length<1e-8)continue;
    const u={x:(d.x-c.x)/length,y:(d.y-c.y)/length},n={x:-u.y,y:u.x};
    const rate=direction.x*n.x+direction.y*n.y;if(Math.abs(rate)<1e-8)continue;
    const delta=((c.x-middle.x)*n.x+(c.y-middle.y)*n.y)/rate;
    const value=raw+delta,distance=Math.abs(delta);
    if(value<min||value>max||distance>reach)continue;
    const next=vertices(candidateAt(value)),p=next[side],q=next[(side+1)%4];
    const parallel=Math.abs((q.x-p.x)*n.x+(q.y-p.y)*n.y)<1e-7*Math.max(1,Math.hypot(q.x-p.x,q.y-p.y));
    const along=point=>(point.x-c.x)*u.x+(point.y-c.y)*u.y;
    if(parallel) {
      if(Math.min(along(p),along(q))>length+1e-8||Math.max(along(p),along(q))<-1e-8)continue;
    } else {
      const t=along({x:(p.x+q.x)/2,y:(p.y+q.y)/2});if(t<0||t>length)continue;
    }
    if(!best||(parallel&&!best.parallel)||(parallel===best.parallel&&distance<best.distance))
      best={value,distance,parallel,guides:[{a:c,b:d},{a:p,b:q}]};
  }
  return best;
}
function resizeOnCanvas(dx,dy) {
  const {resize,original}=drag;
  const {obj,kind}=resize,sign=resize.sign||1,side=resize.side??(kind==='w'?1:2);
  const angle=obj.type==='room'?original.angle||0:0;
  const local=rotateVector(dx/view.s,dy/view.s,-angle);
  const b=bounds(original),size=obj.type==='shared'?(kind==='w'?b.r-b.x:b.b-b.y):original[kind];
  const requested=size+sign*(kind==='w'?local.x:local.y);
  const minimum=obj.type==='shared'?Math.min(size,Math.max(.1,size*.00101/area(original))):Math.min(.1,size);
  const maximum=Math.max(10000,size),raw=Math.max(minimum,Math.min(maximum,requested));
  const direction=rotateVector(kind==='w'?sign:0,kind==='h'?sign:0,angle);
  const candidateAt=value=>{
    const result={...original};
    if(obj.type==='shared') {
      const anchor=kind==='w'?(sign>0?b.x:b.r):(sign>0?b.y:b.b),scale=value/size;
      result.points=original.points.map(p=>kind==='w'?{x:anchor+(p.x-anchor)*scale,y:p.y}:{x:p.x,y:anchor+(p.y-anchor)*scale});
    } else {
      const fixedArea=room(obj.ref).area;
      result.w=kind==='w'?value:fixedArea/value;result.h=kind==='h'?value:fixedArea/value;
      const shift=rotateVector(kind==='w'?sign*(value-size)/2:0,kind==='h'?sign*(value-size)/2:0,angle);
      result.x=original.x+original.w/2+shift.x-result.w/2;
      result.y=original.y+original.h/2+shift.y-result.h/2;
    }
    return result;
  };
  const snap=project.settings.objectSnap?resizeSnap(raw,candidateAt,side,direction,minimum,maximum,project.objects.filter(other=>other!==obj)):null;
  const value=Math.max(minimum,Math.min(maximum,snap?snap.value:rounded(raw)));
  drag.guides=snap?snap.guides:[];
  Object.assign(obj,candidateAt(value));
}

function objectEdges(objects,dx=0,dy=0) {
  const edges=[];
  for(const obj of objects) {
    const vertices=objectVertices(obj);
    for(const [a,z] of sidesOf(vertices)) {
      if(Math.abs(a.x-z.x)<1e-8)
        edges.push({axis:"x",line:a.x+dx,min:Math.min(a.y,z.y)+dy,max:Math.max(a.y,z.y)+dy});
      if(Math.abs(a.y-z.y)<1e-8)
        edges.push({axis:"y",line:a.y+dy,min:Math.min(a.x,z.x)+dx,max:Math.max(a.x,z.x)+dx});
    }
  }
  return edges;
}
function bestEdge(source,targets) {
  const reach=12/view.s;
  let best;
  for(const target of targets) {
    if(source.axis!==target.axis || source.min>target.max+reach || source.max<target.min-reach)continue;
    const delta=target.line-source.line,distance=Math.abs(delta);
    if(distance<=reach && (!best || distance<best.distance))best={...target,delta,distance};
  }
  return best;
}
function snapToObjects(moving,targets,dx,dy) {
  const segments=(objects,x=0,y=0)=>objects.flatMap(obj=>sidesOf(objectVertices(obj)).map(([a,b])=>[
    {x:a.x+x,y:a.y+y},{x:b.x+x,y:b.y+y}
  ]));
  const sourceSegments=segments(moving,dx,dy),targetSegments=segments(targets);
  const slanted=edges=>edges.some(([a,b])=>Math.abs(a.x-b.x)>1e-8&&Math.abs(a.y-b.y)>1e-8);
  if(slanted(sourceSegments)||slanted(targetSegments)) {
    const snap=snapAngledSegments(sourceSegments,targetSegments,12/view.s);
    if(snap)return {shift:{x:{delta:snap.x},y:{delta:snap.y}},guides:snap.guides};
  }
  const targetEdges=objectEdges(targets),shift={};
  for(const edge of objectEdges(moving,dx,dy)) {
    const best=bestEdge(edge,targetEdges);
    if(best && (!shift[edge.axis] || best.distance<shift[edge.axis].distance))shift[edge.axis]=best;
  }
  return {shift,guides:Object.values(shift)};
}
function snapAngledSegments(sources,targets,reach) {
  let parallel,point;
  const dot=(p,v)=>p.x*v.x+p.y*v.y;
  const subtract=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
  const frame=([a,b])=>{
    const length=Math.hypot(b.x-a.x,b.y-a.y);
    if(length<1e-8)return null;
    const u={x:(b.x-a.x)/length,y:(b.y-a.y)/length};
    return {u,n:{x:-u.y,y:u.x},length};
  };
  const vertexToEdge=(vertex,edge,reverse=false)=>{
    const [a,b]=edge,f=frame(edge);if(!f)return;
    const t=Math.max(0,Math.min(f.length,dot(subtract(vertex,a),f.u)));
    const nearest={x:a.x+t*f.u.x,y:a.y+t*f.u.y};
    const correction=subtract(nearest,vertex),distance=Math.hypot(correction.x,correction.y);
    if(distance<=reach&&(!point||distance<point.distance)) {
      const sign=reverse?-1:1;
      const x=sign*correction.x,y=sign*correction.y;
      point={x,y,distance,guides:[reverse?{a:{x:a.x+x,y:a.y+y},b:{x:b.x+x,y:b.y+y}}:{a,b}]};
    }
  };
  for(const source of sources)for(const target of targets) {
    const f=frame(target),s=frame(source);if(!f||!s)continue;
    const [a,b]=source,[c,d]=target;
    if(Math.abs(f.u.x*s.u.y-f.u.y*s.u.x)<1e-7) {
      const normal=dot(subtract(c,a),f.n),distance=Math.abs(normal);
      const lo=Math.min(dot(subtract(a,c),f.u),dot(subtract(b,c),f.u));
      const hi=Math.max(dot(subtract(a,c),f.u),dot(subtract(b,c),f.u));
      if(distance<=reach&&lo<=f.length+reach&&hi>=-reach&&(!parallel||distance<parallel.distance)) {
        // Optionally align nearby endpoints along the common edge direction as well.
        let tangent=0,best=reach+1;
        for(const from of source)for(const to of target) {
          const delta=dot(subtract(to,from),f.u);
          if(Math.abs(delta)<=reach&&Math.abs(delta)<best){tangent=delta;best=Math.abs(delta);}
        }
        const x=normal*f.n.x+tangent*f.u.x,y=normal*f.n.y+tangent*f.u.y;
        if(Math.hypot(x,y)<=reach)parallel={x,y,distance,guides:[{a:c,b:d},{a:{x:a.x+x,y:a.y+y},b:{x:b.x+x,y:b.y+y}}]};
        else parallel={x:normal*f.n.x,y:normal*f.n.y,distance,guides:[{a:c,b:d}]};
      }
    }
    for(const vertex of source)vertexToEdge(vertex,target);
    for(const vertex of target)vertexToEdge(vertex,source,true);
  }
  return parallel||point;
}
function drawSnapGuides(context,v,w,h) {
  const guides=drag?.guides||drawingGuides;
  if(!guides.length)return;
  context.save();context.strokeStyle="#6b6660";context.lineWidth=1;context.setLineDash([5,4]);
  for(const guide of guides) {
    if(guide.a&&guide.b) {path(context,[guide.a,guide.b],v,false);context.stroke();continue;}
    const x=guide.line*v.s+v.x,y=guide.line*v.s+v.y;
    context.beginPath();
    if(guide.axis==="x") {context.moveTo(x,0);context.lineTo(x,h);}
    else {context.moveTo(0,y);context.lineTo(w,y);}
    context.stroke();
  }
  context.restore();
}










function roomWalls(obj) {
  return sidesOf(objectVertices(obj));
}
function openingGeometry(obj,mark) {
  const [a,b]=roomWalls(obj)[mark.side];
  const length=Math.hypot(b.x-a.x,b.y-a.y);
  const ux=(b.x-a.x)/length,uy=(b.y-a.y)/length;
  const normalSize=mark.side%2?obj.w:obj.h;
  const span=mark.width===undefined?Math.min(mark.kind==="door"?.9:1.5,length*.85):Math.min(mark.width,length);
  const center=Math.max(span/2,Math.min(length-span/2,mark.t*length));
  const at=(along,inward=0)=>({x:a.x+ux*along-uy*inward,y:a.y+uy*along+ux*inward});
  const start=center-span/2,end=center+span/2;
  const edge=[at(start),at(end)];
  if(mark.kind==="door") {
    const depth=Math.min(span,normalSize*.8);
    return {edge,center:at(center),span,lines:[[at(start),at(start+span*.68,depth*.72)]]};
  }
  const offset=Math.min(.12,normalSize*.12);
  return {edge,center:at(center),span,lines:[[at(start,-offset),at(end,-offset)],[at(start,offset),at(end,offset)]]};
}
function distanceToSegment(p,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
function openingAt(pixel) {
  const p=world(pixel);
  let best, reach=14/view.s;
  for(const obj of project.objects) {
    if(obj.type!=="room"||obj.points)continue;
    if(openingMode==="erase" || openingMode==="resize") {
      (obj.openings||[]).forEach((mark,index)=>{
        const {edge,lines}=openingGeometry(obj,mark);
        const distance=Math.min(...[edge,...lines].map(([a,b])=>distanceToSegment(p,a,b)));
        if(distance<=reach) {reach=distance;best={obj,mark,index};}
      });
      continue;
    }
    roomWalls(obj).forEach(([a,b],side)=>{
      const dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));
      const distance=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
      if(distance<=reach) {reach=distance;best={obj,mark:{kind:openingMode,side,t}};}
    });
  }
  return best;
}
function paintOpening(context,v,obj,mark,preview=false) {
  const {edge,lines,center}=openingGeometry(obj,mark);
  const stroke=(points,tone,weight)=>{
    path(context,points,v,false);context.strokeStyle=tone;context.lineWidth=weight;context.stroke();
  };
  context.save();context.lineCap="round";
  if(preview && openingMode==="erase") {
    const p=screen(center,v);
    context.strokeStyle="#b24332";context.lineWidth=2;context.beginPath();context.arc(p.x,p.y,9,0,Math.PI*2);context.stroke();
  } else {
    const weight=Math.min(5,Math.max(1.6,v.s*.075));
    if(preview) {
      context.globalAlpha=.75;
      if(openingMode==="resize") stroke(edge,"#938f89",weight*4);
    }
    stroke(edge,"#fdfefb",weight*2.1);
    for(const line of lines) stroke(line,mark.kind==="door"?"#92532e":"#236789",weight);
  }
  context.restore();
}
function paintOpenings(context,v,interactive) {
  for(const obj of project.objects)
    for(const mark of obj.openings||[])paintOpening(context,v,obj,mark);
  if(interactive && openingMode && openingPreview)paintOpening(context,v,openingPreview.obj,openingPreview.mark,true);
}
function editOpening(p) {
  const hit=openingAt(p);
  if(!hit) {message(openingPrompt());return;}
  const {obj,mark,index}=hit;
  if(openingMode==="resize") {showOpeningSize(obj,mark);return;}
  if(openingMode==="erase") {
    obj.openings.splice(index,1);message("문·창 기호를 지웠습니다.");
  } else {
    obj.openings??=[];
    const point=openingGeometry(obj,mark).center;
    const existing=obj.openings.findIndex(other=>{
      const center=openingGeometry(obj,other).center;
      return other.side===mark.side && Math.hypot(center.x-point.x,center.y-point.y)<.35;
    });
    if(existing>=0)obj.openings[existing]=mark;
    else if(obj.openings.length<500)obj.openings.push(mark);
    else {message("이 실에는 문·창을 더 추가할 수 없습니다.");return;}
    message(mark.kind==="door"?"문을 표시했습니다.":"창을 표시했습니다.");
  }
  selection=new Set([obj.id]);openingPreview=null;commit();
}
function startOpening(mode) {
  if(openingMode===mode) {stopDraw();message("");return;}
  stopDraw();openingMode=mode;canvas.style.cursor="crosshair";
  message(openingPrompt());
  renderDetails();paint();
}
$("door").onclick=()=>startOpening("door");
$("windowOpening").onclick=()=>startOpening("window");
$("eraseOpening").onclick=()=>startOpening("erase");
$("resizeOpening").onclick=()=>startOpening("resize");



function openingPrompt() {
  if(openingMode==="erase")return "지울 문·창 기호를 클릭하세요.";
  if(openingMode==="resize")return "폭을 바꿀 문·창 기호를 클릭하세요.";
  return "실 상자의 벽을 클릭해 기호를 놓으세요.";
}
function showOpeningSize(obj,mark) {
  openingEdit={obj,mark};
  const length=mark.side%2?obj.h:obj.w;
  const field=$("openingWidth"), kind=mark.kind==="door"?"문":"창";
  $("openingTitle").textContent=kind+" 폭 변경";
  field.min=Math.min(.01,length);
  field.max=length;
  field.value=openingGeometry(obj,mark).span;
  $("openingLimit").textContent="현재 벽 길이 "+formatLength(length);
  $("openingDialog").showModal();
  field.select();
}
function formatLength(length) {return format(length)+" m";}
$("openingForm").onsubmit=e=>{
  e.preventDefault();
  if(!openingEdit)return;
  const {obj,mark}=openingEdit;
  mark.width=$("openingWidth").valueAsNumber;
  selection=new Set([obj.id]);openingPreview=null;
  $("openingDialog").close();
  message((mark.kind==="door"?"문":"창")+" 폭을 "+formatLength(mark.width)+"로 변경했습니다.");
  commit();
};
$("cancelOpening").onclick=()=>$("openingDialog").close();
$("openingDialog").addEventListener("close",()=>{openingEdit=null;});
siteWorkspace.install();
load(project);

