"""Vidu video modes at the canvas and provider entry points."""

import asyncio
from unittest.mock import patch

from PIL import Image

import server
from chat_fixture import ChatFixture
from oneshot.providers import catalog, remote, vidu
from oneshot.storage import db


class ViduVideo(ChatFixture):
    async def test_canvas_preview_and_submission_use_the_same_vidu_inputs(self):
        self.enterContext(patch.object(db, "KEY_PATH", self.root / "secret.key"))
        pid = catalog.save(None, "vidu", "Vidu", {}, {"api_key": "fixture-vidu-token"}, True)
        provider = catalog.get(pid)
        self.assertNotEqual(catalog.public(provider)["secrets"]["api_key"], "fixture-vidu-token")
        ref = self.source["ref"]
        frames = [{"ref": ref, "role": "frame"}]
        subject = {"ref": ref, "role": "subject"}
        self.board["nodes"].append({"id":"video1", "type":"video", "name":"视频", "data":{}, "versions":[]})
        self.board["rev"] += 1
        server.board_path("test").write_text(server.agent_chat.dumps(self.board))
        clip = self.root / "vidu.mp4"
        server.film.encode_silent(clip, (Image.new("RGB", (64, 64)) for _ in range(12)), 64, 64, 12,
                                  lambda:False, lambda _:None)
        modes = [
            ("text2video", [], "viduq3-pro", "viduq3-pro"),
            ("img2video", frames, "viduq3-turbo", "viduq3-turbo"),
            ("start-end2video", frames * 2, "viduq3-pro", "viduq3-pro"),
            ("reference2video", [*frames, subject], "viduq3-pro", "viduq3"),
        ]
        for path, images, selected, upstream_model in modes:
            with self.subTest(path=path):
                prefix = "https://api.vidu.cn/ent/v2"
                payload = {"kind":"video", "board":"test", "provider":pid, "selected_model":selected,
                           "prompt":"沿着站台慢慢推进。" if not images else "从 @图1 开始。",
                           "images":images, "ar":9/16, "duration":6, "quality":"540p"}
                response = await self.client.post("/api/preview", json=payload)
                self.assertEqual(response.status, 200, await response.text())
                preview = await response.json()
                self.assertIn("540p", preview["mode"])
                if path == "reference2video":
                    self.assertIn("第 1 张参考图", preview["prompt"])
                    self.assertEqual(preview["inputs"][1]["prompt_reference"], "第 2 张参考图")
                    payload["reference_preview"] = preview["reference_preview"]

                async def upstream(_http, method, url, _name, **kwargs):
                    self.assertEqual(kwargs["headers"]["Authorization"], "Token fixture-vidu-token")
                    if method == "POST":
                        self.assertEqual(url, prefix + "/" + path)
                        body = kwargs["json"]
                        self.assertEqual(body["model"], upstream_model)
                        self.assertEqual(body["prompt"], preview["prompt"])
                        self.assertEqual((body["resolution"], body["duration"], body["audio"]), ("540p", 6, True))
                        self.assertEqual(body.get("aspect_ratio"), None if path in ("img2video","start-end2video") else "9:16")
                        self.assertEqual(len(body.get("images", [])), len(images))
                        for value in body.get("images", []):
                            self.assertTrue(value.startswith("data:image/jpeg;base64,"))
                        return {"task_id":"vidu-task"}
                    self.assertEqual(url, prefix + "/tasks/vidu-task/creations")
                    return {"state":"success", "creations":[{"url":"https://cdn.example/video.mp4"}]}

                async def download(_http, url, dst, _name):
                    self.assertEqual(url, "https://cdn.example/video.mp4")
                    dst.write_bytes(clip.read_bytes())

                with patch.object(vidu, "json_req", side_effect=upstream) as transport, \
                        patch.object(remote, "download", side_effect=download):
                    headers = {"X-OneShot-Node":"video1", "X-OneShot-Submission":f"vidu-test-{path}"}
                    response = await self.client.post("/api/generate", json=payload, headers=headers)
                    self.assertEqual(response.status, 200, await response.text())
                    job_id, = (await response.json())["ids"]
                    async with asyncio.timeout(2):
                        while server.JOBS[job_id]["state"] in ("queued","running"):
                            await asyncio.sleep(.01)
                    task = db.one("SELECT request,state,error FROM tasks WHERE id=?", job_id)
                    self.assertEqual(task["state"], "done", task["error"])
                    self.assertEqual(server.task_settings(task["request"])["remote_video"]["task_id"], "vidu-task")
                    self.assertNotIn("fixture-vidu-token", task["request"])
                    retry = await self.client.post("/api/generate", json=payload, headers=headers)
                    self.assertEqual(retry.status, 200, await retry.text())
                    self.assertEqual((await retry.json())["ids"], [job_id])
                    self.assertEqual(transport.await_count, 2)

        response = await self.client.post("/api/generate", json={**payload, "images":[subject]*8, "reference_preview":None})
        self.assertEqual(response.status, 400)
        self.assertIn("7 张参考图", await response.text())

    async def test_connection_queries_credits_and_failure_uses_the_task_error(self):
        provider = {"kind": "vidu", "config": {"region": "intl"}, "secrets": {"api_key": "fixture"}}
        with patch.object(vidu, "json_req", return_value={"remains":[]}) as request:
            self.assertTrue((await remote.test(self.http, provider))["ok"])
            self.assertEqual(request.call_args.args[1:3], ("GET", "https://api.vidu.com/ent/v2/credits"))
        with patch.object(vidu, "json_req", return_value={"state":"failed","err_code":"CreditInsufficient"}):
            with self.assertRaisesRegex(catalog.ProviderError, "CreditInsufficient"):
                await vidu.result_url(self.http, provider, "failed-task")
