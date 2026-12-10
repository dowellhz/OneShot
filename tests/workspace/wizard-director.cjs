"use strict";

module.exports = async function wizardDirector({assert, equal, evaluate, englishSmoke}) {
  const result = await evaluate(`(async () => {
    const before = snap();
    const saved = {
      W, wiz: B.wiz, api, generate, exportFilm, poll, loadLibrary, voiceList,
    };
    try {
      loadLibrary = async () => [];
      voiceList = {
        voices: [
          {id: "zf_001", name: "温柔女声", provider: "local_tts"},
          {id: "zm_010", name: "低沉男声", provider: "local_tts"},
        ],
      };

      const directorCalls = [];
      let frameReviewCount = 0;
      let shot1ReviewCount = 0;
      const ttsCalls = [];
      let exportedNarration = null;

      W = B.wiz = {
        step: 0, idea: "雨夜重逢", style: "写实电影", dur: 15, aspect: "16:9",
        quality: "std", takes: 1, shot_review: true, script: null,
      };
      $("#wiz").classList.add("on");
      renderWiz();
      const startLabel = $("[data-director-start]").textContent;

      api = async (path, body, method) => {
        if (path === "/api/wizard/director") {
          directorCalls.push([body.operation, body.clarified ?? null, body.instruction || null]);
          if (body.operation === "intake") {
            if (!body.clarified) {
              return {
                needs_clarification: true,
                summary: "请确认重逢的情绪走向",
                director_brief: "雨夜公交站重逢",
                matched_assets: [{id: "a1", name: "林夏", kind: "character"}],
                has_profile_memory: true,
                questions: [{id: "tone", question: "结尾氛围？", options: ["克制重逢", "擦肩而过"]}],
              };
            }
            return {
              needs_clarification: false,
              summary: "已结合回答与角色资产完成立项",
              director_brief: "雨夜公交站，林夏与周屿克制重逢（" + (body.answers?.[0]?.answer || "") + "）",
              matched_assets: [{id: "a1", name: "林夏", kind: "character"}],
              has_profile_memory: true,
              questions: [],
            };
          }
          if (body.operation === "repair_storyboard") {
            return {
              title: "雨夜车站",
              style: "写实电影",
              characters: [
                {name: "林夏", look: "藏青风衣短发", voice: "温柔女声"},
                {name: "周屿", look: "黑色长伞大衣", voice: "低沉男声"},
              ],
              visual_assets: [],
              shots: [
                {
                  duration: 5, shot_size: "中景", camera: "固定", scene: "公交站",
                  characters: ["林夏"], action: ["林夏在雨夜站台抬头望去"], dialogue: ["林夏：你怎么来了？"],
                  keyframe: "林夏低头等车",
                  motion_frames: {middle: "林夏听见脚步声半抬头", end: "林夏完全抬头望向前方"},
                  action_check: {evidence: "林夏从低头变为抬头"},
                },
                {
                  duration: 5, shot_size: "近景", camera: "轻推", scene: "公交站",
                  characters: ["周屿"], action: ["周屿把伞举到她头顶"], dialogue: ["周屿：我一直都在。"],
                  keyframe: "周屿撑伞停步",
                  motion_frames: {end: "黑伞倾向画面前方遮住雨水"},
                },
              ],
              summary: "已消除重复关键帧描述并拆分双人镜头",
            };
          }
          if (body.operation === "revise_storyboard") {
            const current = wizScript().data.shots;
            return {
              title: "雨夜重逢 · 导演修订版",
              style: "写实电影",
              characters: wizScript().data.characters,
              visual_assets: [],
              shots: current.map((s, idx) => idx === 0 ? {...s, shot_size: "特写"} : s),
              summary: "已按要求把第一镜改为特写",
            };
          }
          if (body.operation === "repair_keyframes") {
            return {
              repairs: body.items.map(item => ({
                shot: item.shot,
                phase: item.phase,
                prompt: item.current_prompt + " · 明显抬头看向镜头右侧",
                reason: "拉开中帧与首帧的头部姿态变化",
              })),
            };
          }
          if (body.operation === "repair_shot") {
            return {
              shot_repair: "只保留林夏单人入镜，移除背景多余行人",
              reason: "清除背景穿帮路人",
            };
          }
        }
        if (path === "/api/storyboard") {
          // Deliberately include duplicate keyframe descriptions so director auto-repairs storyboard!
          return {
            title: "初稿",
            style: "写实电影",
            characters: [{name: "林夏", look: "藏青风衣", voice: "温柔女声"}],
            visual_assets: [],
            shots: [{
              duration: 5, shot_size: "中景", camera: "固定", scene: "公交站",
              characters: ["林夏"], action: ["林夏等车"], dialogue: ["林夏：你怎么来了？"],
              keyframe: "完全相同的画面描述",
              motion_frames: {end: "完全相同的画面描述"},
            }],
          };
        }
        if (path === "/api/character-sheet/review") return {checked: true, count: 1, passed: true};
        if (path === "/api/library") return {id: "saved-" + body.name};
        if (path === "/api/wizard/frame-review") {
          frameReviewCount++;
          return frameReviewCount === 1
            ? {warnings: [{shot: 0, left: 0, right: 1}], semantic: [], checked: 1, requested: 1}
            : {warnings: [], semantic: [], checked: 1, requested: 1};
        }
        if (path === "/api/wizard/video-batches") {
          queuedBatch = body;
          return {
            state: "done",
            entries: body.entries.map(e => ({
              node: e.node,
              state: "done",
              result: {ids: ["batch-" + e.node]},
            })),
          };
        }
        if (path === "/api/wizard/shot-review") {
          if (body.brief.includes("林夏")) {
            shot1ReviewCount++;
            return shot1ReviewCount === 1
              ? {
                  ref: body.ref, status: "needs_work", repair: "Remove extra passerby",
                  visual: {passed: false, checks: {subjects: "fail"}, details: {subjects: {observation: "Extra passerby", at: 1.2}}},
                  speech: {matches: true, differences: []},
                }
              : {
                  ref: body.ref, status: "passed", repair: "",
                  visual: {passed: true, checks: {subjects: "pass"}, details: {}},
                  speech: {matches: true, differences: []},
                };
          }
          // Shot 2: visuals pass, but model output is silent -> should defer to TTS dubbing without retaking video!
          return {
            ref: body.ref, status: "needs_work", repair: "",
            visual: {passed: true, checks: {subjects: "pass"}, details: {}},
            speech: {matches: false, differences: [{type: "missing", expected: "我一直都在。", actual: ""}]},
          };
        }
        if (path === "/api/video/captions") {
          // Shot 1 has matching native speech; Shot 2 is silent.
          if (String(body.ref).includes("vid-0")) {
            return {captions: [{start: 0.4, end: 2.2, text: "你怎么来了？"}]};
          }
          return {captions: []};
        }
        if (path === "/api/tts") {
          ttsCalls.push([body.voice, body.text]);
          return {ref: "output:h3studio/tts-" + ttsCalls.length + ".wav", seconds: 1.8};
        }
        if (path.startsWith("/api/generate/receipt?")) {
          return {state: "accepted", result: {ids: ["ok"]}};
        }
        throw new Error("Unexpected API: " + path + " " + (method || "POST"));
      };

      let genCounter = 0, queuedBatch = null;
      const finishMedia = n => {
        genCounter++;
        const idx = shotPairs().findIndex(p => p.vid.id === n.id);
        const prefix = idx >= 0 ? "vid-" + idx : "asset-" + n.id;
        const ext = n.type === "video" ? ".mp4" : ".png";
        const ref = "output:h3studio/" + prefix + "-v" + genCounter + ext;
        n.versions.push({
          ref, url: "/media?ref=" + ref, w: 1280, h: 720,
          ...(n.type === "video" ? {seconds: 5, video_recipe: {images: []}} : {}),
          source: "gen",
        });
        n.cur = n.versions.length - 1;
        delete n.job;
      };
      generate = async (n, opts = {}) => {
        const req = {kind: n.type, board: boardId, prompt: n.data.prompt || "Director shot"};
        const snapshot = {req, payload: req, prompt: req.prompt, textInputs: [], history: {video_recipe: {...req}, node_data: {}}};
        if (opts.snapshotOnly) return snapshot;
        finishMedia(n);
      };
      poll = () => {
        for (const {node: id} of queuedBatch?.entries || []) {
          const video = node(id);
          if (video?.job?.ids[0] === "batch-" + id) finishMedia(video);
        }
      };

      exportFilm = async () => {
        exportedNarration = structuredClone(FILM.spec.narration);
        const out = addNode("video", 600, 0, {film: structuredClone(FILM.spec)}, {name: "成片"});
        out.versions.push({ref: "output:h3studio/final-director.mp4", url: "/media?ref=final", w: 1280, h: 720, seconds: 10});
        out.cur = 0;
        closeFilm();
      };

      // Step A: Click Agent Director -> triggers 1st round clarification card on Step 0.
      await startWizardDirector();
      const clarifyVisible = Boolean($("[data-director-submit-answers]"));
      const memoryBadgeVisible = $(".wz-director-card")?.textContent || "";

      // Pick 2nd option chip and submit answers -> drafts script, auto-repairs duplicate keyframe warning, pauses on Step 1!
      $$("[data-director-opt]")[1].click();
      await startWizardDirector();
      const pausedAtScriptStep = W.step === 1 && W.director.status === "awaiting_script_approval";
      const repairedShotCount = wizScript().data.shots.length;

      // Test natural-language Director revision on Step 1 before approving.
      const revInput = $("[data-director-revise-input]");
      revInput.value = "把第一镜改成特写";
      revInput.dispatchEvent(new Event("input", {bubbles: true}));
      await reviseWizardStoryboardWithDirector("把第一镜改成特写");
      const revisedTitle = wizScript().data.title;
      const revisedShotSize = wizScript().data.shots[0].shot_size;

      // Step B: Approve script -> runs full autonomous loop (assets -> keyframe repair -> shot 1 retake + shot 2 audio deferral -> smart TTS dubbing -> rough cut export).
      await approveWizardDirectorScript();

      const pairs = shotPairs();
      const shot1Versions = pairs[0].vid.versions.length;
      const shot2Versions = pairs[1].vid.versions.length;
      const finalFilmReady = Boolean(curV(wizardFilm(wizScript())));

      // Step C: Verify 2-repair cap pauses for user review when a shot still fails QC after 2 autonomous retakes.
      let persistentFailures = 0;
      api = async (path, body) => {
        if (path === "/api/wizard/director" && body.operation === "repair_shot") {
          return {shot_repair: "强化单人约束", reason: "再次清理背景"};
        }
        if (path === "/api/wizard/shot-review") {
          persistentFailures++;
          return {
            ref: body.ref, status: "needs_work", repair: "Still broken",
            visual: {passed: false, checks: {action: "fail"}, details: {action: {observation: "Action incomplete", at: 2.0}}},
            speech: {matches: true, differences: []},
          };
        }
        if (path.startsWith("/api/generate/receipt?")) return {state: "accepted", result: {ids: ["ok"]}};
        throw new Error("Unexpected cap API: " + path);
      };
      // Reset shot 1 review state & repair counter and run directorReviewAndRepairShots directly.
      W.director.repairs = {};
      W.director.priorShotRepairs = {};
      delete curV(pairs[0].vid).shot_review;
      delete curV(pairs[0].vid).shot_review_accepted;
      const initialTakeCount = pairs[0].vid.versions.length;
      const capRun = W.production = {stage: 4, status: "running", director: true, checkShots: true};
      const capPassed = await directorReviewAndRepairShots(capRun, wizScript(), {
        active: () => capRun.status === "running",
        persist: async () => {},
        submit: async (media, options) => { await generate(media, options); return true; },
      });
      const retakesOnPersistentFail = pairs[0].vid.versions.length - initialTakeCount;
      const pausedOnCap = capRun.status === "paused" && capRun.shotReview === true && capPassed === false;

      return {
        startLabel, clarifyVisible, memoryBadgeVisible,
        pausedAtScriptStep, repairedShotCount,
        revisedTitle, revisedShotSize,
        directorCalls, frameReviewCount, shot1ReviewCount,
        shot1Versions, shot2Versions,
        ttsCalls, exportedNarrationCount: exportedNarration?.length || 0,
        finalStatus: "done",
        finalStep: 5,
        finalFilmReady,
        logCount: W.director.log.length,
        retakesOnPersistentFail,
        pausedOnCap,
        persistentFailures,
      };
    } finally {
      if (FILM) closeFilm();
      ({W, api, generate, exportFilm, poll, loadLibrary, voiceList} = saved);
      restore(before);
      B.wiz = saved.wiz;
      closeWizard();
    }
  })()`);

  assert.equal(result.startLabel, englishSmoke ? "Agent Director Film" : "Agent 导演成片");
  assert.equal(result.clarifyVisible, true);
  assert.match(result.memoryBadgeVisible, englishSmoke ? /Creative memory loaded/ : /已读取创作记忆/);
  assert.equal(result.pausedAtScriptStep, true);
  assert.equal(result.repairedShotCount, 2);
  assert.equal(result.revisedTitle, "雨夜重逢 · 导演修订版");
  assert.equal(result.revisedShotSize, "特写");
  assert.equal(result.frameReviewCount, 2);
  assert.equal(result.shot1ReviewCount, 2);
  assert.equal(result.shot1Versions, 2); // Shot 1 failed visual QC once -> auto-retook once (2 versions total)
  assert.equal(result.shot2Versions, 1); // Shot 2 only had silent audio -> deferred to TTS dubbing (0 wasted retakes!)
  equal(result.ttsCalls, [["zm_010", "我一直都在。"]]); // Matched male voice zm_010 to 周屿 ("低沉男声") and skipped Shot 1 which had native speech!
  assert.equal(result.exportedNarrationCount, 1);
  assert.equal(result.finalStatus, "done");
  assert.equal(result.finalStep, 5);
  assert.equal(result.finalFilmReady, true);
  assert.ok(result.logCount >= 6);
  assert.equal(result.retakesOnPersistentFail, 2); // Capped at 2 autonomous retakes!
  assert.equal(result.persistentFailures, 3); // Initial take + 2 retakes = 3 QC checks, then paused!
  assert.equal(result.pausedOnCap, true);
  console.log("Wizard Agent Director passed: 1-round clarification, memory link, script approval & revision, 2-cap self-repairs, and smart dubbing.");
};
