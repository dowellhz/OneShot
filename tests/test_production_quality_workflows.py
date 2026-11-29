"""Regression coverage for project drafts, finished shot review, and paired evaluation."""

import copy
import json
from unittest.mock import AsyncMock, patch
from urllib.error import HTTPError
import wave

from PIL import Image

from chat_fixture import ChatFixture, answer, call
from oneshot import config
from oneshot.editing import render
from oneshot.editing.dialogue_compare import dialogue_differences
from oneshot.generation import video_quality_judge
from oneshot.generation.media_files import SR
from oneshot.storage import db
from oneshot.web.media import grant_media
from scripts import shot_review_benchmark
import server


class ProductionQualityWorkflows(ChatFixture):
    def clips(self):
        path, ref = render._new(config.COMFY_DIR,"output","fixture-shot",".mp4")
        render.encode_silent(path,(Image.new("RGB",(64,64),"navy") for _ in range(48)),
                             64,64,24,lambda:False,lambda _:None)
        grant_media({"id":7},ref)
        return ref

    async def test_finished_shot_report_pins_media_and_reports_visual_and_missing_speech(self):
        ref = self.clips()
        fields = {"ref":ref,"brief":"A ball reaches the ground.","dialogue":["Woman: I found it."],"frames":[]}
        path = "/api/wizard/shot-review"
        denied = await self.client.post(path,json=fields,headers={"X-Uid":"8"})
        self.assertEqual(denied.status,403)
        checks = {name:{"observation":"Timestamps show consistent framing","status":"pass","requirement":"","at":0}
                  for name in video_quality_judge.CRITERIA}
        checks["action"] = {"observation":"Ball remains above the ground","status":"fail",
                            "requirement":"A ball reaches the ground.","at":0}
        llm = AsyncMock()
        llm.local_vision_available = lambda: True
        llm.local_vision.return_value = json.dumps({"checks":checks})
        with patch.dict(self.app,{"llm":llm}):
            response = await self.client.post(path,json=fields)
        self.assertEqual(response.status,200,await response.text())
        result = await response.json()
        self.assertEqual((result["ref"],result["status"]),(ref,"needs_work"))
        self.assertEqual(result["visual"]["details"]["action"]["at"],0)
        self.assertEqual(result["speech"]["differences"][0]["type"],"missing")
        self.assertIn("A ball reaches the ground",result["repair"])
        self.assertGreater(sum(item["type"]=="image_url" for item in llm.local_vision.await_args.args[1]),5)

    async def test_project_draft_load_conflict_and_assistant_edit_share_revision_history(self):
        video = self.clips()
        path, audio = render._new(config.COMFY_DIR,"output","fixture-voice",".wav")
        with wave.open(str(path),"wb") as wav:
            wav.setparams((1,2,SR,0,"NONE",""))
            wav.writeframes(b"\0\0"*SR)
        grant_media({"id":7},audio)
        self.board["nodes"].append({"id":"voice","type":"audio","name":"Voice","x":0,"y":0,"data":{},
                                    "cur":0,"versions":[{"ref":audio}]})
        server.write_board(server.board_path("test"),self.board)
        route = "/api/film-draft/test"
        cut = {"spec":{"clips":[{"kind":"video","ref":video,"in":0,"out":2,
                                 "captions":[{"start":.25,"end":1,"text":"Caption"}]}],
                       "bgm":{"ref":audio,"volume":.8}}}
        unchanged = copy.deepcopy(cut["spec"]["clips"])
        response = await self.client.put(route,json={"revision":0,"draft":cut})
        self.assertEqual(response.status,200,await response.text())
        first = await response.json()
        self.assertEqual(first["revision"],1)
        denied = await self.client.get(route,headers={"X-Uid":"8"})
        self.assertEqual(denied.status,403)
        self.svc.model.side_effect = [
            call("project_timeline_get",{},"read"),
            call("project_timeline_audio_edit",{"revision":1,"edit":{"changes":[{"number":1,"volume":.2}]},
                                               "add":{"audio":{"node_id":"voice"},"start":1.5}},"edit"),
            answer(),
        ]
        run = await self.send("Add voice to the project draft and reduce the music",key="project-audio",selected=["voice"])
        await self.wait(run,timeout=10)
        results = [json.loads(row["result"]) for row in db.q(
            "SELECT result FROM chat_calls WHERE run_id=? ORDER BY rowid",run)]
        self.assertEqual([result["revision"] for result in results],[1,2])
        self.assertEqual(results[0]["clips"][0]["start"],0)
        self.assertFalse(results[1]["rendered"])
        latest = await (await self.client.get(route)).json()
        self.assertEqual(latest["previous"]["spec"],first["draft"]["spec"])
        self.assertEqual(latest["draft"]["spec"]["clips"],unchanged)
        speech = latest["draft"]["spec"]["audio_clips"][0]
        self.assertEqual((speech["ref"],speech["start"],speech["out"]),(audio,1.5,.5))
        self.assertEqual(latest["draft"]["spec"]["bgm"]["volume"],.2)
        conflict = await self.client.put(route,json={"revision":1,"draft":cut})
        self.assertEqual(conflict.status,409)
        self.assertEqual((await (await self.client.get(route)).json())["revision"],2)

    def test_four_fixed_cases_report_unknown_failures_and_measured_improvements_separately(self):
        pairs = [{"case":name,"seed":5,"baseline":{"ref":f"output:h3studio/{name}-before.mp4","truth":"needs_work"},
                  "candidate":{"ref":f"output:h3studio/{name}-after.mp4","truth":"passed","retries":1}}
                 for name in shot_review_benchmark.CASES]
        payloads = []

        def score(payload):
            payloads.append(payload)
            status = "passed" if "-after" in payload["ref"] else "needs_work"
            return {"ref":payload["ref"],"status":status}

        result = shot_review_benchmark.run(shot_review_benchmark.read_pairs({"pairs":pairs}),score)
        self.assertEqual(len(payloads),8)
        self.assertEqual(result["summary"]["all"]["candidate"]["passed"],4)
        self.assertEqual(result["summary"]["all"]["candidate"]["mean_retries"],1)
        self.assertEqual(result["summary"]["all"]["baseline"]["judge_agreement"],1)
        self.assertIn("先尝一口",payloads[4]["dialogue"][0])


    def test_dialogue_normalizes_chinese_scripts_but_flags_a_repeated_line(self):
        cue = {"text":"先嚐一口。","start":0,"end":1.04}
        single = {"text":cue["text"],"captions":[cue]}
        self.assertTrue(dialogue_differences(["先尝一口。"],single)["matches"])
        repeated = {"text":"先嚐一口。先尝一口。","captions":[cue,
                    {"text":"先尝一口。","start":2,"end":3}]}
        differences = dialogue_differences(["先尝一口。"],repeated)["differences"]
        self.assertEqual([(item["type"],item["start"],item["end"]) for item in differences],[("unexpected",2,3)])

    async def test_completed_job_retains_its_generation_time_after_restart(self):
        db.task_start(id="persisted-shot-time",user_id=7,board_id="test",label="Fixture",
                      capability="video",state="done",created=10,started=13,finished=49,seconds=36)
        response = await self.client.get("/api/jobs?ids=persisted-shot-time")
        self.assertEqual(response.status,200,await response.text())
        self.assertEqual((await response.json())["persisted-shot-time"]["elapsed"],36)

    def test_benchmark_resumes_the_original_generation_after_a_conflict(self):
        item = {"generation":{"node":"shot","key":"pinned-shot-request-01","payload":{
            "kind":"video","board":"test","provider":"local_h3","selected_model":"h3-video",
            "images":[{"ref":"input:h3studio/frame.png"}],
        }}}
        job = "job-test"
        responses = [
            HTTPError("",409,"Submission already has a receipt",None,None),
            {"state":"accepted","result":{"ids":[job]}},
            {job:{"state":"done","elapsed":42,"outputs":[{"ref":"output:h3studio/bench.mp4"}],
                  "meta":{"quality_review":{"attempt":3,"final_attempt":2}}}},
        ]
        with patch.object(shot_review_benchmark,"request_json",side_effect=responses) as request:
            result = shot_review_benchmark.render_variant("http://local","session",item,8273,2)
        self.assertEqual(result,{"ref":"output:h3studio/bench.mp4","job":job,"generation_seconds":42,
                                 "retries":1,"int8_previews":3})
        sent, receipt, monitor = request.call_args_list
        self.assertEqual(sent.args[-1]["seed"],8273)
        self.assertEqual(sent.kwargs["headers"]["X-OneShot-Submission"],item["generation"]["key"])
        self.assertIn("key=pinned-shot-request-01",receipt.args[2])
        self.assertIn("ids=job-test",monitor.args[2])
