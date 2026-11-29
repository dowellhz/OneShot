"use strict";

function pvVariantScenes(E) {
  return E.variant==="B" ? {a:E.otherScene,b:E.scene} : {a:E.scene,b:E.otherScene};
}

function pvReadAlternate(n) {
  return pvUsableScene(n.data.previs_alternate)?n.data.previs_alternate:null;
}

function pvRefreshVariant(E) {
  pvElement('[data-pv-variant="A"]').setAttribute("aria-pressed",String(E.variant!=="B"));
  const alternate=pvElement('[data-pv-variant="B"]');
  alternate.disabled=E.variant!=="B" && !E.otherScene;
  alternate.setAttribute("aria-pressed",String(E.variant==="B"));
  pvElement("[data-pv-variant-copy]").disabled=!!E.otherScene;
  pvElement("[data-pv-variant-adopt]").hidden=E.variant!=="B";
  pvElement("[data-pv-variant-hint]").hidden=E.variant!=="B";
  pvElement("[data-pv-apply-shot-guide]").disabled=E.variant==="B";
}

function pvSelectVariant(E,side) {
  if (E.variant===side || !E.otherScene || E.frameSave || E.motionPending || E.route?.pending) return;
  pvPause(E);
  pvEndDrag(E,false);
  [E.scene,E.otherScene]=[E.otherScene,E.scene];
  E.variant=side;
  pvRefreshVariantScene(E);
}

function pvRefreshVariantScene(E) {
  E.route=E.routeUndo=E.motionUndo=E.placementUndo=E.freeView=E.planView=E.contactPick=null;
  E.guideReview=null;
  E.modelImport=null;
  pvElement("[data-pv-import-model]").textContent=OneShotI18n.t("导入 3D 模型");
  pvElement("[data-pv-batch-panel]").hidden=true;
  E.tick=Math.min(E.tick,E.scene.duration*PV_FPS);
  if (E.view==="free") E.freeView=pvCameraAt(E.scene,E.tick);
  if (!pvActive(E)) pvSelectObject(E,"camera");
  else pvSelectObject(E,E.active);
  pvElement("[data-pv-duration]").value=E.scene.duration;
  pvElement("[data-pv-aspect]").value=E.scene.aspect;
  pvRefreshLighting(E);
  pvRefreshTrack(E);
  pvUpdateRenderState(E.n);
}

function pvCopyVariant(E) {
  if (E.otherScene || E.frameSave || E.motionPending || E.route?.pending) return;
  pvEndDrag(E,false);
  E.otherScene=structuredClone(E.scene);
  pvSelectVariant(E,"B");
}

function pvAdoptVariant(E) {
  if (E.variant!=="B" || E.frameSave || E.motionPending || E.route?.pending) return;
  pvPause(E);
  pvEndDrag(E,false);
  E.variant="A";
  pvRefreshVariantScene(E);
  pvStatus(OneShotI18n.t("已采用方案 B，原方案保留为备选。"));
}

function pvRequirePrimary(E) {
  if (E.variant!=="B") return true;
  pvStatus(OneShotI18n.t("请先采用备选方案，再更新关键帧或生成预演。"));
  return false;
}
