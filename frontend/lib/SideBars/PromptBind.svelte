<script lang="ts">
    import { ScrollTextIcon } from "@lucide/svelte";
    import * as m from "src/paraglide/messages";
    import {
        openPresetList,
        presetSelectCallback,
    } from "src/ts/core/stores.svelte";
    import { activeSelection } from "src/ts/storage/sql/activeSelection.svelte";
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import { activatePresetWithPolicy } from "src/ts/storage/presets/presetService";
    import { bindButtonClass, bindSetClass, bindUnsetClass } from "./bindButton";

    const chatQuery = createSqlQuery({
        domains: ["chat"],
        query: async () => {
            const chatId = activeSelection.chatId;
            if (!chatId) return null;
            const sql = await getSqlStorage();
            return sql.chat.read(chatId, "id", "bindedBotPreset");
        },
    });

    const presetsQuery = createSqlQuery({
        domains: ["preset"],
        query: async () => {
            const sql = await getSqlStorage();
            const total = await sql.preset.count();
            const list =
                total > 0
                    ? await sql.preset.list({ offset: 0, limit: total }, "name")
                    : [];
            const active = await sql.preset.active.get();
            return { list, activeId: active?.id ?? null };
        },
    });

    let boundPreset = $derived.by(() => {
        const id = chatQuery.data?.bindedBotPreset;
        if (!id) return null;
        return presetsQuery.data?.list.find((preset) => preset.id === id) ?? null;
    });

    let displayName = $derived(
        boundPreset?.name ??
            presetsQuery.data?.list.find(
                (preset) => preset.id === presetsQuery.data?.activeId,
            )?.name ??
            m.none(),
    );

    function openPicker() {
        presetSelectCallback.set((index) => {
            const chatId = activeSelection.chatId;
            if (!chatId) return;
            void (async () => {
                const sql = await getSqlStorage();
                if (index < 0) {
                    await sql.chat.update(chatId, { bindedBotPreset: "" });
                    return;
                }
                const list = presetsQuery.data?.list ?? [];
                const preset = list[index];
                if (!preset) return;
                await sql.chat.update(chatId, { bindedBotPreset: preset.id });
                await activatePresetWithPolicy(preset.id, sql);
            })();
        });
        openPresetList.set(true);
    }
</script>

<div class="text-[11px] text-textcolor2 mt-2 px-1 shrink-0">
    {m.promptBindingLabel()}
</div>
<button
    type="button"
    class={`${bindButtonClass} w-full justify-start ${boundPreset ? bindSetClass : bindUnsetClass}`}
    onclick={openPicker}
>
    <ScrollTextIcon size={16} />
    <span class="truncate">
        {boundPreset ? displayName : `${m.bindingInherit()} (${displayName})`}
    </span>
</button>
