"use strict";

// ================================================================= selection, overlays
let canvasMarqueeBoard = null;
let canvasQuietSelection = null;

const CANVAS_SELECTION_CONTROLS = [
  "#vp", "#pp", "#ntools", "#selectionTools", ".ac-composer", ".menu", "dialog",
  "button", "a", "summary", "label", "input", "select", "textarea", "[contenteditable]",
  "[role=button]", "[role=tab]", "[role=option]", "[draggable=true]", "video", "audio",
].join(", ");

function quietCanvasSelection(n) {
  return canvasQuietSelection?.board === B && canvasQuietSelection.id === n.id;
}

function updateSel({openPrompt = true} = {}) {
  canvasQuietSelection = !openPrompt && sel.size === 1 ? {board:B,id:sel.values().next().value} : null;
  ctRevealSelected();
  vp.classList.toggle("multi-selection", sel.size > 1);
  els.forEach((el, id) => el.classList.toggle("sel", sel.has(id)));
  if (sel.size) { selEdge = null; drawEdges(); }
  showPanel(); placeOverlays(); drawMini();
  if (typeof acSyncCanvasReferences === "function") acSyncCanvasReferences();
}
function placeOverlays() {
  hideNodeToolTip();
  ctPlaceSelectionTools();
  nodeVoiceSync();
  const tools = $("#ntools"), pp = $("#pp");
  if (sel.size !== 1) { tools.classList.remove("on"); pp.classList.remove("on"); return; }
  const n = node([...sel][0]); if (!n) return;
  const r = $(".card", els.get(n.id)).getBoundingClientRect();
  tools.classList.add("on");
  const tw = tools.offsetWidth;
  tools.style.left = Math.max(8, Math.min(innerWidth - tw - 8, r.right - tw)) + "px";
  tools.style.top = Math.max(8, r.top - tools.offsetHeight - 30) + "px";
  if (canvasMarqueeBoard === B || quietCanvasSelection(n) || !canvasCanEdit() ||
      n.type==="text" || n.data.film || n.data.previs) { pp.classList.remove("on"); return; }
  pp.classList.add("on");
  const pw = pp.offsetWidth, ph = pp.offsetHeight;
  pp.classList.toggle("pinned", !!ppPin);
  if (ppResizeDrag) {
    pp.style.left = Math.max(8, Math.min(innerWidth - pw - 8, ppResizeDrag.rect.left)) + "px";
    pp.style.top = Math.max(8, Math.min(innerHeight - ph - 8, ppResizeDrag.rect.top)) + "px";
    return;
  }
  if (ppPin) {   // the user parked the panel somewhere: keep it there (inside the window)
    pp.style.left = Math.max(8, Math.min(innerWidth - pw - 8, ppPin.x)) + "px";
    pp.style.top = Math.max(8, Math.min(innerHeight - ph - 8, ppPin.y)) + "px";
    return;
  }
  let top = r.bottom + 14; if (top + ph > innerHeight - 8) top = Math.max(8, innerHeight - ph - 8);
  pp.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + "px";
  pp.style.top = top + "px";
}

function selectOnly(id) { sel = new Set([id]); updateSel(); }

function clearCanvasSelection() {
  if (!sel.size && !selEdge) return;
  sel.clear();
  selEdge = null;
  updateSel({openPrompt:false});
  drawEdges();
}

document.addEventListener("click", event => {
  if (!B || event.defaultPrevented || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.closest?.(CANVAS_SELECTION_CONTROLS)) return;
  clearCanvasSelection();
});
