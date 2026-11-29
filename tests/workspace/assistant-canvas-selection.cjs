"use strict";

module.exports = async function assistantCanvasSelection({equal,evaluate}) {
 const result = await evaluate(`(async () => {
  const before=snap(), saved={board:AC.board,session:AC.session,refs:AC.refs,pins:AC.referencePins,
   selection:acCanvasReferenceSelection,follow:acCanvasReferenceFollow};
  try {
   AC.board=boardId;AC.session="draft-chat";AC.referencePins=new Map();
   const image=node("n1"), video=addNode("video",640,240,{});
   const audio=addNode("audio",640,480,{});
   AC.refs=[image.id];
   AC.referencePins.set(image.id,{ref:curV(image).ref,name:image.name});
   sel.clear();acResetCanvasReferences();
   const shown=()=>$$(".ac-ref [data-remove]",$("#acRefs")).map(el=>el.dataset.remove);
   sel=new Set([video.id,audio.id]);updateSel();
   const selected=shown(), draft=acComposerDraft().refs;
   const payload=acComposeMessage("把音频用在选中的视频").payload;
   const promptOpen=$("#pp").classList.contains("on");
   $("[data-remove='"+audio.id+"']",$("#acRefs")).click();
   updateSel();
   const afterRemoval=shown();
   sel.clear();updateSel();
   const cleared=shown();
   sel=new Set([video.id,audio.id]);updateSel();
   const reselected=shown();
   $("#acInput").click();
   const afterComposerClick=[...sel];
   const message=document.createElement("p");
   message.textContent="Assistant message";
   $("#acMessages").append(message);
   message.click();
   message.remove();
   const afterMessageClick={selection:[...sel],refs:shown(),toolbar:$("#ntools").classList.contains("on")};
   selectOnly(video.id);
   vp.dispatchEvent(new MouseEvent("pointerdown",{button:0,clientX:700,clientY:400,bubbles:true,cancelable:true}));
   window.dispatchEvent(new MouseEvent("pointerup",{button:0,clientX:700,clientY:400}));
   return JSON.stringify({ids:[image.id,video.id,audio.id],selected,draft,payload,promptOpen,afterRemoval,cleared,reselected,
    afterComposerClick,afterMessageClick,afterBlankClick:[...sel],pinned:curV(image).ref});
  } finally {
   Object.assign(AC,{board:saved.board,session:saved.session,refs:saved.refs,referencePins:saved.pins});
   acCanvasReferenceSelection=saved.selection;
   acCanvasReferenceFollow=saved.follow;
   restore(before);
  }
 })()`);
 const {ids,selected,draft,payload,pinned,promptOpen,afterRemoval,cleared,reselected,
  afterComposerClick,afterMessageClick,afterBlankClick}=JSON.parse(result);
 equal(selected,ids);
 equal(draft,ids);
 equal(payload.selected,ids);
 equal(payload.selected_versions,[{node_id:ids[0],ref:pinned}]);
 equal(promptOpen,false);
 equal(afterRemoval,ids.slice(0,2));
 equal(cleared,[ids[0]]);
 equal(reselected,ids);
 equal(afterComposerClick,ids.slice(1),"clicking the composer keeps the current selection available");
 equal(afterMessageClick,{selection:[],refs:[ids[0]],toolbar:false},"clicking chat history deselects canvas items and leaves pinned references");
 equal(afterBlankClick,[],"clicking the empty canvas deselects the node");
 console.log("Assistant selection passed: mixed media, pinned references, and outside-click deselection.");
};
