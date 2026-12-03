import { presetStore } from "src/ts/stores/domain/presetStore.svelte";
import { v4 } from "uuid";
import type { character } from "../../storage/database/schema";
import type { ChatModelResponse } from "@risuai/chat-core/types.ts";
import type { ChatTokenizer } from "../../tokenizer";
import { settingsStore } from "../../stores/domain/settingsStore.svelte";
import {
  registerDurableGenerationContext,
  unregisterDurableGenerationContext,
} from "../../network/durableModelJobs";
import { getGenerationModelString } from "../models/modelString";
import { resolveChatBoundModel } from "../request/chatModelBinding";
import { requestChatData } from "../request/chatRequestOrchestrator";
import type { ChatGenerationRuntime } from "@risuai/chat-core/generation.ts";
import type { Chat } from "../../storage/database/schema";

export function createLocalChatGenerationRuntime(
  tokenizer: ChatTokenizer,
  chat?: Pick<Chat, "modelBinding"> | null,
): ChatGenerationRuntime<character, ChatModelResponse> {
  return {
    tokenizeChatsDetailed: (chats) => tokenizer.tokenizeChatsDetailed(chats),
    getGenerationSettings: () => ({
      maxResponseTokens: presetStore.state.maxResponse,
      imageResponse: presetStore.state.outputImageModal,
      rememberToolUsage: settingsStore.state.rememberToolUsage,
    }),
    createGenerationId: v4,
    getGenerationModel: (model?: string) =>
      getGenerationModelString(model ?? resolveChatBoundModel(chat, "model")),
    requestModel: (request, signal) =>
      requestChatData(request, "model", signal),
    registerGenerationContext: registerDurableGenerationContext,
    unregisterGenerationContext: unregisterDurableGenerationContext,
  };
}
