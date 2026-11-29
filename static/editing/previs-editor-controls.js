"use strict";

function initPrevis() {
  const params=Object.entries(PV_PARAMS).flatMap(([owner,fields])=>fields.map(([key,label])=>{
    const min=owner==="size" ? .1 : key==="fov" ? 18 : key==="yaw" ? -360 : -50;
    const max=owner==="size"?20:key==="fov"?95:key==="yaw"?360:50;
    return `<label>${label}<input type="number" min="${min}" max="${max}" step=".1" data-owner="${owner}" data-pv-param="${key}"></label>`;
  })).join("");
  const lightControls=Object.entries(PV_LIGHT_LIMITS).map(([key,[min,max]])=>
    `<label>${PV_LIGHT_LABELS[key]}<input type="number" min="${min}" max="${max}" step="${max>2?1:.05}" data-pv-light-value="${key}"></label>`).join("");
  document.body.insertAdjacentHTML("beforeend",OneShotI18n.html`<dialog id="previsEditor" aria-labelledby="pvTitle">
    <header class="pv-head"><div><strong id="pvTitle">3D 白模预演</strong><span data-pv-heading></span></div>
      <button type="button" data-pv-render>渲染预演</button><button type="button" data-pv-use hidden>用作动作参考</button>
      <button type="button" data-pv-batch-stop hidden>停止后续渲染</button><button type="button" data-pv-close>保存并关闭</button></header>
    <fieldset><div class="pv-layout">
      <section class="pv-stage"><div class="pv-controls">
        <div class="pv-views" role="group" aria-label="白模视图">
          <button type="button" data-pv-view="camera" aria-pressed="true">机位预览</button>
          <button type="button" data-pv-view="plan" aria-pressed="false">俯视摆位</button>
          <button type="button" data-pv-view="free" aria-pressed="false">自由视图</button>
        </div>
        <label>画幅<select data-pv-aspect><option>16:9</option><option>9:16</option><option>1:1</option></select></label>
        <label>时长<input type="number" min="2" max="14" step="1" data-pv-duration> 秒</label>
      </div><div class="pv-viewports">
        <canvas data-pv-viewport aria-label="白模场景预览"></canvas>
        <figure data-pv-live-camera hidden><figcaption>实时机位预览</figcaption><canvas aria-label="实时机位预览"></canvas></figure>
      </div>
      <div class="pv-controls pv-plan-controls" data-pv-plan-controls hidden>
        <div class="pv-views" role="group" aria-label="俯视图缩放">
          <button type="button" data-pv-plan-scale="out" aria-label="缩小" title="缩小">−</button>
          <output data-pv-plan-zoom>100%</output>
          <button type="button" data-pv-plan-scale="in" aria-label="放大" title="放大">+</button>
        </div>
        <button type="button" data-pv-plan-fit>适应全景</button>
        <button type="button" data-pv-plan-focus>聚焦选中项</button>
        <button type="button" data-pv-plan-pan aria-pressed="false">平移视图</button>
        <button type="button" data-pv-snap aria-pressed="false" title="按 0.25 米吸附到网格">网格吸附</button>
      </div>
      <p class="pv-plan-hint" data-pv-plan-hint hidden>滚轮缩放，中键或按住 Alt 拖动画面。直接拖动人物、道具或机位调整摆位。</p>
      <div class="pv-controls pv-free-controls" data-pv-free-controls hidden>
        <span>拖动或方向键转向，WASD 移动，Q/E 升降</span>
        <button type="button" data-pv-free-reset>回到当前机位</button>
        <button type="button" data-pv-free-capture>截图到画布</button>
        <button type="button" data-pv-free-adopt>设为当前机位</button>
      </div>
      <div class="pv-controls pv-timeline"><button type="button" data-pv-play>播放</button>
        <input type="range" min="0" max="96" step="1" data-pv-scrub aria-label="预演时间轴">
        <output data-pv-time></output></div>
      <details class="pv-review" data-pv-review>
        <summary>关键帧与构图对照</summary>
        <div class="pv-review-frames">${["首帧","中帧","尾帧"].map((label,index)=>
          `<button type="button" data-pv-review-jump="${index}"><canvas></canvas><span>${label} <time></time></span></button>`).join("")}</div>
        <label class="pv-review-option"><input type="checkbox" data-pv-review-onion>显示首尾帧叠影</label>
        <canvas data-pv-onion-view hidden></canvas>
        <label class="pv-review-option">生成关键帧<select data-pv-review-image></select></label>
        <div data-pv-review-result hidden><p data-pv-review-source></p>
          <div class="pv-review-pair"><figure><figcaption>白模构图</figcaption><canvas data-pv-review-blockout></canvas></figure>
            <figure><figcaption>生成关键帧</figcaption><img data-pv-review-generated alt="生成关键帧"></figure></div>
        </div>
      </details>
      <div class="pv-controls pv-variants" role="group" aria-label="白模构图方案">
        <div class="pv-views"><button type="button" data-pv-variant="A" aria-pressed="true">方案 A</button>
          <button type="button" data-pv-variant="B" aria-pressed="false">方案 B</button></div>
        <button type="button" data-pv-variant-copy>复制为方案 B</button>
        <button type="button" data-pv-variant-adopt hidden>采用方案 B</button>
      </div>
      <p class="pv-plan-hint" data-pv-variant-hint hidden>备选方案可编辑和预览。采用后可更新关键帧。</p>
      <div class="pv-controls"><button type="button" data-pv-update-frame hidden>更新此帧构图</button>
        <button type="button" data-pv-retry-save hidden>重试保存</button>
        <button type="button" data-pv-frame-canvas>机位帧放入画布</button>
        <button type="button" data-pv-frame-download>下载机位帧 PNG</button>
        <button type="button" data-pv-storyboard>按切点创建分镜</button>
        <button type="button" data-pv-batch-open hidden>批量绑定动作</button>
        <button type="button" data-pv-scene-download>导出场景 GLB</button></div>
      <div class="pv-controls pv-shot-controls" data-pv-shot-render-tools hidden>
        <label>镜头<select data-pv-shot-range></select></label><button type="button" data-pv-render-shot>渲染这一镜</button></div>
      <div class="pv-controls pv-shot-controls" data-pv-shot-guide hidden>
        <label>分镜视频<select data-pv-guide-target></select></label><button type="button" data-pv-apply-shot-guide>绑定本镜动作</button></div>
      <section data-pv-batch-panel class="pv-batch-panel" aria-label="批量绑定白模动作" hidden>
        <label>分镜<select data-pv-batch-script></select></label><ol data-pv-batch-rows></ol>
        <div class="pv-controls"><button type="button" data-pv-batch-hide>收起</button>
          <button type="button" data-pv-batch-confirm>确认渲染并绑定</button></div>
      </section>
      <div class="pv-keys" data-pv-keys aria-label="当前轨道的关键帧"></div></section>
      <section class="pv-inspector">
        <div class="pv-object-picker">
          <strong>场景物件</strong>
          <p>按住 Shift 点选多个物件。</p>
          <div data-pv-objects class="pv-object-list" role="group" aria-label="场景物件"></div>
          <div class="pv-controls">
            <button type="button" data-pv-group>成组</button><button type="button" data-pv-ungroup>取消成组</button>
            <button type="button" data-pv-lock>锁定所选</button>
            <button type="button" data-pv-floor>落地</button><button type="button" data-pv-surface>贴合顶面</button>
            <button type="button" data-pv-placement-undo>撤销上次摆位</button>
          </div>
          <label class="pv-wide pv-group-name" hidden>组合名<input maxlength="40" data-pv-group-name></label>
          <label class="pv-wide pv-group-name">摆位范围<select data-pv-placement-scope>
            <option value="current">只改当前帧</option><option value="after">从此帧起</option><option value="whole">整镜一起改</option>
          </select></label>
        </div>
        <label class="pv-wide">轨道<select data-pv-track></select></label>
        <div class="pv-controls"><select data-pv-add-kind aria-label="新增物体类型">${Object.entries(PV_SHAPES).map(([shape,label])=>`<option value="${shape}">${label}</option>`).join("")}</select>
          <button type="button" data-pv-add-object>添加物体</button><button type="button" data-pv-import-model>导入 3D 模型</button>
          <input type="file" data-pv-model-file accept=".glb,.gltf,.bin,application/octet-stream" multiple hidden><button type="button" data-pv-delete-object hidden>移除物体</button></div>
        <label class="pv-wide" hidden>物体名<input maxlength="40" data-pv-name></label>
        <label class="pv-wide" data-pv-shape hidden>形状<select data-pv-kind>${Object.entries(PV_SHAPES).map(([shape,label])=>`<option value="${shape}">${label}</option>`).join("")}</select></label>
        <div class="pv-fields">${params}</div>
        <details class="pv-acting" data-pv-acting-pose hidden><summary>角色姿势和接触点</summary>
          <div class="pv-controls"><select data-pv-stance aria-label="角色姿势">
            <option value="stand">站立</option><option value="sit">坐下</option><option value="reach">伸手</option>
            <option value="hold">握住</option><option value="bend">弯腰</option></select>
            <button type="button" data-pv-set-stance data-pv-acting-edit>应用姿势</button></div>
          <label class="pv-wide">手脚目标<select data-pv-joint>${Object.entries(PV_JOINT_LABELS).map(([key,label])=>
            `<option value="${key}">${label}</option>`).join("")}</select></label>
          <div class="pv-fields"><label>X<input type="number" step=".01" data-pv-contact="x"></label>
            <label>高度<input type="number" step=".01" data-pv-contact="y"></label>
            <label>Z<input type="number" step=".01" data-pv-contact="z"></label></div>
          <div class="pv-controls"><button type="button" data-pv-set-contact data-pv-acting-edit>设置接触点</button>
            <button type="button" data-pv-pick-contact data-pv-acting-edit aria-pressed="false">俯视图点选</button></div>
        </details>
        <details class="pv-acting" data-pv-acting-prop hidden><summary>道具绑定与交接</summary>
          <label class="pv-wide">持有角色<select data-pv-carrier></select></label>
          <label class="pv-wide">跟随手部<select data-pv-carrier-joint><option value="leftHand">左手</option><option value="rightHand">右手</option></select></label>
          <div class="pv-controls"><button type="button" data-pv-bind>此帧绑定或交接</button>
            <button type="button" data-pv-release>此帧放手</button><button type="button" data-pv-clear-attachment>移除此帧事件</button></div>
          <div class="pv-keys" data-pv-attachment-events></div>
        </details>
        <div class="pv-controls"><button type="button" data-pv-key-add>添加关键帧</button><button type="button" data-pv-key-delete>移除此帧</button>
          <label>过渡<select data-pv-ease><option value="linear">匀速</option><option value="smooth">平滑</option><option value="cut">硬切</option></select></label></div>
        <div class="pv-controls pv-cut-tools" data-pv-cut-tools>
          <label>切镜构图<select data-pv-cut-source></select></label>
          <button type="button" data-pv-add-cut>添加切镜</button></div>
        <details data-pv-lighting>
          <summary>场景灯光</summary>
          <label class="pv-wide">预设<select data-pv-light-preset><option value="off">默认白模</option>
            ${Object.entries(PV_LIGHT_PRESETS).map(([id,preset])=>`<option value="${id}">${preset.label}</option>`).join("")}
            <option value="custom" disabled>自定义</option></select></label>
          <div data-pv-light-fields hidden>
            <div class="pv-fields">${lightControls}</div>
            <label class="pv-wide">色调<select data-pv-light-tone><option value="neutral">中性</option><option value="warm">暖光</option><option value="cool">冷光</option></select></label>
          </div>
        </details>
        <details data-pv-motion><summary>运镜预设</summary>
          <label class="pv-wide">方式<select data-pv-motion-mode>${Object.entries(PV_MOVES).map(([id,label])=>`<option value="${id}">${label}</option>`).join("")}</select></label>
          <p>起点用当前播放头 <output data-pv-motion-start></output></p>
          <label class="pv-wide">结束秒数<input type="number" min="0" step="any" data-pv-motion-end></label>
          <label class="pv-wide"><span data-pv-motion-unit>距离（米）</span><input type="number" min=".1" max="20" step="any" data-pv-motion-amount></label>
          <label class="pv-wide" hidden>跟拍目标<select data-pv-motion-target></select></label>
          <p data-pv-motion-segment></p>
          <div class="pv-controls"><button type="button" data-pv-motion-apply>应用运镜</button>
            <button type="button" data-pv-motion-undo>撤销本次运镜</button></div>
        </details>
        <div class="pv-route"><div class="pv-controls"><button type="button" data-pv-route-start>绘制走位</button>
          <button type="button" data-pv-route-undo disabled>撤销本次走位</button></div>
          <div data-pv-route-tools hidden><p data-pv-route-info></p>
            <label class="pv-wide">结束秒数<input type="number" min="0" step="any" data-pv-route-end></label>
            <div class="pv-controls"><button type="button" data-pv-route-pop>删除上一点</button>
              <button type="button" data-pv-route-apply>应用路线</button><button type="button" data-pv-route-cancel>取消路线</button></div>
          </div>
        </div>
      </section></div></fieldset>
    <div data-pv-status role="status"></div><button type="button" data-pv-discard hidden>关闭并放弃本次编辑</button></dialog>`);
  const panel=$("#previsEditor"), canvas=pvElement("canvas");
  panel.addEventListener("keydown",ev=>{
    ev.stopPropagation();
    const E=PV.editor;
    if (E && !E.sending && !E.guideBatch && ev.target.closest?.("[data-pv-object-id]") &&
        !ev.altKey && !ev.ctrlKey && !ev.metaKey && pvNudgePlacement(E,ev)) ev.preventDefault();
  });
  panel.addEventListener("cancel", ev=>{ev.preventDefault();closePrevis();});
  pvBindCanvas(canvas);
  const on=(selector,key,fn)=>{pvElement(selector)[key]=event=>{const E=PV.editor;if(E&&!E.sending&&!E.guideBatch)fn(E,event);};};
  on("[data-pv-render]","onclick",E=>pvRender(E));
  on("[data-pv-shot-range]","onchange",(E,ev)=>{
    pvPause(E);
    E.tick=JSON.parse(ev.target.value)[0];
    pvRefreshFields(E);pvFrame(E);
  });
  on("[data-pv-render-shot]","onclick",E=>{
    const value=pvElement("[data-pv-shot-range]").value;
    if(value)pvRender(E,JSON.parse(value));
  });
  on("[data-pv-apply-shot-guide]","onclick",pvAttachShotGuide);
  on("[data-pv-batch-open]","onclick",pvPreviewGuideBatch);
  on("[data-pv-batch-script]","onchange",pvPreviewGuideBatch);
  on("[data-pv-batch-hide]","onclick",()=>{pvElement("[data-pv-batch-panel]").hidden=true;});
  on("[data-pv-batch-confirm]","onclick",pvRunGuideBatch);
  pvElement("[data-pv-batch-stop]").onclick=()=>{
    const E=PV.editor;
    if(!E?.guideBatch)return;
    E.guideBatch.stopping=true;
    pvUpdateRenderState(E.n);
    pvStatus("当前镜头将完成，后续镜头停止提交。");
  };
  on("[data-pv-use]","onclick",E=>{if(closePrevis())usePrevisForVideo(E.n);});
  on("[data-pv-close]","onclick",()=>closePrevis());
  on("[data-pv-discard]","onclick",()=>closePrevis(true));
  on("[data-pv-play]","onclick",pvPlayback);
  on("[data-pv-review]","ontoggle",pvRefreshReview);
  on("[data-pv-review-onion]","onchange",pvRefreshReview);
  on("[data-pv-review-image]","onchange",(E,ev)=>{E.reviewImage=ev.target.value;pvRefreshReview(E);});
  on("[data-pv-placement-scope]","onchange",(E,ev)=>{pvEndDrag(E,false);E.placementScope=ev.target.value;});
  on("[data-pv-set-stance]","onclick",pvSetStance);
  on("[data-pv-acting-pose]","ontoggle",pvFrame);
  on("[data-pv-joint]","onchange",E=>{pvRefreshActing(E);pvFrame(E);});
  on("[data-pv-set-contact]","onclick",E=>pvSetContact(E));
  on("[data-pv-pick-contact]","onclick",pvPickContact);
  for (const [selector,action] of [["bind","bind"],["release","release"],["clear-attachment","clear"]])
    on(`[data-pv-${selector}]`,"onclick",E=>pvEditAttachment(E,action));
  on("[data-pv-frame-canvas]","onclick",E=>pvExportFrame(E,false));
  on("[data-pv-update-frame]","onclick",pvUpdateEditedFrame);
  on("[data-pv-retry-save]","onclick",pvRetryFrameSave);
  on("[data-pv-frame-download]","onclick",E=>pvExportFrame(E,true));
  on("[data-pv-free-reset]","onclick",E=>{pvResetFreeView(E);canvas.focus();});
  on("[data-pv-free-capture]","onclick",E=>pvExportFrame(E,false,true));
  on("[data-pv-free-adopt]","onclick",pvAdoptFreeView);
  on('[data-pv-plan-scale="in"]',"onclick",E=>pvZoomPlan(E,1.5));
  on('[data-pv-plan-scale="out"]',"onclick",E=>pvZoomPlan(E,1/1.5));
  on("[data-pv-plan-fit]","onclick",E=>{pvEndDrag(E,false);E.planView=null;pvFrame(E);});
  on("[data-pv-plan-focus]","onclick",pvFocusPlan);
  on("[data-pv-plan-pan]","onclick",E=>{pvEndDrag(E,false);E.planPanMode=!E.planPanMode;pvFrame(E);});
  on("[data-pv-snap]","onclick",E=>{E.gridSnap=!E.gridSnap;pvRefreshPlacement(E);pvFrame(E);});
  on("[data-pv-group]","onclick",E=>pvEditGroup(E,"group"));
  on("[data-pv-ungroup]","onclick",E=>pvEditGroup(E,"ungroup"));
  on("[data-pv-lock]","onclick",E=>pvEditGroup(E,"lock"));
  on("[data-pv-floor]","onclick",E=>pvDropPlacement(E,false));
  on("[data-pv-surface]","onclick",E=>pvDropPlacement(E,true));
  on("[data-pv-placement-undo]","onclick",pvUndoPlacement);
  on("[data-pv-group-name]","onchange",(E,ev)=>{pvRenameGroup(E,ev.target.value);ev.target.value=pvSelectedGroup(E,pvMembers(E))?.label??"";});
  for (const side of ["A","B"]) on(`[data-pv-variant="${side}"]`,"onclick",E=>pvSelectVariant(E,side));
  on("[data-pv-variant-copy]","onclick",pvCopyVariant);
  on("[data-pv-variant-adopt]","onclick",pvAdoptVariant);
  on("[data-pv-storyboard]","onclick",pvExportStoryboard);
  on("[data-pv-scene-download]","onclick",pvDownloadScene);
  on("[data-pv-import-model]","onclick",()=>pvElement("[data-pv-model-file]").click());
  on("[data-pv-model-file]","onchange",(E,ev)=>{
    const files=[...ev.target.files];
    ev.target.value="";
    void pvImportModel(E,files);
  });
  on("[data-pv-scrub]","oninput",(E,ev)=>pvGoToTick(E,Number(ev.target.value)));
  on("[data-pv-track]","onchange",(E,ev)=>{pvPause(E);pvSelectObject(E,ev.target.value);pvRefreshTrack(E);});
  for (const view of $$("[data-pv-view]",panel)) on(`[data-pv-view="${view.dataset.pvView}"]`,"onclick",E=>pvSetView(E,view.dataset.pvView));
  on("[data-pv-aspect]","onchange",(E,ev)=>{E.scene.aspect=ev.target.value;pvFrame(E);});
  on("[data-pv-light-preset]","onchange",(E,ev)=>{
    const preset=PV_LIGHT_PRESETS[ev.target.value];
    if(preset)E.scene.lighting={...preset.settings};
    else if(ev.target.value==="off")delete E.scene.lighting;
    pvRefreshLighting(E);pvFrame(E);
  });
  function updateLight(E,key,value) {
    if(E.scene.lighting && value!==null)E.scene.lighting[key]=value;
    pvRefreshLighting(E);pvFrame(E);
  }
  for(const key of Object.keys(PV_LIGHT_LIMITS))on(`[data-pv-light-value="${key}"]`,"onchange",(E,ev)=>
    updateLight(E,key,pvNumber(ev.target)));
  on("[data-pv-light-tone]","onchange",(E,ev)=>updateLight(E,"tone",ev.target.value));
  on("[data-pv-duration]","onchange",(E,ev)=>{
    pvPause(E);
    const seconds=pvNumber(ev.target);
    if (seconds!=null) {
      E.scene.duration=Math.round(seconds);
      const end=E.scene.duration*PV_FPS;
      for (const track of [E.scene.camera,...E.scene.objects.map(o=>o.keys)]) {
        if (!track.some(k=>k.t>end)) continue;
        const atEnd=pvSample(track,end), keep=track.filter(k=>k.t<end);
        track.splice(0,track.length,...keep,{...atEnd,t:end});
      }
      pvTrimActing(E.scene,end);
      E.tick=Math.min(E.tick,end);
    }
    ev.target.value=E.scene.duration;
    pvRefreshTrack(E);
  });
  on("[data-pv-add-object]","onclick",E=>{
    if (E.scene.objects.length>=24) return pvStatus("一个场景最多包含 24 个物体。");
    pvPause(E);
    const shape=pvElement("[data-pv-add-kind]").value, id="o"+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    E.scene.objects.push({id,shape,label:PV_SHAPES[shape]+" "+(E.scene.objects.length+1),
      width:shape==="figure" ? .85 : 1,height:shape==="figure" ? 1.8 : 1,depth:shape==="figure" ? .58 : 1,
      keys:[{t:0,x:0,y:0,z:0,yaw:0,ease:"linear"}]});
    pvSelectObject(E,id);
    pvSetView(E,"plan");
    pvRefreshTrack(E);
  });
  on("[data-pv-delete-object]","onclick",E=>{
    if (!pvActive(E) || pvActive(E).locked) return;
    pvPause(E);
    E.scene.objects=E.scene.objects.filter(o=>o.id!==E.active);
    pvForgetCarrier(E.scene,E.active);
    pvTidyGroups(E);
    pvSelectObject(E,"camera");pvRefreshTrack(E);
  });
  on("[data-pv-name]","onchange",(E,ev)=>{
    const item=pvActive(E);
    if (item && !item.locked) item.label=ev.target.value.trim() || PV_SHAPES[item.shape] || "导入模型";
    pvRefreshTrack(E);
  });
  on("[data-pv-kind]","onchange",(E,ev)=>{
    const item=pvActive(E);
    if (!item || item.locked) return;
    item.shape=ev.target.value;
    if (item.shape==="figure") delete item.attachments;
    else { delete item.stances; pvForgetCarrier(E.scene,item.id); }
    pvRefreshTrack(E);
  });
  on("[data-pv-key-add]","onclick",E=>{pvPause(E);pvChangePose(E,{});});
  on("[data-pv-key-delete]","onclick",E=>{
    if (pvActive(E)?.locked) return;
    pvPause(E);
    const track=pvTrack(E),index=track.findIndex(k=>k.t===E.tick);
    if (index>=0 && track.length>1) track.splice(index,1);
    pvRefreshTrack(E);
  });
  on("[data-pv-ease]","onchange",(E,ev)=>{pvPause(E);pvChangePose(E,{ease:ev.target.value});});
  on("[data-pv-add-cut]","onclick",E=>{
    if (pvElement("[data-pv-add-cut]").disabled) return;
    pvPause(E);
    const position=pvElement("[data-pv-cut-source]").value;
    const source=position==="current"?null:E.scene.camera.find(key=>key.t===Number(position));
    const pose=source?Object.fromEntries(PV_PARAMS.camera.map(([field])=>[field,source[field]])):{};
    if (pvChangePose(E,{...pose,ease:"cut"})) pvStatus("已添加硬切，可继续调整切换后的构图。");
  });
  on("[data-pv-motion-mode]","onchange",(E,ev)=>{
    pvElement("[data-pv-motion-amount]").value=ev.target.value.startsWith("orbit")?"45":"1";
    pvRefreshMotion(E);
  });
  for (const selector of ["[data-pv-motion-end]","[data-pv-motion-amount]","[data-pv-motion-target]"]) on(selector,"oninput",pvRefreshMotion);
  on("[data-pv-motion-apply]","onclick",pvApplyMotion);
  on("[data-pv-motion-undo]","onclick",E=>{
    if (pvElement("[data-pv-motion-undo]").disabled) return;
    E.scene.camera=E.motionUndo.previous;
    E.motionUndo=null;
    pvRefreshTrack(E);
    pvStatus("已撤销本次运镜");
  });
  on("[data-pv-route-start]","onclick",pvStartRoute);
  on("[data-pv-route-end]","oninput",pvRefreshRoute);
  on("[data-pv-route-apply]","onclick",pvApplyRoute);
  on("[data-pv-route-pop]","onclick",E=>{
    if (!E.route || E.route.pending) return;
    E.route.points.pop();pvRefreshRoute(E);pvFrame(E);
  });
  on("[data-pv-route-cancel]","onclick",E=>{
    E.route=null;pvRefreshRoute(E);pvFrame(E);pvStatus("");
  });
  on("[data-pv-route-undo]","onclick",E=>{
    if (pvElement("[data-pv-route-undo]").disabled) return;
    const item=E.scene.objects.find(o=>o.id===E.routeUndo.id);
    item.keys=E.routeUndo.previous;
    E.routeUndo=null;pvRefreshTrack(E);pvStatus("已撤销本次走位");
  });
  for (const field of $$("[data-pv-param]",panel)) {
    field.onchange=()=>{
      const E=PV.editor, value=pvNumber(field), key=field.dataset.pvParam;
      if (!E) return;
      pvPause(E);
      if (value==null) {field.blur();pvRefreshFields(E);return;}
      if (field.dataset.owner==="size") {
        const item=pvActive(E);
        if (item && !item.locked) item[key]=value;
        pvFrame(E);
      } else if (["x","y","z"].includes(key)) pvSetPlacementField(E,key,value);
      else if (!pvChangePose(E,{[key]:value})) pvStatus("这条轨道已达到 32 个关键帧。");
      field.value=field.dataset.owner!=="size"?Number(pvCurrentPlacement(E)[key].toFixed(2)):value;
    };
  }
}
