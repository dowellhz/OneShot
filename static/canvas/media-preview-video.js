"use strict";

function lightVideoPlaybackControls() {
  return OneShotI18n.html`<button type="button" data-light-video-compatible aria-pressed="false">兼容播放</button>
    ${document.fullscreenEnabled ? OneShotI18n.html`<button type="button" data-light-video-fullscreen aria-pressed="false">浏览器全屏</button>` : ""}`;
}

function bindLightVideoPlayback(overlay) {
  const player=$(".light-stage video",overlay), stage=player?.parentElement;
  const compatible=$("[data-light-video-compatible]",overlay), full=$("[data-light-video-fullscreen]",overlay);
  if (!player || !compatible) return;
  const scope=new AbortController();
  let stopMirror=null;
  function setCompatibility(enabled) {
    stopMirror?.();
    stopMirror=enabled?mirrorVideoFrames(player,stage):null;
    lightState.compatiblePlayback=!!stopMirror;
    compatible.setAttribute("aria-pressed",String(!!stopMirror));
  }
  compatible.onclick=()=>setCompatibility(!stopMirror);
  if (lightState.compatiblePlayback) setCompatibility(true);
  if (full) {
    const sync=()=>full.setAttribute("aria-pressed",String(document.fullscreenElement===overlay));
    document.addEventListener("fullscreenchange",sync,{signal:scope.signal});
    sync();
    full.onclick=async()=>{
      try {
        if (document.fullscreenElement===overlay) await document.exitFullscreen();
        else await overlay.requestFullscreen();
      } catch {
        $(".light-status",overlay).textContent=OneShotI18n.t("浏览器未能进入全屏，仍可在此预览。");
      }
    };
  }
  overlay._disposeVideoPlayback=()=>{
    scope.abort();
    stopMirror?.();
    overlay._disposeVideoPlayback=null;
  };
}

function mirrorVideoFrames(player,stage) {
  const canvas=document.createElement("canvas"), ctx=canvas.getContext("2d");
  if (!ctx) return null;
  canvas.className="light-video-mirror";
  canvas.setAttribute("aria-hidden","true");
  stage.append(canvas);
  const scope=new AbortController();
  let pending=null, lastPaint=-Infinity;
  const place=()=>{
    const view=stage.getBoundingClientRect(), bounds=player.getBoundingClientRect();
    Object.assign(canvas.style,{left:`${bounds.left-view.left}px`,top:`${bounds.top-view.top}px`,
      width:`${bounds.width}px`,height:`${bounds.height}px`});
  };
  const paint=()=>{
    if (player.readyState<2 || !player.videoWidth || !player.videoHeight) return;
    const scale=Math.min(1,1920/player.videoWidth,1080/player.videoHeight);
    const width=Math.round(player.videoWidth*scale), height=Math.round(player.videoHeight*scale);
    if (width!==canvas.width || height!==canvas.height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.drawImage(player,0,0,width,height);
  };
  const schedule=()=>{
    if (pending!==null || player.paused || player.ended) return;
    const tick=now=>{
      pending=null;
      if (now-lastPaint>=30) { paint(); lastPaint=now; }
      schedule();
    };
    pending=requestAnimationFrame(tick);
  };
  const observer=new ResizeObserver(place);
  observer.observe(player);
  observer.observe(stage);
  player.addEventListener("play",schedule,{signal:scope.signal});
  for (const event of ["loadeddata","seeked","pause"]) player.addEventListener(event,paint,{signal:scope.signal});
  place();paint();schedule();
  return ()=>{
    scope.abort();
    observer.disconnect();
    if (pending!==null) cancelAnimationFrame(pending);
    canvas.remove();
  };
}
