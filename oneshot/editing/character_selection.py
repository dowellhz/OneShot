"""CPU semantic masks and pixel-space operations for character styling."""

from importlib.util import find_spec
from pathlib import Path
from threading import Lock
from typing import Callable

import numpy as np
from PIL import Image, ImageChops

MODEL_NAME = "selfie_multiclass_256x256.tflite"
TARGET_LABELS = {"hair": 1, "outfit": 4}
SKIN, FACE = 2, 3
DEFAULT_RADIUS, MAX_RADIUS = 16, 64
_MODEL_LOCK = Lock()
_interpreter = None
_model_path = None


def available(model: Path) -> bool:
    return model.is_file() and find_spec("ai_edge_litert") is not None


def predict(model: Path, image: Image.Image) -> np.ndarray:
    global _interpreter, _model_path
    if not available(model):
        raise ValueError("人物自动选区模型尚未安装，可继续手动选区")
    from ai_edge_litert.interpreter import Interpreter

    rgb = Image.new("RGB", image.size, (127, 127, 127))
    rgb.paste(image, mask=image.getchannel("A"))
    pixels = np.asarray(rgb.resize((256, 256), Image.Resampling.BILINEAR), dtype=np.float32)
    batch = (pixels / 127.5 - 1)[None, ...]
    with _MODEL_LOCK:
        if _model_path != model:
            interpreter = Interpreter(model_path=str(model), num_threads=2)
            interpreter.allocate_tensors()
            _interpreter, _model_path = interpreter, model
        runner = _interpreter
        runner.set_tensor(runner.get_input_details()[0]["index"], batch)
        runner.invoke()
        scores = runner.get_tensor(runner.get_output_details()[0]["index"])[0]
    return scores.argmax(axis=-1).astype(np.uint8)


def detect(model: Path, image: Image.Image, kind: str) -> dict[str, Image.Image]:
    import cv2

    labels = predict(model, image)
    foreground = (labels != 0).astype(np.uint8)
    # Group nearby hair, skin and clothes before selecting the main subject.
    joined = cv2.morphologyEx(foreground, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    count, components, stats, _ = cv2.connectedComponentsWithStats(joined)
    if count < 2:
        raise ValueError("未识别到目标区域，请用画笔或智能选物调整")
    main = components == (1 + stats[1:, cv2.CC_STAT_AREA].argmax())
    targets = (labels == TARGET_LABELS[kind]) & main
    if np.count_nonzero(targets) < 12:
        raise ValueError("未识别到目标区域，请用画笔或智能选物调整")

    def mask(bits: np.ndarray) -> Image.Image:
        alpha = Image.fromarray(bits.astype(np.uint8) * 255).resize(image.size, Image.Resampling.NEAREST)
        return ImageChops.multiply(alpha, image.getchannel("A"))

    # Fill eyes and lips within the face-skin contour before protecting the face.
    face = ((labels == FACE) & main).astype(np.uint8)
    face = cv2.morphologyEx(face, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(face, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(face, contours, -1, 1, cv2.FILLED)
    selection = mask(targets)
    if not selection.getbbox():
        raise ValueError("未识别到目标区域，请用画笔或智能选物调整")
    return {"selection": selection, "face_ref": mask(face), "skin_ref": mask((labels == SKIN) & main)}


def radius(value: object) -> int:
    if type(value) is not int or not 1 <= value <= MAX_RADIUS:
        raise ValueError("扩选距离须为 1–64 像素的整数")
    return value


def expand(mask: Image.Image, pixels: int) -> Image.Image:
    import cv2

    bounds = mask.getbbox()
    if not bounds:
        raise ValueError("请先选择要修改的区域")
    x0, y0, x1, y1 = bounds
    area = (max(0, x0 - pixels), max(0, y0 - pixels), min(mask.width, x1 + pixels), min(mask.height, y1 + pixels))
    outside = (np.asarray(mask.crop(area)) == 0).astype(np.uint8)
    distances = cv2.distanceTransform(outside, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    expanded = Image.new("L", mask.size)
    expanded.paste(Image.fromarray((distances <= pixels).astype(np.uint8) * 255), area[:2])
    return expanded


def protect(mask: Image.Image, settings: object, read: Callable[[str], Image.Image]) -> tuple[Image.Image, dict]:
    if not isinstance(settings, dict):
        raise ValueError("人物选区保护参数不正确")
    normalized = {"radius": radius(settings.get("radius", DEFAULT_RADIUS))}
    for name in ("face", "skin"):
        ref_key, flag_key = f"{name}_ref", f"protect_{name}"
        ref, enabled = settings.get(ref_key), settings.get(flag_key, True)
        if type(enabled) is not bool or (ref is not None and (not isinstance(ref, str) or not ref)):
            raise ValueError("人物选区保护参数不正确")
        normalized[flag_key] = enabled
        if ref:
            alpha = read(ref).getchannel("A")
            if alpha.size != mask.size:
                raise ValueError("保护遮罩尺寸必须与原图一致")
            if enabled:
                mask = ImageChops.multiply(mask, ImageChops.invert(alpha))
            normalized[ref_key] = ref
    if not mask.getbbox():
        raise ValueError("当前选区全部位于保护区域内，请调整选区")
    return mask, normalized
