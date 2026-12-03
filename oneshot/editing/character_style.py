"""Prompts for editing a character's appearance with optional masking."""

LABELS = {"hair": "换发型", "outfit": "换服装"}
# Used without a selection, when the model locates the hair or outfit from the description.
WHOLE_IMAGE_INSTRUCTION = "@图1 是待编辑原图。请根据造型要求定位改动部位，保持原构图、背景、光线和画风。输出完整画面。造型要求："


def validate(value: object, mode: str, backend: str) -> str:
    if not isinstance(value, str) or value not in LABELS:
        raise ValueError("请选择换发型或换服装")
    if mode not in ("region", "whole") or backend != "h3":
        raise ValueError("人物造型需要使用参考图编辑，可指定局部选区")
    return value


def generation_prompt(kind: str, description: str, has_reference: bool) -> str:
    if kind == "hair":
        parts = ["只修改指定角色的发型，保持角色的五官、脸型、表情、头部姿势和服装。"]
        if has_reference:
            parts.append("采用 @参考图1 的发型轮廓、发色和发丝质感，保留原角色的脸和画风。")
    else:
        parts = ["根据造型要求定位原图中需要更换的服装，只修改对应的衣物与必要的衣物覆盖区域。"
                 "保持角色的五官、发型、体型、姿势和手部或爪子的位置。"
                 "角色是动物时保留物种、毛色、花纹和原有肢体特征。"]
        if has_reference:
            parts.append("采用 @参考图1 的服装，保留剪裁、颜色、面料、图案和配件细节。让服装贴合原角色的姿势和光线。")
    if description:
        parts.append("造型要求（优先于参考细节）：" + description)
    return "".join(parts)


def prepare(p: dict, mode: str, backend: str, prompt: str, references: list[dict],
            other_edit: bool) -> tuple[str | None, str]:
    """Validate the styling fields of an image edit request.

    Returns the style kind (``None`` for other edits) and the edit prompt passed
    to the model. ``other_edit`` is true when a camera or lighting change is requested.
    """
    if "character_style" not in p:
        return None, prompt
    style = validate(p["character_style"], mode, backend)
    if other_edit:
        raise ValueError("请分别提交人物造型、换机位或布光")
    if mode == "whole" and ("mask" in p or "character_selection" in p):
        raise ValueError("使用选区或保护遮罩时，请提交局部重绘")
    if not isinstance(p.get("prompt", ""), str) or not (prompt or references):
        raise ValueError("请输入造型描述或添加参考图")
    if len(references) > 1:
        raise ValueError("人物造型最多使用一张参考图")
    if references and references[0]["ref"] == p.get("ref"):
        raise ValueError("请选择另一张图片作为造型参考")
    return style, generation_prompt(style, prompt, bool(references))
