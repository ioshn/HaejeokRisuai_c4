<script lang="ts">
    import * as m from "src/paraglide/messages";
    import Help from "src/lib/Others/Help.svelte";
    import { customProviderStore } from "src/ts/plugins/plugins.svelte";
    import { isTauri } from "src/ts/core/platform";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import TextAreaInput from "src/lib/UI/GUI/TextAreaInput.svelte";
    import NumberInput from "src/lib/UI/GUI/NumberInput.svelte";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import BotSettingsProviderSection from "./BotSettingsProviderSection.svelte";
    import BotSettingsOpenRouterPanel from "./BotSettingsOpenRouterPanel.svelte";
    import BotSettingsNanoGPTPanel from "./BotSettingsNanoGPTPanel.svelte";
    import BotSettingsOllamaPanel from "./BotSettingsOllamaPanel.svelte";
    import BotSettingsReverseProxyPanel from "./BotSettingsReverseProxyPanel.svelte";
    import GoogleSafetySettings from "./GoogleSafetySettings.svelte";
    import ChatFormatSettings from "./ChatFormatSettings.svelte";
    import { pocketRegistryStore } from "src/ts/model/pocketRegistry/state.svelte";
    import {
        hasProviderCredentials,
        providerRequiresCredentials,
        registryProviderKey,
    } from "src/ts/model/providerVisibility";
    import {
        type BotPresetSettings,
        type BotSettings,
        type NanoGPTInputMode,
        type ProviderRole,
    } from "./BotSettingsHelpers";

    const echoPlaceholder = "The message you want to receive as the bot's response\n(e.g., Lumi tilts her head, her white hair sliding down as her pretty green and aqua eyes sparkle…)";

    interface Props {
        appSettings: BotSettings;
        activePreset: BotPresetSettings;
        providerModelRole: ProviderRole;
        nanogptInputModes: Record<ProviderRole, NanoGPTInputMode>;
        isProviderOpen: (key: string, inUse: boolean) => boolean;
        toggleProvider: (key: string, inUse: boolean) => void;
        toggleAllProviders: () => void;
        clearVertexToken: () => void;
        providerInUse: Readonly<Record<string, boolean>>;
    }

    let {
        appSettings = $bindable(),
        activePreset = $bindable(),
        providerModelRole = $bindable(),
        nanogptInputModes = $bindable(),
        isProviderOpen,
        toggleProvider,
        toggleAllProviders,
        clearVertexToken,
        providerInUse,
    }: Props = $props();

    let oaiCompRegistryProviders = $derived(
        pocketRegistryStore.providers.filter(
            (p) => !p.usesDedicatedSettingKey && Boolean(p.keyIdentifier),
        ),
    );

    function getOaiCompApiKey(keyId: string): string {
        return appSettings.OaiCompAPIKeys?.[keyId] ?? "";
    }

    function setOaiCompApiKey(keyId: string, val: string): void {
        appSettings.OaiCompAPIKeys = {
            ...(appSettings.OaiCompAPIKeys ?? {}),
            [keyId]: val,
        };
    }

    /**
     * Updates whether one provider key is explicitly unregistered from the sidebar popup.
     * 특정 프로바이더 키의 사이드바 팝업 등록 해제 상태를 갱신함.
     *
     * @param key - Canonical provider key. 정규 프로바이더 키.
     * @param hidden - True to hide from sidebar. 사이드바에서 숨기려면 true.
     */
    function setProviderSidebarHidden(key: string, hidden: boolean): void {
        const current = appSettings.hiddenSidebarProviders ?? [];
        const hasKey = current.includes(key);
        if (hidden && !hasKey) {
            appSettings.hiddenSidebarProviders = [...current, key];
        } else if (!hidden && hasKey) {
            appSettings.hiddenSidebarProviders = current.filter((item) => item !== key);
        }
    }

    /**
     * Builds shared section props for a provider card from the single providerVisibility table.
     * 단일 providerVisibility 테이블에서 프로바이더 카드의 공통 섹션 props를 생성함.
     *
     * @param key - Canonical provider key. 정규 프로바이더 키.
     * @returns Section open/inUse/visibility props. 섹션 열림/사용중/표시 props.
     */
    function sectionProps(key: string) {
        const inUse = Boolean(providerInUse[key]);
        return {
            open: isProviderOpen(key, inUse),
            inUse,
            sidebarHidden: (appSettings.hiddenSidebarProviders ?? []).includes(key),
            hasCredentials: hasProviderCredentials(key, appSettings, activePreset),
            requiresCredentials: providerRequiresCredentials(key),
            onSidebarHiddenChange: (hidden: boolean) => setProviderSidebarHidden(key, hidden),
        };
    }
</script>

<div class="flex flex-col gap-3">
    <div class="flex items-center justify-between pb-1 border-b border-darkborderc/60 text-xs">
        <span class="text-textcolor2 font-medium">Click any provider to configure its API Key &amp; options</span>
        <div class="flex items-center gap-2">
            <button
                class="px-2 py-1 rounded bg-darkbutton hover:bg-darkbutton/80 text-textcolor text-xs font-medium cursor-pointer"
                onclick={toggleAllProviders}
            >
                Toggle All
            </button>
        </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        <BotSettingsProviderSection title="Google AI Studio" {...sectionProps('google')} onclick={() => toggleProvider('google', Boolean(providerInUse.google))}>
            <span class="text-xs text-textcolor2">API Key</span>
            <TextInput marginBottom={false} size="sm" placeholder="AIza..." hideText={appSettings.hideApiKey} bind:value={appSettings.google.accessToken} />
            <GoogleSafetySettings />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Google Cloud Vertex AI" {...sectionProps('vertex')} onclick={() => toggleProvider('vertex', Boolean(providerInUse.vertex))}>
            <span class="text-xs text-textcolor2">Project ID</span>
            <TextInput marginBottom={false} size="sm" placeholder="..." bind:value={appSettings.google.projectId} oninput={clearVertexToken} />

            <span class="text-xs text-textcolor2">Vertex Client Email</span>
            <TextInput marginBottom={false} size="sm" placeholder="..." bind:value={appSettings.vertexClientEmail} oninput={clearVertexToken} />

            <span class="text-xs text-textcolor2">Vertex Private Key</span>
            <TextInput marginBottom={false} size="sm" placeholder="..." hideText={appSettings.hideApiKey} bind:value={appSettings.vertexPrivateKey} oninput={clearVertexToken} />

            <span class="text-xs text-textcolor2">Region</span>
            <SelectInput value={appSettings.vertexRegion} onchange={(event: Event & { currentTarget: EventTarget & HTMLSelectElement }) => { appSettings.vertexRegion = event.currentTarget.value; clearVertexToken(); }}>
                <OptionInput value="global">global</OptionInput>
                <OptionInput value="us-central1">us-central1</OptionInput>
                <OptionInput value="us-west1">us-west1</OptionInput>
            </SelectInput>
            <GoogleSafetySettings />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="OpenAI" {...sectionProps('openai')} onclick={() => toggleProvider('openai', Boolean(providerInUse.openai))}>
            <span class="text-xs text-textcolor2">OpenAI {m.apiKey()} <Help key="oaiapikey"/></span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" bind:value={appSettings.openAIKey} placeholder="sk-..." />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Anthropic Claude" {...sectionProps('anthropic')} onclick={() => toggleProvider('anthropic', Boolean(providerInUse.anthropic))}>
            <span class="text-xs text-textcolor2">Claude {m.apiKey()}</span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" placeholder="sk-ant-..." bind:value={appSettings.claudeAPIKey} />
        </BotSettingsProviderSection>

        <BotSettingsOpenRouterPanel bind:appSettings bind:activePreset bind:providerModelRole {...sectionProps('openrouter')} onToggle={() => toggleProvider('openrouter', Boolean(providerInUse.openrouter))} />
        <BotSettingsNanoGPTPanel bind:appSettings bind:activePreset bind:providerModelRole bind:nanogptInputModes {...sectionProps('nanogpt')} onToggle={() => toggleProvider('nanogpt', Boolean(providerInUse.nanogpt))} />
        <BotSettingsOllamaPanel bind:appSettings bind:activePreset bind:providerModelRole {...sectionProps('ollama')} onToggle={() => toggleProvider('ollama', Boolean(providerInUse.ollama))} />
        <BotSettingsReverseProxyPanel bind:appSettings bind:activePreset bind:providerModelRole {...sectionProps('proxy')} onToggle={() => toggleProvider('proxy', Boolean(providerInUse.proxy))} />

        <BotSettingsProviderSection title="Mistral AI" {...sectionProps('mistral')} onclick={() => toggleProvider('mistral', Boolean(providerInUse.mistral))}>
            <span class="text-xs text-textcolor2">Mistral {m.apiKey()}</span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" placeholder="..." bind:value={appSettings.mistralKey} />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Cohere" {...sectionProps('cohere')} onclick={() => toggleProvider('cohere', Boolean(providerInUse.cohere))}>
            <span class="text-xs text-textcolor2">Cohere {m.apiKey()}</span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" placeholder="..." bind:value={appSettings.cohereAPIKey} />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="NovelAI" {...sectionProps('novelai')} onclick={() => toggleProvider('novelai', Boolean(providerInUse.novelai))}>
            <span class="text-xs text-textcolor2">NovelAI Bearer Token</span>
            <TextInput marginBottom={false} size="sm" bind:value={appSettings.novelai.token} />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="NovelList" {...sectionProps('novellist')} onclick={() => toggleProvider('novellist', Boolean(providerInUse.novellist))}>
            <span class="text-xs text-textcolor2">NovelList {m.apiKey()}</span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" placeholder="..." bind:value={appSettings.novellistAPI} />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Mancer" {...sectionProps('mancer')} onclick={() => toggleProvider('mancer', Boolean(providerInUse.mancer))}>
            <span class="text-xs text-textcolor2">Mancer {m.apiKey()}</span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" placeholder="..." bind:value={appSettings.mancerHeader} />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="AI Horde" {...sectionProps('horde')} onclick={() => toggleProvider('horde', Boolean(providerInUse.horde))}>
            <span class="text-xs text-textcolor2">Horde {m.apiKey()}</span>
            <TextInput hideText={appSettings.hideApiKey} marginBottom={false} size="sm" bind:value={appSettings.hordeConfig.apiKey} />
            <ChatFormatSettings />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Kobold" {...sectionProps('kobold')} onclick={() => toggleProvider('kobold', Boolean(providerInUse.kobold))}>
            <span class="text-xs text-textcolor2">Kobold URL</span>
            <TextInput marginBottom={false} size="sm" bind:value={activePreset.koboldURL} />
            <ChatFormatSettings />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="TextGen WebUI" {...sectionProps('textgen')} onclick={() => toggleProvider('textgen', Boolean(providerInUse.textgen))}>
            <span class="text-xs text-textcolor2">Blocking {m.providerURL()}</span>
            <TextInput marginBottom={false} size="sm" bind:value={activePreset.textgenWebUIBlockingURL} placeholder="https://..." />
            <span class="text-draculared text-xs">You must use textgen webui with --public-api</span>

            <span class="text-xs text-textcolor2 mt-1">Stream {m.providerURL()}</span>
            <TextInput marginBottom={false} size="sm" bind:value={activePreset.textgenWebUIStreamURL} placeholder="wss://..." />
            {#if !isTauri}
                <span class="text-draculared text-xs">You are using web version. You must use ngrok or tunnels for local WebUI.</span>
            {/if}
            <span class="text-draculared text-xs">Warning: For Ooba version over 1.7, use "Ooba" as model, and use url like http://127.0.0.1:5000/v1/chat/completions</span>
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Ooba" {...sectionProps('ooba')} onclick={() => toggleProvider('ooba', Boolean(providerInUse.ooba))}>
            <span class="text-xs text-textcolor2">Ooba {m.providerURL()}</span>
            <TextInput marginBottom={false} size="sm" bind:value={activePreset.textgenWebUIBlockingURL} placeholder="https://..." />
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title={m.plugin()} {...sectionProps('plugin')} onclick={() => toggleProvider('plugin', Boolean(providerInUse.plugin))}>
            <SelectInput bind:value={activePreset.currentPluginProvider}>
                <OptionInput value="">None</OptionInput>
                {#each $customProviderStore as plugin (plugin)}
                    <OptionInput value={plugin}>{plugin}</OptionInput>
                {/each}
            </SelectInput>
        </BotSettingsProviderSection>

        <BotSettingsProviderSection title="Echo Model" {...sectionProps('echo')} onclick={() => toggleProvider('echo', Boolean(providerInUse.echo))}>
            <span class="text-xs text-textcolor2">Echo Message</span>
            <TextAreaInput bind:value={appSettings.echoMessage} placeholder={echoPlaceholder} />
            <span class="text-xs text-textcolor2 mt-1">Echo Delay (Seconds)</span>
            <NumberInput marginBottom={false} size="sm" bind:value={appSettings.echoDelay} min={0} />
        </BotSettingsProviderSection>

        {#each oaiCompRegistryProviders as regProv (regProv.id)}
            {@const keyId = regProv.keyIdentifier ?? regProv.id}
            {@const provKey = registryProviderKey(keyId)}
            <BotSettingsProviderSection
                title={regProv.providerGroup}
                {...sectionProps(provKey)}
                onclick={() => toggleProvider(provKey, Boolean(providerInUse[provKey]))}
            >
                <span class="text-xs text-textcolor2">{regProv.providerGroup} {m.apiKey()}</span>
                <TextInput
                    hideText={appSettings.hideApiKey}
                    marginBottom={false}
                    size="sm"
                    placeholder="API Key..."
                    value={getOaiCompApiKey(keyId)}
                    oninput={(e) => setOaiCompApiKey(keyId, e.currentTarget.value)}
                />
            </BotSettingsProviderSection>
        {/each}
    </div>
</div>
