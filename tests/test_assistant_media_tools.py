"""Assistant media inspection, timeline cuts, and timecoded speech tools."""

import json
from unittest.mock import AsyncMock, patch
import wave

import av
from PIL import Image

from chat_fixture import ChatFixture, answer, call
from oneshot.assistant.chat_tools import scoped_tools
from oneshot.generation.media_files import SR
from oneshot.storage import db
import server


class AssistantMediaTools(ChatFixture):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        path, self.video = server.film._new(server.COMFY_DIR,"output","tool-video",".mp4")
        frames = (Image.new("RGB",(64,64),color) for color in (["black"]*24+["white"]*24))
        server.film.encode_silent(path,frames,64,64,24,lambda:False,lambda _:None)
        path, self.audio = server.film._new(server.COMFY_DIR,"output","tool-audio",".wav")
        with wave.open(str(path),"wb") as wav:
            wav.setparams((1,2,SR,0,"NONE",""))
            wav.writeframes(b"\x00\x20" * (SR*2))
        self.board["nodes"].extend([
            {"id":"n4","type":"video","name":"镜头","x":0,"y":0,"data":{},"cur":0,
             "versions":[{"ref":self.video,"generation_record":{"fields":{"dialogue":"角色：今天见"}}}]},
            {"id":"n5","type":"audio","name":"配音","x":0,"y":0,"data":{},"cur":0,"versions":[{"ref":self.audio}]},
        ])
        server.write_board(server.board_path("test"),self.board)

    async def results(self, steps, *, key):
        self.svc.model.side_effect = [*(call(name,args,f"step{i}") for i,(name,args) in enumerate(steps)),answer()]
        rid = await self.send("执行所选素材的剪辑或核对",key=key,selected=["n4","n5"])
        await self.wait(rid,timeout=15)
        data = [json.loads(row["result"]) for row in db.q("SELECT result FROM chat_calls WHERE run_id=? ORDER BY rowid",rid)]
        self.assertEqual(len(data),len(steps))
        self.assertTrue(all("error" not in item for item in data),data)
        return data

    async def test_inspect_detect_and_cut_pinned_media(self):
        info, detected, video, audio = await self.results([
            ("media_inspect",{"node_id":"n4"}),
            ("video_cut_detect",{"node_id":"n4"}),
            ("media_cut",{"node_id":"n4","ranges":[{"start":0,"end":.5},{"start":1.5,"end":2}]}),
            ("media_cut",{"node_id":"n5","ranges":[{"start":0,"end":.5},{"start":1.25,"end":1.75}]}),
        ],key="cut-media")
        self.assertEqual((info["width"],info["height"],info["seconds"]),(64,64,2))
        self.assertEqual(detected["cuts"],[1.0])
        self.assertEqual(len(video["nodes"]),2)
        self.assertEqual(len(audio["nodes"]),1)
        board = self.load()
        self.assertEqual([e["relation"] for e in board["edges"]],["trim","trim","audio_cut"])
        self.assertEqual([e["source_ref"] for e in board["edges"]],[self.video,self.video,self.audio])
        for i, output in enumerate(video["nodes"]):
            path = server.tools.ref_path(server.COMFY_DIR,output["ref"])
            self.assertEqual(server.film.probe(path)[:3],(64,64,.5))
            with av.open(str(path)) as media:
                pixel = next(media.decode(video=0)).to_ndarray(format="rgb24")[0][0][0]
                self.assertLess(abs(int(pixel)-i*255),8)
        path = server.tools.ref_path(server.COMFY_DIR,audio["nodes"][0]["ref"])
        self.assertEqual(server.film.audio_duration(path),1.0)

    async def test_speech_diff_and_save_timecodes_without_transcribing_silence(self):
        routes = [{"provider":{"id":"asr"},"model":"test"}]
        asr = AsyncMock(return_value=[{"start":0,"end":.35,"text":"明天见"}])
        with patch.object(server.providers,"routes",return_value=routes), patch.object(server.providers,"transcribe",asr):
            silent, checked, saved = await self.results([
                ("media_dialogue_check",{"node_id":"n4"}),
                ("media_dialogue_check",{"node_id":"n5","start":.5,"end":1,"expected":["今天见"]}),
                ("media_transcript_save",{"node_id":"n5","start":.5,"end":1}),
            ],key="check-voice")
        self.assertEqual(asr.await_count,2)
        self.assertTrue(silent["silent"])
        self.assertEqual(silent["differences"][0]["type"],"missing")
        self.assertEqual(checked["captions"],[{"start":.5,"end":.85,"text":"明天见"}])
        self.assertEqual(checked["differences"],[{"type":"different","expected":"今","actual":"明","start":.5,"end":.85}])
        node = self.load()["nodes"][-1]
        self.assertEqual(node["id"],saved["transcript_node"])
        self.assertEqual(node["data"]["transcript"]["cues"],checked["captions"])
        self.assertEqual(self.load()["edges"][-1]["source_ref"],self.audio)

    def test_analysis_scope_exposes_checks_and_excludes_edits(self):
        tools = scoped_tools({"execution_scope":"analysis"})
        self.assertTrue({"media_inspect","media_transcribe","media_dialogue_check","video_audio_get","video_cut_detect"} <= tools)
        self.assertTrue({"media_cut","media_transcript_save","video_audio_edit"}.isdisjoint(tools))
