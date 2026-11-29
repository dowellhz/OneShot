"use strict";

const wizardBatchProgress = new WeakMap();

const wizardProductionItemStates = {
  ready:"已完成", running:"生成中", queued:"排队中",
  submitting:"提交中…", waiting:"待提交", error:"未成功",
};

function wizardProductionItem(name, media, ready, {receipt, pending=false}={}) {
  const follow=frameFollowStatus(media);
  if (follow && follow!=="running") return {id:media.id,name,
    state:["blocked","failed"].includes(follow)?"error":"waiting",
    detail:OneShotI18n.t(frameFollowMessage(media)),thumb:"",percent:null};
  const jobs = media?.job?.ids.map(id=>media.job.st?.[id]).filter(Boolean) || [];
  const active = jobs.find(job=>job.state==="running");
  const queued = jobs.find(job=>job.state==="queued");
  const error = (media && canvasGenerationError(media)) || receipt?.error;
  let state = ready ? "ready" : "waiting";
  if (active) state = "running";
  else if (queued) state = "queued";
  else if (media?.job || prepping.has(media?.id) || (!ready && (pending || ["waiting","running"].includes(receipt?.state)))) state = "submitting";
  else if (!ready && error) state = "error";
  const phase = {encoding:"正在编码输入…",decoding:"正在解码输出…",compositing:"正在处理输出…",watermark:"正在处理输出…"}[active?.phase];
  const status = OneShotI18n.t(wizardProductionItemStates[state]);
  const detail = state==="error" ? error : phase ? OneShotI18n.t(phase) : media?.job ? jobText(media) : "";
  const thumb = state==="ready" && media?.type==="image" ? curV(media)?.url : "";
  const percent = !phase && active?.max > 1 && Number.isFinite(active.value) ? Math.max(0,Math.min(100,100*active.value/active.max)) : null;
  return {id:media?.id,name,state,detail:detail===status?"":detail,thumb,percent};
}

function wizardProductionProgress(run, script) {
  const {t}=OneShotI18n, stage=run.stage ?? W.step, pending=run.pending?.id;
  const item = (name,media,ready,receipt) => wizardProductionItem(name,media,ready,{receipt,pending:!!pending&&media?.id===pending});
  let items=[], label="";
  if (script && stage===2) {
    label="制作素材进度";
    items = (script.data.characters||[]).map(character=>{
      const media=castOf(character.name);
      const selection=curV(media)?.source==="upload" ? null : selectedWizardCharacterRef(script,character);
      return item(character.name,media,wizardCharacterReferenceReady(media,selection));
    });
    items.push(...(script.data.visual_assets||[]).map(asset=>{
      const media=wizardVisualAssetNode(script,asset);
      return item(asset.name,media,!!curV(media));
    }));
  } else if (script && stage===3) {
    label="分镜关键帧进度";
    const seen = new Set(), links=scriptShotLinks(script);
    for (const [index,shot] of (script.data.shots||[]).entries()) {
      const pair=links[index], phases=[["first","首帧"],...motionFramePhases(shot).map(phase=>[phase,phase==="middle"?"中帧":"尾帧"])];
      for (const [phase,caption] of phases) {
        const id=phase==="first"?pair?.img:pair?.motion_frames?.[phase];
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);
        const media=node(id);
        items.push(item(t("镜头 {number}",{number:index+1})+" · "+t(caption),media,storyboardFrameReady(media)));
      }
    }
  } else if (script && stage===4) {
    label="视频镜头进度";
    const links=scriptShotLinks(script), receipts=wizardBatchProgress.get(run);
    items=(script.data.shots||[]).map((_,index)=>{
      const media=node(links[index]?.vid);
      return item(t("镜头 {number}",{number:index+1}),media,storyboardVersionReady(media),receipts?.get(media?.id));
    });
  } else if (script && stage===5) {
    label="成片合成进度";
    const media=wizardFilm(script);
    items=[item(t("成片"),media,!!curV(media))];
  }
  if (pending && !items.some(entry=>entry.id===pending)) {
    const media=node(pending);
    if (media) items.unshift(item(media.name,media,false));
  }
  return {label,items,finished:items.filter(entry=>entry.state==="ready").length};
}

function wizardProductionProgressSignature() {
  const run=W.production;
  return JSON.stringify([run.status,run.stage,run.message,run.videoBatch?.started,run.videoBatch?.assembly,
    wizardProductionProgress(run,wizScript())]);
}

function wizardProductionProgressMarkup({label,items,finished}) {
  if (!items.length) return "";
  const {t}=OneShotI18n;
  return `<section class="wz-production-progress" aria-labelledby="wzProductionProgressTitle">
    <div class="wz-production-progress-heading"><label id="wzProductionProgressTitle" for="wzProductionProgress">${esc(t(label||"逐项进度"))}</label>
      <span>${esc(t("已完成 {ready}/{total}",{ready:finished,total:items.length}))}</span></div>
    <progress id="wzProductionProgress" value="${finished}" max="${items.length}"></progress>
    <ul class="wz-production-tasks" aria-labelledby="wzProductionProgressTitle">
      ${items.map(entry=>`<li class="wz-production-task" data-state="${entry.state}">
        <div class="wz-production-item">
          ${entry.thumb?`<img src="${esc(entry.thumb)}" alt="" loading="lazy">`:""}
          <b>${esc(entry.name)}</b><span class="wz-production-state">${esc(t(wizardProductionItemStates[entry.state]))}</span>
        </div>
        ${entry.detail?`<p class="wz-production-detail">${esc(t(entry.detail))}</p>`:""}
        ${entry.percent!==null?`<progress value="${entry.percent}" max="100" aria-label="${esc(entry.name)}"></progress>`:""}
      </li>`).join("")}
    </ul>
  </section>`;
}
