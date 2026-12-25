<script lang="ts">
    import { SaveIcon, TrashIcon, XIcon } from "@lucide/svelte";
    import * as m from "src/paraglide/messages";
    import { alertConfirm, alertInput } from "src/ts/gui/alert";
    import { applyToggleValues, snapshotToggleValues } from "src/ts/chatBindings";
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import CheckInput from "../UI/GUI/CheckInput.svelte";

    interface Props {
        close?: () => void;
    }

    let { close = () => {} }: Props = $props();

    let showAll = $state(false);

    const settingsKeys = ["togglePresets"] as const;
    const settingsQuery = createSqlQuery({
        query: async () => {
            trackSettingKeys(settingsKeys);
            const sql = await getSqlStorage();
            return sql.setting.getMany(settingsKeys);
        },
    });
    const activePresetQuery = createSqlQuery({
        domains: ["preset"],
        query: async () => {
            const sql = await getSqlStorage();
            const active = await sql.preset.active.get();
            if (!active) return null;
            const fields = await active.get("name");
            return fields.name;
        },
    });

    const currentPromptName = $derived(activePresetQuery.data ?? undefined);
    const presets = $derived(settingsQuery.data?.togglePresets ?? []);
    const visible = $derived(
        presets
            .map((preset, index) => ({ preset, index }))
            .filter(
                ({ preset }) =>
                    showAll || preset.promptPresetName === currentPromptName,
            ),
    );

    async function saveNew() {
        const name = (await alertInput(m.togglePresetNameInput())).trim();
        if (!name) return;
        const sql = await getSqlStorage();
        const values = await snapshotToggleValues();
        await sql.setting.set("togglePresets", [
            ...presets,
            { name, values, promptPresetName: currentPromptName },
        ]);
    }

    async function overwrite(index: number) {
        if (!(await alertConfirm(m.togglePresetOverwriteConfirm()))) return;
        const sql = await getSqlStorage();
        const values = await snapshotToggleValues();
        await sql.setting.set(
            "togglePresets",
            presets.map((preset, i) =>
                i === index
                    ? { ...preset, values, promptPresetName: currentPromptName }
                    : preset,
            ),
        );
    }

    async function remove(index: number) {
        if (!(await alertConfirm(`${m.removeConfirm()}${presets[index].name}`))) {
            return;
        }
        const sql = await getSqlStorage();
        await sql.setting.set(
            "togglePresets",
            presets.filter((_, i) => i !== index),
        );
    }
</script>

<div class="absolute w-full h-full z-[920] bg-black/50 flex justify-center items-center">
    <div class="bg-darkbg p-4 rounded-md flex flex-col max-w-3xl w-96 max-h-full overflow-y-auto">
        <div class="flex items-center text-textcolor mb-2">
            <h2 class="mt-0 mb-0 font-bold">{m.togglePresetList()}</h2>
            <div class="grow flex justify-end">
                <button class="text-textcolor2 hover:text-green-500 cursor-pointer" onclick={close}>
                    <XIcon size={24} />
                </button>
            </div>
        </div>
        <CheckInput bind:check={showAll} name={m.togglePresetShowAll()} />
        {#if visible.length === 0}
            <p class="text-textcolor2 text-sm mt-2">{m.togglePresetEmpty()}</p>
        {/if}
        {#each visible as { preset, index } (index)}
            <div class="flex items-center gap-2 text-textcolor border-t border-darkborderc p-2">
                <button
                    class="grow min-w-0 text-left cursor-pointer hover:text-green-500"
                    onclick={() => {
                        void applyToggleValues(preset.values).then(() => close());
                    }}
                >
                    <div class="truncate">{preset.name}</div>
                    {#if showAll}
                        <div class="text-xs text-textcolor2 truncate">
                            {preset.promptPresetName ?? m.none()}
                        </div>
                    {/if}
                </button>
                <button
                    class="text-textcolor2 hover:text-green-500 cursor-pointer shrink-0"
                    onclick={() => void overwrite(index)}
                >
                    <SaveIcon size={18} />
                </button>
                <button
                    class="text-textcolor2 hover:text-draculared cursor-pointer shrink-0"
                    onclick={() => void remove(index)}
                >
                    <TrashIcon size={18} />
                </button>
            </div>
        {/each}
        <button
            class="mt-3 pt-2 border-t border-darkborderc text-sm text-textcolor2 hover:text-green-500 cursor-pointer text-left"
            onclick={() => void saveNew()}
        >
            + {m.togglePresetSaveNew()}
        </button>
    </div>
</div>
