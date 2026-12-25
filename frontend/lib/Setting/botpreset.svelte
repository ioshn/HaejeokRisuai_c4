<script lang="ts">
    import { alertCardExport, alertConfirm, alertError, alertInput, alertSelect } from "../../ts/gui/alert";
    import * as m from "src/paraglide/messages";
    import { changeToPreset, copyPreset, downloadPreset, importPreset } from "../../ts/storage/presets/presetService";
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
    import { activeSelection } from "src/ts/storage/sql/activeSelection.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import { PRESET_SETTING_KEYS, createPresetSettings } from "@risuai/protocol/domain/presetSchema.ts";
    import type { botPreset, PromptPresetFolder } from "@risuai/protocol/domain/database.ts";
    import type { PresetFields, PresetUpdate } from "@risuai/protocol/domain/preset.ts";
    import type { BotPresetSummary, StoredBotPreset } from "@risuai/storage-core/sqlStorage";
    import {
        CopyIcon,
        Share2Icon,
        PencilIcon,
        HardDriveUploadIcon,
        PlusIcon,
        TrashIcon,
        XIcon,
        GitCompare,
        ChevronDownIcon,
        ChevronRightIcon,
        ChevronUpIcon,
        FolderIcon,
        FolderInputIcon,
        FolderPlusIcon,
    } from "@lucide/svelte";
    import { v4 } from "uuid";
    import { get } from "svelte/store";
    import { SvelteSet } from "svelte/reactivity";
    import { groupByFolder } from "src/ts/folders";
    import TextInput from "../UI/GUI/TextInput.svelte";
    import { prebuiltPresets } from "src/ts/process/templates/templates";
    import { ShowRealmFrameStore, presetSelectCallback } from "src/ts/core/stores.svelte";
    import PromptDiffModal from "../Others/PromptDiffModal.svelte";
    import { RISU_PRESET_DRAG_TYPE } from "src/ts/gui/dragTypes";
    import { safeStructuredClone } from "src/ts/util/polyfill";

    const ALL_PRESET_READ_KEYS: [keyof PresetFields, ...(keyof PresetFields)[]] = [
        "id",
        "position",
        "name",
        "image",
        ...PRESET_SETTING_KEYS,
    ];

    async function loadPresetRecord(id: string): Promise<StoredBotPreset> {
        const sql = await getSqlStorage();
        const raw = await sql.preset.read(id, ...ALL_PRESET_READ_KEYS);
        const parsed = createPresetSettings(raw);
        return {
            ...parsed,
            id: raw.id,
            name: raw.name,
            image: raw.image ?? "",
        };
    }

    async function savePresetRecord(
        preset: Partial<botPreset> & { id?: string; name?: string },
        position?: number,
    ): Promise<string> {
        const sql = await getSqlStorage();
        const normalized = createPresetSettings(preset);
        const patch: PresetUpdate = {
            ...normalized,
            name: preset.name ?? "New Preset",
            ...(preset.image !== undefined ? { image: preset.image } : {}),
        };
        if (preset.id) {
            await sql.preset.update(preset.id, patch);
            if (position !== undefined) {
                await sql.preset.move(preset.id, position);
            }
            return preset.id;
        }
        const created = await sql.preset.create(patch.name ?? "New Preset");
        await created.update(patch);
        if (position !== undefined) {
            await sql.preset.move(created.id, position);
        }
        return created.id;
    }

    const settingsKeys = [
        "showPromptComparison",
        "promptPresetFolders",
        "promptPresetFolderAssignments",
    ] as const;
    const settingsDefaults = {
        showPromptComparison: false,
        promptPresetFolders: [] as PromptPresetFolder[],
        promptPresetFolderAssignments: {} as Record<string, string>,
    };
    const settingsQuery = createSqlQuery({
        query: async () => {
            trackSettingKeys(settingsKeys);
            const sql = await getSqlStorage();
            return sql.setting.getMany(settingsKeys);
        },
    });
    const settings = $derived({
        ...settingsDefaults,
        ...(settingsQuery.data ?? {}),
    });
    const currentChatBindingQuery = createSqlQuery({
        domains: ["chat"],
        query: async () => {
            const chatId = activeSelection.chatId;
            if (!chatId) return null;
            const sql = await getSqlStorage();
            return sql.chat.read(chatId, "bindedBotPreset");
        },
    });
    const presetQuery = createSqlQuery({
        domains: ["preset"],
        query: async () => {
            const sql = await getSqlStorage();
            const total = await sql.preset.count();
            const summaries: BotPresetSummary[] = total > 0 ? (await sql.preset.list(
                { offset: 0, limit: total },
                "name",
                "image",
                "apiType",
                "aiModel",
            )).map((row) => ({
                id: row.id,
                position: row.position,
                name: row.name,
                image: row.image ?? "",
                apiType: row.apiType,
                aiModel: row.aiModel,
                hash: "",
            })) : [];
            const active = await sql.preset.active.get();
            return { summaries, activeId: active?.id ?? null };
        },
    });
    type PresetListSummary = BotPresetSummary;
    let presetMeta = $state<{ summaries: PresetListSummary[]; activeId: string | null }>({
        summaries: [],
        activeId: null,
    });
    $effect(() => {
        if (!presetQuery.data) return;
        presetMeta = {
            summaries: presetQuery.data.summaries.map((summary) => ({ ...summary })),
            activeId: presetQuery.data.activeId,
        };
    });

    let editMode = $state(false)
    let isDragging = $state(false)
    let dragOverIndex = $state(-1)

    interface Props {
        close?: () => void;
    }

    let { close = () => {} }: Props = $props();

    $effect(() => {
        return () => {
            presetSelectCallback.set(null);
        };
    });

    const bindingMode = $derived($presetSelectCallback !== null);
    const highlightId = $derived(
        bindingMode
            ? (currentChatBindingQuery.data?.bindedBotPreset ?? "")
            : presetMeta.activeId,
    );
    const activePresetName = $derived(
        presetMeta.summaries.find((preset) => preset.id === presetMeta.activeId)
            ?.name ?? m.none(),
    );

    function select(index: number) {
        const callback = get(presetSelectCallback);
        if (callback) {
            presetSelectCallback.set(null);
            callback(index);
        } else {
            void changeToPreset(index);
        }
        close();
    }

    let showDiffModal = $state(false)
    let selectedDiffPreset = $state<number | null>(null)
    let firstPresetId = $state<number | null>(null);
    let secondPresetId = $state<number | null>(null);

    const folders = $derived(settings.promptPresetFolders ?? []);
    const assignments = $derived(settings.promptPresetFolderAssignments ?? {});
    const groups = $derived(
        groupByFolder(
            presetMeta.summaries.map((preset) => assignments[preset.id]),
            folders,
        ),
    );

    let toggled = new SvelteSet<string>();

    function isOpen(key: string) {
        return key === "" ? !toggled.has(key) : toggled.has(key);
    }

    function toggleFolder(key: string) {
        if (toggled.has(key)) toggled.delete(key);
        else toggled.add(key);
    }

    async function setPresetFolder(presetId: string, folderId: string | undefined) {
        const next = { ...assignments };
        if (folderId) next[presetId] = folderId;
        else delete next[presetId];
        const sql = await getSqlStorage();
        await sql.setting.set("promptPresetFolderAssignments", next);
    }

    async function createFolder() {
        const name = (await alertInput(m.folderName())).trim();
        if (!name) return;
        const folder: PromptPresetFolder = { id: v4(), name };
        const sql = await getSqlStorage();
        await sql.setting.set("promptPresetFolders", [...folders, folder]);
        toggled.add(folder.id);
    }

    async function renameFolder(folder: PromptPresetFolder) {
        const name = (await alertInput(m.changeFolderName(), undefined, folder.name)).trim();
        if (!name) return;
        const sql = await getSqlStorage();
        await sql.setting.set(
            "promptPresetFolders",
            folders.map((item) => (item.id === folder.id ? { ...item, name } : item)),
        );
    }

    async function removeFolder(folder: PromptPresetFolder) {
        if (!(await alertConfirm(m.presetFolderRemoveConfirm()))) return;
        const sql = await getSqlStorage();
        await sql.setting.set(
            "promptPresetFolders",
            folders.filter((item) => item.id !== folder.id),
        );
        await sql.setting.set(
            "promptPresetFolderAssignments",
            Object.fromEntries(
                Object.entries(assignments).filter(([, folderId]) => folderId !== folder.id),
            ),
        );
    }

    async function moveFolder(index: number, delta: number) {
        const target = index + delta;
        if (target < 0 || target >= folders.length) return;
        const next = [...folders];
        const [moved] = next.splice(index, 1);
        next.splice(target, 0, moved);
        const sql = await getSqlStorage();
        await sql.setting.set("promptPresetFolders", next);
    }

    async function chooseFolder(presetId: string) {
        const sel = parseInt(
            await alertSelect([
                m.folderUncategorized(),
                ...folders.map((folder) => folder.name),
                m.cancel(),
            ]),
        );
        if (Number.isNaN(sel) || sel > folders.length) return;
        await setPresetFolder(presetId, sel === 0 ? undefined : folders[sel - 1].id);
    }

    async function movePreset(fromIndex: number, toIndex: number) {
        if (fromIndex === toIndex) return;
        if (fromIndex < 0 || toIndex < 0 || fromIndex >= presetMeta.summaries.length || toIndex > presetMeta.summaries.length) return;

        let botPresets = [...presetMeta.summaries];
        const movedItem = botPresets.splice(fromIndex, 1)[0];

        const adjustedToIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;
        botPresets.splice(adjustedToIndex, 0, movedItem);

        const sql = await getSqlStorage();
        const orderedIds = botPresets.map((preset) => preset.id);
        for (let i = 0; i < orderedIds.length; i += 1) {
            await sql.preset.move(orderedIds[i], i);
        }
    }

    function isPresetDrag(e: DragEvent) {
        return e.dataTransfer?.types.includes(RISU_PRESET_DRAG_TYPE) ?? false;
    }

    function markPresetDrag(e: DragEvent, index: number) {
        const dataTransfer = e.dataTransfer;
        if (!dataTransfer) return;
        dataTransfer.effectAllowed = 'move';
        dataTransfer.setData('text/plain', 'preset');
        dataTransfer.setData(RISU_PRESET_DRAG_TYPE, index.toString());
    }

    function handlePresetDrop(
        targetIndex: number,
        e: DragEvent,
        folderId: string | undefined | false = false,
    ) {
        if (!isPresetDrag(e)) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const sourceIndex = parseInt(e.dataTransfer?.getData(RISU_PRESET_DRAG_TYPE) || '0');
        const source = presetMeta.summaries[sourceIndex];
        if (source && folderId !== false) void setPresetFolder(source.id, folderId);
        if (targetIndex >= 0) void movePreset(sourceIndex, targetIndex);
    }


    async function handleDiffMode(id: number) {
        await loadPresetRecord(presetMeta.summaries[id].id)
        if (selectedDiffPreset === id) {
            selectedDiffPreset = null
            firstPresetId = null
            secondPresetId = null
            return
        }
        
        selectedDiffPreset = id

        if (firstPresetId === null) {
            firstPresetId = id
            secondPresetId = null
            return
        }

        secondPresetId = id
        await loadPresetRecord(presetMeta.summaries[firstPresetId].id)
        selectedDiffPreset = null
        showDiffModal = true
    }

    function closeDiff() {
        showDiffModal = false;
        firstPresetId = null;
        secondPresetId = null;
        selectedDiffPreset = null;
    }

</script>

<div class="absolute w-full h-full z-[920] bg-black/50 flex justify-center items-center">
    <div class="bg-darkbg p-4 break-any rounded-md flex flex-col max-w-3xl w-124 max-h-full overflow-y-auto">
        <div class="flex items-center text-textcolor mb-4">
            <h2 class="mt-0 mb-0">{m.presets()}</h2>
            <div class="grow flex justify-end">
                <button class="text-textcolor2 hover:text-green-500 mr-2 cursor-pointer items-center" onclick={close}>
                    <XIcon size={24}/>
                </button>
            </div>
        </div>
        {#if bindingMode}
            <button
                onclick={() => select(-1)}
                class="flex items-center text-textcolor border-t-1 border-solid border-0 border-darkborderc p-2 mb-1 cursor-pointer"
                class:bg-selected={!highlightId}
            >
                <span class="font-medium">{m.bindingInherit()}</span>
                <span class="opacity-75 ml-1">({activePresetName})</span>
            </button>
        {/if}
        {#each groups as group, groupIndex (group.folder?.id ?? '')}
        {@const folderKey = group.folder?.id ?? ''}
        {#if folders.length > 0}
            <div
                class="flex items-center gap-2 w-full rounded-md px-2 py-2 mt-1 text-textcolor cursor-pointer hover:bg-selected/30 select-none"
                role="button"
                tabindex="0"
                onclick={() => toggleFolder(folderKey)}
                onkeydown={(e) => { if (e.key === 'Enter') toggleFolder(folderKey); }}
                ondragover={(e) => {
                    if (!isPresetDrag(e)) return;
                    e.preventDefault();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                }}
                ondrop={(e) => handlePresetDrop(-1, e, group.folder?.id)}
            >
                {#if isOpen(folderKey)}<ChevronDownIcon size={16} class="shrink-0 text-textcolor2"/>{:else}<ChevronRightIcon size={16} class="shrink-0 text-textcolor2"/>{/if}
                <FolderIcon size={16} class="shrink-0 text-textcolor2"/>
                <span class="grow min-w-0 text-left truncate" class:text-textcolor2={!group.folder}>{group.folder?.name ?? m.folderUncategorized()}</span>
                <span class="text-xs text-textcolor2">{group.indexes.length}</span>
                {#if group.folder}
                    {@const folder = group.folder}
                    <button class="text-textcolor2 hover:text-green-500 cursor-pointer" onclick={(e) => { e.stopPropagation(); void moveFolder(groupIndex - 1, -1); }}>
                        <ChevronUpIcon size={18}/>
                    </button>
                    <button class="text-textcolor2 hover:text-green-500 cursor-pointer" onclick={(e) => { e.stopPropagation(); void moveFolder(groupIndex - 1, 1); }}>
                        <ChevronDownIcon size={18}/>
                    </button>
                    <button class="text-textcolor2 hover:text-green-500 cursor-pointer" onclick={(e) => { e.stopPropagation(); void renameFolder(folder); }}>
                        <PencilIcon size={16}/>
                    </button>
                    <button class="text-textcolor2 hover:text-green-500 cursor-pointer" onclick={(e) => { e.stopPropagation(); void removeFolder(folder); }}>
                        <TrashIcon size={16}/>
                    </button>
                {/if}
            </div>
        {/if}
        {#each isOpen(folderKey) ? group.indexes : [] as i (presetMeta.summaries[i].id)}
            {@const preset = presetMeta.summaries[i]}
            <div class="w-full transition-all duration-200"
                class:h-0.5={!isDragging || dragOverIndex !== i}
                class:h-1={isDragging && dragOverIndex === i}
                class:bg-blue-500={isDragging && dragOverIndex === i}
                class:shadow-lg={isDragging && dragOverIndex === i}
                class:hover:bg-gray-600={!isDragging}
                role="listitem"
                ondragover={(e) => {
                    if (!isPresetDrag(e)) {
                        return
                    }
                    e.preventDefault()
                    e.stopPropagation()
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                    dragOverIndex = i
                }}
                ondragleave={() => {
                    dragOverIndex = -1
                }}
                ondrop={(e) => {
                    handlePresetDrop(i, e, group.folder?.id)
                    dragOverIndex = -1
                }}>
            </div>
            
            <button onclick={() => {
                if(!editMode){
                    select(i)
                }
            }} 
            class="flex items-center text-textcolor border-t-1 border-solid border-0 border-darkborderc p-2 cursor-pointer" 
            class:pl-7={folders.length > 0}
            class:bg-selected={preset.id === highlightId}
            class:draggable-preset={!editMode}
            draggable={!editMode ? "true" : "false"}
            ondragstart={(e) => {
                if (editMode) {
                    e.preventDefault()
                    return
                }
                isDragging = true
                markPresetDrag(e, i)

                const dragElement = document.createElement('div')
                dragElement.textContent = preset.name || 'Unnamed Preset'
                dragElement.className = 'absolute -top-96 -left-96 px-4 py-2 bg-darkbg text-textcolor2 rounded-sm text-sm whitespace-nowrap shadow-lg pointer-events-none z-50'
                document.body.appendChild(dragElement)
                e.dataTransfer?.setDragImage(dragElement, 10, 10)

                setTimeout(() => {
                    document.body.removeChild(dragElement)
                }, 0)
            }}
            ondragend={() => {
                isDragging = false
                dragOverIndex = -1
            }}
            ondragover={(e) => {
                if (!isPresetDrag(e)) {
                    return
                }
                e.preventDefault()
                e.stopPropagation()
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                const rect = e.currentTarget.getBoundingClientRect()
                const mouseY = e.clientY
                const elementCenter = rect.top + rect.height / 2

                if (mouseY < elementCenter) {
                    dragOverIndex = i
                } else {
                    dragOverIndex = i + 1
                }
            }}
            ondrop={(e) => {
                handlePresetDrop(dragOverIndex, e, group.folder?.id)
                dragOverIndex = -1
            }}>
                {#if editMode}
                    <TextInput bind:value={preset.name} placeholder="string" padding={false} onchange={async () => {
                        const full = await loadPresetRecord(preset.id); full.name = preset.name; await savePresetRecord(full)
                    }}/>
                {:else}
                    {#if i < 9}
                        <span class="w-2 text-center mr-2 text-textcolor2">{i + 1}</span>
                    {/if}
                    {#if preset.image}
                        <img src={preset.image} alt="icon" class="mr-2 min-w-6 min-h-6 w-6 h-6 rounded-md" decoding="async"/>

                    {/if}
                    <span>{preset.name}</span>
                {/if}
                <div class="grow flex justify-end">
                    {#if settings.showPromptComparison}
                        <div class="{selectedDiffPreset === i ? 'text-green-500' : 'text-textcolor2 hover:text-green-500'} cursor-pointer mr-2" role="button" tabindex="0" onclick={(e) => {
                            e.stopPropagation()
                            void handleDiffMode(i)
                        }} onkeydown={(e) => {
                            if(e.key === 'Enter' && e.currentTarget instanceof HTMLElement){
                                e.currentTarget.click()
                            }
                        }}>
                            <GitCompare size={18}/>
                        </div>
                    {/if}
                    {#if folders.length > 0}
                        <div
                            class="text-textcolor2 hover:text-green-500 cursor-pointer mr-2"
                            title={m.moveToFolder()}
                            role="button"
                            tabindex="0"
                            onclick={(e) => {
                                e.stopPropagation();
                                void chooseFolder(preset.id);
                            }}
                            onkeydown={(e) => {
                                if (e.key === 'Enter' && e.currentTarget instanceof HTMLElement) {
                                    e.currentTarget.click();
                                }
                            }}
                        >
                            <FolderInputIcon size={18}/>
                        </div>
                    {/if}
                    <div class="text-textcolor2 hover:text-green-500 cursor-pointer mr-2" role="button" tabindex="0" onclick={(e) => {
                        e.stopPropagation()
                        void copyPreset(i)
                    }} onkeydown={(e) => {
                        if(e.key === 'Enter' && e.currentTarget instanceof HTMLElement){
                            e.currentTarget.click()
                        }
                    }}>
                        <CopyIcon size={18}/>
                    </div>
                    <div class="text-textcolor2 hover:text-green-500 cursor-pointer mr-2" role="button" tabindex="0" onclick={async (e) => {
                        e.stopPropagation()
                        const data = await alertCardExport('preset')
                        console.log(data.type)
                        if(data.type === ''){
                            void downloadPreset(i, 'risupreset')
                        }
                        if(data.type === 'realm'){
                            $ShowRealmFrameStore = `preset:${i}`
                        }
                    }} onkeydown={(e) => {
                        if(e.key === 'Enter' && e.currentTarget instanceof HTMLElement){
                            e.currentTarget.click()
                        }
                    }}>

                        <Share2Icon size={18} />
                    </div>
                    <div class="text-textcolor2 hover:text-green-500 cursor-pointer" role="button" tabindex="0" onclick={async (e) => {
                        e.stopPropagation()
                        if(presetMeta.summaries.length === 1){
                            void alertError(m.errors_onlyOneChat())
                            return
                        }
                        const d = await alertConfirm(`${m.removeConfirm()}${preset.name}`)
                        if(d){
                            const sql = await getSqlStorage();
                            await sql.preset.delete(preset.id)
                        }
                    }} onkeydown={(e) => {
                        if(e.key === 'Enter' && e.currentTarget instanceof HTMLElement){
                            e.currentTarget.click()
                        }
                    }}>
                        <TrashIcon size={18}/>
                    </div>
                </div>
            </button>
        {/each}
        {/each}

        <div class="w-full transition-all duration-200"
            class:h-0.5={!isDragging || dragOverIndex !== presetMeta.summaries.length}
            class:h-1={isDragging && dragOverIndex === presetMeta.summaries.length}
            class:bg-blue-500={isDragging && dragOverIndex === presetMeta.summaries.length}
            class:shadow-lg={isDragging && dragOverIndex === presetMeta.summaries.length}
            class:hover:bg-gray-600={!isDragging}
            role="listitem"
            ondragover={(e) => {
                if (!isPresetDrag(e)) {
                    return
                }
                e.preventDefault()
                e.stopPropagation()
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
                dragOverIndex = presetMeta.summaries.length
            }}
            ondragleave={() => {
                dragOverIndex = -1
            }}
            ondrop={(e) => {
                handlePresetDrop(presetMeta.summaries.length, e)
                dragOverIndex = -1
            }}>
        </div>
        
        <div class="flex mt-2 items-center">
            <button class="text-textcolor2 hover:text-green-500 cursor-pointer mr-1" onclick={async () => {
                let newPreset = safeStructuredClone(prebuiltPresets.OAI2)
                newPreset.name = `New Preset`
                await savePresetRecord(newPreset, presetMeta.summaries.length)
            }}>
                <PlusIcon/>
            </button>
            <button class="text-textcolor2 hover:text-green-500 mr-2 cursor-pointer" onclick={() => {
                void importPreset()
            }}>
                <HardDriveUploadIcon size={18}/>
            </button>
            <button class="text-textcolor2 hover:text-green-500 cursor-pointer mr-2" title={m.createFolder()} onclick={() => {
                void createFolder()
            }}>
                <FolderPlusIcon size={18}/>
            </button>
            <button class="text-textcolor2 hover:text-green-500 cursor-pointer" onclick={() => {
                editMode = !editMode
            }}>
                <PencilIcon size={18}/>
            </button>
        </div>
        <span class="text-textcolor2 text-sm">{m.quickPreset()}</span>
    </div>
</div>

{#if showDiffModal && firstPresetId !== null && secondPresetId !== null}
  <PromptDiffModal
    firstPresetId={firstPresetId}
    secondPresetId={secondPresetId}
    onClose={closeDiff}
  />
{/if}

<style>
    .break-any{
        word-break: normal;
        overflow-wrap: anywhere;
    }

    /* Drag and drop styles */
    .draggable-preset:hover {
        cursor: grab;
    }

    .draggable-preset:active {
        cursor: grabbing;
    }

    .h-0\.5 {
        min-height: 2px;
        height: 2px;
    }

    .h-1 {
        min-height: 4px;
        height: 4px;
    }
</style>
