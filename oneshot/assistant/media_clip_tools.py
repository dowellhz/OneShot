"""Inspect and cut the exact audio or video version referenced in a turn."""
from __future__ import annotations

import asyncio
from threading import Event
from urllib.parse import quote

from oneshot.assistant.video_canvas_results import result_id
from oneshot.assistant.video_reference_inputs import reference_version
from oneshot.editing import audio_edit_routes, timeline_routes, video_routes
from oneshot.editing.render_audio import audio_duration
from oneshot.generation.media_files import FPS
from oneshot.web.media import grant_media


NAMES = {"media_inspect","media_cut","video_cut_detect"}


def selection_schema(prop, node):
    return {"node_id":node,"version":prop("integer",minimum=1,maximum=5000)}


def register(tool, prop, node):
    selected = selection_schema(prop,node)
    seconds = prop("number",minimum=0)
    interval = prop("object",properties={"start":seconds,"end":seconds},required=["start","end"],additionalProperties=False)
    tool("media_inspect","读取所选音频或视频文件的真实时长、画幅和音轨信息。省略版本时沿用本轮固定版本。",selected,["node_id"])
    tool("video_cut_detect","检测所选视频的硬切候选点，以原片秒数返回，不改变画布。用户要求自动拆镜时，可将检测结果交给media_cut。", {
        **selected,"start":seconds,"end":seconds,
    },["node_id"])
    tool("media_cut","按原素材开始和结束秒数裁剪所选音频或视频。范围必须按时间排序且不重叠。"
         "视频每个范围输出一个新节点；音频把保留区间接成一个新节点。原素材保留。",
         {**selected,"ranges":prop("array", items=interval,minItems=1,maxItems=12)},["node_id","ranges"])


def source_media(s, run, user, args):
    board = s.board(user,run["board_id"])
    node = next((n for n in board["nodes"] if n["id"]==args["node_id"]),None)
    kind = node.get("type") if node else None
    if kind not in ("audio","video"):
        raise ValueError("请选择画布上的音频或视频")
    selected, version = reference_version(s,run,user,args,kind="audio" if kind=="audio" else "clip")
    s.host.require_media(user,{selected["ref"]})
    return selected, version, kind


def media_info(s, selected, kind):
    path = s.host.tools.ref_path(s.host.COMFY_DIR,selected["ref"])
    if kind == "audio":
        return {"seconds":audio_duration(path),"has_audio":True,"format":path.suffix.lower().lstrip(".")}
    w, h, seconds, audio = s.host.film.probe(path)
    return {"seconds":seconds,"width":w,"height":h,"has_audio":audio,"format":path.suffix.lower().lstrip(".")}


def checked_ranges(ranges, duration):
    previous = 0
    result = []
    for interval in ranges:
        start, end = interval["start"], interval["end"]
        if not previous <= start < min(end,duration) or end > duration + .001:
            raise ValueError(f"请按顺序选择 0 到 {duration:.3f} 秒内互不重叠的区间")
        result.append((start,min(end,duration)))
        previous = end
    return result


async def execute(s, run, user, cid, name, args):
    source, _, kind = source_media(s,run,user,args)
    info = await asyncio.to_thread(media_info,s,source,kind)
    if name == "media_inspect":
        return {**source,**info,"media_type":kind}
    if name == "video_cut_detect":
        if kind != "video":
            raise ValueError("只有视频可以检测切镜点")
        [(start,end)] = checked_ranges([{"start":args.get("start",0),"end":args.get("end",info["seconds"])}],info["seconds"])
        points = [round(start*FPS),round(end*FPS)]
        detected = await s.response(video_routes.trim_video,user,{"action":"detect","ref":source["ref"],"points":points})
        return {**source,"start":start,"end":end,"cuts":[frame/FPS for frame in detected["cuts"]]}
    board = s.board(user,run["board_id"])
    prior = next((op["result"] for op in board.get("agent_ops",[]) if op["id"]==cid),None)
    if prior:
        return prior
    ranges = checked_ranges(args["ranges"],info["seconds"])
    s.validate_external_task(run)
    if kind == "audio":
        request = {"board":run["board_id"],"node":source["node_id"],"ref":source["ref"],"ranges":args["ranges"]}
        outputs = [await s.response(audio_edit_routes.audio_cut,user,request)]
    else:
        frames = [(round(start*FPS),round(end*FPS)) for start,end in ranges]
        if any(end<=start for start,end in frames):
            raise ValueError("视频剪辑区间至少须保留一帧")
        outputs = await render_cuts(s,run,source["ref"],[(start/FPS,end/FPS) for start,end in frames])
    if s.stopped(run):
        raise ValueError("本轮任务已停止")
    s.validate_external_task(run)
    if kind == "video":
        grant_media(user,*(item["ref"] for item in outputs))
    return save_cut(s,run,user,cid,source,kind,outputs)


async def render_cuts(s, run, ref, ranges):
    cancelled = Event()
    async with timeline_routes.RENDER_LOCK:
        if s.stopped(run):
            raise ValueError("本轮任务已停止")
        task = asyncio.create_task(asyncio.to_thread(
            video_routes.render_trimmed_ranges,s.host.COMFY_DIR,ref,ranges,cancelled.is_set))
        try:
            while not task.done():
                await asyncio.wait({task},timeout=.25)
                if s.stopped(run):
                    cancelled.set()
            return task.result()
        except s.host.film.Cancelled:
            raise ValueError("本轮任务已停止") from None
        except asyncio.CancelledError:
            cancelled.set()
            await asyncio.gather(task,return_exceptions=True)
            raise


def save_cut(s, run, user, cid, source, kind, outputs):
    def change(board):
        origin = next((n for n in board["nodes"] if n["id"]==source["node_id"]
                       and any(v.get("ref")==source["ref"] for v in n.get("versions",[]))),None)
        if origin is None:
            raise ValueError("剪辑所用的素材版本已移除")
        x = max(n.get("x",0)+s.dimensions(n)[0] for n in board["nodes"])+100
        made = []
        for i, item in enumerate(outputs,1):
            nid = result_id(f"{cid}:{i}")
            label = (origin["name"][:28]+" · 剪辑"+(f" {i}" if len(outputs)>1 else ""))[:40]
            ref = item["ref"]
            url = "/media?ref="+quote(ref,safe="")
            relation = "audio_cut" if kind=="audio" else "trim"
            version = {**item,"source":relation,"url":url}
            provenance = {"source_ref":source["ref"],"source_node":origin["id"]}
            edge = {"from":origin["id"],"to":nid,"relation":relation,"source_ref":source["ref"]}
            data = {}
            if kind == "audio":
                version["audio_cut"] = {**provenance,"ranges":item["ranges"]}
            else:
                start, end = item["start"], item["end"]
                edge.update(start=start,end=end)
                data["duration"] = item["seconds"]
                version.update(mode="视频裁剪",prompt="",input_edges=[edge],film_recipe={
                    "clips":[{"node":origin["id"],"ref":source["ref"],"in":start,"out":end,"trans":"cut"}],
                })
            node = {"id":nid,"type":kind,"name":label,"x":x,"y":origin.get("y",100),
                    "data":data,"versions":[version],"cur":0,"job":None}
            board["nodes"].append(node)
            board.setdefault("edges",[]).append(edge)
            made.append({"id":nid,"type":kind,"name":label,"ref":ref,"url":url})
            x += s.dimensions(node)[0]+60
        return {"nodes":made,"media_type":kind,"text":f"已将 {len(made)} 段剪辑放入画布。"}
    result = s.commit(run,user,cid,change)
    run["data"]["bindings"].update({node["id"]:node["ref"] for node in result["nodes"]})
    s.update(run)
    return result
