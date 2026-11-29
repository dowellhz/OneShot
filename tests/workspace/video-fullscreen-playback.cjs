"use strict";

module.exports = async function videoFullscreenPlayback({assert,equal,evaluate,w}) {
  const before=evaluate("snap()");
  const prototype=w.HTMLMediaElement.prototype;
  const originals=Object.fromEntries(["paused","readyState","play","pause"].map(key=>[key,Object.getOwnPropertyDescriptor(prototype,key)]));
  const fullscreen=Object.getOwnPropertyDescriptor(w.document,"fullscreenElement");
  Object.defineProperties(prototype,{
    paused:{configurable:true,get(){return this._paused ?? true;}},
    readyState:{configurable:true,get(){return this._readyState ?? 1;}},
    play:{configurable:true,value(){this._paused=false;return Promise.resolve();}},
    pause:{configurable:true,value(){this._paused=true;}},
  });
  try {
    const result=evaluate(`(()=>{
      const item=addNode("video",0,0);
      item.versions=[{ref:"output:h3studio/fullscreen.mp4",url:"/media?ref=fullscreen",w:640,h:360,seconds:10}];
      item.cur=0; render(item);
      const player=$("video.m",els.get(item.id));
      Object.assign(player,{currentTime:4,muted:true,volume:.4,playbackRate:1.5});
      player.play();
      Object.defineProperty(document,"fullscreenElement",{configurable:true,value:player});
      render(item); rebuild();
      const survives=player===$("video.m",els.get(item.id)) && player.isConnected;
      player.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));
      const nativeStayedOpen=!lightState;
      delete document.fullscreenElement;
      $("[data-node-video-expand]",els.get(item.id)).click();
      const opened=$(".light-stage video");
      const entered=[opened.currentTime,opened.paused,opened.muted,opened.volume,opened.playbackRate,player.paused];
      const compatibility=$("[data-light-video-compatible]");
      compatibility.click();
      const mirror=$(".light-video-mirror");
      const separate=!!mirror && compatibility.getAttribute("aria-pressed")==="true" &&
        !world.contains(opened) && player.getAttribute("controlslist")==="nofullscreen";
      opened.currentTime=7; opened.volume=.7; opened.pause();
      closeLightbox();
      const disposed=!mirror?.isConnected;
      const returned=[player.currentTime,player.paused,player.muted,player.volume,player.playbackRate];
      nodeAction(item,"full");
      const pausedPreview=$(".light-stage video").paused;
      closeLightbox();
      item.versions.push({...item.versions[0],ref:"output:h3studio/other.mp4",url:"/media?ref=other"});
      item.cur=1; render(item);
      const changed=player!==$("video.m",els.get(item.id));
      return {survives,nativeStayedOpen,entered,returned,pausedPreview,changed,separate,disposed};
    })()`);
    assert(result.survives && result.nativeStayedOpen,"native fullscreen keeps the same video connected through canvas updates");
    equal(result.entered,[4,false,true,.4,1.5,true],"large preview carries playback and pauses the inline player");
    equal(result.returned,[7,true,true,.7,1.5],"closing the preview returns the updated playback state");
    assert(result.separate && result.disposed,"the large player can draw video through a separate canvas and disposes it on close");
    assert(result.pausedPreview && result.changed,"a paused video stays paused, and a version change loads the new file");
    console.log("Fullscreen playback passed: stable native player and two-way playback state handoff.");
  } finally {
    evaluate("closeLightbox()");
    Object.defineProperties(prototype,originals);
    if (fullscreen) Object.defineProperty(w.document,"fullscreenElement",fullscreen);
    else delete w.document.fullscreenElement;
    evaluate("restore("+JSON.stringify(before)+")");
  }
};
