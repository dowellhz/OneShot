"use strict";

module.exports=async function previsActingReview({evaluate,equal,assert,englishSmoke}) {
  const result=await evaluate(`(async()=>{
    const before=snap(), scene=pvInitialScene();
    const make=(id,shape,x,height,depth)=>({id,label:id,shape,width:1,height,depth,
      keys:[{t:0,x,y:0,z:0,yaw:0,ease:"linear"}]});
    scene.objects=[make("mother","figure",0,2,1),make("father","figure",1.5,2,1),make("straw","box",3,.3,.2)];
    const source=addNode("video",2,5,{previs:scene,aspect:scene.aspect,duration:scene.duration});
    const reference=addNode("image",250,100,{}, {versions:[
      {ref:"output:h3studio/scene-keyframe.png",url:"/media?ref=output:h3studio/scene-keyframe.png",source:"gen",
        previs_frame:{source_node:source.id,tick:24}}],cur:0});
    openPrevis(source);
    const E=PV.editor, bySelector=name=>pvElement("[data-pv-"+name+"]");
    const select=id=>pvElement('[data-pv-object-id="'+id+'"]').click();
    const tick=value=>pvGoToTick(E,value);
    const around=(a,b)=>Math.abs(a-b)<.000001;
    const prop=()=>E.scene.objects[2];
    const position=(frame,item=prop())=>pvObjectAt(E.scene,item,frame);
    try {
      select("mother");
      bySelector("stance").value="reach";bySelector("set-stance").click();
      bySelector("joint").value="rightHand";
      for (const [axis,value] of [["x",.45],["y",1],["z",.3]]) pvElement('[data-pv-contact="'+axis+'"]').value=value;
      bySelector("set-contact").click();
      select("straw");
      bySelector("carrier").value="mother";bySelector("carrier-joint").value="rightHand";
      bySelector("bind").click();
      const held=position(0);
      tick(24);
      bySelector("carrier").value="father";bySelector("carrier-joint").value="leftHand";
      bySelector("bind").click();
      const handover=[position(23).x,position(24).x];
      tick(48);
      const beforeRelease=position(48);
      bySelector("release").click();
      const afterRelease=position(48);
      bySelector("floor").click();
      const ground=position(48).y;
      const markers=$$("button",bySelector("attachment-events")).map(b=>b.textContent);
      select("father");tick(24);
      const scope=bySelector("placement-scope");
      const setScope=value=>{scope.value=value;scope.dispatchEvent(new Event("change"));};
      setScope("after");pvPlacementStep(E,{x:.5});
      const scoped=[position(23,E.scene.objects[1]).x,position(24,E.scene.objects[1]).x,position(24).x];
      setScope("whole");pvPlacementStep(E,{z:.25});
      const whole=[position(0,E.scene.objects[1]).z,position(72,E.scene.objects[1]).z];
      const review=bySelector("review");review.open=true;pvRefreshReview(E);
      bySelector("review-onion").checked=true;pvRefreshReview(E);
      const loaded=bySelector("review-image");
      loaded.value=reference.id+":0";loaded.dispatchEvent(new Event("change"));
      const proof=[...$$("[data-pv-review-jump]",review)].map(b=>b.querySelector("time").textContent);
      const reviewResult=[!bySelector("onion-view").hidden,!bySelector("review-result").hidden,
        bySelector("review-generated").getAttribute("src"),bySelector("review-source").textContent];
      const glb=new DataView(await pvGlb(E.scene,E.tick,"acting-review").arrayBuffer());
      const binary=new Uint8Array(glb.buffer,20,glb.getUint32(12,true));
      const gltf=JSON.parse(new TextDecoder().decode(binary));
      const glbProof=[gltf.nodes[1].children.length, gltf.animations[0].channels.some(ch=>ch.target.path==="scale")];
      closePrevis();openPrevis(source);
      const retained=[PV.editor.scene.objects[2].attachments.length,PV.editor.scene.objects[1].shifts.length];
      return {held:[held.x,held.y,held.z].map(x=>Math.round(x*100)/100),handover,ground,
        release:["x","y","z"].every(axis=>around(beforeRelease[axis],afterRelease[axis])),
        scoped,whole,markers,proof,reviewResult,glbProof,retained};
    } finally {closePrevis(true);restore(before);}
  })()`);
  equal(result.held,[.45,.85,.3],"the prop is centered on the authored contact point");
  equal(result.handover,[.45,1.1],"the handover is a step at the authored frame");
  assert(result.release && Math.abs(result.ground)<1e-8,"release preserves world position and the prop can be placed on the floor");
  equal(result.scoped,[1.5,2,1.6],"from-this-frame placement leaves earlier pose intact and moves the held prop");
  equal(result.whole,[.25,.25]);
  assert(result.markers.length===3 && result.markers[0].includes(englishSmoke?"Right hand":"右手") &&
    result.markers[2].includes(englishSmoke?"Released":"已放手"),"timeline shows all attachment events in the selected language");
  assert(result.proof.length===3 && result.proof[0]!==result.proof[2],"three review frames use distinct times");
  assert(result.reviewResult[0] && result.reviewResult[1] && result.reviewResult[2].includes("scene-keyframe.png") &&
    result.reviewResult[3].includes("1.00"),"onion skin and linked whitebox/generated frame comparison use the correct time");
  equal(result.glbProof,[10,true],"GLB contains the articulated body and its animated parts");
  equal(result.retained,[3,2],"events and scoped placement survive reopening");
  console.log("Blockout acting passed: articulated contact, frame-accurate handover, scoped placement, image review, and GLB animation.");
};
