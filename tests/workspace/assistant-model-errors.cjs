"use strict";

module.exports = async function assistantModelErrors({ assert, equal, evaluate, englishSmoke }) {
  const failure = "模型调用失败，请检查服务和工具调用能力。DeepSeek：账户余额不足；本地 Qwen：对话内容约 40135 token，超过本地模型 32K 的上下文上限。请新建对话、缩小范围，或改用云端模型";
  const result = evaluate(`(() => {
    const saved = {runs:AC.runs, questionnaires:AC.questionnaires};
    try {
      AC.questionnaires = [];
      AC.runs = [{id:"failed-run", state:"error", error:${JSON.stringify(failure)}}];
      acRenderState();
      return {
        status: $("#acStatus").textContent,
        parts: ["服务暂时不可用（503）", "所选模型已不可用，请新建对话并选择可用模型", "Custom <name>：请求被拒绝（400）"].map(acErrorText),
        empty: [acErrorText(""), acErrorText(undefined)],
      };
    } finally { Object.assign(AC, saved); acRenderState(); }
  })()`);
  if (englishSmoke) {
    assert.equal(result.status, "The model call failed. Check the service and its tool-calling support. "
      + "DeepSeek: Insufficient account balance; 本地 Qwen: The conversation is about 40135 tokens, over the local model's "
      + "32K context limit. Start a new conversation, narrow the request, or use a cloud model.",
      "each model's reason is translated and provider names stay as configured");
    equal(result.parts, ["Service temporarily unavailable (503)",
      "The selected model is no longer available. Start a new conversation and choose an available model.",
      "Custom <name>：请求被拒绝（400）"]);
  } else {
    assert.equal(result.status, failure, "the Chinese interface shows the server text unchanged");
    equal(result.parts, ["服务暂时不可用（503）", "所选模型已不可用，请新建对话并选择可用模型", "Custom <name>：请求被拒绝（400）"]);
  }
  equal(result.empty, ["", null]);
  console.log("Assistant model errors passed: per-model reasons, numbered reasons, and unchanged provider names.");
};
