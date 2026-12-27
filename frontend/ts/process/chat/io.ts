import { v4 } from "uuid";
import * as m from "src/paraglide/messages";
import { alertError, alertNormal } from "../../gui/alert";
import {
  changeChatTo,
  createChatCopyName,
  downloadFile,
} from "../../core/globalApi.svelte";
import {
  activeSelection,
  selectChat,
} from "../../storage/sql/activeSelection.svelte";
import { getSqlStorage } from "../../storage/sql/sqlStorageFactory";
import { persistNewChatMessages } from "../../storage/sql/messagePersistence";
import { toLegacyChat } from "../../plugins/legacyObjects";
import { materializeChatNote } from "../../chat/authorNote";
import { safeStructuredClone } from "../../util/polyfill";
import { getUserName, selectSingleFile } from "../../util/util";
import { parseLoreBookArray } from "../modules/moduleParsing";
import type { ChatFields } from "@risuai/protocol/domain/chat.ts";
import type { Message, loreBook } from "@risuai/protocol/domain/database.ts";
import type { Chat as LegacyChat } from "@risuai/protocol/domain/legacy/chat.ts";
import type { JsonObject, JsonValue } from "@risuai/protocol/json.ts";
import { parseJsonObject } from "@risuai/protocol/jsonValue.ts";

const CHAT_READ_KEYS: [keyof ChatFields, ...(keyof ChatFields)[]] = [
  "id",
  "characterId",
  "position",
  "lastDate",
  "activeBranchId",
  "note",
  "globalAuthorNoteId",
  "name",
  "localLore",
  "sdData",
  "supaMemoryData",
  "hypaV2Data",
  "lastMemory",
  "suggestMessages",
  "isStreaming",
  "activeStreamingDisplayOptimizationMode",
  "scriptstate",
  "modules",
  "bindedPersona",
  "fmIndex",
  "hypaV3Data",
  "folderId",
  "bookmarks",
  "useLocallySetGlobalVariables",
  "GLGlobalVariables",
  "onboardingDone",
  "btwSessions",
  "activeBtwSessionId",
  "bindedBotPreset",
  "modelBinding",
];

interface ImportedChatPayload {
  name?: string;
  note?: string;
  localLore?: loreBook[];
  fmIndex?: number;
  message?: Message[];
}

function normalizeImportedLoreBooks(raw: JsonValue): loreBook[] {
  return parseLoreBookArray(raw) ?? [];
}

function toImportedMessage(entry: JsonObject): Message {
  const role = entry.role === "user" ? "user" : "char";
  const data = typeof entry.data === "string" ? entry.data : "";
  return {
    role,
    data,
    saying: typeof entry.saying === "string" ? entry.saying : undefined,
    chatId: typeof entry.chatId === "string" ? entry.chatId : v4(),
    time: typeof entry.time === "number" ? entry.time : undefined,
  };
}

function normalizeImportedMessages(raw: unknown): Message[] {
  if (!Array.isArray(raw)) return [];
  const result: Message[] = [];
  for (const entry of raw) {
    const object = parseJsonObject(entry);
    if (object) result.push(toImportedMessage(object));
  }
  return result;
}

function toImportedChatPayload(obj: JsonObject): ImportedChatPayload {
  return {
    name: typeof obj.name === "string" ? obj.name : "Imported Chat",
    note: typeof obj.note === "string" ? obj.note : "",
    localLore: normalizeImportedLoreBooks(obj.localLore),
    fmIndex: typeof obj.fmIndex === "number" ? obj.fmIndex : -1,
    message: normalizeImportedMessages(obj.message),
  };
}

function parseImportedChats(parsed: JsonObject): ImportedChatPayload[] {
  const chatsToImport: ImportedChatPayload[] = [];
  if (parsed.type === "risuAllChats" && Array.isArray(parsed.data)) {
    for (const item of parsed.data) {
      const obj = parseJsonObject(item);
      if (obj) chatsToImport.push(toImportedChatPayload(obj));
    }
    return chatsToImport;
  }
  if (parsed.type === "risuChat") {
    const data = parseJsonObject(parsed.data);
    if (data) chatsToImport.push(toImportedChatPayload(data));
    return chatsToImport;
  }
  if (Array.isArray(parsed.message)) {
    chatsToImport.push(toImportedChatPayload(parsed));
  }
  return chatsToImport;
}

async function parseJsonlMessages(
  lines: string[],
  charName: string,
): Promise<Message[]> {
  const messages: Message[] = [];
  let isFirst = true;
  for (const line of lines) {
    const parsedValue: unknown = JSON.parse(line);
    const parsed = parseJsonObject(parsedValue);
    if (parsed && typeof parsed.mes === "string" && !isFirst) {
      messages.push({
        role: parsed.is_user ? "user" : "char",
        data: await formatTavernChat(parsed.mes, charName),
        chatId: v4(),
      });
    }
    isFirst = false;
  }
  return messages;
}

async function importJsonlChat(
  sql: Awaited<ReturnType<typeof getSqlStorage>>,
  chaId: string,
  rawText: string,
  charName: string,
): Promise<void> {
  const lines = rawText.split("\n").filter((line) => line.trim().length > 0);
  const messages = await parseJsonlMessages(lines, charName);
  if (messages.length === 0) {
    void alertError(m.errors_noData());
    return;
  }
  const existingCount = await sql.chat.count(chaId);
  const created = await sql.chat.create(
    chaId,
    "Imported Chat",
    existingCount > 0 ? 0 : undefined,
  );
  await persistNewChatMessages(chaId, created.id, messages);
  selectChat(created.id);
  void alertNormal(m.successImport());
}

async function createImportedChats(
  sql: Awaited<ReturnType<typeof getSqlStorage>>,
  chaId: string,
  chatsToImport: ImportedChatPayload[],
): Promise<string | null> {
  let lastChatId: string | null = null;
  let existingCount = await sql.chat.count(chaId);
  for (const chatData of chatsToImport) {
    const created = await sql.chat.create(
      chaId,
      chatData.name || "Imported Chat",
      existingCount > 0 ? 0 : undefined,
    );
    existingCount += 1;
    await sql.chat.update(created.id, {
      note: chatData.note ?? "",
      localLore: chatData.localLore ?? [],
      fmIndex: chatData.fmIndex ?? -1,
    });
    await persistNewChatMessages(chaId, created.id, chatData.message ?? []);
    lastChatId = created.id;
  }
  return lastChatId;
}

async function importJsonChat(
  sql: Awaited<ReturnType<typeof getSqlStorage>>,
  chaId: string,
  rawText: string,
): Promise<void> {
  const parsedValue: unknown = JSON.parse(rawText);
  const parsed = parseJsonObject(parsedValue);
  if (!parsed) {
    void alertError(m.errors_noData());
    return;
  }
  const chatsToImport = parseImportedChats(parsed);
  if (chatsToImport.length === 0) {
    void alertError(m.errors_noData());
    return;
  }
  const lastChatId = await createImportedChats(sql, chaId, chatsToImport);
  if (lastChatId) {
    selectChat(lastChatId);
  } else {
    void changeChatTo(0);
  }
  void alertNormal(m.successImport());
}

/**
 * Imports one or more chats (JSONL, RisuChat JSON, or RisuAllChats JSON)
 * into the currently selected character using SQL storage.
 */
export async function importChat(): Promise<void> {
  const dat = await selectSingleFile(["json", "jsonl", "txt", "html"]);
  if (!dat) return;

  const chaId = activeSelection.chaId;
  if (!chaId) {
    void alertError(m.errors_noData());
    return;
  }

  try {
    const sql = await getSqlStorage();
    const activeChar = await sql.character.read(chaId, "name");
    const rawText = Buffer.from(dat.data).toString("utf-8");

    if (dat.name.endsWith("jsonl")) {
      await importJsonlChat(sql, chaId, rawText, activeChar.name);
      return;
    }
    if (dat.name.endsWith("json")) {
      await importJsonChat(sql, chaId, rawText);
      return;
    }
    void alertError(m.errors_noData());
  } catch (error) {
    void alertError(error instanceof Error ? error : String(error));
  }
}

/**
 * Exports all chats belonging to the active character as a `risuAllChats` JSON file.
 */
export async function exportAllChats(): Promise<void> {
  try {
    const chaId = activeSelection.chaId;
    if (!chaId) return;

    const sql = await getSqlStorage();
    const activeChar = await sql.character.read(chaId, "name");
    const refs: Array<{ id: string; position: number }> = [];
    const pageSize = 500;
    for (;;) {
      const batch = await sql.chat.list(chaId, {
        offset: refs.length,
        limit: pageSize,
      });
      refs.push(...batch);
      if (batch.length < pageSize) break;
    }

    const allChats: LegacyChat[] = [];
    for (const ref of refs) {
      const fields = await sql.chat.read(ref.id, ...CHAT_READ_KEYS);
      const messages = await sql.message.list(ref.id, { mode: "full" });
      const legacyChat = toLegacyChat(fields, messages);
      allChats.push(await materializeChatNote(legacyChat));
    }

    const date = new Date().toISOString().replace(/[:.]/g, "-");
    const stringl = JSON.stringify({
      type: "risuAllChats",
      ver: 2,
      data: allChats,
      folders: [],
    });
    if (
      !(await downloadFile(
        `${activeChar.name}_all_chats_${date}`.replace(/[<>:"/\\|?*.,]/g, "") +
          ".json",
        stringl,
      ))
    ) {
      throw new Error("Chat export could not be written to disk");
    }
    void alertNormal(m.successExport());
  } catch (error) {
    void alertError(error instanceof Error ? error : String(error));
  }
}

async function formatTavernChat(chat: string, charName: string): Promise<string> {
  const userName = await getUserName();
  return chat
    .replace(/<([Uu]ser)>|\{\{([Uu]ser)\}\}/g, userName)
    .replace(/((\{\{)|<)([Cc]har)(=.+)?((\}\})|>)/g, charName);
}

function remapBookmarks(
  bookmarks: ChatFields["bookmarks"],
  idMap: Map<string, string>,
): ChatFields["bookmarks"] {
  if (!bookmarks) return undefined;
  const remapped: NonNullable<ChatFields["bookmarks"]> = [];
  for (const bookmark of bookmarks) {
    const nextId = idMap.get(bookmark.messageId);
    if (!nextId) continue;
    remapped.push(
      bookmark.name !== undefined
        ? { messageId: nextId, name: bookmark.name }
        : { messageId: nextId },
    );
  }
  return remapped;
}

function buildDuplicatePatch(
  sourceFields: ChatFields,
  idMap: Map<string, string>,
) {
  const remappedBookmarks = remapBookmarks(sourceFields.bookmarks, idMap);

  return {
    note: sourceFields.note,
    localLore: safeStructuredClone(sourceFields.localLore),
    sdData: sourceFields.sdData,
    supaMemoryData: sourceFields.supaMemoryData,
    hypaV2Data: sourceFields.hypaV2Data
      ? safeStructuredClone(sourceFields.hypaV2Data)
      : undefined,
    lastMemory: sourceFields.lastMemory,
    suggestMessages: safeStructuredClone(sourceFields.suggestMessages ?? []),
    scriptstate: sourceFields.scriptstate
      ? safeStructuredClone(sourceFields.scriptstate)
      : undefined,
    modules: safeStructuredClone(sourceFields.modules ?? []),
    bindedPersona: sourceFields.bindedPersona,
    bindedBotPreset: sourceFields.bindedBotPreset,
    modelBinding: sourceFields.modelBinding
      ? safeStructuredClone(sourceFields.modelBinding)
      : undefined,
    fmIndex: sourceFields.fmIndex,
    hypaV3Data: sourceFields.hypaV3Data
      ? safeStructuredClone(sourceFields.hypaV3Data)
      : undefined,
    folderId: sourceFields.folderId,
    bookmarks: remappedBookmarks,
    useLocallySetGlobalVariables: sourceFields.useLocallySetGlobalVariables,
    GLGlobalVariables: sourceFields.GLGlobalVariables
      ? safeStructuredClone(sourceFields.GLGlobalVariables)
      : undefined,
  };
}

/**
 * Duplicates a chat (including all messages and metadata) in SQL storage.
 */
export async function duplicateChat(
  characterIndex: number,
  chatIndex: number,
  options: {
    selectNew?: boolean;
    insertIndex?: number;
    characterId?: string;
    chatId?: string;
  } = {},
): Promise<ChatFields | null> {
  const sql = await getSqlStorage();
  let chaId = options.characterId || activeSelection.chaId || undefined;
  if (!chaId) {
    const characterCount = await sql.character.count();
    const characters = await sql.character.list({
      offset: 0,
      limit: characterCount,
    });
    chaId = characters.find((_, index) => index === characterIndex)?.chaId;
  }
  if (!chaId) return null;

  let sourceChatId = options.chatId;
  if (!sourceChatId) {
    const chatRefs = await sql.chat.list(chaId, {
      offset: chatIndex,
      limit: 1,
    });
    sourceChatId = chatRefs[0]?.id;
  }
  if (!sourceChatId) return null;

  const [sourceFields, sourceMessages, existingChats] = await Promise.all([
    sql.chat.read(sourceChatId, ...CHAT_READ_KEYS),
    sql.message.list(sourceChatId, { mode: "full" }),
    sql.chat.list(chaId),
  ]);

  const sourcePosition =
    typeof sourceFields.position === "number" && sourceFields.position >= 0
      ? sourceFields.position
      : chatIndex;
  const requestedPosition =
    options.insertIndex ?? (options.selectNew ? 0 : sourcePosition + 1);
  const insertPosition = Math.max(
    0,
    Math.min(requestedPosition, existingChats.length),
  );

  const copyName = await createChatCopyName(
    sourceFields.name || "Chat",
    "Copy",
    existingChats,
  );
  const created = await sql.chat.create(chaId, copyName, insertPosition);

  const idMap = new Map<string, string>();
  const clonedMessages: Message[] = sourceMessages.map((msg) => {
    const oldId = msg.chatId;
    const newId = v4();
    if (oldId && !idMap.has(oldId)) idMap.set(oldId, newId);
    return {
      ...safeStructuredClone(msg),
      chatId: newId,
    };
  });
  await persistNewChatMessages(chaId, created.id, clonedMessages);
  await sql.chat.update(created.id, buildDuplicatePatch(sourceFields, idMap));

  if (activeSelection.chaId === chaId && options.selectNew) {
    selectChat(created.id);
  }

  return await sql.chat.read(created.id, ...CHAT_READ_KEYS);
}
