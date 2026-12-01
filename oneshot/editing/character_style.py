"""Prompts for editing a character's appearance with optional masking."""

LABELS = {"hair": "换发型", "outfit": "换服装"}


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
