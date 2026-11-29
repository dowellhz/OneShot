"use strict";

function pvReviewTicks(E) {
  const end=E.scene.duration*PV_FPS, boundaries=pvStoryboardBoundaries(E.scene);
  const start=boundaries.findLast(tick=>tick<=E.tick && tick<end)??0;
  const last=(boundaries.find(tick=>tick>start)??end)-1;
  return [start,Math.round((start+last)/2),last];
}

function pvGoToTick(E,tick) {
  pvEndDrag(E,false);
  pvPause(E);
  E.contactPick=null;
  E.tick=Math.max(0,Math.min(tick,E.scene.duration*PV_FPS));
  pvRefreshFields(E);
  pvFrame(E);
}

function pvReviewImages(E) {
  const shots=new Set([E.frameTarget?.image.id]);
  for (const script of B.nodes) {
    if (script.type!=="script" || !(script.data.previs_source===E.n.id || script.data.wizard_media?.previs?.node===E.n.id)) continue;
    for (const pair of script.data.made||[]) for (const id of shotFrameIds(pair)) shots.add(id);
  }
  return B.nodes.filter(node=>node.type==="image").flatMap(image=>image.versions.flatMap((version,index)=>{
    if (!version?.url || !version.ref || version.source==="previs-frame") return [];
    const linked=shots.has(image.id) || version.previs_frame?.source_node===E.n.id;
    const key=image.id+":"+index;
    const origin=version.previs_frame ?? (linked?pvFrameOrigin(image,image.versions.slice(0,index).findLast(item=>
      item.source==="previs-frame" && item.previs_frame?.source_node===E.n.id)??version):null);
    return [{key,image,version,index,linked,tick:origin?.source_node===E.n.id?origin.tick:null}];
  })).sort((a,b)=>Number(b.linked)-Number(a.linked));
}

function pvRefreshReview(E) {
  const panel=pvElement("[data-pv-review]");
  if (!panel.open || E.playing || E.drag || E.planPan || E.contactDrag) return;
  const ticks=pvReviewTicks(E), [w,h]=PV_SIZE[E.scene.aspect];
  const sized=canvas=>{
    const width=Math.round(w/2),height=Math.round(h/2);
    if (canvas.width!==width || canvas.height!==height) {canvas.width=width;canvas.height=height;}
    return canvas;
  };
  $$("[data-pv-review-jump]",panel).forEach((button,index)=>{
    const tick=ticks[index];
    button.querySelector("time").textContent=pvTime(tick);
    button.onclick=()=>pvGoToTick(E,tick);
    const frame=sized(button.querySelector("canvas"));
    pvPaint(frame,E.scene,tick,null,{composition:true});
  });
  const onion=pvElement("[data-pv-review-onion]");
  const ghost=sized(pvElement("[data-pv-onion-view]"));
  ghost.hidden=!onion.checked;
  if (onion.checked) {
    const camera=pvCameraAt(E.scene,E.tick),ctx=ghost.getContext("2d");
    pvPaint(ghost,E.scene,E.tick,null,{composition:true,camera});
    for (const [tick,tint] of [[ticks[0],[.58,.82,1]],[ticks[2],[1,.66,.35]]]) {
      if (tick===E.tick) continue;
      ctx.globalAlpha=.38;
      pvPaint(ghost,E.scene,tick,null,{composition:true,camera,transparent:true,tint});
    }
    ctx.globalAlpha=1;
  }
  const picker=pvElement("[data-pv-review-image]"), images=pvReviewImages(E);
  const options=images.map(image=>image.key+":"+image.image.name+":"+image.linked).join("\n");
  if (E.reviewOptions!==options || picker.options.length===0) {
    picker.replaceChildren(new Option(OneShotI18n.t("选择生成的关键帧"),""),
      ...images.map(entry=>new Option((entry.linked?"★ ":"")+entry.image.name+" · "+(entry.index+1),entry.key)));
    E.reviewOptions=options;
  }
  const selected=images.find(item=>item.key===E.reviewImage);
  picker.value=selected?.key??"";
  pvElement("[data-pv-review-result]").hidden=!selected;
  if (!selected) return;
  const time=Number.isInteger(selected.tick)?Math.min(selected.tick,E.scene.duration*PV_FPS):E.tick;
  pvElement("[data-pv-review-source]").textContent=OneShotI18n.t(Number.isInteger(selected.tick)?"按关联白模帧对照":"按当前白模时间对照")+" · "+pvTime(time);
  const image=pvElement("[data-pv-review-generated]");
  if (image.getAttribute("src")!==selected.version.url) image.setAttribute("src",selected.version.url);
  pvPaint(sized(pvElement("[data-pv-review-blockout]")),E.scene,time,null,{composition:true});
}
