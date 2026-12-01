"use strict";

const characterStyleLabels = {hair:"换发型", outfit:"换服装"};
const characterStyleFields = ["ieStyleKind", "ieStyleDescription", "ieStyleReference", "ieStyleUpload"];

function characterStyleHTML() {
  return OneShotI18n.html`<div class="ie-section" data-section="character-style">
    <label class="ie-label" for="ieStyleKind">造型类型</label>
    <select id="ieStyleKind"><option value="hair">换发型</option><option value="outfit">换服装</option></select>
    ${characterSelectionHTML()}
    <label class="ie-label" for="ieStyleDescription">造型描述</label>
    <textarea id="ieStyleDescription" maxlength="8000" aria-describedby="ieStyleHint"></textarea>
    <label class="ie-label" for="ieStyleReference">参考图（可选）</label>
    <select id="ieStyleReference"></select>
    <img id="ieStylePreview" alt="造型参考图预览" hidden>
    <div class="ie-row"><button type="button" id="ieStyleUpload">上传参考图</button></div>
    <input id="ieStyleFile" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" aria-label="上传参考图" hidden>
    <p class="ie-note" id="ieStyleHint"></p>
  </div>`;
}

function characterStyleRefresh(E) {
  const tr = OneShotI18n.t;
  const hair = $("#ieStyleKind").value === "hair";
  $("#ieStyleSelect").textContent = tr(hair ? "自动选头发" : "自动选服装");
  $("#ieStyleDescription").placeholder = tr(hair ? "例如：齐肩微卷，深棕色，露出眉毛" : "例如：深蓝色短夹克，银色拉链，收紧袖口");
  $("#ieStyleHint").textContent = tr(hair ? "请圈出头发和新发型会覆盖的区域。尽量避开五官。" : "请圈出衣服和新衣服会覆盖的区域。尽量避开脸和手。");
  const select = $("#ieStyleReference");
  const selected = E.styleReference;
  select.replaceChildren(new Option(tr("不使用参考图"), ""));
  const seen = new Set([E.ref]);
  const add = ({ref, name, version}) => {
    const label = version ? tr("{name} · 版本 {number}", {name,number:version}) : name || tr("已选参考图");
    const option = new Option(label, ref);
    option.dataset.name = name;
    if (version) option.dataset.version = version;
    select.add(option);
    seen.add(ref);
  };
  if (selected) add(selected);
  for (const item of B.nodes) {
    const version = curV(item);
    if (item === E.n || item.type !== "image" || !version?.ref || seen.has(version.ref)) continue;
    add({ref:version.ref,name:item.name,version:item.cur+1});
  }
  select.value = selected?.ref || "";
  const preview = $("#ieStylePreview");
  preview.hidden = !selected;
  if (selected) preview.src = ewRefUrl(selected.ref);
  else preview.removeAttribute("src");
}

function characterStyleSet(E, {kind, description, reference, selection} = {}) {
  $("#ieStyleKind").value = Object.hasOwn(characterStyleLabels, kind) ? kind : "hair";
  $("#ieStyleDescription").value = description || "";
  characterSelectionSet(selection);
  E.styleReference = reference?.ref && reference.ref !== E.ref ?
    {ref:reference.ref,name:reference.name || "",...(reference.version ? {version:reference.version} : {})} : null;
  if (E.mode === "character-style") characterStyleRefresh(E);
}

function characterStyleDraft(E) {
  return {kind:$("#ieStyleKind").value,description:$("#ieStyleDescription").value,reference:E.styleReference,selection:characterSelectionSettings()};
}

function initCharacterStyle() {
  initCharacterSelection();
  const reference = $("#ieStyleReference"), file = $("#ieStyleFile");
  $("#ieStyleKind").onchange = () => characterStyleRefresh(IMAGE_EDITOR);
  reference.onfocus = () => { if (IMAGE_EDITOR) characterStyleRefresh(IMAGE_EDITOR); };
  reference.onchange = () => {
    const E = IMAGE_EDITOR;
    if (!E) return;
    const {name,version} = reference.selectedOptions[0]?.dataset || {};
    E.styleReference = reference.value ? {ref:reference.value,name,...(version ? {version:Number(version)} : {})} : null;
    characterStyleRefresh(E);
  };
  $("#ieStyleUpload").onclick = () => file.click();
  file.onchange = async () => {
    const E = IMAGE_EDITOR, selected = file.files[0];
    file.value = "";
    if (!selected || !E?.image || E.mode !== "character-style" || E.busy || E.n.job || !canvasCanEdit() || nodeLocked(E.n)) return;
    if (!/\.(png|jpe?g|webp)$/i.test(selected.name)) return ieStatus("请选择 PNG、JPG 或 WEBP 参考图", true);
    const ref = E.ref;
    E.busy = true;
    ieSync();
    ieStatus("正在上传参考图…");
    try {
      const uploaded = await ewUpload(selected, selected.name);
      if (!uploaded.ref) throw new Error("参考图上传失败");
      if (IMAGE_EDITOR !== E || E.ref !== ref || node(E.n.id) !== E.n) return;
      E.styleReference = {ref:uploaded.ref,name:selected.name};
      characterStyleRefresh(E);
      ewScheduleDraft(true);
      ieStatus("已添加造型参考图");
    } catch (error) {
      if (IMAGE_EDITOR === E) ieStatus(error.message || "参考图上传失败", true);
    } finally {
      E.busy = false;
      ieSync();
    }
  };
}
