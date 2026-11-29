"use strict";

const PV_JOINTS=["leftHand","rightHand","leftFoot","rightFoot"];
const PV_NEUTRAL=[0,-.4,.37,0,.4,.37,0,-.17,0,0,.17,0,0];
const PV_STANCES={
  stand:PV_NEUTRAL,
  sit:[.27,-.4,.52,.55,.4,.52,.55,-.18,0,.55,.18,0,.55],
  reach:[0,-.38,.58,.5,.38,.58,.5,-.17,0,0,.17,0,0],
  hold:[0,-.20,.52,.37,.20,.52,.37,-.17,0,0,.17,0,0],
  bend:[.20,-.36,.25,.37,.36,.25,.37,-.17,0,0,.17,0,0],
};

function pvStance(item,tick) {
  const keys=item.stances;
  if (!keys?.length) return PV_NEUTRAL.slice();
  const right=keys.findIndex(key=>key.t>=tick);
  if (right<=0) return (right<0?keys.at(-1):keys[0]).pose.slice();
  const a=keys[right-1],b=keys[right],f=(tick-a.t)/(b.t-a.t);
  return a.pose.map((value,i)=>value+(b.pose[i]-value)*f);
}

function pvFigureParts(pose) {
  const lower=pose[0], lean=lower*.55, parts=[
    {from:[0,.82-lower,lean],to:[0,1-lower,lean],width:.43,depth:.70,shade:1},
    {from:[0,.42-lower/2,0],to:[0,.81-lower,lean],width:.63,depth:.75,shade:1},
  ];
  for (const [index,side] of [-1,1,-1,1].entries()) {
    const arm=index<2, start=arm?[side*.40,.77-lower,lean]:[side*.17,.43-lower/2,0];
    const end=pose.slice(1+index*3,4+index*3);
    const position=start.map((v,i)=>(v+end[i])/2);
    position[2]+=arm?-.09:.10;
    const width=arm ? .16 : .24, depth=arm ? .45 : .50, shade=arm ? .96 : .91;
    parts.push({from:start,to:position,width,depth,shade},{from:position,to:end,width,depth,shade});
  }
  return parts;
}

function pvUnitVector(v,fallback) {
  const length=Math.hypot(...v);
  return length>1e-8?v.map(value=>value/length):fallback;
}

function pvPartBasis(part) {
  const vector=part.to.map((v,i)=>v-part.from[i]);
  const y=pvUnitVector(vector,[0,1,0]);
  const reference=Math.abs(y[0])>.95?[0,0,1]:[1,0,0];
  const dot=reference.reduce((sum,value,i)=>sum+value*y[i],0);
  const x=pvUnitVector(reference.map((v,i)=>v-dot*y[i]),[1,0,0]);
  const z=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]];
  return {x,y,z,length:Math.max(.005,Math.hypot(...vector))};
}

function pvPosedFaces(item,tick) {
  if (!item.stances?.length) return pvFaces(item);
  return pvFigureParts(pvStance(item,tick)).flatMap(part=>{
    const basis=pvPartBasis(part);
    return pvBox(0,0,0,part.width,basis.length,part.depth,part.shade).map(([points,shade])=>[
      points.map(([x,y,z])=>part.from.map((v,i)=>v+x*basis.x[i]+y*basis.y[i]+z*basis.z[i])),shade]);
  });
}

function pvTranslateSample(track,tick,shifts) {
  const pose=pvSample(track,tick);
  for (const shift of shifts||[]) {
    if (shift.t>tick) break;
    for (const axis of ["x","y","z"]) pose[axis]+=shift[axis];
  }
  return pose;
}

const pvCameraAt=(scene,tick)=>pvTranslateSample(scene.camera,tick,scene.cameraShifts);
const pvRawObjectAt=(item,tick)=>pvTranslateSample(item.keys,tick,item.shifts);

function pvRotateLocal(x,z,yaw) {
  const a=yaw*Math.PI/180;
  return [x*Math.cos(a)-z*Math.sin(a),x*Math.sin(a)+z*Math.cos(a)];
}

function pvJointWorld(item,body,tick,joint) {
  const start=1+3*PV_JOINTS.indexOf(joint);
  const [x,y,z]=pvStance(item,tick).slice(start,start+3);
  const [dx,dz]=pvRotateLocal(x*item.width,z*item.depth,body.yaw);
  return [body.x+dx,body.y+y*item.height,body.z+dz];
}

function pvAttachmentAt(item,tick) {
  return item?.attachments?.findLast(change=>change.t<=tick);
}

function pvObjectAt(scene,item,tick) {
  const pose=pvRawObjectAt(item,tick), change=pvAttachmentAt(item,tick);
  if (!change) return pose;
  const actor=scene.objects.find(object=>object.id===change.actor && object.shape==="figure");
  if (actor) {
    const body=pvRawObjectAt(actor,tick), joint=pvJointWorld(actor,body,tick,change.joint);
    return {...pose,x:joint[0],y:joint[1]-item.height/2,z:joint[2],yaw:body.yaw+change.yaw};
  }
  if (!change.actor) {
    const [x,y,z]=change.offset;
    return {...pose,x:pose.x+x,y:pose.y+y,z:pose.z+z,yaw:pose.yaw+change.yaw};
  }
  return pose;
}

function pvTimedEntries(entries,tick,limit=32) {
  return entries===undefined || Array.isArray(entries) && entries.length<=limit &&
    entries.every((entry,i)=>entry && Number.isInteger(entry.t) && entry.t>(entries[i-1]?.t??-1) && entry.t<=tick);
}

function pvUsableActing(scene) {
  const end=scene.duration*PV_FPS;
  const shift=entries=>pvTimedEntries(entries,end) && (!entries || entries.every(entry=>
    ["x","y","z"].every(axis=>Number.isFinite(entry[axis])&&Math.abs(entry[axis])<=100)));
  if (!shift(scene.cameraShifts)) return false;
  return scene.objects.every(item=>shift(item.shifts) &&
    pvTimedEntries(item.stances,end) && (!item.stances || item.shape==="figure" &&
      item.stances.every(key=>Array.isArray(key.pose)&&key.pose.length===13&&key.pose.every(Number.isFinite)&&
        key.pose[0]>=0&&key.pose[0]<=.35&&key.pose.slice(1).every(value=>Math.abs(value)<=2))) &&
    pvTimedEntries(item.attachments,end) && (!item.attachments || item.shape!=="figure" &&
      item.attachments.every(key=>Number.isFinite(key.yaw)&&Math.abs(key.yaw)<=1440&&
        (key.actor===null?Array.isArray(key.offset)&&key.offset.length===3&&key.offset.every(v=>Number.isFinite(v)&&Math.abs(v)<=200):
          PV_JOINTS.slice(0,2).includes(key.joint)&&scene.objects.some(actor=>actor.id===key.actor&&actor.shape==="figure")))));
}
