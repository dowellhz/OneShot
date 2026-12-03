"use strict";

function characterSelectionHTML() {
  return OneShotI18n.html`<button type="button" class="ie-style-select" id="ieStyleSelect" disabled>自动选头发</button>
    <p class="ie-note" id="ieStyleSelectionHint">画面有多个角色时，先用智能选物点击要修改的角色</p>
    <p class="ie-note" id="ieStyleSelectionUnavailable" hidden>人物自动选区模型尚未安装，可继续手动选区</p>
    <label class="ie-label" for="ieStyleRadius">扩选距离 <output id="ieStyleRadiusValue">16 px</output></label>
    <input id="ieStyleRadius" type="range" min="1" max="64" value="16">
    <button type="button" class="ie-style-select" id="ieStyleExpand" disabled>向外扩选</button>
    <div class="ie-style-protection">
      <label><input id="ieProtectFace" type="checkbox" checked disabled>保护脸和五官</label>
      <label><input id="ieProtectSkin" type="checkbox" checked disabled>保护手和裸露皮肤</label>
    </div>`;
}

function characterSelectionSettings() {
  return {radius:+$("#ieStyleRadius").value,protect_face:$("#ieProtectFace").checked,protect_skin:$("#ieProtectSkin").checked};
}

function characterSelectionSet(settings = {}) {
  $("#ieStyleRadius").value = settings.radius ?? 16;
  $("#ieStyleRadiusValue").textContent = $("#ieStyleRadius").value + " px";
  $("#ieProtectFace").checked = settings.protect_face !== false;
  $("#ieProtectSkin").checked = settings.protect_skin !== false;
}

const characterSelectionRegions = E => E.strokes.findLast(stroke => stroke.styleRegions)?.styleRegions;
const characterSelectionRefs = stroke => [stroke.ref,stroke.styleRegions?.face_ref,stroke.styleRegions?.skin_ref];

function characterSelectionHasMask(E) {
  if (!E.strokes.length || E.strokes.at(-1).tool === "clear") return false;
  const {width,height} = E.mask;
  const context = E.mask.getContext("2d");
  for (let y=0; y<height; y+=128) {
    const {data} = context.getImageData(0,y,width,Math.min(128,height-y));
    for (let i=3; i<data.length; i+=4) if (data[i]) return true;
  }
  return false;
}

function characterSelectionControls(E, blocked) {
  const auto = $("#ieStyleSelect"), regions = characterSelectionRegions(E);
  auto.disabled = blocked || !E.capabilities.character_selection;
  $("#ieStyleSelectionUnavailable").hidden = E.capabilities.character_selection !== false;
  $("#ieStyleSelectionHint").hidden = !E.capabilities.character_selection;
  $("#ieStyleRadius").disabled = blocked;
  $("#ieStyleExpand").disabled = blocked || !E.strokes.length;
  $("#ieProtectFace").disabled = blocked || !regions?.face_ref;
  $("#ieProtectSkin").disabled = blocked || !regions?.skin_ref;
}

function characterSelectionPreview(E, context, width, height) {
  const regions = characterSelectionRegions(E);
  if (!regions) return;
  context.save();
  context.globalCompositeOperation = "destination-out";
  for (const [field, id] of [["face_ref","ieProtectFace"], ["skin_ref","ieProtectSkin"]]) {
    const image = E.assets.get(regions[field]);
    if ($("#"+id).checked && image instanceof HTMLImageElement) context.drawImage(image,0,0,width,height);
  }
  context.restore();
}

async function characterSelectionApply(expand) {
  const E = IMAGE_EDITOR;
  if (!E?.image || E.mode !== "character-style" || $(expand ? "#ieStyleExpand" : "#ieStyleSelect").disabled) return;
  const source = E.ref, kind = $("#ieStyleKind").value, {radius} = characterSelectionSettings();
  const current = () => IMAGE_EDITOR === E && node(E.n.id) === E.n && curV(E.n)?.ref === source &&
    E.ref === source && !E.n.job && canvasCanEdit() && !nodeLocked(E.n);
  E.busy = true;
  ieSync();
  ieStatus(expand ? "正在扩展选区…" : "正在识别人物造型区域…");
  try {
    // Positive smart-selection clicks choose which character to style when several are visible.
    const points = E.samPoints.filter(point => point.label).map(({x, y}) => ({x, y}));
    const payload = expand ? {ref:source,mask:(await ewExportMask(E)).ref,radius} :
      {ref:await ewFlatten(E),kind,...(points.length ? {points} : {})};
    if (!current()) return;
    const {selection, face_ref, skin_ref} = await api("/api/image-edit/character-selection", payload);
    const stroke = {tool:"mask",ref:selection,replace:true};
    if (!expand) stroke.styleRegions = {face_ref,skin_ref};
    await ewPreload(E, characterSelectionRefs(stroke));
    if (!current()) return;
    ewPushStroke(E, stroke);
    E.samPoints = [];
    ieRebuildMask();
    ewScheduleDraft(true);
    ieStatus(expand ? "已扩展选区，可继续用画笔修整" :
      points.length ? "已按点击的角色生成初始选区，可扩选或用画笔修整" : "已生成初始选区，可扩选或用画笔修整");
  } catch (error) {
    if (current()) ieStatus(error.message, true);
  } finally {
    E.busy = false;
    ieSync();
  }
}

function initCharacterSelection() {
  $("#ieStyleSelect").onclick = () => characterSelectionApply(false);
  $("#ieStyleExpand").onclick = () => characterSelectionApply(true);
  $("#ieStyleRadius").oninput = event => $("#ieStyleRadiusValue").textContent = event.target.value + " px";
  for (const id of ["ieProtectFace", "ieProtectSkin"]) $("#"+id).onchange = ieDraw;
}
