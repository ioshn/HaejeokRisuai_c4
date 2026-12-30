import type { SettingFields } from "@risuai/protocol/domain/setting.ts";
import type { PresetFields } from "@risuai/protocol/domain/preset.ts";
import { LLMProvider, type LLMModel } from "./types";
import type { PocketRegistryProviderMeta } from "./pocketRegistry/parser";
import { LLMModels, LLMModelsMap } from "./modelCatalog";
import { customV3ProviderMetaStore } from "../plugins/apiV3/providerStore";

/**
 * Root setting keys required to evaluate provider credentials and sidebar visibility.
 * 프로바이더 자격 증명 및 사이드바 표시 여부를 평가하는 데 필요한 루트 설정 키.
 */
export const PROVIDER_VISIBILITY_SETTING_KEYS = [
  "hiddenSidebarProviders",
  "google",
  "vertexClientEmail",
  "vertexPrivateKey",
  "openAIKey",
  "claudeAPIKey",
  "openrouterKey",
  "nanogptKey",
  "ollamaURL",
  "ollamaApiKey",
  "mistralKey",
  "cohereAPIKey",
  "novelai",
  "novellistAPI",
  "mancerHeader",
  "hordeConfig",
  "OaiCompAPIKeys",
] as const satisfies readonly (keyof SettingFields)[];

/**
 * Preset keys required to evaluate URL-based provider credentials.
 * URL 기반 프로바이더 자격 증명을 평가하는 데 필요한 프리셋 키.
 */
export const PROVIDER_VISIBILITY_PRESET_KEYS = [
  "forceReplaceUrl",
  "koboldURL",
  "textgenWebUIBlockingURL",
] as const satisfies readonly (keyof PresetFields)[];

/** Minimal setting slice needed for credential & sidebar visibility checks. 자격 증명 및 사이드바 표시 여부 확인에 필요한 최소 설정 슬라이스. */
export type ProviderVisibilitySettings = Partial<
  Pick<SettingFields, (typeof PROVIDER_VISIBILITY_SETTING_KEYS)[number]>
>;

/** Minimal preset slice needed for URL-based provider credential checks. URL 기반 프로바이더 자격 증명 확인에 필요한 최소 프리셋 슬라이스. */
export type ProviderVisibilityPreset = Partial<
  Pick<PresetFields, (typeof PROVIDER_VISIBILITY_PRESET_KEYS)[number]>
> | null;

/** Inputs used to determine whether each provider section is currently in use. 각 프로바이더 섹션이 현재 사용 중인지 판별하기 위한 입력. */
export interface ProviderInUseContext {
  activeProviders: ReadonlySet<LLMProvider>;
  configuredModelIds: readonly string[];
  activeKeyIdentifiers: ReadonlySet<string>;
  presetAiModel: string;
  presetSubModel: string;
}

/** Static metadata descriptor for one fixed provider in BotSettingsProviderPanel. BotSettingsProviderPanel의 고정 프로바이더 메타데이터 정의. */
export interface StaticProviderDescriptor {
  key: string;
  requiresCredentials: boolean;
  hasCredentials: (
    settings: ProviderVisibilitySettings,
    preset?: ProviderVisibilityPreset,
  ) => boolean;
  isInUse: (ctx: ProviderInUseContext) => boolean;
}

/**
 * Returns true when a string value contains at least one non-whitespace character.
 * 문자열에 공백이 아닌 문자가 하나 이상 포함되어 있으면 true를 반환함.
 *
 * @param value - Candidate credential or URL string. 확인할 자격 증명 또는 URL 문자열.
 * @returns True when non-empty after trimming. 트림 후 비어 있지 않으면 true.
 */
function hasText(value: string | undefined | null): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Single source of truth for the 19 fixed providers shown in API & Providers settings.
 * API 및 프로바이더 설정에 표시되는 19개 고정 프로바이더의 단일 진실 공급원.
 */
export const STATIC_PROVIDER_DESCRIPTORS: readonly StaticProviderDescriptor[] = [
  {
    key: "google",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.google?.accessToken),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.GoogleCloud),
  },
  {
    key: "vertex",
    requiresCredentials: true,
    hasCredentials: (s) =>
      hasText(s.google?.projectId) &&
      hasText(s.vertexClientEmail) &&
      hasText(s.vertexPrivateKey),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.VertexAI),
  },
  {
    key: "openai",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.openAIKey),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.OpenAI),
  },
  {
    key: "anthropic",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.claudeAPIKey),
    isInUse: (ctx) =>
      ctx.activeProviders.has(LLMProvider.Anthropic) ||
      ctx.activeProviders.has(LLMProvider.AWS),
  },
  {
    key: "openrouter",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.openrouterKey),
    isInUse: (ctx) => ctx.configuredModelIds.includes("openrouter"),
  },
  {
    key: "nanogpt",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.nanogptKey),
    isInUse: (ctx) => ctx.configuredModelIds.includes("nanogpt"),
  },
  {
    key: "ollama",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.ollamaURL) || hasText(s.ollamaApiKey),
    isInUse: (ctx) =>
      ctx.configuredModelIds.includes("ollama-hosted") ||
      ctx.configuredModelIds.includes("ollama-cloud"),
  },
  {
    key: "proxy",
    requiresCredentials: true,
    hasCredentials: (_s, preset) => hasText(preset?.forceReplaceUrl),
    isInUse: (ctx) => ctx.configuredModelIds.includes("reverse_proxy"),
  },
  {
    key: "mistral",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.mistralKey),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.Mistral),
  },
  {
    key: "cohere",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.cohereAPIKey),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.Cohere),
  },
  {
    key: "novelai",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.novelai?.token),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.NovelAI),
  },
  {
    key: "novellist",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.novellistAPI),
    isInUse: (ctx) => ctx.activeProviders.has(LLMProvider.NovelList),
  },
  {
    key: "mancer",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.mancerHeader),
    isInUse: (ctx) =>
      ctx.configuredModelIds.some((modelId) => modelId.startsWith("mancer")),
  },
  {
    key: "horde",
    requiresCredentials: true,
    hasCredentials: (s) => hasText(s.hordeConfig?.apiKey),
    isInUse: (ctx) =>
      ctx.configuredModelIds.some((modelId) => modelId.startsWith("horde")),
  },
  {
    key: "kobold",
    requiresCredentials: true,
    hasCredentials: (_s, preset) => hasText(preset?.koboldURL),
    isInUse: (ctx) => ctx.configuredModelIds.includes("kobold"),
  },
  {
    key: "textgen",
    requiresCredentials: true,
    hasCredentials: (_s, preset) => hasText(preset?.textgenWebUIBlockingURL),
    isInUse: (ctx) => ctx.configuredModelIds.includes("textgen_webui"),
  },
  {
    key: "ooba",
    requiresCredentials: true,
    hasCredentials: (_s, preset) => hasText(preset?.textgenWebUIBlockingURL),
    isInUse: (ctx) => ctx.configuredModelIds.includes("ooba"),
  },
  {
    key: "plugin",
    requiresCredentials: false,
    hasCredentials: () => true,
    isInUse: (ctx) =>
      ctx.presetAiModel === "custom" || ctx.presetSubModel === "custom",
  },
  {
    key: "echo",
    requiresCredentials: false,
    hasCredentials: () => true,
    isInUse: (ctx) => ctx.configuredModelIds.includes("echo_model"),
  },
];

const STATIC_PROVIDER_MAP = new Map<string, StaticProviderDescriptor>(
  STATIC_PROVIDER_DESCRIPTORS.map((descriptor) => [descriptor.key, descriptor]),
);

/**
 * Returns the canonical provider key used for `reg_*` PocketRegistry OpenAI-compatible providers.
 * PocketRegistry OpenAI 호환 프로바이더의 정규 키(`reg_<keyIdentifier>`)를 반환함.
 *
 * @param keyId - Provider key identifier. 프로바이더 키 식별자.
 * @returns Canonical provider key. 정규 프로바이더 키.
 */
export function registryProviderKey(keyId: string): string {
  return `reg_${keyId}`;
}

/**
 * Computes the in-use status map for all fixed and dynamic PocketRegistry providers.
 * 모든 고정 프로바이더와 동적 PocketRegistry 프로바이더의 사용 여부 맵을 계산함.
 *
 * @param ctx - Active provider and model ID context. 활성 프로바이더 및 모델 ID 컨텍스트.
 * @param dynamicProviders - Dynamic OpenAI-compatible PocketRegistry providers. 동적 OpenAI 호환 PocketRegistry 프로바이더 목록.
 * @returns Record mapping each provider key to whether it is in use. 각 프로바이더 키별 사용 여부 맵.
 */
export function computeProviderInUseMap(
  ctx: ProviderInUseContext,
  dynamicProviders: readonly PocketRegistryProviderMeta[],
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const descriptor of STATIC_PROVIDER_DESCRIPTORS) {
    result[descriptor.key] = descriptor.isInUse(ctx);
  }
  for (const provider of dynamicProviders) {
    const keyId = provider.keyIdentifier ?? provider.id;
    result[registryProviderKey(keyId)] = ctx.activeKeyIdentifiers.has(keyId);
  }
  return result;
}

/**
 * Lists every provider key (fixed + dynamic PocketRegistry) paired with its in-use state.
 * 모든 프로바이더 키(고정 + 동적 PocketRegistry)와 사용 여부 목록을 반환함.
 *
 * @param inUseMap - Precomputed provider in-use map. 사전 계산된 프로바이더 사용 여부 맵.
 * @param dynamicProviders - Dynamic OpenAI-compatible PocketRegistry providers. 동적 OpenAI 호환 PocketRegistry 프로바이더 목록.
 * @returns Ordered list of `{ key, inUse }` entries. 정렬된 `{ key, inUse }` 항목 목록.
 */
export function listAllProviderEntries(
  inUseMap: Readonly<Record<string, boolean>>,
  dynamicProviders: readonly PocketRegistryProviderMeta[],
): Array<{ key: string; inUse: boolean }> {
  const entries: Array<{ key: string; inUse: boolean }> =
    STATIC_PROVIDER_DESCRIPTORS.map((descriptor) => ({
      key: descriptor.key,
      inUse: Boolean(inUseMap[descriptor.key]),
    }));
  for (const provider of dynamicProviders) {
    const key = registryProviderKey(provider.keyIdentifier ?? provider.id);
    entries.push({ key, inUse: Boolean(inUseMap[key]) });
  }
  return entries;
}

/**
 * Checks whether a provider has the API key or URL credentials needed to appear in the sidebar.
 * 프로바이더가 사이드바에 표시되기 위해 필요한 API 키 또는 URL 자격 증명을 갖고 있는지 확인함.
 *
 * @param providerKey - Canonical provider key (e.g. `"openai"`, `"reg_deepseek"`). 정규 프로바이더 키.
 * @param settings - Current root settings. 현재 루트 설정.
 * @param preset - Active preset fields (for URL-based providers). 활성 프리셋 필드(URL 기반 프로바이더용).
 * @returns True if credentials are configured (or not required). 자격 증명이 설정되어 있거나 불필요하면 true.
 */
export function hasProviderCredentials(
  providerKey: string,
  settings: ProviderVisibilitySettings,
  preset?: ProviderVisibilityPreset,
): boolean {
  const descriptor = STATIC_PROVIDER_MAP.get(providerKey);
  if (descriptor) {
    return descriptor.hasCredentials(settings, preset);
  }
  if (providerKey.startsWith("reg_")) {
    const keyId = providerKey.slice(4);
    return hasText(settings.OaiCompAPIKeys?.[keyId]);
  }
  return true;
}

/**
 * Checks whether a provider requires API key/URL credentials to be shown in the sidebar.
 * 프로바이더가 사이드바에 표시되기 위해 API 키/URL 자격 증명이 필수인지 확인함.
 *
 * @param providerKey - Canonical provider key. 정규 프로바이더 키.
 * @returns True if credentials are required. 자격 증명이 필수이면 true.
 */
export function providerRequiresCredentials(providerKey: string): boolean {
  const descriptor = STATIC_PROVIDER_MAP.get(providerKey);
  if (descriptor) return descriptor.requiresCredentials;
  if (providerKey.startsWith("reg_")) return true;
  return false;
}

/**
 * Checks whether a provider is hidden from the sidebar model binding popup.
 * A provider is hidden if the user explicitly unchecked/hid it OR if it requires
 * credentials that are currently missing.
 * 프로바이더가 사이드바 모델 바인딩 팝업에서 숨겨져 있는지 확인함.
 * 사용자가 명시적으로 숨김 처리했거나 필수 자격 증명이 비어 있으면 숨김 처리됨.
 *
 * @param providerKey - Canonical provider key. 정규 프로바이더 키.
 * @param settings - Current root settings. 현재 루트 설정.
 * @param preset - Active preset fields. 활성 프리셋 필드.
 * @returns True when the provider should be hidden in the sidebar popup. 사이드바 팝업에서 숨겨야 하면 true.
 */
export function isProviderHiddenInSidebar(
  providerKey: string,
  settings: ProviderVisibilitySettings,
  preset?: ProviderVisibilityPreset,
): boolean {
  if (!hasProviderCredentials(providerKey, settings, preset)) {
    return true;
  }
  const hidden = settings.hiddenSidebarProviders;
  return Array.isArray(hidden) && hidden.includes(providerKey);
}

/**
 * Maps a single catalog/as-is `LLMModel` to its canonical provider key.
 * 단일 카탈로그/as-is `LLMModel`을 정규 프로바이더 키로 매핑함.
 *
 * @param model - Model entry from `getModelList`. `getModelList`의 모델 항목.
 * @returns Canonical provider key, or null for unmapped entries (e.g. WebLLM). 정규 프로바이더 키 또는 매핑되지 않은 경우 null.
 */
export function resolveProviderKeyForModel(model: LLMModel): string | null {
  if (model.id === "openrouter") return "openrouter";
  if (model.id === "nanogpt" || model.provider === LLMProvider.NanoGPT) {
    return "nanogpt";
  }
  if (model.id === "reverse_proxy") return "proxy";
  if (model.id === "ooba") return "ooba";
  if (model.id === "kobold") return "kobold";
  if (model.id === "mancer" || model.id.startsWith("mancer")) return "mancer";
  if (model.id === "textgen_webui") return "textgen";
  if (model.id === "custom" || model.id.startsWith("pluginmodel:::")) {
    return "plugin";
  }
  if (model.id === "echo_model" || model.provider === LLMProvider.Echo) {
    return "echo";
  }
  if (model.id.startsWith("horde:::") || model.provider === LLMProvider.Horde) {
    return "horde";
  }
  if (model.keyIdentifier) {
    if (model.keyIdentifier === "openrouter") return "openrouter";
    if (model.keyIdentifier === "nanogpt") return "nanogpt";
    if (model.keyIdentifier === "ollama-cloud") return "ollama";
    return registryProviderKey(model.keyIdentifier);
  }
  switch (model.provider) {
    case LLMProvider.GoogleCloud:
      return "google";
    case LLMProvider.VertexAI:
      return "vertex";
    case LLMProvider.OpenAI:
      return "openai";
    case LLMProvider.Anthropic:
    case LLMProvider.AWS:
      return "anthropic";
    case LLMProvider.Ollama:
      return "ollama";
    case LLMProvider.Mistral:
      return "mistral";
    case LLMProvider.Cohere:
      return "cohere";
    case LLMProvider.NovelAI:
      return "novelai";
    case LLMProvider.NovelList:
      return "novellist";
    case LLMProvider.DeepSeek:
      return registryProviderKey("deepseek");
    case LLMProvider.DeepInfra:
      return registryProviderKey("deepinfra");
    default:
      return null;
  }
}

/**
 * Resolves the canonical provider key for a grouped provider section in `ModelList`.
 * `ModelList`의 프로바이더 그룹 섹션에 대한 정규 프로바이더 키를 반환함.
 *
 * @param providerName - Group display name from `getModelList({ groupedByProvider: true })`. `getModelList`의 그룹 표시명.
 * @param models - Models contained in that group. 해당 그룹에 포함된 모델 목록.
 * @returns Canonical provider key, or null when unmapped. 정규 프로바이더 키 또는 매핑 불가 시 null.
 */
export function resolveProviderKeyForGroup(
  providerName: string,
  models: readonly LLMModel[],
): string | null {
  if (providerName === "Plugins") return "plugin";
  if (providerName === "Horde") return "horde";
  if (providerName === "For Developer") return "echo";
  const first = models[0];
  if (first) {
    return resolveProviderKeyForModel(first);
  }
  return null;
}

/**
 * Checks whether a persisted model ID is definitely missing/obsolete (deleted custom
 * model or unknown static model ID) so stale chat bindings can fall back to default.
 * Preserves plugin (`pluginmodel:::`), Horde (`horde:::`), and WebLLM (`hf:::`) IDs
 * because those providers load asynchronously.
 * 저장된 모델 ID가 확실히 삭제/폐기된 상태(삭제된 커스텀 모델 또는 알 수 없는 정적 모델 ID)인지
 * 확인하여 오래된 채팅 바인딩이 기본값으로 복구되도록 함.
 * 비동기 로드되는 플러그인/Horde/WebLLM ID는 보존함.
 *
 * @param modelId - Bound model ID to check. 검사할 바인딩된 모델 ID.
 * @param customModels - Current persisted custom models list. 현재 저장된 커스텀 모델 목록.
 * @returns True when the model ID is confirmed missing and should reset to default. 모델 ID가 확실히 사라져 기본값으로 초기화해야 하면 true.
 */
export function isMissingBoundModelId(
  modelId: string | undefined | null,
  customModels: readonly { id: string }[],
): boolean {
  if (!modelId) return false;
  if (modelId.startsWith("xcustom:::")) {
    return !customModels.some((entry) => entry.id === modelId);
  }
  if (
    modelId.startsWith("horde:::") ||
    modelId.startsWith("hf:::") ||
    modelId.startsWith("pluginmodel:::")
  ) {
    if (modelId.startsWith("pluginmodel:::")) {
      return (
        customV3ProviderMetaStore.length > 0 &&
        !customV3ProviderMetaStore.some((entry) => entry.id === modelId)
      );
    }
    return false;
  }
  if (LLMModelsMap.has(modelId)) return false;
  return !LLMModels.some(
    (model) => model.id === modelId || model.internalID === modelId,
  );
}
