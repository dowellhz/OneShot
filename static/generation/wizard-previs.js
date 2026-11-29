"use strict";

function wizardPrevisNodes() {
  return B.nodes.filter(source => source.type === "video" && pvUsableScene(source.data.previs));
}

function wizardPrevisUI() {
  const editable = canvasCanEdit(), sources = wizardPrevisNodes(), enabled = !!W.previs_enabled;
  return OneShotI18n.html`<section class="wz-media" aria-label="白模布局">
    <header><label class="wz-media-check"><input type="checkbox" data-wz-previs ${enabled?"checked":""} ${editable?"":"disabled"}> 按白模开始</label>
      ${editable && enabled ? OneShotI18n.html`<button class="ghost sm" type="button" data-wz-previs-add>新建白模</button>` : ""}
    </header>
    ${enabled && sources.length ? OneShotI18n.html`<label>白模场景 <select data-wz-previs-source ${editable?"":"disabled"}>
      <option value="">选择白模场景</option>${sources.map(source => `<option value="${esc(source.id)}" ${source.id===W.previs_node?"selected":""}>${esc(source.name)}</option>`).join("")}
    </select></label>` : ""}
    ${enabled ? OneShotI18n.html`<p class="est">${OneShotI18n.t(sources.length ?
      "用白模约束关键帧的机位和物体位置。按切点依次对应镜头，没有切点时复用同一场景。" :
      "先新建白模并摆好人物和道具，再回到这里继续。")}</p>` : ""}
    ${enabled ? wizardMotionControls() : ""}
  </section>`;
}

function wireWizardPrevis(body) {
  const toggle = $("[data-wz-previs]",body);
  if (!toggle || !canvasCanEdit()) return;
  toggle.onchange = () => {
    W.previs_enabled = toggle.checked;
    const sources = wizardPrevisNodes();
    if (toggle.checked && sources.length === 1) W.previs_node = sources[0].id;
    wizSave(); renderWiz();
    $("[data-wz-previs]",body)?.focus();
  };
  const source = $("[data-wz-previs-source]",body);
  if (source) source.onchange = () => { W.previs_node = source.value; wizSave(); };
  $("[data-wz-previs-add]",body)?.addEventListener("click", () => {
    const prior = new Set(wizardPrevisNodes());
    closeWizard();
    addPrevisNode(freeSpot(0,0,"video"));
    const added = wizardPrevisNodes().find(n => !prior.has(n));
    if (added) { W.previs_node = added.id; wizSave(); }
  });
}

function wizardPrevisPlan(wizard) {
  if (!wizard.previs_enabled) return null;
  const source = wizardPrevisNodes().find(item => item.id === wizard.previs_node);
  if (!source) throw new Error(OneShotI18n.t("请先选择白模场景"));
  const settings=wizard.previs_motion, service=settings?.enabled && wizardMotionService(settings);
  if (settings?.enabled && !service) throw new Error(OneShotI18n.t(WIZARD_PREVIS_UNAVAILABLE));
  return {node:source.id,scene:structuredClone(source.data.previs),
    ...(service?{motion:{enabled:true,provider:service.id}}:{})};
}

function wizardPrevisTick(boundaries,index,fraction) {
  const span = Math.min(index,boundaries.length-2);
  const start = boundaries[span], end = boundaries[span+1]-1;
  return Math.round(start+(end-start)*fraction);
}

function wizardPrevisFrameTick(boundaries,index,shot,phase) {
  const duration = scriptVideoDuration(shot.duration);
  const middle = shotMiddleTime(shot.motion_frames?.middle_time ?? Math.floor(duration/2),duration)/duration;
  return wizardPrevisTick(boundaries,index,phase==="first" ? 0 : phase==="middle" ? middle : 1);
}

async function prepareWizardPrevisFrames(script,keepRunning=()=>true) {
  const previs = script.data.wizard_media?.previs;
  if (!previs) return true;
  const board = B;
  const scene = {...previs.scene, aspect:PV_SIZE[script.data.aspect] ? script.data.aspect : previs.scene.aspect};
  const boundaries = pvStoryboardBoundaries(scene), [w,h] = PV_SIZE[scene.aspect];
  const active = () => B===board && node(script.id)===script &&
    script.data.wizard_media?.previs===previs && keepRunning() && canvasCanEdit();
  const links = scriptShotLinks(script);
  const ticks = new Map();
  for (const [index,pair] of links.entries()) {
    if (!pair) continue;
    const shot = script.data.shots[index];
    const phases = [
      [shot.frame?.source==="wizard-opening" ? null : pair.img,"first"],
      [pair.motion_frames?.middle,"middle"],[pair.motion_frames?.end,"end"],
    ];
    for (const [id,phase] of phases)
      if (id && !ticks.has(id)) ticks.set(id,wizardPrevisFrameTick(boundaries,index,shot,phase));
  }
  const images = new Map();
  for (const [id,tick] of ticks) {
    const frame = node(id);
    if (!active()) return false;
    if (!frame || storyboardFrameReady(frame) || frame.data.previs_composition || frame.job || nodeLocked(frame)) continue;
    if (!images.has(tick)) {
      const png = await pvFramePng(scene,tick,{composition:true});
      if (!active()) return false;
      const {ref} = await ewUpload(png,`previs-${tick}.png`);
      if (!ref) throw new Error(OneShotI18n.t("白模参考帧上传失败"));
      images.set(tick,ref);
    }
    if (!active() || node(id)!==frame) return false;
    if (frame.data.previs_composition || storyboardFrameReady(frame) || frame.job || nodeLocked(frame)) continue;
    const ref = images.get(tick);
    frame.versions.push({ref,w,h,url:"/media?ref="+encodeURIComponent(ref),source:"previs-frame",prompt:"",
      previs_frame:{source_node:previs.node,tick}});
    frame.cur = frame.versions.length-1;
    frame.data.previs_composition = {ref};
    save(); render(frame);
  }
  return active();
}
