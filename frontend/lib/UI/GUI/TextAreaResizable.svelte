<script lang="ts">
    import { onMount, tick } from 'svelte';
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { trackSettingKeys } from "src/ts/storage/sql/storageEvents.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import { longpress } from 'src/ts/gui/longtouch';

    const settingsKeys = ["zoomsize", "lineHeight"] as const;
    const settingsDefaults = { zoomsize: 100, lineHeight: 1.25 };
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

    let textarea = $state<HTMLTextAreaElement>();
    interface Props {
        value?: string;
        handleLongPress?: (event: MouseEvent) => void;
    }

    let { value = $bindable(''), handleLongPress = () => {} }: Props = $props();

    /**
     * Finds the closest vertically scrollable ancestor so resizing does not shift viewport scroll.
     * 높이 재계산 중 뷰포트 스크롤이 튀지 않도록 가장 가까운 세로 스크롤 컨테이너를 찾음.
     */
    function findScrollContainer(element: HTMLElement): HTMLElement | null {
        let current = element.parentElement;
        while (current) {
            const overflowY = getComputedStyle(current).overflowY;
            if (overflowY === "auto" || overflowY === "scroll") {
                return current;
            }
            current = current.parentElement;
        }
        return null;
    }

    /**
     * Recalculates textarea height to fit its full content while preserving outer scroll position.
     * 외부 스크롤 위치를 유지하면서 전체 내용에 맞게 텍스트영역 높이를 재계산함.
     */
    function resize() {
        if (!textarea) return;
        const scrollContainer = findScrollContainer(textarea);
        const savedScrollTop = scrollContainer?.scrollTop;
        const savedWindowScrollY = window.scrollY;

        textarea.style.height = "0px";
        const targetHeight = `calc(${textarea.scrollHeight}px + 1rem)`;
        textarea.style.height = targetHeight;

        if (scrollContainer && savedScrollTop !== undefined) {
            scrollContainer.scrollTop = savedScrollTop;
        } else if (window.scrollY !== savedWindowScrollY) {
            window.scrollTo(window.scrollX, savedWindowScrollY);
        }
    }

    function handleInput() {
        resize();
    }

    $effect(() => {
        void value;
        void settings.zoomsize;
        void settings.lineHeight;
        if (!textarea) return;
        void tick().then(() => {
            resize();
        });
    });

    onMount(() => {
        resize();
        const rafId = requestAnimationFrame(() => resize());
        let observer: ResizeObserver | null = null;
        if (textarea && typeof ResizeObserver !== "undefined") {
            let lastWidth = textarea.clientWidth;
            observer = new ResizeObserver(() => {
                if (!textarea) return;
                if (textarea.clientWidth !== lastWidth) {
                    lastWidth = textarea.clientWidth;
                    resize();
                }
            });
            observer.observe(textarea);
        }
        return () => {
            cancelAnimationFrame(rafId);
            observer?.disconnect();
        };
    });
</script>
  
<textarea
    bind:this={textarea}
    oninput={handleInput}
    use:longpress={handleLongPress}
    bind:value={value}
    class="rounded-md p-2 text-textcolor bg-transparent resize-none overflow-y-hidden border border-darkborderc w-full message-edit-area"
    style:font-size="{0.875 * (settings.zoomsize / 100)}rem"
    style:line-height="{settings.lineHeight * (settings.zoomsize / 100)}rem"
></textarea>