"""Edit a saved project draft without rendering a video."""

import asyncio

from oneshot.assistant.video_audio_tools import add_audio_track, apply_audio_edits, audio_summary
from oneshot.editing import project_timeline, render
from oneshot.editing.render_media import clip_info

NAMES = {"project_timeline_get", "project_timeline_audio_edit"}


def register(tool, prop, lookup):
    tool("project_timeline_get", "读取当前画布最近一次「保存到项目」的剪辑草稿、版本、每镜起点和可编辑音轨编号。", {}, [])
    video_fields = lookup("video_audio_edit")
    add_fields = lookup("video_audio_add")
    edit = {key:video_fields[key] for key in ("changes","source_changes","original_volume")}
    add = {key:add_fields[key] for key in ("audio","start","source_in","source_out","volume","mode")}
    tool("project_timeline_audio_edit", "在当前画布的已保存项目剪辑草稿上修改音轨，不渲染。"
         "先用 project_timeline_get 读取 revision、轨道编号和每镜起点，start 使用成片时间，source_in/out 使用原音频时间。"
         "edit 可移动、裁切、改音量、改原声或删除，add 可加入明确引用的音频。两项同时提供时先 edit 后 add。"
         "修改后请用户在剪辑台打开项目草稿查看，可撤销。", {
             "revision":prop("integer",minimum=1),
             "edit":prop("object",properties=edit,additionalProperties=False),
             "add":prop("object",properties=add,required=["audio"],additionalProperties=False),
         }, ["revision"])


def clip_starts(root, timeline):
    clips = timeline["clips"]
    lengths = []
    for clip in clips:
        _, _, _, duration, start, end = clip_info(root,clip)
        _, _, frames, _ = render.timeline_clip_window(clip,start,end,duration,original=bool(timeline.get("remake_audio")))
        lengths.append(frames)
    position = 0
    starts = []
    for index, (clip,length) in enumerate(zip(clips,lengths)):
        starts.append({"number":index+1,"node":clip.get("node"),"name":clip.get("name",""),
                       "start":position/render.FPS,"duration":length/render.FPS})
        following = lengths[index+1] if index+1<len(clips) else None
        position += length-render.timeline_overlap(clip.get("trans"),length,following)
    return starts, position/render.FPS


async def execute(s,run,user,name,args):
    board = run["board_id"]
    record = project_timeline.read(user,board)
    draft, revision = record["draft"], record["revision"]
    if not draft:
        return {"revision":0,"text":"当前画布没有已保存的项目剪辑草稿。请在剪辑台点击「保存到项目」。"}
    timeline = draft["spec"]
    starts, seconds = await asyncio.to_thread(clip_starts,s.host.COMFY_DIR,timeline)
    if name == "project_timeline_audio_edit":
        if args["revision"] != revision:
            raise project_timeline.DraftConflict("草稿已更新，请先重新读取项目时间线")
        if not args.get("edit") and not args.get("add"):
            raise ValueError("请指定要修改或添加的音轨")
        if args.get("edit"):
            await apply_audio_edits(s,run,user,timeline,seconds,args["edit"])
        if args.get("add"):
            await add_audio_track(s,run,user,timeline,seconds,args["add"])
        if s.stopped(run):
            raise ValueError("本轮任务已停止")
        revision = project_timeline.save(user,board,revision,draft)["revision"]
    summary = audio_summary({"node_id":draft.get("node"),"version":revision},seconds,timeline)
    summary.pop("version")
    return {**summary,"revision":revision,"clips":starts,"rendered":False}
