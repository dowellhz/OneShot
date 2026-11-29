"use strict";

async function cancelCanvasJobs(ids) {
  const result = await api("/api/cancel",{ids});
  const notices = (result?.notices || []).map(text=>OneShotI18n.t(text));
  if (notices.length) toast(notices.join("\n"));
}
async function cancel(n) {
  if (n.job) try { await cancelCanvasJobs(n.job.ids); } catch(error) { toast(error.message); }
}
function renderJob(n) {
  const el = els.get(n.id); if (!el || n.type === "text") return;
  const g = $(".gen", el);
  if (!n.job?.agent_call && n.frame_follow?.status==="waiting") { g.classList.add("on"); $(".pct",g).textContent=OneShotI18n.t(frameFollowMessage(n)); $(".s",g).textContent=""; $(".bar i",g).style.width="0"; return; }
  if (!n.job) { g.classList.toggle("on", toolBusy.has(n.id)); return; }
  g.classList.add("on");
  const sts = n.job.ids.map(i => n.job.st?.[i]).filter(Boolean);
  const run = sts.find(s => s.state === "running"), q = sts.find(s => s.state === "queued"), done = sts.filter(s => s.state === "done").length;
  const tr = OneShotI18n.t;
  let pct = "", msg = tr("提交中…"), frac = 0;
  if (run) {
    if (run.max > 1 && run.value != null) { frac = run.value / run.max; pct = Math.round(frac * 100) + "%"; msg = n.data.film ? tr("合成成片中") : run.value >= run.max ? tr("解码合成中") : tr("生成中 · 第 {step}/{total} 步", {step:run.value,total:run.max}); }
    else { pct = "…"; msg = tr("加载模型 / 处理输入"); }
    if (run.phase && EW_PHASES[run.phase] && run.phase !== "sampling") { pct = "…"; msg = tr(EW_PHASES[run.phase])+"…"; }
  } else if (q) { pct = tr("排队"); msg = q.prep ? tr("已进入队列 · 正在把提示词翻译成英文") : q.ahead > 0 ? tr(q.ahead === 1 ? "前面还有 1 个任务" : "前面还有 {count} 个任务",{count:q.ahead}) : tr("即将开始"); }
  const review=(run||q)?.meta?.quality_review;
  if (review) {
    msg = videoQualityProgress(review,run||q);
    if (Number.isInteger((run||q).engine_queue)) pct = tr("排队");
  }
  const eta = review ? 0 : Math.max(0, ...sts.filter(s => s.state !== "done").map(s => s.eta || 0));
  if (eta && (run || q)) msg += " · " + tr(run ? "还要约 {duration}" : "约 {duration} 后完成", {duration:fmtT(eta)});
  if (n.job.ids.length > 1) msg += ` · ${done}/${n.job.ids.length}`;
  $(".pct", g).textContent = pct; $(".bar i", g).style.width = Math.max(3, frac * 100) + "%";
  $(".s", g).textContent = msg + " · " + Math.round((Date.now() - n.job.t0) / 1000) + "s";
}
function placeCanvasBatch(n, versions, batch) {
  const branch = batch?.layout==="branch";
  if (!branch && (versions.length<2 || !["spread","fold"].includes(batch?.layout))) return false;
  checkpoint();
  const inGroup=(B.groups || []).some(g=>g.nodes.includes(n.id));
  const reuseSource=!branch && !n.versions.length && !(batch.layout==="fold" && inGroup);
  const created=[];
  if(reuseSource) {
    n.versions.push(versions[0]);
    n.cur=0;
    restoreVersionGenerationModel(n.data,versions[0],n.type);
    delete n.data.model_selection_ref;
    created.push(n.id);
  }
  const base=ctCanvasRects([n])[0];
  const data={...(branch && versions[0].node_data || batch.data),count:1};
  delete data.asset;
  delete data.character_draft;
  let x=base.x+base.w+95;
  const incoming=versions[0].input_edges || batch.edges;
  for(let i=reuseSource?1:0;i<versions.length;i++) {
    const id=newCanvasNodeId();
    const version=versions[i];
    const resultData = structuredClone(data);
    restoreVersionGenerationModel(resultData,version,n.type);
    delete resultData.model_selection_ref;
    const recordedImages = branch ? new Map((version.generation_record?.inputs || [])
      .filter(input=>input.node_id && input.ref && node(input.node_id)?.type==="image")
      .map(input=>[input.node_id,input.ref])) : new Map();
    const inputEdges=incoming.filter(edge=>node(edge.from) && edge.from!==id)
      .map(edge=>({...edge,to:id,...(recordedImages.has(edge.from)?{ref:recordedImages.get(edge.from)}:{})}));
    if(n.type==="video" || version.input_edges) {
      version.input_edges=structuredClone(inputEdges);
      version.node_data=structuredClone(resultData);
      if(version.video_recipe)version.video_recipe={...version.video_recipe,count:1};
    }
    const result={id,type:n.type,name:branch && versions.length===1?`${n.name} · 新结果`:`${n.name} · 结果 ${i+1}`,data:resultData,versions:[version],cur:0,job:null};
    const dimensions=size(result);
    Object.assign(result,freeSpot(x,base.y,n.type,dimensions));
    B.nodes.push(result); B.edges.push(...inputEdges); build(result);
    created.push(id);
    x=result.x+dimensions.w+95;
  }
  if(batch.layout==="fold") {
    const group=ctNewGroup(n.name.slice(0,53)+" · 批量结果",created), first=node(created[0]);
    ctSetFold(group,true,{recordUndo:false,anchor:{x:first.x-20,y:first.y-64}});
  }
  if (branch && sel.size===1 && sel.has(n.id)) selectOnly(created[0]);
  toast(branch?"结果已放入新节点":batch.layout==="fold"?`已收起 ${created.length} 个生成结果`:`已在画布展开 ${created.length} 个生成结果`);
  return true;
}
let polling = false;

async function poll() {
  if (polling) return; polling = true;
  try {
    for (;;) {
      const bid=boardId;
      const act = B.nodes.filter(n => n.job).map(n=>({n,job:n.job})); if (!act.length) break;
      const ids = [...new Set(act.flatMap(({job})=>job.ids))], st = Object.create(null);
      try {
        for (let i=0;i<ids.length;i+=200) {
          const query = new URLSearchParams({board:bid,ids:ids.slice(i,i+200).join(",")});
          const response = await fetch("/api/jobs?"+query);
          if (!response.ok) throw new Error("Job status unavailable");
          Object.assign(st,await response.json());
        }
      } catch { await sleep(3000); continue; }
      for (const {n,job:polledJob} of act) {
        if(boardId!==bid || n.job!==polledJob || node(n.id)!==n) continue;
        n.job.st = st;
        const sts = n.job.ids.map(i => st[i]).filter(Boolean);
        if (!(sts.length === n.job.ids.length && sts.every(s => s.state === "done" || s.state === "error"))) { renderJob(n); continue; }
        if (n.job.agent_call) { await acReconcileCanvasJob(n,sts); continue; }
        if (n.job.follow_discard && !finishFrameFollowJob(n,n.job,false)) continue;
        const errs = sts.filter(s => s.state === "error").map(s => OneShotI18n.t(s.error));
        const actualSource = n.job.source || (n.data.film ? "film" : "gen");
        const finalizing=!!n.job.history?.draft_final;
        const restoreVersion = finalizing || !!n.job.history?.film_recipe?.timeline;
        const job=n.job;
        const versions=[];
        for (const s of sts.filter(s => s.state === "done")) for (const o of s.outputs || []) {
          const m = o.meta || {};
          const receipt = n.job.generation_record;
          const generation = receipt && {generation_record:{...receipt, service:s.meta?.provider || receipt.service,
            mode:s.meta?.mode || receipt.mode,
            effective_prompt:s.meta?.full_prompt || s.meta?.prompt || receipt.effective_prompt,
            ...(s.meta?.quality_review ? {quality_review:s.meta.quality_review} : {}),
            settings:{...receipt.settings,...(s.meta?.provider_id ? {provider:s.meta.provider_id} : {}),
              ...(s.meta?.model ? {provider_model:s.meta.model} : {}),
              ...(s.meta?.resolution ? {resolution:s.meta.resolution} : {})}}};
          versions.push({ ref: o.ref, url: o.url, prompt: n.job.prompt, seed: s.meta?.seed, w: m.width || s.meta?.width, h: m.height || s.meta?.height, seconds: m.duration, source: actualSource, memory_used: n.job.memory_used||[], mode: s.meta?.mode_name, ...(o.extra || {}), ...(n.job.history || {}), ...generation, ...(job.group_run_id?{group_run_id:job.group_run_id}:{}) });
        }
        const batch=n.job.batch;
        n.job = null;
        finishFrameFollowJob(n,job,!!versions.length);
        if (finalizing) delete n.draft_finalize_attempt;
        if (versions.length && !placeCanvasBatch(n,versions,batch)) {
          n.versions.push(...versions);
          if(restoreVersion)switchVersion(n,n.versions.length-1,{recordUndo:false});
          else n.cur=n.versions.length-1;
          if (curV(n)?.generation_record) {
            restoreVersionGenerationModel(n.data,curV(n),n.type);
            delete n.data.model_selection_ref;
          }
        }
        groupRunJobFinished(n,job,versions,errs);
        if (n.type==="audio" && canvasCanEdit()) {
          versions.forEach(version=>addGeneratedAudioSubtitle(n,version));
          if (versions.some(version=>version.audio_recipe?.subtitles && !version.audio_transcript)) toast("配音已保存，服务未返回字幕时间码");
        }
        save(); render(n); refreshDownstream(n); drawEdges();
        if (actualSource === "previs") pvFinished(n,errs.join("\n"));
        if (sel.has(n.id)) showPanel();
        showErr(n, errs.length ? "生成失败：" + errs.join("\n") : "");
        if (!errs.length) loadAssets();
      }
      await sleep(1200);
    }
  } finally { polling = false; }
}
