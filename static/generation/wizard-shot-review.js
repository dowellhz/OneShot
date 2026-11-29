"use strict";

const reviewingWizardShots = new WeakSet();

function wizardShotReviewInput(pair) {
  const version = curV(pair.vid), shot = wizScript()?.data.shots[pair.index];
  if (!version?.ref || !shot) return null;
  const recipe = version.video_recipe;
  const data = [shot.scene,shot.shot_size,shot.camera,
    (shot.characters || []).length ? "画面角色："+shot.characters.join("、") : "",
    ...(shot.action || []),shot.action_check?.evidence];
  const brief = data.filter(Boolean).join("\n").slice(0,9000);
  const frames = (recipe?.images || []).filter(image=>image.role==="frame" && image.ref)
    .slice(0,8).map(({ref,time})=>({ref,time:time || 0}));
  return {ref:version.ref,brief:brief || "Check continuity throughout this shot.",
    dialogue:(shot.dialogue || []).slice(0,12),frames};
}

function currentWizardShotReview(pair) {
  const input = wizardShotReviewInput(pair), review = curV(pair.vid)?.shot_review;
  return input && review?.signature===JSON.stringify(input) ? review : null;
}

async function reviewWizardShot(pair, active=()=>true) {
  const version = curV(pair.vid), input = wizardShotReviewInput(pair);
  if (!input || !canvasCanEdit() || pair.vid.job || reviewingWizardShots.has(version)) return null;
  const signature = JSON.stringify(input), board = B, wizard = W;
  reviewingWizardShots.add(version);
  try {
    const result = await api("/api/wizard/shot-review",{...input,english:OneShotI18n.locale==="en"});
    if (!active() || B!==board || W!==wizard || node(pair.vid.id)!==pair.vid || curV(pair.vid)!==version ||
        signature!==JSON.stringify(wizardShotReviewInput(pair))) return null;
    if (result.ref!==input.ref || !["passed","needs_work","unclear"].includes(result.status))
      throw new Error(OneShotI18n.t("无法读取镜头质检结果"));
    version.shot_review = {...result,signature};
    wizSave();
    return version.shot_review;
  } finally {
    reviewingWizardShots.delete(version);
  }
}

async function reviewWizardProductionShots(run, {active,persist}) {
  const t = OneShotI18n.t;
  for (const pair of shotPairs()) {
    if (!active()) return false;
    const version = curV(pair.vid);
    if (!version || version.shot_review_accepted===JSON.stringify(wizardShotReviewInput(pair)) || currentWizardShotReview(pair)) continue;
    wizardProductionStatus(run,"running",t("正在核对第 {number} 镜",{number:pair.index+1}));
    await reviewWizardShot(pair,active);
    await persist();
  }
  if (!active()) return false;
  if (shotPairs().some(pair => {
    const input = wizardShotReviewInput(pair);
    return curV(pair.vid)?.shot_review_accepted!==JSON.stringify(input) && currentWizardShotReview(pair)?.status!=="passed";
  })) {
    run.shotReview = true;
    run.showEditor = true;
    wizardProductionStatus(run,"paused",t("有镜头需要确认。可以只重拍这一镜，或确认采用当前版本。"));
    await persist();
    return false;
  }
  delete run.shotReview;
  return true;
}

const wizardShotReviewLabels = {
  subjects:"人物与数量",action:"动作与道具",order:"动作顺序",camera:"机位与运镜",visual:"场景细节",
  passed:"质检符合",needs_work:"质检发现问题",unclear:"质检待确认",
  unexpected:"额外对白",missing:"缺少对白",different:"对白有差异",
};

function wizardShotReviewCard(pair) {
  const version=curV(pair.vid);
  if (!version?.ref) return "";
  const t = OneShotI18n.t, report=currentWizardShotReview(pair);
  const accepted = version.shot_review_accepted===JSON.stringify(wizardShotReviewInput(pair));
  const earlier=pair.vid.versions[pair.vid.cur-1];
  const time = at => Number.isFinite(at) ?
    ` · <button class="ghost sm" type="button" data-review-time="${at}">${at.toFixed(2)} s</button>` : "";
  const visual=Object.entries(report?.visual?.checks || {}).filter(([,status])=>status!=="pass").map(([key])=>{
    const detail=report.visual.details?.[key];
    return `<li>${esc(t(wizardShotReviewLabels[key]))}${time(detail?.at)} · ${esc(detail?.observation || "")}</li>`;
  });
  const speech=(report?.speech?.differences || []).slice(0,5).map(item=>
    `<li>${esc(t(wizardShotReviewLabels[item.type]))}${time(item.start)} · ${esc([item.expected,item.actual].filter(Boolean).join(" / "))}</li>`);
  return OneShotI18n.html`<div class="wz-shot-review" data-shot-qc="${esc(pair.vid.id)}">
    <p role="status">${esc(t(accepted?"已确认采用":wizardShotReviewLabels[report?.status] || "镜头尚未质检"))}</p>
    ${visual.length || speech.length ? `<ul>${[...visual,...speech].join("")}</ul>` : ""}
    ${report && (!report.visual || !report.speech) ? `<p>${esc(t("部分检查不可用，请人工核对画面与对白。"))}</p>` : ""}
    <button class="ghost sm" type="button" data-check ${pair.vid.job||reviewingWizardShots.has(version)?"disabled":""}>质检这一镜</button>
    ${report && report.status!=="passed" ? OneShotI18n.html`<label>本次重拍说明<textarea data-retake-note maxlength="900">${esc(report.repair || "")}</textarea></label>
      <button class="ghost sm" type="button" data-retake ${pair.vid.job?"disabled":""}>只重拍这一镜</button>` : ""}
    ${earlier?.ref ? OneShotI18n.html`<details><summary>与前一版本比较</summary><div class="wz-shot-compare">
      <figure><figcaption>前一版本</figcaption><video src="${remakeMedia(earlier.ref)}" controls playsinline preload="none"></video></figure>
      <figure><figcaption>当前版本</figcaption><video src="${remakeMedia(version.ref)}" controls playsinline preload="none"></video></figure>
    </div></details>` : ""}
    ${report || W.production?.shotReview ? OneShotI18n.html`<button class="ghost sm" type="button" data-accept ${accepted?"disabled":""}>确认采用当前版本</button>` : ""}
    <button class="ghost sm" type="button" data-cut>送这一镜到剪辑台</button></div>`;
}

function wireWizardShotReview(body) {
  const t=OneShotI18n.t;
  for (const box of $$("[data-shot-qc]",body)) {
    const pair=shotPairs().find(item=>item.vid.id===box.dataset.shotQc), version=curV(pair?.vid);
    if (!pair || !version) continue;
    const valid=()=>canvasCanEdit() && curV(node(pair.vid.id))===version;
    const refresh=()=> { if ($("#wiz").classList.contains("on")) renderWiz(); };
    $("[data-check]",box).onclick=async event=>{
      if (!valid()) return;
      event.currentTarget.disabled=true;
      try { await reviewWizardShot(pair); }
      catch (error) { if (valid()) toast(t(error.message)); }
      refresh();
    };
    for (const stamp of $$("[data-review-time]",box)) stamp.onclick=()=>{
      const video=$(".pic video",box.closest(".bc"));
      if (video) video.currentTime=Number(stamp.dataset.reviewTime);
    };
    const accept=$("[data-accept]",box);
    if (accept) accept.onclick=()=>{
      if (!valid()) return;
      checkpoint();
      version.shot_review_accepted=JSON.stringify(wizardShotReviewInput(pair));
      wizSave(); refresh();
    };
    const retake=$("[data-retake]",box);
    if (retake) retake.onclick=async()=>{
      if (!valid() || pair.vid.job || nodeLocked(pair.vid)) return;
      retake.disabled=true;
      await generate(pair.vid,{batchLayout:"tabs",shotRepair:$("[data-retake-note]",box).value.trim()});
      refresh();
    };
    $("[data-cut]",box).onclick=()=> { if (valid()) void putWizardShotInFilm(pair,version); };
  }
  const next=$("[data-resume-shot-review]",body);
  if (next) next.onclick=()=>void continueWizardProduction();
}

async function putWizardShotInFilm(pair, version) {
  const script=wizScript(), id=boardId, vid=pair.vid, t=OneShotI18n.t;
  const valid=()=>id===boardId && script===wizScript() && node(vid.id)===vid && curV(vid)===version && canvasCanEdit();
  let F=FILM;
  if (!F) {
    try {
      const result=await api(projectFilmPath(id),null,"GET");
      if (!valid() || FILM) return;
      const draft=result.draft;
      if (draft?.spec.clips.some(clip=>clip.node===vid.id)) {
        F=showFilm(draft.spec,node(draft.node),filmDraftPrefix()+"project",draft.target,null,
          {...draft,projectRevision:result.revision});
      } else {
        const final=wizardFilm(script);
        if (final?.data.film?.clips.some(clip=>clip.node===vid.id)) F=openFilm(final);
        else if (openStoryFilm(script)) F=FILM;
      }
    } catch (error) {
      if (valid()) toast(t(error.message));
      return;
    }
  }
  if (!valid() || !F || F!==FILM || F.busy) return;
  const clips=F.spec.clips.filter(clip=>clip.node===vid.id);
  if (!clips.length) return toast(t("当前剪辑草稿没有这一镜"));
  try {
    const updates=clips.map(clip=>{
      const {shorter,...fields}=filmVersionReplacement(clip,version,vid);
      if (shorter>1e-6) throw new Error(t("新版本太短，无法保留当前剪辑点"));
      return {...clip,...fields,src_len:undefined};
    });
    let i=0;
    const next=F.spec.clips.map(clip=>clips.includes(clip)?updates[i++]:clip);
    const index=F.spec.clips.indexOf(clips[0]);
    if (clips.some(clip=>clip.ref!==version.ref)) recordFilmTrackList(F,"clips",next,clipStart(index));
    closeWizard();
    selectClip(index);
    if (!F.tracks?.open) $("#fmTrackSwitch").click();
    toast(t("已在剪辑台采用这一镜"));
  } catch (error) { toast(t(error.message)); }
}
