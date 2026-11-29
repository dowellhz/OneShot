"""Read template options and prepare assistant fill plans."""

from oneshot.assistant.chat_state import ToolError


NAMES = {"workflow_template_search","workflow_template_inputs","workflow_template_plan"}


def execute(h, run, user, name, args):
    if name == "workflow_template_search":
        rows = h.search_workflow_templates(user,args.get("scope","all"),args.get("terms",[]))
        return {"workflow_templates":rows,"text":f"找到 {len(rows)} 个工作流模板" if rows else "没有匹配的工作流模板"}
    if name in ("workflow_template_inputs","workflow_template_plan"):
        row = h.workflow_template_by_id(user["id"],args["template_id"])
        if row is None:
            raise ToolError("该模板已撤销共享或不可用")
        nodes = {node["id"]:node for node in row["data"]["nodes"]}
        if name == "workflow_template_inputs":
            selected = args.get("node_ids",nodes)
            if any(nid not in nodes for nid in selected):
                raise ToolError("模板中没有指定的节点")
            inputs = [{"node":nid,"name":nodes[nid]["name"],"field":key,"value":value[:500]}
                      for nid in selected for key,value in h.template_node_inputs(nodes[nid]).items()]
            return {"template_inputs":inputs[:24],"template_id":row["id"],"inputs_total":len(inputs),
                    "text":f"已读取「{row['name']}」的可填写项"}
        changes, seen = [], set()
        for edit in args["changes"]:
            nid, field = edit["node"],edit["field"]
            fields = h.template_node_inputs(nodes[nid]) if nid in nodes else {}
            if field not in fields or (nid,field) in seen:
                raise ToolError("填写项不存在或重复，请重新读取模板")
            seen.add((nid,field))
            if fields[field]!=edit["value"]:
                changes.append({**edit,"before":fields[field],"name":nodes[nid]["name"]})
        if not changes:
            raise ToolError("填写的内容与原模板相同")
        scope = "presets" if row.get("builtin") else "private" if row["owner"]==user["id"] else "catalog"
        return {"template_fill_plan":{"board":run["board_id"],"id":row["id"],"name":row["name"],"scope":scope,
                                      "inputs":changes},"text":"已准备模板填写草稿，可在预览中核对和编辑。"}
