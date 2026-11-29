"""Tool definitions for assistant image editing, selections, and layers."""

from oneshot.editing import image_camera, image_relight
from oneshot.editing.image_edit_references import MAX_EDIT_REFERENCE_IMAGES


def edit_generation_fields(prop):
    return {
        "strength": prop("number", minimum=.01, maximum=1),
        "feather": prop("integer", minimum=0, maximum=128),
        "denoise": prop("number", minimum=.1, maximum=1),
        "steps": prop("integer", minimum=10, maximum=50),
        "seed": prop("integer", minimum=-1, maximum=2**48),
        "provider": prop("string", maxLength=100),
    }


def register_image_edit(tool, prop, node, text, prompt):
    description = (
        "编辑图片并在原节点追加历史版本。用 reference_ids 引用其他图片节点作为道具、角色等参考。"
        "区域批注自动限制修改范围，可传 review_id 指定其中一条。"
        "用户只改背景/主体时指定 target=background/foreground；指定 selection 使用选区ID。"
    )
    tool("image_edit", description, {
        "node_id": node,
        "prompt": prompt,
        "mask_ref": text,
        "backend": prop("string", enum=["h3", "native"]),
        "name": node,
        "reference_ids": prop("array", items=node, maxItems=MAX_EDIT_REFERENCE_IMAGES,
                              description="额外参考图片的画布节点 ID，按顺序对应提示词中的 @参考图1、@参考图2 等。不要包含原图节点。仅 H3 编辑支持。"),
        "target": prop("string", enum=["whole", "foreground", "background", "selection"]),
        "selection_id": node,
        **edit_generation_fields(prop),
        "review_id": node,
    }, ["node_id", "prompt"])


def register_related_tools(tool, prop, node, text, prompt):
    generation_fields = edit_generation_fields(prop)
    tool("image_camera", "从本轮引用的图片版本重新构图，保留主体和场景，在原节点追加版本。正yaw向右环绕，正pitch为俯拍，负distance靠近主体。可设置焦段、光圈及镜头质感。", {
        "node_id":node, "camera_view":prop("object", additionalProperties=False, minProperties=1, properties={
            "yaw":prop("integer", minimum=-180, maximum=180), "pitch":prop("integer", minimum=-60, maximum=60),
            "distance":prop("integer", minimum=-100, maximum=100), "lens":prop("integer", enum=list(image_camera.LENSES)),
            "framing":prop("string", enum=list(image_camera.FRAMINGS)), "sensor":prop("string", enum=list(image_camera.SENSORS)),
            "optics":prop("string", enum=list(image_camera.OPTICS)), "aperture":prop("string", enum=list(image_camera.APERTURES)),
        }), "prompt":prompt, "count":prop("integer", minimum=1, maximum=4), "provider":generation_fields["provider"],
    }, ["node_id","camera_view"])
    tool("image_relight", "按参数为本轮引用的图片重新布光，在原节点追加版本。x 正值偏右，y 正值偏下，depth 正值在主体前方。temperature 负值偏冷、0 对应 5600 K、正值偏暖。", {
        "node_id":node, "relight":prop("object",additionalProperties=False,properties={
            key:prop("integer",minimum=low,maximum=high) for key,(low,high,_) in image_relight.CONTROLS.items()
        }), "prompt":prompt, "provider":generation_fields["provider"],
    }, ["node_id","relight"])
    tool("image_select", "生成并保存可跨轮复用的选区。foreground/background自动识别主体；manual等待用户在编辑器画区域；existing复用已保存选区。", {
        "node_id": node, "mode": prop("string", enum=["foreground", "background", "manual", "existing"]),
        "selection_id": node, "instruction": text}, ["node_id", "mode"])
    tool("image_layers_get", "查看图片的可编辑图层ID、顺序和参数。重绘结果自动拆成编辑前底图+生成区域，避免重复叠加。", {"node_id": node}, ["node_id"])
    layer_fields = {"name": node, "opacity": prop("number", minimum=0, maximum=1), "visible": prop("boolean"),
                    "x": prop("integer", minimum=-8192, maximum=8192), "y": prop("integer", minimum=-8192, maximum=8192),
                    "w": prop("integer", minimum=1, maximum=8192), "h": prop("integer", minimum=1, maximum=8192)}
    tool("image_layers_edit", "按图层ID调整、隐藏、排序或导入其他图片节点，合成并在原节点追加可继续编辑的新版本。先读取图层ID；顺序从底到顶。", {
        "node_id": node, "changes": prop("array", maxItems=16, items=prop("object", properties={"layer_id": node, **layer_fields}, required=["layer_id"], additionalProperties=False)),
        "add": prop("array", maxItems=8, items=prop("object", properties={"node_id": node, **layer_fields}, required=["node_id"], additionalProperties=False)),
        "remove": prop("array", items=node, maxItems=16), "order": prop("array", items=node, maxItems=16), "name": node}, ["node_id"])
    tool("image_extract", "提取生成区域或已保存选区，创建独立透明PNG节点。", {"node_id": node,
        "kind": prop("string", enum=["generated", "selection"]), "selection_id": node}, ["node_id", "kind"])
    tool("image_history", "读取图片历史版本、生成参数和已保存选区。version_index为从0开始的历史索引。", {"node_id": node}, ["node_id"])
    tool("image_reuse", "沿用历史编辑的原图、遮罩与生成参数重新生成，可覆盖提示词、种子和强度。在原节点追加历史版本，不在已编辑图片上重复叠加。", {
        "node_id": node, "version_index": prop("integer", minimum=0, maximum=4999), "prompt": prompt,
        "backend": prop("string", enum=["h3", "native"]), "name": node, **generation_fields}, ["node_id"])
    tool("image_compare", "向页面提供编辑前后对比，可指定另一张图片作为对照。", {"node_id": node, "before_node_id": node,
        "mode": prop("string", enum=["wipe", "split"])}, ["node_id"])
