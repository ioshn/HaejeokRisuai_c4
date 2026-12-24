import type { ChatFields } from "@risuai/protocol/domain/chat.ts";
import { activeSelection } from "./storage/sql/activeSelection.svelte";
import { getSqlStorage } from "./storage/sql/sqlStorageFactory";
import { getModuleToggles } from "./process/modules/modules";
import { getGlobalChatVar, setGlobalChatVar } from "./parser/chatVar.svelte";
import { parseToggleSyntax } from "./util/util";
import { safeStructuredClone } from "./util/polyfill";

async function currentToggles() {
  const sql = await getSqlStorage();
  const activePreset = await sql.preset.active.get();
  const targetPresetId =
    activePreset?.id ??
    (await sql.preset.list({ offset: 0, limit: 1 })).at(0)?.id ??
    null;
  const chaId = activeSelection.chaId;

  const [presetToggle, moduleToggles, charToggle] = await Promise.all([
    targetPresetId
      ? sql.preset
          .read(targetPresetId, "customPromptTemplateToggle")
          .then((r) => r.customPromptTemplateToggle ?? "")
      : Promise.resolve(""),
    getModuleToggles(),
    chaId
      ? sql.character
          .read(chaId, "customModuleToggle")
          .then((r) => r.customModuleToggle ?? "")
      : Promise.resolve(""),
  ]);

  return parseToggleSyntax(
    presetToggle + "\n" + moduleToggles + "\n" + charToggle,
  ).filter(
    (toggle) =>
      toggle.key &&
      toggle.type !== "group" &&
      toggle.type !== "groupEnd" &&
      toggle.type !== "caption" &&
      toggle.type !== "divider",
  );
}

/** Current value of every toggle in the active template; unset ones are omitted. */
export async function snapshotToggleValues(): Promise<Record<string, string>> {
  const values: Record<string, string> = {};
  for (const toggle of await currentToggles()) {
    const key = `toggle_${toggle.key}`;
    const value = getGlobalChatVar(key);
    if (value !== "null") values[key] = value;
  }
  return values;
}

/** Applies a saved set as a whole; toggles it does not name are turned off. */
export async function applyToggleValues(
  values: Record<string, string>,
): Promise<void> {
  for (const toggle of await currentToggles()) {
    const key = `toggle_${toggle.key}`;
    const blank =
      toggle.type === "text" || toggle.type === "textarea" ? "" : "0";
    setGlobalChatVar(key, values[key] ?? blank);
  }
}

export async function pinTogglesToChat(
  chatId: string,
  values?: Record<string, string>,
): Promise<void> {
  const sql = await getSqlStorage();
  const existing = await sql.chat.read(chatId, "GLGlobalVariables");
  const nextValues = values ?? (await snapshotToggleValues());
  await sql.chat.update(chatId, {
    GLGlobalVariables: {
      ...(existing.GLGlobalVariables ?? {}),
      ...nextValues,
    },
    useLocallySetGlobalVariables: true,
  });
}

export async function unpinTogglesFromChat(chatId: string): Promise<void> {
  const sql = await getSqlStorage();
  const existing = await sql.chat.read(chatId, "GLGlobalVariables");
  const filtered = existing.GLGlobalVariables
    ? Object.fromEntries(
        Object.entries(existing.GLGlobalVariables).filter(
          ([key]) => !key.startsWith("toggle_"),
        ),
      )
    : undefined;
  await sql.chat.update(chatId, {
    useLocallySetGlobalVariables: false,
    ...(filtered ? { GLGlobalVariables: filtered } : {}),
  });
}

/** Bindings a newly created chat starts with ("save as default"). */
export async function newChatBindingDefaults(): Promise<
  Partial<
    Pick<
      ChatFields,
      "modelBinding" | "GLGlobalVariables" | "useLocallySetGlobalVariables"
    >
  >
> {
  const sql = await getSqlStorage();
  const settings = await sql.setting.getMany([
    "defaultModelBinding",
    "defaultToggleValues",
  ]);
  const defaults: Partial<
    Pick<
      ChatFields,
      "modelBinding" | "GLGlobalVariables" | "useLocallySetGlobalVariables"
    >
  > = {};
  if (settings.defaultModelBinding) {
    defaults.modelBinding = safeStructuredClone(settings.defaultModelBinding);
  }
  if (settings.defaultToggleValues) {
    defaults.GLGlobalVariables = safeStructuredClone(
      settings.defaultToggleValues,
    );
    defaults.useLocallySetGlobalVariables = true;
  }
  return defaults;
}
