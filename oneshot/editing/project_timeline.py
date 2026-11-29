"""Save the latest private editing draft for a user and canvas."""

import json
import time

from aiohttp import web

from oneshot.canvas import routes as canvas_routes
from oneshot import config
from oneshot.canvas.board_store import BOARD_ID, board_meta, can_edit, clean_board
from oneshot.storage import db
from oneshot.web import auth
from oneshot.web import http as http_errors
from oneshot.web.media import media_references, require_media


class DraftConflict(ValueError):
    pass


def authorize(user, board_id):
    board = board_meta(canvas_routes.board_path(board_id))
    if not board or not can_edit(user, board):
        raise web.HTTPForbidden()


def read(user, board_id):
    authorize(user, board_id)
    row = db.one("SELECT revision,state,previous FROM film_project_drafts WHERE owner=? AND board_id=?", user["id"], board_id)
    if not row:
        return {"revision":0, "draft":None}
    draft = json.loads(row["state"])
    require_media(user, media_references(draft))
    previous = json.loads(row["previous"]) if row["previous"] else None
    try:
        require_media(user, media_references(previous))
    except web.HTTPForbidden:
        previous = None
    return {"revision":row["revision"], "draft":draft, "previous":previous}


def clean(draft):
    if not isinstance(draft, dict) or not isinstance(draft.get("spec"), dict):
        raise ValueError("剪辑草稿格式无效")
    spec = clean_board(draft["spec"], config.COMFY_DIR)
    clips = spec.get("clips")
    if not isinstance(clips, list) or not 1 <= len(clips) <= 200:
        raise ValueError("剪辑草稿需要 1–200 个片段")
    media = [*clips]
    for field in ("cutaways", "audio_clips", "narration", "titles"):
        items = spec.get(field, [])
        if not isinstance(items, list) or len(items) > 600 or any(not isinstance(item, dict) for item in items):
            raise ValueError("剪辑轨道格式无效")
        if field != "titles":
            media.extend(items)
    if spec.get("bgm") is not None:
        media.append(spec["bgm"])
    if any(not isinstance(item, dict) or not isinstance(item.get("ref"), str)
           or not media_references(item["ref"], "ref") for item in media):
        raise ValueError("剪辑草稿中的素材版本无效")
    if any(clip.get("kind") not in {"image", "video"} for clip in clips):
        raise ValueError("剪辑片段类型无效")
    selection, offset = draft.get("sel", 0), draft.get("offset", 0)
    if type(selection) is not int or not 0 <= selection < len(clips) or type(offset) not in (int, float) or not 0 <= offset <= 3600:
        raise ValueError("剪辑草稿的播放位置无效")
    state = {"spec":spec, "sel":selection, "offset":offset}
    for key in ("node", "storySource"):
        if draft.get(key) is not None:
            if not isinstance(draft[key], str) or not BOARD_ID.fullmatch(draft[key]):
                raise ValueError("剪辑草稿的来源节点无效")
            state[key] = draft[key]
    if target := draft.get("target"):
        if (not isinstance(target, dict) or not isinstance(target.get("id"), str) or not BOARD_ID.fullmatch(target["id"])
                or not isinstance(target.get("ref"), str) or not media_references(target.get("ref"), "ref")):
            raise ValueError("剪辑草稿的导出目标无效")
        state["target"] = {"id":target["id"], "ref":target["ref"]}
    try:
        payload = json.dumps(state, ensure_ascii=False, allow_nan=False)
    except (ValueError, RecursionError):
        raise ValueError("剪辑草稿格式无效") from None
    if len(payload.encode()) > 512_000:
        raise ValueError("剪辑草稿超出保存容量")
    return state, payload


def save(user, board_id, revision, draft):
    authorize(user, board_id)
    if type(revision) is not int or not 0 <= revision < 2**53-1:
        raise ValueError("剪辑草稿版本无效")
    draft, payload = clean(draft)
    require_media(user, media_references(draft))
    with db.transaction():
        row = db.one("SELECT revision,state FROM film_project_drafts WHERE owner=? AND board_id=?",user["id"],board_id)
        actual = row["revision"] if row else 0
        if revision != actual:
            raise DraftConflict("项目剪辑草稿已更新，请先打开已保存的草稿")
        if row and row["state"] == payload:
            return {"revision":actual, "draft":draft}
        db.run("""INSERT INTO film_project_drafts(owner,board_id,revision,state,previous,updated) VALUES(?,?,?,?,?,?)
            ON CONFLICT(owner,board_id) DO UPDATE SET revision=excluded.revision,state=excluded.state,
            previous=excluded.previous,updated=excluded.updated""",
                     user["id"], board_id, actual+1, payload, row["state"] if row else None, time.time())
    return {"revision":actual+1,"draft":draft}


async def endpoint(req):
    user, board_id = req["user"], req.match_info["bid"]
    try:
        if req.method == "GET":
            result = read(user, board_id)
        else:
            body = await req.json()
            if not isinstance(body, dict):
                raise ValueError("剪辑草稿格式无效")
            result = save(user, board_id, body.get("revision"), body.get("draft"))
        return web.json_response(result)
    except DraftConflict as error:
        return auth.err(409, str(error))
    except ValueError as error:
        raise http_errors.bad(str(error)) from None
