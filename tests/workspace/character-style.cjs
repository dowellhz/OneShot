"use strict";

module.exports = async function characterStyle(workspace) {
 const { assert, equal, evaluate, ready, recipes, w, englishSmoke } = workspace;
 const entry = englishSmoke ? 'Character styling' : '人物造型';
 const invalid = englishSmoke ? 'Enter a style description or add a reference image' : '请输入造型描述或添加参考图';
 evaluate(`const styleVersion=filename=>{const ref='output:h3studio/'+filename;return {ref,url:ewRefUrl(ref),w:512,h:384};};
  const stylePortrait=addNode('image',220,180,{}, {name:'Style portrait',versions:[styleVersion('style-portrait.png')],cur:0});
  const styleCoat=addNode('image',480,180,{}, {name:'Jacket <A>',versions:[styleVersion('style-jacket.png'),styleVersion('style-jacket-new.png')],cur:0});
  selectOnly(stylePortrait.id);
  ctxMenu({target:els.get(stylePortrait.id),clientX:100,clientY:100});`);
 assert.equal(evaluate(`$('#ctxMenu [data-a="character-style"]').textContent.trim()`), entry);
 evaluate(`$('#ctxMenu [data-a="character-style"]').click()`);
 await ready(`IMAGE_EDITOR?.mode==='character-style' && !IMAGE_EDITOR.loading`, 'opens from the image context menu');
 assert.equal(evaluate(`$('#ieStyleKind option[value="outfit"]').textContent`), englishSmoke ? 'Change outfit' : '换服装');
 assert.equal(evaluate(`$('#ieStylePreview').alt`), englishSmoke ? 'Style reference preview' : '造型参考图预览');
 assert.equal(evaluate(`$('#ieGenerate').textContent`), englishSmoke ? 'Generate new version' : '生成新版本');
 await evaluate('ieGenerate()');
 assert.equal(evaluate(`$('#ieStatusText').textContent`), invalid);
 evaluate(`$('#ieStyleKind').value='outfit';$('#ieStyleKind').dispatchEvent(new Event('change',{bubbles:true}));
  $('#ieStyleReference').value=styleCoat.versions[0].ref;
  $('#ieStyleReference').dispatchEvent(new Event('change',{bubbles:true}));`);
 assert.equal(evaluate(`$('#ieStyleReference').selectedOptions[0].textContent`), `Jacket <A> · ${englishSmoke ? 'Version' : '版本'} 1`);
 assert.equal(evaluate(`$('#ieStyleScopeNote').hidden`),false);
 await evaluate('ieGenerate()');
 await ready('stylePortrait.versions.length===2 && !IMAGE_EDITOR.loading', 'the model locates a style edit without a selection',350);
 assert.equal(recipes.at(-1).mode,'whole');
 assert.ok(!Object.hasOwn(recipes.at(-1),'mask') && !Object.hasOwn(recipes.at(-1),'character_selection'));
 await evaluate(`$('#ieReuse').onclick()`);
 assert.equal(evaluate('IMAGE_EDITOR.strokes.length'),0,'a whole-image recipe restores without a selection');
 evaluate(`$('[data-tool=rect]').click();
  { const canvas=$('.ie-canvas'), r=canvas.getBoundingClientRect(), {tx,ty,scale}=IMAGE_EDITOR.view;
    const pointer=(type,x,y)=>canvas.dispatchEvent(new MouseEvent(type,{button:0,clientX:r.left+tx+x*scale,clientY:r.top+ty+y*scale}));
    pointer('pointerdown',60,80);pointer('pointermove',220,270);pointer('pointerup',220,270); }
  switchVersion(styleCoat,1);
  closeImageEditor();`);
 await evaluate('openImageEditor(stylePortrait)');
 equal(evaluate(`[IMAGE_EDITOR.mode,$('#ieStyleKind').value,$('#ieStyleReference').value,IMAGE_EDITOR.strokes[0]?.tool]`),
  ['character-style','outfit','output:h3studio/style-jacket.png','rect'], 'the selection and pinned version survive reopening');
 w.__failNext = true;
 await evaluate('ieGenerate()');
 assert.equal(evaluate('stylePortrait.versions.length'),2);
 equal(evaluate(`[$('#ieStyleReference').value,IMAGE_EDITOR.strokes.length]`), ['output:h3studio/style-jacket.png',1], 'failed submission preserves input');
 await evaluate('ieGenerate()');
 await ready('stylePortrait.versions.length===3 && !IMAGE_EDITOR.loading', 'the result is appended to the image node',350);
 const recipe = recipes.at(-1);
 assert.equal(recipe.character_style,'outfit');
 assert.equal(recipe.backend,'h3');
 assert.equal(recipe.mode,'region');
 assert.equal(recipe.prompt,'');
 assert.ok(recipe.mask);
 assert.deepEqual(recipe.images,[{ref:'output:h3studio/style-jacket.png',name:'Jacket <A>',version:1}]);
 assert.equal(evaluate('stylePortrait.versions[0].ref'),recipe.ref);
 await evaluate(`$('#ieReuse').onclick()`);
 equal(evaluate(`[IMAGE_EDITOR.mode,$('#ieStyleReference').value,$('#ieSeed').value,IMAGE_EDITOR.strokes[0]?.luminance]`),
  ['character-style','output:h3studio/style-jacket.png','111',true]);
 evaluate(`$('#ieStyleKind').value='hair';$('#ieStyleKind').dispatchEvent(new Event('change',{bubbles:true}));
  $('#ieStyleReference').value='';$('#ieStyleReference').dispatchEvent(new Event('change',{bubbles:true}));
  $('#ieStyleDescription').value='齐肩卷发';
  Object.defineProperty($('#ieStyleFile'),'files',{configurable:true,value:[new File(['hair'],'style-hair.png',{type:'image/png'})]});`);
 await evaluate(`$('#ieStyleFile').onchange()`);
 assert.ok(evaluate(`$('#ieStyleReference').value.startsWith('input:h3studio/')`));
 assert.equal(evaluate(`$('#ieStyleReference').selectedOptions[0].textContent`),'style-hair.png');
 assert.equal(evaluate(`$('#ieStyleDescription').value`),'齐肩卷发');
 await ready(`!$('#ieStyleSelect').disabled`, 'automatic selection is available');
 assert.equal(evaluate(`$('#ieStyleSelect').textContent`), englishSmoke ? 'Select hair automatically' : '自动选头发');
 await evaluate(`$('#ieStyleSelect').onclick()`);
 assert.equal(w.__styleSelections[0].kind,'hair');
 assert.equal(evaluate(`$('#ieProtectFace').disabled`),false);
 evaluate(`$('#ieStyleRadius').value=28;$('#ieProtectFace').click()`);
 await evaluate(`$('#ieStyleExpand').onclick()`);
 assert.equal(w.__styleSelections[1].radius,28);
 assert.ok(w.__styleSelections[1].mask);
 evaluate(`$('#ieUndoMask').click()`);
 assert.equal(evaluate(`IMAGE_EDITOR.strokes.at(-1).ref`),'output:h3studio/style-auto.png');
 evaluate(`$('#ieRedoMask').click();closeImageEditor()`);
 await evaluate('openImageEditor(stylePortrait)');
 equal(evaluate(`[$('#ieStyleRadius').value,$('#ieProtectFace').checked,$('#ieProtectSkin').checked,IMAGE_EDITOR.strokes.at(-1).ref]`),
  ['28',false,true,'output:h3studio/style-expanded.png'], 'expansion and protections survive reopening');
 await evaluate('ieGenerate()');
 await ready('stylePortrait.versions.length===4 && !IMAGE_EDITOR.loading', 'the protected edit becomes a new version',350);
 assert.deepEqual(recipes.at(-1).character_selection,{radius:28,protect_face:false,protect_skin:true,
  face_ref:'output:h3studio/style-face.png',skin_ref:'output:h3studio/style-skin.png'});
 await evaluate(`$('#ieReuse').onclick()`);
 equal(evaluate(`[$('#ieStyleRadius').value,$('#ieProtectFace').checked,$('#ieProtectSkin').checked,characterSelectionRegions(IMAGE_EDITOR).face_ref]`),
  ['28',false,true,'output:h3studio/style-face.png']);
 evaluate('closeImageEditor();');
 console.log('Character styling passed: menu, pinned reference, recovery, upload, automatic selection, expansion, undo, and draft and version protection.');
};
