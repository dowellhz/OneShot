"""Submit assistant audio generation and retain its source and output settings."""

from oneshot.assistant.chat_state import InternalRequest, ToolError


class AudioGeneration:
    async def submit_audio(self, run, user, cid, args):
        node_id = self.empty_generation_target(run, user, "audio") or args.get("node_id")
        board = self.board(user, run["board_id"])
        target = next((n for n in board["nodes"] if n["id"] == node_id and n["type"] == "audio"), None) if node_id else None
        if node_id and (not target or target.get("job")):
            raise ToolError("请选择存在且没有生成任务的音频节点")
        keys = (
            "mode", "prompt", "provider", "voice", "speed", "lyrics", "duration_seconds", "prompt_influence", "loop",
            "subtitles", "audio_format", "sample_rate", "pitch_semitones", "gain",
        )
        data = target.get("data", {}) if target else {}
        payload = {key: args.get(key, data.get(key)) for key in keys if key in args or key in data}
        if "mode" in args and args["mode"] != data.get("mode"):
            for key in ("provider", "voice"):
                if key not in args:
                    payload.pop(key, None)
        if "provider" in args and args["provider"] != data.get("provider") and "subtitles" not in args:
            payload.pop("subtitles", None)
        if "audio_format" in args and args["audio_format"] != data.get("audio_format") and "sample_rate" not in args:
            payload.pop("sample_rate", None)
        payload.setdefault("mode", "tts")
        if payload["mode"] == "seed_audio":
            payload["references"] = (
                self.audio_reference_inputs(board, run["data"].get("bindings", {}), args["reference_ids"])
                if "reference_ids" in args else data.get("references") or []
            )
        if not (payload.get("prompt") or "").strip():
            raise ToolError("请提供配音文案或声音描述")
        labels = {"tts": "助手配音", "music": "助手音乐", "sfx": "助手音效", "seed_audio": "助手参考音频"}
        label = args.get("name") or (target["name"] if target else labels[payload["mode"]])
        changes = await self.begin_generation(
            run, cid, "audio", 1, {**payload, "label": label, "node": node_id},
            target_id=node_id, edit_prompt=True, pricing_request={**payload, "kind": "audio"},
        )
        payload.update(changes)
        request = InternalRequest(self, user, {
            **payload, "label": label, "board": run["board_id"], "node": node_id, "request_key": cid,
        })
        result = await self.read_response(self.host.generate_audio(request))
        recipe = result["recipe"]
        return await self.wait_submitted_jobs(run, user, cid, {
            "ids": result["ids"],
            "name": label,
            "prompt": recipe["prompt"],
            "kind": "audio",
            "target_id": node_id,
            **({"approval_overrides": changes} if changes else {}),
            "source": "audio_gen",
            "audio_recipe": recipe,
            "retry_snapshot": {"audio_model": request.get("generation_model")},
            "generation_record": {
                "mode": recipe["mode"],
                "prompt": recipe["prompt"],
                "settings": {key: value for key, value in recipe.items() if key not in ("mode", "prompt", "references")},
                "inputs": [{"node_id": item["node_id"], "ref": item["ref"], "role": "reference"}
                           for item in recipe.get("references", [])],
            },
        })

    def audio_reference_inputs(self, board: dict, bindings: dict, reference_ids: list[str]) -> list[dict]:
        references = []
        for node_id in reference_ids:
            source = next((node for node in board["nodes"]
                           if node["id"] == node_id and node.get("type") in ("image", "audio")), None)
            if not source:
                raise ToolError("参考素材或所选版本已不存在")
            pinned = bindings.get(node_id)
            version = (next((item for item in source["versions"] if item.get("ref") == pinned), None)
                       if pinned else self.current(source))
            if not version or not version.get("ref"):
                raise ToolError("参考素材或所选版本已不存在")
            references.append({"node_id": node_id, "ref": version["ref"]})
        return references
