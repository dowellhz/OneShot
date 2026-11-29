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
   return JSON.stringify({ids:[image.id,video.id,audio.id],selected,draft,payload,promptOpen,afterRemoval,cleared,reselected,
    pinned:curV(image).ref});
  } finally {
   Object.assign(AC,{board:saved.board,session:saved.session,refs:saved.refs,referencePins:saved.pins});
   acCanvasReferenceSelection=saved.selection;
   acCanvasReferenceFollow=saved.follow;
   restore(before);
  }
 })()`);
 const {ids,selected,draft,payload,pinned,promptOpen,afterRemoval,cleared,reselected}=JSON.parse(result);
 equal(selected,ids);
 equal(draft,ids);
 equal(payload.selected,ids);
 equal(payload.selected_versions,[{node_id:ids[0],ref:pinned}]);
 equal(promptOpen,false);
 equal(afterRemoval,ids.slice(0,2));
 equal(cleared,[ids[0]]);
 equal(reselected,ids);
 console.log("Assistant selection passed: mixed video and audio, pinned draft, manual removal, and re-selection.");
};
