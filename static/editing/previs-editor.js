"use strict";

const PV = {editor:null, attempts:new Map()};
const PV_PARAMS = {
  camera:[["x","机位 X"],["y","机位高度"],["z","机位 Z"],["tx","目标 X"],["ty","目标高度"],["tz","目标 Z"],["fov","视角"]],
  object:[["x","位置 X"],["y","离地高度"],["z","位置 Z"],["yaw","旋转角度"]],
  size:[["width","宽"],["height","高"],["depth","深"]],
};
const PV_MOVES = {push:"推进",pull:"拉远",slide_left:"向左横移",slide_right:"向右横移",
  orbit_left:"向左环绕",orbit_right:"向右环绕",follow:"跟拍物体"};
function pvInitialScene() {
  return {duration:4,aspect:"16:9",
    camera:[{t:0,x:5,y:3.2,z:7,tx:0,ty:1,tz:0,fov:42,ease:"linear"}],
    objects:[
      {id:"actor",label:"人物 1",shape:"figure",width:.85,height:1.8,depth:.58,
        keys:[{t:0,x:-1.7,y:0,z:0,yaw:0,ease:"linear"},{t:96,x:1.5,y:0,z:0,yaw:0,ease:"smooth"}]},
      {id:"block",label:"前景方块",shape:"box",width:1.35,height:.8,depth:1.1,keys:[{t:0,x:1.8,y:0,z:1.5,yaw:12,ease:"linear"}]},
    ]};
}

function addPrevisNode(at) {
  if (!canvasCanEdit()) return;
  checkpoint();
  const scene=pvInitialScene();
  const n=addNode("video",at.x,at.y,{previs:scene,aspect:scene.aspect,duration:scene.duration},{name:"白模预演"});
  selectOnly(n.id);
  openPrevis(n);
}

function pvActive(E) { return E.scene.objects.find(item=>item.id===E.active); }
function pvTrack(E) { return pvActive(E)?.keys || E.scene.camera; }
function pvElement(selector) { return $(selector, $("#previsEditor")); }
function pvStatus(text) { pvElement("[data-pv-status]").textContent=text; }
function pvTime(tick) { return (tick/PV_FPS).toFixed(2)+" 秒"; }
function pvValidNode(E) { return E && E.board===boardId && node(E.n.id)===E.n && canvasCanEdit() && !nodeLocked(E.n); }

function pvUsableScene(scene) {
  const trackValid=(list, props)=>Array.isArray(list) && list.length>0 && list.length<=32 && list.every((key,i)=>
    key && Number.isInteger(key.t) && key.t>(list[i-1]?.t ?? -1) && props.every(([p])=>Number.isFinite(key[p])));
  let triangleCount=0;
  const validShape=o=>{
    if (o.shape!=="mesh") return Object.hasOwn(PV_MESH,o.shape);
    if (!Array.isArray(o.triangles) || !o.triangles.length) return false;
    triangleCount+=o.triangles.length;
    return triangleCount<=PV_TRIANGLE_LIMIT && o.triangles.every(face=>
      Array.isArray(face)&&face.length===9&&face.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
  };
  const lighting=scene?.lighting;
  const usableLight=lighting===undefined || !!lighting && Object.hasOwn(PV_LIGHT_TONES,lighting.tone) &&
    Object.entries(PV_LIGHT_LIMITS).every(([key,[min,max]])=>Number.isFinite(lighting[key]) && lighting[key]>=min && lighting[key]<=max);
  return !!scene && usableLight && Number.isInteger(scene.duration) && scene.duration>=2 && scene.duration<=14 && !!PV_SIZE[scene.aspect] &&
    trackValid(scene.camera,PV_PARAMS.camera) && Array.isArray(scene.objects) && scene.objects.every(o=>
      o && o.id!=="camera" && validShape(o) && PV_PARAMS.size.every(([p])=>Number.isFinite(o[p])) && trackValid(o.keys,PV_PARAMS.object)) &&
    pvUsableGroups(scene.groups,scene.objects) && pvUsableActing(scene);
}

function pvRefreshFields(E) {
  const item=pvActive(E), pose=pvCurrentPlacement(E,item);
  for (const field of $$("[data-pv-param]",$("#previsEditor"))) {
    const owner=field.dataset.owner, key=field.dataset.pvParam;
    field.closest("label").hidden=item ? owner==="camera" : owner!=="camera";
    const value=owner==="size"?item?.[key]:pose[key];
    if (Number.isFinite(value) && document.activeElement!==field) field.value=Number(value.toFixed(2));
  }
  pvElement("[data-pv-shape]").hidden=!item||item.shape==="mesh";
  pvElement("[data-pv-delete-object]").hidden=!item;
  pvElement("[data-pv-name]").closest("label").hidden=!item;
  if (item && document.activeElement!==pvElement("[data-pv-name]")) pvElement("[data-pv-name]").value=item.label;
  if (item) pvElement("[data-pv-kind]").value=item.shape;
  const track=pvTrack(E);
  const key=track.find(p=>p.t===E.tick);
  pvElement("[data-pv-key-delete]").disabled=!key || track.length<=1;
  pvElement("[data-pv-ease]").disabled=!key;
  pvElement("[data-pv-ease]").value=key?.ease || "linear";
  pvElement("[data-pv-ease] option[value=cut]").hidden=!!item;
  pvElement("[data-pv-cut-tools]").hidden=!!item;
  pvElement("[data-pv-add-cut]").disabled=!!item || E.tick===0 || E.tick>=E.scene.duration*PV_FPS ||
    (!key && track.length>=32);
  pvElement("[data-pv-key-add]").disabled=!!key || track.length>=32;
  if (item?.locked) {
    for (const field of $$("[data-pv-param]",$("#previsEditor"))) field.disabled=field.dataset.owner!=="camera";
    for (const selector of ["[data-pv-name]","[data-pv-kind]","[data-pv-delete-object]","[data-pv-key-add]","[data-pv-key-delete]","[data-pv-ease]"])
      pvElement(selector).disabled=true;
  } else {
    for (const field of $$("[data-pv-param]",$("#previsEditor")))
      field.disabled=field.dataset.owner==="object" && !pvCanMoveItem(E,item);
    for (const selector of ["[data-pv-name]","[data-pv-kind]","[data-pv-delete-object]"]) pvElement(selector).disabled=false;
  }
  pvRefreshPlacement(E);
  pvRefreshActing(E);
  pvRefreshMotion(E);
  pvRefreshRoute(E);
  for (const b of $$("[data-pv-at]",$("#previsEditor"))) b.setAttribute("aria-pressed",String(Number(b.dataset.pvAt)===E.tick));
}

function pvRefreshTrack(E) {
  const pick=pvElement("[data-pv-track]");
  pick.replaceChildren(new Option("机位","camera"),...E.scene.objects.map(item=>new Option(item.label,item.id)));
  pick.value=E.active;
  const target=pvElement("[data-pv-motion-target]"), previous=target.value;
  target.replaceChildren(...E.scene.objects.map(item=>new Option(item.label,item.id)));
  if (E.scene.objects.some(item=>item.id===previous)) target.value=previous;
  const cutSource=pvElement("[data-pv-cut-source]"), chosen=cutSource.value;
  cutSource.replaceChildren(new Option("当前构图","current"),...E.scene.camera.map(key=>
    new Option(pvTime(key.t),String(key.t))));
  if ([...cutSource.options].some(option=>option.value===chosen)) cutSource.value=chosen;
  pvRefreshShotRanges(E);
  const marker = pvElement("[data-pv-keys]");
  marker.replaceChildren(...pvTrack(E).map(key=>{
    const b=document.createElement("button");
    b.type="button";
    b.textContent=pvTime(key.t)+(key.ease==="cut"?" · 硬切":"");
    b.toggleAttribute("data-pv-cut",key.ease==="cut");
    b.dataset.pvAt=key.t;
    b.onclick=()=>{if (!E.sending && !E.guideBatch) pvGoToTick(E,key.t);};
    return b;
  }));
  pvRefreshObjects(E);
  pvRefreshFields(E);
  pvFrame(E);
}

function pvWritePose(track,tick,change) {
  const index=track.findIndex(key=>key.t===tick);
  if (index<0 && track.length>=32) return false;
  const pose=pvSample(track,tick);
  const ease=track[index]?.ease ?? (pose.ease==="cut" ? "linear" : pose.ease);
  const newKey={...pose,t:tick,ease,...change};
  if (index>=0) track[index]=newKey;
  else {
    track.push(newKey);
    track.sort((a,b)=>a.t-b.t);
  }
  return true;
}

function pvChangePose(E, change, refresh=true) {
  if (pvActive(E)?.locked || !pvWritePose(pvTrack(E),E.tick,change)) return false;
  if (refresh) pvRefreshTrack(E);
  return true;
}

function pvCommit(E, applyFrame) {
  if (!pvValidNode(E)) return false;
  const {a,b}=pvVariantScenes(E);
  const local=JSON.stringify(a), stored=JSON.stringify(E.n.data.previs);
  const alternate=JSON.stringify(b??null), storedAlternate=JSON.stringify(E.n.data.previs_alternate??null);
  const changed=local!==stored && local!==E.savedScene;
  const alternateChanged=alternate!==storedAlternate && alternate!==E.savedAlternate;
  if ((changed || alternateChanged || applyFrame) &&
      (stored!==E.savedScene && local!==stored || storedAlternate!==E.savedAlternate && alternate!==storedAlternate)) {
    pvElement("[data-pv-discard]").hidden=false;
    pvStatus("画布中的白模已有更新。关闭并放弃本次编辑后，可重新打开最新场景。");
    return false;
  }
  if (changed || alternateChanged || applyFrame) {
    checkpoint();
    if (changed) {
      rememberVideoVersion(E.n);
      Object.assign(E.n.data,{previs:structuredClone(a),aspect:a.aspect,duration:a.duration});
      render(E.n);
    }
    if (alternateChanged) E.n.data.previs_alternate=structuredClone(b);
    applyFrame?.();
    showPanel(); drawEdges(); save();
  }
  E.savedScene=local;
  E.savedAlternate=alternate;
  return true;
}

function pvPause(E) {
  if (!E.playing) return;
  E.playing=false;
  cancelAnimationFrame(E.animation);
  pvElement("[data-pv-play]").textContent=OneShotI18n.t("播放");
  pvRefreshFields(E);
  pvRefreshReview(E);
}

function pvPlayback(E) {
  if (E.playing) return pvPause(E);
  if (E.tick>=E.scene.duration*PV_FPS) E.tick=0;
  const origin=performance.now()-E.tick*1000/PV_FPS;
  E.playing=true;
  pvElement("[data-pv-play]").textContent="暂停";
  const step=now=>{
    if (PV.editor!==E || !E.playing) return;
    E.tick=Math.min(E.scene.duration*PV_FPS,Math.max(0,Math.round((now-origin)*PV_FPS/1000)));
    pvFrame(E);
    if (E.tick>=E.scene.duration*PV_FPS) pvPause(E);
    else E.animation=requestAnimationFrame(step);
  };
  E.animation=requestAnimationFrame(step);
}

function closePrevis(discard=false) {
  const E=PV.editor;
  if (!E || E.sending || E.guideBatch) return !E;
  pvEndDrag(E,false);
  pvPause(E);
  if (discard!==true && pvValidNode(E) && !pvCommit(E)) return false;
  PV.editor=null;
  const panel=$("#previsEditor");
  if (panel.close) panel.close();
  else panel.removeAttribute("open");
  return true;
}

function openPrevis(n,{tick:frameTick,frameTarget}={}) {
  if (!canvasCanEdit() || !n?.data.previs || nodeLocked(n)) return;
  if (!pvUsableScene(n.data.previs)) return toast("白模场景记录无法读取");
  if (PV.editor && !closePrevis()) return;
  const scene=structuredClone(n.data.previs);
  const start=frameTick ?? curV(n)?.previs_span?.[0];
  const tick=Number.isInteger(start)?Math.max(0,Math.min(start,scene.duration*PV_FPS)):0;
  const otherScene=structuredClone(pvReadAlternate(n));
  const E=PV.editor={n,board:boardId,scene,savedScene:JSON.stringify(scene),active:"camera",tick,view:"camera",sending:false,
    frameTarget,variant:"A",otherScene,savedAlternate:JSON.stringify(n.data.previs_alternate??null)};
  const panel=$("#previsEditor");
  if (panel.showModal) panel.showModal();
  else panel.setAttribute("open","");
  pvElement("[data-pv-duration]").value=scene.duration;
  pvElement("[data-pv-aspect]").value=scene.aspect;
  pvElement("[data-pv-batch-panel]").hidden=true;
  pvElement("[data-pv-shot-range]").selectedIndex=-1;
  pvElement("[data-pv-motion]").open=false;
  pvElement("[data-pv-lighting]").open=false;
  pvElement("[data-pv-review]").open=false;
  pvElement("[data-pv-review-onion]").checked=false;
  pvElement("[data-pv-placement-scope]").value="current";
  pvElement("[data-pv-motion-mode]").value="push";
  pvElement("[data-pv-motion-end]").value=scene.duration;
  pvElement("[data-pv-motion-amount]").value="1";
  pvElement("[data-pv-heading]").textContent=n.name;
  pvElement("[data-pv-discard]").hidden=true;
  pvElement("[data-pv-update-frame]").hidden=!frameTarget;
  pvElement("[data-pv-retry-save]").hidden=true;
  pvElement("[data-pv-import-model]").textContent="导入 3D 模型";
  pvStatus("");
  pvRefreshLighting(E);
  pvRefreshTrack(E);
  pvUpdateRenderState(n);
}

function pvNumber(field) {
  return Number.isFinite(field.valueAsNumber) ? Math.min(Number(field.max),Math.max(Number(field.min),field.valueAsNumber)) : null;
}
