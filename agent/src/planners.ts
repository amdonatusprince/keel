// Model providers for Melo's treasurer. Each planner keeps its own
// conversation, so a rejection from the risk engine becomes the next turn.
//
// Which model proposes doesn't change Melo's safety: nothing moves unless the
// risk engine can prove the move keeps VaR inside the policy.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI, type Content } from "@google/genai";
import OpenAI from "openai";
import { z } from "zod";

export const Proposal = z.object({
  target: z.number().int().describe("Index of the allocation target"),
  amount_kusd: z.number().int().describe("Whole KUSD to move from idle funds to the target"),
  reasoning: z.string().describe("Two or three sentences a treasury committee can read"),
});
export type Proposal = z.infer<typeof Proposal>;

export type PlannerOptions = { system: string; model?: string; effort: string };

export interface Planner {
  name: string;
  /** Send one user turn (state or rejection feedback); get one proposal. */
  propose(userTurn: string): Promise<Proposal>;
}

class ClaudePlanner implements Planner {
  private client = new Anthropic();
  private messages: Anthropic.Beta.BetaMessageParam[] = [];
  private opts: PlannerOptions;
  private model: string;
  name: string;

  constructor(opts: PlannerOptions) {
    this.opts = opts;
    this.model = opts.model ?? "claude-opus-5-5";
    this.name = `Claude (${this.model})`;
  }

  async propose(userTurn: string): Promise<Proposal> {
    this.messages.push({ role: "user", content: userTurn });
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: this.opts.system,
      messages: this.messages,
      output_config: {
        effort: this.opts.effort as "low" | "medium" | "high",
        format: betaZodOutputFormat(Proposal),
      },
    });
    if (response.stop_reason === "refusal") throw new Error("model declined to propose");
    const p = response.parsed_output;
    if (!p) throw new Error(`no parseable proposal (stop_reason ${response.stop_reason})`);
    this.messages.push({ role: "assistant", content: response.content });
    return p;
  }
}

class GeminiPlanner implements Planner {
  private ai = new GoogleGenAI({}); // reads GEMINI_API_KEY (or GOOGLE_API_KEY)
  private contents: Content[] = [];
  private opts: PlannerOptions;
  private model: string;
  name: string;

  constructor(opts: PlannerOptions) {
    this.opts = opts;
    this.model = opts.model ?? process.env.GEMINI_MODEL ?? "gemini-3.8-flash";
    this.name = `Gemini (${this.model})`;
  }

  async propose(userTurn: string): Promise<Proposal> {
    this.contents.push({ role: "user", parts: [{ text: userTurn }] });
    const { $schema: _, ...schema } = z.toJSONSchema(Proposal) as Record<string, unknown>;
    let response;
    try {
      response = await this.ai.models.generateContent({
        model: this.model,
        contents: this.contents,
        config: {
          systemInstruction: this.opts.system,
          responseMimeType: "application/json",
          responseJsonSchema: schema,
        },
      });
    } catch (e) {
      throw new Error(`${this.name} failed: ${(e as Error).message}\n${await this.modelHint()}`);
    }
    const text = response.text ?? "";
    // Validate strictly: the schema constrains generation, zod checks the result.
    const parsed = Proposal.safeParse(JSON.parse(text || "null"));
    if (!parsed.success) throw new Error(`unparseable proposal from ${this.name}: ${text}`);
    this.contents.push({ role: "model", parts: [{ text }] });
    return parsed.data;
  }

  /** On a model error, list the Gemini models this key can use. */
  private async modelHint(): Promise<string> {
    try {
      const names: string[] = [];
      for await (const m of await this.ai.models.list()) {
        if (m.name?.includes("gemini")) names.push(m.name.replace("models/", ""));
      }
      return `Models available to this key: ${names.join(", ")}. Pick one with --model.`;
    } catch {
      return "Check GEMINI_API_KEY and the model name (--model).";
    }
  }
}

/** OpenAI, or any OpenAI-compatible endpoint (OpenRouter). */
class OpenAIPlanner implements Planner {
  private client: OpenAI;
  private messages: OpenAI.Chat.ChatCompletionMessageParam[];
  private model: string;
  name: string;

  constructor(opts: PlannerOptions, kind: "openai" | "openrouter") {
    if (kind === "openrouter") {
      // Any model on OpenRouter, e.g. --model anthropic/claude-opus-5-5 or google/...
      this.client = new OpenAI({
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: process.env.OPENROUTER_API_KEY,
      });
      this.model = opts.model ?? process.env.OPENROUTER_MODEL ?? "openrouter/auto";
      this.name = `OpenRouter (${this.model})`;
    } else {
      this.client = new OpenAI(); // reads OPENAI_API_KEY
      this.model = opts.model ?? process.env.OPENAI_MODEL ?? "gpt-5";
      this.name = `OpenAI (${this.model})`;
    }
    this.messages = [{ role: "system", content: opts.system }];
  }

  async propose(userTurn: string): Promise<Proposal> {
    this.messages.push({ role: "user", content: userTurn });
    const { $schema: _, ...schema } = z.toJSONSchema(Proposal) as Record<string, unknown>;
    let completion;
    try {
      completion = await this.client.chat.completions.create({
        model: this.model,
        messages: this.messages,
        response_format: {
          type: "json_schema",
          json_schema: { name: "proposal", strict: true, schema },
        },
      });
    } catch (e) {
      throw new Error(`${this.name} failed: ${(e as Error).message}\n${await this.modelHint()}`);
    }
    const msg = completion.choices[0]?.message;
    if (msg?.refusal) throw new Error(`model declined to propose: ${msg.refusal}`);
    const text = msg?.content ?? "";
    const parsed = Proposal.safeParse(JSON.parse(text || "null"));
    if (!parsed.success) throw new Error(`unparseable proposal from ${this.name}: ${text}`);
    this.messages.push({ role: "assistant", content: text });
    return parsed.data;
  }

  private async modelHint(): Promise<string> {
    try {
      const ids: string[] = [];
      for await (const m of this.client.models.list()) ids.push(m.id);
      return `Some models available: ${ids.slice(0, 40).join(", ")}. Pick one with --model.`;
    } catch {
      return "Check the API key and the model name (--model).";
    }
  }
}

const KEYS: Record<string, string[]> = {
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
};

/** Load agent/.env, then the repo's .env (both git-ignored), if present.
 *  Variables already set in the shell win. */
export function loadDotEnv() {
  for (const rel of ["../.env", "../../.env"]) {
    try {
      process.loadEnvFile(new URL(rel, import.meta.url));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
}

export function makePlanner(provider: string, opts: PlannerOptions): Planner {
  loadDotEnv();
  const keys = KEYS[provider];
  if (keys && !keys.some((k) => process.env[k])) {
    throw new Error(`--provider ${provider} needs ${keys.join(" or ")} set in the environment`);
  }
  switch (provider) {
    case "claude":
      return new ClaudePlanner(opts);
    case "gemini":
      return new GeminiPlanner(opts);
    case "openai":
      return new OpenAIPlanner(opts, "openai");
    case "openrouter":
      return new OpenAIPlanner(opts, "openrouter");
    default:
      throw new Error(`unknown provider "${provider}" (use claude, gemini, openai or openrouter)`);
  }
}
