import { LLMFlags, LLMFormat, type LLMModel } from "src/ts/model/types";
import { presetStore } from "src/ts/stores/domain/presetStore.svelte";
import { settingsStore } from "src/ts/stores/domain/settingsStore.svelte";

import { parseAdditionalParamJsonValue } from "./additionalParams";

export type LLMParameter =
  | "temperature"
  | "top_k"
  | "repetition_penalty"
  | "min_p"
  | "top_a"
  | "top_p"
  | "frequency_penalty"
  | "presence_penalty"
  | "reasoning_effort"
  | "reasoning_effort_min_medium"
  | "reasoning_effort_none"
  | "reasoning_effort_xhigh"
  | "thinking_tokens"
  | "verbosity";

export type ModelModeExtended =
  "model" | "submodel" | "memory" | "emotion" | "otherAx" | "translate";

const REASONING_CAPABILITY_PARAMETERS_SET = new Set<LLMParameter>([
  "reasoning_effort_min_medium",
  "reasoning_effort_none",
  "reasoning_effort_xhigh",
]);

export function isReasoningCapabilityParameter(
  parameter: LLMParameter,
): boolean {
  return REASONING_CAPABILITY_PARAMETERS_SET.has(parameter);
}

export function setObjectValue<T>(obj: T, key: string, value: any): T {
  if (!key.includes(".")) {
    (obj as any)[key] = value;
    return obj;
  }

  const splitKey = key.split(".");
  let cur: any = obj;
  for (let i = 0; i < splitKey.length - 1; i++) {
    const k = splitKey[i];
    if (!cur[k] || typeof cur[k] !== "object") {
      cur[k] = {};
    }
    cur = cur[k];
  }
  cur[splitKey[splitKey.length - 1]] = value;
  return obj;
}

function parseAdditionalParamLines(params?: string): [string, string][] {
  const additionalParams: [string, string][] = [];
  for (const line of (params ?? "").split("\n")) {
    const eqIdx = line.indexOf("=");
    if (eqIdx !== -1) {
      additionalParams.push([line.slice(0, eqIdx), line.slice(eqIdx + 1)]);
    }
  }
  return additionalParams;
}

export interface ModelReasoningEffortMeta {
  path: string;
  options: string[];
}

export function resolveModelReasoningEffortMeta(
  modelInfo?: LLMModel | null,
): ModelReasoningEffortMeta | null {
  if (!modelInfo) return null;

  if (
    modelInfo.reasoningEffortPath &&
    modelInfo.reasoningEffortOptions &&
    modelInfo.reasoningEffortOptions.length > 0
  ) {
    const path =
      modelInfo.format === LLMFormat.OpenAIResponseAPI
        ? "reasoning.effort"
        : modelInfo.reasoningEffortPath;
    return {
      path,
      options: modelInfo.reasoningEffortOptions,
    };
  }

  const params = modelInfo.parameters ?? [];
  const flags = modelInfo.flags ?? [];

  if (
    modelInfo.format === LLMFormat.Anthropic ||
    modelInfo.format === LLMFormat.AWSBedrockClaude
  ) {
    if (flags.includes(LLMFlags.claudeAdaptiveThinking)) {
      const options = flags.includes(LLMFlags.claudeXHighEffort)
        ? ["low", "medium", "high", "xhigh", "max"]
        : ["low", "medium", "high", "max"];
      return {
        path: modelInfo.reasoningEffortPath ?? "output_config.effort",
        options:
          modelInfo.reasoningEffortOptions &&
          modelInfo.reasoningEffortOptions.length > 0
            ? modelInfo.reasoningEffortOptions
            : options,
      };
    }
    return null;
  }

  if (flags.includes(LLMFlags.deepSeekThinkingToggle)) {
    return {
      path: modelInfo.reasoningEffortPath ?? "thinking.reasoning_effort",
      options:
        modelInfo.reasoningEffortOptions &&
        modelInfo.reasoningEffortOptions.length > 0
          ? modelInfo.reasoningEffortOptions
          : ["high", "max"],
    };
  }

  const hasReasoningParam =
    params.includes("reasoning_effort") ||
    params.includes("reasoning_effort_min_medium") ||
    params.includes("reasoning_effort_none") ||
    params.includes("reasoning_effort_xhigh");

  if (
    modelInfo.format === LLMFormat.GoogleCloud ||
    modelInfo.format === LLMFormat.VertexAIGemini
  ) {
    if (!hasReasoningParam) return null;
    const options: string[] = [];
    if (!flags.includes(LLMFlags.geminiThinkingNoMinimal)) {
      options.push("minimal");
    }
    options.push("low", "medium", "high");
    if (params.includes("reasoning_effort_xhigh")) {
      options.push("xhigh");
    }
    return {
      path: modelInfo.reasoningEffortPath ?? "thinkingConfig.thinkingLevel",
      options:
        modelInfo.reasoningEffortOptions &&
        modelInfo.reasoningEffortOptions.length > 0
          ? modelInfo.reasoningEffortOptions
          : options,
    };
  }

  if (hasReasoningParam) {
    const options: string[] = [];
    if (params.includes("reasoning_effort_none")) {
      options.push("none");
    } else if (!params.includes("reasoning_effort_min_medium")) {
      options.push("minimal");
    }
    if (!params.includes("reasoning_effort_min_medium")) {
      options.push("low");
    }
    options.push("medium", "high");
    if (params.includes("reasoning_effort_xhigh")) {
      options.push("xhigh");
    }
    const defaultPath =
      modelInfo.format === LLMFormat.OpenAIResponseAPI
        ? "reasoning.effort"
        : "reasoning_effort";
    return {
      path: modelInfo.reasoningEffortPath ?? defaultPath,
      options:
        modelInfo.reasoningEffortOptions &&
        modelInfo.reasoningEffortOptions.length > 0
          ? modelInfo.reasoningEffortOptions
          : options,
    };
  }

  return null;
}

export const REASONING_EFFORT_FOLLOW_PRESET = "__preset__";

export type ReasoningRoleSlot = "main" | "sub";
export type OverridableCustomFlagKey =
  | "geminiThinking"
  | "geminiBlockOff"
  | "hasStreaming";
export type CustomFlagOverrideState = "default" | "on" | "off";

export function modeToReasoningRole(
  mode?: ModelModeExtended,
): ReasoningRoleSlot {
  return mode === "model" || mode === undefined ? "main" : "sub";
}

export function resolveModelProviderKey(
  aiModel: string | undefined,
  modelInfo?: LLMModel | null,
  mode?: ModelModeExtended,
): string {
  const id = (aiModel || modelInfo?.id || "").trim();
  if (!id) return "";
  const db = settingsStore.state;
  const preset = presetStore.state;
  const isSub = mode !== undefined && mode !== "model";
  const featureOverride =
    isSub &&
    preset.seperateModelsForAxModels &&
    (mode === "memory" ||
      mode === "emotion" ||
      mode === "translate" ||
      mode === "otherAx")
      ? preset.providerModelOverrides?.[mode]
      : undefined;

  if (id === "openrouter") {
    const subModel = isSub
      ? featureOverride?.openrouterRequestModel ||
        preset.openrouterSubRequestModel ||
        preset.openrouterRequestModel
      : preset.openrouterRequestModel;
    return subModel ? `openrouter@@${subModel.trim()}` : id;
  }

  if (id === "nanogpt") {
    const subModel = isSub
      ? featureOverride?.nanogptRequestModel ||
        db.nanogptSubRequestModel ||
        db.nanogptRequestModel
      : db.nanogptRequestModel;
    const prov = isSub
      ? featureOverride?.nanogptProvider ||
        db.nanogptSubProvider ||
        db.nanogptProvider
      : db.nanogptProvider;
    const subEp = isSub
      ? (featureOverride?.nanogptUseSubscriptionEndpoint ??
        db.nanogptSubUseSubscriptionEndpoint)
      : db.nanogptUseSubscriptionEndpoint;
    return `nanogpt@@${(subModel || "").trim()}@@${(prov || "").trim()}@@${subEp ? "sub" : "std"}`;
  }

  if (id === "reverse_proxy") {
    const reqModel = isSub
      ? featureOverride?.customProxyRequestModel ||
        preset.customProxySubRequestModel ||
        preset.customProxyRequestModel
      : preset.customProxyRequestModel;
    const url = (preset.forceReplaceUrl || "").trim();
    return `reverse_proxy@@${preset.customAPIFormat}@@${url}@@${(reqModel || "").trim()}`;
  }

  if (id === "ollama-hosted" || id === "ollama-cloud") {
    const modelName =
      id === "ollama-cloud"
        ? isSub
          ? featureOverride?.ollamaCloudModel ||
            db.ollamaCloudSubModel ||
            db.ollamaCloudModel
          : db.ollamaCloudModel
        : isSub
          ? featureOverride?.ollamaModel || db.ollamaSubModel || db.ollamaModel
          : db.ollamaModel;
    return `${id}@@${(modelName || "").trim()}`;
  }

  return id;
}

function pickDefaultEffortForRole(
  role: ReasoningRoleSlot,
  options: readonly string[],
): string | undefined {
  if (options.length === 0) return undefined;
  if (role === "main") {
    if (options.includes("high")) return "high";
    if (options.includes("max")) return "max";
    if (options.includes("medium")) return "medium";
    return options[options.length - 1];
  }
  if (options.includes("low")) return "low";
  if (options.includes("minimal")) return "minimal";
  if (options.includes("medium")) return "medium";
  if (options.includes("high")) return "high";
  return options[0];
}

export function getRoleCustomFlagOverride(
  role: ReasoningRoleSlot,
  flagKey: OverridableCustomFlagKey,
): CustomFlagOverrideState {
  const val = settingsStore.state.roleCustomFlagOverrides?.[role]?.[flagKey];
  return val === "on" || val === "off" ? val : "default";
}

export function applyRoleCustomFlagOverrides(
  flags: readonly LLMFlags[],
  mode?: ModelModeExtended,
): LLMFlags[] {
  const role = modeToReasoningRole(mode);
  const overrides = settingsStore.state.roleCustomFlagOverrides?.[role];
  if (!overrides) return [...flags];

  const next = new Set<LLMFlags>(flags);
  const mapping: ReadonlyArray<[OverridableCustomFlagKey, LLMFlags]> = [
    ["geminiThinking", LLMFlags.geminiThinking],
    ["geminiBlockOff", LLMFlags.geminiBlockOff],
    ["hasStreaming", LLMFlags.hasStreaming],
  ];
  for (const [key, flagEnum] of mapping) {
    const state = overrides[key];
    if (state === "on") next.add(flagEnum);
    else if (state === "off") next.delete(flagEnum);
  }
  return [...next];
}

function resolveStoredReasoningCandidates(
  map: Record<string, string>,
  role: ReasoningRoleSlot,
  aiModel: string | undefined,
  modelInfo: LLMModel | null | undefined,
  mode: ModelModeExtended | undefined,
): Array<string | undefined> {
  const compositeKey = resolveModelProviderKey(aiModel, modelInfo, mode);
  const rolePrefixed = compositeKey ? `${role}::${compositeKey}` : "";
  const roleModelKey = aiModel ? `${role}::${aiModel}` : "";
  return [
    rolePrefixed ? map[rolePrefixed] : undefined,
    roleModelKey && roleModelKey !== rolePrefixed ? map[roleModelKey] : undefined,
    ...(role === "main"
      ? [
          aiModel ? map[aiModel] : undefined,
          modelInfo?.id && modelInfo.id !== aiModel
            ? map[modelInfo.id]
            : undefined,
        ]
      : []),
  ];
}

export function getStoredReasoningEffortChoice(
  role: ReasoningRoleSlot,
  aiModel?: string,
  modelInfo?: LLMModel | null,
): string {
  const meta = resolveModelReasoningEffortMeta(modelInfo);
  const map = settingsStore.state.modelReasoningEffort ?? {};
  const mode: ModelModeExtended = role === "main" ? "model" : "submodel";

  const candidates = resolveStoredReasoningCandidates(
    map,
    role,
    aiModel,
    modelInfo,
    mode,
  );
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed) return trimmed;
  }

  if (meta && meta.options.length > 0) {
    return (
      pickDefaultEffortForRole(role, meta.options) ??
      REASONING_EFFORT_FOLLOW_PRESET
    );
  }
  return REASONING_EFFORT_FOLLOW_PRESET;
}

export function setStoredReasoningEffortChoice(
  role: ReasoningRoleSlot,
  aiModel: string | undefined,
  modelInfo: LLMModel | null | undefined,
  choice: string,
): void {
  if (!aiModel) return;
  const mode: ModelModeExtended = role === "main" ? "model" : "submodel";
  const compositeKey = resolveModelProviderKey(aiModel, modelInfo, mode);
  if (!compositeKey) return;
  const storageKey = `${role}::${compositeKey}`;
  const next = { ...(settingsStore.state.modelReasoningEffort ?? {}) };
  if (choice) next[storageKey] = choice;
  else delete next[storageKey];
  settingsStore.state.modelReasoningEffort = next;
}

export function getModelReasoningEffort(
  aiModel?: string,
  modelInfo?: LLMModel | null,
  mode?: ModelModeExtended,
): string | undefined {
  const map = settingsStore.state.modelReasoningEffort;
  if (!map) return undefined;

  const meta = resolveModelReasoningEffortMeta(modelInfo);
  const role = modeToReasoningRole(mode);
  const candidates = resolveStoredReasoningCandidates(
    map,
    role,
    aiModel,
    modelInfo,
    mode,
  );
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    if (trimmed === REASONING_EFFORT_FOLLOW_PRESET) return undefined;
    return trimmed;
  }

  if (!meta || meta.options.length === 0) return undefined;
  return pickDefaultEffortForRole(role, meta.options);
}

export function applyModelReasoningEffort<T extends Record<string, any>>(
  body: T,
  aiModel: string | undefined,
  modelInfo: LLMModel | undefined,
  pathOverride?: string,
  mode?: ModelModeExtended,
): T {
  const effort = getModelReasoningEffort(aiModel, modelInfo, mode);
  if (!effort || !modelInfo) {
    return body;
  }
  const meta = resolveModelReasoningEffortMeta(modelInfo);
  const path = pathOverride ?? meta?.path;
  if (!path) {
    return body;
  }
  if (path !== "reasoning_effort" && "reasoning_effort" in body) {
    delete (body as any).reasoning_effort;
  } else if (
    path === "reasoning_effort" &&
    body.reasoning &&
    typeof body.reasoning === "object" &&
    "effort" in body.reasoning
  ) {
    delete body.reasoning.effort;
    if (Object.keys(body.reasoning).length === 0) {
      delete (body as any).reasoning;
    }
  }
  return setObjectValue(body, path, effort);
}

// Concatenate shared, preset-bound, and persistent model-dependent parameters.
// Priority order (lowest -> highest):
//   1. Shared/global additionalParams
//   2. Preset additionalParams (prompt preset defaults)
//   3. Per-model additionalParams (highest among additional parameter sources)
export function getAdditionalParameters(
  aiModel?: string,
  modelInfo?: LLMModel | null,
): [string, string][] {
  if (!aiModel) {
    return [];
  }
  const perModelRaw =
    settingsStore.state.modelAdditionalParams?.[aiModel] ??
    (modelInfo?.id && modelInfo.id !== aiModel
      ? settingsStore.state.modelAdditionalParams?.[modelInfo.id]
      : undefined);
  return [
    ...getSharedAdditionalParameters(aiModel),
    ...parseAdditionalParamLines(presetStore.state.presetAdditionalParams),
    ...parseAdditionalParamLines(perModelRaw),
  ];
}

function getSharedAdditionalParameters(aiModel: string): [string, string][] {
  const db = settingsStore.state;

  if (aiModel === "reverse_proxy") {
    return [...(db.additionalParams ?? [])];
  }

  if (!aiModel.startsWith("xcustom:::")) {
    return db.applyAdditionalParamsToAll
      ? [...(db.additionalParams ?? [])]
      : [];
  }

  const found = db.customModels.find((model) => model.id === aiModel);
  return parseAdditionalParamLines(found?.params);
}

export function applyAdditionalParameters<T extends Record<string, any>>(
  body: T,
  headers: Record<string, string>,
  additionalParams: [string, string][],
): T {
  for (const [rawKey, rawValue] of additionalParams) {
    let key = rawKey;
    let value = rawValue;

    if (!key || !value) {
      continue;
    }

    if (value === "{{none}}") {
      if (key.startsWith("header::")) {
        delete headers[key.replace("header::", "")];
      } else {
        delete body[key];
      }
      continue;
    }

    if (key.startsWith("header::")) {
      headers[key.replace("header::", "")] = value;
      continue;
    }

    if (value.startsWith("json::")) {
      const parsedValue = parseAdditionalParamJsonValue(
        value.replace("json::", ""),
      );
      if (parsedValue !== undefined) {
        body = setObjectValue(body, key, parsedValue);
      }
      continue;
    }

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      body = setObjectValue(body, key, value.slice(1, -1));
      continue;
    }

    if (value === "true" || value === "false") {
      body = setObjectValue(body, key, value === "true");
      continue;
    }

    if (value === "null") {
      body = setObjectValue(body, key, null);
      continue;
    }

    const num = Number(value);
    body = setObjectValue(body, key, isNaN(num) ? value : num);
  }

  return body;
}

export function applyParameters(
  data: Record<string, any>,
  parameters: LLMParameter[],
  rename: Partial<Record<LLMParameter, string>>,
  modelMode: ModelModeExtended,
  arg: {
    ignoreTopKIfZero?: boolean;
    modelId: string;
  },
): Record<string, any> {
  const db = settingsStore.state;
  const reasoningDisabledEffort = parameters.includes("reasoning_effort_none")
    ? "none"
    : "minimal";
  const reasoningMinEffort = parameters.includes("reasoning_effort_min_medium")
    ? "medium"
    : "low";
  const supportsXHighReasoning = parameters.includes("reasoning_effort_xhigh");

  function getEffort(
    effort: number,
    disabledEffort: "minimal" | "none" = "minimal",
    supportsXHigh = false,
    minEffort: "low" | "medium" = "low",
  ) {
    switch (effort) {
      case -1: {
        return disabledEffort;
      }
      case 0: {
        return minEffort;
      }
      case 1: {
        return "medium";
      }
      case 2: {
        return "high";
      }
      case 3: {
        return supportsXHigh ? "xhigh" : "high";
      }
      default: {
        return "medium";
      }
    }
  }

  function getVerbosity(verbosity: number) {
    return ["low", "medium", "high"][verbosity] ?? "medium";
  }

  if (
    presetStore.state.seperateParametersEnabled &&
    (modelMode !== "model" || db.seperateParametersByModel)
  ) {
    let sepParams = presetStore.state.seperateParameters[modelMode];
    if (db.seperateParametersByModel) {
      sepParams = presetStore.state.seperateParameters.overrides[arg.modelId];

      if (!sepParams) {
        throw new Error(
          `No seperate parameters found for model ${arg.modelId} in model mode ${modelMode}. Please set parameters for this model`,
        );
      }
    }
    if (modelMode === "submodel") {
      sepParams = presetStore.state.seperateParameters["otherAx"];
    }

    for (const parameter of parameters) {
      let value: number | string = 0;
      if (isReasoningCapabilityParameter(parameter)) {
        continue;
      }
      if (
        parameter === "top_k" &&
        arg.ignoreTopKIfZero &&
        sepParams[parameter] === 0
      ) {
        continue;
      }

      switch (parameter) {
        case "temperature": {
          value =
            sepParams.temperature === -1000
              ? -1000
              : sepParams.temperature / 100;
          break;
        }
        case "top_k": {
          value = sepParams.top_k;
          break;
        }
        case "repetition_penalty": {
          value = sepParams.repetition_penalty;
          break;
        }
        case "min_p": {
          value = sepParams.min_p;
          break;
        }
        case "top_a": {
          value = sepParams.top_a;
          break;
        }
        case "top_p": {
          value = sepParams.top_p;
          break;
        }
        case "thinking_tokens": {
          value = sepParams.thinking_tokens;
          break;
        }
        case "frequency_penalty": {
          value =
            sepParams.frequency_penalty === -1000
              ? -1000
              : sepParams.frequency_penalty / 100;
          break;
        }
        case "presence_penalty": {
          value =
            sepParams.presence_penalty === -1000
              ? -1000
              : sepParams.presence_penalty / 100;
          break;
        }
        case "reasoning_effort": {
          value = getEffort(
            sepParams.reasoning_effort,
            reasoningDisabledEffort,
            supportsXHighReasoning,
            reasoningMinEffort,
          );
          break;
        }
        case "verbosity": {
          value = getVerbosity(sepParams.verbosity);
          break;
        }
      }

      if (
        value === -1000 ||
        value === undefined ||
        value === null ||
        (typeof value === "number" && isNaN(value))
      ) {
        continue;
      }

      data = setObjectValue(data, rename[parameter] ?? parameter, value);
    }
    return data;
  }

  for (const parameter of parameters) {
    let value: number | string = 0;
    if (isReasoningCapabilityParameter(parameter)) {
      continue;
    }
    if (
      parameter === "top_k" &&
      arg.ignoreTopKIfZero &&
      presetStore.state.top_k === 0
    ) {
      continue;
    }
    switch (parameter) {
      case "temperature": {
        value =
          presetStore.state.temperature === -1000
            ? -1000
            : presetStore.state.temperature / 100;
        break;
      }
      case "top_k": {
        value = presetStore.state.top_k;
        break;
      }
      case "repetition_penalty": {
        value = presetStore.state.repetition_penalty;
        break;
      }
      case "min_p": {
        value = presetStore.state.min_p;
        break;
      }
      case "top_a": {
        value = presetStore.state.top_a;
        break;
      }
      case "top_p": {
        value = presetStore.state.top_p;
        break;
      }
      case "reasoning_effort": {
        value = getEffort(
          presetStore.state.reasonEffort,
          reasoningDisabledEffort,
          supportsXHighReasoning,
          reasoningMinEffort,
        );
        break;
      }
      case "verbosity": {
        value = getVerbosity(presetStore.state.verbosity);
        break;
      }
      case "frequency_penalty": {
        value =
          presetStore.state.frequencyPenalty === -1000
            ? -1000
            : presetStore.state.frequencyPenalty / 100;
        break;
      }
      case "presence_penalty": {
        value =
          presetStore.state.PresensePenalty === -1000
            ? -1000
            : presetStore.state.PresensePenalty / 100;
        break;
      }
      case "thinking_tokens": {
        value = presetStore.state.thinkingTokens;
        break;
      }
    }

    if (value === -1000) {
      continue;
    }

    data = setObjectValue(data, rename[parameter] ?? parameter, value);
  }
  return data;
}
