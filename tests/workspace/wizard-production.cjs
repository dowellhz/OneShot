"use strict";

module.exports = async function wizardProduction({assert, equal, evaluate, englishSmoke}) {
  const result = await evaluate(`(async () => {
    const saved = {W,wiz:B.wiz,api,generate,exportFilm,poll,pvFramePng,ewUpload}, before = snap();
    const submitted = [], openingRef = "input:h3studio/production-opening.png";
    try {
      const source = addNode("image",0,0);
      source.versions = [{ref:openingRef,url:"/media?ref="+encodeURIComponent(openingRef),w:1280,h:720}];
      source.cur = 0;
      const blocking = addNode("video",0,0,{previs:pvInitialScene()},{name:"Deck blocking"});
      const blockingRef = "input:h3studio/production-guide.png";
      pvFramePng = async () => "guide";
      ewUpload = async () => ({ref:blockingRef});
      W = B.wiz = {step:0,idea:"",style:"写实电影",dur:15,aspect:"16:9",quality:"std",takes:1,shot_review:false,
        media:[{kind:"image",use:"first",node:source.id,ref:openingRef}],previs_enabled:true,previs_node:blocking.id};
      $("#wiz").classList.add("on");
      renderWiz();
      const labels = [$("[data-go=script]").textContent,$("[data-go=produce]").textContent];
      const same = ["A sailor raises the flag","Wind catches it"];
      const shot = (action, keyframe) => ({action,keyframe,characters:[],dialogue:[],duration:5,scene:"Deck",camera:"Static",shot_size:"Wide"});
      let planned = 0, reload = false, savedKey, pinnedRequest, recoveredPrompt, missingImage, queuedBatch;
      const batchSubmissions = [];
      const retries = [], resend = ${englishSmoke};
      const accepted = {ids:["accepted-before-reload"],video_model:{provider:"local_h3"}};
      api = async (path, body, method, headers) => {
        if (path.startsWith("/api/generate/receipt?")) {
          const key = new URLSearchParams(path.split("?")[1]).get("key");
          if (key !== savedKey) throw new Error("Wrong submission ID");
          if (!reload) throw new Error("Connection lost after sending the request");
          return resend ? {state:"missing"} : {state:"accepted",result:accepted};
        }
        if (path === "/api/generate") {
          retries.push(headers["X-OneShot-Submission"] === savedKey && JSON.stringify(body) === pinnedRequest);
          return accepted;
        }
        if (path === "/api/wizard/video-batches") {
          batchSubmissions.push(JSON.stringify(body));
          if (!queuedBatch) {
            queuedBatch = body;
            throw new Error("Batch response lost after registration");
          }
          queuedBatch = body;
          const timeline = newSpec([]);
          timeline.story_script = body.script;
          timeline.clips = body.assembly.map(({node:id})=>({node:id,ref:"output:h3studio/production-"+id+".mp4",kind:"video"}));
          return {state:"done",entries:body.entries.map(({node})=>({node,state:"done",result:{ids:["batch-"+node]}})),
            film:{state:"done",job_id:"background-film",timeline}};
        }
        if (path !== "/api/wizard/screenplay") throw new Error(path);
        planned++;
        if (!body.story || body.refs[0]?.ref !== openingRef) throw new Error("Opening image not sent to planning");
        return {state:"done",result:{title:"A Flag",style:"Realism",characters:[],shots:[shot(same,"Flag still folded"),shot(same,"Flag above the deck")]}};
      };
      const finish = n => {
        n.versions.push({ref:"output:h3studio/production-"+n.id+(n.type==="video"?".mp4":".png"),
          w:1280,h:720,seconds:5,url:"/media?ref=production"});
        n.cur = n.versions.length - 1;
        delete n.job;
      };
      generate = async (n, {submission,snapshotOnly}) => {
        const req = {kind:n.type,board:boardId,prompt:"Frozen shot prompt"};
        const snapshot = {req,payload:req,prompt:req.prompt,textInputs:[],history:{video_recipe:{...req},node_data:{}}};
        if (snapshotOnly) return snapshot;
        submitted.push(n.id);
        if (n.type === "image" && n === shotPairs().at(-1)?.img) {
          if (curV(n)?.ref!==blockingRef || storyboardFrameReady(n)) throw new Error("Blocking draft must precede production image generation");
          missingImage = n;
          savedKey = submission.key;
          pinnedRequest = JSON.stringify(req);
          await submission.prepare(snapshot);
          return;
        }
        finish(n);
      };
      poll = () => {
        if (missingImage?.job?.ids[0] === accepted.ids[0]) {
          recoveredPrompt = missingImage.job.history.video_recipe.prompt;
          finish(missingImage);
        }
        for (const {node:id} of queuedBatch?.entries || []) {
          const video = node(id);
          if (video.job?.ids[0] === "batch-"+id) finish(video);
        }
        const film = wizardFilm(wizScript());
        if (film?.job?.ids[0] === "background-film") finish(film);
      };
      exportFilm = async () => {
        throw new Error("The browser must not export the server-rendered film again");
      };
      await startWizardProduction();
      const firstPause = W.production.status, submissionsBeforeReview = submitted.length;
      if (firstPause !== "paused") throw new Error(W.production.message || firstPause);
      const card = $(".wz-production-card");
      const panel = [card.querySelector("h2").textContent,card.querySelector("footer button[data-production-resume]").textContent.trim(),
        card.querySelector("header [role=status]").textContent.length > 0];
      $("[data-production-review]").click();
      const warned = $("[data-i='1'] [role=status]").textContent;
      const actions = $("[data-i='1'] [data-f=action]");
      actions.value = "The sailor lowers the flag";
      actions.dispatchEvent(new Event("input"));
      const warningCleared = !$("[data-i='1'] [role=status]");
      await continueWizardProduction();
      const unclear = W.production.status;
      const picturesAfterFirstRun = shotPairs().map(({img})=>[img.id,curV(img)?.ref]);
      const videoIds = shotPairs().map(({vid})=>vid.id);
      W = B.wiz = structuredClone(B.wiz);
      W.production.status = "running";
      reload = true;
      await resumeWizardProduction();
      const savedBatch = W.production.status === "error" && W.production.videoBatch?.id;
      W = B.wiz = structuredClone(B.wiz);
      await continueWizardProduction();
      const rows = wizardProductionProgress({stage:4},wizScript());
      const assets = wizardProductionProgress({stage:2},wizScript());
      const demo = {id:"demo",job:{ids:["id"],st:{id:{state:"running",max:10,value:4}}}};
      const live = wizardProductionItem("Red straw",demo,false);
      const progress = [OneShotI18n.t(rows.label),rows.finished,rows.items.map(item=>item.state),assets.items.length,live.state,live.percent];
      const film = wizardFilm(wizScript());
      return {labels,panel,progress,firstPause,submissionsBeforeReview,warned,warningCleared,unclear,planned,final:W.production.status,submitted,recoveredPrompt,retries,
        opening:picturesAfterFirstRun[0][1],images:picturesAfterFirstRun.map(([id])=>id),videoIds,
        film:film?.data.film.clips.map(clip=>clip.node),queued:queuedBatch?.entries.map(item=>item.node),
        sameBatch:!!savedBatch && batchSubmissions.length === 2 && batchSubmissions[0] === batchSubmissions[1]};
    } finally {
      if (FILM) closeFilm();
      ({W,api,generate,exportFilm,poll,pvFramePng,ewUpload} = saved);
      restore(before);
      B.wiz = saved.wiz;
      closeWizard();
    }
  })()`);
  equal(result.labels, englishSmoke ? ["Review the storyboard first","Generate a rough cut"] : ["先看分镜","直接生成初稿"]);
  equal(result.panel, englishSmoke ? ["Generate an editable rough cut","Continue production",true] : ["生成可编辑初稿","继续制作",true]);
  equal(result.progress,[englishSmoke?"Video shot progress":"视频镜头进度",2,["ready","ready"],0,"running",40]);
  equal([result.firstPause,result.submissionsBeforeReview,result.unclear,result.planned,result.final],["paused",0,"error",1,"done"]);
  assert.match(result.warned, englishSmoke ? /repeats the same actions/ : /同一组动作/);
  assert.equal(result.warningCleared,true);
  equal(result.opening,"input:h3studio/production-opening.png");
  equal(result.submitted,[result.images[1]]);
  equal(result.queued,[...result.videoIds]);
  assert.equal(result.sameBatch,true);
  equal(result.film,[...result.videoIds]);
  equal([result.recoveredPrompt,result.retries],["Frozen shot prompt",englishSmoke ? [true] : []]);
  const note = evaluate(`(() => {
    const plan = seconds => ({data:{shots:seconds.map(duration=>({duration}))}});
    const text = (script,target) => { const box=document.createElement("div"); box.innerHTML=wizardDurationNote(script,target); return box.textContent; };
    return {over:text(plan([8,8,8]),15), close:text(plan([5,8,5]),15), unset:text(plan([8,8,8]),0)};
  })()`);
  assert.equal(note.over, englishSmoke
    ? "The plan runs about 24 seconds, 9 seconds longer than the 15-second target. Each shot takes 5, 8, 10, or 14 seconds to fit its action and lines. Merge shots or cut actions to shorten it."
    : "计划约 24 秒，比目标 15 秒长 9 秒。每个镜头按动作和台词取 5、8、10 或 14 秒，可合并镜头或删减动作来缩短。",
    "a plan well over the target length says why");
  equal([note.close,note.unset],["",""], "a plan near the target or without one shows no note");
  console.log("Rough cut passed: review, pinned upload, server receipt or same-ID retry, editable final, and length note.");
};
