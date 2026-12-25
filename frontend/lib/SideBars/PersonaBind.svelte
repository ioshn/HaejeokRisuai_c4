<script lang="ts">
    import { ContactIcon } from "@lucide/svelte";
    import * as m from "src/paraglide/messages";
    import {
        openPersonaList,
        personaSelectCallback,
    } from "src/ts/core/stores.svelte";
    import { activeSelection } from "src/ts/storage/sql/activeSelection.svelte";
    import { createSqlQuery } from "src/ts/storage/sql/sqlQuery.svelte";
    import { getSqlStorage } from "src/ts/storage/sql/sqlStorageFactory";
    import { bindButtonClass, bindSetClass, bindUnsetClass } from "./bindButton";

    const chatQuery = createSqlQuery({
        domains: ["chat"],
        query: async () => {
            const chatId = activeSelection.chatId;
            if (!chatId) return null;
            const sql = await getSqlStorage();
            return sql.chat.read(chatId, "id", "bindedPersona");
        },
    });

    const personasQuery = createSqlQuery({
        domains: ["persona"],
        query: async () => {
            const sql = await getSqlStorage();
            const list = await sql.persona.list(
                { offset: 0, limit: 1000 },
                "name",
                "note",
            );
            const active = await sql.persona.active.get();
            return { list, activeId: active?.id ?? null };
        },
    });

    let boundPersona = $derived.by(() => {
        const id = chatQuery.data?.bindedPersona;
        if (!id) return null;
        return personasQuery.data?.list.find((p) => p.id === id) ?? null;
    });

    let displayPersona = $derived(
        boundPersona ??
            personasQuery.data?.list.find(
                (p) => p.id === personasQuery.data?.activeId,
            ) ??
            personasQuery.data?.list[0] ??
            null,
    );

    function openPicker() {
        personaSelectCallback.set((index) => {
            const chatId = activeSelection.chatId;
            if (!chatId) return;
            void (async () => {
                const sql = await getSqlStorage();
                if (index < 0) {
                    await sql.chat.update(chatId, { bindedPersona: "" });
                    return;
                }
                const list = personasQuery.data?.list ?? [];
                const persona = list[index];
                if (!persona) return;
                await sql.chat.update(chatId, { bindedPersona: persona.id });
            })();
        });
        openPersonaList.set(true);
    }
</script>

<div class="text-[11px] text-textcolor2 mt-2 px-1 shrink-0">
    {m.personaBindingLabel()}
</div>
<button
    type="button"
    class={`${bindButtonClass} w-full justify-start ${boundPersona ? bindSetClass : bindUnsetClass}`}
    onclick={openPicker}
>
    <ContactIcon size={16} />
    <span class="truncate">
        {boundPersona
            ? (displayPersona?.name ?? "User")
            : `${m.bindingInherit()} (${displayPersona?.name ?? "User"})`}
    </span>
    {#if displayPersona?.note}
        <span class="truncate text-xs opacity-60">({displayPersona.note})</span>
    {/if}
</button>
