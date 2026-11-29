"""Transcribe pinned media and compare observed speech with expected dialogue."""
from __future__ import annotations

import re

from oneshot.assistant.chat_state import InternalRequest
from oneshot.assistant.media_clip_tools import selection_schema, source_media
from oneshot.assistant.video_canvas_results import result_id
from oneshot.editing.dialogue_compare import dialogue_differences
from oneshot.editing.transcription_routes import inspect_speech


NAMES = {"media_transcribe","media_transcript_save","media_dialogue_check"}


def register(tool, prop, node):
    selected = selection_schema(prop,node)
    seconds = prop("number",minimum=0)
    interval = {**selected,"start":seconds,"end":seconds}
    tool("media_transcribe","转写所选音频或视频版本的实际声音。返回文本和服务支持的字幕时间码，每次最多90秒，时间以原素材为准。",interval,["node_id"])
    tool("media_transcript_save","把所选素材的转写保存为相连的可编辑文本节点，带有可用的字幕时间码。只有用户要求保存或放上画布时调用。",interval,["node_id"])
    tool("media_dialogue_check","转写实际声音，对照指定台词或视频版本记录的预期对白，标出识别到的漏读、多读或不同内容。"
         "expected 可传台词列表，空列表表示应无人说话。省略时读取视频保存的对白，缺少记录时只返回实际转写。"
         "仅核对片段时应明确提供该片段的预期台词。差异需结合收听确认。", {
             **interval,"expected":prop("array",items=prop("string",maxLength=500),maxItems=30),
         },["node_id"])


def expected_lines(version):
    record = version.get("generation_record") or {}
    recipe = version.get("video_recipe") or {}
    prompt = record.get("effective_prompt") or recipe.get("prompt") or version.get("prompt") or ""
    detailed = re.search(r"(?:^|\n)(?:detailed_description|integrated_multimodal_description):\s*([\s\S]*?)(?=\n\n(?:overall_soundscape|non_diegetic_music):|$)",prompt)
    lines = re.findall(r"<d>\s*(?:\[[^\]\r\n]+\]\s*)?([\s\S]*?)</d>",detailed[1] if detailed else prompt)
    if spoken := [line.strip() for line in lines if line.strip()]:
        return spoken
    fields = (record.get("fields") or {}).get("dialogue") or (recipe.get("fields") or {}).get("dialogue")
    if isinstance(fields,str) and fields.strip():
        lines = [re.sub(r"^[^：:\n]{1,60}[：:]\s*","",line).strip() for line in fields.strip().splitlines()]
        return [line for line in lines if line]
    if "No human speech, narration or voices of any kind." in prompt:
        return []
    return None


async def execute(s, run, user, cid, name, args):
    selected, version, kind = source_media(s,run,user,args)
    clip = {"ref":selected["ref"],"kind":kind}
    for field, key in (("start","in"),("end","out")):
        if field in args:
            clip[key] = args[field]
    s.validate_external_task(run)
    result = await inspect_speech(InternalRequest(s,user),s.host.COMFY_DIR,clip,audio_only=kind=="audio")
    if s.stopped(run):
        raise ValueError("本轮任务已停止")
    outcome = {**selected,**result}
    if name == "media_dialogue_check":
        expected = args.get("expected")
        if expected is None and kind=="video" and not ({"start","end"} & args.keys()):
            expected = expected_lines(version)
        outcome["expected"] = expected
        if expected is not None:
            outcome.update(dialogue_differences(expected,result))
    if name == "media_transcript_save" and result["text"].strip():
        s.validate_external_task(run)
        outcome.update(save_transcript(s,run,user,cid,selected,result))
    return outcome


def save_transcript(s, run, user, cid, source, result):
    if len(result["text"]) > 20_000:
        raise ValueError("转写文字过长，请分段保存")

    def change(board):
        origin = next((n for n in board["nodes"] if n["id"]==source["node_id"]
                       and any(v.get("ref")==source["ref"] for v in n.get("versions",[]))),None)
        if origin is None:
            raise ValueError("转写所用的素材版本已移除")
        nid = result_id(cid)
        x = max(n.get("x",0)+s.dimensions(n)[0] for n in board["nodes"])+100
        transcript = {"source_node":origin["id"],"source_ref":source["ref"],"start":result["start"],
                      "end":result["end"],"cues":result["captions"]}
        board["nodes"].append({"id":nid,"type":"text","name":(origin["name"][:34]+" · 转写")[:40],"x":x,
                               "y":origin.get("y",100),"data":{"text":result["text"],"transcript":transcript},
                               "versions":[],"cur":-1,"job":None})
        board.setdefault("edges",[]).append({"from":origin["id"],"to":nid,"relation":"transcript","source_ref":source["ref"]})
        return {"transcript_node":nid}
    return s.commit(run,user,cid,change)
