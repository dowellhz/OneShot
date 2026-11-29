"use strict";

const projectFilmPath = board => "/api/film-draft/"+encodeURIComponent(board);

function projectFilmSnapshot(F) {
  return {
    spec:{...F.spec,clips:F.spec.clips.map(({src_len,...clip})=>clip)},
    sel:F.sel,offset:F.spec.clips[F.sel] ? filmClipOffset(F) : 0,node:F.n?.id,target:F.target,storySource:F.storySource,
  };
}

async function saveProjectFilm(F = FILM) {
  if (!F || F.projectSaving || F.busy || !canvasCanEdit() || !F.spec.clips.length) return;
  F.projectSaving = true;
  try {
    await flushSave();
    if (F!==FILM || F.board!==boardId) return;
    const result = await api(projectFilmPath(F.board),{revision:F.projectRevision || 0,draft:projectFilmSnapshot(F)},"PUT");
    F.projectRevision = result.revision;
    if (FILM===F) {
      saveFilmDraft(F);
      toast(OneShotI18n.t("剪辑草稿已保存到项目"));
    }
  } catch (error) {
    if (FILM===F) toast(OneShotI18n.t(error.message));
  } finally {
    F.projectSaving = false;
  }
}

function applyProjectFilm(F, result) {
  const {draft,revision} = result;
  const before = F.spec, after = draft.spec;
  if (JSON.stringify(before)!==JSON.stringify(after)) {
    F.spec = after;
    rememberFilmTrackEdit(F,{apply(undo) {
      if (F.spec!==(undo ? after : before)) return false;
      F.spec = undo ? before : after;
      return true;
    }});
    renderFilm();
    selectClip(draft.sel,draft.offset);
    renderFilmTrackEditor();
  }
  F.projectRevision = revision;
  saveFilmDraft(F);
}

async function openProjectFilm() {
  if (!canvasCanEdit() || FILM?.busy || FILM?.projectSaving) return;
  const board = B, id = boardId, previous = FILM;
  const snapshot = previous && JSON.stringify(previous.spec);
  const current = () => B===board && boardId===id && FILM===previous &&
    (!previous || snapshot===JSON.stringify(previous.spec));
  try {
    const result = await api(projectFilmPath(id),null,"GET");
    if (!current()) return;
    if (!result.draft) return toast(OneShotI18n.t("项目里还没有已保存的剪辑草稿"));
    const {draft,revision} = result;
    const owner = node(draft.node);
    if (draft.node && !owner) return toast(OneShotI18n.t("剪辑草稿的来源节点已移除"));
    if (draft.target && !node(draft.target.id)?.versions.some(v=>v.ref===draft.target.ref))
      return toast(OneShotI18n.t("剪辑草稿对应的视频版本已移除"));
    if (previous?.projectRevision && previous.n?.id===draft.node &&
        JSON.stringify(previous.target || null)===JSON.stringify(draft.target || null)) {
      applyProjectFilm(previous,result);
    } else {
      const key = filmDraftPrefix()+"project";
      const F = showFilm(draft.spec,owner,key,draft.target,null,{...draft,projectRevision:revision});
      const prior = result.previous;
      if (F && prior && prior.node===draft.node && JSON.stringify(prior.target)===JSON.stringify(draft.target)) {
        const after = F.spec;
        rememberFilmTrackEdit(F,{apply(undo) {
          if (F.spec!==(undo ? after : prior.spec)) return false;
          F.spec = undo ? prior.spec : after;
          return true;
        }});
      }
    }
    toast(OneShotI18n.t("已打开项目剪辑草稿"));
  } catch (error) {
    if (current()) toast(OneShotI18n.t(error.message));
  }
}
