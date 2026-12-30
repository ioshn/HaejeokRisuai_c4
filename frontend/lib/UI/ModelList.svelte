<script lang="ts">
  import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
  import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
  import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
  import { getHordeModels } from "src/ts/horde/getModels";
  import Accordion from "./Accordion.svelte";
  import * as m from "src/paraglide/messages";
  import CheckInput from "./GUI/CheckInput.svelte";
  import { getModelInfo, getModelList } from 'src/ts/model/modellist';
  import { modelFavoritesStore } from 'src/ts/model/modelFavorites.svelte';
  import {
    PROVIDER_VISIBILITY_PRESET_KEYS,
    PROVIDER_VISIBILITY_SETTING_KEYS,
    isProviderHiddenInSidebar,
    resolveProviderKeyForGroup,
    resolveProviderKeyForModel,
  } from 'src/ts/model/providerVisibility';
  import { ArrowLeft } from "@lucide/svelte";

  interface Props {
    value?: string;
    onChange?: (v: string) => void;
    onclick?: (event: MouseEvent & {
      currentTarget: EventTarget & HTMLDivElement;
    }) => void;
    blankable?: boolean;
    excludesPrefix?: string;
    noMargin?: boolean;
    noneText?: string;
    triggerClass?: string;
    filterSidebarProviders?: boolean;
  }

  let { 
    value = $bindable(), 
    onChange = () => {}, 
    onclick, 
    blankable, 
    excludesPrefix, 
    noMargin,
    noneText,
    triggerClass,
    filterSidebarProviders = false,
  }: Props = $props();

  let openOptions = $state(false);

  const settingsKeys = ["customModels", ...PROVIDER_VISIBILITY_SETTING_KEYS] as const;
  const settingsQuery = createSqlQuery({
    query: async () => {
      trackSettingKeys(settingsKeys);
      const sql = await getSqlStorage();
      return sql.setting.getMany(settingsKeys);
    },
  });
  const presetVisibilityQuery = createSqlQuery({
    domains: ["preset"],
    query: async () => {
      if (!filterSidebarProviders) return null;
      const sql = await getSqlStorage();
      const active = await sql.preset.active.get();
      const targetId =
        active?.id ??
        (await sql.preset.list({ offset: 0, limit: 1 })).at(0)?.id ??
        null;
      if (!targetId) return null;
      return sql.preset.read(targetId, ...PROVIDER_VISIBILITY_PRESET_KEYS);
    },
  });
  const visibilitySettings = $derived(settingsQuery.data ?? {});
  const visibilityPreset = $derived(presetVisibilityQuery.data ?? null);
  const customModels = $derived(settingsQuery.data?.customModels ?? []);

  function changeModel(name: string) {
    value = name;
    openOptions = false;
    onChange(name);
  }

  let showUnrec = $state(false);
  let rawProviders = $derived(getModelList({
    recommendedOnly: !showUnrec,
    groupedByProvider: true
  }));

  let providers = $derived.by(() => {
    if (!filterSidebarProviders) return rawProviders;
    return rawProviders.flatMap((group) => {
      if (group.providerName === "@as-is") {
        const visibleModels = group.models.filter((model) => {
          const key = resolveProviderKeyForModel(model);
          return !key || !isProviderHiddenInSidebar(key, visibilitySettings, visibilityPreset);
        });
        return visibleModels.length > 0
          ? [{ ...group, models: visibleModels }]
          : [];
      }
      const key = resolveProviderKeyForGroup(group.providerName, group.models);
      if (key && isProviderHiddenInSidebar(key, visibilitySettings, visibilityPreset)) {
        return [];
      }
      return [group];
    });
  });

  let showHorde = $derived(
    !filterSidebarProviders ||
      !isProviderHiddenInSidebar("horde", visibilitySettings, visibilityPreset),
  );

  let favoriteModels = $derived(
    modelFavoritesStore.favorites
      .filter((id) => !excludesPrefix || !id.startsWith(excludesPrefix))
      .map((id) => {
        const info = getModelInfo(id, { customModels });
        return {
          id,
          name: info.fullName || info.name || info.shortName || id,
        };
      }),
  );

  function providerGroupKey(provider: { providerName: string; models: Array<{ id: string }> }, index: number): string {
    if (provider.providerName === "@as-is") {
      return `@as-is:${provider.models[0]?.id ?? index}`;
    }
    return `${provider.providerName}:${index}`;
  }
</script>

{#if openOptions}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div 
    class="fixed top-0 w-full h-full left-0 bg-black/50 z-[920] flex justify-center items-center backdrop-blur-[2px]" 
    role="button" 
    tabindex="0" 
    onclick={() => { openOptions = false; }}
  >
    <div 
      class="w-96 max-w-full max-h-[85vh] overflow-y-auto overflow-x-hidden bg-bgcolor p-4 flex flex-col rounded-2xl border border-darkborderc shadow-2xl" 
      role="button" 
      tabindex="0" 
      onclick={(e) => {
        e.stopPropagation();
        onclick?.(e);
      }}
    >
      <div class="flex items-center gap-3 mb-4">
        <button 
          class="flex items-center justify-center p-2 rounded-lg hover:bg-selected transition-colors shrink-0 cursor-pointer"
          onclick={() => { openOptions = false; }}
          title="Back"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 class="font-bold text-xl flex-1">{m.model()}</h1>
      </div>
      <div class="border-t border-darkborderc mb-2"></div>

      {#each providers as provider, providerIndex (providerGroupKey(provider, providerIndex))}
        {#if provider.providerName === '@as-is'}
          {#each provider.models as model, modelIndex (`${model.id}:${modelIndex}`)}
            <button class="hover:bg-selected px-6 py-2 text-lg transition-colors cursor-pointer" onclick={() => { changeModel(model.id); }}>{model.name}</button>
          {/each}
        {:else}
          <Accordion name={provider.providerName}>
            {#each provider.models.filter(m => !excludesPrefix || !m.id.startsWith(excludesPrefix)) as model, modelIndex (`${model.id}:${modelIndex}`)}
              <button class="hover:bg-selected px-4 py-2 text-base text-left rounded-lg transition-colors cursor-pointer" onclick={() => { changeModel(model.id); }}>{model.name}</button>
            {/each}
          </Accordion>
        {/if}
      {/each}

      {#if showHorde}
        <Accordion name="Horde">
          {#await getHordeModels()}
            <button class="p-2 text-left text-textcolor2">Loading...</button>
          {:then models}
            <button onclick={() => { changeModel("horde:::auto"); }} class="p-2 hover:text-green-500 text-left cursor-pointer">
              Auto Model
              <br><span class="text-textcolor2 text-xs">Performance: Auto</span>
            </button>
            {#each models as model, modelIndex (`${model.name}:${modelIndex}`)}
              <button onclick={() => { changeModel("horde:::" + model.name); }} class="p-2 hover:text-green-500 text-left cursor-pointer">
                {model.name.trim()}
                <br><span class="text-textcolor2 text-xs">Performance: {model.performance.toFixed(1)}</span>
              </button>
            {/each}
          {/await}
        </Accordion>
      {/if}

      {#if customModels.length > 0}
        <Accordion name={m.customModels()}>
          {#each customModels as model, modelIndex (`${model.id}:${modelIndex}`)}
            <button class="hover:bg-selected px-4 py-2 text-base text-left rounded-lg transition-colors cursor-pointer" onclick={() => { changeModel(model.id); }}>{model.name || "Unnamed"}</button>
          {/each}
        </Accordion>
      {/if}

      <Accordion name={m.filterFavorites()}>
        {#if favoriteModels.length === 0}
          <span class="px-4 py-2 text-xs text-textcolor2">{m.noFavoriteModelsDesc()}</span>
        {:else}
          {#each favoriteModels as fav, favIndex (`${fav.id}:${favIndex}`)}
            <button class="hover:bg-selected px-4 py-2 text-base text-left rounded-lg transition-colors cursor-pointer" onclick={() => { changeModel(fav.id); }}>{fav.name}</button>
          {/each}
        {/if}
      </Accordion>

      {#if blankable}
        <button class="hover:bg-selected px-6 py-2 text-lg transition-colors cursor-pointer" onclick={() => { changeModel(''); }}>{noneText || m.none()}</button>
      {/if}

      <div class="text-textcolor2 text-xs mt-3 pt-2 border-t border-darkborderc">
        <CheckInput name={m.showUnrecommended()} grayText bind:check={showUnrec}/>
      </div>
    </div>
  </div>
{/if}

<button 
  type="button"
  onclick={() => { openOptions = true; }}
  class={triggerClass ?? `drop-shadow-lg p-2.5 flex justify-center items-center rounded-md bg-darkbutton border-darkborderc border text-textcolor hover:bg-selected transition-colors text-sm cursor-pointer ${noMargin ? '' : 'my-2'}`}
>
  <span class="truncate">{value ? getModelInfo(value, { customModels }).shortName || getModelInfo(value, { customModels }).fullName || value : (noneText || m.none())}</span>
</button>
