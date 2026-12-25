<script lang="ts">
    import Check from "src/lib/UI/GUI/CheckInput.svelte";
    import * as m from "src/paraglide/messages";
    import { LLMFormat, type LLMModel } from "src/ts/model/modellist";
    import { PlusIcon, TrashIcon } from "@lucide/svelte";
    import SliderInput from "src/lib/UI/GUI/SliderInput.svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import SettingRenderer from "../SettingRenderer.svelte";
    import { allBasicParameterItems, basicParameterItems } from "src/ts/setting/botSettingsParamsData";
    import OobaSettings from "./OobaSettings.svelte";
    import OpenrouterSettings from "./OpenrouterSettings.svelte";
    import SeparateParametersSection from "./SeparateParametersSection.svelte";
    import ChatFormatSettings from "./ChatFormatSettings.svelte";
    import type { BotPresetSettings, BotSettings } from "./BotSettingsHelpers";
    import {
        REASONING_EFFORT_FOLLOW_PRESET,
        getRoleCustomFlagOverrideFromMap,
        getStoredReasoningEffortChoiceFromContext,
        resolveModelProviderKeyFromContext,
        resolveModelReasoningEffortMeta,
        type CustomFlagOverrideState,
        type OverridableCustomFlagKey,
        type ReasoningRoleSlot,
    } from "src/ts/process/request/modelReasoningEffort";

    const separatorPlaceholder = "\\n";

    const REASONING_EFFORT_LABELS: Record<string, string> = {
        none: "None",
        minimal: "Minimal",
        low: "Low",
        medium: "Medium",
        high: "High",
        xhigh: "Extra High (xhigh)",
        max: "Max",
    };

    const OVERRIDABLE_CUSTOM_FLAGS: ReadonlyArray<{
        key: OverridableCustomFlagKey;
        label: string;
    }> = [
        { key: "geminiThinking", label: "[geminithoughts]" },
        { key: "geminiBlockOff", label: "[geminiblockoff]" },
        { key: "hasStreaming", label: "[hasstream]" },
    ];

    function formatReasoningEffortOption(value: string): string {
        return REASONING_EFFORT_LABELS[value] ?? value;
    }

    interface Props {
        appSettings: BotSettings;
        activePreset: BotPresetSettings;
        modelInfo: LLMModel;
        subModelInfo: LLMModel;
        effectiveMainModelId?: string;
        effectiveSubModelId?: string;
        activePresetName?: string;
    }

    let {
        appSettings = $bindable(),
        activePreset = $bindable(),
        modelInfo,
        subModelInfo,
        effectiveMainModelId = "",
        effectiveSubModelId = "",
        activePresetName = "Preset",
    }: Props = $props();

    let resolvedMainId = $derived(effectiveMainModelId || activePreset.aiModel);
    let resolvedSubId = $derived(effectiveSubModelId || activePreset.subModel);
    let mainReasoningMeta = $derived(resolveModelReasoningEffortMeta(modelInfo));
    let subReasoningMeta = $derived(resolveModelReasoningEffortMeta(subModelInfo));
    let mainCompositeKey = $derived(
        resolveModelProviderKeyFromContext(resolvedMainId, modelInfo, "model", activePreset, appSettings),
    );
    let subCompositeKey = $derived(
        resolveModelProviderKeyFromContext(resolvedSubId, subModelInfo, "submodel", activePreset, appSettings),
    );

    function setReasoningChoice(
        role: ReasoningRoleSlot,
        aiModel: string,
        info: LLMModel,
        choice: string,
    ): void {
        if (!aiModel) return;
        const mode = role === "main" ? "model" : "submodel";
        const compositeKey = resolveModelProviderKeyFromContext(
            aiModel,
            info,
            mode,
            activePreset,
            appSettings,
        );
        if (!compositeKey) return;
        const storageKey = `${role}::${compositeKey}`;
        const next = { ...(appSettings.modelReasoningEffort ?? {}) };
        if (choice) next[storageKey] = choice;
        else delete next[storageKey];
        appSettings.modelReasoningEffort = next;
    }

    function setRoleFlagOverride(
        role: ReasoningRoleSlot,
        flagKey: OverridableCustomFlagKey,
        state: CustomFlagOverrideState,
    ): void {
        const current = appSettings.roleCustomFlagOverrides ?? { main: {}, sub: {} };
        const roleObj = { ...(current[role] ?? {}) };
        if (state === "default") delete roleObj[flagKey];
        else roleObj[flagKey] = state;
        appSettings.roleCustomFlagOverrides = {
            ...current,
            [role]: roleObj,
        };
    }

    function updateModelAdditionalParams(modelId: string, raw: string): void {
        if (!modelId) return;
        const params = { ...(appSettings.modelAdditionalParams ?? {}) };
        if (raw.trim()) params[modelId] = raw;
        else delete params[modelId];
        appSettings.modelAdditionalParams = params;
    }

    /**
     * Toggles the local stop string list between enabled and disabled.
     * 로컬 정지 문자열 목록을 활성화와 비활성화 사이에서 전환함.
     */
    function toggleLocalStopStrings(): void {
        if (activePreset.localStopStrings === undefined) {
            activePreset.localStopStrings = [];
        } else {
            activePreset.localStopStrings = undefined;
        }
    }

    /**
     * Adds an empty entry to the local stop string list.
     * 로컬 정지 문자열 목록에 빈 항목을 추가함.
     */
    function addLocalStopString(): void {
        const localStopStrings = activePreset.localStopStrings;
        if (localStopStrings === undefined) return;
        localStopStrings.push('');
        activePreset.localStopStrings = localStopStrings;
    }

    /**
     * Removes the local stop string entry at the given index.
     * 주어진 인덱스의 로컬 정지 문자열 항목을 제거함.
     *
     * @param index - Index of the entry to remove. 제거할 항목의 인덱스.
     */
    function removeLocalStopString(index: number): void {
        const localStopStrings = activePreset.localStopStrings;
        if (localStopStrings === undefined) return;
        localStopStrings.splice(index, 1);
        activePreset.localStopStrings = localStopStrings;
    }
</script>

{#snippet roleFlagOverrideControls(role: ReasoningRoleSlot)}
    <div class="flex flex-col gap-1.5 py-1.5 px-2.5 rounded-md border border-darkborderc/60 bg-darkbg/30">
        <span class="text-textcolor2 text-[11px] font-medium">{m.roleCustomFlagOverrideLabel()}</span>
        <div class="flex flex-wrap gap-2">
            {#each OVERRIDABLE_CUSTOM_FLAGS as item (item.key)}
                {@const current = getRoleCustomFlagOverrideFromMap(appSettings.roleCustomFlagOverrides, role, item.key)}
                <div class="flex items-center gap-1 text-xs">
                    <span class="font-mono text-[11px] text-textcolor2">{item.label}</span>
                    <div class="inline-flex rounded border border-darkborderc overflow-hidden">
                        {#each (['default', 'on', 'off'] as const) as opt (opt)}
                            <button
                                type="button"
                                class="px-1.5 py-0.5 text-[11px] cursor-pointer transition-colors {current === opt ? 'bg-selected text-textcolor font-bold' : 'bg-darkbg/40 text-textcolor2 hover:text-textcolor'}"
                                onclick={() => setRoleFlagOverride(role, item.key, opt)}
                            >
                                {opt === 'default' ? m.roleCustomFlagDefault() : opt.toUpperCase()}
                            </button>
                        {/each}
                    </div>
                </div>
            {/each}
        </div>
    </div>
{/snippet}

<!-- Data-driven basic parameters -->
<SettingRenderer items={allBasicParameterItems.slice(0, basicParameterItems.length)} {modelInfo} {subModelInfo} />
<div class="border-t border-darkborderc mt-2 mb-3"></div>
<div class="flex flex-col gap-3 mb-4">
    <div class="flex flex-col gap-1.5">
        <span class="text-textcolor font-medium">{m.additionalParamsMainModel()} ({modelInfo.shortName || resolvedMainId || m.none()})</span>
        {#if mainReasoningMeta && resolvedMainId}
            {@const mainEffortVal = getStoredReasoningEffortChoiceFromContext('main', resolvedMainId, modelInfo, appSettings.modelReasoningEffort, activePreset, appSettings)}
            {@const mainEffortOptions = mainEffortVal && mainEffortVal !== REASONING_EFFORT_FOLLOW_PRESET && !mainReasoningMeta.options.includes(mainEffortVal) ? [...mainReasoningMeta.options, mainEffortVal] : mainReasoningMeta.options}
            <div class="flex flex-col gap-1 mb-1">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-textcolor text-xs font-medium">{m.modelReasoningEffortLabel()}</span>
                    <span class="text-[11px] text-textcolor2/70 font-mono">→ {mainReasoningMeta.path}</span>
                </div>
                {#key mainCompositeKey}
                    <SelectInput
                        size="sm"
                        value={mainEffortVal}
                        onchange={(e) => setReasoningChoice('main', resolvedMainId, modelInfo, e.currentTarget.value)}
                    >
                        <OptionInput value={REASONING_EFFORT_FOLLOW_PRESET}>{m.modelReasoningEffortDefault()}</OptionInput>
                        {#each mainEffortOptions as opt (opt)}
                            <OptionInput value={opt}>{formatReasoningEffortOption(opt)}</OptionInput>
                        {/each}
                    </SelectInput>
                {/key}
                <span class="text-textcolor2 text-[11px]">{m.modelReasoningEffortDesc()}</span>
            </div>
        {/if}
        {@render roleFlagOverrideControls('main')}
        <span class="text-textcolor2 text-xs">{m.modelAdditionalParamsDesc()}</span>
        {#key resolvedMainId}
            <textarea
                class="w-full h-24 p-2 rounded-md border border-darkborderc bg-transparent text-textcolor text-sm font-mono resize-y focus:border-borderc outline-hidden"
                spellcheck="false"
                disabled={!resolvedMainId}
                value={resolvedMainId ? (appSettings.modelAdditionalParams?.[resolvedMainId] ?? '') : ''}
                oninput={(e) => updateModelAdditionalParams(resolvedMainId, e.currentTarget.value)}
            ></textarea>
        {/key}
    </div>

    <div class="flex flex-col gap-1.5">
        <span class="text-textcolor font-medium">{m.additionalParamsSubModel()} ({subModelInfo.shortName || resolvedSubId || m.none()})</span>
        {#if subReasoningMeta && resolvedSubId}
            {@const subEffortVal = getStoredReasoningEffortChoiceFromContext('sub', resolvedSubId, subModelInfo, appSettings.modelReasoningEffort, activePreset, appSettings)}
            {@const subEffortOptions = subEffortVal && subEffortVal !== REASONING_EFFORT_FOLLOW_PRESET && !subReasoningMeta.options.includes(subEffortVal) ? [...subReasoningMeta.options, subEffortVal] : subReasoningMeta.options}
            <div class="flex flex-col gap-1 mb-1">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-textcolor text-xs font-medium">{m.modelReasoningEffortLabel()}</span>
                    <span class="text-[11px] text-textcolor2/70 font-mono">→ {subReasoningMeta.path}</span>
                </div>
                {#key subCompositeKey}
                    <SelectInput
                        size="sm"
                        value={subEffortVal}
                        onchange={(e) => setReasoningChoice('sub', resolvedSubId, subModelInfo, e.currentTarget.value)}
                    >
                        <OptionInput value={REASONING_EFFORT_FOLLOW_PRESET}>{m.modelReasoningEffortDefault()}</OptionInput>
                        {#each subEffortOptions as opt (opt)}
                            <OptionInput value={opt}>{formatReasoningEffortOption(opt)}</OptionInput>
                        {/each}
                    </SelectInput>
                {/key}
                <span class="text-textcolor2 text-[11px]">{m.modelReasoningEffortDesc()}</span>
            </div>
        {/if}
        {@render roleFlagOverrideControls('sub')}
        <span class="text-textcolor2 text-xs">{m.modelAdditionalParamsDesc()}</span>
        {#key resolvedSubId}
            <textarea
                class="w-full h-20 p-2 rounded-md border border-darkborderc bg-transparent text-textcolor text-sm font-mono resize-y focus:border-borderc outline-hidden"
                spellcheck="false"
                disabled={!resolvedSubId}
                value={resolvedSubId ? (appSettings.modelAdditionalParams?.[resolvedSubId] ?? '') : ''}
                oninput={(e) => updateModelAdditionalParams(resolvedSubId, e.currentTarget.value)}
            ></textarea>
        {/key}
    </div>

    <div class="flex flex-col">
        <span class="text-textcolor font-medium">{m.additionalParamsPreset()} ({activePresetName || 'Preset'})</span>
        <span class="text-textcolor2 text-xs mb-1">{m.presetAdditionalParamsDesc()}</span>
        <textarea
            class="w-full h-20 p-2 rounded-md border border-darkborderc bg-transparent text-textcolor text-sm font-mono resize-y focus:border-borderc outline-hidden"
            spellcheck="false"
            bind:value={activePreset.presetAdditionalParams}
        ></textarea>
    </div>
</div>
<SettingRenderer items={allBasicParameterItems.slice(basicParameterItems.length)} {modelInfo} {subModelInfo} />
{#if activePreset.aiModel === 'textgen_webui' || activePreset.aiModel === 'mancer' || activePreset.aiModel.startsWith('local_') || activePreset.aiModel.startsWith('hf:::')}
    <span class="text-textcolor">Repetition Penalty</span>
    <SliderInput min={1} max={1.5} step={0.01} fixed={2} marginBottom bind:value={activePreset.ooba.repetition_penalty}/>
    <span class="text-textcolor">Length Penalty</span>
    <SliderInput min={-5} max={5} step={0.05} marginBottom fixed={2} bind:value={activePreset.ooba.length_penalty}/>
    <span class="text-textcolor">Top K</span>
    <SliderInput min={0} max={100} step={1} marginBottom bind:value={activePreset.ooba.top_k} />
    <span class="text-textcolor">Top P</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.ooba.top_p}/>
    <span class="text-textcolor">Typical P</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.ooba.typical_p}/>
    <span class="text-textcolor">Top A</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.ooba.top_a}/>
    <span class="text-textcolor">No Repeat n-gram Size</span>
    <SliderInput min={0} max={20} step={1} marginBottom bind:value={activePreset.ooba.no_repeat_ngram_size}/>
    <div class="flex items-center mt-4">
        <Check bind:check={activePreset.ooba.do_sample} name="Do Sample"/>
    </div>
    <div class="flex items-center mt-4">
        <Check bind:check={activePreset.ooba.add_bos_token} name="Add BOS Token"/>
    </div>
    <div class="flex items-center mt-4">
        <Check bind:check={activePreset.ooba.ban_eos_token} name="Ban EOS Token"/>
    </div>
    <div class="flex items-center mt-4">
        <Check bind:check={activePreset.ooba.skip_special_tokens} name="Skip Special Tokens"/>
    </div>
    <div class="flex items-center mt-4">
        <Check check={Boolean(activePreset.localStopStrings)} name={m.customStopWords()} onChange={toggleLocalStopStrings} />
    </div>
    {#if activePreset.localStopStrings}
        <div class="flex flex-col p-2 rounded-sm border border-selected mt-2 gap-1">
            <div class="p-2">
                <button class="font-medium flex justify-center items-center h-full cursor-pointer hover:text-green-500 w-full" onclick={addLocalStopString}><PlusIcon /></button>
            </div>
            {#each activePreset.localStopStrings as stopString, i (i)}
                <div class="flex w-full">
                    <div class="grow" data-stop-string={stopString}>
                        <TextInput marginBottom bind:value={activePreset.localStopStrings[i]} fullwidth fullh/>
                    </div>
                    <div>
                        <button class="font-medium flex justify-center items-center h-full cursor-pointer hover:text-green-500 w-full" onclick={() => removeLocalStopString(i)}><TrashIcon /></button>
                    </div>
                </div>
            {/each}
        </div>
    {/if}
    <div class="flex flex-col p-3 rounded-md border-selected border mt-4">
        <ChatFormatSettings />
    </div>
    <Check bind:check={activePreset.ooba.formating.useName} name={m.useNamePrefix()}/>

{:else if modelInfo.format === LLMFormat.NovelAI}
    <div class="flex flex-col p-3 bg-darkbg mt-4">
        <span class="text-textcolor">Starter</span>
        <TextInput bind:value={activePreset.NAISettings.starter} placeholder="⁂" />
        <span class="text-textcolor">Seperator</span>
        <TextInput bind:value={activePreset.NAISettings.seperator} placeholder={separatorPlaceholder}/>
    </div>
    <span class="text-textcolor">Top P</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.topP}/>
    <span class="text-textcolor">Top K</span>
    <SliderInput min={0} max={100} step={1} marginBottom fixed={2} bind:value={activePreset.NAISettings.topK}/>
    <span class="text-textcolor">Top A</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.topA}/>
    <span class="text-textcolor">Tailfree Sampling</span>
    <SliderInput min={0} max={1} step={0.001} marginBottom fixed={3} bind:value={activePreset.NAISettings.tailFreeSampling}/>
    <span class="text-textcolor">Typical P</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.typicalp}/>
    <span class="text-textcolor">Repetition Penalty</span>
    <SliderInput min={0} max={3} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.repetitionPenalty}/>
    <span class="text-textcolor">Repetition Penalty Range</span>
    <SliderInput min={0} max={8192} step={1} marginBottom fixed={0} bind:value={activePreset.NAISettings.repetitionPenaltyRange}/>
    <span class="text-textcolor">Repetition Penalty Slope</span>
    <SliderInput min={0} max={10} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.repetitionPenaltySlope}/>
    <span class="text-textcolor">Frequency Penalty</span>
    <SliderInput min={-2} max={2} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.frequencyPenalty}/>
    <span class="text-textcolor">Presence Penalty</span>
    <SliderInput min={-2} max={2} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.presencePenalty}/>
    <span class="text-textcolor">Mirostat LR</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.mirostat_lr}/>
    <span class="text-textcolor">Mirostat Tau</span>
    <SliderInput min={0} max={6} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.mirostat_tau}/>
    <span class="text-textcolor">Cfg Scale</span>
    <SliderInput min={1} max={3} step={0.01} marginBottom fixed={2} bind:value={activePreset.NAISettings.cfg_scale}/>

{:else if modelInfo.format === LLMFormat.NovelList}
    <span class="text-textcolor">Top P</span>
    <SliderInput min={0} max={2} step={0.01} marginBottom fixed={2} bind:value={activePreset.ainconfig.top_p}/>
    <span class="text-textcolor">Reputation Penalty</span>
    <SliderInput min={0} max={2} step={0.01} marginBottom fixed={2} bind:value={activePreset.ainconfig.rep_pen}/>
    <span class="text-textcolor">Reputation Penalty Range</span>
    <SliderInput min={0} max={2048} step={1} marginBottom fixed={2} bind:value={activePreset.ainconfig.rep_pen_range}/>
    <span class="text-textcolor">Reputation Penalty Slope</span>
    <SliderInput min={0} max={10} step={0.1} marginBottom fixed={2} bind:value={activePreset.ainconfig.rep_pen_slope}/>
    <span class="text-textcolor">Top K</span>
    <SliderInput min={1} max={500} step={1} marginBottom fixed={2} bind:value={activePreset.ainconfig.top_k}/>
    <span class="text-textcolor">Top A</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.ainconfig.top_a}/>
    <span class="text-textcolor">Typical P</span>
    <SliderInput min={0} max={1} step={0.01} marginBottom fixed={2} bind:value={activePreset.ainconfig.typical_p}/>
{:else}
    <!-- Standard parameters now handled by SettingRenderer above -->
{/if}

{#if (appSettings.reverseProxyOobaMode && activePreset.aiModel === 'reverse_proxy') || (activePreset.aiModel === 'ooba')}
    <OobaSettings instructionMode={activePreset.aiModel === 'ooba'} />
{/if}

{#if activePreset.aiModel.startsWith('openrouter')}
    <OpenrouterSettings />
{/if}

<!-- Separate Parameters - handled by custom component -->
<SeparateParametersSection />
