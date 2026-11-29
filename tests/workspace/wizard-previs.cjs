"use strict";

module.exports = async function wizardPrevis({assert, equal, evaluate, englishSmoke}) {
  const result = await evaluate(`(async () => {
    const saved = {wizard:W,wiz:B.wiz,png:pvFramePng,upload:ewUpload}, before = snap();
    const renders = [];
    try {
      W = B.wiz = {step:0,idea:"A continuity test",style:"写实电影",aspect:"9:16",dur:15,quality:"std"};
      const scene = pvInitialScene();
      scene.camera.push({...scene.camera[0],t:48,ease:"cut",x:3});
      const source = addNode("video",0,0,{previs:scene},{name:"Test <scene>"});
      renderWiz();
      const initial = $("[data-wz-previs]").checked;
      $("[data-wz-previs]").click();
      const choice = $("[data-wz-previs-source]");
      choice.value = source.id;
      choice.dispatchEvent(new Event("change"));
      const selected = W.previs_node === source.id;
      const optionLabel = $("[data-wz-previs-source] option:checked").textContent;
      const controlLabel = $("[data-wz-previs]").parentElement.textContent.trim();
      const prepared = await prepareWizardScreenplaySource();
      const script = prepared.script;
      const data = {scene:"Table",camera:"Static",shot_size:"Wide",keyframe:"At the table",
        duration:5,action:["Sit"],dialogue:[],characters:[],motion_frames:{middle:"Still seated",end:"Still seated"},continues_previous:true};
      Object.assign(script.data,{shots:[structuredClone(data),structuredClone(data)],characters:[]});
      applyWizardUploadPlan(script,prepared.media);
      const frozen = prepared.media.previs.scene.objects[0].keys[0].x;
      source.data.previs.objects[0].keys[0].x = 99;
      expandMissingScriptShots(script);
      pvFramePng = async (layout,tick,options) => {
        if (layout.aspect !== "9:16" || layout.objects[0].keys[0].x !== frozen) throw Error("Layout snapshot changed");
        if (!options.composition) throw Error("Composition reference should omit the editor grid");
        renders.push(tick);
        return tick;
      };
      ewUpload = async tick => ({ref:"input:h3studio/wizard-previs-"+tick+".png"});
      const stopped = await prepareWizardPrevisFrames(script,()=>false);
      const afterStop = renders.length;
      if (!await prepareWizardPrevisFrames(script)) throw Error("Preparation aborted");
      const firstRenders = renders.length;
      await prepareWizardPrevisFrames(script);
      const pairs = scriptShotLinks(script);
      const [first,second] = pairs.map(pair=>node(pair.img));
      const request = imageCanvasRequest(second,"At the table")?.request;
      const middle = node(pairs[1].motion_frames.middle);
      const whitebox = curV(middle), button = ()=>$("[data-node-previs-edit]",els.get(middle.id));
      const buttonLabel = button().textContent;
      const explicit = whitebox.previs_frame;
      button().click();
      const opened = [PV.editor?.n===source,PV.editor?.tick,middle.cur];
      closePrevis();
      delete whitebox.previs_frame;
      script.data.shots[1].motion_frames.middle_time=3.5;
      button().click();
      const legacy = [PV.editor?.n===source,PV.editor?.tick];
      PV.editor.tick=67;
      pvChangePose(PV.editor,{x:2});
      pvFramePng=async()=>new Blob(["blockout"],{type:"image/png"});
      const updatedRef="input:h3studio/updated-whitebox.png";
      let uploads=0;
      ewUpload=async()=>{uploads++;return {ref:updatedRef,url:"/media?ref="+updatedRef};};
      const downstream=addNode("video",1300,100), pinned=addNode("video",1300,400), finished=addNode("video",1300,700);
      downstream.job={ids:["older-job"],t0:Date.now()}; pinned.job={ids:["pinned-job"],t0:Date.now()};
      finished.versions=[{ref:"output:h3studio/already-finished.mp4",source:"gen"}]; finished.cur=0;
      B.edges.push({from:middle.id,to:downstream.id,role:"first"},{from:middle.id,to:pinned.id,role:"first",ref:whitebox.ref},
        {from:middle.id,to:finished.id,role:"first"});
      const fetchBefore=window.fetch;
      window.fetch=(url,options)=>options?.method==="PUT" && String(url).startsWith("/api/board/")
        ? Promise.resolve({ok:false,status:503,json:async()=>({error:"fixture save outage"})}) : fetchBefore(url,options);
      let retryState;
      try {
        await pvUpdateEditedFrame(PV.editor);
        retryState=[!!PV.editor.frameSave,!pvElement("[data-pv-retry-save]").hidden];
      } finally { window.fetch=fetchBefore; }
      await pvRetryFrameSave(PV.editor);
      const saved=[!PV.editor.frameSave,pvElement("[data-pv-retry-save]").hidden,uploads];
      const downstreamState=[!!downstream.job?.follow_discard,frameFollowStatus(downstream),!!pinned.frame_follow,!!finished.frame_follow];
      const newGuide=imageCanvasRequest(middle,"At the table")?.request?.images?.find(item=>item.image_use==="composition");
      const updated=[curV(middle).ref,curV(middle).previs_frame.tick,newGuide?.ref,source.data.previs.camera.at(-1).x];
      closePrevis();
      const [copySource,copyFrame]=paste([source,middle,script],0,0,{edges:[],groups:[]});
      const oldCopy=node(copyFrame);
      const copyOrigin=pvFrameOrigin(oldCopy,oldCopy.versions[0]);
      const copiedSource=copyOrigin?.source_node===copySource;
      middle.versions.push({...whitebox,source:"gen"});
      switchVersion(middle,2);
      const generatedHasButton = !!button();
      switchVersion(middle,0);
      return {initial,selected,optionLabel,controlLabel,stopped,afterStop,renders,firstRenders,
        firstReady:storyboardFrameReady(first),shared:first===second, dimensions:[curV(second).w,curV(second).h],
        composition:request?.images.find(image=>image.image_use==="composition")?.ref,prompt:request?.prompt,
        buttonLabel,explicit:[explicit?.source_node===source.id,explicit?.tick],opened,legacy,updated,copiedSource,
        generatedHasButton,downstreamState,retryState,saved};
    } finally {
      W = saved.wizard; B.wiz = saved.wiz; pvFramePng = saved.png; ewUpload = saved.upload; restore(before);
    }
  })()`);
  assert(!result.initial && result.selected, "white-model start is opt-in and selects the only available scene");
  equal(result.optionLabel, "Test <scene>", "blocking scene names are preserved as text");
  equal(result.controlLabel, englishSmoke ? "Start from 3D blocking" : "按白模开始", "blocking option is localized");
  assert(!result.stopped && result.afterStop === 0, "pause stops preparation before any previews are uploaded");
  equal(JSON.stringify(result.renders), "[0,19,47,48,67,95]", "keyframes sample their camera spans without crossing hard cuts or re-uploading");
  equal(result.firstRenders, 6, "guides prepared for each keyframe");
  assert(!result.firstReady && !result.shared, "guides need generation and shots use independent first frames");
  equal(JSON.stringify(result.dimensions), "[405,720]", "reference is rendered in the target aspect");
  equal(result.composition, "input:h3studio/wizard-previs-48.png", "normal image request includes the pinned blocking composition");
  assert(result.prompt.includes("@图1") && result.prompt.includes("替换对应的占位物"),"generation distinguishes the blockout from the final artwork");
  equal(result.buttonLabel, englishSmoke ? "Edit 3D blockout" : "编辑白模");
  equal(result.explicit,[true,67],"new frames store the source and exact timeline tick");
  equal(result.opened,[true,67,0],"editing the middle frame opens the original scene without switching the image version");
  equal(result.legacy,[true,0],"older images without a recorded time open without guessing from the edited screenplay");
  equal(result.updated,["input:h3studio/updated-whitebox.png",67,"input:h3studio/updated-whitebox.png",2],
    "the new still is appended and pinned as the next generation input");
  equal(result.downstreamState,[true,"blocked",false,false],
    "active floating jobs discard outdated inputs and wait for artwork, while pinned or completed jobs stay intact");
  equal(result.retryState,[true,true],"an unsuccessful save stays retryable in the editor");
  equal(result.saved,[true,true,1],"retry persists the same composition without another upload");
  equal(result.copiedSource,true,"copied legacy frames resolve to the copied white-model scene");
  equal(result.generatedHasButton,false,"regular generated images keep their normal editing controls");
};
