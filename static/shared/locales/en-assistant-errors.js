"use strict";

// Assistant model selection and model-call failures written by the server (see static/assistant/chat-error-text.js).
Object.assign(window.OneShotEnglish ||= Object.create(null), {
  "模型调用失败，请检查服务和工具调用能力。": "The model call failed. Check the service and its tool-calling support.",
  "鉴权失败，请检查 API Key": "Authentication failed. Check the API key.",
  "账户余额不足": "Insufficient account balance",
  "没有访问权限，请检查 API Key 和模型权限": "Access denied. Check the API key and model permissions.",
  "模型或接口地址不存在": "The model or endpoint does not exist",
  "响应超时": "Timed out",
  "请求内容过长": "The request is too long",
  "请求过于频繁或额度已用完": "Too many requests, or the quota is used up",
  "服务暂时不可用（{status}）": "Service temporarily unavailable ({status})",
  "请求被拒绝（{status}）": "Request rejected ({status})",
  "连接失败或中断": "Connection failed or dropped",
  "返回格式不正确": "Unexpected response format",
  "请求超出模型上下文长度": "The request exceeds the model's context length",
  "对话内容约 {tokens} token，超过本地模型 {size}K 的上下文上限。请新建对话、缩小范围，或改用云端模型":
    "The conversation is about {tokens} tokens, over the local model's {size}K context limit. Start a new conversation, narrow the request, or use a cloud model.",
  "改写模型启动失败（见 h3studio/llm.log）": "The local model failed to start (see h3studio/llm.log)",
  "改写模型启动超时": "The local model took too long to start",
  "模型未返回文字或工具调用": "The model returned neither text nor a tool call",
  "所选模型已不可用，请新建对话并选择可用模型": "The selected model is no longer available. Start a new conversation and choose an available model.",
  "对话已锁定模型，请新建对话后再切换": "This conversation is locked to its model. Start a new conversation to switch.",
  "请先在控制台配置可调用工具的文本模型": "Set up a text model that supports tool calls in the console first.",
  "所选模型不支持这档思考强度": "The selected model does not support this thinking level.",
});
