"""Validate and settle queued canvas keyframe dependencies."""

from collections.abc import Callable

from oneshot.assistant.chat_state import ToolError


def frame_follow_receipt(board: dict, target: dict, current: Callable[[dict], dict | None]) -> dict | None:
    """Capture the upstream versions seen before submitting an assistant job."""
    follow = target.get("frame_follow")
    if not follow:
        return None
    floating = {edge["from"] for edge in board.get("edges", [])
                if edge["to"] == target["id"] and not edge.get("ref")}
    nodes = {node["id"]: node for node in board["nodes"]}
    refs = {}
    for item in follow.get("inputs", []):
        nid = item["node"]
        if nid not in floating:
            continue
        source = nodes.get(nid)
        version = current(source) if source else None
        ref = (version or {}).get("ref")
        composition = (source or {}).get("data", {}).get("previs_composition") or {}
        placeholder = ((version or {}).get("source") == "previs-frame"
                       and composition.get("ref") == ref and composition.get("enabled", True))
        if (not ref or source.get("job") or source.get("frame_follow")
                or placeholder or ref == item.get("ref") or ref in (item.get("prior_refs") or [])):
            raise ToolError("上游关键帧仍在等待更新，请在上游完成后继续")
        refs[nid] = ref
    return {"key": follow.get("key"), "refs": refs}


def settle_frame_follow(board: dict, target: dict, current: Callable[[dict], dict | None], expected: dict | None) -> None:
    """Clear the queue marker only if it still describes the submitted inputs."""
    if expected is None:
        return
    try:
        receipt = frame_follow_receipt(board, target, current)
    except ToolError:
        return
    if receipt == expected:
        target.pop("frame_follow", None)
