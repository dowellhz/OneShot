"use strict";

function applyDirectorStoryboardUpdate(script, result) {
  checkpoint();
  ensureScriptShotIds(script);
  const previousIds = (script.data.shots || []).map(shot => shot.id);
  Object.assign(script.data, {
    title: result.title || script.data.title,
    style: result.style || script.data.style,
    characters: result.characters || script.data.characters,
    visual_assets: result.visual_assets || script.data.visual_assets || [],
    shots: result.shots.map((shot, idx) => ({...shot, id: shot.id || previousIds[idx] || newCanvasNodeId()})),
  });
  if (!scriptShotLinks(script).some(Boolean)) syncWizardOpeningShot(script);
  save();
  render(script);
}

async function repairWizardStoryboardWithDirector(script, {active = () => true} = {}) {
  if (!wizardDirectorActive() || !script?.data.shots?.length) return;
  const repairs = (W.director.repairs ||= {});
  while (active() && (repairs.storyboard || 0) < WIZARD_DIRECTOR_MAX_REPAIRS) {
    const warnings = wizardStoryboardWarnings(script);
    if (!warnings.size) return;
    const attempt = (repairs.storyboard || 0) + 1;
    repairs.storyboard = attempt;
    wizSave();
    const issues = [...warnings].map(([idx, messages]) => ({shot: idx + 1, messages}));
    try {
      const result = await api("/api/wizard/director", {
        operation: "repair_storyboard",
        board: boardId,
        story: W.director.brief || W.idea || "",
        title: script.data.title || "",
        style: script.data.style || W.style || "",
        target_seconds: W.dur,
        characters: script.data.characters || [],
        visual_assets: script.data.visual_assets || [],
        shots: script.data.shots,
        issues,
        english: OneShotI18n.locale === "en",
      });
      if (!active() || !result?.shots?.length) return;
      applyDirectorStoryboardUpdate(script, result);
      wizardDirectorLog(OneShotI18n.t("剧本自检修复（第 {attempt}/{max} 次）：{summary}", {
        attempt, max: WIZARD_DIRECTOR_MAX_REPAIRS, summary: result.summary,
      }));
    } catch {
      return;
    }
  }
}

async function reviseWizardStoryboardWithDirector(instruction) {
  const wizard = W, board = B, bid = boardId, script = wizScript();
  if (!wizard || !wizardDirectorActive() || !script?.data.shots?.length || activeDirectorRequests.has(wizard)) return;
  const current = () => W === wizard && B === board && boardId === bid && wizScript() === script && canvasCanEdit();
  activeDirectorRequests.add(wizard);
  if ($("#wiz")?.classList.contains("on")) renderWiz();
  try {
    const result = await api("/api/wizard/director", {
      operation: "revise_storyboard",
      board: bid,
      story: wizard.director.brief || wizard.idea || "",
      title: script.data.title || "",
      style: script.data.style || wizard.style || "",
      target_seconds: wizard.dur,
      characters: script.data.characters || [],
      visual_assets: script.data.visual_assets || [],
      shots: script.data.shots,
      instruction,
      english: OneShotI18n.locale === "en",
    });
    if (!current() || !result?.shots?.length) return;
    if (!scriptShotLinks(script).some(Boolean)) script.data.made = [];
    applyDirectorStoryboardUpdate(script, result);
    delete wizard.director.reviseDraft;
    wizardDirectorLog(OneShotI18n.t("按您的要求修订剧本：{summary}", {summary: result.summary}), wizard);
    await repairWizardStoryboardWithDirector(script, {active: current});
  } catch (error) {
    if (current()) toast(OneShotI18n.t(error.message), 4500);
  } finally {
    activeDirectorRequests.delete(wizard);
    if (current() && $("#wiz")?.classList.contains("on")) renderWiz();
  }
}

function directorPickKeyframeTarget(pair, shot, warning) {
  const frames = wizardShotFrames(pair);
  const pinnedOpening = shot.frame?.source === "wizard-opening";
  const editable = frame => !(frame.phase === "first" && (pinnedOpening || pair.record.shared_first));
  if (warning.second) {
    const match = frames.find(f => curV(f.node)?.ref === warning.second.ref && editable(f));
    if (match) return match;
  }
  for (const preferred of ["middle", "end", "first"]) {
    const candidate = frames.find(f => f.phase === preferred && editable(f) &&
      (W.director.repairs?.["frame:" + f.node.id] || 0) < WIZARD_DIRECTOR_MAX_REPAIRS);
    if (candidate) return candidate;
  }
  return frames.find(editable) || null;
}

async function directorRepairWizardKeyframes(run, script, {active, persist, submit}) {
  const t = OneShotI18n.t;
  while (active()) {
    const inputs = wizardFrameReviewInputs();
    if (!inputs.length) return true;
    const warnings = await reviewWizardFrameImages();
    if (!active()) return false;
    if (!warnings.length) return true;

    const pairs = shotPairs();
    const pending = new Map();
    let blockedHardFailure = false;
    for (const warning of warnings) {
      const pair = pairs.find(p => p.index === warning.index);
      const shot = pair && script.data.shots[pair.index];
      if (!pair || !shot) continue;
      const target = directorPickKeyframeTarget(pair, shot, warning);
      const count = target ? (W.director.repairs?.["frame:" + target.node.id] || 0) : WIZARD_DIRECTOR_MAX_REPAIRS;
      if (!target || count >= WIZARD_DIRECTOR_MAX_REPAIRS) {
        if (!warning.advisory) blockedHardFailure = true;
        continue;
      }
      if (!pending.has(target.node.id)) {
        const issue = warning.reason || t("「{first}」和「{second}」画面几乎相同", {
          first: warning.first?.label || "first", second: warning.second?.label || target.label,
        });
        pending.set(target.node.id, {pair, shot, target, issue});
      }
    }

    if (!pending.size) {
      if (blockedHardFailure) {
        run.frameReview = JSON.stringify(wizardFrameReviewInputs());
        wizardDirectorLog(t("分镜关键帧已达 2 次自主修复上限，已暂停请您确认"));
        wizardProductionStatus(run, "paused", t("关键帧已自主修复 2 次仍需核对。请检查角色和动作后继续。"));
        return false;
      }
      return true;
    }

    let plan;
    try {
      plan = await api("/api/wizard/director", {
        operation: "repair_keyframes",
        board: boardId,
        style: script.data.style || W.style || "",
        items: [...pending.values()].map(({pair, shot, target, issue}) => ({
          shot: pair.index + 1,
          phase: target.phase,
          issue,
          current_prompt: target.node.data.prompt || "",
          keyframe: shot.keyframe || "",
          middle: shot.motion_frames?.middle || "",
          end: shot.motion_frames?.end || "",
          action: shot.action || [],
        })),
        english: OneShotI18n.locale === "en",
      });
    } catch {
      plan = {repairs: []};
    }
    if (!active()) return false;

    let redrawn = 0;
    for (const {pair, target, issue} of pending.values()) {
      if (!active()) return false;
      const match = (plan.repairs || []).find(r => r.shot === pair.index + 1 && r.phase === target.phase);
      const key = "frame:" + target.node.id;
      const attempt = ((W.director.repairs ||= {})[key] || 0) + 1;
      W.director.repairs[key] = attempt;
      target.node.data.base_prompt ??= target.node.data.prompt;
      target.node.data.prompt = match?.prompt || `${target.node.data.base_prompt}。画面动作推进调整：${issue}`;
      const reason = match?.reason || issue;
      wizardDirectorLog(t("第 {shot} 镜关键帧自主重绘（第 {attempt}/{max} 次）：{reason}", {
        shot: pair.index + 1, attempt, max: WIZARD_DIRECTOR_MAX_REPAIRS, reason,
      }));
      wizardProductionStatus(run, "running", t("正在重绘第 {shot} 镜关键帧（第 {attempt}/{max} 次）", {
        shot: pair.index + 1, attempt, max: WIZARD_DIRECTOR_MAX_REPAIRS,
      }));
      await persist();
      if (!await submit(target.node)) return false;
      redrawn++;
    }
    if (!redrawn) return true;
  }
  return false;
}

function directorAnalyzeShotReport(report) {
  const t = OneShotI18n.t;
  const visualFails = Object.entries(report?.visual?.checks || {})
    .filter(([, status]) => status === "fail")
    .map(([key]) => `${t(wizardShotReviewLabels[key] || key)}: ${report.visual?.details?.[key]?.observation || ""}`);
  const diffs = report?.speech?.differences || [];
  const speechIssues = diffs.map(d => `${t(wizardShotReviewLabels[d.type] || d.type)}: ${[d.expected, d.actual].filter(Boolean).join(" / ")}`);
  const silentSpeechOnly = !visualFails.length && diffs.length > 0 &&
    diffs.every(d => d.type === "missing" || !(d.actual || "").trim());
  return {visualFails, speechIssues, silentSpeechOnly};
}

async function directorReviewAndRepairShots(run, script, {active, persist, submit}) {
  const t = OneShotI18n.t;
  if (!voiceList) await loadDubbingVoices();
  const hasTts = Boolean(voiceList?.voices?.length) && W.director?.smartAudio !== false;

  for (const pair of shotPairs()) {
    if (!active()) return false;
    while (active()) {
      const version = curV(pair.vid);
      const input = wizardShotReviewInput(pair);
      if (!version || !input || version.shot_review_accepted === JSON.stringify(input)) break;
      if (!currentWizardShotReview(pair)) {
        wizardProductionStatus(run, "running", t("正在核对第 {number} 镜", {number: pair.index + 1}));
        await reviewWizardShot(pair, active);
        await persist();
        if (!active()) return false;
      }
      const report = currentWizardShotReview(pair);
      if (!report || report.status !== "needs_work") {
        curV(pair.vid).shot_review_accepted = JSON.stringify(wizardShotReviewInput(pair));
        await persist();
        break;
      }
      const {visualFails, speechIssues, silentSpeechOnly} = directorAnalyzeShotReport(report);
      if (silentSpeechOnly && hasTts) {
        curV(pair.vid).shot_review_accepted = JSON.stringify(wizardShotReviewInput(pair));
        wizardDirectorLog(t("第 {shot} 镜画面达标、无原声对白，留待合成阶段自动补角色配音与字幕", {shot: pair.index + 1}));
        await persist();
        break;
      }
      const key = "shot:" + pair.vid.id;
      const count = (W.director.repairs ||= {})[key] || 0;
      if (count >= WIZARD_DIRECTOR_MAX_REPAIRS) break;

      const priorRepairs = ((W.director.priorShotRepairs ||= {})[pair.vid.id] ||= []);
      let instruction = report.repair || "", reason = [...visualFails, ...speechIssues][0] || t("画面或对白未达标");
      try {
        const plan = await api("/api/wizard/director", {
          operation: "repair_shot",
          board: boardId,
          shot: pair.index + 1,
          brief: input.brief,
          dialogue: script.data.shots[pair.index]?.dialogue || [],
          visual_issues: visualFails,
          speech_issues: speechIssues,
          prior_repairs: priorRepairs,
          english: OneShotI18n.locale === "en",
        });
        if (plan?.shot_repair) instruction = plan.shot_repair;
        if (plan?.reason) reason = plan.reason;
      } catch { /* Fall back to VLM judge repair hint. */ }
      if (!active()) return false;

      const attempt = count + 1;
      W.director.repairs[key] = attempt;
      if (instruction) priorRepairs.push(instruction);
      wizardDirectorLog(t("第 {shot} 镜质检未通过，自主重拍（第 {attempt}/{max} 次）：{reason}", {
        shot: pair.index + 1, attempt, max: WIZARD_DIRECTOR_MAX_REPAIRS, reason,
      }));
      wizardProductionStatus(run, "running", t("正在重拍第 {number} 镜（第 {attempt}/{max} 次）", {
        number: pair.index + 1, attempt, max: WIZARD_DIRECTOR_MAX_REPAIRS,
      }));
      await persist();
      if (!await submit(pair.vid, {shotRepair: instruction})) return false;
    }
  }
  if (!active()) return false;

  const unresolved = shotPairs().some(pair => {
    const input = wizardShotReviewInput(pair);
    return curV(pair.vid)?.shot_review_accepted !== JSON.stringify(input) &&
      currentWizardShotReview(pair)?.status === "needs_work";
  });
  if (unresolved) {
    run.shotReview = true;
    run.showEditor = true;
    wizardDirectorLog(t("有镜头已自主重拍 2 次仍未完全达标，已暂停请您确认"));
    wizardProductionStatus(run, "paused", t("有镜头已达 2 次自主修复上限。可确认采用当前版本，或微调重拍。"));
    await persist();
    return false;
  }
  delete run.shotReview;
  return true;
}

function directorMatchSpeakerVoice(speaker, characters, voices, usedIds) {
  if (!voices.length) return null;
  const char = (characters || []).find(c => c.name === speaker);
  const hint = `${char?.voice || ""} ${speaker || ""}`.toLowerCase();
  const wantsMale = /男|叔|爷|少年|male|man|boy|deep|baritone/i.test(hint) && !/女|female|girl|woman/i.test(hint);
  const wantsFemale = /女|姐|妹|姨|奶声|female|girl|woman|soprano/i.test(hint) && !wantsMale;
  const matchesGender = v => {
    const label = `${v.id || ""} ${v.name || ""}`.toLowerCase();
    if (wantsMale) return /\bzm_|男|male|man|boy/.test(label);
    if (wantsFemale) return /\bzf_|女|female|girl|woman/.test(label);
    return true;
  };
  return voices.find(v => matchesGender(v) && !usedIds.has(v.id)) ||
    voices.find(matchesGender) ||
    voices.find(v => !usedIds.has(v.id)) ||
    voices[0];
}

async function directorSmartAudioPass(editor, script, {active}) {
  if (!wizardDirectorActive() || W.director?.smartAudio === false || !editor?.spec) return;
  const plan = storyDubbingPlan(editor.spec);
  if (!plan.length) return;
  const t = OneShotI18n.t;
  if (!voiceList) await loadDubbingVoices();
  if (!active()) return;
  const voices = voiceList?.voices || [];
  const usedIds = new Set();
  const bindings = [...(editor.spec.story_voices || [])];
  for (const shot of plan) {
    for (const line of shot.lines) {
      if (!line.speaker || bindings.some(b => b.speaker === line.speaker)) continue;
      const picked = directorMatchSpeakerVoice(line.speaker, script.data.characters, voices, usedIds);
      if (picked) {
        usedIds.add(picked.id);
        bindings.push({speaker: line.speaker, id: picked.id, provider: picked.provider});
      }
    }
  }
  if (bindings.length) {
    editor.spec.story_voices = bindings;
    if (!nodeLocked(script)) script.data.story_voices = structuredClone(bindings);
  }

  let dubbedCount = 0, nativeCount = 0;
  for (const shot of plan) {
    if (!active() || hasStoryDubbing(editor.spec, shot)) continue;
    const clip = editor.spec.clips[shot.number - 1];
    let captions = [];
    try {
      const res = await api("/api/video/captions", {...shot.range, board: boardId, allow_silence: true});
      captions = res?.captions || [];
    } catch { captions = []; }
    if (!active()) return;

    const spoken = captions.map(c => c.text || "").join(" ").trim();
    if (spoken && normalizedSpeech(spoken) === normalizedSpeech(shot.text)) {
      clip.story_captions = {source: JSON.stringify([shot.range, shot.lines]), cues: captions};
      nativeCount++;
      saveFilmDraft(editor);
      continue;
    }
    if (!voices.length) continue;

    const synthesizeAtSpeed = async speed => {
      const tracks = [];
      let cursor = shot.start;
      for (const line of shot.lines) {
        if (!active()) return null;
        const binding = bindings.find(b => b.speaker === line.speaker);
        const voice = (binding && voices.find(v => v.id === binding.id && v.provider === binding.provider)) || voices[0];
        if (!voice) return null;
        const track = {story_shot: shot.key, start: cursor, ...line, voice: voice.id, provider: voice.provider, speed, volume: 1};
        const audio = await api("/api/tts", filmNarrationRequest(track));
        if (!audio?.ref || !Number.isFinite(audio.seconds) || audio.seconds <= 0) return null;
        tracks.push({...track, ref: audio.ref, seconds: audio.seconds});
        cursor += audio.seconds;
      }
      return {tracks, totalSeconds: cursor - shot.start};
    };

    try {
      let attempt = await synthesizeAtSpeed(1);
      if (!attempt || !active()) continue;
      let available = shot.end - shot.start;
      if (attempt.totalSeconds > available + 0.05) {
        const mediaLen = filmMediaLength(clip);
        if (Number.isFinite(mediaLen) && mediaLen > (clip.out ?? available) + 0.05) {
          clip.out = Math.min(mediaLen, (clip.in || 0) + attempt.totalSeconds + 0.1);
          available = clip.out - (clip.in || 0);
        }
        if (attempt.totalSeconds > available + 0.05) {
          const faster = Math.min(1.25, Number((attempt.totalSeconds / Math.max(0.5, available) + 0.03).toFixed(2)));
          if (faster > 1.02) attempt = (await synthesizeAtSpeed(faster)) || attempt;
        }
      }
      if (!active()) return;
      if (attempt.totalSeconds <= available + 0.35) {
        if (spoken) clip.volume = 0.12;
        editor.spec.narration.push(...attempt.tracks);
        alignStoryDubbing(editor.spec);
        dubbedCount++;
        saveFilmDraft(editor);
        renderNarr();
      }
    } catch { /* Retain subtitles when TTS fails on an individual shot. */ }
  }
  if (nativeCount || dubbedCount) {
    wizardDirectorLog(t("音画统筹完成：保留原声对白 {native} 镜，自动补角色配音与字幕 {dubbed} 镜", {
      native: nativeCount, dubbed: dubbedCount,
    }));
  }
}
