"""Create edit and protection masks through the image editor's media boundary."""

import asyncio

from aiohttp import web
from PIL import Image

from oneshot import config
from oneshot.editing import character_selection, image_editor
from oneshot.web import http as http_errors, media


def model_path():
    return config.MODELS_DIR / "character-selection" / character_selection.MODEL_NAME


def available():
    return character_selection.available(model_path())


def selection_masks(payload):
    root = config.COMFY_DIR
    source = image_editor.load(root, payload["ref"])
    if "mask" in payload:
        pixels = character_selection.radius(payload.get("radius"))
        mask = image_editor.load(root, payload["mask"]).convert("L")
        if mask.size != source.size:
            raise ValueError("遮罩尺寸必须与原图一致")
        masks = {"selection": character_selection.expand(mask, pixels)}
    else:
        masks = character_selection.detect(model_path(), source, payload["kind"])
    result = {}
    for key, alpha in masks.items():
        if not alpha.getbbox():
            continue
        rgba = Image.new("RGBA", alpha.size, "white")
        rgba.putalpha(alpha)
        result[key] = image_editor.save(root, rgba, "character-selection")["ref"]
    return result


async def character_selection_route(req):
    payload = await req.json()
    if not isinstance(payload, dict) or not isinstance(payload.get("ref"), str):
        raise http_errors.bad("请选择要编辑的图片")
    if "mask" in payload:
        if not isinstance(payload["mask"], str):
            raise http_errors.bad("请先选择要修改的区域")
    elif payload.get("kind") not in ("hair", "outfit"):
        raise http_errors.bad("请选择换发型或换服装")
    try:
        result = await asyncio.to_thread(selection_masks, payload)
    except (ValueError, OSError, RuntimeError) as error:
        raise http_errors.bad(str(error)) from None
    media.grant_media(req["user"], *result.values())
    return web.json_response(result)
