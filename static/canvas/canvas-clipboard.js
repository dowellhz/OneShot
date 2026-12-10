"use strict";

function paste(items, dx = 40, dy = 40, fragment = null) {
  checkpoint(); const map = Object.create(null); const made = [];
  for (const o of items) { const n = addNode(o.type, o.x + dx, o.y + dy, o.data); n.versions = JSON.parse(JSON.stringify(o.versions)); n.cur = o.cur; n.name = o.name + " 副本"; map[o.id] = n.id; render(n); made.push(n.id); }
  const remapData = data=>{
    for(const shot of data?.made || []){
      for(const key of ["img","vid"]) if(shot[key]) shot[key]=map[shot[key]]||"";
      for(const phase of ["middle","end"])if(shot.motion_frames?.[phase])
        shot.motion_frames[phase]=map[shot.motion_frames[phase]]||"";
    }
    if(data?.previs_source) data.previs_source=map[data.previs_source]||"";
    const wizardPrevis=data?.wizard_media?.previs;
    if(wizardPrevis?.node && (fragment || map[wizardPrevis.node])) wizardPrevis.node=map[wizardPrevis.node]||"";
    if(data?.film?.story_script) data.film.story_script=map[data.film.story_script]||"";
    for(const clip of data?.film?.clips || []) if(clip.node) clip.node=map[clip.node]||"";
    for(const clip of data?.film?.cutaways || []) if(clip.node) clip.node=map[clip.node]||"";
  };
  const remapSeedRefs=data=>{
    if (data?.mode==="seed_audio") data.references=seedAudioRefs({data}).map(ref=>({...ref,node_id:map[ref.node_id]||ref.node_id}));
  };
  for (const id of made) {
    remapSeedRefs(node(id).data);
    if(fragment || map[node(id).data?.previs_source] || map[node(id).data?.wizard_media?.previs?.node])remapData(node(id).data);
    else for (const clip of node(id).data?.film?.cutaways || []) if(map[clip.node]) clip.node=map[clip.node];
    for(const v of node(id).versions) {
      remapSeedRefs(v.audio_recipe);
      if(v.input_edges) v.input_edges = v.input_edges.filter(e=>!fragment||map[e.from]).map(e=>({...e,from:map[e.from]||e.from,to:id}));
      if(v.copied_from?.node) {
        const origin=map[v.copied_from.node];
        if(origin)v.copied_from.node=origin;
        else if(fragment)delete v.copied_from.node;
      }
      if (Array.isArray(v.segment_review)) v.segment_review=v.segment_review.filter(c=>c&&(!fragment||map[c.node_id]))
        .map(c=>({...c,node_id:map[c.node_id]||c.node_id}));
      for (const guide of [v.video_recipe?.previs_guide, ...(v.video_recipe?.audio_refs || []), ...(v.video_recipe?.video_refs || [])].filter(Boolean)) {
        if (map[guide.node_id]) guide.node_id = map[guide.node_id];
        else if (fragment) delete guide.node_id;
      }
      for (const [entries, key] of [[v.video_recipe?.images,"node_id"], [v.generation_record?.inputs,"node_id"],
        [v.film_recipe?.clips,"node"], [v.film_recipe?.audio,"node"], [v.film_recipe?.timeline?.clips,"node"],
        [v.film_recipe?.timeline?.audio_clips,"node"], [v.film_recipe?.cutaways,"node"], [v.film_recipe?.timeline?.cutaways,"node"]]) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          if (!entry || typeof entry[key] !== "string") continue;
          if (map[entry[key]]) entry[key] = map[entry[key]];
          else if (fragment) delete entry[key];
        }
      }
      for (const origin of [v.capture,v.draft_final,v.previs_frame]) {
        if (origin?.source_node && (fragment || map[origin.source_node])) origin.source_node = map[origin.source_node] || "";
      }
      if(fragment){
        remapData(v.node_data);
        if(v.remake?.source_node)v.remake.source_node=map[v.remake.source_node]||"";
      }
      if(v.tab_nodes)v.tab_nodes=[id];delete v.tab_origin;
    }
  }
  for (const e of fragment?.edges || B.edges.slice()) if (map[e.from] && map[e.to]) B.edges.push({ ...e, from: map[e.from], to: map[e.to] });
  for (const group of fragment?.groups || [...(B.groups || [])]) if(group.nodes.every(id => map[id])) B.groups.push({...group,id:"g"+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:group.name+" 副本",nodes:group.nodes.map(id=>map[id]),
    ...(Number.isFinite(group.fold?.x)&&Number.isFinite(group.fold?.y)?{fold:{x:group.fold.x+dx,y:group.fold.y+dy}}:{})});
  if(fragment)made.forEach(id=>render(node(id)));
  drawEdges(); sel = new Set(made); updateSel(); save();
  return made;
}
function duplicate(ids) { paste(ids.map(id => JSON.parse(JSON.stringify(node(id)))), 60, 60); }

let clipToken = "";
function clipboardFiles(clipboard) {
  if (!clipboard) return [];
  if (clipboard.files?.length) return Array.from(clipboard.files);
  return Array.from(clipboard.items || [])
    .filter(item => item.kind === "file")
    .map(item => item.getAsFile())
    .filter(Boolean);
}

function isRichTextClipboardPaste(clipboard, files, text) {
  const trimmed = text.trim();
  if (!trimmed || !files.length || !Array.from(clipboard?.types || []).includes("text/html")) return false;
  const names = files.map(file => file.name).filter(Boolean).join("\n");
  if (names && trimmed === names) return false;
  return files.every(file => /^(?:image|paste|clipboard)?(?:\.(?:png|jpe?g|webp))?$/i.test(file.name || ""));
}

function copyCanvasNodes() {
  if (!sel.size) return;
  clip = [...sel].map(id => JSON.parse(JSON.stringify(node(id))));
  clipToken = "oneshot-nodes:" + newCanvasNodeId();
  if (navigator.clipboard?.write && window.ClipboardItem) {
    const html = `<meta data-oneshot-clip="${clipToken}">`;
    navigator.clipboard.write([new ClipboardItem({
      "text/html": new Blob([html], {type: "text/html"}),
      "text/plain": new Blob([""], {type: "text/plain"}),
    })]).catch(() => {});
  }
  toast(OneShotI18n.t(clip.length === 1 ? "已复制 1 个节点" : "已复制 {count} 个节点", {count: clip.length}), 1200);
}

function hasCopiedCanvasNodes(clipboard) {
  return Boolean(clip?.length && clipToken && (clipboard?.getData?.("text/html") || "").includes(clipToken));
}

addEventListener("copy", event => {
  if (event.defaultPrevented || !sel.size ||
      document.querySelector("dialog[open], #wiz.on, #film.on, #wzSample.on, #pv.on, #settings.on, #imageEditor.on, #assetLibrary:not([hidden]), #help.on") ||
      event.target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false]), #agentChat") ||
      (window.getSelection?.()?.toString() || "") !== "") return;
  if (!clip || !clipToken) {
    clip = [...sel].map(id => JSON.parse(JSON.stringify(node(id))));
    clipToken = "oneshot-nodes:" + newCanvasNodeId();
  }
  if (event.clipboardData) {
    event.preventDefault();
    event.clipboardData.setData("text/html", `<meta data-oneshot-clip="${clipToken}">`);
    event.clipboardData.setData("text/plain", "");
  }
});

function isAppleClipboardPlatform() {
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
}

async function triggerSystemClipboardPaste(target) {
  const fieldSelector = "textarea, input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=color])";
  const field = [target, document.activeElement]
    .map(element => element?.closest?.(fieldSelector))
    .find(element => element && !element.disabled && !element.readOnly) || null;
  if (!navigator.clipboard) {
    if (!field && canvasCanEdit() && clip?.length &&
        !document.querySelector("dialog[open], #wiz.on, #film.on, #wzSample.on, #pv.on, #settings.on, #imageEditor.on, #assetLibrary:not([hidden]), #help.on")) {
      paste(clip);
      return;
    }
    toast(OneShotI18n.t("当前为 HTTP 连接，请按 ⌘V 粘贴剪贴板内容"), 3500);
    return;
  }
  const files = [];
  let text = "", html = "";
  if (navigator.clipboard.read) {
    try {
      for (const item of await navigator.clipboard.read()) {
        if (!text && item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
        if (!html && item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
        for (const type of item.types) {
          const ext = CANVAS_CLIPBOARD_EXT[type];
          if (ext) files.push(new File([await item.getType(type)], `paste.${ext}`, {type}));
        }
      }
    } catch {
      /* Fall back to readText when binary clipboard read is unsupported or declined. */
    }
  }
  if (!text && !files.length && !html && navigator.clipboard.readText) {
    try { text = await navigator.clipboard.readText(); } catch { return; }
  }
  const types = [...(text ? ["text/plain"] : []), ...(html ? ["text/html"] : []), ...(files.length ? ["Files"] : [])];
  const pasteEvent = new Event("paste", {bubbles: true, cancelable: true});
  Object.defineProperty(pasteEvent, "clipboardData", {
    value: {
      files,
      items: files.map(file => ({kind: "file", type: file.type, getAsFile: () => file})),
      types,
      getData: mime => (mime === "text/plain" ? text : mime === "text/html" ? html : ""),
    },
  });
  const host = field || (target?.isConnected ? target : null) || document.activeElement || document.body;
  host.dispatchEvent(pasteEvent);
  if (!pasteEvent.defaultPrevented && field && text) {
    const start = Number.isInteger(field.selectionStart) ? field.selectionStart : field.value.length;
    const end = Number.isInteger(field.selectionEnd) ? field.selectionEnd : field.value.length;
    field.setRangeText(text, start, end, "end");
    field.dispatchEvent(new Event("input", {bubbles: true}));
  }
}

addEventListener("keydown", event => {
  if (event.defaultPrevented || event.isComposing || !isAppleClipboardPlatform()) return;
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== "v") return;
  const inEditable = Boolean(event.target?.closest?.("input, textarea, [contenteditable]:not([contenteditable=false])"));
  if (!inEditable && !canvasCanEdit()) return;
  event.preventDefault();
  void triggerSystemClipboardPaste(event.target);
}, true);
