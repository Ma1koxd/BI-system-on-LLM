import type { ZodMiniType } from "zod/mini";
import { z } from "zod/mini";
import { clarificationTopicSchema, configSchema, reportSchema } from "./types";
import type { ChatRequest, ClarificationTopic } from "./types";

export class ClarificationRequired extends Error {
  constructor(message: string, readonly topic: ClarificationTopic) {
    super(message);
  }
}

const errorSchema = z.object({
  error: z.optional(z.string()),
  detail: z.optional(z.string()),
  clarification: z.optional(clarificationTopicSchema)
});

async function request<T>(path: string, schema: ZodMiniType<T>, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("Нет соединения с сервером.");
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = errorSchema.safeParse(data);
    const message = payload.data?.error ?? payload.data?.detail ?? `Ошибка сервера (${response.status}).`;
    if (response.status === 422 && payload.data?.clarification) {
      throw new ClarificationRequired(message, payload.data.clarification);
    }
    throw new Error(message);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error("Сервер вернул отчёт или настройки в неизвестном формате.");
  return parsed.data;
}

export const getConfig = (signal?: AbortSignal) =>
  request("/api/config", configSchema, undefined, signal);

export const ask = (body: ChatRequest, signal?: AbortSignal) =>
  request("/api/chat", reportSchema, body, signal);

export const buildReport = (tool: string, args: object, context: object, signal?: AbortSignal) =>
  request("/api/report", reportSchema, { tool, arguments: args, context }, signal);
