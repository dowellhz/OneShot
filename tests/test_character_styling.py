"""Character styling: prompts, automatic regions, protection masks and their cache."""

import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageDraw
from aiohttp import web

from oneshot.editing import character_selection
from oneshot.editing import image_editor as editor
from oneshot.editing import image_routes
from oneshot.generation.media_files import ref_path
from oneshot.web import media as media_routes

from image_edit_fixture import ImageEditFixture

HAIR, SKIN, FACE, OUTFIT = 1, 2, 3, 4


def scores(cells: np.ndarray) -> np.ndarray:
    """One-hot model scores for a 256×256 label grid."""
    return np.eye(6, dtype=np.float32)[cells]


def two_characters() -> np.ndarray:
    """A wide 400×200 image letterboxed into the top half of the 256 grid.

    The large character is on the left and a small one on the right.
    """
    cells = np.zeros((256, 256), np.uint8)
    cells[20:120, 20:100] = OUTFIT
    cells[20:40, 30:90] = HAIR
    cells[40:60, 40:80] = FACE
    cells[48:53, 50:56] = 0  # an eye the model leaves unlabeled
    cells[100:120, 20:30] = SKIN
    cells[60:110, 200:240] = OUTFIT
    cells[60:70, 205:235] = HAIR
    return cells


def at(cell_x: float, cell_y: float) -> tuple[int, int]:
    """Source pixel of a grid cell centre for the 400×200 image (400 / 256 px per cell)."""
    return int((cell_x + .5) * 400 / 256), int((cell_y + .5) * 400 / 256)


class CharacterDetection(unittest.TestCase):
    def detect(self, kind="hair", points=()):
        image = Image.new("RGBA", (400, 200), (90, 90, 90, 255))
        with patch.object(character_selection, "predict", return_value=scores(two_characters())):
            return character_selection.detect(None, image, kind, points)

    def test_labels_keep_source_aspect_and_cap_working_size(self):
        cells = scores(np.zeros((256, 256), np.uint8))
        for size, shape in (((400, 200), (200, 400)), ((300, 900), (900, 300)), ((4000, 2000), (512, 1024))):
            with self.subTest(size=size):
                self.assertEqual(character_selection.aligned_labels(cells, size).shape, shape)

    def test_largest_character_is_default_and_click_selects_another(self):
        left, right = at(60, 30), at(220, 65)
        default = self.detect()["selection"]
        self.assertEqual(default.size, (400, 200))
        self.assertEqual((default.getpixel(left), default.getpixel(right)), (255, 0))
        clicked = self.detect(points=[right])["selection"]
        self.assertEqual((clicked.getpixel(left), clicked.getpixel(right)), (0, 255))
        both = self.detect(points=[left, right])["selection"]
        self.assertEqual((both.getpixel(left), both.getpixel(right)), (255, 255))
        self.assertEqual(set(default.getdata()), {0, 255})

    def test_without_clicks_the_largest_character_showing_the_target_is_used(self):
        cells = two_characters()
        cells[20:40, 30:90] = OUTFIT  # the large character's hair is covered, e.g. by a hood
        image = Image.new("RGBA", (400, 200), (90, 90, 90, 255))
        with patch.object(character_selection, "predict", return_value=scores(cells)):
            selection = character_selection.detect(None, image, "hair")["selection"]
        self.assertEqual((selection.getpixel(at(60, 30)), selection.getpixel(at(220, 65))), (0, 255))

    def test_face_protection_fills_unlabeled_features_inside_the_face(self):
        regions = self.detect("outfit")
        self.assertEqual(regions["face_ref"].getpixel(at(52, 50)), 255)
        self.assertEqual(regions["skin_ref"].getpixel(at(25, 110)), 255)
        self.assertEqual(regions["selection"].getpixel(at(52, 50)), 0)

    def test_missing_targets_and_bad_clicks_are_reported(self):
        for points, message in (([at(150, 60)], "点击位置未识别到人物"), ([(400, 10)], "选物点击超出图片范围")):
            with self.subTest(points=points), self.assertRaisesRegex(ValueError, message):
                self.detect(points=points)
        image = Image.new("RGBA", (400, 200), "white")
        with patch.object(character_selection, "predict", return_value=scores(np.zeros((256, 256), np.uint8))):
            with self.assertRaisesRegex(ValueError, "未识别到目标区域"):
                character_selection.detect(None, image, "hair")


class CharacterStylingAPI(ImageEditFixture):
    async def test_character_styling_submits_reference_after_mask_guide_and_preserves_source(self):
        ref = editor.save(self.root, Image.new("RGB", (128, 96), "red"), kind="input")["ref"]
        outfit = {**self.payload(), "character_style": "outfit", "prompt": "", "images": [{"ref": ref}]}
        hair = {**self.payload(), "character_style": "hair", "prompt": "深棕色齐肩卷发"}
        whole = {"ref":self.source,"mode":"whole","character_style":"outfit",
                 "prompt":"把小猫的粉色针织衫换成浅蓝色","images":outfit["images"]}

        with patch.object(image_routes.generation_requests, "generate_request", side_effect=lambda *_: web.json_response({})) as submit:
            for payload in (outfit, hair, whole):
                response = await self.client.post("/api/image-edit/generate", json=payload)
                self.assertEqual(response.status, 200, await response.text())

        outfit_request, hair_request, whole_request = [call.args[1] for call in submit.await_args_list]
        self.assertEqual(outfit_request["images"][2:], outfit["images"])
        self.assertIn("@图2 的粉色覆盖区", outfit_request["prompt"])
        self.assertIn("采用 @图3 的服装", outfit_request["prompt"])
        self.assertIn("五官、发型、体型、姿势", outfit_request["prompt"])
        self.assertEqual(len(hair_request["images"]), 2)
        self.assertIn("保持角色的五官", hair_request["prompt"])
        self.assertIn(hair["prompt"], hair_request["prompt"])
        self.assertEqual(whole_request["images"][1:], whole["images"])
        self.assertIn("采用 @图2 的服装", whole_request["prompt"])
        self.assertIn("保留物种、毛色、花纹", whole_request["prompt"])
        self.assertIn(whole["prompt"], whole_request["prompt"])
        self.assertNotIn("粉色覆盖区", whole_request["prompt"])
        self.assertNotIn("mask", whole_request["_image_edit"]["recipe"])

        spec = outfit_request["_image_edit"]
        x0, y0, x1, y1 = spec["bounds"]
        candidate = editor.save(self.root, Image.new("RGB", (x1 - x0, y1 - y0), "green"))
        output = editor.composite(self.root, spec, [candidate])[0]
        image = editor.load(self.root, output["ref"])
        self.assertEqual(image.getpixel((15, 15)), editor.load(self.root, self.source).getpixel((15, 15)))
        self.assertEqual(image.getpixel((75, 75)), (0, 128, 0, 255))
        recipe = output["extra"]["edit"]["recipe"]
        self.assertEqual(recipe["character_style"], "outfit")
        self.assertEqual(recipe["images"], outfit["images"])
        self.assertEqual(editor.prepare(self.root, recipe)["prompt"], outfit_request["prompt"])

    async def test_character_styling_rejects_invalid_requests_and_unauthorized_references(self):
        ref = editor.save(self.root, Image.new("RGB", (128, 96), "red"), kind="input")["ref"]
        style = {**self.payload(), "character_style": "outfit"}
        with patch.object(image_routes.generation_requests, "generate_request") as submit:
            for fields in ({"character_style": []}, {"mode": "whole"}, {"backend": "native"},
                           {"prompt": ""}, {"images": [{"ref": ref}, {"ref": ref}]},
                           {"images": [{"ref": self.source}]}):
                with self.subTest(fields=fields):
                    response = await self.client.post("/api/image-edit/generate", json={**style, **fields})
                    self.assertEqual(response.status, 400, await response.text())
            with patch.object(media_routes, "can_read_media", side_effect=lambda user, media_ref: media_ref != ref):
                response = await self.client.post("/api/image-edit/generate", json={**style, "images": [{"ref": ref}]},
                                                  headers={"X-Test-Role": "user"})
                self.assertEqual(response.status, 403, await response.text())
            submit.assert_not_called()

    async def test_automatic_character_regions_protect_expanded_and_manually_edited_masks(self):
        target = Image.new("L", (256, 192))
        ImageDraw.Draw(target).rectangle((50, 50, 100, 100), fill=255)
        face = Image.new("L", target.size)
        skin = Image.new("L", target.size)
        ImageDraw.Draw(face).rectangle((60, 60, 69, 69), fill=255)
        ImageDraw.Draw(skin).rectangle((80, 80, 89, 89), fill=255)
        url = "/api/image-edit/character-selection"
        with patch.object(character_selection, "detect", return_value={"selection":target,"face_ref":face,"skin_ref":skin}):
            result = await self.client.post(url, json={"ref":self.source,"kind":"outfit"})
            self.assertEqual(result.status, 200, await result.text())
            refs = await result.json()
        self.assertEqual(editor.load(self.root, refs["selection"]).getchannel("A").tobytes(), target.tobytes())
        result = await self.client.post(url, json={"ref":self.source,"mask":self.mask,"radius":12})
        self.assertEqual(result.status, 200, await result.text())
        expanded = editor.load(self.root, (await result.json())["selection"]).getchannel("A")
        raw = editor.save(self.root, expanded, kind="input")["ref"]
        selection = {"face_ref":refs["face_ref"],"skin_ref":refs["skin_ref"],"protect_face":True,"protect_skin":True,"radius":12}
        request = {**self.payload(),"mask":raw,"character_style":"outfit","character_selection":selection}
        spec = editor.prepare(self.root, request)["_image_edit"]
        mask = editor.load(self.root, spec["mask"]).convert("L")
        self.assertEqual([mask.getpixel(p) for p in ((40,60),(65,65),(85,85),(24,60))], [255,0,0,0])
        self.assertEqual(spec["recipe"]["character_selection"], selection)

    async def test_selection_requests_are_validated_and_expand_uses_default_radius(self):
        url = "/api/image-edit/character-selection"
        for points in ("x", [{"x": "1", "y": 1}], [{"x": 1, "y": 1, "label": 2}], [{"x": 1, "y": 1}] * 33):
            with self.subTest(points=points):
                response = await self.client.post(url, json={"ref": self.source, "kind": "hair", "points": points})
                self.assertEqual(response.status, 400, await response.text())
        response = await self.client.post(url, json={"ref": self.source, "mask": self.mask})
        self.assertEqual(response.status, 200, await response.text())
        expanded = editor.load(self.root, (await response.json())["selection"]).getchannel("A")
        self.assertEqual([expanded.getpixel((x, 75)) for x in (40, 30)], [255, 0])

    async def test_repeat_selection_reuses_compact_masks_per_user(self):
        target = Image.new("L", (256, 192))
        ImageDraw.Draw(target).rectangle((50, 50, 100, 100), fill=255)
        empty = Image.new("L", target.size)
        url, payload = "/api/image-edit/character-selection", {"ref": self.source, "kind": "hair",
                                                               "points": [{"x": 60, "y": 60, "label": 1}]}
        regions = {"selection": target, "face_ref": empty, "skin_ref": empty}
        with patch.object(character_selection, "detect", return_value=regions) as detect:
            first, again = [await (await self.client.post(url, json=payload)).json() for _ in range(2)]
            other = await (await self.client.post(url, json=payload, headers={"X-Test-Uid": "8"})).json()
        self.assertEqual(detect.call_count, 2)
        self.assertEqual(detect.call_args.args[3], [(60.0, 60.0)])
        self.assertEqual(first, again)
        self.assertEqual(list(first), ["selection"])
        self.assertNotEqual(first["selection"], other["selection"])
        with Image.open(ref_path(self.root, first["selection"])) as stored:
            self.assertEqual(stored.mode, "LA")
