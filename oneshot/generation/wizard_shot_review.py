"""Review one pinned finished shot against the storyboard and its dialogue."""

import asyncio
import re

from aiohttp import ClientError, web

from oneshot import config
from oneshot.editing.dialogue_compare import dialogue_differences
from oneshot.editing.render_media import probe
from oneshot.editing.transcription_routes import inspect_speech
from oneshot.generation import tools, video_quality_judge
from oneshot.web import http as http_errors
from oneshot.web.media import require_media


def request_fields(body):
    if not isinstance(body, dict):
        raise ValueError("请选择需要核对的镜头版本")
    ref, brief, dialogue, frames = (body.get(key) for key in ("ref","brief","dialogue","frames"))
    if not isinstance(ref, str) or not ref.startswith(("input:h3studio/","output:h3studio/")) or len(ref)>512:
        raise ValueError("请选择需要核对的镜头版本")
    if not isinstance(brief, str) or not 1 <= len(brief.strip()) <= 9000:
        raise ValueError("请提供本镜头的画面和动作要求")
    if (not isinstance(dialogue,list) or len(dialogue)>12
            or any(not isinstance(line,str) or len(line)>500 for line in dialogue)):
        raise ValueError("镜头对白格式无效")
    if not isinstance(frames,list) or len(frames)>8:
        raise ValueError("镜头参考帧格式无效")
    for frame in frames:
        if (not isinstance(frame,dict) or not isinstance(frame.get("ref"),str)
                or not frame["ref"].startswith(("input:h3studio/","output:h3studio/"))
                or len(frame["ref"])>512 or type(frame.get("time")) not in (int,float) or not 0<=frame["time"]<=90):
            raise ValueError("镜头参考帧格式无效")
    return ref, brief, dialogue, frames


async def assess(req, ref, brief, dialogue, frames, *, english=False):
    llm = req.app.get("llm")
    language = "English" if english else "Simplified Chinese"
    path = tools.ref_path(config.COMFY_DIR,ref)
    _, _, duration, _ = await asyncio.to_thread(probe,path)
    if not 0 < duration <= 90:
        raise ValueError("请核对 90 秒以内的单个视频镜头")
    visual = None
    if llm and llm.local_vision_available():
        images = [{"ref":frame["ref"],"role":"frame","time":frame["time"]} for frame in frames]
        try:
            async with asyncio.timeout(95):
                visual = await video_quality_judge.evaluate(llm,brief,images,path,timed=True,language=language)
        except (TimeoutError,ClientError,OSError,ValueError,RuntimeError):
            pass
    speech = None
    try:
        async with asyncio.timeout(60):
            transcript = await inspect_speech(req,config.COMFY_DIR,{"ref":ref,"kind":"video"},audio_only=False)
            lines = [re.sub(r"^[^：:\n]{1,40}[：:]\s*", "", line).strip(' 「」“”"') for line in dialogue]
            speech = dialogue_differences(lines,transcript)
    except (TimeoutError,ClientError,OSError,ValueError,RuntimeError):
        pass
    failures = (visual and "fail" in visual["checks"].values()) or (speech and not speech["matches"])
    status = "needs_work" if failures else "passed" if visual and visual["passed"] and speech and speech["matches"] else "unclear"
    return {"status":status,"visual":visual,"speech":speech,"ref":ref,
            "repair":video_quality_judge.correction(visual,0,only_failures=True) if visual else ""}


async def review(req):
    try:
        body = await req.json()
        ref, brief, dialogue, frames = request_fields(body)
        require_media(req["user"],{ref, *(frame["ref"] for frame in frames)})
        result = await assess(req,ref,brief,dialogue,frames,english=body.get("english") is True)
        return web.json_response(result)
    except (OSError,ValueError) as error:
        raise http_errors.bad(str(error)) from None
