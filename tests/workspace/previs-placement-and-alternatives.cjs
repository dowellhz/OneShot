"use strict";

module.exports = async function previsPlacementAndAlternatives({assert,equal,evaluate,englishSmoke}) {
  const result=await evaluate(`(() => {
    const before=snap();
    const object=(id,width,height,depth,x,y,z)=>({id,label:id,shape:"box",width,height,depth,
      keys:[{t:0,x,y,z,yaw:0,ease:"linear"}]});
    const scene=pvInitialScene();
    scene.objects=[object("Table",2,.2,1,0,.8,0),object("Leg",.2,.8,.2,.7,0,.3),
      object("Cup",.2,.3,.2,0,.4,0)];
    const source=addNode("video",60,40,{previs:scene,aspect:scene.aspect,duration:scene.duration});
    openPrevis(source);
    const element=name=>pvElement('[data-pv-'+name+']');
    const select=(id,shiftKey=false)=>pvElement('[data-pv-object-id="'+id+'"]').dispatchEvent(
      new MouseEvent("click",{shiftKey,bubbles:true}));
    const positions=()=>PV.editor.scene.objects.map(item=>{
      const {x,y,z}=pvSample(item.keys,PV.editor.tick);return [x,y,z];
    });
    const checked=(attribute,value)=>pvElement('[data-pv-'+attribute+'="'+value+'"]').getAttribute('aria-pressed');
    try {
      pvElement('[data-pv-view="plan"]').click();
      select("Table");select("Leg",true);
      element("group").click();
      const E=PV.editor, group=E.scene.groups[0];
      const localization=[element("snap").textContent,element("variant-copy").textContent,group.label];
      const treeGroup=element("objects").querySelector(".pv-object-group");
      const disclosure=treeGroup.querySelector("button[aria-expanded]");
      disclosure.click();
      const collapsed=disclosure.getAttribute("aria-expanded")==="false";
      disclosure.click();
      select(group.id);
      const name=element("group-name");
      name.value="Milk tea table";
      name.dispatchEvent(new Event("change"));
      const canvas=element("viewport");
      const clickAt=(handler,x,z,layout)=> {
        const box=canvas.getBoundingClientRect(), [px,py]=layout.point(x,z);
        canvas[handler]({button:0,pointerId:73,clientX:box.left+px*box.width/canvas.width,
          clientY:box.top+py*box.height/canvas.height});
      };
      element("snap").click();
      const layout=pvPlanForEditor(E,canvas);
      clickAt("onpointerdown",-.6,0,layout);
      clickAt("onpointermove",-.31,.28,layout);
      clickAt("onpointerup",-.31,.28,layout);
      const moved=positions();
      element("placement-undo").click();
      const restored=positions();
      select(group.id);
      element("lock").click();
      const lock=[E.scene.objects[0].locked,E.scene.objects[1].locked,element("key-add").disabled];
      const press=(key,shiftKey=false)=>canvas.dispatchEvent(new KeyboardEvent("keydown",{key,shiftKey,bubbles:true,cancelable:true}));
      press("ArrowRight");
      const still=positions();
      select("Cup");
      element("surface").click();
      const onTable=positions()[2][1];
      element("floor").click();
      press("ArrowRight",true);
      const onFloor=positions()[2];
      element("variant-copy").click();
      const draft=[checked("variant","B"),element("render").disabled,element("update-frame").disabled];
      select("Cup");
      press("ArrowRight");
      const b=positions();
      pvElement('[data-pv-variant="A"]').click();
      const a=positions();
      pvElement('[data-pv-variant="B"]').click();
      element("variant-adopt").click();
      const adopted=[checked("variant","A"),element("render").disabled,positions()];
      closePrevis();
      openPrevis(source);
      const reopened=[positions(),PV.editor.otherScene.objects.at(-1).keys[0].x,
        PV.editor.scene.groups[0].members,PV.editor.scene.groups[0].label,PV.editor.scene.objects[0].locked];
      return {localization,collapsed,moved,restored,lock,still,onTable,onFloor,draft,b,a,adopted,reopened};
    } finally {
      closePrevis(true);
      restore(before);
    }
  })()`);
  equal(result.localization,englishSmoke?["Grid snap","Duplicate as B","Group 1"]:["网格吸附","复制为方案 B","组合 1"]);
  assert(result.collapsed,"group members can be collapsed");
  const initial=[[0,.8,0],[.7,0,.3],[0,.4,0]];
  equal(result.moved,[[.25,.8,.25],[.95,0,.55],[0,.4,0]],"group members move by the same snapped delta");
  equal(result.restored,initial,"one undo restores all members");
  equal(result.lock,[true,true,true]);
  equal(result.still,initial,"locked groups ignore keyboard movement");
  equal(result.onTable,1);
  equal(result.onFloor,[.01,0,0]);
  equal(result.draft,["true",true,true],"an alternate cannot replace a keyframe before adoption");
  equal(result.a.at(-1),[.01,0,0]);
  equal(result.b.at(-1),[.26,0,0]);
  const alternate=[[0,.8,0],[.7,0,.3],[.26,0,0]];
  equal(result.adopted,["true",false,alternate]);
  equal(result.reopened,[alternate,.01,["Table","Leg"],"Milk tea table",true],"both variants and grouping survive reopening");
  console.log("Blockout placement passed: grouping, locks, grid/keyboard movement, surface alignment, and A/B persistence.");
};
