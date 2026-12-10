// DOM integration checks using one workspace across the end-to-end scenarios.
"use strict";

const { boot, close } = require('./workspace_fixture.cjs');
const imageReferenceRemoval = require('./workspace/image-reference-removal.cjs');
const filmDubbing = require('./workspace/film-dubbing.cjs');
const storyDubbing = require('./workspace/story-dubbing.cjs');
const filmMusic = require('./workspace/film-music.cjs');
const wizardMedia = require('./workspace/wizard-media.cjs');
const wizardClipboard = require('./workspace/wizard-clipboard.cjs');
const wizardDirector = require('./workspace/wizard-director.cjs');
const screenplayWorkbench = require('./workspace/screenplay-workbench.cjs');
const wizardProduction = require('./workspace/wizard-production.cjs');
const wizardPrevis = require('./workspace/wizard-previs.cjs');
const wizardPrevisMotion = require('./workspace/wizard-previs-motion.cjs');
const previsPlacement = require('./workspace/previs-placement-and-alternatives.cjs');
const previsActing = require('./workspace/previs-acting-review.cjs');
const wizardCharacterReference = require('./workspace/wizard-character-reference.cjs');
const wizardSuppliedAssets = require('./workspace/wizard-supplied-assets.cjs');
const generationModelSettings = require('./workspace/version-generation-settings.cjs');
const mediaServicePicker = require('./workspace/media-service-picker.cjs');
const characterStyle = require('./workspace/character-style.cjs');

const scenarios = [
 require('./workspace/workspace-navigation.cjs'),
 require('./workspace/node-arrangement.cjs'),
 require('./workspace/assistant-edits-and-recovery.cjs'),
 require('./workspace/assistant-canvas-selection.cjs'),
 require('./workspace/memory-library.cjs'),
 require('./workspace/assistant-choices-and-archive.cjs'),
 require('./workspace/remake-review-and-localization.cjs'),
 require('./workspace/remake-corrections-and-handoff.cjs'),
 require('./workspace/workspace-import-and-projects.cjs'),
 require('./workspace/canvas-sharing-and-showcase.cjs'),
 require('./workspace/previs-camera-and-models.cjs'),
 require('./workspace/previs-lighting-and-export.cjs'),
 require('./workspace/previs-storyboard-guides.cjs'),
 require('./workspace/video-reference-and-segment-edits.cjs'),
 require('./workspace/video-gif-models-and-drafts.cjs'),
 generationModelSettings,
 mediaServicePicker,
 filmDubbing,
 storyDubbing,
 filmMusic,
 require('./workspace/timeline-playlists-and-audio.cjs'),
 require('./workspace/film-multitrack.cjs'),
 require('./workspace/production-quality-workflows.cjs'),
 require('./workspace/batch-layout-and-group-generation.cjs'),
 require('./workspace/shot-run-and-continuity.cjs'),
 require('./workspace/selection-batches-and-wizard-motion.cjs'),
 require('./workspace/storyboard-editing-and-media-association.cjs'),
 require('./workspace/pinned-media-and-library-replacement.cjs'),
 require('./workspace/assistant-queue-documents-and-mentions.cjs'),
 require('./workspace/generation-replay-and-connections.cjs'),
 require('./workspace/canvas-live-and-conflicts.cjs'),
 require('./workspace/canvas-documents-and-transcripts.cjs'),
 require('./workspace/image-editing-and-fullscreen-media.cjs'),
 require('./workspace/node-organizing-and-voice-commands.cjs'),
 require('./workspace/assistant-dictation-and-approval.cjs'),
 require('./workspace/assistant-fullscreen-retry-and-memory.cjs'),
 require('./workspace/assistant-task-center.cjs'),
 require('./workspace/assistant-model-errors.cjs'),
 require('./workspace/creative-apps-and-assistant-context.cjs'),
 require('./workspace/image-layer-workspace.cjs'),
 require('./workspace/story-film-timing.cjs'),
 require('./workspace/generation-adherence.cjs'),
 require('./workspace/video-quality.cjs'),
 require('./workspace/wizard-assets.cjs'),
 wizardMedia,
 wizardClipboard,
 wizardDirector,
 wizardPrevis,
 wizardProduction,
 screenplayWorkbench,
 wizardCharacterReference,
 wizardSuppliedAssets,
 imageReferenceRemoval,
 require('./workspace/storyboard-frame-follow.cjs'),
 require('./workspace/video-fullscreen-playback.cjs'),
 previsPlacement,
 previsActing,
 wizardPrevisMotion,
 characterStyle,
];

async function run() {
 const workspace = await boot();
 if (workspace.englishSmoke) {
  await generationModelSettings(workspace);
  await mediaServicePicker(workspace);
  await filmDubbing(workspace);
  await storyDubbing(workspace);
  await filmMusic(workspace);
  await wizardMedia(workspace);
  await wizardClipboard(workspace);
  await wizardDirector(workspace);
  await wizardPrevis(workspace);
  await wizardProduction(workspace);
  await screenplayWorkbench(workspace);
  await wizardCharacterReference(workspace);
  await wizardSuppliedAssets(workspace);
  await imageReferenceRemoval(workspace);
  await require('./workspace_localization.cjs')(workspace);
  await require('./workspace/storyboard-frame-follow.cjs')(workspace);
  await previsPlacement(workspace);
  await previsActing(workspace);
  await wizardPrevisMotion(workspace);
  await characterStyle(workspace);
  await require('./workspace/assistant-model-errors.cjs')(workspace);
  return;
 }
 const scenarioState = {};
 for (const test of scenarios) await test(workspace, scenarioState);
}

run().catch(error => {
 console.error(error);
 process.exitCode = 1;
}).finally(close);
