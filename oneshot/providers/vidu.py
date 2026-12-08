"""Vidu Q3 video requests and account authentication."""

import asyncio
import re
from urllib.parse import quote

from PIL import Image

from oneshot.providers.catalog import ProviderError, data_url, json_req
from oneshot.providers.definitions import VIDU_IMAGE_LIMIT, VIDU_MODELS

QUALITIES = {"540p": "540p", "std": "720p", "hd": "1080p"}
DEFAULT_QUALITY = "std"
PROMPT_LIMIT = 5000


def durations(model: str) -> range:
    # Common range across text, frames and references. The CN Turbo
    # reference endpoint documents a 15-second maximum.
    return range(3, 16 if model == "viduq3-turbo" else 17)


def base(provider: dict) -> str:
    host = "api.vidu.com" if provider["config"].get("region") == "intl" else "api.vidu.cn"
    return f"https://{host}/ent/v2"


async def request(http, provider: dict, method: str, path: str, **kwargs) -> dict:
    key = provider["secrets"].get("api_key")
    if not key:
        raise ProviderError("先填写 API Key")
    headers = {"Authorization": f"Token {key}"}
    try:
        result = await json_req(http, method, base(provider) + path, "Vidu",
                                headers=headers, allow_redirects=False, **kwargs)
    except ProviderError as error:
        message = str(error).replace(key, "已隐藏")
        message = re.split(r"data:image/|base64,", message, maxsplit=1, flags=re.I)[0].rstrip()
        prompt = kwargs.get("json", {}).get("prompt")
        if prompt:
            message = message.replace(prompt[:100], "已隐藏")
        raise ProviderError(message, error.status) from None
    if not isinstance(result, dict):
        raise ProviderError("Vidu 返回了无效响应")
    return result


def encode_images(paths, *, references: bool) -> list[str]:
    images = []
    for path in paths:
        try:
            with Image.open(path) as image:
                if not image.height / 4 < image.width < image.height * 4:
                    raise ProviderError("Vidu 图片宽高比须在 1:4 和 4:1 之间")
            images.append(data_url(path, 1536, min_side=128 if references else 0))
        except (OSError, ValueError, Image.DecompressionBombError):
            raise ProviderError("Vidu 无法读取输入图片，请重新选择") from None
    return images


async def submit(http, provider: dict, model: str, inputs: dict, *, duration: int, resolution: str,
                 aspect_ratio: str) -> str | None:
    if model not in VIDU_MODELS:
        raise ProviderError("请选择 Vidu Q3 Pro 或 Vidu Q3 Turbo")
    refs = inputs.get("refs") or []
    frames = [inputs[key] for key in ("first", "last") if inputs.get(key)]
    if len(refs) > VIDU_IMAGE_LIMIT or (refs and frames) or (inputs.get("last") and not inputs.get("first")):
        raise ProviderError("Vidu 图片输入无效，请检查首尾帧和参考图设置")
    prompt = inputs["prompt"]
    if not prompt or len(prompt) > PROMPT_LIMIT:
        raise ProviderError(f"Vidu 提示词须为 1 到 {PROMPT_LIMIT} 个字符")
    body = {"model": model, "prompt": prompt, "duration": duration, "resolution": resolution,
            "audio": bool(inputs.get("audio", True))}
    if refs:
        if model == "viduq3-pro":
            body["model"] = "viduq3"
        path = "/reference2video"
    elif frames:
        path = "/start-end2video" if len(frames) == 2 else "/img2video"
    else:
        path = "/text2video"
    if not frames:
        body["aspect_ratio"] = aspect_ratio
    if refs or frames:
        body["images"] = await asyncio.to_thread(encode_images, refs or frames, references=bool(refs))
    return (await request(http, provider, "POST", path, json=body)).get("task_id")


async def result_url(http, provider: dict, task_id: str) -> str | None:
    result = await request(http, provider, "GET", f"/tasks/{quote(task_id, safe='')}/creations")
    state = result.get("state")
    if state in ("created", "queueing", "processing"):
        return None
    if state in ("failed", "cancelled", "canceled"):
        code = result.get("err_code")
        detail = f"（{code}）" if isinstance(code, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,80}", code) else ""
        raise ProviderError(f"Vidu 生成失败{detail}")
    if state != "success":
        raise ProviderError("Vidu 返回了未知的任务状态")
    creations = result.get("creations")
    if isinstance(creations, list):
        for item in creations:
            if isinstance(item, dict) and isinstance(url := item.get("url"), str) and url.startswith("https://"):
                return url
    raise ProviderError("Vidu 没有返回视频")


async def test_connection(http, provider: dict) -> dict:
    result = await request(http, provider, "GET", "/credits", params={"show_detail": "false"})
    if not any(isinstance(result.get(key), list) for key in ("remains", "remaining_credits")):
        raise ProviderError("Vidu 返回了无效的积分查询结果")
    return {"ok": True, "detail": "Vidu API Key 有效，已查询账户积分"}
