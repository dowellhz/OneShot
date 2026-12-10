import json

from chat_fixture import ChatFixture
from oneshot.assistant import creative_profile
import server


class WizardDirectorTests(ChatFixture):
    async def test_intake_enforces_one_clarification_round_and_links_memory(self):
        server.board_path("test").write_text(json.dumps(self.board))
        creative_profile.put(7, "", "所有主角保持冷色调电影质感", 0)
        saved_asset = self.app["creative_memory"].put(
            {"id": 7, "role": "member"},
            {"kind": "character", "name": "林夏", "desc": "穿藏青色风衣的短发女生", "ref": self.source["ref"], "source_board": "test", "w": 64, "h": 64},
        )
        prompts_seen = []

        async def fake_chat(system, content, **kwargs):
            prompts_seen.append(content[0]["text"])
            return json.dumps({
                "needs_clarification": True,
                "summary": "请确认主角情绪基调",
                "director_brief": "林夏在雨夜公交站等待重逢，冷色调电影质感。",
                "matched_asset_ids": [saved_asset["id"], "unknown-id"],
                "questions": [{"id": "tone", "question": "重逢的结局氛围？", "options": ["克制温暖", "遗憾错过"]}],
            })

        self.app["llm"].available = lambda: True
        self.app["llm"].via = "test"
        self.app["llm"].chat = fake_chat

        denied = await self.client.post("/api/wizard/director", json={
            "board": "test", "operation": "intake", "story": "林夏雨夜重逢",
        }, headers={"X-Uid": "8"})
        self.assertEqual(denied.status, 403)

        first = await (await self.client.post("/api/wizard/director", json={
            "board": "test", "operation": "intake", "story": "林夏雨夜重逢", "clarified": False,
        })).json()
        self.assertTrue(first["needs_clarification"])
        self.assertTrue(first["has_profile_memory"])
        self.assertEqual(first["matched_assets"], [{"id": saved_asset["id"], "name": "林夏", "kind": "character"}])
        self.assertEqual(len(first["questions"]), 1)
        self.assertIn("冷色调电影质感", prompts_seen[0])

        # Second round with clarified=True MUST NOT ask questions again even if model sets needs_clarification=True.
        second = await (await self.client.post("/api/wizard/director", json={
            "board": "test", "operation": "intake", "story": "林夏雨夜重逢", "clarified": True,
            "answers": [{"question": "重逢的结局氛围？", "answer": "克制温暖"}],
        })).json()
        self.assertFalse(second["needs_clarification"])
        self.assertEqual(second["questions"], [])
        self.assertIn("林夏", second["director_brief"])

    async def test_storyboard_keyframe_and_shot_repairs_preserve_ids_and_tokens(self):
        server.board_path("test").write_text(json.dumps(self.board))
        self.app["llm"].available = lambda: True
        self.app["llm"].via = "test"

        async def fake_chat(system, content, **kwargs):
            payload = json.loads(content[0]["text"])
            if "issues" in payload or "instruction" in payload:
                return json.dumps({
                    "title": "雨夜公交站",
                    "style": "写实电影",
                    "characters": [{"name": "林夏", "look": "风衣", "voice": "温柔女声"}],
                    "visual_assets": [{"key": "stop", "kind": "scene", "name": "公交站", "look": "雨夜霓虹站牌"}],
                    "shots": [{
                        "duration": 5, "shot_size": "特写", "camera": "缓慢推近", "scene": "公交站",
                        "characters": ["林夏"], "action": ["林夏抬起头望向雨幕"], "dialogue": ["林夏：你来了。"],
                        "sound": "雨声", "keyframe": "林夏低头站在站牌下",
                        "middle_frame": "林夏听见脚步声开始抬头", "end_frame": "林夏完全抬起头直视前方",
                        "continues_previous": False, "visual_asset_keys": ["stop"],
                    }],
                    "summary": "已拆分首中尾关键帧姿态并改为特写",
                })
            if "items" in payload:
                return json.dumps({
                    "repairs": [{
                        "shot": 1, "phase": "middle",
                        "prompt": "林夏半抬起头，雨水滑过帽檐，侧面中近景",
                        "reason": "拉开与首帧低头姿态的头部角度差异",
                    }],
                })
            return json.dumps({
                "shot_repair": "画面中只保留林夏一人，禁止背景路人出现，结尾保持抬头定格。",
                "reason": "清除背景多余路人并锁定结尾抬头姿态",
            })

        self.app["llm"].chat = fake_chat

        repaired_sb = await (await self.client.post("/api/wizard/director", json={
            "board": "test", "operation": "repair_storyboard", "story": "雨夜重逢", "title": "旧稿",
            "style": "写实电影", "target_seconds": 15,
            "shots": [{"id": "keep-shot-1", "duration": 5, "keyframe": "同画面", "action": ["抬头"], "dialogue": []}],
            "issues": [{"shot": 1, "messages": ["关键帧描述重复"]}],
        })).json()
        self.assertEqual(repaired_sb["shots"][0]["id"], "keep-shot-1")
        self.assertEqual(repaired_sb["shots"][0]["motion_frames"]["middle"], "林夏听见脚步声开始抬头")
        self.assertEqual(repaired_sb["shots"][0]["shot_size"], "特写")

        repaired_kf = await (await self.client.post("/api/wizard/director", json={
            "board": "test", "operation": "repair_keyframes", "style": "写实电影",
            "items": [{
                "shot": 1, "phase": "middle", "issue": "与首帧近似相同",
                "current_prompt": "参考 @图1 @{asset1#main|林夏} 站在站台",
                "keyframe": "低头", "middle": "半抬头", "end": "完全抬头", "action": ["抬头"],
            }],
        })).json()
        self.assertIn("@图1", repaired_kf["repairs"][0]["prompt"])
        self.assertIn("@{asset1#main|林夏}", repaired_kf["repairs"][0]["prompt"])

        repaired_shot = await (await self.client.post("/api/wizard/director", json={
            "board": "test", "operation": "repair_shot", "shot": 1, "brief": "公交站林夏抬头",
            "dialogue": ["林夏：你来了。"], "visual_issues": ["出现额外路人"], "prior_repairs": ["保持单人"],
        })).json()
        self.assertIn("只保留林夏一人", repaired_shot["shot_repair"])
