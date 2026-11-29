"""Render an existing audio reference onto the selected video in the assistant."""

import json
import wave

import numpy as np
from PIL import Image

from chat_fixture import ChatFixture, answer, call
from oneshot.editing.render_timeline_audio import original_pcm
from oneshot.generation.media_files import SR
from oneshot.storage import db
import server


class AssistantVideoAudio(ChatFixture):
    async def test_pinned_audio_is_audible_and_trimmed_to_the_video(self):
        path, video = server.film._new(server.COMFY_DIR,"output","audio-target",".mp4")
        server.film.encode_silent(path,(Image.new("RGB",(64,64),"blue") for _ in range(24)),
                                  64,64,24,lambda:False,lambda _:None)
        sounds = []
        for amplitude in (10000,0):
            path, ref = server.film._new(server.COMFY_DIR,"output","audio-reference",".wav")
            with wave.open(str(path),"wb") as wav:
                wav.setparams((1,2,SR,0,"NONE",""))
                samples = amplitude * np.sin(np.arange(SR * 2) * 2 * np.pi * 440 / SR)
                wav.writeframes(samples.astype("<i2").tobytes())
            sounds.append(ref)
        self.board["nodes"].extend([
            {"id":"n4","type":"video","name":"短片","x":0,"y":0,"data":{},"cur":0,"versions":[{"ref":video}]},
            {"id":"n5","type":"audio","name":"配音","x":0,"y":0,"data":{},"cur":1,
             "versions":[{"ref":ref} for ref in sounds]},
        ])
        server.write_board(server.board_path("test"),self.board)
        self.svc.model.side_effect = [
            call("video_audio_add",{"node_id":"n4","audio":{"node_id":"n5"},"mode":"replace","start":.25}),
            answer(),
        ]
        response = await self.client.post(f"/api/chat/sessions/{self.sid}/messages",json={
            "text":"用配音第一版替换短片原声，0.25 秒开始，超过片尾就裁掉",
            "request_key":"mix-audio-test","selected":["n4","n5"],
            "selected_versions":[{"node_id":"n5","ref":sounds[0]}],
        })
        self.assertEqual(response.status,200,await response.text())
        run = (await response.json())["id"]
        await self.wait(run,timeout=10)
        result = json.loads(db.one("SELECT result FROM chat_calls WHERE run_id=?",run)["result"])
        self.assertEqual(result["audio_track"],{
            "version":1,"start":.25,"source_in":0,"source_out":.75,"trimmed_at_video_end":True,
        })
        target, audio = self.load()["nodes"][-2:]
        self.assertEqual((len(target["versions"]),target["cur"],target["versions"][0]["ref"]),(2,1,video))
        self.assertEqual([version["ref"] for version in audio["versions"]],sounds)
        output = target["versions"][1]
        spec = output["film_recipe"]["timeline"]
        self.assertEqual(spec["audio_clips"][0]["ref"],sounds[0])
        self.assertEqual(spec["clips"][0]["volume"],0)
        path = server.tools.ref_path(server.COMFY_DIR,output["ref"])
        self.assertEqual(server.film.probe(path)[:3],(64,64,1.0))
        pcm = original_pcm(path,SR)
        self.assertLess(np.max(np.abs(pcm[:,:SR//8])),.005)
        self.assertGreater(np.max(np.abs(pcm[:,SR//2:])),.1)

        self.svc.model.side_effect = [
            call("video_audio_add",{"node_id":"n4","audio":{"node_id":"n5"},"volume":.3}),
            answer(),
        ]
        mixed = await self.send("把当前配音叠加到刚才的视频上",key="mix-current",selected=["n4","n5"])
        await self.wait(mixed,timeout=10)
        versions = self.load()["nodes"][-2]["versions"]
        self.assertEqual(len(versions),3)
        mix = versions[2]["film_recipe"]["timeline"]["audio_clips"]
        self.assertEqual(mix[0],spec["audio_clips"][0])
        self.assertEqual((mix[1]["ref"],mix[1]["start"],mix[1]["volume"]),(sounds[1],0,.3))

        self.svc.model.side_effect = [
            call("video_audio_get",{"node_id":"n4"},"get"),
            call("video_audio_edit",{"node_id":"n4","changes":[{"number":2,"remove":True},
                {"number":1,"start":.5,"source_in":.1,"volume":.4}],
                "source_changes":[{"number":1,"volume":.2}]},"edit"),
            answer(),
        ]
        edited = await self.send("调整第一条轨道并移除第二条",key="edit-audio-tracks",selected=["n4"])
        await self.wait(edited,timeout=10)
        read, edit = [json.loads(row["result"]) for row in db.q(
            "SELECT result FROM chat_calls WHERE run_id=? ORDER BY rowid",edited)]
        self.assertEqual([(t["number"],t["ref"]) for t in read["tracks"]],[(1,sounds[0]),(2,sounds[1])])
        self.assertEqual(read["version"],3)
        self.assertEqual(edit["source_clips"][0]["volume"],.2)
        self.assertEqual(edit["version"],4)
        self.assertEqual(len(edit["tracks"]),1)
        track = edit["tracks"][0]
        self.assertEqual((track["start"],track["in"],track["volume"]),(.5,.1,.4))
        self.assertAlmostEqual(track["out"],.6)
