import { getNodeServerProxyAuth } from "../storage/files/nodeStorage";
import { getNodeClientSessionId } from "./nodeClientSession";
import type {
  CreateModelJobRequest,
  CreateModelJobResponse,
  DurableModelJobRecord,
} from "../../../packages/protocol/modelJobs.ts";

export interface DurableGenerationContext {
  realChatId: string;
  generationId: string;
  model?: string;
  speakerId?: string;
}

const contexts = new Map<string, DurableGenerationContext>();
const ownedJobIds = new Set<string>();
const creatingGenerationIds = new Set<string>();
const detachedJobIds = new Set<string>();

export function isDurableModelJobLocallyManaged(
  job: Pick<DurableModelJobRecord, "id" | "generationId">,
): boolean {
  return (
    ownedJobIds.has(job.id) ||
    (!!job.generationId && creatingGenerationIds.has(job.generationId))
  );
}

export function shouldRecoverDurableModelJob(
  job: Pick<DurableModelJobRecord, "id" | "generationId" | "sourceClientId">,
): boolean {
  if (isDurableModelJobLocallyManaged(job)) return false;
  return (
    job.sourceClientId !== getNodeClientSessionId() ||
    detachedJobIds.has(job.id)
  );
}

export function clearDurableModelJobDetached(jobId: string): void {
  detachedJobIds.delete(jobId);
}

export function registerDurableGenerationContext(
  context: DurableGenerationContext,
): void {
  if (!context.generationId || !context.realChatId) return;
  contexts.set(context.generationId, context);
}

export function unregisterDurableGenerationContext(generationId: string): void {
  contexts.delete(generationId);
}

export function getDurableGenerationContext(
  generationId?: string,
): DurableGenerationContext | null {
  if (!generationId) return null;
  return contexts.get(generationId) ?? null;
}

export class DurableModelJobBusyError extends Error {
  constructor() {
    super("A server-side generation is already running for this chat.");
    this.name = "DurableModelJobBusyError";
  }
}

export class DurableModelJobUnavailableError extends Error {
  constructor(message = "Server-side model jobs are unavailable.") {
    super(message);
    this.name = "DurableModelJobUnavailableError";
  }
}

function inferProtocol(interceptor?: string): string {
  const value = interceptor?.toLowerCase() ?? "";
  if (value.includes("anthropic")) return "anthropic";
  if (value.includes("gemini") || value.includes("google")) return "gemini";
  if (value.includes("response_api") || value.includes("responses")) {
    return "openai-responses";
  }
  return "openai";
}

function isStreamingRequest(
  interceptor: string | undefined,
  body: string,
): boolean {
  if (interceptor?.toLowerCase().includes("stream")) return true;
  try {
    return JSON.parse(body)?.stream === true;
  } catch {
    return false;
  }
}

function isRecoverableRequest(body: string): boolean {
  try {
    const parsed = JSON.parse(body);
    return !(Array.isArray(parsed?.tools) && parsed.tools.length > 0);
  } catch {
    return true;
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  return {
    "risu-auth": await getNodeServerProxyAuth(),
    "x-risu-client-id": getNodeClientSessionId(),
  };
}

const MAX_REATTACH_ATTEMPTS = 5;
const MAX_NO_PROGRESS_REATTACHES = 3;
const STREAM_STALL_CHECK_MS = 10_000;
const STREAM_MAX_SILENT_REFRESH_MS = 35_000;
const JOB_STATUS_FETCH_TIMEOUT_MS = 8_000;
const REATTACH_HEADERS_TIMEOUT_MS = 15_000;

export interface DurableModelJobFetchArgs {
  body: string;
  headers?: Record<string, string>;
  method?: string;
  signal?: AbortSignal;
  requestTimeoutMs?: number;
  generationId: string;
  interceptor?: string;
}

export async function fetchViaDurableModelJob(
  url: string,
  arg: DurableModelJobFetchArgs,
): Promise<Response> {
  const context = getDurableGenerationContext(arg.generationId);
  if (!context) {
    throw new DurableModelJobUnavailableError(
      "No durable generation context is registered.",
    );
  }

  let created: Response;
  creatingGenerationIds.add(arg.generationId);
  try {
    created = await fetch("/api/model-jobs", {
      method: "POST",
      headers: { "content-type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({
        targetUrl: url,
        method: arg.method ?? "POST",
        headers: arg.headers ?? {},
        body: arg.body,
        chatId: context.realChatId,
        generationId: context.generationId,
        protocol: inferProtocol(arg.interceptor),
        model: context.model,
        speakerId: context.speakerId,
        streaming: isStreamingRequest(arg.interceptor, arg.body),
        recoverable: isRecoverableRequest(arg.body),
        timeoutMs: arg.requestTimeoutMs,
      } satisfies CreateModelJobRequest),
      signal: arg.signal,
    });
  } catch (error) {
    creatingGenerationIds.delete(arg.generationId);
    if (arg.signal?.aborted) throw error;
    // The POST may already have reached the server. Falling back to a direct
    // provider request here could double-generate, so ambiguous network errors
    // are terminal rather than "server job unsupported".
    throw new Error(`Model job creation connection failed: ${String(error)}`);
  }

  if (created.status === 409) {
    creatingGenerationIds.delete(arg.generationId);
    throw new DurableModelJobBusyError();
  }
  if (created.status === 404 || created.status === 405) {
    creatingGenerationIds.delete(arg.generationId);
    throw new DurableModelJobUnavailableError(
      `Model job API is unavailable (HTTP ${created.status})`,
    );
  }
  if (!created.ok) {
    creatingGenerationIds.delete(arg.generationId);
    throw new Error(`Model job creation failed with HTTP ${created.status}`);
  }
  let jobId: string;
  try {
    const parsed = (await created.json()) as Partial<CreateModelJobResponse>;
    if (!parsed.jobId) {
      throw new Error("Model job creation returned no job id.");
    }
    jobId = parsed.jobId;
    ownedJobIds.add(jobId);
  } finally {
    creatingGenerationIds.delete(arg.generationId);
  }

  const releaseOwnership = (detached = false) => {
    ownedJobIds.delete(jobId);
    if (detached) detachedJobIds.add(jobId);
    else detachedJobIds.delete(jobId);
  };
  const abortWithAuth = () => {
    void (async () => {
      await fetch(`/api/model-jobs/${encodeURIComponent(jobId)}`, {
        method: "DELETE",
        headers: await authHeaders(),
      });
    })().catch(() => {});
  };
  arg.signal?.addEventListener("abort", abortWithAuth, { once: true });
  const detachAbort = () =>
    arg.signal?.removeEventListener("abort", abortWithAuth);

  const abortError = () =>
    new DOMException("The operation was aborted.", "AbortError");
  const sleepAbortable = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        arg.signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        cleanup();
        reject(abortError());
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, ms);
      if (arg.signal?.aborted) return onAbort();
      arg.signal?.addEventListener("abort", onAbort, { once: true });
    });

  let streamAbortController = new AbortController();
  const forwardParentAbort = () => streamAbortController.abort();
  if (arg.signal) {
    if (arg.signal.aborted) streamAbortController.abort();
    else arg.signal.addEventListener("abort", forwardParentAbort);
  }
  const detachStreamAbortForward = () => {
    arg.signal?.removeEventListener("abort", forwardParentAbort);
  };
  const detachAllAborts = () => {
    detachAbort();
    detachStreamAbortForward();
  };

  let streamResponse: Response | null = null;
  let attachAborted = false;
  let lastAttachError: unknown = null;
  for (let attempt = 0; attempt < MAX_REATTACH_ATTEMPTS; attempt++) {
    try {
      if (attempt > 0) await sleepAbortable(500 * 2 ** (attempt - 1));
      streamResponse = await fetch(
        `/api/model-jobs/${encodeURIComponent(jobId)}/stream`,
        { headers: await authHeaders(), signal: streamAbortController.signal },
      );
      if (
        !streamResponse.headers.has("x-model-job-id") &&
        (streamResponse.status === 408 || streamResponse.status >= 502)
      ) {
        void streamResponse.body?.cancel().catch(() => {});
        streamResponse = null;
        continue;
      }
      break;
    } catch (error) {
      lastAttachError = error;
      if (arg.signal?.aborted) {
        attachAborted = true;
        break;
      }
    }
  }
  if (!streamResponse) {
    detachAllAborts();
    releaseOwnership(!attachAborted);
    if (attachAborted) throw lastAttachError;
    throw new Error(
      "The model job is still running, but its result stream disconnected.",
    );
  }

  const rawUpstreamStatus = streamResponse.headers.get(
    "x-model-job-upstream-status",
  );
  const upstreamStatus =
    rawUpstreamStatus !== null && rawUpstreamStatus.trim() !== ""
      ? Number(rawUpstreamStatus)
      : Number.NaN;
  if (!streamResponse.ok) {
    const errorText = await streamResponse.text().catch(() => "");
    detachAllAborts();
    releaseOwnership(false);
    void (async () => {
      await fetch(`/api/model-jobs/${encodeURIComponent(jobId)}/claim`, {
        method: "POST",
        headers: await authHeaders(),
      });
    })().catch(() => {});
    const safeStatus =
      Number.isInteger(upstreamStatus) &&
      upstreamStatus >= 200 &&
      upstreamStatus <= 599
        ? upstreamStatus
        : streamResponse.status >= 200 && streamResponse.status <= 599
          ? streamResponse.status
          : 502;
    return new Response(
      errorText || `Model job upstream failed (HTTP ${safeStatus}).`,
      {
        status: safeStatus,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "x-model-job-id": jobId,
        },
      },
    );
  }
  if (
    !streamResponse.body ||
    !Number.isInteger(upstreamStatus) ||
    upstreamStatus < 200 ||
    upstreamStatus > 599
  ) {
    detachAllAborts();
    releaseOwnership(true);
    throw new TypeError("Model job upstream connection failed.");
  }

  let reader = streamResponse.body.getReader();
  let deliveredBytes = 0;
  let skipBytes = 0;
  let progressedSinceAttach = true;
  let noProgressReattaches = 0;
  let lastStreamActivityAt = Date.now();

  const reattach = async (
    options: { countNoProgress?: boolean; immediateFirstTry?: boolean } = {},
  ): Promise<boolean> => {
    const countNoProgress = options.countNoProgress ?? true;
    if (progressedSinceAttach) {
      noProgressReattaches = 0;
    } else if (
      countNoProgress &&
      ++noProgressReattaches >= MAX_NO_PROGRESS_REATTACHES
    ) {
      return false;
    }
    const previousController = streamAbortController;
    const previousReader = reader;
    try {
      previousController.abort();
    } catch {}
    // Fire-and-forget: awaiting cancel() on a half-open socket can hang forever.
    void previousReader.cancel().catch(() => {});

    for (let attempt = 0; attempt < MAX_REATTACH_ATTEMPTS; attempt++) {
      let headerTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        if (attempt > 0 || !options.immediateFirstTry) {
          await sleepAbortable(500 * 2 ** Math.max(0, attempt));
        }
        if (arg.signal?.aborted) return false;
        const attemptController = new AbortController();
        streamAbortController = attemptController;
        if (arg.signal?.aborted) {
          attemptController.abort();
          return false;
        }
        headerTimer = setTimeout(() => {
          attemptController.abort();
        }, REATTACH_HEADERS_TIMEOUT_MS);
        const requestedOffset = deliveredBytes;
        const streamUrl =
          requestedOffset > 0
            ? `/api/model-jobs/${encodeURIComponent(jobId)}/stream?offset=${requestedOffset}`
            : `/api/model-jobs/${encodeURIComponent(jobId)}/stream`;
        const response = await fetch(streamUrl, {
          headers: await authHeaders(),
          signal: attemptController.signal,
        });
        if (headerTimer !== null) {
          clearTimeout(headerTimer);
          headerTimer = null;
        }
        if (response.status === 404) return false;
        const jobStatusHeader = response.headers.get("x-model-job-status");
        if (
          !response.ok &&
          (jobStatusHeader === "failed" || jobStatusHeader === "aborted")
        ) {
          void response.body?.cancel().catch(() => {});
          return false;
        }
        if (!response.ok || !response.body) {
          void response.body?.cancel().catch(() => {});
          continue;
        }
        if (
          !response.headers.has("x-model-job-id") &&
          (response.status === 408 || response.status >= 502)
        ) {
          void response.body?.cancel().catch(() => {});
          continue;
        }
        const serverOffsetHeader = response.headers.get("x-model-job-offset");
        const serverOffset =
          serverOffsetHeader !== null && serverOffsetHeader.trim() !== ""
            ? Number(serverOffsetHeader)
            : 0;
        const effectiveStart =
          Number.isFinite(serverOffset) &&
          serverOffset >= 0 &&
          serverOffset <= deliveredBytes
            ? Math.floor(serverOffset)
            : 0;
        reader = response.body.getReader();
        skipBytes = deliveredBytes - effectiveStart;
        progressedSinceAttach = false;
        lastStreamActivityAt = Date.now();
        return true;
      } catch {
        if (headerTimer !== null) clearTimeout(headerTimer);
        if (arg.signal?.aborted) return false;
      }
    }
    return false;
  };

  const getJob = async (): Promise<Pick<
    DurableModelJobRecord,
    "status" | "error" | "bytes"
  > | null> => {
    const statusController = new AbortController();
    const onParentAbort = () => statusController.abort();
    arg.signal?.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(
      () => statusController.abort(),
      JOB_STATUS_FETCH_TIMEOUT_MS,
    );
    try {
      const response = await fetch(
        `/api/model-jobs/${encodeURIComponent(jobId)}`,
        {
          headers: await authHeaders(),
          signal: statusController.signal,
        },
      );
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      arg.signal?.removeEventListener("abort", onParentAbort);
    }
  };

  const claimJob = () => {
    void (async () => {
      await fetch(`/api/model-jobs/${encodeURIComponent(jobId)}/claim`, {
        method: "POST",
        headers: await authHeaders(),
      });
    })().catch(() => {});
  };

  let activeReadPromise: Promise<ReadableStreamReadResult<Uint8Array>> | null =
    null;
  let activeReadReader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  const readNextWithStallGuard = async (): Promise<
    | { kind: "result"; read: ReadableStreamReadResult<Uint8Array> }
    | { kind: "reattach"; immediate: boolean; countNoProgress: boolean }
    | {
        kind: "terminal";
        job: Pick<DurableModelJobRecord, "status" | "error" | "bytes">;
      }
  > => {
    while (true) {
      if (activeReadReader !== reader || !activeReadPromise) {
        activeReadReader = reader;
        activeReadPromise = reader.read();
      }
      const pendingRead = activeReadPromise;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const raced = await Promise.race([
        pendingRead.then((read) => ({ type: "read" as const, read })),
        new Promise<{ type: "stall" }>((resolve) => {
          timer = setTimeout(
            () => resolve({ type: "stall" }),
            STREAM_STALL_CHECK_MS,
          );
        }),
      ]).finally(() => {
        if (timer !== null) clearTimeout(timer);
      });

      if (raced.type === "read") {
        activeReadPromise = null;
        return { kind: "result", read: raced.read };
      }

      if (arg.signal?.aborted) {
        void pendingRead.catch(() => {});
        activeReadPromise = null;
        throw abortError();
      }

      const job = await getJob();
      const serverBytes = typeof job?.bytes === "number" ? job.bytes : 0;
      const serverAhead = serverBytes > deliveredBytes;
      const serverTerminal =
        job !== null &&
        (job.status === "done" ||
          job.status === "failed" ||
          job.status === "aborted");

      if (serverTerminal && !serverAhead) {
        void pendingRead.catch(() => {});
        activeReadPromise = null;
        return { kind: "terminal", job };
      }

      if (serverAhead || serverTerminal) {
        void pendingRead.catch(() => {});
        activeReadPromise = null;
        return {
          kind: "reattach",
          immediate: true,
          countNoProgress: !serverAhead,
        };
      }

      if (Date.now() - lastStreamActivityAt >= STREAM_MAX_SILENT_REFRESH_MS) {
        void pendingRead.catch(() => {});
        activeReadPromise = null;
        return {
          kind: "reattach",
          immediate: true,
          countNoProgress: false,
        };
      }
    }
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        let read: ReadableStreamReadResult<Uint8Array>;
        try {
          const outcome = await readNextWithStallGuard();
          if (outcome.kind === "terminal") {
            const previousController = streamAbortController;
            const previousReader = reader;
            try {
              previousController.abort();
            } catch {}
            void previousReader.cancel().catch(() => {});
            detachAllAborts();
            releaseOwnership();
            if (outcome.job.status === "done") {
              controller.close();
              claimJob();
              return;
            }
            if (outcome.job.status === "failed") claimJob();
            controller.error(
              new Error(
                outcome.job.error ?? `Model job ${outcome.job.status}.`,
              ),
            );
            return;
          }
          if (outcome.kind === "reattach") {
            if (
              await reattach({
                immediateFirstTry: outcome.immediate,
                countNoProgress: outcome.countNoProgress,
              })
            ) {
              continue;
            }
            const terminalCheck = await getJob();
            if (
              terminalCheck?.status === "done" &&
              (terminalCheck.bytes ?? 0) <= deliveredBytes
            ) {
              detachAllAborts();
              releaseOwnership();
              controller.close();
              claimJob();
              return;
            }
            if (
              terminalCheck?.status === "failed" ||
              terminalCheck?.status === "aborted"
            ) {
              detachAllAborts();
              releaseOwnership();
              if (terminalCheck.status === "failed") claimJob();
              controller.error(
                new Error(
                  terminalCheck.error ?? `Model job ${terminalCheck.status}.`,
                ),
              );
              return;
            }
            detachAllAborts();
            releaseOwnership(true);
            throw new Error(
              "The server is still generating, but the result stream could not be reattached.",
            );
          }
          read = outcome.read;
        } catch (error) {
          activeReadPromise = null;
          if (arg.signal?.aborted) {
            detachAllAborts();
            releaseOwnership();
            throw error;
          }
          if (await reattach()) continue;
          detachAllAborts();
          releaseOwnership(true);
          throw new Error(
            "The server is still generating, but the result stream could not be reattached.",
          );
        }

        if (!read.done) {
          lastStreamActivityAt = Date.now();
          let chunk = read.value;
          if (skipBytes > 0) {
            if (chunk.length <= skipBytes) {
              skipBytes -= chunk.length;
              continue;
            }
            chunk = chunk.subarray(skipBytes);
            skipBytes = 0;
          }
          deliveredBytes += chunk.length;
          progressedSinceAttach = true;
          controller.enqueue(chunk);
          return;
        }

        if (arg.signal?.aborted) {
          detachAllAborts();
          releaseOwnership();
          throw abortError();
        }
        const job = await getJob();
        if (job?.status === "done") {
          if (typeof job.bytes === "number" && job.bytes > deliveredBytes) {
            if (
              await reattach({ immediateFirstTry: true, countNoProgress: true })
            ) {
              continue;
            }
          }
          detachAllAborts();
          releaseOwnership();
          controller.close();
          claimJob();
          return;
        }
        if (job?.status === "failed" || job?.status === "aborted") {
          detachAllAborts();
          releaseOwnership();
          if (job.status === "failed") claimJob();
          controller.error(new Error(job.error ?? `Model job ${job.status}.`));
          return;
        }
        if (await reattach()) continue;
        detachAllAborts();
        releaseOwnership(true);
        if (arg.signal?.aborted) throw abortError();
        controller.error(
          new Error(
            "The server is still generating, but the result stream could not be reattached.",
          ),
        );
        return;
      }
    },
    cancel(reason) {
      detachAllAborts();
      releaseOwnership();
      try {
        streamAbortController.abort();
      } catch {}
      return reader.cancel(reason);
    },
  });

  return new Response(body, {
    status: upstreamStatus,
    headers: {
      "content-type":
        streamResponse.headers.get("content-type") ??
        "application/octet-stream",
      "x-model-job-id": jobId,
    },
  });
}
