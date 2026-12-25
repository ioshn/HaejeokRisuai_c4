<script lang="ts">
    import { onMount } from "svelte";
    import {
        ChevronLeftIcon,
        ChevronRightIcon,
        HistoryIcon,
        RefreshCwIcon,
        RotateCcwIcon,
        XIcon,
    } from "@lucide/svelte";
    import * as m from "src/paraglide/messages";
    import Button from "src/lib/UI/GUI/Button.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import { alertConfirm, alertError, alertNormal } from "src/ts/gui/alert";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import type { NodePostgresRevision } from "@risuai/protocol/databaseApi.ts";

    interface Props {
        close?: () => void;
    }

    let { close = () => {} }: Props = $props();

    const PAGE_SIZE = 20;

    let page = $state(0);
    let showAllActions = $state(false);
    let revisions = $state<NodePostgresRevision[]>([]);
    let hasMore = $state(false);
    let loading = $state(false);
    let restoringId = $state<number | null>(null);
    let error = $state("");
    let loadSeq = 0;

    async function loadPage(targetPage: number, allActions = showAllActions) {
        if (restoringId !== null) return;
        const seq = ++loadSeq;
        loading = true;
        error = "";
        try {
            const storage = await getSqlStorage();
            if (!storage.isEnabled()) {
                if (seq !== loadSeq) return;
                revisions = [];
                hasMore = false;
                return;
            }
        const rows = await storage.revision.list(
            PAGE_SIZE + 1,
            targetPage * PAGE_SIZE,
            !allActions,
        );
        if (seq !== loadSeq) return;
        const hasMoreRows = rows.length > PAGE_SIZE;
        const pageRows = hasMoreRows ? rows.slice(0, PAGE_SIZE) : rows;
        hasMore = hasMoreRows;
        revisions = pageRows;
        page = targetPage;
        } catch (err) {
            if (seq !== loadSeq) return;
            error = err instanceof Error ? err.message : String(err);
        } finally {
            if (seq === loadSeq) {
                loading = false;
            }
        }
    }

    onMount(() => {
        void loadPage(0);
    });

    function formatTimestamp(iso: string): string {
        try {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return iso;
            return d.toLocaleString();
        } catch {
            return iso;
        }
    }

    async function handleRestore(rev: NodePostgresRevision) {
        if (restoringId !== null) return;
        const confirmed = await alertConfirm(
            `#${rev.id} (${formatTimestamp(rev.created_at)} · ${rev.action})\n${m.backupLoadConfirm()}`,
        );
        if (!confirmed) return;
        if (!(await alertConfirm(m.backupLoadConfirm2()))) return;

        restoringId = rev.id;
        try {
            const storage = await getSqlStorage();
            await storage.revision.restore(rev.id);
            alertNormal(m.postgresRestoreSuccess());
            close();
            setTimeout(() => location.reload(), 300);
        } catch (err) {
            void alertError(err);
            restoringId = null;
        }
    }
</script>

<div
    class="fixed inset-0 z-[920] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5"
    onclick={() => {
        if (restoringId === null) close();
    }}
    role="presentation"
>
    <div
        class="flex w-full max-w-lg max-h-[85vh] flex-col overflow-hidden rounded-2xl border border-darkborderc bg-darkbg text-textcolor shadow-2xl"
        onclick={(e) => e.stopPropagation()}
        role="presentation"
    >
        <div class="flex items-center justify-between gap-2 border-b border-darkborderc px-4 py-3 shrink-0">
            <div class="flex items-center gap-2 min-w-0">
                <HistoryIcon size={18} class="text-textcolor2 shrink-0" />
                <h2 class="text-base font-bold truncate m-0">
                    {m.loadInternalBackup()}
                </h2>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button
                    type="button"
                    class="p-1.5 rounded-lg text-textcolor2 hover:bg-darkbutton hover:text-textcolor transition-colors cursor-pointer disabled:opacity-40"
                    disabled={loading || restoringId !== null}
                    onclick={() => void loadPage(page)}
                    title={m.postgresDbExplorerRefresh()}
                >
                    <RefreshCwIcon size={16} class={loading ? "animate-spin" : ""} />
                </button>
                <button
                    type="button"
                    class="p-1.5 rounded-lg text-textcolor2 hover:bg-darkbutton hover:text-textcolor transition-colors cursor-pointer disabled:opacity-40"
                    disabled={restoringId !== null}
                    onclick={close}
                >
                    <XIcon size={18} />
                </button>
            </div>
        </div>

        <div class="flex items-center justify-between px-4 py-2 border-b border-darkborderc/60 bg-bgcolor/20 text-xs shrink-0">
            <span class="text-textcolor2">Page {page + 1}</span>
            <CheckInput
                check={showAllActions}
                name="설정 자동저장 포함"
                grayText
                onChange={(checked: boolean) => {
                    showAllActions = checked;
                    void loadPage(0, checked);
                }}
            />
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5">
            {#if error}
                <div class="rounded-lg border border-draculared/40 bg-draculared/10 p-3 text-xs text-draculared">
                    {error}
                </div>
            {:else if loading && revisions.length === 0}
                <div class="flex h-40 items-center justify-center gap-2 text-xs text-textcolor2">
                    <RefreshCwIcon size={16} class="animate-spin" />
                    <span>{m.postgresStatusLoading()}</span>
                </div>
            {:else if revisions.length === 0}
                <div class="py-12 text-center text-xs text-textcolor2">
                    {m.postgresHistoryEmpty()}
                </div>
            {:else}
                {#each revisions as rev, idx (rev.id)}
                    {@const isCurrentHead = page === 0 && idx === 0}
                    <button
                        type="button"
                        disabled={isCurrentHead || restoringId !== null}
                        onclick={() => void handleRestore(rev)}
                        class="w-full flex items-center justify-between gap-3 rounded-xl border border-darkborderc bg-bgcolor/40 hover:bg-selected/40 disabled:opacity-60 disabled:hover:bg-bgcolor/40 px-3 py-2.5 text-left transition-colors cursor-pointer disabled:cursor-default"
                    >
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-2 text-xs">
                                <span class="font-mono font-bold text-textcolor">
                                    #{rev.id}
                                </span>
                                <span class="rounded bg-darkbutton px-1.5 py-0.5 font-mono text-[11px] text-textcolor2 truncate">
                                    {rev.action}
                                </span>
                                {#if rev.change_count > 0}
                                    <span class="text-[11px] text-textcolor2 font-mono">
                                        ({rev.change_count})
                                    </span>
                                {/if}
                                {#if isCurrentHead}
                                    <span class="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                        HEAD
                                    </span>
                                {/if}
                            </div>
                            <div class="mt-0.5 text-xs text-textcolor2 truncate">
                                {formatTimestamp(rev.created_at)}
                            </div>
                        </div>
                        <div class="shrink-0 text-textcolor2">
                            {#if restoringId === rev.id}
                                <RefreshCwIcon size={16} class="animate-spin" />
                            {:else if !isCurrentHead}
                                <RotateCcwIcon size={16} />
                            {/if}
                        </div>
                    </button>
                {/each}
            {/if}
        </div>

        <div class="flex items-center justify-between gap-2 border-t border-darkborderc px-4 py-2.5 bg-bgcolor/30 shrink-0">
            <div class="flex items-center gap-1.5">
                <button
                    type="button"
                    class="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-darkborderc bg-darkbutton text-xs text-textcolor hover:bg-selected disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                    disabled={page === 0 || restoringId !== null}
                    onclick={() => void loadPage(Math.max(0, page - 1))}
                    aria-label="Newer revisions"
                    title="Newer 20"
                >
                    <ChevronLeftIcon size={15} />
                    <span>최신</span>
                </button>
                <span class="px-2 text-xs font-mono text-textcolor2">
                    {revisions.length > 0 ? `${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + revisions.length}` : "0"}
                </span>
                <button
                    type="button"
                    class="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-darkborderc bg-darkbutton text-xs text-textcolor hover:bg-selected disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                    disabled={!hasMore || restoringId !== null}
                    onclick={() => void loadPage(page + 1)}
                    aria-label="Older revisions"
                    title="Older 20"
                >
                    <span>이전</span>
                    <ChevronRightIcon size={15} />
                </button>
            </div>

            <Button
                size="sm"
                styled="outlined"
                disabled={restoringId !== null}
                onclick={close}
            >
                {m.cancel()}
            </Button>
        </div>
    </div>
</div>
