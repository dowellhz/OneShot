"use strict";

const WIZARD_PREVIS_UNAVAILABLE="白模运镜需要已配置公网 HTTPS 素材地址的 Seedance 或云端 MiniMax 视频服务。";

function wizardMotionService(settings) {
  const services=CAPS_LIST.previs||[];
  return settings?.provider?services.find(service=>service.id===settings.provider):services[0];
}

function wizardMotionSettings(script) {
  return script?.data.wizard_media?.previs?.motion ?? null;
}

function wizardMotionScript(vid) {
  return vid?.type==="video" ? B?.nodes.find(script=>script.type==="script" && wizardMotionSettings(script)?.enabled &&
    (script.data.made||[]).some(shot=>shot.vid===vid.id)) : null;
}

function wizardMotionControls(script=null) {
  if (script && !script.data.wizard_media?.previs) return "";
  const settings=script?wizardMotionSettings(script):W.previs_motion;
  const enabled=!!settings?.enabled, services=CAPS_LIST.previs||[];
  const editable=canvasCanEdit() && W.production?.status!=="running" && !W.production?.videoBatch &&
    (!script || wizardMotionGenerating!==script && !shotPairs().some(({vid})=>vid.job || prepping.has(vid.id)));
  const selected=wizardMotionService(settings);
  const available=settings?.provider && !selected
    ? `<option value="${esc(settings.provider)}" selected>${esc(OneShotI18n.t("原服务已不可用"))}</option>`:"";
  return OneShotI18n.html`<div class="wz-previs-motion">
    <label class="wz-media-check"><input type="checkbox" data-wz-previs-motion ${enabled?"checked":""} ${editable?"":"disabled"}> 视频沿用白模运镜</label>
    ${enabled && services.length ? OneShotI18n.html`<label>视频参考服务 <select data-wz-previs-motion-provider ${editable?"":"disabled"}>
      ${available}${services.map(service=>`<option value="${esc(service.id)}" ${selected?.id===service.id?"selected":""}>${esc(service.name)}</option>`).join("")}
    </select></label>` : ""}
    ${enabled && script ? OneShotI18n.html`<button type="button" class="ghost sm" data-wz-bind-motion ${editable?"":"disabled"}>准备并绑定白模运镜</button>` : ""}
    ${enabled ? `<p class="est">${esc(OneShotI18n.t(selected?"每镜先渲染白模视频，再通过所选服务生成正式画面。":WIZARD_PREVIS_UNAVAILABLE))}</p>` : ""}
  </div>`;
}

function wizardUpdateMotionSettings(script,changes) {
  const snapshot=script?.data.wizard_media?.previs;
  if (script && (!snapshot || wizardMotionGenerating===script || shotPairs().some(({vid})=>vid.job || prepping.has(vid.id)))) return;
  const previous=script?wizardMotionSettings(script):W.previs_motion;
  const settings={...previous,...changes};
  if (snapshot) {
    checkpoint();
    snapshot.motion=settings;
    const service=wizardMotionService(settings);
    for (const {vid} of shotPairs()) {
      const guide=previsInput(vid);
      if (guide?.edge.wizard_previs?.script===script.id && (!settings.enabled || vid.data.provider!==service?.id)) {
        rememberVideoVersion(vid);
        B.edges=B.edges.filter(edge=>edge!==guide.edge);
        wizardRestoreGuideProvider(vid,guide.edge.wizard_previs);
      }
      render(vid);
    }
    drawEdges();
  } else W.previs_motion=settings;
  wizSave();
  wizSig="";
  renderWiz();
}

function wizardRestoreGuideProvider(vid,binding) {
  if ((vid.data.provider??null)!==binding.provider) return;
  for (const key of ["provider","selected_model","quality_precheck","draft"]) {
    if (["string","boolean"].includes(typeof binding.previous?.[key])) vid.data[key]=binding.previous[key];
    else delete vid.data[key];
  }
}

function wireWizardMotionControls(body,script) {
  const checkbox=$("[data-wz-previs-motion]",body), select=$("[data-wz-previs-motion-provider]",body), button=$("[data-wz-bind-motion]",body);
  if (checkbox) checkbox.onchange=()=>wizardUpdateMotionSettings(script,{enabled:checkbox.checked});
  if (select) select.onchange=()=>wizardUpdateMotionSettings(script,{provider:select.value});
  if (button) button.onclick=()=>void wizardGenerateBoundVideos(script,shotPairs(),button,{prepareOnly:true});
}

function wizardMotionDuration(vid,service) {
  const model=service?.models?.find(item=>item.id===service.model);
  const choices=model?.durations?.filter(seconds=>seconds>=4 && seconds<=14);
  if (choices && !choices.length) throw new Error(OneShotI18n.t("所选模型没有适用于白模运镜的时长。"));
  const desired=Number(vid.data.duration)||5;
  return choices?.length?choices.reduce((best,seconds)=>Math.abs(seconds-desired)<Math.abs(best-desired)?seconds:best)
    :Math.round(Math.max(4,Math.min(14,desired)));
}

async function wizardRenderGuide(source,script,scene,span,ticks,{active,persist,wait}) {
  const cached=()=>source.versions.findLast(version=>pvGuideAvailable(version) &&
    (version.previs_output_ticks??Math.round(version.seconds*PV_FPS))===ticks && JSON.stringify(version.previs_span)===JSON.stringify(span) &&
    JSON.stringify(version.previs_recipe)===JSON.stringify(scene));
  if (source.job || prepping.has(source.id)) { if (!await wait(source)) return null; }
  if (!active()) return null;
  const prior=cached();
  if (prior) return prior;
  const board=B, bid=boardId;
  if (nodeLocked(source)) throw new Error(OneShotI18n.t("请先解锁白模节点"));
  prepping.add(source.id);
  try {
    await persist();
    if (!active()) return null;
    const result=await api("/api/previs/render",{board:bid,node:source.id,revision:B.rev,
      request_key:"wizard-previs-guide-v1",wizard_script:script.id,span,output_ticks:ticks});
    if (B!==board || node(source.id)!==source) return null;
    source.job={ids:result.ids,prompt:"",source:"previs",t0:Date.now(),st:{},history:{
      previs_recipe:structuredClone(scene),previs_span:span,previs_output_ticks:ticks,
      node_data:{...structuredClone(source.data),previs:structuredClone(scene),aspect:scene.aspect,duration:scene.duration},input_edges:[],
    }};
    save(); render(source); poll();
  } finally { prepping.delete(source.id); }
  if (!await wait(source)) return null;
  const rendered=cached();
  if (!rendered) throw new Error(canvasGenerationError(source)||OneShotI18n.t("白模动作参考渲染失败，可重试。"));
  return rendered;
}

function wizardAttachMotion(script,vid,source,version,service) {
  const current=previsInput(vid);
  const binding=current?.edge.wizard_previs;
  if (current?.version.ref===version.ref && binding?.script===script.id && vid.data.provider===service?.id &&
      vid.data.selected_model===service?.model) return;
  rememberVideoVersion(vid);
  const previous=binding?.script===script.id?binding.previous:{
    provider:vid.data.provider,selected_model:vid.data.selected_model,quality_precheck:vid.data.quality_precheck,draft:vid.data.draft,
  };
  setPrevisGuide(source,vid,version);
  previsInput(vid).edge.wizard_previs={script:script.id,provider:service?.id??null,previous};
  if (service) Object.assign(vid.data,{provider:service.id,selected_model:service.model});
  else { delete vid.data.provider; delete vid.data.selected_model; }
  vid.data.quality_precheck=false;
  delete vid.data.model_selection_ref;
  if (service && vid.data.draft && !canvasNodeModel(vid,service,true)?.draft) vid.data.draft=false;
  save();render(vid);drawEdges();
}

async function prepareWizardPrevisMotion(script,pairs,options={}) {
  const settings=wizardMotionSettings(script);
  if (!settings?.enabled || !pairs.length) return true;
  const board=B, wizard=W, snapshot=script.data.wizard_media.previs;
  const stamp=JSON.stringify([snapshot,script.data.aspect,script.data.shots]);
  const active=()=>B===board && W===wizard && node(script.id)===script && canvasCanEdit() &&
    JSON.stringify([script.data.wizard_media?.previs,script.data.aspect,script.data.shots])===stamp && (!options.active || options.active());
  const persist=options.persist??(async()=>{save();await flushSave();});
  const wait=options.wait??(async media=>{
    while (active() && node(media.id)===media && (media.job || prepping.has(media.id))) await sleep(250);
    return active() && node(media.id)===media;
  });
  const service=wizardMotionService(settings);
  if (!service && !options.prepareOnly) throw new Error(OneShotI18n.t(WIZARD_PREVIS_UNAVAILABLE));
  const source=node(snapshot.node);
  if (!pvUsableScene(source?.data.previs) || !pvUsableScene(snapshot.scene))
    throw new Error(OneShotI18n.t("分镜的白模快照已变更，请重新选用白模"));
  const scene={...snapshot.scene,aspect:PV_SIZE[script.data.aspect]?script.data.aspect:snapshot.scene.aspect};
  const boundaries=pvStoryboardBoundaries(scene);
  for (const {vid,index} of pairs) {
    if (!active() || node(vid.id)!==vid) return false;
    if (vid.job || prepping.has(vid.id)) continue;
    if (nodeLocked(vid)) throw new Error(OneShotI18n.t("节点「{name}」已锁定。",{name:vid.name}));
    const range=Math.min(index,boundaries.length-2), span=boundaries.slice(range,range+2);
    const ticks=wizardMotionDuration(vid,service)*PV_FPS;
    options.notice?.(OneShotI18n.t("正在准备镜头 {number} 的白模运镜",{number:index+1}));
    const result=await wizardRenderGuide(source,script,scene,span,ticks,{active,persist,wait});
    if (!result || !active()) return false;
    if (vid.job || prepping.has(vid.id) || nodeLocked(vid)) throw new Error(OneShotI18n.t("镜头状态已变化，请继续前重新检查"));
    wizardAttachMotion(script,vid,source,result,service);
    await persist();
  }
  options.notice?.("");
  return active();
}

let wizardMotionGenerating=null;

async function wizardGenerateBoundVideos(script,pairs,button,{batch=false,prepareOnly=false}={}) {
  if (wizardMotionGenerating===script || !script || !pairs.length) return;
  const board=B, wizard=W;
  const active=()=>board===B && wizard===W && wizScript()===script;
  wizardMotionGenerating=script;
  if (button) button.disabled=true;
  try {
    const notice=message=>{const tip=$(".wz5 .tip",$("#wiz"));if (message && tip) tip.textContent=message;};
    if (!await prepareWizardPrevisMotion(script,pairs,{active,notice,prepareOnly})) return;
    if (prepareOnly) return toast(OneShotI18n.t("已准备并绑定白模运镜"));
    for (const {vid} of pairs) setWizardVideoQuality(vid,batch?W.takes:1);
    save();
    if (batch) await batchVideos(script);
    else await generate(pairs[0].vid);
  } catch (error) {
    if (active()) toast(error.message,4500);
  } finally {
    if (wizardMotionGenerating===script) wizardMotionGenerating=null;
    if (active() && $("#wiz").classList.contains("on")) {wizSig="";renderWiz();}
  }
}
