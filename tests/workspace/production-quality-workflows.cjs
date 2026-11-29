"use strict";

module.exports = async function productionQualityWorkflows({equal,evaluate,ready,englishSmoke}) {
  const result = await evaluate(`(async () => {
    const before=snap(), saved={W,api,generate};
    let serverDraft=null, submitted=null, reviews=0;
    const pinned="output:h3studio/stage-retake-first.mp4", previous="output:h3studio/stage-retake-previous.mp4";
    try {
      const shot={duration:5,scene:"Lawn",shot_size:"Medium",camera:"Locked",keyframe:"Hold the ball",
        action:["The ball falls to the ground"],dialogue:[],characters:[]};
      const script=addNode("script",0,0,{style:"Realism",shots:[shot,{...shot,scene:"Garden"}]});
      expandScript(script);
      const links=scriptShotLinks(script);
      for (const [index,pair] of links.entries()) {
        const image=node(pair.img), video=node(pair.vid);
        image.versions=[{ref:"input:h3studio/frame-"+index+".png",url:"/media?ref=frame"}];
        image.cur=0;
        video.versions=[{ref:index?"output:h3studio/stage-second.mp4":previous,url:"/media?ref=base",seconds:5}];
        video.cur=0;
      }
      const first=node(links[0].vid), second=node(links[1].vid);
      W=B.wiz={step:4,script:script.id,takes:1,quality:"std",production:{status:"running",stage:4,checkShots:true}};
      api=async(path,body,method)=>{
        if (path===projectFilmPath(boardId) && method==="PUT") {
          serverDraft={revision:body.revision+1,draft:vtClone(body.draft)};
          return serverDraft;
        }
        if (path===projectFilmPath(boardId) && method==="GET") return vtClone(serverDraft);
        if (path!=="/api/wizard/shot-review") return saved.api(path,body,method);
        reviews++;
        const bad=body.ref===previous;
        return {ref:body.ref,status:bad?"needs_work":"passed",repair:bad?"Show contact with the grass.":"",
          speech:{matches:true,differences:[]},visual:{checks:{action:bad?"fail":"pass"},
            details:{action:{observation:"The ball stays in the air",at:2.5}}}};
      };
      generate=async(video,options)=>{
        submitted={id:video.id,...options};
        video.versions.push({ref:pinned,url:"/media?ref=retake",seconds:5});
        video.cur=1;
      };
      $("#wiz").classList.add("on");
      const ctx={active:()=>true,persist:async()=>{}};
      const blocked=await reviewWizardProductionShots(W.production,ctx);
      const reviewText=$("[data-shot-qc] [role=status]").textContent.trim();
      const evidence=$("[data-shot-qc] li").textContent;
      const reviewedBefore=reviews;
      $("[data-shot-qc] [data-retake]").click();
      await Promise.resolve();
      const cleared=await reviewWizardProductionShots(W.production,ctx);
      const outdated=first.versions[0].shot_review.status;
      const comparison=!!$("[data-shot-qc] details video");
      openStoryFilm(script);
      const clip=FILM.spec.clips[0];
      clip.ref=previous; clip.in=.25; clip.out=4.75;
      clip.captions=[{start:.5,end:1,text:"Opening"}];
      await saveProjectFilm();
      await putWizardShotInFilm(shotPairs()[0],curV(first));
      const adopted=[clipRef(),FILM.spec.clips[1].ref,FILM.spec.clips[0].captions[0].text];
      function clipRef() { const c=FILM.spec.clips[0]; return [c.ref,c.in,c.out]; }
      stepFilmTrackHistory(FILM,true);
      const undone=clipRef();
      closeFilm();
      resumeFilmDraft();
      const browserRevision=FILM.projectRevision;
      closeFilm();
      serverDraft.previous=vtClone(serverDraft.draft);
      serverDraft.draft.spec.clips[0].volume=.2;
      serverDraft.revision++;
      await openProjectFilm();
      $("#fmTrackSwitch").click();
      const newVolume=FILM.spec.clips[0].volume;
      stepFilmTrackHistory(FILM,true);
      return {blocked,cleared,reviewedBefore,reviews,reviewText,evidence,outdated,comparison,
        retakesOnlyFirst:submitted.id===first.id&&second.versions.length===1,repair:submitted.shotRepair,
        adopted,undone,browserRevision,savedRevision:FILM.projectRevision,newVolume,undoVolume:FILM.spec.clips[0].volume};
    } finally {
      if(FILM) closeFilm();
      closeWizard(); ({W,api,generate}=saved); restore(before);
    }
  })()`);
  equal(result,{
    blocked:false,cleared:true,reviewedBefore:2,reviews:3,
    reviewText:englishSmoke?"Review found a problem":"质检发现问题",
    evidence:(englishSmoke?"Action and props":"动作与道具")+" · 2.50 s · The ball stays in the air",
    outdated:"needs_work",comparison:true,retakesOnlyFirst:true,repair:"Show contact with the grass.",
    adopted:[["output:h3studio/stage-retake-first.mp4",.25,4.75],"output:h3studio/stage-second.mp4","Opening"],
    undone:["output:h3studio/stage-retake-previous.mp4",.25,4.75],browserRevision:1,savedRevision:2,newVolume:.2,undoVolume:1,
  });
  await ready("!FILM","the review and editing workflows released the editor");
  console.log("Production quality passed: per-version checks, single shot retake, trim-preserving adoption, project sync and undo.");
};
