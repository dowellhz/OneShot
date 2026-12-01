"""Prompts for editing a character's appearance within a selection."""

LABELS = {"hair": "换发型", "outfit": "换服装"}


def validate(value: object, mode: str, backend: str) -> str:
    if not isinstance(value, str) or value not in LABELS:
        raise ValueError("请选择换发型或换服装")
    if mode != "region" or backend != "h3":
        raise ValueError("人物造型需要使用参考图编辑和局部选区")
    return value


def generation_prompt(kind: str, description: str, has_reference: bool) -> str:
    if kind == "hair":
        parts = ["只修改该人物的发型，保持同一人物的五官、脸型、表情、头部姿势和服装。"]
        if has_reference:
            parts.append("采用 @参考图1 的发型轮廓、发色和发丝质感，保留原人物的脸和画风。")
    else:
        parts = ["只更换该人物的服装，保持五官、发型、体型、姿势和手部位置。"]
        if has_reference:
            parts.append("采用 @参考图1 的服装，保留剪裁、颜色、面料、图案和配件细节。让服装贴合原人物的姿势和光线。")
    if description:
        parts.append("造型要求（优先于参考细节）：" + description)
    return "".join(parts)
