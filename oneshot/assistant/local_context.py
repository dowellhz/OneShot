"""Fit assistant requests into the local model's context window.

The full tool list alone is close to the local model's 32K-token window, so a
canvas conversation with every tool overflows it. Requests to the local model
keep the tools the conversation already used, then the rest in their declared
order (canvas basics first), while the estimated prompt still fits.
"""
from __future__ import annotations

import json
from typing import Sequence

from oneshot.assistant.chat_state import ToolError

# Room for the chat template and per-message overhead the estimate does not see, in tokens.
TEMPLATE_MARGIN = 1024


def estimate_tokens(value: object) -> int:
    """Conservative token count: one token per 3 UTF-8 bytes of JSON.

    Qwen uses fewer tokens than this for both Chinese (about 0.7 per character,
    3 bytes) and ASCII JSON (3.5–4 bytes per token), so the estimate errs on the
    side of dropping a tool rather than overflowing the window.
    """
    return -(-len(json.dumps(value, ensure_ascii=False).encode()) // 3)


def used_tools(messages: Sequence[dict]) -> list[str]:
    names = []
    for message in messages:
        for call in message.get("tool_calls") or ():
            name = (call.get("function") or {}).get("name") if isinstance(call, dict) else None
            if isinstance(name, str) and name not in names:
                names.append(name)
    return names


def fit_tools(messages: Sequence[dict], tools: Sequence[dict], *, context_tokens: int,
              reply_tokens: int) -> list[dict]:
    """Return the tools that fit beside ``messages`` within ``context_tokens``.

    Raises ToolError when the messages alone leave no room for a reply.
    """
    budget = context_tokens - reply_tokens - TEMPLATE_MARGIN
    used = estimate_tokens(list(messages))
    if used > budget:
        raise ToolError(f"对话内容约 {used} token，超过本地模型 {context_tokens // 1024}K 的上下文上限。"
                        "请新建对话、缩小范围，或改用云端模型")
    by_name = {tool["function"]["name"]: tool for tool in tools}
    order = [name for name in used_tools(messages) if name in by_name]
    order += [name for name in by_name if name not in order]
    chosen = set()
    for name in order:
        cost = estimate_tokens(by_name[name])
        if used + cost <= budget:
            chosen.add(name)
            used += cost
    # Keep the declared order so the request reads the same as the full list.
    return [tool for tool in tools if tool["function"]["name"] in chosen]
