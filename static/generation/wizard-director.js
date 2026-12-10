"use strict";

const WIZARD_DIRECTOR_MAX_REPAIRS = 2;
const activeDirectorRequests = new WeakSet();

function wizardDirectorActive(wizard = W) {
  return Boolean(wizard?.director?.enabled && wizard.director.status !== "cancelled");
}

function wizardDirectorBusy(wizard = W) {
  return Boolean(wizard && activeDirectorRequests.has(wizard));
}

function wizardDirectorLog(text, wizard = W) {
  if (!wizard?.director || !text) return;
  const list = (wizard.director.log ||= []);
  if (list.at(-1)?.text === text) return;
  list.push({step: wizard.step, text});
  if (list.length > 40) list.splice(0, list.length - 40);
  wizSave();
}

function wizardDirectorMediaSummaries() {
  return (W?.media || []).flatMap(item => {
    const media = wizardMediaSource(item);
    if (!media) return [];
    const detail = item.analysis?.summary || media.source.data.caption || "";
    return [`${item.kind}:${media.source.name} (${item.use})${detail ? " - " + detail : ""}`.slice(0, 360)];
  });
}

function wizardDirectorTagsMarkup(director) {
  const tags = [];
  if (director.hasProfileMemory) tags.push(OneShotI18n.t("已读取创作记忆"));
  for (const asset of director.matchedAssets || []) {
    if (asset?.name) tags.push(`${OneShotI18n.t(WIZARD_ASSET_KINDS[asset.kind] || "角色")} · ${asset.name}`);
  }
  return tags.length
    ? `<div class="wz-director-tags">${tags.map(tag => `<span>${esc(tag)}</span>`).join("")}</div>`
    : "";
}

function wizardDirectorLogMarkup(director = W?.director, {open = false} = {}) {
  if (!director?.log?.length) return "";
  return OneShotI18n.html`<details class="wz-director-log" ${open ? "open" : ""}>
    <summary>${esc(OneShotI18n.t("导演决策记录（{count} 条）", {count: director.log.length}))}</summary>
    <ol>${director.log.map(entry => `<li>${esc(entry.text)}</li>`).join("")}</ol>
  </details>`;
}

function wizardDirectorIntakeMarkup() {
  const director = W?.director;
  if (!wizardDirectorActive() || W.step !== 0) return "";
  const busy = wizardDirectorBusy();
  if (busy || director.status === "intake" || director.status === "scripting") {
    return OneShotI18n.html`<section class="wz-director-card" role="status">
      <div class="wz-director-head"><span class="wz-director-badge">Agent 导演</span>
        <strong>${esc(OneShotI18n.t(director.status === "scripting" ? "正在结合立项规划撰写分镜并自检…" : "正在检索创作记忆并评估创意…"))}</strong>
        <span class="spin" aria-hidden="true"></span></div>
      ${wizardDirectorTagsMarkup(director)}
      ${wizardDirectorLogMarkup(director)}
    </section>`;
  }
  if (director.status !== "clarifying" || !director.questions?.length) return "";
  const editable = canvasCanEdit();
  return OneShotI18n.html`<section class="wz-director-card" aria-labelledby="wzDirectorClarifyTitle">
    <div class="wz-director-head">
      <span class="wz-director-badge">Agent 导演</span>
      <strong id="wzDirectorClarifyTitle">开拍前确认 1 次创作方向</strong>
    </div>
    ${director.summary ? `<p class="est">${esc(director.summary)}</p>` : ""}
    ${wizardDirectorTagsMarkup(director)}
    ${director.questions.map(q => {
      const picked = director.answers?.[q.id] || "";
      return `<div class="wz-director-q" data-director-q="${esc(q.id)}">
        <strong>${esc(q.question)}</strong>
        <div>${q.options.map(opt => `<button type="button" class="chip ${picked === opt ? "on" : ""}" data-director-opt="${esc(opt)}" ${editable ? "" : "disabled"}>${esc(opt)}</button>`).join("")}</div>
      </div>`;
    }).join("")}
    <label class="est">补充说明（可选）
      <input data-director-note maxlength="600" value="${esc(director.note || "")}" placeholder="有其他具体要求可补充在这里" ${editable ? "" : "disabled"}>
    </label>
    <div class="row">
      <button type="button" class="go" data-director-submit-answers ${editable ? "" : "disabled"}>确认方向并生成剧本 →</button>
      <button type="button" class="ghost" data-director-skip-clarify ${editable ? "" : "disabled"}>按导演推荐直接写剧本</button>
      <button type="button" class="ghost sm" data-director-cancel ${editable ? "" : "disabled"}>退出导演模式</button>
    </div>
  </section>`;
}

function wizardDirectorBanner(stage) {
  const director = W?.director;
  if (!wizardDirectorActive()) return "";
  const busy = wizardDirectorBusy();
  const editable = canvasCanEdit();
  if (stage === "script") {
    const awaiting = director.status === "awaiting_script_approval";
    return OneShotI18n.html`<section class="wz-director-banner" aria-label="Agent 导演工作台">
      <div class="wz-director-head">
        <span class="wz-director-badge">Agent 导演</span>
        <strong>${esc(OneShotI18n.t(busy ? "导演正在按要求修订剧本…" : awaiting ? "请核对剧本：确认后将全自动完成素材、分镜、视频质检与配音合成" : "Agent 导演模式已启用"))}</strong>
        ${busy ? '<span class="spin" aria-hidden="true"></span>' : ""}
      </div>
      ${wizardDirectorTagsMarkup(director)}
      ${editable ? OneShotI18n.html`<div class="wz-director-revise">
        <input data-director-revise-input maxlength="800" value="${esc(director.reviseDraft || "")}"
          placeholder="自然语言告诉导演怎么改，例如：节奏更紧凑、第二镜改成特写" ${busy ? "disabled" : ""}>
        <button type="button" class="ghost sm" data-director-revise ${busy ? "disabled" : ""}>让导演改稿</button>
        ${awaiting ? OneShotI18n.html`<button type="button" class="go" data-director-approve ${busy ? "disabled" : ""}>确认剧本，全自动成片 →</button>` : ""}
      </div>` : ""}
      ${wizardDirectorLogMarkup(director)}
    </section>`;
  }
  return OneShotI18n.html`<section class="wz-director-banner" aria-label="Agent 导演记录">
    <div class="wz-director-head">
      <span class="wz-director-badge">Agent 导演</span>
      <strong>${esc(OneShotI18n.t(director.status === "done" ? "Agent 导演已完成全流程制作与音画合成" : "Agent 导演自主制作中（单项最多自愈 2 次）"))}</strong>
    </div>
    ${wizardDirectorTagsMarkup(director)}
    ${wizardDirectorLogMarkup(director, {open: stage === "production"})}
  </section>`;
}

async function startWizardDirector({skipClarify = false} = {}) {
  const wizard = W, board = B, bid = boardId;
  if (!wizard || !canvasCanEdit() || activeDirectorRequests.has(wizard) || wizardMediaRuns.has(wizard)) return;
  if (wizard.production && wizard.production.status !== "done") return;
  if (!(wizard.idea || "").trim() && !wizard.media?.length) {
    toast("先写一句你的想法");
    return;
  }
  try { wizardPrevisPlan(wizard); }
  catch (error) { toast(error.message); return; }

  const prior = wizard.director?.status === "clarifying" ? wizard.director : null;
  const clarified = Boolean(skipClarify || prior);
  const answers = !skipClarify && prior?.questions?.length
    ? prior.questions.map(q => ({question: q.question, answer: (prior.answers?.[q.id] || "").trim()})).filter(a => a.answer)
    : [];
  const note = !skipClarify && prior?.note ? prior.note.trim() : "";

  wizard.director = {
    enabled: true,
    maxRepairs: WIZARD_DIRECTOR_MAX_REPAIRS,
    smartAudio: true,
    status: "intake",
    clarified,
    questions: prior?.questions || [],
    answers: prior?.answers || {},
    note,
    matchedAssets: prior?.matchedAssets || [],
    hasProfileMemory: Boolean(prior?.hasProfileMemory),
    repairs: {},
    priorShotRepairs: {},
    log: prior?.log || [],
  };
  wizSave();
  activeDirectorRequests.add(wizard);
  if ($("#wiz")?.classList.contains("on")) renderWiz();
  const current = () => W === wizard && B === board && boardId === bid && canvasCanEdit();
  try {
    await flushSave();
    if (!current()) return;
    const intake = await api("/api/wizard/director", {
      operation: "intake",
      board: bid,
      story: wizard.idea || "",
      style: wizard.style,
      aspect: wizard.aspect,
      target_seconds: wizard.dur,
      media_summary: wizardDirectorMediaSummaries(),
      clarified,
      answers,
      note,
      english: OneShotI18n.locale === "en",
    });
    if (!current()) return;
    wizard.director.matchedAssets = intake.matched_assets || [];
    wizard.director.hasProfileMemory = Boolean(intake.has_profile_memory);
    wizard.director.summary = intake.summary || "";
    if (intake.needs_clarification && !clarified && intake.questions?.length) {
      wizard.director.status = "clarifying";
      wizard.director.questions = intake.questions;
      wizard.director.answers = Object.fromEntries(intake.questions.map(q => [q.id, q.options[0] || ""]));
      wizardDirectorLog(intake.summary || OneShotI18n.t("已提出开拍前关键设定确认"), wizard);
      wizSave();
      return;
    }
    wizard.director.clarified = true;
    wizard.director.brief = intake.director_brief || wizard.idea || "";
    wizard.director.status = "scripting";
    if (intake.summary) wizardDirectorLog(intake.summary, wizard);
    if (wizard.director.matchedAssets.length) {
      wizardDirectorLog(OneShotI18n.t("已关联资产库：{names}", {
        names: wizard.director.matchedAssets.map(a => a.name).filter(Boolean).join("、"),
      }), wizard);
    }
    if ($("#wiz")?.classList.contains("on")) renderWiz();
    const planned = await wizardPlanScript();
    if (!current()) return;
    if (!planned || !wizScript()?.data.shots?.length) {
      wizard.director.status = "cancelled";
      wizSave();
      return;
    }
    await repairWizardStoryboardWithDirector(wizScript(), {active: current});
    if (!current()) return;
    wizard.director.status = "awaiting_script_approval";
    wizard.step = 1;
    wizardDirectorLog(OneShotI18n.t("剧本初稿已就绪，等待确认后进入全自动制作"), wizard);
    wizSave();
  } catch (error) {
    if (current()) {
      wizard.director.status = prior ? "clarifying" : "cancelled";
      wizSave();
      toast(OneShotI18n.t(error.message), 4500);
    }
  } finally {
    activeDirectorRequests.delete(wizard);
    if (current() && $("#wiz")?.classList.contains("on")) renderWiz();
  }
}

async function approveWizardDirectorScript() {
  const script = wizScript();
  if (!W || !wizardDirectorActive() || !script?.data.shots?.length || !canvasCanEdit()) return;
  if (W.production && W.production.status !== "done") return;
  W.director.status = "producing";
  delete W.director.reviseDraft;
  wizardDirectorLog(OneShotI18n.t("剧本已确认，启动素材、关键帧、视频质检与配音合成全自动闭环"));
  W.production = {
    stage: 2,
    status: "running",
    director: true,
    checkShots: true,
    reviewed: wizardProductionSignature(script),
    previousScriptShot: script.data.shots[0]?.id || null,
  };
  wizSave();
  await resumeWizardProduction();
}

function wireWizardDirector(body) {
  const startBtn = $("[data-director-start]", body);
  if (startBtn) {
    startBtn.disabled = !canvasCanEdit() || wizardMediaRuns.has(W) || activeScreenplays.has(W) ||
      wizardDirectorBusy() || Boolean(W.production && W.production.status !== "done");
    startBtn.onclick = () => void startWizardDirector();
  }
  $$("[data-director-q]", body).forEach(group => {
    const qid = group.dataset.directorQ;
    $$("[data-director-opt]", group).forEach(chip => {
      chip.onclick = () => {
        if (!W?.director) return;
        (W.director.answers ||= {})[qid] = chip.dataset.directorOpt;
        wizSave();
        renderWiz();
      };
    });
  });
  const noteInput = $("[data-director-note]", body);
  if (noteInput) noteInput.oninput = () => { if (W?.director) { W.director.note = noteInput.value; wizSave(); } };
  $("[data-director-submit-answers]", body)?.addEventListener("click", () => void startWizardDirector());
  $("[data-director-skip-clarify]", body)?.addEventListener("click", () => void startWizardDirector({skipClarify: true}));
  $("[data-director-cancel]", body)?.addEventListener("click", () => {
    if (!W?.director) return;
    W.director.status = "cancelled";
    W.director.enabled = false;
    wizSave();
    renderWiz();
  });
  const reviseInput = $("[data-director-revise-input]", body);
  if (reviseInput) {
    reviseInput.oninput = () => { if (W?.director) { W.director.reviseDraft = reviseInput.value; wizSave(); } };
    reviseInput.onkeydown = event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        $("[data-director-revise]", body)?.click();
      }
    };
  }
  $("[data-director-revise]", body)?.addEventListener("click", () => {
    const text = (reviseInput?.value || W?.director?.reviseDraft || "").trim();
    if (!text) { toast(OneShotI18n.t("请输入导演改稿要求")); return; }
    void reviseWizardStoryboardWithDirector(text);
  });
  $("[data-director-approve]", body)?.addEventListener("click", () => void approveWizardDirectorScript());
}
