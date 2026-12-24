import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
import { LLMFlags, LLMFormat, type LLMModel } from "src/ts/model/types";
import type { RoleCustomFlagOverrides } from "@risuai/protocol/domain/database.ts";
import type { PresetSettings } from "@risuai/protocol/domain/presetSchema.ts";
import type { SettingFields } from "@risuai/protocol/domain/setting.ts";
import { setObjectValue, type ModelModeExtended } from "./shared";

export interface ModelReasoningEffortMeta {
  path: string;
  options: string[];
}

export const REASONING_EFFORT_FOLLOW_PRESET = "__preset__";

export type ReasoningRoleSlot = "main" | "sub";
export type OverridableCustomFlagKey =
  | "geminiThinking"
  | "geminiBlockOff"
  | "hasStreaming";
export type CustomFlagOverrideState = "default" | "on" | "off";

export type ProviderKeyPresetContext = Partial<
  Pick<
    PresetSettings,
    | "seperateModelsForAxModels"
    | "providerModelOverrides"
    | "openrouterRequestModel"
    | "openrouterSubRequestModel"
    | "customProxyRequestModel"
    | "customProxySubRequestModel"
    | "forceReplaceUrl"
    | "customAPIFormat"
  >
>;

export type ProviderKeySettingContext = Partial<
  Pick<
    SettingFields,
    | "nanogptRequestModel"
    | "nanogptSubRequestModel"
    | "nanogptProvider"
    | "nanogptSubProvider"
    | "nanogptUseSubscriptionEndpoint"
    | "nanogptSubUseSubscriptionEndpoint"
    | "ollamaModel"
    | "ollamaSubModel"
    | "ollamaCloudModel"
    | "ollamaCloudSubModel"
  >
>;

export function modeToReasoningRole(
  mode?: ModelModeExtended,
): ReasoningRoleSlot {
  return mode === "model" || mode === undefined ? "main" : "sub";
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
    if (!hasReasoningParam && !flags.includes(LLMFlags.geminiThinkingLevel)) {
      return null;
    }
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

export function resolveModelProviderKeyFromContext(
  aiModel: string | undefined,
  modelInfo: LLMModel | null | undefined,
  mode: ModelModeExtended | undefined,
  preset: ProviderKeyPresetContext | null | undefined,
  settings: ProviderKeySettingContext | null | undefined,
): string {
  const id = (aiModel || modelInfo?.id || "").trim();
  if (!id) return "";
  const isSub = mode !== undefined && mode !== "model";
  const featureOverride =
    isSub &&
    preset?.seperateModelsForAxModels &&
    (mode === "memory" ||
      mode === "emotion" ||
      mode === "translate" ||
      mode === "otherAx")
      ? preset.providerModelOverrides?.[mode]
      : undefined;

  if (id === "openrouter") {
    const subModel = isSub
      ? featureOverride?.openrouterRequestModel ||
        preset?.openrouterSubRequestModel ||
        preset?.openrouterRequestModel
      : preset?.openrouterRequestModel;
    return subModel ? `openrouter@@${subModel.trim()}` : id;
  }

  if (id === "nanogpt") {
    const subModel = isSub
      ? featureOverride?.nanogptRequestModel ||
        settings?.nanogptSubRequestModel ||
        settings?.nanogptRequestModel
      : settings?.nanogptRequestModel;
    const prov = isSub
      ? featureOverride?.nanogptProvider ||
        settings?.nanogptSubProvider ||
        settings?.nanogptProvider
      : settings?.nanogptProvider;
    const subEp = isSub
      ? (featureOverride?.nanogptUseSubscriptionEndpoint ??
        settings?.nanogptSubUseSubscriptionEndpoint)
      : settings?.nanogptUseSubscriptionEndpoint;
    return `nanogpt@@${(subModel || "").trim()}@@${(prov || "").trim()}@@${subEp ? "sub" : "std"}`;
  }

  if (id === "reverse_proxy") {
    const reqModel = isSub
      ? featureOverride?.customProxyRequestModel ||
        preset?.customProxySubRequestModel ||
        preset?.customProxyRequestModel
      : preset?.customProxyRequestModel;
    const url = (preset?.forceReplaceUrl || "").trim();
    return `reverse_proxy@@${preset?.customAPIFormat ?? ""}@@${url}@@${(reqModel || "").trim()}`;
  }

  if (id === "ollama-hosted" || id === "ollama-cloud") {
    const modelName =
      id === "ollama-cloud"
        ? isSub
          ? featureOverride?.ollamaCloudModel ||
            settings?.ollamaCloudSubModel ||
            settings?.ollamaCloudModel
          : settings?.ollamaCloudModel
        : isSub
          ? featureOverride?.ollamaModel ||
            settings?.ollamaSubModel ||
            settings?.ollamaModel
          : settings?.ollamaModel;
    return `${id}@@${(modelName || "").trim()}`;
  }

  return id;
}

export function pickDefaultEffortForRole(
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

export function getRoleCustomFlagOverrideFromMap(
  overridesMap: RoleCustomFlagOverrides | undefined,
  role: ReasoningRoleSlot,
  flagKey: OverridableCustomFlagKey,
): CustomFlagOverrideState {
  const val = overridesMap?.[role]?.[flagKey];
  return val === "on" || val === "off" ? val : "default";
}

export function applyRoleCustomFlagOverridesFromMap(
  flags: readonly LLMFlags[],
  overridesMap: RoleCustomFlagOverrides | undefined,
  mode?: ModelModeExtended,
): LLMFlags[] {
  const role = modeToReasoningRole(mode);
  const overrides = overridesMap?.[role];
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
  compositeKey: string,
): Array<string | undefined> {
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

export function getStoredReasoningEffortChoiceFromContext(
  role: ReasoningRoleSlot,
  aiModel: string | undefined,
  modelInfo: LLMModel | null | undefined,
  map: Record<string, string> | undefined,
  preset: ProviderKeyPresetContext | null | undefined,
  settings: ProviderKeySettingContext | null | undefined,
): string {
  const meta = resolveModelReasoningEffortMeta(modelInfo);
  const mode: ModelModeExtended = role === "main" ? "model" : "submodel";
  const compositeKey = resolveModelProviderKeyFromContext(
    aiModel,
    modelInfo,
    mode,
    preset,
    settings,
  );
  const candidates = resolveStoredReasoningCandidates(
    map ?? {},
    role,
    aiModel,
    modelInfo,
    compositeKey,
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

export function resolveReasoningEffortFromContext(
  aiModel: string | undefined,
  modelInfo: LLMModel | null | undefined,
  mode: ModelModeExtended | undefined,
  map: Record<string, string> | undefined,
  preset: ProviderKeyPresetContext | null | undefined,
  settings: ProviderKeySettingContext | null | undefined,
): string | undefined {
  const meta = resolveModelReasoningEffortMeta(modelInfo);
  const role = modeToReasoningRole(mode);
  const compositeKey = resolveModelProviderKeyFromContext(
    aiModel,
    modelInfo,
    mode,
    preset,
    settings,
  );
  const candidates = resolveStoredReasoningCandidates(
    map ?? {},
    role,
    aiModel,
    modelInfo,
    compositeKey,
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

const PROVIDER_KEY_PRESET_FIELDS = [
  "seperateModelsForAxModels",
  "providerModelOverrides",
  "openrouterRequestModel",
  "openrouterSubRequestModel",
  "customProxyRequestModel",
  "customProxySubRequestModel",
  "forceReplaceUrl",
  "customAPIFormat",
] as const;

const PROVIDER_KEY_SETTING_FIELDS = [
  "modelReasoningEffort",
  "nanogptRequestModel",
  "nanogptSubRequestModel",
  "nanogptProvider",
  "nanogptSubProvider",
  "nanogptUseSubscriptionEndpoint",
  "nanogptSubUseSubscriptionEndpoint",
  "ollamaModel",
  "ollamaSubModel",
  "ollamaCloudModel",
  "ollamaCloudSubModel",
] as const;

export async function getModelReasoningEffort(
  aiModel?: string,
  modelInfo?: LLMModel | null,
  mode?: ModelModeExtended,
): Promise<string | undefined> {
  const sql = await getSqlStorage();
  const activePreset = await sql.preset.active.get();
  const targetPresetId =
    activePreset?.id ??
    (await sql.preset.list({ offset: 0, limit: 1 })).at(0)?.id ??
    null;
  const [settings, preset] = await Promise.all([
    sql.setting.getMany([...PROVIDER_KEY_SETTING_FIELDS]),
    targetPresetId
      ? sql.preset.read(targetPresetId, ...PROVIDER_KEY_PRESET_FIELDS)
      : Promise.resolve(null),
  ]);
  return resolveReasoningEffortFromContext(
    aiModel,
    modelInfo,
    mode,
    settings.modelReasoningEffort,
    preset,
    settings,
  );
}

export async function applyModelReasoningEffort<T extends Record<string, unknown>>(
  body: T,
  aiModel: string | undefined,
  modelInfo: LLMModel | undefined,
  pathOverride?: string,
  mode?: ModelModeExtended,
): Promise<T> {
  const effort = await getModelReasoningEffort(aiModel, modelInfo, mode);
  if (!effort || !modelInfo) {
    return body;
  }
  const meta = resolveModelReasoningEffortMeta(modelInfo);
  const path = pathOverride ?? meta?.path;
  if (!path) {
    return body;
  }
  const next: Record<string, unknown> = { ...body };
  if (path !== "reasoning_effort" && "reasoning_effort" in next) {
    delete next.reasoning_effort;
  } else if (
    path === "reasoning_effort" &&
    next.reasoning &&
    typeof next.reasoning === "object" &&
    "effort" in (next.reasoning as Record<string, unknown>)
  ) {
    const reasoningCopy = { ...(next.reasoning as Record<string, unknown>) };
    delete reasoningCopy.effort;
    if (Object.keys(reasoningCopy).length === 0) {
      delete next.reasoning;
    } else {
      next.reasoning = reasoningCopy;
    }
  }
  return setObjectValue(next as T, path, effort);
}
