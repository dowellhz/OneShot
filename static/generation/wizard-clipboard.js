"use strict";

const wizardDocumentRuns = new WeakSet();
let hoveredWizardCard = null;

document.addEventListener("pointerover", event => {
  if (event.pointerType !== "touch") hoveredWizardCard = event.target.closest?.("#wiz .cc") || null;
});
document.addEventListener("pointerdown", event => {
  const card = event.target.closest?.("#wiz .cc");
  if (card) hoveredWizardCard = card;
});

function wizardEditableTarget(target) {
  const selector = "#wiz textarea, #wiz input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), #wiz [contenteditable]:not([contenteditable=false])";
  return [target, document.activeElement]
    .map(element => element?.closest?.(selector))
    .find(element => element && !element.disabled && !element.readOnly) || null;
}

function insertWizardIdeaText(text, {separateParagraph = false} = {}) {
  if (!text) return false;
  const idea = $("#wzIdea");
  if (idea && !idea.disabled && !idea.readOnly && $("#wiz")?.classList.contains("on")) {
    const start = Number.isInteger(idea.selectionStart) ? idea.selectionStart : idea.value.length;
    const end = Number.isInteger(idea.selectionEnd) ? idea.selectionEnd : idea.value.length;
    const prefix = separateParagraph && start > 0 && start === end && !/\n\s*$/.test(idea.value.slice(0, start)) ? "\n\n" : "";
    idea.setRangeText(prefix + text, start, end, "end");
    idea.focus();
    idea.dispatchEvent(new Event("input", {bubbles: true}));
    return true;
  }
  if (!W) return false;
  const existing = W.idea || "";
  const prefix = separateParagraph && existing && !/\n\s*$/.test(existing) ? "\n\n" : "";
  W.idea = existing + prefix + text;
  wizSave();
  return true;
}

async function importWizardClipboardDocuments(files) {
  const state = W, board = B, epoch = boardOpenEpoch;
  if (!state || wizardDocumentRuns.has(state) || !files.length) return;
  const active = () => W === state && B === board && boardOpenEpoch === epoch && canvasCanEdit() && !wizardProductionVisible();
  wizardDocumentRuns.add(state);
  try {
    for (const file of files) {
      if (!active()) return;
      if (file.size > 8 * 1024 * 1024) {
        toast(OneShotI18n.t("每个文档不能超过 8 MB"), 4000);
        continue;
      }
      const body = new FormData();
      body.append("file", file, file.name);
      let doc;
      try {
        doc = await (await fetchOk("/api/document-import", {method: "POST", body})).json();
      } catch (error) {
        if (active()) toast(error.message, 4500);
        continue;
      }
      if (!active()) return;
      insertWizardIdeaText(doc.text, {separateParagraph: true});
      toast(OneShotI18n.t(doc.truncated ? "已粘贴文档「{name}」（超长部分已截取）" : "已粘贴文档「{name}」", {name: doc.name}), 3500);
    }
  } finally {
    wizardDocumentRuns.delete(state);
  }
}

function pasteWizardStepTwoAsset(event, files) {
  const image = files.find(file => wizardMediaFileKind(file) === "image");
  if (!image) {
    toast(OneShotI18n.t("制作素材步骤仅支持粘贴图片"), 4000);
    return;
  }
  if (image.size > 64 * 1024 * 1024) {
    toast(OneShotI18n.t("请选择 64 MB 以内的图片或视频"), 4000);
    return;
  }
  const script = wizScript();
  if (!script || wizardAssetRuns.has(script)) {
    toast(OneShotI18n.t("请等当前素材处理完成后再粘贴"), 4000);
    return;
  }
  const cards = $$("#wzBody .cc");
  const card = event.target?.closest?.("#wiz .cc") ||
    document.activeElement?.closest?.("#wiz .cc") ||
    (hoveredWizardCard?.isConnected ? hoveredWizardCard : null) ||
    (cards.length === 1 ? cards[0] : null);
  if (!card) {
    toast(OneShotI18n.t("请先点击或指向要替换的角色或素材卡片，再粘贴图片"), 4000);
    return;
  }
  if (card.dataset.wzVisualCard) {
    const asset = (script.data.visual_assets || []).find(item => item.key === card.dataset.wzVisualCard);
    if (!asset) return;
    const target = wizardVisualAssetNode(script, asset) || createWizardVisualAsset(script, asset);
    if (target.job || prepping.has(target.id)) {
      toast(OneShotI18n.t("请等当前素材任务完成后再试"), 4000);
      return;
    }
    void uploadWizardProductionAsset(script, asset, target, image);
    return;
  }
  if (card.dataset.i != null) {
    const character = (script.data.characters || [])[Number(card.dataset.i)];
    if (!character) return;
    const target = castNode(character);
    if (target.job || prepping.has(target.id)) {
      toast(OneShotI18n.t("请等当前素材任务完成后再试"), 4000);
      return;
    }
    void uploadWizardProductionAsset(script, character, target, image);
  }
}

function handleWizardPaste(event) {
  if (event.defaultPrevented || !W || !$("#wiz")?.classList.contains("on") || !canvasCanEdit()) return;
  if (event.target?.closest?.("#agentChat") ||
      document.querySelector("dialog[open], #film.on, #wzSample.on, #pv.on, #settings.on, #imageEditor.on, #assetLibrary:not([hidden]), #help.on")) return;
  const clipboard = event.clipboardData;
  const rawFiles = clipboardFiles(clipboard);
  const text = clipboard?.getData?.("text/plain") || "";
  const files = isRichTextClipboardPaste(clipboard, rawFiles, text) ? [] : rawFiles;
  if (!files.length) {
    if (!text || wizardEditableTarget(event.target)) return;
    if (W.step === 0 && !wizardProductionVisible() && insertWizardIdeaText(text)) event.preventDefault();
    return;
  }
  event.preventDefault();
  if (wizardProductionVisible()) {
    toast(OneShotI18n.t("请切回「想法」或「制作素材」步骤粘贴素材文件"), 4000);
    return;
  }
  if (W.step === 0) {
    const documents = files.filter(file => CM_DOCUMENT_EXT.test(file.name));
    const others = files.filter(file => !CM_DOCUMENT_EXT.test(file.name));
    const media = others.filter(wizardMediaFileKind);
    if (documents.length) {
      if (wizardDocumentRuns.has(W)) toast(OneShotI18n.t("请等当前文档导入完成后再粘贴"), 4000);
      else void importWizardClipboardDocuments(documents);
    }
    if (media.length) {
      if (wizardMediaRuns.has(W)) toast(OneShotI18n.t("请等当前素材处理完成后再粘贴"), 4000);
      else void uploadWizardMedia(documents.length ? media : others);
    } else if (others.length && !documents.length) {
      toast(OneShotI18n.t("可粘贴文字、文档，或 64 MB 以内的图片和视频"), 4000);
    }
    return;
  }
  if (W.step === 2) {
    pasteWizardStepTwoAsset(event, files);
    return;
  }
  toast(OneShotI18n.t("请切回「想法」或「制作素材」步骤粘贴素材文件"), 4000);
}

addEventListener("paste", handleWizardPaste);
