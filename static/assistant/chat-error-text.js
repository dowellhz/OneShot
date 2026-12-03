"use strict";

// The server writes assistant failures in Chinese. A model failure lists one "provider：reason" per model after a
// fixed prefix, and some reasons carry numbers, so translate the parts; provider names are user settings and stay.
const AC_MODEL_FAILURE = "模型调用失败，请检查服务和工具调用能力。";
const AC_ERROR_PATTERNS = [
  [/^服务暂时不可用（(\d+)）$/, "服务暂时不可用（{status}）", m => ({status:m[1]})],
  [/^请求被拒绝（(\d+)）$/, "请求被拒绝（{status}）", m => ({status:m[1]})],
  [/^对话内容约 (\d+) token，超过本地模型 (\d+)K 的上下文上限。请新建对话、缩小范围，或改用云端模型$/,
    "对话内容约 {tokens} token，超过本地模型 {size}K 的上下文上限。请新建对话、缩小范围，或改用云端模型",
    m => ({tokens:m[1], size:m[2]})],
];

function acErrorReason(text) {
  for (const [pattern, source, values] of AC_ERROR_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return OneShotI18n.t(source, values(match));
  }
  return OneShotI18n.t(text);
}

function acErrorText(text) {
  if (OneShotI18n.locale !== "en" || typeof text !== "string" || !text) return text;
  if (!text.startsWith(AC_MODEL_FAILURE)) return acErrorReason(text);
  const parts = text.slice(AC_MODEL_FAILURE.length).split("；").filter(Boolean).map(part => {
    const split = part.indexOf("：");
    return split < 0 ? acErrorReason(part) : `${part.slice(0, split)}: ${acErrorReason(part.slice(split + 1))}`;
  });
  return [OneShotI18n.t(AC_MODEL_FAILURE), ...parts.length ? [parts.join("; ")] : []].join(" ");
}
