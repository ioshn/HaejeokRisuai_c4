<script lang="ts">
    import { ChevronDownIcon } from "@lucide/svelte";
    import * as m from "src/paraglide/messages";
    import { alertConfirm } from "src/ts/gui/alert";
    import { getModelInfo } from "src/ts/model/modellist";
    import { safeStructuredClone } from "src/ts/util/polyfill";
    import {
        CHAT_AUX_MODEL_TASKS,
        emptyChatModelBinding,
        isChatModelBindingActive,
    } from "src/ts/process/request/chatModelBinding";
    import type {
        ChatAuxModelTask,
        ChatModelBinding,
    } from "@risuai/protocol/domain/database.ts";
    import { activeSelection } from "src/ts/storage/sql/activeSelection.svelte";
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import {
        bindButtonClass,
        bindIconButtonClass,
        bindSetClass,
        bindUnsetClass,
    } from "./bindButton";
    import CheckInput from "../UI/GUI/CheckInput.svelte";
    import ModelList from "../UI/ModelList.svelte";

    let auxExpanded = $state(false);

    const chatQuery = createSqlQuery({
        domains: ["chat"],
        query: async () => {
            const chatId = activeSelection.chatId;
            if (!chatId) return null;
            const sql = await getSqlStorage();
            return sql.chat.read(chatId, "id", "modelBinding");
        },
    });

    const presetQuery = createSqlQuery({
        domains: ["preset"],
        query: async () => {
            const sql = await getSqlStorage();
            const active = await sql.preset.active.get();
            const targetId =
                active?.id ??
                (await sql.preset.list({ offset: 0, limit: 1 })).at(0)?.id ??
                null;
            if (!targetId) return null;
            return sql.preset.read(
                targetId,
                "aiModel",
                "subModel",
                "seperateModelsForAxModels",
            );
        },
    });

    const customModelsKeys = ["customModels"] as const;
    const customModelsQuery = createSqlQuery({
        query: async () => {
            trackSettingKeys(customModelsKeys);
            const sql = await getSqlStorage();
            return sql.setting.getMany(customModelsKeys);
        },
    });

    let currentChat = $derived(chatQuery.data);
    let activePreset = $derived(presetQuery.data);
    let customModels = $derived(customModelsQuery.data?.customModels ?? []);

    let hasBinding = $derived(
        isChatModelBindingActive(currentChat?.modelBinding),
    );
    let shown = $derived<ChatModelBinding>(
        hasBinding && currentChat?.modelBinding
            ? currentChat.modelBinding
            : emptyChatModelBinding(
                  activePreset?.seperateModelsForAxModels ?? false,
              ),
    );

    const modelName = (id: string | undefined) => {
        if (!id) return m.none();
        const info = getModelInfo(id, { customModels });
        return info.shortName || info.fullName || id;
    };
    const inherit = (id: string | undefined) =>
        `${m.bindingInherit()} (${modelName(id)})`;
    const slotClass = (value: string | undefined) =>
        `${bindButtonClass} w-full justify-start ${value ? bindSetClass : bindUnsetClass}`;

    let defaultMainLabel = $derived(inherit(activePreset?.aiModel));
    let defaultSubLabel = $derived(inherit(activePreset?.subModel));

    async function persistBinding(next: ChatModelBinding) {
        const chatId = activeSelection.chatId;
        if (!chatId) return;
        const sql = await getSqlStorage();
        await sql.chat.update(chatId, { modelBinding: next });
    }

    function cloneCurrent(): ChatModelBinding {
        const base =
            hasBinding && currentChat?.modelBinding
                ? currentChat.modelBinding
                : emptyChatModelBinding(
                      activePreset?.seperateModelsForAxModels ?? false,
                  );
        const cloned = safeStructuredClone($state.snapshot(base));
        cloned.aux ??= emptyChatModelBinding().aux;
        return cloned;
    }

    function setSlot(slot: "main" | "sub", value: string) {
        const next = cloneCurrent();
        next[slot] = value;
        void persistBinding(next);
    }

    function setAuxSlot(task: ChatAuxModelTask, value: string) {
        const next = cloneCurrent();
        next.aux[task] = value;
        void persistBinding(next);
    }

    function setSeparateAux(on: boolean) {
        const next = cloneCurrent();
        next.separateAux = on;
        void persistBinding(next);
    }

    function unbind() {
        void persistBinding(emptyChatModelBinding(false));
    }

    async function saveAsDefault() {
        if (!hasBinding || !currentChat?.modelBinding) return;
        if (!(await alertConfirm(m.modelBindingSetDefaultConfirm()))) return;
        const sql = await getSqlStorage();
        await sql.setting.set(
            "defaultModelBinding",
            safeStructuredClone($state.snapshot(currentChat.modelBinding)),
        );
    }

    const auxLabels: Record<ChatAuxModelTask, () => string> = {
        memory: () => m.axModelMemory(),
        translate: () => m.axModelTranslate(),
        emotion: () => m.axModelEmotion(),
        otherAx: () => m.axModelOther(),
    };
</script>

<div class="flex flex-col gap-1 mt-2 shrink-0">
    <div class="text-[11px] text-textcolor2 px-1">{m.modelBindingTitle()}</div>
    {#key currentChat?.id}
        <ModelList
            triggerClass={slotClass(shown.main)}
            filterSidebarProviders
            blankable
            value={shown.main}
            noneText={defaultMainLabel}
            onChange={(v) => setSlot("main", v)}
        />
        <div class="flex gap-1 items-stretch">
            <div class="flex-1 min-w-0">
                <ModelList
                    triggerClass={slotClass(shown.sub)}
                    filterSidebarProviders
                    blankable
                    value={shown.sub}
                    noneText={defaultSubLabel}
                    onChange={(v) => setSlot("sub", v)}
                />
            </div>
            <button
                type="button"
                class={bindIconButtonClass}
                title={m.seperateModelsForAxModels()}
                onclick={() => {
                    auxExpanded = !auxExpanded;
                }}
            >
                <ChevronDownIcon
                    size={16}
                    class={`transition-transform${auxExpanded ? " rotate-180" : ""}`}
                />
            </button>
        </div>
        {#if auxExpanded}
            <div class="flex flex-col gap-1 mt-1 pl-2 border-l border-selected">
                <CheckInput
                    check={shown.separateAux}
                    name={m.seperateModelsForAxModels()}
                    onChange={(check) => setSeparateAux(check)}
                />
                {#if shown.separateAux}
                    {#each CHAT_AUX_MODEL_TASKS as task (task)}
                        <div class="text-[11px] text-textcolor2 px-1">
                            {auxLabels[task]()}
                        </div>
                        <ModelList
                            triggerClass={slotClass(shown.aux[task])}
                            filterSidebarProviders
                            blankable
                            value={shown.aux[task]}
                            noneText={m.submodel()}
                            onChange={(v) => setAuxSlot(task, v)}
                        />
                    {/each}
                {/if}
            </div>
        {/if}
    {/key}
    {#if hasBinding}
        <div class="flex gap-1">
            <button
                class="flex-1 text-xs text-textcolor2 hover:text-textcolor cursor-pointer py-1"
                onclick={() => {
                    void saveAsDefault();
                }}
            >
                {m.modelBindingSaveAsDefault()}
            </button>
            <button
                class="text-xs text-textcolor2 hover:text-draculared cursor-pointer py-1 px-1"
                onclick={unbind}
            >
                {m.modelBindingUnbind()}
            </button>
        </div>
    {/if}
</div>
