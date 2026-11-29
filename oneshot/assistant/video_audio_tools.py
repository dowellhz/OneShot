"""Add an existing, pinned audio version to an editable video timeline."""
from __future__ import annotations

import asyncio
import copy

from oneshot.assistant.video_reference_inputs import reference_version, video_node
from oneshot.assistant.video_timeline_tools import saved_video_timeline, save_video_timeline
from oneshot.editing.render_audio import audio_duration
from oneshot.generation.media_files import SR


def register(tool, prop, guide):
    seconds = prop("number", minimum=0)
    tool("video_audio_add", "把已有音频按原样叠加或替换到指定视频，渲染到原视频节点的新版本并保存可编辑时间线。"
         "默认从视频开头叠加，音频从源文件开头播放，超过视频尾部自动裁切。"
         "start 使用成片秒数，source_in/source_out 使用音频源文件秒数。"
         "mode=replace 仅用于明确要求替换整条声轨，清除原有音轨。"
         "省略 version 时分别使用本轮引用的视频与音频版本。无需再次生成视频或音频。", {
             **guide["properties"], "audio":guide, "start":seconds,
             "source_in":seconds, "source_out":seconds,
             "volume":prop("number", minimum=0, maximum=1),
             "mode":prop("string", enum=["mix","replace"]),
         }, ["node_id","audio"])
    tool("video_audio_get", "只读所选视频版本的可编辑音轨、编号和音量。视频片段原声音量在 source_clips，附加音轨在 tracks。", guide["properties"],["node_id"])
    change = prop("object",properties={
        "number":prop("integer",minimum=1),"remove":prop("boolean"),"start":seconds,
        "source_in":seconds,"source_out":seconds,"volume":prop("number",minimum=0,maximum=1),
        "transcript_node":guide["properties"]["node_id"],"clear_captions":prop("boolean"),
    },required=["number"],additionalProperties=False)
    source_change = prop("object",properties={
        "number":prop("integer",minimum=1),"volume":prop("number",minimum=0,maximum=1),
    },required=["number","volume"],additionalProperties=False)
    tool("video_audio_edit", "修改所选版本并保存一个新的可编辑版本。先用video_audio_get获取编号。"
         "changes 可移动、裁剪、调整音量或删除附加音轨，保留其他轨道。配乐支持音量或删除，旁白支持时间线起点、音量或删除。"
         "音频片段可用 transcript_node 采用同一固定音频版本的转写字幕，或用 clear_captions 移除字幕。"
         "original_volume 调整所有原视频片段音量，source_changes 按编号覆盖指定片段的音量，0 为静音。时间单位为秒。", {
             **guide["properties"],"changes":prop("array",items=change,maxItems=60),
             "original_volume":prop("number",minimum=0,maximum=1),
             "source_changes":prop("array",items=source_change,maxItems=60),
         }, ["node_id"])


def extra_tracks(timeline):
    tracks = [("audio_clips",i,track) for i,track in enumerate(timeline.get("audio_clips") or [])]
    tracks.extend(("narration",i,track) for i,track in enumerate(timeline.get("narration") or []))
    if timeline.get("bgm"):
        tracks.append(("bgm",0,timeline["bgm"]))
    return tracks


def audio_summary(selected, seconds, timeline):
    return {"node_id":selected["node_id"],"version":selected["version"],"seconds":seconds,
            "source_clips":[{"number":i,"node":clip.get("node"),"volume":clip.get("volume",1)}
                            for i,clip in enumerate(timeline["clips"],1) if clip.get("kind")!="image"],
            "tracks":[{**track,"number":i,"kind":key}
                      for i,(key,_,track) in enumerate(extra_tracks(timeline),1)]}


def update_recipe_audio(recipe, timeline):
    roles = {"audio_clips":"audio","narration":"narration","bgm":"bgm"}
    recipe["audio"] = ([{"ref":timeline["remake_audio"],"role":"original_sound"}] if timeline.get("remake_audio") else [])
    recipe["audio"].extend({**track,"role":roles[key]} for key,_,track in extra_tracks(timeline))


def selected_captions(s, run, user, node_id, ref):
    board = s.board(user,run["board_id"])
    node = next((n for n in board["nodes"] if n["id"]==node_id and n.get("type")=="text"),None)
    transcript = (node or {}).get("data",{}).get("transcript") or {}
    if transcript.get("source_ref") != ref or not transcript.get("cues"):
        raise ValueError("请选择与该音轨版本一致且有时间码的转写节点")
    cues = s.host.film.subtitle_captions(transcript["cues"])
    return [{"start":start,"end":end,"text":text} for start,end,text in cues]


async def audio_end(s, user, ref, start, source_in, source_out, seconds):
    s.host.require_media(user,{ref})
    path = s.host.tools.ref_path(s.host.COMFY_DIR,ref)
    duration = await asyncio.to_thread(audio_duration,path)
    source_out = duration if source_out is None else source_out
    if start >= seconds:
        raise ValueError("音频起点须在视频时长内")
    if not 0 <= source_in < source_out <= duration + .001:
        raise ValueError("音频入点和出点须在源音频时长内，且出点晚于入点")
    out = min(source_out,duration,source_in + seconds - start)
    if out - source_in < 1 / SR:
        raise ValueError("所选区间在视频内没有可用音频")
    return out, duration, out < min(duration,source_out) - 1 / SR


async def add_video_audio(s, run, user, cid, args):
    _, target = video_node(s,run,user,args["node_id"],allow_film=True)
    selected, video, seconds, _, timeline, recipe = await saved_video_timeline(s,run,user,target,args)
    track = await add_audio_track(s,run,user,timeline,seconds,args)
    update_recipe_audio(recipe,timeline)
    result = await save_video_timeline(s,run,user,cid,target,selected,video,timeline,recipe,"音轨剪辑")
    return {**result,"audio_track":track}


async def add_audio_track(s,run,user,timeline,seconds,args):
    source, _ = reference_version(s,run,user,args["audio"],kind="audio")
    ref = source["ref"]
    start = args.get("start",0)
    source_in = args.get("source_in",0)
    out, duration, trimmed = await audio_end(s,user,ref,start,source_in,args.get("source_out"),seconds)

    if args.get("mode") == "replace":
        for clip in timeline["clips"]:
            clip["volume"] = 0
        timeline.update(bgm=None,narration=[],audio_clips=[])
    track = {"ref":ref,"node":source["node_id"],"name":source["name"],"seconds":duration,
             "start":start,"in":source_in,"out":out,"volume":args.get("volume",1)}
    timeline.setdefault("audio_clips",[]).append(track)
    return {"version":source["version"],"start":start,"source_in":source_in,
            "source_out":out,"trimmed_at_video_end":trimmed}


async def edit_video_audio(s, run, user, cid, name, args):
    _, target = video_node(s,run,user,args["node_id"],allow_film=True)
    selected, video, seconds, _, timeline, recipe = await saved_video_timeline(s,run,user,target,args)
    if name == "video_audio_get":
        return audio_summary(selected,seconds,timeline)
    before = copy.deepcopy(timeline)
    await apply_audio_edits(s,run,user,timeline,seconds,args)
    if timeline == before:
        return {"nodes":[],"text":"音轨与所选版本相同。"}
    update_recipe_audio(recipe,timeline)
    result = await save_video_timeline(s,run,user,cid,target,selected,video,timeline,recipe,"音轨剪辑")
    new_version = (result["nodes"] or [{}])[-1].get("version_index")
    if new_version is not None:
        result.update(audio_summary({**selected,"version":new_version+1},seconds,timeline))
    return result



async def apply_audio_edits(s,run,user,timeline,seconds,args):
    tracks = extra_tracks(timeline)
    changes = args.get("changes") or []
    numbers = [change["number"] for change in changes]
    if len(set(numbers)) != len(numbers) or any(not 1 <= i <= len(tracks) for i in numbers):
        raise ValueError("请使用当前版本的有效音轨编号，每条轨道只修改一次")
    for change in changes:
        key, index, track = tracks[change["number"]-1]
        fields = set(change) - {"number","remove"}
        if change.get("remove"):
            if fields:
                raise ValueError("删除音轨只需提供编号")
            if key == "bgm":
                timeline[key] = None
            else:
                timeline[key][index] = None
            continue
        allowed = {"audio_clips":{"start","source_in","source_out","volume","transcript_node","clear_captions"},
                   "narration":{"start","volume"},"bgm":{"volume"}}[key]
        if not fields or fields - allowed:
            raise ValueError("该音轨不支持所选修改")
        start = change.get("start",track.get("start",0))
        if start >= seconds:
            raise ValueError("音频起点须在视频时长内")
        track.update({field:change[field] for field in fields & {"start","volume"}})
        if key == "audio_clips" and fields & {"start","source_in","source_out"}:
            source_in = change.get("source_in",track.get("in",0))
            out, _, _ = await audio_end(s,user,track["ref"],start,source_in,change.get("source_out",track.get("out")),seconds)
            track.update({"in":source_in,"out":out})
        if change.get("clear_captions"):
            if "transcript_node" in change:
                raise ValueError("请分别选择采用或移除字幕")
            track.pop("captions",None)
        if "transcript_node" in change:
            track["captions"] = selected_captions(s,run,user,change["transcript_node"],track["ref"])
            timeline["subtitles"] = True
    for key in ("audio_clips","narration"):
        if key in timeline:
            timeline[key] = [track for track in timeline[key] or [] if track is not None]
    clip_numbers = {i:clip for i,clip in enumerate(timeline["clips"],1) if clip.get("kind")!="image"}
    source_changes = args.get("source_changes",[])
    levels = {item["number"]:item["volume"] for item in source_changes}
    if len(levels) != len(source_changes) or levels.keys() - clip_numbers.keys():
        raise ValueError("请使用当前版本的有效原声片段编号，每段只修改一次")
    for i, clip in clip_numbers.items():
        if i in levels or "original_volume" in args:
            clip["volume"] = levels.get(i,args.get("original_volume"))
