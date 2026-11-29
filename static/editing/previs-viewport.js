"use strict";

const PV_LIGHT_PRESETS={
  side:{label:"中性侧光",settings:{azimuth:45,elevation:30,key:.8,ambient:.32,tone:"neutral"}},
  back:{label:"暖色后光",settings:{azimuth:-145,elevation:28,key:.95,ambient:.23,tone:"warm"}},
  top:{label:"冷色顶光",settings:{azimuth:15,elevation:75,key:1,ambient:.28,tone:"cool"}},
};
const PV_LIGHT_LABELS={azimuth:"方位角（°）",elevation:"高度角（°）",key:"主光强度",ambient:"环境光"};
const PV_PLAN_ZOOM_MAX=16;

function pvPlanForEditor(E, canvas) {
  return pvPlan(E.scene,E.tick,canvas.width,canvas.height,E.active,E.planView);
}

function pvZoomPlan(E, factor, pointer) {
  if (E.view!=="plan" || E.drag || E.planPan) return;
  const canvas=pvElement("[data-pv-viewport]");
  const previous=E.planView?.zoom??1;
  const zoom=Math.max(1,Math.min(PV_PLAN_ZOOM_MAX,previous*factor));
  if (zoom===previous) return;
  const layout=pvPlanForEditor(E,canvas);
  const [px,py]=pointer??[canvas.width/2,canvas.height/2];
  const [x,z]=layout.world(px,py);
  const scale=layout.scale*zoom/previous;
  E.planView=zoom===1 ? null : {zoom,x:x-(px-canvas.width/2)/scale,z:z-(py-canvas.height/2)/scale};
  pvFrame(E);
}

function pvFocusPlan(E) {
  if (E.view!=="plan" || E.drag || E.planPan) return;
  const canvas=pvElement("[data-pv-viewport]");
  const layout=pvPlan(E.scene,E.tick,canvas.width,canvas.height,E.active);
  const selected=new Set(pvMembers(E).map(item=>item.id));
  const objects=layout.objects.filter(item=>selected.has(item.id));
  const target=objects.find(item=>item.id===E.active)??layout.camera;
  let {x,z}=target, size=Math.max(target.width??1,target.depth??1,1);
  if (objects.length>1) {
    const bounds=axis=>[Math.min(...objects.map(item=>item[axis]-Math.hypot(item.width,item.depth)/2)),
      Math.max(...objects.map(item=>item[axis]+Math.hypot(item.width,item.depth)/2))];
    const [left,right]=bounds("x"), [front,back]=bounds("z");
    x=(left+right)/2;z=(front+back)/2;
    size=Math.max(right-left,back-front,1);
  }
  const zoom=Math.min(PV_PLAN_ZOOM_MAX,Math.max(1,Math.min(canvas.width,canvas.height)*.32/(size*layout.scale)));
  E.planView={zoom,x,z};
  pvFrame(E);
}

function pvRefreshLighting(E) {
  const light=E.scene.lighting;
  pvElement("[data-pv-light-fields]").hidden=!light;
  const match=light && Object.entries(PV_LIGHT_PRESETS).find(([,preset])=>
    Object.entries(preset.settings).every(([key,value])=>value===light[key]));
  pvElement("[data-pv-light-preset]").value=light?match?.[0]||"custom":"off";
  if(light){
    for(const key of Object.keys(PV_LIGHT_LIMITS))pvElement(`[data-pv-light-value="${key}"]`).value=light[key];
    pvElement("[data-pv-light-tone]").value=light.tone;
  }
}

function pvFrame(E) {
  const canvas=pvElement("[data-pv-viewport]"), [width,height]=PV_SIZE[E.scene.aspect];
  if (canvas.width!==width || canvas.height!==height) {
    canvas.width=width;
    canvas.height=height;
  }
  const free=E.view==="free", plan=E.view==="plan";
  canvas.tabIndex=free||plan?0:-1;
  canvas.toggleAttribute("data-pv-free",free);
  canvas.toggleAttribute("data-pv-plan",plan);
  $$("[data-pv-view]",$("#previsEditor")).forEach(button=>
    button.setAttribute("aria-pressed",String(button.dataset.pvView===E.view)));
  pvElement("[data-pv-free-controls]").hidden=!free;
  const preview=pvElement("[data-pv-live-camera]");
  preview.hidden=pvElement("[data-pv-plan-hint]").hidden=!plan;
  pvElement("[data-pv-plan-controls]").hidden=!plan;
  if (plan) {
    const zoom=E.planView?.zoom??1;
    pvElement("[data-pv-plan-zoom]").textContent=Math.round(zoom*100)+"%";
    pvElement('[data-pv-plan-scale="out"]').disabled=zoom<=1;
    pvElement('[data-pv-plan-scale="in"]').disabled=zoom>=PV_PLAN_ZOOM_MAX;
    pvElement("[data-pv-plan-pan]").setAttribute("aria-pressed",String(!!E.planPanMode));
    const layout=E.drag?.layout??pvPlanForEditor(E,canvas);
    pvPaintPlan(canvas,E.scene,E.tick,E.active,layout,E.route,
      new Set(pvMembers(E).map(item=>item.id)),E.gridSnap?PV_SNAP_STEP:null);
    const handle=pvContactHandle(E,layout);
    if (handle) {
      const [px,py]=handle.point, ctx=canvas.getContext("2d");
      pvLine(ctx,[px-8,py],[px+8,py],"#ffd385");
      pvLine(ctx,[px,py-8],[px,py+8],"#ffd385");
    }
    const monitor=$("canvas",preview);
    const w=Math.round(width/2), h=Math.round(height/2);
    if (monitor.width!==w || monitor.height!==h) { monitor.width=w; monitor.height=h; }
    pvPaint(monitor,E.scene,E.tick);
  }
  else if (free) pvPaint(canvas,pvFreeScene(E),E.tick);
  else pvPaint(canvas,E.scene,E.tick,E.active);
  pvElement("[data-pv-time]").textContent=pvTime(E.tick);
  const scrub=pvElement("[data-pv-scrub]");
  scrub.max=E.scene.duration*PV_FPS;
  scrub.value=E.tick;
  pvRefreshReview(E);
}

function pvSetView(E,view) {
  pvEndDrag(E,false);
  E.view=view;
  if (view==="free") {
    pvPause(E);
    if (!E.freeView) E.freeView=pvCameraAt(E.scene,E.tick);
    pvElement("[data-pv-viewport]").focus();
  }
  pvFrame(E);
}

function pvFreeScene(E) {
  return {...E.scene,camera:[E.freeView],cameraShifts:undefined};
}

function pvResetFreeView(E) {
  E.freeView=pvCameraAt(E.scene,E.tick);
  pvFrame(E);
}

function pvTurnFreeView(E, dx, dy) {
  const camera=E.freeView;
  const x=camera.tx-camera.x, y=camera.ty-camera.y, z=camera.tz-camera.z;
  const distance=Math.max(1,Math.hypot(x,y,z));
  const yaw=Math.atan2(x,z)-dx*.006;
  const pitch=Math.max(-1.48,Math.min(1.48,Math.atan2(y,Math.hypot(x,z))-dy*.006));
  Object.assign(camera,{tx:camera.x+distance*Math.cos(pitch)*Math.sin(yaw),
    ty:camera.y+distance*Math.sin(pitch),tz:camera.z+distance*Math.cos(pitch)*Math.cos(yaw)});
  pvFrame(E);
}

function pvMoveFreeView(E, key, step) {
  const camera=E.freeView;
  const yaw=Math.atan2(camera.tx-camera.x,camera.tz-camera.z);
  const forward=["w","s"].includes(key)?(key==="w"?step:-step):0;
  const sideways=["a","d"].includes(key)?(key==="d"?step:-step):0;
  const delta=[forward*Math.sin(yaw)-sideways*Math.cos(yaw),key==="e"?step:key==="q"?-step:0,
    forward*Math.cos(yaw)+sideways*Math.sin(yaw)];
  for(const [i,axis] of ["x","y","z"].entries()){
    const next=Math.max(-50,Math.min(50,camera[axis]+delta[i]));
    camera["t"+axis]+=next-camera[axis];
    camera[axis]=next;
  }
  pvFrame(E);
}

function pvAdoptFreeView(E) {
  if (E.view!=="free" || !E.freeView)return;
  pvPause(E);
  const pose=Object.fromEntries(PV_PARAMS.camera.map(([key])=>[key,E.freeView[key]]));
  if(PV_PARAMS.camera.some(([key])=>key!=="fov" && Math.abs(pose[key])>50)){
    pvStatus("视线超出机位可记录范围，请向场景内部移动后再设为机位。");return;
  }
  pvSelectObject(E,"camera");
  const raw=pvSample(E.scene.camera,E.tick),displayed=pvCameraAt(E.scene,E.tick);
  for (const axis of ["x","y","z"]) pose[axis]-=displayed[axis]-raw[axis];
  if(!pvChangePose(E,pose)){pvRefreshTrack(E);pvStatus("机位轨道已满，请移除一个关键帧后再试。");return;}
  pvSetView(E,"camera");
  pvElement('[data-pv-view="camera"]').focus();
  pvStatus(`已将自由视图设为 ${pvTime(E.tick)} 的机位`);
}

function pvPointer(canvas,ev,rect=canvas.getBoundingClientRect()) {
  return [(ev.clientX-rect.left)*canvas.width/rect.width,(ev.clientY-rect.top)*canvas.height/rect.height];
}

function pvEndDrag(E,commit) {
  if (E.look && !commit) E.freeView=E.look.before;
  E.look=null;
  if (E.planPan && !commit) E.planView=E.planPan.before;
  E.planPan=null;
  if (E.contactDrag) {
    const {item,stances,before}=E.contactDrag;
    E.contactDrag=null;
    if (commit) pvRememberPlacement(E,before);
    else if (stances) item.stances=stances;
    else delete item.stances;
    pvRefreshTrack(E);
  }
  if (!E.drag) return;
  const {tracks,before}=E.drag;
  E.drag=null;
  if (commit) pvRememberPlacement(E,before);
  else pvRestorePlacement(tracks);
  pvRefreshTrack(E);
}

function pvBindCanvas(canvas) {
  canvas.addEventListener("wheel",ev=>{
    const E=PV.editor;
    if (E?.view!=="plan" || E.sending || E.guideBatch || !ev.deltaY) return;
    ev.preventDefault();
    pvZoomPlan(E,ev.deltaY<0?1.2:1/1.2,pvPointer(canvas,ev));
  },{passive:false});
  canvas.onpointerdown=ev=>{
    const E=PV.editor;
    if (!E || E.sending || E.guideBatch || E.drag || E.contactDrag || E.look || E.planPan || ev.isPrimary===false) return;
    if (E.view==="plan" && (ev.button===1 || ev.button===0 && (ev.altKey || E.planPanMode))) {
      ev.preventDefault();
      pvPause(E);
      const before=E.planView;
      E.planPan={id:ev.pointerId,before,point:pvPointer(canvas,ev),scale:pvPlanForEditor(E,canvas).scale};
      canvas.setPointerCapture?.(ev.pointerId);
      return;
    }
    if (ev.button!==0) return;
    if(E.view==="free"){
      canvas.focus();
      E.look={id:ev.pointerId,x:ev.clientX,y:ev.clientY,before:structuredClone(E.freeView)};
      canvas.setPointerCapture?.(ev.pointerId);
      return;
    }
    if(E.view!=="plan")return;
    pvPause(E);
    const layout=pvPlanForEditor(E,canvas);
    const bounds=canvas.getBoundingClientRect(), point=pvPointer(canvas,ev,bounds);
    const [x,z]=layout.world(...point);
    if (E.contactPick?.id===E.active) {
      const y=pvElement('[data-pv-contact="y"]').valueAsNumber;
      pvSetContact(E,[pvPosition(x),y,pvPosition(z)]);
      return;
    }
    const handle=pvContactHandle(E,layout);
    if (handle && Math.hypot(point[0]-handle.point[0],point[1]-handle.point[1])<=10) {
      E.contactDrag={...handle,id:ev.pointerId,layout,bounds,before:JSON.stringify(E.scene),stances:handle.item.stances};
      canvas.setPointerCapture?.(ev.pointerId);
      return;
    }
    if (E.route) {
      const item=E.scene.objects.find(o=>o.id===E.route.id), points=E.route.points;
      if (!item || E.route.pending || points.length>=31) return;
      const last=points.at(-1) || pvSample(item.keys,E.route.start), next={x:pvPosition(x),z:pvPosition(z)};
      if (Math.hypot(next.x-last.x,next.z-last.z)<.01) return;
      points.push(next);
      pvRefreshRoute(E);
      pvFrame(E);
      return;
    }
    const near=layout.objects.filter(o=>{
      const a=o.yaw*Math.PI/180,dx=x-o.x,dz=z-o.z,padding=5/layout.scale;
      return Math.abs(dx*Math.cos(a)+dz*Math.sin(a))<=o.width/2+padding &&
        Math.abs(-dx*Math.sin(a)+dz*Math.cos(a))<=o.depth/2+padding;
    });
    const [cx,cy]=layout.point(layout.camera.x,layout.camera.z);
    const camera=Math.hypot(point[0]-cx,point[1]-cy)<=12 ? {...layout.camera,id:"camera"} : null;
    const movable=near.filter(o=>!o.locked);
    const chosen=(E.active==="camera" && camera) || movable.find(o=>o.id===E.active) || movable.at(-1) || camera || near.at(-1);
    if (!chosen) return;
    if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
      pvSelectObject(E,chosen.id,{multiple:true});
      pvRefreshTrack(E);
      return;
    }
    if (!E.selection?.has(chosen.id)) pvSelectObject(E,chosen.id,{cohort:true});
    else E.active=chosen.id;
    const tracks=pvPlacementTracks(E);
    if (!tracks.length) { pvRefreshTrack(E); return; }
    E.drag={layout,bounds,tracks,before:JSON.stringify(E.scene),id:ev.pointerId,start:point,anchor:chosen,scope:E.placementScope,
      dx:x-chosen.x,dz:z-chosen.z};
    canvas.focus();
    canvas.setPointerCapture?.(ev.pointerId);
    pvRefreshTrack(E);
  };
  canvas.onpointermove=ev=>{
    const E=PV.editor,drag=E?.drag;
    if(E?.sending || E?.guideBatch)return;
    if (E?.contactDrag?.id===ev.pointerId) {
      const {layout,bounds,height}=E.contactDrag;
      const [x,z]=layout.world(...pvPointer(canvas,ev,bounds));
      pvSetContact(E,[pvPosition(x),height,pvPosition(z)],true);
      return;
    }
    if (E?.planPan && E.planPan.id===ev.pointerId) {
      const {before,point:[x,y],scale}=E.planPan;
      const [px,py]=pvPointer(canvas,ev);
      E.planView={zoom:before?.zoom??1,x:(before?.x??0)-(px-x)/scale,z:(before?.z??0)-(py-y)/scale};
      pvFrame(E);
      return;
    }
    if(E?.view==="free" && E.look && E.look.id===ev.pointerId){
      const look=E.look;
      pvTurnFreeView(E,ev.clientX-look.x,ev.clientY-look.y);
      Object.assign(look,{x:ev.clientX,y:ev.clientY});
      return;
    }
    if (!drag || drag.id!==ev.pointerId) return;
    const point=pvPointer(canvas,ev,drag.bounds);
    if (!drag.moved && Math.hypot(point[0]-drag.start[0],point[1]-drag.start[1])<2) return;
    const [x,z]=drag.layout.world(...point);
    const snap=value=>E.gridSnap?Math.round(value/PV_SNAP_STEP)*PV_SNAP_STEP:value;
    const {anchor}=drag;
    drag.moved=true;
    if (pvTranslatePlacement(E,drag.tracks,{x:snap(x-drag.dx)-anchor.x,z:snap(z-drag.dz)-anchor.z},drag.scope)) pvFrame(E);
  };
  const end=(ev,commit)=>{
    const E=PV.editor;
    if (!E || (E.drag || E.contactDrag || E.look || E.planPan)?.id!==ev.pointerId) return;
    pvEndDrag(E,commit);
    if (E.view!=="camera" && !commit) pvFrame(E);
    else if (commit) pvRefreshReview(E);
  };
  canvas.onpointerup=ev=>end(ev,true);
  canvas.onpointercancel=canvas.onlostpointercapture=ev=>end(ev,false);
  canvas.onkeydown=event=>{
    const E=PV.editor;
    if(!E || E.sending || E.guideBatch || event.altKey || event.ctrlKey || event.metaKey)return;
    if (pvNudgePlacement(E,event)) { event.preventDefault(); return; }
    if (E.view!=="free") return;
    const key=event.key.toLowerCase(), turns={arrowleft:[-12,0],arrowright:[12,0],arrowup:[0,-12],arrowdown:[0,12]};
    if(Object.hasOwn(turns,key))pvTurnFreeView(E,...turns[key]);
    else if(["w","a","s","d","q","e"].includes(key))pvMoveFreeView(E,key,event.shiftKey ? .8 : .25);
    else return;
    event.preventDefault();
  };
}
