import { randomUUID } from "node:crypto";
import {
  TypeSafeClient, type EntryType, type Fetch, type Question, type ResultFor, type SystemOneRequest,
} from "@typesafe-ai/sdk";
import { isBox, type Box } from "./image";
import { MODEL_ID } from "./policy";

interface BoxQuestion { type: "box"; instructions: string }
interface BoxAnswer { type: "box"; box: Box; confidence: number | null }
type WireQuestion = Question | BoxQuestion;
type Batch = Record<string, WireQuestion>;
type AnswerFor<T extends WireQuestion> = T extends Question ? ResultFor<T> : BoxAnswer;
type Answers<Q extends Batch> = { readonly [K in keyof Q]: AnswerFor<Q[K]> };
export type Stage = "ad" | "paywall" | "paywallZoom" | "entitlement";

export const box = (instructions: string): BoxQuestion => ({ type: "box", instructions });

export class JevRequestError extends Error {
  constructor(readonly stage: Stage, cause: unknown) {
    super(`Jev ${stage} request failed`, { cause });
    this.name = "JevRequestError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isProbability = (value: unknown) => typeof value === "number" && value >= 0 && value <= 1;
const isTokenCount = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function validAnswer(question: WireQuestion, answer: unknown) {
  if (!isRecord(answer) || answer.type !== question.type) return false;
  switch (question.type) {
    case "noul":
      return isProbability(answer.noul);
    case "box":
      return isBox(answer.box) && (answer.confidence === null || isProbability(answer.confidence));
    case "choice":
      return typeof answer.choice === "string" && Object.hasOwn(question.criteria, answer.choice) &&
        isRecord(answer.probabilities) && isProbability(answer.probabilities[answer.choice]);
    case "score":
      return typeof answer.score === "number" && answer.score >= 0 && answer.score <= question.criteria.length - 1 &&
        isProbability(answer.confidence);
  }
}

export class Jev {
  private readonly client: TypeSafeClient;

  constructor(apiKey: string | undefined, fetch?: Fetch) {
    if (!apiKey?.trim()) throw new Error("TYPESAFE_API_KEY is required");
    this.client = new TypeSafeClient({
      apiKey,
      baseURL: "https://api.typesafe.ai",
      defaultModel: MODEL_ID,
      logLevel: "off",
      retry: { maxRetries: 1, apiConnectionError: false },
      fetch,
    });
  }

  async ask<const Q extends Batch>(stage: Stage, questions: Q, state: EntryType, signal?: AbortSignal) {
    return this.send(stage, questions, state, signal);
  }

  async askImage<const Q extends Batch>(stage: Stage, questions: Q, screenshot: Buffer, signal?: AbortSignal, context?: { adCopy: string }) {
    const reference = randomUUID();
    const assets = {
      [reference]: { type: "image", format: "png", data_base64: screenshot.toString("base64") },
    } as const;
    return this.send(stage, questions, { ...context, paywall: reference }, signal, assets);
  }

  private async send<const Q extends Batch>(
    stage: Stage, questions: Q, state: EntryType, signal?: AbortSignal,
    assets?: Record<string, { type: "image"; format: "png"; data_base64: string }>,
  ) {
    const start = performance.now();
    try {
      const request = { model: MODEL_ID, questions, state, ...(assets && { assets }) };
      // SDK 0.6.0 forwards JSON fields unchanged, while its declarations predate the documented Box type.
      const { data, requestId } = await this.client.systemOne(request as unknown as SystemOneRequest, {
        signal,
        headers: assets ? { "TypeSafe-Danger-Zone-Images": "true" } : undefined,
      }).withResponse();

      console.info("[TrialProof] Jev model", { stage, model: data?.model, requestId });
      if (data?.model !== MODEL_ID) throw new Error("Jev returned a model other than the pinned model");
      if (!isTokenCount(data.usage?.input_tokens) || !isTokenCount(data.usage?.output_tokens)) {
        throw new Error("Invalid Jev token usage");
      }
      for (const [id, question] of Object.entries(questions)) {
        if (!validAnswer(question, data.answers?.[id])) throw new Error(`Invalid Jev answer for ${id}`);
      }
      return {
        answers: data.answers as unknown as Answers<Q>,
        call: {
          stage,
          model: data.model,
          requestId: requestId ?? null,
          inputTokens: data.usage.input_tokens,
          outputTokens: data.usage.output_tokens,
          latencyMs: Math.round(performance.now() - start),
        },
      };
    } catch (error) {
      throw new JevRequestError(stage, error);
    }
  }
}
