"""Write the actual references of an assistant image edit to canvas links."""

def link_image_edit_references(board: dict, target: dict, version: dict) -> None:
    references = (version.get("edit") or {}).get("recipe", {}).get("images", [])
    if not references:
        return
    nodes = {node["id"]: node for node in board["nodes"]}
    edges = board.setdefault("edges", [])
    incoming = {edge["from"]: edge for edge in edges if edge["to"] == target["id"]}
    reverse = {edge["to"] for edge in edges if edge["from"] == target["id"]}
    motion_frame = any(target["id"] in (pair.get("motion_frames") or {}).values()
                       for node in board["nodes"] if node["type"] == "script"
                       for pair in node["data"].get("made", []))

    def slot(value):
        return value if type(value) is int and value > 0 else 0

    data = target["data"]
    sequence = max([slot(data.get("image_ref_seq")), *(slot(edge.get("prompt_slot")) for edge in incoming.values())])
    for image in references:
        nid, ref = image.get("node_id"), image.get("ref")
        source = nodes.get(nid)
        if (not source or source is target or source["type"] != "image" or nid in reverse
                or not ref or not any(item.get("ref") == ref for item in source["versions"])):
            continue
        edge = incoming.get(nid)
        if edge and motion_frame and edge.get("prompt_slot") == 1 and not edge.get("ref"):
            continue
        if edge is None:
            edge = {"from": nid, "to": target["id"]}
            incoming[nid] = edge
            edges.append(edge)
        if not slot(edge.get("prompt_slot")):
            sequence += 1
            edge["prompt_slot"] = sequence
        edge["ref"] = ref
        kind = (source.get("data", {}).get("asset") or {}).get("kind")
        edge.setdefault("image_use", kind if kind in ("character", "scene", "prop", "style") else "reference")
    if sequence:
        data["image_ref_seq"] = sequence
