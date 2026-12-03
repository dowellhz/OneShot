"""CPU semantic masks and pixel-space operations for character styling."""

from importlib.util import find_spec
from pathlib import Path
from threading import Lock
from typing import Callable, Sequence

import numpy as np
from PIL import Image, ImageChops

MODEL_NAME = "selfie_multiclass_256x256.tflite"
# Bump when detection output changes so cached masks from older logic are not reused.
ALGORITHM_VERSION = 2
MODEL_SIZE = 256
# Long-side cap (pixels) of the label map used for connected components and contours.
WORK_SIZE = 1024
TARGET_LABELS = {"hair": 1, "outfit": 4}
SKIN, FACE = 2, 3
DEFAULT_RADIUS, MAX_RADIUS = 16, 64
MAX_POINTS = 32
# Smallest target area, in model cells, accepted as a detection.
MIN_TARGET_CELLS = 12
NOT_FOUND = "未识别到目标区域，请用画笔或智能选物调整"
_MODEL_LOCK = Lock()
_interpreter = None
_model_path = None


def available(model: Path) -> bool:
    return model.is_file() and find_spec("ai_edge_litert") is not None


def predict(model: Path, image: Image.Image) -> np.ndarray:
    """Return model scores (256, 256, classes) for ``image`` letterboxed at the top-left of a square.

    The model expects a square input; padding instead of stretching keeps the
    character's proportions on wide or tall images.
    """
    global _interpreter, _model_path
    if not available(model):
        raise ValueError("人物自动选区模型尚未安装，可继续手动选区")
    from ai_edge_litert.interpreter import Interpreter

    side = max(image.size)
    square = Image.new("RGB", (side, side), (127, 127, 127))
    square.paste(image, mask=image.getchannel("A"))
    pixels = np.asarray(square.resize((MODEL_SIZE, MODEL_SIZE), Image.Resampling.BILINEAR), dtype=np.float32)
    batch = (pixels / 127.5 - 1)[None, ...]
    with _MODEL_LOCK:
        if _model_path != model:
            interpreter = Interpreter(model_path=str(model), num_threads=2)
            interpreter.allocate_tensors()
            _interpreter, _model_path = interpreter, model
        runner = _interpreter
        runner.set_tensor(runner.get_input_details()[0]["index"], batch)
        runner.invoke()
        return runner.get_tensor(runner.get_output_details()[0]["index"])[0].copy()


def aligned_labels(scores: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Upsample letterboxed scores bilinearly, crop the padding and return per-pixel labels.

    The result is at most ``WORK_SIZE`` pixels on the long side, with the same
    aspect ratio as ``size`` (width, height) of the source image.
    """
    import cv2

    width, height = size
    side = max(width, height)
    work = min(side, WORK_SIZE)
    upsampled = cv2.resize(np.ascontiguousarray(scores, dtype=np.float32), (work, work),
                           interpolation=cv2.INTER_LINEAR)
    if upsampled.ndim == 2:
        upsampled = upsampled[..., None]
    rows, cols = max(1, round(height * work / side)), max(1, round(width * work / side))
    return upsampled[:rows, :cols].argmax(axis=-1).astype(np.uint8)


def _kernel(labels: np.ndarray) -> np.ndarray:
    # 5 model cells at the 256 grid, scaled to the working resolution.
    size = max(5, round(5 * max(labels.shape) / MODEL_SIZE)) | 1
    return np.ones((size, size), np.uint8)


def _min_target(labels: np.ndarray) -> float:
    cell = max(labels.shape) / MODEL_SIZE
    return MIN_TARGET_CELLS * cell * cell


def _subject(labels: np.ndarray, size: tuple[int, int], points: Sequence[tuple[float, float]],
             target: np.ndarray) -> np.ndarray:
    """Pick the character(s) under the clicked points.

    Without clicks, pick the largest character that shows the target (hair or
    clothes), so a larger character without it does not hide a smaller one.
    """
    import cv2

    foreground = (labels != 0).astype(np.uint8)
    # Group nearby hair, skin and clothes before selecting a character.
    joined = cv2.morphologyEx(foreground, cv2.MORPH_CLOSE, _kernel(labels))
    count, components, stats, _ = cv2.connectedComponentsWithStats(joined)
    if count < 2:
        raise ValueError(NOT_FOUND)
    if not points:
        found = np.bincount(components[target], minlength=count)
        for component in 1 + np.argsort(-stats[1:, cv2.CC_STAT_AREA], kind="stable"):
            if found[component] >= _min_target(labels):
                return components == component
        raise ValueError(NOT_FOUND)
    rows, cols = labels.shape
    width, height = size
    hits = {int(components[min(rows - 1, int(y * rows / height)), min(cols - 1, int(x * cols / width))])
            for x, y in points}
    hits.discard(0)
    if not hits:
        raise ValueError("点击位置未识别到人物，请点在角色身上，或清空选区后自动识别")
    return np.isin(components, sorted(hits))


def detect(model: Path, image: Image.Image, kind: str,
           points: Sequence[tuple[float, float]] = ()) -> dict[str, Image.Image]:
    """Return full-size alpha masks: ``selection`` plus ``face_ref`` and ``skin_ref`` protections.

    ``points`` are positive clicks in source pixels; they choose which character to use.
    """
    import cv2

    for x, y in points:
        if not (0 <= x < image.width and 0 <= y < image.height):
            raise ValueError("选物点击超出图片范围")
    labels = aligned_labels(predict(model, image), image.size)
    target = labels == TARGET_LABELS[kind]
    subject = _subject(labels, image.size, points, target)
    targets = target & subject
    if np.count_nonzero(targets) < _min_target(labels):
        raise ValueError(NOT_FOUND)
    alpha = image.getchannel("A")

    def mask(bits: np.ndarray) -> Image.Image:
        # Bilinear upsampling then thresholding gives smooth edges instead of label-map steps.
        smooth = cv2.resize(bits.astype(np.uint8) * 255, image.size, interpolation=cv2.INTER_LINEAR)
        return ImageChops.multiply(Image.fromarray(((smooth >= 128) * 255).astype(np.uint8)), alpha)

    # Fill eyes and lips within the face-skin contour before protecting the face.
    face = ((labels == FACE) & subject).astype(np.uint8)
    face = cv2.morphologyEx(face, cv2.MORPH_CLOSE, _kernel(labels))
    contours, _ = cv2.findContours(face, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(face, contours, -1, 1, cv2.FILLED)
    selection = mask(targets)
    if not selection.getbbox():
        raise ValueError(NOT_FOUND)
    return {"selection": selection, "face_ref": mask(face), "skin_ref": mask((labels == SKIN) & subject)}


def radius(value: object) -> int:
    if value is None:
        return DEFAULT_RADIUS
    if type(value) is not int or not 1 <= value <= MAX_RADIUS:
        raise ValueError("扩选距离须为 1–64 像素的整数")
    return value


def points(value: object) -> list[tuple[float, float]]:
    """Validate smart-selection clicks and return the positive ones as (x, y) source pixels."""
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > MAX_POINTS:
        raise ValueError("请提供 0–32 个人物点击")
    positive = []
    for point in value:
        if not isinstance(point, dict) or point.get("label", 1) not in (0, 1) or any(
                type(point.get(axis)) not in (int, float) for axis in ("x", "y")):
            raise ValueError("人物点击格式不正确")
        if point.get("label", 1) == 1:
            positive.append((float(point["x"]), float(point["y"])))
    return positive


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
    normalized = {"radius": radius(settings.get("radius"))}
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
