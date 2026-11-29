"use strict";

function pvPutTimed(entries,next,limit=32) {
  const keys=entries??[];
  if (keys.length>=limit && !keys.some(key=>key.t===next.t)) return null;
  return [...keys.filter(key=>key.t!==next.t),next].sort((a,b)=>a.t-b.t);
}

function pvRefreshActing(E) {
  const item=pvActive(E), actor=item?.shape==="figure", current=item && pvAttachmentAt(item,E.tick);
  const posePanel=pvElement("[data-pv-acting-pose]"), propPanel=pvElement("[data-pv-acting-prop]");
  posePanel.hidden=!actor;
  propPanel.hidden=!item || actor;
  if (actor) {
    const joint=pvElement("[data-pv-joint]").value;
    const xyz=pvJointWorld(item,pvRawObjectAt(item,E.tick),E.tick,joint);
    for (const [index,axis] of ["x","y","z"].entries()) {
      const field=pvElement(`[data-pv-contact="${axis}"]`);
      if (document.activeElement!==field) field.value=Math.round(xyz[index]*100)/100;
    }
  }
  if (item && !actor) {
    const select=pvElement("[data-pv-carrier]"), value=select.value;
    const actors=E.scene.objects.filter(object=>object.shape==="figure");
    const t=OneShotI18n.t;
    select.replaceChildren(...actors.map(actor=>new Option(actor.label,actor.id)));
    if (actors.some(actor=>actor.id===value)) select.value=value;
    pvElement("[data-pv-bind]").disabled=!!item.locked || !actors.length;
    pvElement("[data-pv-release]").disabled=!!item.locked || !current?.actor;
    pvElement("[data-pv-clear-attachment]").disabled=!!item.locked || !item.attachments?.some(event=>event.t===E.tick);
    const list=pvElement("[data-pv-attachment-events]");
    list.replaceChildren(...(item.attachments||[]).map(event=>{
      const carrier=actors.find(actor=>actor.id===event.actor);
      const marker=document.createElement("button");
      marker.type="button";
      marker.textContent=pvTime(event.t)+" · "+(carrier?carrier.label+" · "+t(PV_JOINT_LABELS[event.joint]):t("已放手"));
      marker.setAttribute("aria-pressed",String(event===current));
      marker.onclick=()=>{if (!E.sending && !E.guideBatch) pvGoToTick(E,event.t);};
      return marker;
    }));
  }
  for (const button of $$("[data-pv-acting-edit]",posePanel)) button.disabled=!!item?.locked;
  pvElement("[data-pv-pick-contact]").setAttribute("aria-pressed",String(E.contactPick?.id===item?.id && !!item));
}

const PV_JOINT_LABELS={leftHand:"左手",rightHand:"右手",leftFoot:"左脚",rightFoot:"右脚"};

function pvWriteStance(E,item,pose,transient=false) {
  if (item.locked) return;
  const before=transient?null:JSON.stringify(E.scene);
  const base=item.stances?.length?item.stances:E.tick?[{t:0,pose:PV_NEUTRAL.slice()}]:[];
  const next=pvPutTimed(base,{t:E.tick,pose:pose.slice()});
  if (!next) return pvStatus(OneShotI18n.t("这条轨道已达到 32 个关键帧。"));
  item.stances=next;
  if (transient) { pvFrame(E); return; }
  E.contactPick=null;
  pvRememberPlacement(E,before);
  pvRefreshTrack(E);
}

function pvSetStance(E) {
  const item=pvActive(E), preset=PV_STANCES[pvElement("[data-pv-stance]").value];
  if (item?.shape!=="figure" || !preset || E.drag) return;
  pvPause(E);
  pvWriteStance(E,item,preset);
}

function pvSetContact(E,point,transient=false) {
  const item=pvActive(E), joint=pvElement("[data-pv-joint]").value;
  if (item?.shape!=="figure" || item.locked || E.drag || !PV_JOINTS.includes(joint)) return;
  const target=point??["x","y","z"].map(axis=>pvElement(`[data-pv-contact="${axis}"]`).valueAsNumber);
  if (!target.every(value=>Number.isFinite(value)&&Math.abs(value)<=100)) return;
  pvPause(E);
  const body=pvRawObjectAt(item,E.tick), [x,y,z]=target;
  const [dx,dz]=pvRotateLocal(x-body.x,z-body.z,-body.yaw);
  const pose=pvStance(item,E.tick), index=PV_JOINTS.indexOf(joint), side=index%2?1:-1;
  const start=index<2?[side*.4,.77-pose[0],pose[0]*.55]:[side*.17,.43-pose[0]/2,0];
  const local=[dx/item.width,(y-body.y)/item.height,dz/item.depth];
  const distance=Math.hypot(...local.map((value,i)=>(value-start[i])*[item.width,item.height,item.depth][i]));
  if (distance>item.height*(index<2 ? .53 : .60) || local.some(value=>Math.abs(value)>2))
    return pvStatus(OneShotI18n.t("接触点超出手脚可达范围，请先调整角色位置。"));
  pose.splice(1+index*3,3,...local);
  pvWriteStance(E,item,pose,transient);
}

function pvContactHandle(E,layout) {
  const item=pvActive(E);
  if (item?.shape!=="figure" || item.locked || E.route ||
      !(E.contactPick?.id===item.id || pvElement("[data-pv-acting-pose]").open)) return null;
  const [x,y,z]=pvJointWorld(item,pvRawObjectAt(item,E.tick),E.tick,pvElement("[data-pv-joint]").value);
  return {point:layout.point(x,z),height:y,item};
}

function pvPickContact(E) {
  const item=pvActive(E);
  if (item?.shape!=="figure" || item.locked) return;
  E.contactPick=E.contactPick?.id===item.id?null:{id:item.id};
  pvSetView(E,"plan");
  pvRefreshActing(E);
  if (E.contactPick) pvStatus(OneShotI18n.t("在俯视图点选接触点，使用面板中的高度。"));
}

function pvEditAttachment(E,action) {
  const item=pvActive(E);
  if (!item || item.shape==="figure" || item.locked || E.drag) return;
  pvPause(E);
  const before=JSON.stringify(E.scene);
  if (action==="clear") {
    item.attachments=item.attachments?.filter(event=>event.t!==E.tick);
    if (!item.attachments?.length) delete item.attachments;
  } else {
    const displayed=pvObjectAt(E.scene,item,E.tick);
    let event;
    if (action==="bind") {
      const actor=E.scene.objects.find(other=>other.id===pvElement("[data-pv-carrier]").value && other.shape==="figure");
      const joint=pvElement("[data-pv-carrier-joint]").value;
      if (!actor || !PV_JOINTS.slice(0,2).includes(joint)) return;
      event={t:E.tick,actor:actor.id,joint,yaw:displayed.yaw-pvRawObjectAt(actor,E.tick).yaw};
    } else {
      if (!pvAttachmentAt(item,E.tick)?.actor) return;
      const raw=pvRawObjectAt(item,E.tick);
      event={t:E.tick,actor:null,yaw:displayed.yaw-raw.yaw,
        offset:["x","y","z"].map(axis=>displayed[axis]-raw[axis])};
    }
    const next=pvPutTimed(item.attachments,event);
    if (!next) return pvStatus(OneShotI18n.t("这条轨道已达到 32 个关键帧。"));
    item.attachments=next;
  }
  pvRememberPlacement(E,before);
  pvRefreshTrack(E);
}

function pvTrimActing(scene,end) {
  for (const [owner,keys] of [[scene,["cameraShifts"]],...scene.objects.map(item=>[item,["shifts","stances","attachments"]])]) {
    for (const key of keys) if (owner[key]) {
      owner[key]=owner[key].filter(entry=>entry.t<=end);
      if (!owner[key].length) delete owner[key];
    }
  }
}

function pvForgetCarrier(scene,id) {
  for (const item of scene.objects) if (item.attachments) {
    item.attachments=item.attachments.filter(event=>event.actor!==id);
    if (!item.attachments.length) delete item.attachments;
  }
}
