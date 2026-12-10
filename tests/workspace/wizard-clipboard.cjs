"use strict";

module.exports = async function wizardClipboard({assert, equal, evaluate, englishSmoke, w}) {
  const result = await evaluate(`(async () => {
    const before = snap();
    const saved = {W, wiz: B.wiz, api, readCanvasFile, fetchOk, loadAssets, clip};
    const dispatchPaste = (target, {files = [], items = [], text = "", html = "", types = []} = {}) => {
      const event = new Event("paste", {bubbles: true, cancelable: true});
      const resolvedTypes = types.length ? types : [
        ...(text ? ["text/plain"] : []),
        ...(html ? ["text/html"] : []),
        ...(files.length || items.length ? ["Files"] : []),
      ];
      Object.defineProperty(event, "clipboardData", {
        value: {
          files,
          items,
          types: resolvedTypes,
          getData: type => (type === "text/plain" ? text : type === "text/html" ? html : ""),
        },
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    try {
      loadAssets = () => {};
      W = B.wiz = {step: 0, idea: "", style: "写实电影", aspect: "16:9", dur: 15, quality: "hd", takes: 1};
      $("#wiz").classList.add("on");
      renderWiz();
      const hint = $(".wz-media .est").textContent;

      // 1. Wizard: pasting plain text when #wzIdea lost focus inserts into #wzIdea.
      $('[data-set="aspect"][data-val="9:16"]').click();
      document.activeElement?.blur?.();
      const textPrevented = dispatchPaste(document.body, {text: "雨夜公交站的重逢"});
      const ideaAfterUnfocusedPaste = W.idea;
      const focusedId = document.activeElement?.id;

      // 2. Wizard: pasting plain text while #wzIdea IS focused preserves native browser paste.
      const nativeNotPrevented = !dispatchPaste($("#wzIdea"), {text: "（原生粘贴）"});

      // 3. Wizard: rich-text copy with incidental image preview + text/html is treated as text.
      document.activeElement?.blur?.();
      const richPrevented = dispatchPaste(document.body, {
        files: [new File(["bitmap"], "image.png", {type: "image/png"})],
        text: "，镜头推进",
        html: "<p>，镜头推进</p>",
        types: ["text/plain", "text/html", "Files"],
      });
      const mediaAfterRichText = (W.media || []).length;
      const ideaAfterRichText = W.idea;

      // 4. Wizard: pasting extensionless screenshot (via items) + video while #wzIdea is focused uploads media.
      $("#wzIdea").focus();
      readCanvasFile = async (file, kind) => ({
        name: file.name.replace(/\\.[^.]+$/, ""),
        data: {},
        version: {
          ref: kind === "image" ? "input:h3studio/pasted-shot.png" : "input:h3studio/pasted-clip.mp4",
          url: "/media?ref=pasted",
          w: 1280,
          h: 720,
          seconds: kind === "video" ? 6 : undefined,
          source: "upload",
        },
      });
      api = async path => {
        if (path === "/api/describe") return {subjects: [], summary: "Pasted frame"};
        throw new Error(path);
      };
      const shotFile = new File(["png"], "", {type: "image/png"});
      const clipFile = new File(["mp4"], "street.mp4", {type: "video/mp4"});
      const mediaPrevented = dispatchPaste($("#wzIdea"), {
        items: [
          {kind: "file", getAsFile: () => shotFile},
          {kind: "file", getAsFile: () => clipFile},
        ],
      });
      for (let i = 0; i < 30 && ((W.media || []).length < 2 || wizardMediaRuns.has(W)); i++) await sleep(10);
      const uploadedMedia = (W.media || []).map(item => [item.kind, Boolean(item.name), item.ref]);

      // 5. Wizard: pasting a document file imports text into #wzIdea.
      fetchOk = async url => {
        if (url !== "/api/document-import") throw new Error(url);
        return {json: async () => ({name: "outline.md", text: "第一场：林夏抬头看见周屿。", truncated: false})};
      };
      const docPrevented = dispatchPaste($("#wzIdea"), {
        files: [new File(["doc"], "outline.md", {type: "text/markdown"})],
      });
      for (let i = 0; i < 30 && !W.idea.includes("第一场"); i++) await sleep(10);
      const docToast = $("#toast").textContent;
      const ideaAfterDoc = W.idea;

      // 6. Wizard Step 1: blocks file paste without leaking nodes onto the hidden canvas.
      const script = addNode("script", 0, 0, {
        title: "雨夜", style: "写实电影", aspect: "9:16",
        characters: [{name: "林夏", look: "风衣"}, {name: "周屿", look: "黑伞"}],
        visual_assets: [{key: "stop", kind: "scene", name: "公交站", look: "霓虹灯牌"}],
        shots: [{id: "s1", duration: 5, shot_size: "中景", camera: "", characters: ["林夏"], action: ["等车"], dialogue: [], keyframe: "站台", motion_frames: {end: "转身"}}],
      });
      W.script = script.id;
      goStep(1);
      const nodesBeforeStep1Paste = B.nodes.length;
      const step1Prevented = dispatchPaste(document.body, {
        files: [new File(["png"], "leak.png", {type: "image/png"})],
      });
      const step1Toast = $("#toast").textContent;
      const leakedNodes = B.nodes.length - nodesBeforeStep1Paste;

      // 7. Wizard Step 2: pastes image into pointed character card.
      goStep(2);
      document.activeElement?.blur?.();
      dispatchPaste(document.body, {files: [new File(["png"], "ambiguous.png", {type: "image/png"})]});
      const ambiguousToast = $("#toast").textContent;

      const secondCharCard = $('#wzBody .cc[data-i="1"]');
      secondCharCard.dispatchEvent(new MouseEvent("pointerover", {bubbles: true}));
      readCanvasFile = async () => ({
        name: "",
        data: {caption: ""},
        version: {ref: "input:h3studio/zhouyu.png", url: "/media?ref=zhouyu", w: 768, h: 1024, source: "upload"},
      });
      dispatchPaste(document.body, {files: [new File(["png"], "", {type: "image/png"})]});
      for (let i = 0; i < 30 && curV(castOf("周屿"))?.ref !== "input:h3studio/zhouyu.png"; i++) await sleep(10);
      const pastedCastRef = curV(castOf("周屿"))?.ref;
      const preservedCastName = castOf("周屿")?.name;

      // 8. Canvas: close wizard and verify canvas paste for plain text, empty text node, rich text, items screenshot, and node copy coexistence.
      closeWizard();
      clearCanvasSelection();
      document.activeElement?.blur?.();
      const canvasBaseCount = B.nodes.length;
      const canvasTextPrevented = dispatchPaste(vp, {text: "画布剪贴板旁白\\r\\n第二行"});
      const createdTextNode = B.nodes.at(-1);
      const createdTextSummary = [createdTextNode.type, createdTextNode.data.text, sel.has(createdTextNode.id)];
      const canvasCreateToast = $("#toast").textContent;
      undo();
      const countAfterTextUndo = B.nodes.length;

      // Paste into a selected empty text node.
      const emptyText = addNode("text", 120, 120, {text: ""});
      selectOnly(emptyText.id);
      document.activeElement?.blur?.();
      dispatchPaste(vp, {
        files: [new File(["bitmap"], "image.png", {type: "image/png"})],
        text: "填入空文本节点",
        html: "<p>填入空文本节点</p>",
        types: ["text/plain", "text/html", "Files"],
      });
      const filledEmptyText = emptyText.data.text;
      const canvasFillToast = $("#toast").textContent;

      // Copy a canvas node, verify paste duplicates it when clip marker is present, then external clipboard overrides stale clip.
      selectOnly(emptyText.id);
      copyCanvasNodes();
      let copiedHtml = "";
      const copyEvent = new Event("copy", {bubbles: true, cancelable: true});
      Object.defineProperty(copyEvent, "clipboardData", {
        value: {setData: (type, val) => { if (type === "text/html") copiedHtml = val; }},
      });
      vp.dispatchEvent(copyEvent);
      dispatchPaste(vp, {html: copiedHtml});
      const duplicatedName = B.nodes.at(-1).name;

      // External text copied afterwards pastes a new text node instead of re-pasting stale clip.
      clearCanvasSelection();
      dispatchPaste(vp, {text: "外部新复制的台词"});
      const externalOverrideText = B.nodes.at(-1).data.text;

      // Screenshot via clipboardData.items on canvas imports an image node.
      clearCanvasSelection();
      readCanvasFile = async () => ({
        name: "",
        data: {caption: ""},
        version: {ref: "input:h3studio/canvas-shot.png", url: "/media?ref=shot", w: 1024, h: 576, source: "upload"},
      });
      dispatchPaste(vp, {items: [{kind: "file", getAsFile: () => new File(["png"], "", {type: "image/png"})}]});
      for (let i = 0; i < 30 && B.nodes.at(-1)?.versions?.[0]?.ref !== "input:h3studio/canvas-shot.png"; i++) await sleep(10);
      const canvasItemsRef = curV(B.nodes.at(-1))?.ref;

      return {
        hint, textPrevented, ideaAfterUnfocusedPaste, focusedId, nativeNotPrevented,
        richPrevented, mediaAfterRichText, ideaAfterRichText,
        mediaPrevented, uploadedMedia, docPrevented, docToast, ideaAfterDoc,
        step1Prevented, step1Toast, leakedNodes,
        ambiguousToast, pastedCastRef, preservedCastName,
        canvasTextPrevented, createdTextSummary, canvasCreateToast,
        undidCanvasText: countAfterTextUndo === canvasBaseCount,
        filledEmptyText, canvasFillToast,
        duplicatedCopiedNode: duplicatedName.endsWith(" 副本"),
        externalOverrideText, canvasItemsRef,
      };
    } finally {
      ({W, api, readCanvasFile, fetchOk, loadAssets, clip} = saved);
      restore(before);
      B.wiz = saved.wiz;
      closeWizard();
    }
  })()`);

  assert.match(result.hint, englishSmoke ? /Press Ctrl\+V or ⌘V to paste/ : /Ctrl\+V \/ ⌘V/);
  assert.equal(result.textPrevented, true);
  assert.equal(result.ideaAfterUnfocusedPaste, "雨夜公交站的重逢");
  assert.equal(result.focusedId, "wzIdea");
  assert.equal(result.nativeNotPrevented, true);
  assert.equal(result.richPrevented, true);
  assert.equal(result.mediaAfterRichText, 0);
  assert.equal(result.ideaAfterRichText, "雨夜公交站的重逢，镜头推进");
  assert.equal(result.mediaPrevented, true);
  equal(result.uploadedMedia, [
    ["image", true, "input:h3studio/pasted-shot.png"],
    ["video", true, "input:h3studio/pasted-clip.mp4"],
  ]);
  assert.equal(result.docPrevented, true);
  assert.equal(result.docToast, englishSmoke ? "Pasted document “outline.md”." : "已粘贴文档「outline.md」");
  assert.equal(result.ideaAfterDoc, "雨夜公交站的重逢，镜头推进\n\n第一场：林夏抬头看见周屿。");
  assert.equal(result.step1Prevented, true);
  assert.equal(result.leakedNodes, 0);
  assert.equal(result.step1Toast, englishSmoke
    ? "Switch to the Idea or Assets step to paste media files."
    : "请切回「想法」或「制作素材」步骤粘贴素材文件");
  assert.equal(result.ambiguousToast, englishSmoke
    ? "Click or point to the character or asset card you want to update before pasting an image."
    : "请先点击或指向要替换的角色或素材卡片，再粘贴图片");
  assert.equal(result.pastedCastRef, "input:h3studio/zhouyu.png");
  assert.equal(result.preservedCastName, "周屿");

  assert.equal(result.canvasTextPrevented, true);
  equal(result.createdTextSummary, ["text", "画布剪贴板旁白\n第二行", true]);
  assert.equal(result.canvasCreateToast, englishSmoke ? "Pasted as a text node" : "已粘贴为文本节点");
  assert.equal(result.undidCanvasText, true);
  assert.equal(result.filledEmptyText, "填入空文本节点");
  assert.equal(result.canvasFillToast, englishSmoke ? "Pasted into the text node" : "已粘贴到文本节点");
  assert.equal(result.duplicatedCopiedNode, true);
  assert.equal(result.externalOverrideText, "外部新复制的台词");
  assert.equal(result.canvasItemsRef, "input:h3studio/canvas-shot.png");

  // 9. Verify macOS physical Control+V bridge on both wizard input and canvas viewport.
  const platformDescriptor = Object.getOwnPropertyDescriptor(w.navigator, "platform");
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(w.navigator, "clipboard");
  try {
    Object.defineProperty(w.navigator, "platform", {configurable: true, value: "MacIntel"});
    Object.defineProperty(w.navigator, "clipboard", {
      configurable: true,
      value: {readText: async () => "Mac Ctrl+V 文本"},
    });
    const macResult = await evaluate(`(async () => {
      const before = snap(), savedWiz = B.wiz, savedW = W;
      try {
        W = B.wiz = {step: 0, idea: "", style: "写实电影", aspect: "16:9", dur: 15, quality: "hd", takes: 1};
        $("#wiz").classList.add("on");
        renderWiz();
        $("#wzIdea").focus();
        $("#wzIdea").dispatchEvent(new KeyboardEvent("keydown", {key: "v", ctrlKey: true, bubbles: true, cancelable: true}));
        for (let i = 0; i < 20 && !W.idea; i++) await sleep(10);
        const wizCtrlV = W.idea;
        closeWizard();
        clearCanvasSelection();
        document.activeElement?.blur?.();
        vp.dispatchEvent(new KeyboardEvent("keydown", {key: "v", ctrlKey: true, bubbles: true, cancelable: true}));
        for (let i = 0; i < 20 && B.nodes.at(-1)?.data?.text !== "Mac Ctrl+V 文本"; i++) await sleep(10);
        const canvasCtrlV = B.nodes.at(-1)?.data?.text;
        return {wizCtrlV, canvasCtrlV};
      } finally {
        W = savedW;
        restore(before);
        B.wiz = savedWiz;
        closeWizard();
      }
    })()`);
    assert.equal(macResult.wizCtrlV, "Mac Ctrl+V 文本");
    assert.equal(macResult.canvasCtrlV, "Mac Ctrl+V 文本");
  } finally {
    if (platformDescriptor) Object.defineProperty(w.navigator, "platform", platformDescriptor);
    else delete w.navigator.platform;
    if (clipboardDescriptor) Object.defineProperty(w.navigator, "clipboard", clipboardDescriptor);
    else delete w.navigator.clipboard;
  }

  console.log("Wizard & canvas clipboard passed: text, rich text, screenshots, videos, documents, asset cards, node copy coexistence, and macOS Ctrl+V.");
};
