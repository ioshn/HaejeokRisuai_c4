import type {
  ChatAuxModelTask,
  ChatModelBinding,
} from "@risuai/protocol/domain/database.ts";
import type { ChatFields } from "@risuai/protocol/domain/chat.ts";
import type { ModelModeExtended } from "./shared";

export const CHAT_AUX_MODEL_TASKS: readonly ChatAuxModelTask[] = [
  "memory",
  "translate",
  "emotion",
  "otherAx",
];

export function emptyChatModelBinding(separateAux = false): ChatModelBinding {
  return {
    main: "",
    sub: "",
    separateAux,
    aux: { memory: "", translate: "", emotion: "", otherAx: "" },
  };
}

function hasActiveModelBinding(
  binding: ChatModelBinding | undefined | null,
): boolean {
  if (!binding) return false;
  if (binding.main || binding.sub) return true;
  if (binding.separateAux) {
    return CHAT_AUX_MODEL_TASKS.some((task) => Boolean(binding.aux?.[task]));
  }
  return false;
}

/**
 * Checks whether a chat model binding has any configured slot.
 * 채팅 모델 바인딩에 설정된 슬롯이 하나라도 있는지 확인함.
 */
export function isChatModelBindingActive(
  binding: ChatModelBinding | undefined | null,
): boolean {
  return hasActiveModelBinding(binding);
}

/**
 * Model this chat binds for the given request mode, or undefined when the
 * slot is empty and the active preset's model should be used.
 */
/**
 * Model this chat binds for the given request mode, or undefined when the
 * slot is empty and the active preset's model should be used.
 */
export function resolveChatBoundModel(
  chat: Pick<ChatFields, "modelBinding"> | undefined | null,
  mode: ModelModeExtended,
): string | undefined {
  const binding = chat?.modelBinding;
  if (!binding) return undefined;
  if (mode === "model") return binding.main || undefined;
  if (mode !== "submodel" && binding.separateAux) {
    const model = binding.aux?.[mode];
    if (model) return model;
  }
  return binding.sub || undefined;
}

/**
 * Removes missing or deleted model IDs from a chat's model binding, resetting only
 * the broken slots back to empty string (inherit current default).
 * 채팅의 모델 바인딩에서 삭제되거나 존재하지 않는 모델 ID만 제거하여,
 * 오류가 난 슬롯만 빈 문자열(현재 기본값 상속)로 초기화함.
 *
 * @param binding - Current chat model binding. 현재 채팅 모델 바인딩.
 * @param isMissing - Predicate returning true when a bound model ID no longer exists. 바인딩된 모델 ID가 더 이상 존재하지 않으면 true를 반환하는 판별자.
 * @returns Sanitized binding when at least one slot changed, or null if everything is valid. 하나 이상의 슬롯이 수정되면 정리된 바인딩, 모두 유효하면 null.
 */
export function sanitizeMissingChatModelBinding(
  binding: ChatModelBinding | undefined | null,
  isMissing: (modelId: string) => boolean,
): ChatModelBinding | null {
  if (!binding) return null;
  let changed = false;
  const nextMain = binding.main && isMissing(binding.main) ? "" : binding.main;
  if (nextMain !== binding.main) changed = true;

  const nextSub = binding.sub && isMissing(binding.sub) ? "" : binding.sub;
  if (nextSub !== binding.sub) changed = true;

  const srcAux = binding.aux ?? emptyChatModelBinding().aux;
  const nextAux = { ...srcAux };
  for (const task of CHAT_AUX_MODEL_TASKS) {
    const current = nextAux[task];
    if (current && isMissing(current)) {
      nextAux[task] = "";
      changed = true;
    }
  }

  if (!changed) return null;
  return {
    main: nextMain,
    sub: nextSub,
    separateAux: binding.separateAux,
    aux: nextAux,
  };
}
