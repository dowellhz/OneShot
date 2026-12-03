"""Assistant model fallback: readable failure reasons and fitting the local model's context."""

from unittest.mock import patch
import asyncio
import unittest

import server  # noqa: F401  (loads the app modules in their usual order)
from oneshot.assistant import chat_models
from oneshot.assistant.chat_state import ToolError
from oneshot.assistant.chat_tools import TOOLS, scoped_tools
from oneshot.assistant.local_context import TEMPLATE_MARGIN, estimate_tokens, fit_tools
from oneshot.assistant.model_failures import failure_reason
from oneshot.generation import rewriter
from oneshot.providers import catalog as providers

CLOUD = {"provider": {"id": "p1", "kind": "deepseek", "name": "DeepSeek", "secrets": {}}, "model": "deepseek-flash"}
LOCAL = {"provider": {"id": "p2", "kind": "local_qwen", "name": "本地 Qwen", "secrets": {}}, "model": "qwen"}
SECRET = "sk-private-value"


class FakeLocalModel:
    def __init__(self):
        self.lock, self.started, self.last = asyncio.Lock(), 0, 0

    async def start(self):
        self.started += 1


class FakeService:
    def __init__(self):
        self.app = {"http": None, "llm": FakeLocalModel()}
        self.reply_previews = {}

    def update(self, run):
        pass


def conversation(canvas_bytes: int, used_tool: str | None = None) -> list[dict]:
    messages = [{"role": "system", "content": "你是创作助手"},
                {"role": "user", "content": "画布：" + "镜" * (canvas_bytes // 3)}]
    if used_tool:
        messages += [{"role": "assistant", "content": "", "tool_calls": [
                         {"id": "c1", "type": "function", "function": {"name": used_tool, "arguments": "{}"}}]},
                     {"role": "tool", "tool_call_id": "c1", "content": "{}"}]
    return messages


class LocalContextFit(unittest.TestCase):
    def test_full_tool_list_does_not_fit_the_local_window(self):
        self.assertGreater(estimate_tokens(TOOLS), rewriter.CONTEXT_TOKENS * 3 // 4)

    def test_keeps_used_tools_then_declared_order_within_budget(self):
        messages = conversation(30_000, "video_regenerate")
        tools = fit_tools(messages, TOOLS, context_tokens=rewriter.CONTEXT_TOKENS, reply_tokens=1800)
        names = [tool["function"]["name"] for tool in tools]
        self.assertIn("video_regenerate", names, "a tool the conversation already called stays available")
        self.assertEqual(names[:3], ["canvas_context", "web_search", "web_save_references"])
        self.assertLess(len(tools), len(TOOLS))
        self.assertEqual(names, [t["function"]["name"] for t in TOOLS if t["function"]["name"] in names],
                         "the declared order is kept")
        total = estimate_tokens(messages) + estimate_tokens(tools)
        self.assertLessEqual(total, rewriter.CONTEXT_TOKENS - 1800 - TEMPLATE_MARGIN)

    def test_short_conversation_keeps_every_tool_that_fits(self):
        tools = fit_tools(conversation(100), TOOLS[:10], context_tokens=rewriter.CONTEXT_TOKENS, reply_tokens=1800)
        self.assertEqual(tools, TOOLS[:10])

    def test_conversation_too_long_for_the_local_model_explains_why(self):
        with self.assertRaisesRegex(ToolError, "超过本地模型 32K 的上下文上限"):
            fit_tools(conversation(120_000), TOOLS, context_tokens=rewriter.CONTEXT_TOKENS, reply_tokens=1800)


class FailureReasons(unittest.TestCase):
    def test_reasons_come_from_status_and_never_echo_the_provider(self):
        cases = [
            (providers.ProviderError(f"DeepSeek 返回错误（402）：Insufficient Balance {SECRET}", 402), "账户余额不足"),
            (providers.ProviderError(f"x 返回错误（401）：bad key {SECRET}", 401), "鉴权失败，请检查 API Key"),
            (providers.ProviderError("x 返回错误（400）：request (40135 tokens) exceeds the available context size",
                                     400), "请求超出模型上下文长度"),
            (providers.ProviderError("x 返回错误（503）：overloaded", 503), "服务暂时不可用（503）"),
            (providers.ProviderError(f"x 返回错误（400）：{SECRET}", 400), "请求被拒绝（400）"),
            (providers.ProviderError(f"连不上 x：ServerDisconnectedError {SECRET}"), "连接失败或中断"),
            (asyncio.TimeoutError(), "响应超时"),
            (KeyError("choices"), "返回格式不正确"),
            (ToolError("模型未返回文字或工具调用"), "模型未返回文字或工具调用"),
            (rewriter.LocalModelStartError("改写模型启动失败（见 h3studio/llm.log）"), "改写模型启动失败（见 h3studio/llm.log）"),
            (RuntimeError(f"internal {SECRET}"), "RuntimeError"),
        ]
        for error, reason in cases:
            with self.subTest(reason=reason):
                self.assertEqual(failure_reason(error), reason)
                self.assertNotIn(SECRET, failure_reason(error))


class ModelFallback(unittest.IsolatedAsyncioTestCase):
    async def call(self, messages, replies):
        requests = []

        async def complete(http, method, url, who, **kwargs):
            requests.append({"url": url, "body": kwargs["json"]})
            reply = replies[len(requests) - 1]
            if isinstance(reply, Exception):
                raise reply
            return {"choices": [{"message": reply}]}

        service = FakeService()
        with (patch.object(providers, "routes", return_value=[CLOUD, LOCAL]),
              patch.object(providers, "llm_endpoint", return_value=("https://cloud.example/v1/chat", {})),
              patch.object(providers, "json_req", side_effect=complete)):
            try:
                return await chat_models.ModelCalls.model(service, messages, {"id": "r1", "data": {}}), requests
            except ToolError as error:
                return error, requests

    async def test_local_fallback_gets_a_request_that_fits(self):
        balance = providers.ProviderError(f"DeepSeek 返回错误（402）：{SECRET}", 402)
        reply, requests = await self.call(conversation(30_000), [balance, {"content": "好的"}])
        self.assertEqual(reply["content"], "好的")
        cloud, local = (request["body"] for request in requests)
        self.assertEqual(len(cloud["tools"]), len(scoped_tools({})), "the cloud model still receives every allowed tool")
        self.assertLess(len(local["tools"]), len(TOOLS))
        self.assertLessEqual(estimate_tokens(local["messages"]) + estimate_tokens(local["tools"]),
                             rewriter.CONTEXT_TOKENS - local["max_tokens"] - TEMPLATE_MARGIN)

    async def test_both_failures_are_explained_without_provider_text(self):
        balance = providers.ProviderError(f"DeepSeek 返回错误（402）：{SECRET}", 402)
        error, requests = await self.call(conversation(120_000), [balance])
        self.assertIsInstance(error, ToolError)
        message = str(error)
        self.assertIn("DeepSeek：账户余额不足", message)
        self.assertIn("本地 Qwen：对话内容约", message)
        self.assertNotIn(SECRET, message)
        self.assertEqual(len(requests), 1, "a request that cannot fit is not sent to the local model")


if __name__ == "__main__":
    unittest.main()
