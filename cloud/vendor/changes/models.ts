/* Riichi Coach modification. Distributed under the Sign-In with ChatGPT DevKit Noncommercial License in ../LICENSE. See ../SOURCE.txt. */
import { apiError, ChatGPTError, fetchRemote, isObject, jsonResponse } from "./errors.js";
import type { ChatGPTModel } from "./types.js";

// Some Responses errors have a null code/param but name the rejected enum
// and list its allowed values. Return only the classification to the app.
export function responseError(body: unknown, requested: string | undefined, status?: number, requestId?: string | null): ChatGPTError {
  const err=apiError(body,status,requestId);
  let detail=isObject(body)?body:{};
  if(isObject(detail.error))detail=detail.error;
  if(isObject(detail.detail))detail=detail.detail;
  const message=typeof detail.message==="string"?detail.message:"";
  const rejectedValue=!!requested && /invalid value|unsupported value|not supported/i.test(message) &&
    (message.includes("'"+requested+"'")||message.includes('"'+requested+'"')) &&
    /supported|allowed|one of/i.test(message) && /\blow\b/.test(message) && /\bhigh\b/.test(message);
  if(requested && (status===400||status===422||status===undefined) &&
     (err.param==="reasoning.effort"||rejectedValue)){
    return new ChatGPTError("effort_unavailable","The Responses endpoint rejected the selected reasoning effort.",false,status,{param:"reasoning.effort"});
  }
  return err;
}

export async function listModels(accessToken: string, signal: AbortSignal): Promise<ChatGPTModel[]> {
  const response = await fetchRemote("https://api.openai.com/v1/models", {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    signal,
  });
  const body = await jsonResponse(response);
  if (!response.ok) throw apiError(body, response.status, response.headers.get("x-request-id"));
  if (!isObject(body) || !Array.isArray(body.models)) {
    throw new ChatGPTError("invalid_model_catalog", "ChatGPT returned an unexpected model catalog. Try again.", true, response.status);
  }
  const result: ChatGPTModel[] = [];
  for (const model of body.models) {
    if (!isObject(model) || model.visibility !== "list") continue;
    if (typeof model.slug !== "string" || !model.slug.trim() || model.slug.length > 200 ||
        typeof model.display_name !== "string" || !model.display_name.trim() || model.display_name.length > 200) {
      throw new ChatGPTError("invalid_model_catalog", "ChatGPT returned an incomplete model listing. Try again.", true, response.status);
    }
    const tiers=[model.service_tiers,model.additional_speed_tiers,model.supported_service_tiers].filter(Array.isArray).flat().map(t=>typeof t==="string"?t:t?.id??t?.service_tier??t?.value).filter(t=>["standard","default","priority","fast","ultrafast"].includes(t));
    const allowed = new Set(["none","minimal","low","medium","high","xhigh","max","ultra"]);
    const values = model.supports_reasoning_effort_updates === false ? [] :
      model.supported_reasoning_levels ?? model.supported_reasoning_efforts;
    const reasoningLevels = Array.isArray(values) ? [...new Set(values.map(v =>
      typeof v === "string" ? v : v?.effort ?? v?.reasoning_effort ?? v?.level ?? v?.value ?? v?.id
    ).filter((v): v is string => typeof v === "string" && allowed.has(v)))] : undefined;
    const defaultReasoning = model.default_reasoning_level ?? model.default_reasoning_effort;
    result.push({ slug:model.slug, displayName:model.display_name, speedTiers:[...new Set(tiers)],
      ...(reasoningLevels ? {reasoningLevels} : {}),
      ...(typeof defaultReasoning === "string" && reasoningLevels?.includes(defaultReasoning) ? {defaultReasoning} : {}) });
  }
  return result;
}
