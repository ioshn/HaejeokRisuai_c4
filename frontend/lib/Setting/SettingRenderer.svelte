<script lang="ts">
    import type { SettingItem, SettingContext, SettingsState, SettingKey } from 'src/ts/setting/types';
    import type { LLMModel } from 'src/ts/model/types';
    import type { PresetFields } from "@risuai/protocol/domain/preset.ts";
    import { createPresetSettings, PRESET_SETTING_KEYS } from "@risuai/protocol/domain/presetSchema.ts";
    import { parseKnownSettingKeys } from "@risuai/drivers/common/settingKeys";
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import { isPresetStoreSettingKey } from "src/ts/storage/sql/sqlDeferredSettings";
    import { getModelInfo } from 'src/ts/model/modellist';
    import { settingRegistry } from 'src/ts/setting/settingRegistry';
    import { checkCondition } from 'src/ts/setting/utils';
    import { SETTING_CONTEXT_KEYS } from "src/ts/setting/searchIndex";

    interface Props {
        items: SettingItem[];
        /** Optional modelInfo, derived automatically if not provided */
        modelInfo?: LLMModel;
        /** Optional subModelInfo, derived automatically if not provided */
        subModelInfo?: LLMModel;
    }

    let { items, modelInfo, subModelInfo }: Props = $props();

    /**
     * Collects the root setting keys actually required by `items` (bindings, nested
     * accordions, and shared condition keys), excluding preset-owned keys.
     * `items`에서 실제로 필요한 루트 설정 키(바인딩, 중첩 아코디언, 공용 조건 키)를
     * 수집하며 프리셋 소유 키는 제외함.
     *
     * @param list - Setting items rendered by this view. 이 뷰가 렌더링하는 설정 항목 목록.
     * @returns Deduplicated root setting keys to fetch and track. 조회 및 추적할 중복 제거된 루트 설정 키 목록.
     */
    function collectRequiredSettingKeys(list: readonly SettingItem[]): SettingKey[] {
        const rawKeys = new Set<string>(SETTING_CONTEXT_KEYS);
        const walk = (entries: readonly SettingItem[]) => {
            for (const item of entries) {
                if (item.bindKey && !isPresetStoreSettingKey(item.bindKey)) {
                    rawKeys.add(item.bindKey);
                }
                if (item.bindPath) {
                    const root = item.bindPath.split(".")[0];
                    if (root && !isPresetStoreSettingKey(root)) {
                        rawKeys.add(root);
                    }
                }
                if (item.options?.children) {
                    walk(item.options.children);
                }
            }
        };
        walk(list);
        return parseKnownSettingKeys([...rawKeys]);
    }

    let requiredSettingKeys = $derived(collectRequiredSettingKeys(items));

    const settingsQuery = createSqlQuery<Partial<SettingsState>>({
        query: async () => {
            const keys = requiredSettingKeys;
            trackSettingKeys(keys);
            if (keys.length === 0) return {};
            const sql = await getSqlStorage();
            return sql.setting.getMany(keys);
        },
    });
    const ALL_PRESET_READ_KEYS: [keyof PresetFields, ...(keyof PresetFields)[]] = [
        "id",
        "position",
        "name",
        "image",
        ...PRESET_SETTING_KEYS,
    ];
    const presetQuery = createSqlQuery({
        domains: ["preset"],
        query: async () => {
            const sql = await getSqlStorage();
            const active = await sql.preset.active.get();
            let targetId: string | null = active?.id ?? null;
            if (!targetId) {
                const first = await sql.preset.list({ offset: 0, limit: 1 });
                targetId = first[0]?.id ?? null;
            }
            if (!targetId) {
                return {
                    id: null,
                    name: "",
                    image: "",
                    settings: createPresetSettings(),
                };
            }
            const raw = await sql.preset.read(targetId, ...ALL_PRESET_READ_KEYS);
            return {
                id: targetId,
                name: raw.name,
                image: raw.image ?? "",
                settings: createPresetSettings(raw),
            };
        },
    });

    // `dbState` is hydrated directly from the focused `settingsQuery` and replaced
    // wholesale when tracked setting keys update in SQL storage.
    // `dbState`는 필요한 키만 읽는 `settingsQuery`로 채워지며 SQL 저장소 변경 시 전체 교체됨.
    let dbState = $state.raw<Partial<SettingsState>>({});
    let lastSettingsSnapshot = "";

    $effect(() => {
        const incoming = settingsQuery.data;
        if (!incoming) return;
        const serialized = JSON.stringify(incoming);
        if (serialized === lastSettingsSnapshot) return;
        const plainIncoming = $state.snapshot(incoming);
        dbState = structuredClone(plainIncoming);
        lastSettingsSnapshot = serialized;
    });

    let presetState = $state.raw<PresetFields>({
        ...createPresetSettings(),
        id: "",
        position: 0,
        name: "",
    });
    let lastPresetSnapshot = "";

    $effect(() => {
        const data = presetQuery.data;
        if (!data) return;
        const next: PresetFields = {
            ...data.settings,
            id: data.id ?? "",
            position: 0,
            name: data.name,
        };
        const serialized = JSON.stringify(next);
        if (serialized === lastPresetSnapshot) return;
        const plainNext = $state.snapshot(next);
        presetState = structuredClone(plainNext);
        lastPresetSnapshot = serialized;
    });

    // Derive modelInfo if not provided
    let effectiveModelInfo = $derived(modelInfo ?? getModelInfo(presetState.aiModel));
    let effectiveSubModelInfo = $derived(subModelInfo ?? getModelInfo(presetState.subModel));

    // Build context for condition checks
    let ctx: SettingContext = $derived({
        db: dbState,
        preset: presetState,
        modelInfo: effectiveModelInfo,
        subModelInfo: effectiveSubModelInfo,
    });

    // Gate rendering until both SQL queries have resolved their first snapshot
    // so controls never mount against empty `{}` state and write default
    // values (`false`, `0`, `""`, first select option) back to the database.
    // 두 SQL 쿼리가 최초 스냅샷을 불러온 뒤에만 컨트롤을 마운트해,
    // 빈 `{}` 상태에서 기본값(`false`, `0`, `""`, 첫 옵션)이 DB에 덮어쓰이는 것을 방지함.
    let hydrated = $derived(
        settingsQuery.data !== undefined && presetQuery.data !== undefined,
    );
</script>

{#if hydrated}
    {#each items as item (item.id)}
        {#if checkCondition(item, ctx)}
            {@const Component = settingRegistry[item.type]}
            {#if Component}
                <div class="contents" data-setting-id={item.id}>
                    <Component {item} {ctx} />
                </div>
            {:else}
                <div class="text-draculared text-xs mt-2">Unknown setting type: {item.type}</div>
            {/if}
        {/if}
    {/each}
{/if}
