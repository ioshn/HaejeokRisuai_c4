<script lang="ts">

  import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
import { getModuleToggles } from "src/ts/process/modules/modules";
    import { activeSelection } from "src/ts/storage/sql/activeSelection.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
    import { parseToggleSyntax, type sidebarToggle, type sidebarToggleGroup } from "src/ts/util/util";
    import * as m from "src/paraglide/messages";
import type { PromptItem } from "@risuai/protocol/domain/promptTypes.ts";

    import Accordion from '../UI/Accordion.svelte'
    import CheckInput from "../UI/GUI/CheckInput.svelte";
    import SelectInput from "../UI/GUI/SelectInput.svelte";
    import OptionInput from "../UI/GUI/OptionInput.svelte";
    import TextAreaInput from '../UI/GUI/TextAreaInput.svelte'
    import TextInput from "../UI/GUI/TextInput.svelte";
    import CustomSideBar from "./CustomSidebar.svelte";
    import { getGlobalChatVar, isLocallyHandledGlobalChatVar, removeLocallyHandledGlobalChatVar, setGlobalChatVar } from "src/ts/parser/chatVar.svelte";
    import { FolderOpenIcon, PinIcon } from "@lucide/svelte";
    import { alertConfirm, alertSelect } from "src/ts/gui/alert";
    import { openTogglePresetList } from "src/ts/core/stores.svelte";
    import {
        pinTogglesToChat,
        snapshotToggleValues,
        unpinTogglesFromChat,
    } from "src/ts/chatBindings";
    import {
        bindButtonClass,
        bindIconButtonClass,
        bindSetClass,
        bindUnsetClass,
    } from "./bindButton";

    interface Props {
        noContainer?: boolean
    }

    let { noContainer }: Props = $props();

    const jailbreakToggleToken = '{{jbtoggled}}'
    const usesJailbreakToggle = (value?: string) =>
        typeof value === 'string' && value.includes(jailbreakToggleToken)
    const templateUsesJailbreakToggle = (template: PromptItem[]) =>
        template.some(item => {
            if (item.type === 'jailbreak') {
                return true
            }
            if ('text' in item && usesJailbreakToggle(item.text)) {
                // plain, jailbreak, cot
                return true
            }
            if ('innerFormat' in item && usesJailbreakToggle(item.innerFormat)) {
                // persona, description, lorebook, postEverything, memory
                return true
            }
            if ('defaultText' in item && usesJailbreakToggle(item.defaultText)) {
                // author note
                return true
            }
            return false
        })

    const settingsKeys = ["jailbreakToggle", "supaModelType", "hanuraiEnable", "hypaV3", "hypaMemory", "defaultToggleValues"] as const;
    const settingsDefaults = {
        jailbreakToggle: false,
        supaModelType: "none",
        hanuraiEnable: false,
        hypaV3: false,
        hypaMemory: false,
        defaultToggleValues: undefined as Record<string, string> | undefined,
    };
    const settingsQuery = createSqlQuery({
        query: async () => {
            trackSettingKeys(settingsKeys);
            const sql = await getSqlStorage();
            return sql.setting.getMany(settingsKeys);
        },
    });
    const settings = $derived({ ...settingsDefaults, ...(settingsQuery.data ?? {}) });
    const presetQuery = createSqlQuery({
        domains: ["preset"],
        query: async () => {
            const sql = await getSqlStorage();
            const active = await sql.preset.active.get();
            if (active) {
                const fields = await active.get("promptTemplate", "jailbreak", "customPromptTemplateToggle");
                return { ...fields, id: active.id };
            }
            const first = await sql.preset.list({ offset: 0, limit: 1 });
            if (first.length === 0) return null;
            const fields = await sql.preset.read(first[0].id, "promptTemplate", "jailbreak", "customPromptTemplateToggle");
            return { ...fields, id: first[0].id };
        },
    });
    const charQuery = createSqlQuery({
        domains: ["character"],
        query: async () => {
            const chaId = activeSelection.chaId;
            if (!chaId) return null;
            const sql = await getSqlStorage();
            return sql.character.read(chaId, "customModuleToggle", "supaMemory");
        },
    });
    const moduleTogglesQuery = createSqlQuery({
        domains: ["character", "chat", "module", "persona", "preset"],
        query: async () => {
            void activeSelection.chaId;
            void activeSelection.chatId;
            return getModuleToggles();
        },
    });
    const activeChatQuery = createSqlQuery({
        domains: ["chat"],
        query: async () => {
            const chatId = activeSelection.chatId;
            if (!chatId) return null;
            const sql = await getSqlStorage();
            return sql.chat.read(chatId, "useLocallySetGlobalVariables");
        },
    });
    let activePresetFields = $derived(presetQuery.data ?? null);
    let charData = $derived(charQuery.data ?? null);

    let hasJailbreakPrompt = $derived.by(() => {
        const template = activePresetFields?.promptTemplate
        if (!template) {
            return (activePresetFields?.jailbreak ?? '').trim().length > 0
        }
        return templateUsesJailbreakToggle(template)
    })

    let charToggle = $derived(charData?.customModuleToggle)

    let groupedToggles = $derived.by(() => {
        const ungrouped = parseToggleSyntax(
            (activePresetFields?.customPromptTemplateToggle ?? '') + '\n' +
            (moduleTogglesQuery.data ?? '') + '\n' +
            (charToggle ?? '')
        )

        let currentGroup: sidebarToggleGroup | null = null
        const grouped: sidebarToggle[] = []
        // group toggles together between group ... groupEnd
        for (const toggle of ungrouped) {
            if (toggle.type === 'group') {
                currentGroup = toggle
                grouped.push(toggle)
            } else if (toggle.type === 'groupEnd') {
                currentGroup = null
            } else if (currentGroup) {
                currentGroup.children.push(toggle)
            } else {
                grouped.push(toggle)
            }
        }
        return grouped
    })

    let memoryToggleLabel = $derived.by(() => {
        if (settings.hypaV3) return m.ToggleHypaMemory()
        if (settings.hanuraiEnable) return m.hanuraiMemory()
        if (settings.hypaMemory) return m.ToggleHypaMemory()
        return m.ToggleSuperMemory()
    })

    const getGlobalChatVarNH = (key: string) => {
        const value = getGlobalChatVar(key)
        return value === 'null' ? '' : value
    }

    let isPinned = $derived(activeChatQuery.data?.useLocallySetGlobalVariables ?? false);
    let hasDefaultToggles = $derived(Boolean(settings.defaultToggleValues));

    async function handleTogglePin() {
        const chatId = activeSelection.chatId;
        if (!chatId) return;
        if (isPinned) {
            if (!(await alertConfirm(m.togglePinRemove()))) return;
            await unpinTogglesFromChat(chatId);
        } else {
            await pinTogglesToChat(chatId);
        }
    }

    async function handleDefaultToggles() {
        const sql = await getSqlStorage();
        if (!hasDefaultToggles) {
            if (!(await alertConfirm(m.toggleSetDefaultConfirm()))) return;
            const values = await snapshotToggleValues();
            await sql.setting.set("defaultToggleValues", values);
            return;
        }
        const choice = await alertSelect([
            m.toggleDefaultOverwrite(),
            m.toggleDefaultClear(),
        ]);
        if (choice === "0") {
            const values = await snapshotToggleValues();
            await sql.setting.set("defaultToggleValues", values);
        } else if (choice === "1") {
            await sql.setting.set("defaultToggleValues", undefined);
        }
    }
</script>

{#snippet localToggle(toggle: sidebarToggle)}
    {#if isLocallyHandledGlobalChatVar(`toggle_${toggle.key}`)}
        <button
            type="button"
            aria-label={m.localToggles()}
            onclick={() => {
                removeLocallyHandledGlobalChatVar(`toggle_${toggle.key}`)
            }}
        >📌</button>
    {/if}
{/snippet}

{#snippet getToggleDisplayName(toggle: sidebarToggle)}
    {toggle.value}{@render localToggle(toggle)}
{/snippet}

{#snippet toggles(items: sidebarToggle[], reverse: boolean = false)}
    {#each items as toggle, index (index)}
        {#if toggle.type === 'group' && toggle.children.length > 0}
            <div class="w-full">
                <Accordion styled name={toggle.value}>
                    {@render toggles(toggle.children, reverse)}
                </Accordion>
            </div>
        {:else if toggle.type === 'select'}
            <div class="w-full flex gap-2 mt-2 items-center">
                <span>{@render getToggleDisplayName(toggle)}</span>
                <SelectInput className="w-32" value={getGlobalChatVarNH(`toggle_${toggle.key}`)} onchange={(e: Event & { currentTarget: EventTarget & HTMLSelectElement }) => {
                    setGlobalChatVar(`toggle_${toggle.key}`, e.currentTarget.value)
                }}>
                    {#each toggle.options as option, i (i)}
                        <OptionInput value={i.toString()}>{option}</OptionInput>
                    {/each}
                </SelectInput>
            </div>
        {:else if toggle.type === 'text'}
            <div class="w-full flex gap-2 mt-2 items-center">
                <span>{@render getToggleDisplayName(toggle)}</span>
                <TextInput className="w-32" value={getGlobalChatVarNH(`toggle_${toggle.key}`)} onchange={(e: Event & { currentTarget: EventTarget & HTMLInputElement }) => {
                    setGlobalChatVar(`toggle_${toggle.key}`, e.currentTarget.value)
                }} />
            </div>
        {:else if toggle.type === 'textarea'}
            <div class="w-full flex gap-2 mt-2 items-start">
                <span class="mt-1.5">{@render getToggleDisplayName(toggle)}</span>
                <TextAreaInput className="w-32" height='20' value={getGlobalChatVarNH(`toggle_${toggle.key}`)} onchange={(e: { currentTarget: HTMLTextAreaElement | HTMLDivElement }) => {
                    const target = e.currentTarget
                    if(target instanceof HTMLDivElement){
                        setGlobalChatVar(`toggle_${toggle.key}`, target.innerText)
                    } else {
                        setGlobalChatVar(`toggle_${toggle.key}`, target.value)
                    }
                }} />
            </div>
        {:else if toggle.type === 'caption'}
            <div class="w-full mt-1 text-xs text-textcolor2">
                {toggle.value}
            </div>
        {:else if toggle.type === 'divider'}
            <!-- Prevent multiple dividers appearing in a row -->
            {#if index === 0 || items[index - 1]?.type !== 'divider' || items[index - 1]?.value !== toggle.value}
                <div class="w-full min-h-5 flex gap-2 mt-2 items-center">
                    {#if toggle.value}
                        <span class="shrink-0">{@render getToggleDisplayName(toggle)}</span>
                    {/if}
                    <hr class="border-t border-darkborderc m-0 grow" />
                </div>
            {/if}
        {:else}
            <div class="w-full flex mt-2 items-center">
                <CheckInput check={getGlobalChatVarNH(`toggle_${toggle.key}`) === '1'} reverse={reverse} name={toggle.value} onChange={() => {
                    setGlobalChatVar(`toggle_${toggle.key}`, getGlobalChatVarNH(`toggle_${toggle.key}`) === '1' ? '0' : '1')
                }}>
                    {@render localToggle(toggle)}
                </CheckInput>
            </div>
        {/if}
    {/each}
{/snippet}

{#if !noContainer && groupedToggles.length > 4}
    <div class="h-48 border-darkborderc p-2 border rounded-sm flex flex-col items-start mt-2 overflow-y-auto">
        <CustomSideBar />

        {#if hasJailbreakPrompt}
            <div class="flex mt-2 items-center w-full">
                <CheckInput check={settings.jailbreakToggle} name={m.jailbreakToggle()} reverse onChange={async (value: boolean) => {
                    const sql = await getSqlStorage();
                    await sql.setting.set("jailbreakToggle", value);
                }} />
            </div>
        {/if}

        {@render toggles(groupedToggles, true)}
        {#if charData && (settings.supaModelType !== 'none' || settings.hanuraiEnable || settings.hypaV3)}
            <div class="flex mt-2 items-center w-full">
                <CheckInput check={charData.supaMemory ?? false} onChange={() => void (async () => {
                    const chaId = activeSelection.chaId;
                    if (!chaId) return;
                    const sql = await getSqlStorage();
                    await sql.character.update(chaId, { supaMemory: !(charData.supaMemory ?? false) });
                })()} reverse name={memoryToggleLabel}/>
            </div>
        {/if}
    </div>
{:else}
    <CustomSideBar />

    {#if hasJailbreakPrompt}
        <div class="flex mt-2 items-center">
            <CheckInput check={settings.jailbreakToggle} name={m.jailbreakToggle()} onChange={async (value: boolean) => {
                const sql = await getSqlStorage();
                await sql.setting.set("jailbreakToggle", value);
            }} />
        </div>
    {/if}
    {@render toggles(groupedToggles)}
    {#if charData && (settings.supaModelType !== 'none' || settings.hanuraiEnable || settings.hypaV3)}
        <div class="flex mt-2 items-center">
            <CheckInput check={charData.supaMemory ?? false} onChange={() => void (async () => {
                    const chaId = activeSelection.chaId;
                    if (!chaId) return;
                    const sql = await getSqlStorage();
                    await sql.character.update(chaId, { supaMemory: !(charData.supaMemory ?? false) });
                })()} name={memoryToggleLabel}/>
        </div>
    {/if}
    {#if charData}
        <div class="flex flex-col gap-1 mt-2 w-full shrink-0">
            <div class="text-[11px] text-textcolor2 px-1">{m.toggleBindingLabel()}</div>
            <div class="flex gap-1 items-stretch w-full">
                <button
                    type="button"
                    class={`${bindButtonClass} flex-1 justify-start ${isPinned ? bindSetClass : bindUnsetClass}`}
                    onclick={() => { void handleTogglePin(); }}
                >
                    <PinIcon size={16} />
                    <span class="truncate">{isPinned ? m.togglePinnedLabel() : m.togglePinLabel()}</span>
                </button>
                <button
                    type="button"
                    class={bindIconButtonClass}
                    title={m.togglePresetList()}
                    onclick={() => { openTogglePresetList.set(true); }}
                >
                    <FolderOpenIcon size={16} />
                </button>
            </div>
            <button
                type="button"
                class="text-xs text-textcolor2 hover:text-textcolor cursor-pointer py-1 text-left px-1"
                onclick={() => { void handleDefaultToggles(); }}
            >
                {hasDefaultToggles ? m.toggleDefaultSavedButton() : m.toggleSaveAsDefaultButton()}
            </button>
        </div>
    {/if}
{/if}
