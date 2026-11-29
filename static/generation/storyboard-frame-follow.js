"use strict";

const frameFollowCancels = new WeakSet();

function followsVideoKeyframe(edge) {
  const target=node(edge.to);
  if (target?.type!=="video" || target.data.film || target.data.previs || node(edge.from)?.type!=="image") return false;
  if (edge.role && edge.role!=="auto") return ["first","last","keyframe"].includes(edge.role);
  return !hasMediaReferences(target) && target.data.mode!=="reference";
}

function storyboardFrameEdges(board) {
  const targets = new Set(board.nodes.filter(n=>n.type==="script").flatMap(n=>
    (n.data.made||[]).flatMap(pair=>Object.values(pair.motion_frames||{}))));
  return board.edges.filter(edge=>!edge.ref && (edge.prompt_slot===1 && targets.has(edge.to) || followsVideoKeyframe(edge)));
}

function frameFollowInput(source) {
  return {node:source.id,ref:curV(source)?.ref??null,prior_refs:source.versions.map(version=>version.ref)};
}

function queueStoryboardFrame(n,inputs) {
  n.frame_follow={inputs,status:"waiting",key:filmExportKey()};
  const step=groupRun?.active && groupRun.steps.find(step=>step.id===n.id);
  if (step) step.follow_retake=true;
  renderJob(n);
}

function queueBehindStoryboardInputs(n,edges,seen=new Set()) {
  if (!["image","video"].includes(n.type) || nodeLocked(n) || seen.has(n.id)) return false;
  seen.add(n.id);
  const parents=edges.filter(edge=>edge.to===n.id).map(edge=>node(edge.from)).filter(Boolean);
  const pending=parents.filter(source=>source.job || prepping.has(source.id) || source.frame_follow ||
    queueBehindStoryboardInputs(source,edges,new Set(seen)));
  if (!pending.length) return false;
  queueStoryboardFrame(n,pending.map(frameFollowInput));
  return true;
}

function frameFollowStatus(n, seen=new Set()) {
  const follow=n?.frame_follow;
  if (!follow) return "";
  if (n.job?.agent_call) return "running";
  if (follow.status==="failed" || seen.has(n.id)) return "failed";
  seen.add(n.id);
  const inputs=follow.inputs.filter(input=>B.edges.some(edge=>
    edge.from===input.node && edge.to===n.id && !edge.ref && (n.type==="video"?followsVideoKeyframe(edge):edge.prompt_slot===1)));
  for (const {node:id,ref,prior_refs} of inputs) {
    const source=node(id);
    if (!source) return "failed";
    if (source.job || prepping.has(id)) return "waiting";
    const upstream=frameFollowStatus(source,new Set(seen));
    if (upstream) return upstream==="failed" || upstream==="blocked" ? "blocked" : "waiting";
    if (source.type==="image" && !storyboardFrameReady(source)) return "blocked";
    const selected=curV(source)?.ref;
    if (!selected || selected===ref || prior_refs?.includes(selected)) return "blocked";
  }
  return follow.status==="running" && (n.job || prepping.has(n.id)) ? "running" : "ready";
}

function frameFollowMessage(n) {
  const status=frameFollowStatus(n);
  return status==="blocked" ? "等待上游关键帧重试" : status==="failed" ? "下游任务续跑失败，请重试" : "等待上游关键帧";
}

function requestedStoryboardVideo(n) {
  return n.job || prepping.has(n.id) || n.frame_follow || curV(n)?.source==="gen" ||
    groupRun?.active && groupRun.steps.some(step=>step.id===n.id) ||
    B.wiz?.production?.videoBatch?.entries?.some(entry=>entry.node===n.id);
}

async function cancelOutdatedFrame(n) {
  const job=n.job;
  if (!job || frameFollowCancels.has(job) || job.follow_cancel_sent) return;
  const follow=n.frame_follow;
  if (job.agent_call && !follow?.wait_for_save) return;
  job.follow_discard=true;
  if (job.agent_call) return;
  if (follow?.wait_for_save && !AC.base.get(boardId)?.nodes?.some(
    stored=>stored.id===n.id && stored.frame_follow?.key===follow.key)) return;
  frameFollowCancels.add(job);
  try {
    await api("/api/cancel",{ids:job.ids});
    job.follow_cancel_sent=true;
  } catch { /* Retry after connectivity returns. */ }
  finally { frameFollowCancels.delete(job); }
}

function activeStoryboardDependencies(edges) {
  const production = B.wiz?.production;
  const pendingBatch = new Set((production?.status==="running" ? production.videoBatch?.entries || [] : [])
    .filter(entry=>!entry.attached).map(entry=>entry.node));
  const active = new Set(B.nodes.filter(n=>n.job || prepping.has(n.id) || n.frame_follow || pendingBatch.has(n.id) ||
    groupRun?.active && groupRun.steps.some(step=>step.id===n.id && ["waiting","running"].includes(step.status)))
    .map(n=>n.id));
  for (const id of active) for (const edge of edges) if (edge.to===id) active.add(edge.from);
  return active;
}

function pauseStoryboardFollowers(source, groupId, {activeOnly=false,waitForSave=false}={}) {
  const edges=storyboardFrameEdges(B);
  const active=activeOnly ? activeStoryboardDependencies(edges) : null;
  const visited=new Set([source.id]), queue=[source];
  for (const current of queue) {
    for (const edge of edges) {
      if (edge.from!==current.id || edge.to===source.id) continue;
      if (active && !active.has(edge.to)) continue;
      const target=node(edge.to);
      if (!target || nodeLocked(target)) continue;
      if (groupId && groupRun?.id===groupId && !target.job && !prepping.has(target.id) &&
          groupRun.steps.some(step=>step.id===target.id && step.status==="waiting")) continue;
      if (target.type==="video" && !requestedStoryboardVideo(target)) continue;
      const inputs=(target.frame_follow?.inputs||[]).filter(input=>input.node!==current.id);
      inputs.push(frameFollowInput(current));
      queueStoryboardFrame(target,inputs);
      if (waitForSave) target.frame_follow.wait_for_save=true;
      if (!visited.has(target.id)) { visited.add(target.id); queue.push(target); }
      void cancelOutdatedFrame(target);
    }
  }
  if (queue.length>1) save();
}

function prepareFrameFollow(n,{branch,grid,snapshotOnly,automated,groupRunId}) {
  if (branch || grid || snapshotOnly) return;
  if (n.frame_follow) n.frame_follow.status="running";
  if (!automated && n.type==="image" && curV(n)) pauseStoryboardFollowers(n,groupRunId);
}

function frameFollowMaySubmit(n, options) {
  if (!["image","video"].includes(n.type) || options.snapshotOnly || options.branch || options.grid) return true;
  if (!n.frame_follow) {
    if (options.automated || !queueBehindStoryboardInputs(n,storyboardFrameEdges(B))) return true;
    void cancelOutdatedFrame(n);
  }
  let status=frameFollowStatus(n);
  if (status==="ready" && !n.job && !prepping.has(n.id)) return true;
  if (status==="running" || n.frame_follow.status==="running" && (n.job || prepping.has(n.id))) return true;
  if (status==="failed" && !n.job && !prepping.has(n.id)) {
    const follow=n.frame_follow;
    follow.status="waiting";
    status=frameFollowStatus(n);
    if (status==="ready") return true;
    if (status==="failed") follow.status="failed";
  }
  if (!options.automated) {
    save();
    toast(status==="blocked" || status==="failed" ? frameFollowMessage(n) : "已排队，等待上游关键帧");
  }
  return false;
}

function finishFrameFollowJob(n,job,success) {
  if (job.follow_discard) {
    n.job=null;
    save(); render(n);
    return false;
  }
  if (n.frame_follow?.status==="running") {
    if (success) delete n.frame_follow;
    else n.frame_follow.status="failed";
  }
  return true;
}

async function resumeStoryboardFollower(n,board) {
  const follow=n.frame_follow;
  const submission={key:follow.key,prepare:async()=>{
    save();
    await flushSave();
    return B===board && n.frame_follow===follow && !AC.pending.has(boardId) &&
      boardSaveRetry.hidden && savePending?.id!==boardId;
  }};
  await generate(n,{frameFollowAuto:true,submission,batchLayout:"tabs",
    groupRunId:groupRun?.active && groupRun.inFlight.has(n.id)?groupRun.id:undefined});
  if (B===board && node(n.id)===n && n.frame_follow===follow && !n.job && !prepping.has(n.id)) {
    follow.status="failed";
    save();
  }
}

function finishFrameFollowSubmission(n,alternate) {
  if (alternate || n.job || n.frame_follow?.status!=="running") return;
  n.frame_follow.status="failed";
  save();
}

function frameFollowerWorking(n) {
  return ["waiting","ready","running"].includes(frameFollowStatus(n)) && !nodeLocked(n);
}

setInterval(()=>{
  if (!B || !canvasCanEdit()) return;
  let edges;
  for (const n of B.nodes) {
    if (n.job?.agent_call) continue;
    if (!n.frame_follow && n.type==="video" && n.job &&
        queueBehindStoryboardInputs(n,edges??=storyboardFrameEdges(B))) {
      void cancelOutdatedFrame(n);
      save();
    }
    if (!n.frame_follow) continue;
    if (n.job && n.frame_follow.status==="waiting") void cancelOutdatedFrame(n);
    else if (!n.job && !prepping.has(n.id) && !nodeLocked(n) && frameFollowStatus(n)==="ready")
      void resumeStoryboardFollower(n,B);
  }
},600);
