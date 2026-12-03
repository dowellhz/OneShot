"use strict";

module.exports=async function wizardPrevisMotion({assert,equal,evaluate,englishSmoke}) {
  const result=await evaluate(`(async()=>{
    const saved={wiz:B.wiz,W,caps:CAPS_LIST,mockCaps:window.__capabilities}, before=snap();
    const start=window.__previsRequests?.length??0;
    const setPrevisServices=async services=>{
      await capabilityRequest;
      // The workspace refreshes capabilities while waiting for render jobs.
      window.__capabilities={...CAPS_LIST,previs:services};
      await loadCaps();
    };
    try {
      const model={id:"test-motion",durations:[4,5,8],qualities:{std:"480p"}};
      const scene=pvInitialScene();
      scene.camera.push({...scene.camera[0],t:24,x:2,ease:"cut"});
      const source=addNode("video",0,0,{previs:scene},{name:"Whitebox"});
      W=B.wiz={step:4,idea:"Preview test",previs_enabled:true,previs_node:source.id,style:"写实电影",aspect:"1:1",quality:"std"};
      await setPrevisServices([]);
      W.previs_motion={enabled:true};
      let unavailable;
      try { wizardPrevisPlan(W); } catch (error) { unavailable=error.message; }
      const noRequest=(window.__previsRequests?.length??0)===start;
      await setPrevisServices([{id:"test-ark",name:"Ark fixture",model:model.id,models:[model]}]);
      const plan=wizardPrevisPlan(W);
      const script=addNode("script",0,50,{aspect:"1:1",wizard_media:{previs:plan},shots:[
        {id:"testshot1",duration:4,action:[],dialogue:[]},{id:"testshot2",duration:8,action:[],dialogue:[]}],made:[]});
      W.script=script.id;
      const create=(id,x,duration,index)=>{
        const img=addNode("image",x,50),vid=addNode("video",x+90,100,
          {duration,provider:"local_h3",selected_model:"h3-video",prompt:"Follow the camera"});
        img.versions=[{ref:"output:h3studio/preview-frame.png",w:720,h:720,source:"gen"}];img.cur=0;
        B.edges.push({from:img.id,to:vid.id,role:"first"});
        script.data.made.push({shot_id:id,img:img.id,vid:vid.id});
        return {img,vid,index};
      };
      const pairs=[create("testshot1",200,4,0),create("testshot2",600,8,1)];
      const missingGuide=videoReq(pairs[0].vid,"Follow",{silent:true})===null;
      const disabled=await prepareWizardPrevisMotion(script,pairs,{active:()=>false});
      const prepared=await prepareWizardPrevisMotion(script,pairs);
      await loadCaps();
      const rendered=window.__previsRequests.slice(start);
      const requests=pairs.map(({vid})=>videoReq(vid,"Follow",{silent:true}));
      const exactModels=pairs.map(({vid})=>[vid.data.provider,vid.data.selected_model]);
      const guides=requests.map(request=>[request.mode,request.previs_guide?.ref,request.images[0].role,request.duration]);
      const submission=await generate(pairs[0].vid,{snapshotOnly:true});
      const routed=[submission?.payload.provider,submission?.payload.selected_model,submission?.payload.previs_guide?.ref===guides[0][1]];
      const reused=await prepareWizardPrevisMotion(script,pairs);
      const noRerender=window.__previsRequests.length===start+2;
      const frozen=source.versions.every(version=>version.previs_recipe.aspect==="1:1" && version.seconds>=4);
      const old={ref:"output:h3studio/old.mp4",source:"gen"};
      pairs[0].vid.versions=[old];pairs[0].vid.cur=0;
      const oldNotReady=!storyboardVersionReady(pairs[0].vid);
      const label=wizardMotionControls(script);
      wizardUpdateMotionSettings(script,{enabled:false});
      const previous=[pairs[0].vid.data.provider,pairs[0].vid.data.selected_model,!previsInput(pairs[0].vid),storyboardVersionReady(pairs[0].vid)];
      await setPrevisServices([]);
      wizardUpdateMotionSettings(script,{enabled:true});
      const offline=await prepareWizardPrevisMotion(script,[pairs[0]],{prepareOnly:true});
      const offlineProof=[offline,!!previsInput(pairs[0].vid),videoReq(pairs[0].vid,"Follow",{silent:true})===null];
      return {unavailable,noRequest,disabled,prepared,rendered:rendered.map(x=>[x.span,x.output_ticks,x.wizard_script===script.id]),
        exactModels,guides,routed,reused,noRerender,frozen,missingGuide,oldNotReady,previous,label,offlineProof};
    } finally {
      W=saved.W;B.wiz=saved.wiz;window.__capabilities=saved.mockCaps;CAPS_LIST=saved.caps;restore(before);
    }
  })()`);
  assert(result.unavailable.includes("HTTPS") && result.noRequest,"unconfigured motion does not submit a render or generation");
  assert(!result.disabled && result.missingGuide,"paused work and generation without a guide stop before submission");
  assert(result.prepared && result.reused && result.noRerender && result.frozen);
  equal(result.rendered,[[[0,24],96,true],[[24,96],192,true]],"the frozen scene is rendered per cut at the model’s shot duration");
  equal(result.exactModels,[["test-ark","test-motion"],["test-ark","test-motion"]]);
  equal(result.routed,["test-ark","test-motion",true],"the production snapshot pins the provider, model, and guide");
  equal(result.guides.map(row=>[row[0],row[2],row[3]]),[["previs","frame",4],["previs","frame",8]]);
  assert(result.guides.every(row=>row[1]) && result.guides[0][1]!==result.guides[1][1]);
  assert(result.oldNotReady);
  equal(result.previous,["local_h3","h3-video",true,true],"disabling the wizard option restores the original route and finished take");
  equal(result.offlineProof,[true,true,true],"guides can be prepared offline while formal generation stays blocked");
  assert(result.label.includes(englishSmoke?"Use blockout camera motion for video":"视频沿用白模运镜"));
  console.log("Wizard motion passed: explicit opt-in, strict routing, frozen shot cuts, pinned guide, and retry reuse.");
};
