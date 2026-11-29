import unittest

from PIL import ImageChops

from oneshot.editing import previs, previs_acting


class PrevisActingTests(unittest.TestCase):
    def setUp(self):
        def item(ident, shape, x, height, depth=1):
            return {"id": ident, "label": ident, "shape": shape, "width": 1, "height": height, "depth": depth,
                    "keys": [{"t": 0, "x": x, "y": 0, "z": 0, "yaw": 0, "ease": "linear"}]}

        mother, father = item("mother", "figure", 0, 2), item("father", "figure", 1.5, 2)
        prop = item("straw", "box", 3, .3, .2)
        mother["stances"] = [{"t": 0, "pose": [0, -.38, .58, .5, .45, .5, .3, -.17, 0, 0, .17, 0, 0]}]
        father["shifts"] = [{"t": 0, "x": 0, "y": 0, "z": .25}, {"t": 24, "x": .5, "y": 0, "z": 0}]
        prop["attachments"] = [{"t": 0, "actor": "mother", "joint": "rightHand", "yaw": 0},
                               {"t": 24, "actor": "father", "joint": "leftHand", "yaw": 0},
                               {"t": 48, "actor": None, "offset": [-1.4, .59, .25], "yaw": 0}]
        self.raw = {"duration": 4, "aspect": "1:1", "objects": [mother, father, prop],
                    "camera": [{"t": 0, "x": 1, "y": 2, "z": 5, "tx": 1, "ty": 1, "tz": 0,
                                "fov": 45, "ease": "linear"}],
                    "cameraShifts": [{"t": 48, "x": .2, "y": 0, "z": 0}]}

    def test_pose_and_attachments_are_retained_and_sample_at_the_correct_frame(self):
        scene = previs.validate(self.raw)
        prop = scene["objects"][2]
        self.assertEqual(scene["objects"][0]["stances"], self.raw["objects"][0]["stances"])

        def position(tick):
            pose = previs_acting.object_at(scene, prop, tick, previs.sample, previs.POSE_FIELDS)
            return tuple(round(pose[axis], 4) for axis in ("x", "y", "z"))

        self.assertEqual(position(23), (.45, .85, .3))
        self.assertEqual(position(24), (1.6, .59, .25))
        self.assertEqual(position(47), position(48))
        for a, b in ((23, 24), (47, 48)):
            self.assertIsNotNone(ImageChops.difference(previs.paint(scene,a,216,216),
                                                        previs.paint(scene,b,216,216)).getbbox())
        neutral = previs.validate(self.raw)
        neutral["objects"][0].pop("stances")
        self.assertIsNotNone(ImageChops.difference(previs.paint(scene,0,216,216),
                                                    previs.paint(neutral,0,216,216)).getbbox())

    def test_attachment_target_and_timing_are_validated(self):
        self.raw["objects"][2]["attachments"][0]["actor"] = "straw"
        with self.assertRaisesRegex(ValueError, "道具绑定"):
            previs.validate(self.raw)
        self.raw["objects"][2]["attachments"][0].update(actor="mother", t=24)
        with self.assertRaisesRegex(ValueError, "按时间排列"):
            previs.validate(self.raw)
