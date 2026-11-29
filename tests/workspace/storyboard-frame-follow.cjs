"use strict";

module.exports = async function storyboardFrameFollow({assert,equal,evaluate,jobs,ready,w,englishSmoke}) {
  const before=evaluate("snap()"), fetch=w.fetch, calls=[], cancelled=[];
  evaluate("const followWizardState={state:W,board:B.wiz,open:$('#wiz').classList.contains('on')}");
  const output=label=>{
    const ref="output:h3studio/"+label+".png";
    return {ref,url:"/media?ref="+encodeURIComponent(ref),meta:{width:768,height:512}};
  };
  const done=label=>({state:"done",outputs:[output(label)]});
  w.fetch=async(url,options)=>{
    if (url==="/api/cancel") {
      for (const id of JSON.parse(options.body).ids) {
        cancelled.push(id);
        jobs.set(id,done("late-"+id));
      }
    }
    if (url==="/api/generate") {
      const request=JSON.parse(options.body), id="follow-new-"+calls.length;
      jobs.set(id,{state:"running"});
      calls.push({id,request,key:options.headers["X-OneShot-Submission"]});
      return {ok:true,text:async()=>JSON.stringify({ids:[id]})};
    }
    return fetch(url,options);
  };
  try {
    ["middle","tail","pinned"].forEach(label=>jobs.set("follow-old-"+label,{state:"queued"}));
    evaluate(`
      const followFrames=["first","middle","tail","pinned"].map((name,index)=>{
        const frame=addNode("image",index*500,0,{prompt:name},{name});
        const ref="output:h3studio/follow-old-"+name+".png";
        frame.versions=[{ref,url:"/media?ref="+ref,w:768,h:512}];
        frame.cur=0;
        if (index) frame.job={ids:["follow-old-"+name],prompt:name,st:{}};
        return frame;
      });
      const [followFirst,followMiddle,followTail,followPinned]=followFrames;
      followFirst.versions.unshift({...curV(followFirst),ref:"output:h3studio/follow-original-first.png"});
      followFirst.cur=1;
      const followScript=addNode("script",0,-300,{made:[
        {img:followFirst.id,motion_frames:{middle:followMiddle.id,end:followTail.id}},
        {img:followFirst.id,motion_frames:{end:followPinned.id}}
      ]});
      B.edges.push(
        {from:followFirst.id,to:followMiddle.id,prompt_slot:1,image_use:"camera"},
        {from:followMiddle.id,to:followTail.id,prompt_slot:1,image_use:"camera"},
        {from:followFirst.id,to:followPinned.id,prompt_slot:1,image_use:"camera",ref:curV(followFirst).ref}
      );
    `);
    await evaluate("generate(followFirst)");
    equal(cancelled,["follow-old-middle","follow-old-tail"],"cancel queued or running descendants immediately");
    equal(calls.length,1);
    assert.match(evaluate("wizardProductionItem('tail',followTail,false).detail"),
      englishSmoke?/upstream keyframe/:/等待上游关键帧/);
    await ready("!followMiddle.job&&!followTail.job","stale receipts are dropped",350);
    equal(evaluate("[followMiddle.versions.length,followTail.versions.length]"),[1,1]);
    await evaluate("generate(followTail)");
    equal(calls.length,1,"manual submission cannot use the old frame during the retake");
    jobs.set(calls[0].id,{state:"error",error:"upstream failed"});
    await ready("!followFirst.job&&frameFollowStatus(followTail)==='blocked'","upstream failure leaves the chain paused",350);
    evaluate("followFirst.cur=0");
    assert.equal(evaluate("frameFollowStatus(followMiddle)"),"blocked","switching to an existing version cannot resume the chain");
    evaluate("followFirst.cur=1");
    equal(calls.length,1);
    await evaluate("generate(followFirst)");
    jobs.set(calls[1].id,done("new-first"));
    await ready("followMiddle.job?.ids[0]==='follow-new-2'","middle resumes automatically",400);
    assert.equal(calls[2].request.images[0].ref,output("new-first").ref);
    assert.ok(calls[2].key,"continuation uses an idempotent request");
    equal(calls.length,3,"tail still waits for the middle");
    jobs.set(calls[2].id,done("new-middle"));
    await ready("followTail.job?.ids[0]==='follow-new-3'","tail follows the new middle",400);
    assert.equal(calls[3].request.images[0].ref,output("new-middle").ref);
    jobs.set(calls[3].id,done("new-tail"));
    await ready("storyboardFrameReady(followTail)","the updated chain becomes ready",350);
    assert.ok(evaluate("followPinned.job&&!followPinned.frame_follow"),"pinned reference is independent");

    evaluate(`
      const [freshFirst,freshMiddle,freshTail]=["first","middle","tail"].map(name=>addNode("image",0,0,{prompt:"New "+name},{name}));
      followFrames.push(freshFirst,freshMiddle,freshTail);
      const freshVideo=addNode("video",0,0);
      const freshShot={id:"fresh-shot",action:[],dialogue:[],duration:5,keyframe:"New first",motion_frames:{middle:"New middle",end:"New tail"}};
      const freshScript=addNode("script",0,0,{shots:[freshShot],aspect:"16:9",made:[
        {shot_id:freshShot.id,img:freshFirst.id,vid:freshVideo.id,motion_frames:{middle:freshMiddle.id,end:freshTail.id}}
      ]});
      B.edges.push({from:freshFirst.id,to:freshMiddle.id,prompt_slot:1,image_use:"camera"},
        {from:freshMiddle.id,to:freshTail.id,prompt_slot:1,image_use:"camera"});
      W=B.wiz={step:3,script:freshScript.id};
      $("#wiz").classList.add("on");
      renderWiz();
    `);
    await evaluate("generate(freshFirst)");
    assert.ok(evaluate('!$("[data-redo="+freshTail.id+"]").disabled'),"a downstream card can be queued while upstream runs");
    evaluate('$("[data-redo="+freshTail.id+"]").click()');
    const tailKey=evaluate("freshTail.frame_follow.key");
    evaluate(`
      renderWiz();
      $("[data-fix="+freshTail.id+"]").value="Edited while waiting";
      $("[data-redo="+freshTail.id+"]").click();
      renderWiz();
      $("[data-redo="+freshTail.id+"]").click();
    `);
    equal(evaluate("[frameFollowStatus(freshMiddle),frameFollowStatus(freshTail),freshTail.frame_follow.key]"),
      ["waiting","waiting",tailKey],"clicking the tail queues the missing middle once and keeps the same place on repeated clicks");
    equal(calls.length,5,"only the upstream frame reaches the generation service");
    jobs.set(calls[4].id,done("initial-first"));
    await ready("freshMiddle.job?.ids[0]==='follow-new-5'","initial middle queues behind the first frame",400);
    assert.equal(calls[5].request.images[0].ref,output("initial-first").ref);
    jobs.set(calls[5].id,done("initial-middle"));
    await ready("freshTail.job?.ids[0]==='follow-new-6'","initial tail queues behind the middle",400);
    assert.equal(calls[6].request.images[0].ref,output("initial-middle").ref);
    assert.equal(calls[6].request.prompt,"New tail。调整：Edited while waiting");
    jobs.set(calls[6].id,done("initial-tail"));
    await ready("storyboardFrameReady(freshTail)","the new chain completes in order",350);
    jobs.set("follow-old-video",{state:"running"});
    evaluate(`
      freshVideo.data.prompt="Render the updated shot";
      freshVideo.job={ids:["follow-old-video"],prompt:"Old shot",st:{}};
      B.edges.push({from:freshFirst.id,to:freshVideo.id,role:"first"},
        {from:freshMiddle.id,to:freshVideo.id,role:"keyframe",time:2},
        {from:freshTail.id,to:freshVideo.id,role:"last"});
    `);
    await evaluate("generate(freshMiddle)");
    assert.ok(cancelled.includes("follow-old-video"),"redrawing a middle frame cancels the dependent running video");
    assert.match(evaluate('$(".gen .pct",els.get(freshVideo.id)).textContent'),
      englishSmoke?/upstream keyframe/:/等待上游关键帧/);
    await evaluate("generate(freshVideo)");
    equal(calls.length,8,"even an explicit video request waits while its frame is running");
    jobs.set(calls[7].id,done("video-middle"));
    await ready("freshTail.job?.ids[0]==='follow-new-8'","updated tail is generated before video",400);
    equal(calls.length,9,"video waits for all dependent image frames");
    jobs.set(calls[8].id,done("video-tail"));
    await ready("freshVideo.job?.ids[0]==='follow-new-9'","video resumes after the tail",400);
    equal(calls[9].request.images.map(image=>image.ref),
      [output("initial-first").ref,output("video-middle").ref,output("video-tail").ref],"video uses the retained first frame and updated middle and tail");
    jobs.set(calls[9].id,done("updated-video"));
    await ready("storyboardVersionReady(freshVideo)","video becomes ready when regenerated",350);
    evaluate(`
      queueStoryboardFrame(freshTail,[frameFollowInput(freshMiddle)]);
      freshTail.job={ids:["follow-agent-edit"],agent_call:"assistant-edit",st:{}};
    `);
    await evaluate("cancelOutdatedFrame(freshTail)");
    assert.ok(!cancelled.includes("follow-agent-edit"),"a canvas follower does not cancel an assistant-owned job");
    assert.ok(!evaluate("freshTail.job.follow_discard"),"the assistant still owns the result");
    assert.equal(evaluate("frameFollowStatus(freshTail)"),"running","the live assistant job takes precedence over the waiting marker");
    await evaluate("freshTail.frame_follow.wait_for_save=true;cancelOutdatedFrame(freshTail)");
    assert.ok(evaluate("freshTail.job.follow_discard"),"a blockout replacement marks the assistant's stale result for discard");
    assert.ok(!cancelled.includes("follow-agent-edit"),"discarding a stale result leaves assistant job ownership intact");
    console.log("Storyboard following passed: ordered frame and video queues, stale result discard and pinned inputs.");
  } finally {
    w.fetch=fetch;
    evaluate("followFrames.forEach(n=>{n.job=null});restore("+JSON.stringify(before)+
      ");W=followWizardState.state;B.wiz=followWizardState.board;$('#wiz').classList.toggle('on',followWizardState.open)");
  }
};
