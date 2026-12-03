"""Create edit and protection masks through the image editor's media boundary."""

import asyncio
import hashlib
import json
import uuid
from pathlib import Path

from aiohttp import web
from PIL import Image

from oneshot import config
from oneshot.editing import character_selection, image_editor
from oneshot.generation.media_files import ref_path
from oneshot.web import http as http_errors, media

# Written last, so its presence means every non-empty part of a cached result exists.
PARTS = ("face_ref", "skin_ref", "selection")


def model_path() -> Path:
    return config.MODELS_DIR / "character-selection" / character_selection.MODEL_NAME


def available() -> bool:
    return character_selection.available(model_path())


def _file_digest(root: Path, ref: str) -> str:
    digest = hashlib.sha256()
    with ref_path(root, ref).open("rb") as stream:
        for block in iter(lambda: stream.read(8 * 1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _cache_key(root: Path, user_id: object, request: dict) -> str:
    """Key on file contents and settings, so repeat clicks on unchanged inputs reuse earlier masks.

    The user id is included so cached mask files are never shared between accounts.
    """
    fields = {"user": user_id, "version": character_selection.ALGORITHM_VERSION,
              "model": character_selection.MODEL_NAME, "source": _file_digest(root, request["ref"])}
    if "mask" in request:
        fields.update(mask=_file_digest(root, request["mask"]), radius=request["radius"])
    else:
        fields.update(kind=request["kind"], points=request["points"])
    return hashlib.sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()[:40]


def _part_ref(key: str, part: str) -> str:
    return f"output:h3studio/charsel_{key}_{part.removesuffix('_ref')}.png"


def _cached(root: Path, key: str) -> dict | None:
    if not ref_path(root, _part_ref(key, "selection")).is_file():
        return None
    return {part: _part_ref(key, part) for part in PARTS if ref_path(root, _part_ref(key, part)).is_file()}


def _store(root: Path, key: str, part: str, alpha: Image.Image) -> str:
    """Save an alpha mask as a grayscale+alpha PNG, about half the size of white RGBA."""
    ref = _part_ref(key, part)
    path = ref_path(root, ref)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.stem}.{uuid.uuid4().hex}.tmp.png")
    try:
        Image.merge("LA", (Image.new("L", alpha.size, 255), alpha)).save(temporary)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return ref


def selection_masks(root: Path, user_id: object, request: dict) -> dict:
    key = _cache_key(root, user_id, request)
    if cached := _cached(root, key):
        return cached
    source = image_editor.load(root, request["ref"])
    if "mask" in request:
        mask = image_editor.load(root, request["mask"]).convert("L")
        if mask.size != source.size:
            raise ValueError("遮罩尺寸必须与原图一致")
        masks = {"selection": character_selection.expand(mask, request["radius"])}
    else:
        masks = character_selection.detect(model_path(), source, request["kind"], request["points"])
    return {part: _store(root, key, part, masks[part]) for part in PARTS
            if part in masks and masks[part].getbbox()}


def parse_request(payload: object) -> dict:
    """Validate the request shape at the HTTP boundary; pixel bounds are checked against the image."""
    if not isinstance(payload, dict) or not isinstance(payload.get("ref"), str):
        raise http_errors.bad("请选择要编辑的图片")
    try:
        if "mask" in payload:
            if not isinstance(payload["mask"], str):
                raise http_errors.bad("请先选择要修改的区域")
            return {"ref": payload["ref"], "mask": payload["mask"],
                    "radius": character_selection.radius(payload.get("radius"))}
        if payload.get("kind") not in character_selection.TARGET_LABELS:
            raise http_errors.bad("请选择换发型或换服装")
        return {"ref": payload["ref"], "kind": payload["kind"],
                "points": character_selection.points(payload.get("points"))}
    except ValueError as error:
        raise http_errors.bad(str(error)) from None


async def character_selection_route(req):
    request = parse_request(await req.json())
    try:
        result = await asyncio.to_thread(selection_masks, config.COMFY_DIR, req["user"]["id"], request)
    except (ValueError, OSError, RuntimeError) as error:
        raise http_errors.bad(str(error)) from None
    media.grant_media(req["user"], *result.values())
    return web.json_response(result)
