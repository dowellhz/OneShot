"""Explain why an assistant model call failed without exposing the provider's response.

Provider messages can echo request URLs, account details or credentials, so the
reason shown to the user is chosen from the HTTP status, the exception type and
a few keywords, never copied from the provider.
"""
from __future__ import annotations

from oneshot.assistant.chat_state import ToolError
from oneshot.generation.rewriter import LocalModelStartError
from oneshot.providers import catalog as providers

STATUS_REASONS = {
    401: "鉴权失败，请检查 API Key",
    402: "账户余额不足",
    403: "没有访问权限，请检查 API Key 和模型权限",
    404: "模型或接口地址不存在",
    408: "响应超时",
    413: "请求内容过长",
    429: "请求过于频繁或额度已用完",
}


def failure_reason(error: BaseException) -> str:
    if isinstance(error, (ToolError, LocalModelStartError)):
        # Raised by OneShot itself with text written for the user.
        return str(error)
    if isinstance(error, providers.ProviderError):
        text = str(error).casefold()
        status = error.status
        if status is not None and "context" in text and ("length" in text or "size" in text or "exceed" in text):
            return "请求超出模型上下文长度"
        if status in STATUS_REASONS:
            return STATUS_REASONS[status]
        if status is not None and status >= 500:
            return f"服务暂时不可用（{status}）"
        if status is not None:
            return f"请求被拒绝（{status}）"
        if "timeout" in text:
            return "响应超时"
        return "连接失败或中断"
    if isinstance(error, TimeoutError):
        return "响应超时"
    if isinstance(error, (KeyError, IndexError, TypeError, ValueError)):
        return "返回格式不正确"
    return type(error).__name__
