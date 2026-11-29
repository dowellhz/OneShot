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
      return {initial,selected,optionLabel,controlLabel,stopped,afterStop,renders,firstRenders,
        firstReady:storyboardFrameReady(first),shared:first===second, dimensions:[curV(second).w,curV(second).h],
        composition:request?.images.find(image=>image.image_use==="composition")?.ref,prompt:request?.prompt};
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
};
