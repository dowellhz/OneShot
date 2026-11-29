"""Validate extra image inputs and translate their prompt labels."""

import re


MAX_EDIT_REFERENCE_IMAGES = 4


def validate_edit_references(references: object, backend: str) -> list[dict]:
    if (not isinstance(references, list) or len(references) > MAX_EDIT_REFERENCE_IMAGES
            or any(not isinstance(image, dict) or not isinstance(image.get("ref"), str)
                   or not image["ref"] for image in references)):
        raise ValueError(f"请提供至多 {MAX_EDIT_REFERENCE_IMAGES} 张有效的额外参考图")
    if references and backend == "native":
        raise ValueError("原生重绘不支持额外参考图，请使用 H3 编辑")
    return references


def edit_reference_prompt(prompt: str, count: int, context_count: int) -> tuple[str, str]:
    labels = {str(index): f"@图{context_count + index}" for index in range(1, count + 1)}

    def resolve(match):
        label = labels.get(match[1])
        if label is None:
            raise ValueError(f"提示词引用了未提供的额外参考图 {match[0]}")
        return label

    resolved = re.sub(r"@参考图([0-9]+)", resolve, prompt)
    instruction = f"{'、'.join(labels.values())} 是额外参考素材，仅用于修改要求指定的细节。" if labels else ""
    return instruction, resolved
