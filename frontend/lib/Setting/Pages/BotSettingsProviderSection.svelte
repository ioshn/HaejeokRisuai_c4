<script lang="ts">
    import type { Snippet } from "svelte";
    import { ChevronDownIcon, ChevronUpIcon } from "@lucide/svelte";
    import * as m from "src/paraglide/messages";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";

    interface Props {
        title: string;
        open: boolean;
        inUse: boolean;
        onclick: () => void;
        sidebarHidden?: boolean;
        hasCredentials?: boolean;
        requiresCredentials?: boolean;
        onSidebarHiddenChange?: (hidden: boolean) => void;
        children?: Snippet;
    }

    let {
        title,
        open,
        inUse,
        onclick,
        sidebarHidden = false,
        hasCredentials = true,
        requiresCredentials = false,
        onSidebarHiddenChange,
        children,
    }: Props = $props();

    let missingCredentials = $derived(requiresCredentials && !hasCredentials);
    let effectiveHidden = $derived(missingCredentials || sidebarHidden);
</script>

<div class="rounded-xl border border-darkborderc overflow-hidden bg-darkbg/25 transition-all">
    <button
        type="button"
        class="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-darkbutton/40 transition-colors text-left cursor-pointer"
        {onclick}
    >
        <div class="flex items-center gap-2 min-w-0">
            <span class="font-bold text-sm text-textcolor truncate">{title}</span>
            {#if inUse}
                <span class="px-1.5 py-0.2 rounded text-[10px] font-bold bg-selected text-textcolor shrink-0">In Use</span>
            {/if}
            {#if effectiveHidden}
                <span class="px-1.5 py-0.2 rounded text-[10px] bg-darkbg/70 text-textcolor2 border border-darkborderc/60 shrink-0">
                    {missingCredentials ? m.sidebarProviderNoApiKey() : m.sidebarProviderHiddenBadge()}
                </span>
            {/if}
        </div>
        <span class="text-textcolor2 shrink-0">
            {#if open}<ChevronUpIcon size={16} />{:else}<ChevronDownIcon size={16} />{/if}
        </span>
    </button>
    {#if open}
        <div class="px-3.5 pb-3.5 pt-1 border-t border-darkborderc/40 flex flex-col gap-2">
            {@render children?.()}
            {#if onSidebarHiddenChange}
                <div class="pt-2 mt-1 border-t border-darkborderc/40 flex flex-col gap-1">
                    <div class:opacity-60={missingCredentials} class:pointer-events-none={missingCredentials}>
                        <CheckInput
                            check={effectiveHidden}
                            grayText={missingCredentials}
                            margin={false}
                            name={m.unregisterProviderFromSidebar()}
                            onChange={(checked) => {
                                if (!missingCredentials) {
                                    onSidebarHiddenChange(checked);
                                }
                            }}
                        />
                    </div>
                    {#if missingCredentials}
                        <span class="text-[11px] text-textcolor2">
                            {m.unregisterProviderFromSidebarNoKeyHint()}
                        </span>
                    {/if}
                </div>
            {/if}
        </div>
    {/if}
</div>
