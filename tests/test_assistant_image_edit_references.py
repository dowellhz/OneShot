"""Assistant edits pass pinned prop images to the generator and retain them for reuse."""

from unittest.mock import patch

from aiohttp import web
from PIL import Image, ImageDraw

import server
from chat_fixture import ChatFixture, answer, call
from oneshot.assistant import agent_editing
from oneshot.editing import image_editor
from oneshot.generation import requests as generation_requests
from oneshot.storage import db


class AssistantImageEditReferences(ChatFixture):
    async def test_whole_image_offsets_only_the_original_when_numbering_references(self):
        refs = [image_editor.save(server.COMFY_DIR, Image.new("RGB", (32, 32), color), kind="input")
                for color in ("red", "blue")]
        raw = image_editor.prepare(server.COMFY_DIR, {
            "ref": self.source["ref"], "mode": "whole", "images": refs,
            "prompt": "使用 @参考图1 的吸管和 @参考图2 的杯子",
        })
        self.assertEqual(raw["images"][1:], refs)
        self.assertIn("使用 @图2 的吸管和 @图3 的杯子", raw["prompt"])

    async def test_masked_edit_keeps_original_and_pins_the_extra_reference_for_reuse(self):
        straw = image_editor.save(server.COMFY_DIR, Image.new("RGB", (32, 32), "red"), kind="input")
        newer = image_editor.save(server.COMFY_DIR, Image.new("RGB", (32, 32), "blue"), kind="input")
        self.board["nodes"].append({"id":"n3","type":"image","name":"吸管","x":620,"y":0,
                                    "data":{"asset":{"kind":"prop"}},"versions":[straw,newer],"cur":1,"job":None})
        self.board["nodes"].append({"id":"upstream","type":"image","name":"首帧","x":0,"y":300,
                                    "data":{},"versions":[straw,newer],"cur":1,"job":None})
        self.board["edges"].append({"from":"upstream","to":"n1","prompt_slot":1,"image_use":"camera"})
        self.board["nodes"][0]["frame_follow"] = {"status":"failed","key":"previous-queue",
            "inputs":[{"node":"upstream","ref":straw["ref"],"prior_refs":[straw["ref"]]}]}
        server.write_board(server.board_path("test"), self.board)
        mask = Image.new("L", (128, 96))
        ImageDraw.Draw(mask).rectangle((30, 20, 80, 70), fill=255)
        selected = agent_editing.store_selection(self.svc, self.sid, "n1", self.source["ref"], mask, "manual")
        prompt = "让杯子插上 @参考图1 所示的红色吸管"
        edit = {"node_id":"n1","prompt":prompt,"selection_id":selected["selection_id"],"reference_ids":["n3"],"feather":0}
        self.svc.model.side_effect = [call("image_edit", edit), answer(),
                                      call("image_reuse", {"node_id":"n1"}), answer()]
        submissions = []

        async def generate(_req, raw):
            submissions.append(raw)
            spec = raw["_image_edit"]
            self.assertEqual(len(raw["images"]), 3)
            self.assertEqual(raw["images"][2]["ref"], straw["ref"])
            self.assertIn("@图2 的粉色覆盖区", raw["prompt"])
            self.assertIn("让杯子插上 @图3 所示的红色吸管", raw["prompt"])
            self.assertEqual(spec["source"], self.source["ref"])
            self.assertEqual(spec["recipe"]["prompt"], prompt)
            self.assertEqual(spec["recipe"]["images"][0]["version"], 1)
            x0, y0, x1, y1 = spec["bounds"]
            green = image_editor.save(server.COMFY_DIR, Image.new("RGB", (x1 - x0, y1 - y0), "green"))
            outputs = image_editor.composite(server.COMFY_DIR, spec, [green])
            jid = str(len(submissions)).zfill(12)
            server.JOBS[jid] = {"state":"done","created":1,"meta":{"uid":7,"seed":77},"outputs":outputs}
            return web.json_response({"ids":[jid]})

        with patch.object(generation_requests, "generate_request", side_effect=generate):
            response = await self.client.post(f"/api/chat/sessions/{self.sid}/messages", json={
                "text": "按参考图给这张图加吸管",
                "request_key": "edit-with-straw",
                "selected": ["n1", "n3"],
                "selected_versions": [{"node_id":"n3","ref":straw["ref"]}],
            })
            self.assertEqual(response.status, 200, await response.text())
            rid = (await response.json())["id"]
            await self.wait(rid)
            self.assertEqual(db.one("SELECT state FROM chat_calls WHERE run_id=?", rid)["state"], "done")
            self.assertNotIn("frame_follow", self.load()["nodes"][0])
            rid = await self.send("用同样的原图和吸管重试", key="reuse-with-straw")
            await self.wait(rid)
            self.assertEqual(db.one("SELECT state FROM chat_calls WHERE run_id=?", rid)["state"], "done")

        self.assertEqual(len(submissions), 2)
        saved = self.load()
        self.assertEqual(len(saved["nodes"]), 4)
        self.assertEqual(saved["edges"], [
            {"from":"upstream","to":"n1","prompt_slot":1,"image_use":"camera"},
            {"from":"n3","to":"n1","prompt_slot":2,"image_use":"prop","ref":straw["ref"]},
        ])
        versions = self.load()["nodes"][0]["versions"]
        self.assertEqual(len(versions), 3)
        result = image_editor.load(server.COMFY_DIR, versions[-1]["ref"])
        original = image_editor.load(server.COMFY_DIR, self.source["ref"])
        self.assertEqual(result.getpixel((0, 0)), original.getpixel((0, 0)))
        self.assertNotEqual(result.getpixel((50, 50)), original.getpixel((50, 50)))
        self.assertEqual(versions[-1]["edit"]["recipe"]["images"][0]["ref"], straw["ref"])

    async def test_missing_and_unsupported_references_do_not_submit(self):
        self.svc.model.side_effect = [
            call("image_edit", {"node_id":"n1","prompt":"采用额外参考图","reference_ids":["n2"]}), answer(),
            call("image_edit", {"node_id":"n1","prompt":"采用额外参考图","reference_ids":["n2"],"backend":"native"}), answer(),
            call("image_edit", {"node_id":"n1","prompt":"采用 @参考图1"}), answer(),
        ]
        with patch.object(generation_requests, "generate_request") as generate:
            for index, error in enumerate(("图片节点不存在", "原生重绘不支持", "未提供的额外参考图")):
                rid = await self.send(key=f"invalid-edit-reference-{index}")
                await self.wait(rid)
                record = db.one("SELECT result FROM chat_calls WHERE run_id=?", rid)
                self.assertIn(error, record["result"])
            generate.assert_not_called()
