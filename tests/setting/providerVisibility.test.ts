import { describe, expect, test } from "vitest";
import {
  computeProviderInUseMap,
  hasProviderCredentials,
  isMissingBoundModelId,
  isProviderHiddenInSidebar,
  registryProviderKey,
  resolveProviderKeyForModel,
} from "src/ts/model/providerVisibility";
import {
  emptyChatModelBinding,
  sanitizeMissingChatModelBinding,
} from "src/ts/process/request/chatModelBinding";
import { LLMFormat, LLMProvider, LLMTokenizer } from "src/ts/model/types";

describe("providerVisibility", () => {
  test("hides providers without API keys regardless of hiddenSidebarProviders list", () => {
    expect(hasProviderCredentials("openai", { openAIKey: "" })).toBe(false);
    expect(isProviderHiddenInSidebar("openai", { openAIKey: "", hiddenSidebarProviders: [] })).toBe(true);

    expect(hasProviderCredentials("openai", { openAIKey: "sk-test" })).toBe(true);
    expect(isProviderHiddenInSidebar("openai", { openAIKey: "sk-test", hiddenSidebarProviders: [] })).toBe(false);
    expect(
      isProviderHiddenInSidebar("openai", {
        openAIKey: "sk-test",
        hiddenSidebarProviders: ["openai"],
      }),
    ).toBe(true);
  });

  test("handles dynamic PocketRegistry providers via OaiCompAPIKeys", () => {
    const key = registryProviderKey("vercel");
    expect(isProviderHiddenInSidebar(key, { OaiCompAPIKeys: {} })).toBe(true);
    expect(
      isProviderHiddenInSidebar(key, {
        OaiCompAPIKeys: { vercel: "vck-123" },
        hiddenSidebarProviders: [],
      }),
    ).toBe(false);
    expect(
      isProviderHiddenInSidebar(key, {
        OaiCompAPIKeys: { vercel: "vck-123" },
        hiddenSidebarProviders: [key],
      }),
    ).toBe(true);
  });

  test("allows URL-based providers when preset URL is configured and keyless providers by toggle", () => {
    expect(isProviderHiddenInSidebar("proxy", {}, { forceReplaceUrl: "" })).toBe(true);
    expect(isProviderHiddenInSidebar("proxy", {}, { forceReplaceUrl: "https://example.com" })).toBe(false);
    expect(isProviderHiddenInSidebar("echo", { hiddenSidebarProviders: [] })).toBe(false);
    expect(isProviderHiddenInSidebar("echo", { hiddenSidebarProviders: ["echo"] })).toBe(true);
  });

  test("resolves canonical keys for catalog, as-is, and registry models", () => {
    expect(
      resolveProviderKeyForModel({
        id: "openrouter",
        name: "OpenRouter",
        provider: LLMProvider.AsIs,
        format: LLMFormat.OpenAICompatible,
        flags: [],
        parameters: [],
        tokenizer: LLMTokenizer.Unknown,
      }),
    ).toBe("openrouter");

    expect(
      resolveProviderKeyForModel({
        id: "deepseek-chat",
        name: "DeepSeek Chat",
        provider: LLMProvider.DeepSeek,
        format: LLMFormat.OpenAICompatible,
        flags: [],
        parameters: [],
        tokenizer: LLMTokenizer.DeepSeek,
        keyIdentifier: "deepseek",
      }),
    ).toBe("reg_deepseek");
  });

  test("computes providerInUse map for static and dynamic providers", () => {
    const map = computeProviderInUseMap(
      {
        activeProviders: new Set([LLMProvider.OpenAI]),
        configuredModelIds: ["openrouter"],
        activeKeyIdentifiers: new Set(["deepseek"]),
        presetAiModel: "gpt-4o",
        presetSubModel: "openrouter",
      },
      [
        {
          id: "deepseek",
          displayName: "DeepSeek",
          providerGroup: "DeepSeek",
          legacyProvider: LLMProvider.DeepSeek,
          format: LLMFormat.OpenAICompatible,
          keyIdentifier: "deepseek",
          usesDedicatedSettingKey: false,
        },
      ],
    );
    expect(map.openai).toBe(true);
    expect(map.openrouter).toBe(true);
    expect(map.anthropic).toBe(false);
    expect(map.reg_deepseek).toBe(true);
  });

  test("detects deleted custom or unknown models and sanitizes only missing slots", () => {
    const customModels = [{ id: "xcustom:::keep" }];
    expect(isMissingBoundModelId("xcustom:::keep", customModels)).toBe(false);
    expect(isMissingBoundModelId("xcustom:::deleted", customModels)).toBe(true);
    expect(isMissingBoundModelId("totally-nonexistent-model-xyz", customModels)).toBe(true);
    expect(isMissingBoundModelId("openrouter", customModels)).toBe(false);
    expect(isMissingBoundModelId("horde:::auto", customModels)).toBe(false);

    const binding = {
      ...emptyChatModelBinding(true),
      main: "xcustom:::deleted",
      sub: "openrouter",
      aux: {
        memory: "xcustom:::keep",
        translate: "totally-nonexistent-model-xyz",
        emotion: "",
        otherAx: "",
      },
    };
    const sanitized = sanitizeMissingChatModelBinding(binding, (id) =>
      isMissingBoundModelId(id, customModels),
    );
    expect(sanitized).toEqual({
      main: "",
      sub: "openrouter",
      separateAux: true,
      aux: {
        memory: "xcustom:::keep",
        translate: "",
        emotion: "",
        otherAx: "",
      },
    });
  });
});
