"use strict";

const PV_SNAP_STEP=.25;

function pvUsableGroups(groups,objects) {
  if (groups===undefined) return true;
  if (!Array.isArray(groups) || groups.length>12) return false;
  const available=new Set(objects.map(item=>item.id)), ids=new Set();
  return groups.every(group=>{
    if (!group || typeof group.id!=="string" || ids.has(group.id) || typeof group.label!=="string" ||
        !Array.isArray(group.members) || group.members.length<2 || group.members.length>24) return false;
    ids.add(group.id);
    return group.members.every(id=>available.delete(id));
  });
}

function pvObjectGroup(E,id) {
  return (E.scene.groups||[]).find(group=>group.members.includes(id));
}

function pvMembers(E) {
  const ids=E.selection?.has(E.active)?E.selection:new Set([E.active]);
  return E.scene.objects.filter(item=>ids.has(item.id));
}

function pvSelectObject(E,id,{multiple=false,cohort=false}={}) {
  const group=cohort?pvObjectGroup(E,id):null;
  if (id==="camera" || !multiple) E.selection=new Set(group?.members??[id]);
  else {
    if (!E.selection?.has(E.active) || E.active==="camera") E.selection=new Set(E.active==="camera"?[]:[E.active]);
    if (E.selection.has(id) && E.selection.size>1) E.selection.delete(id);
    else E.selection.add(id);
  }
  E.active=E.selection.has(id)?id:[...E.selection][0];
  if (E.contactPick?.id!==E.active) E.contactPick=null;
}

function pvTidyGroups(E) {
  if (!Array.isArray(E.scene.groups)) return;
  const ids=new Set(E.scene.objects.map(item=>item.id));
  E.scene.groups=E.scene.groups.map(group=>({...group,members:group.members.filter(id=>ids.has(id))}))
    .filter(group=>group.members.length>=2);
  if (!E.scene.groups.length) delete E.scene.groups;
}

function pvRememberPlacement(E,before) {
  const after=JSON.stringify(E.scene);
  if (before!==after) E.placementUndo={before,after};
}

function pvUndoPlacement(E) {
  const undo=E.placementUndo;
  if (!undo || JSON.stringify(E.scene)!==undo.after) return;
  E.scene=JSON.parse(undo.before);
  E.placementUndo=null;
  if (!pvActive(E)) pvSelectObject(E,"camera");
  pvRefreshTrack(E);
}

function pvEditGroup(E,action) {
  const items=pvMembers(E);
  if (!items.length) return;
  const before=JSON.stringify(E.scene), ids=new Set(items.map(item=>item.id));
  if (action==="lock") {
    const lock=!items.every(item=>item.locked);
    for (const item of items) {
      if (lock) item.locked=true;
      else delete item.locked;
    }
  } else {
    const groups=E.scene.groups||[];
    for (const group of groups) group.members=group.members.filter(id=>!ids.has(id));
    if (action==="group" && items.length>=2) {
      let number=1;
      while (groups.some(group=>group.id==="group-"+number) || E.scene.objects.some(item=>item.id==="group-"+number)) number++;
      groups.push({id:"group-"+number,label:OneShotI18n.t("组合 {number}",{number}),members:[...ids]});
    }
    E.scene.groups=groups;
    pvTidyGroups(E);
  }
  pvRememberPlacement(E,before);
  pvRefreshTrack(E);
}

function pvSelectedGroup(E,items) {
  const group=pvObjectGroup(E,E.active);
  return group && items.length===group.members.length && items.every(item=>group.members.includes(item.id))?group:null;
}

function pvRenameGroup(E,name) {
  const group=pvSelectedGroup(E,pvMembers(E)), label=name.trim();
  if (!group || !label || group.label===label) return pvRefreshTrack(E);
  const before=JSON.stringify(E.scene);
  group.label=label;
  pvRememberPlacement(E,before);
  pvRefreshTrack(E);
}

function pvRefreshObjects(E) {
  const list=pvElement("[data-pv-objects]"), items=pvMembers(E);
  const selected=new Set(items.map(item=>item.id));
  const focused=document.activeElement?.dataset.pvObjectId;
  const button=(label,id,active,select,locked=false)=>{
    const b=document.createElement("button");
    b.type="button";
    b.dataset.pvObjectId=id;
    b.textContent=locked?"🔒 "+label:label;
    b.setAttribute("aria-pressed",String(active));
    b.onclick=ev=>{
      if (E.sending || E.guideBatch) return;
      pvPause(E);
      pvEndDrag(E,false);
      select(ev);
      pvRefreshTrack(E);
    };
    return b;
  };
  const itemRow=item=>button(item.label,item.id,selected.has(item.id),
    ev=>pvSelectObject(E,item.id,{multiple:ev.shiftKey || ev.metaKey || ev.ctrlKey}),item.locked);
  const camera=button(OneShotI18n.t("机位"),"camera",E.active==="camera",()=>pvSelectObject(E,"camera"));
  const rows=[camera];
  for (const group of E.scene.groups||[]) {
    const children=E.scene.objects.filter(item=>group.members.includes(item.id));
    if (!children.length) continue;
    const row=document.createElement("div");
    row.className="pv-object-group";
    const heading=document.createElement("div"), toggle=document.createElement("button");
    toggle.type="button";
    heading.className="pv-group-heading";
    const members=document.createElement("div");
    E.collapsedGroups??=new Set();
    const showMembers=()=>{
      members.hidden=E.collapsedGroups.has(group.id);
      toggle.textContent=members.hidden?"▸":"▾";
      toggle.setAttribute("aria-expanded",String(!members.hidden));
      toggle.setAttribute("aria-label",OneShotI18n.t(members.hidden?"展开组合":"折叠组合")+" · "+group.label);
    };
    toggle.onclick=()=>{
      if (!E.collapsedGroups.delete(group.id)) E.collapsedGroups.add(group.id);
      showMembers();
    };
    showMembers();
    heading.append(toggle,button(group.label,group.id,children.every(item=>selected.has(item.id)),
      ()=>pvSelectObject(E,children[0].id,{cohort:true}),children.every(item=>item.locked)));
    members.append(...children.map(itemRow));
    row.append(heading,members);
    rows.push(row);
  }
  rows.push(...E.scene.objects.filter(item=>!pvObjectGroup(E,item.id)).map(itemRow));
  list.replaceChildren(...rows);
  if (focused) $$("button",list).find(item=>item.dataset.pvObjectId===focused)?.focus();
}

function pvRefreshPlacement(E) {
  const items=pvMembers(E), locked=items.some(item=>!pvCanMoveItem(E,item)), hasGroup=items.some(item=>pvObjectGroup(E,item.id));
  const group=pvSelectedGroup(E,items), name=pvElement("[data-pv-group-name]");
  name.closest("label").hidden=!group;
  if (document.activeElement!==name) name.value=group?.label??"";
  pvElement("[data-pv-group]").disabled=items.length<2;
  pvElement("[data-pv-ungroup]").disabled=!hasGroup;
  const lock=pvElement("[data-pv-lock]");
  lock.disabled=!items.length;
  lock.textContent=OneShotI18n.t(items.length && items.every(item=>item.locked)?"解锁所选":"锁定所选");
  pvElement("[data-pv-floor]").disabled=!items.length || locked;
  pvElement("[data-pv-surface]").disabled=!items.length || locked;
  pvElement("[data-pv-placement-undo]").disabled=!E.placementUndo ||
    JSON.stringify(E.scene)!==E.placementUndo.after;
  pvElement("[data-pv-snap]").setAttribute("aria-pressed",String(!!E.gridSnap));
}

function pvPosition(value) {
  return Math.max(-50,Math.min(50,Math.round(value*100)/100));
}

function pvCurrentPlacement(E,item=pvActive(E)) {
  return item?pvObjectAt(E.scene,item,E.tick):pvCameraAt(E.scene,E.tick);
}

function pvCanMoveItem(E,item) {
  return !item?.locked && !pvAttachmentAt(item,E.tick)?.actor;
}

function pvPlacementEntry(E,item) {
  const owner=item??E.scene, shiftKey=item?"shifts":"cameraShifts";
  const track=item?.keys??E.scene.camera;
  return {item,owner,shiftKey,track,before:structuredClone(track),shifts:structuredClone(owner[shiftKey]),
    pose:pvSample(track,E.tick)};
}

function pvPlacementTracks(E) {
  const items=pvMembers(E);
  if (items.some(item=>!pvCanMoveItem(E,item))) return [];
  return items.length?items.map(item=>pvPlacementEntry(E,item)):[pvPlacementEntry(E,null)];
}

function pvRestorePlacement(tracks) {
  for (const {track,before,owner,shiftKey,shifts} of tracks) {
    track.splice(0,track.length,...before);
    if (shifts===undefined) delete owner[shiftKey];
    else owner[shiftKey]=shifts;
  }
}

function pvRangeDelta(E,entry,delta,scope) {
  const {shifts}=entry, t=scope==="whole"?0:E.tick;
  const current=shifts?.find(event=>event.t===t);
  const event={t,...Object.fromEntries(["x","y","z"].map(axis=>[axis,(current?.[axis]??0)+(delta[axis]??0)]))};
  if (["x","y","z"].some(axis=>Math.abs(event[axis])>100)) return null;
  return pvPutTimed(shifts,event);
}

function pvTranslatePlacement(E,tracks,delta,scope=E.placementScope||"current") {
  if (!tracks.length) return false;
  if (!Object.values(delta).some(value=>Math.abs(value)>=.005)) {
    pvRestorePlacement(tracks);
    return true;
  }
  if (scope!=="current") {
    const shifts=tracks.map(entry=>pvRangeDelta(E,entry,delta,scope));
    if (shifts.some(track=>!track)) return false;
    for (let i=0;i<tracks.length;i++) tracks[i].owner[tracks[i].shiftKey]=shifts[i];
    return true;
  }
  if (tracks.some(({before})=>before.length>=32 && !before.some(key=>key.t===E.tick))) return false;
  for (const axis of Object.keys(delta)) {
    const positions=tracks.map(({pose})=>pose[axis]);
    delta[axis]=Math.max(-50-Math.min(...positions),Math.min(50-Math.max(...positions),delta[axis]));
  }
  if (!Object.values(delta).some(value=>Math.abs(value)>=.005)) {
    pvRestorePlacement(tracks);
    return true;
  }
  for (const {track,pose} of tracks) {
    const change=Object.fromEntries(Object.entries(delta).map(([axis,value])=>[axis,pvPosition(pose[axis]+value)]));
    pvWritePose(track,E.tick,change);
  }
  return true;
}

function pvPlacementStep(E,delta,entry) {
  pvPause(E);
  const before=JSON.stringify(E.scene);
  if (!Object.values(delta).some(value=>Math.abs(value)>=.005)) return;
  if (!pvTranslatePlacement(E,entry?[entry]:pvPlacementTracks(E),delta))
    return pvStatus(OneShotI18n.t("无法移动选中项，请检查锁定或关键帧数量。"));
  pvRememberPlacement(E,before);
  pvRefreshTrack(E);
}

function pvSetPlacementField(E,axis,value) {
  const item=pvActive(E);
  if (!pvCanMoveItem(E,item)) return;
  if (!(item?.shifts?.length || item?.attachments?.length || !item && E.scene.cameraShifts?.length ||
      E.placementScope && E.placementScope!=="current")) {
    if (!pvChangePose(E,{[axis]:value})) pvStatus("这条轨道已达到 32 个关键帧。");
    return;
  }
  pvPlacementStep(E,{[axis]:value-pvCurrentPlacement(E)[axis]},pvPlacementEntry(E,item));
}

function pvDropPlacement(E,surface) {
  const items=pvMembers(E);
  if (!items.length || items.some(item=>!pvCanMoveItem(E,item))) return;
  const selected=new Set(items.map(item=>item.id));
  const pose=pvCurrentPlacement(E);
  let top=0;
  if (surface) {
    const heights=E.scene.objects.filter(item=>!selected.has(item.id)).flatMap(item=>{
      const support=pvObjectAt(E.scene,item,E.tick), a=support.yaw*Math.PI/180;
      const dx=pose.x-support.x,dz=pose.z-support.z;
      const x=(dx*Math.cos(a)+dz*Math.sin(a))/(item.width/2);
      const z=(-dx*Math.sin(a)+dz*Math.cos(a))/(item.depth/2);
      const inside=item.shape==="column" || item.shape==="ball"?x*x+z*z<=1:Math.max(Math.abs(x),Math.abs(z))<=1;
      return inside?[support.y+item.height]:[];
    });
    if (!heights.length) return pvStatus(OneShotI18n.t("选中物件下方没有可贴合的顶面。"));
    top=heights.reduce((closest,height)=>Math.abs(height-pose.y)<Math.abs(closest-pose.y)?height:closest);
  }
  const bottom=Math.min(...items.map(item=>pvObjectAt(E.scene,item,E.tick).y));
  pvPlacementStep(E,{y:top-bottom});
}

function pvNudgePlacement(E,event) {
  const steps={ArrowLeft:["x",-1],ArrowRight:["x",1],ArrowUp:["z",-1],ArrowDown:["z",1]};
  if (E.view!=="plan" || E.drag || E.planPan || E.route || !Object.hasOwn(steps,event.key)) return false;
  const [axis,direction]=steps[event.key];
  const step=event.shiftKey ? .01 : E.gridSnap ? PV_SNAP_STEP : .05;
  pvPlacementStep(E,{[axis]:direction*step});
  return true;
}
