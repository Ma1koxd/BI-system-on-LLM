import { z } from "zod/mini";

const cellSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const configSchema = z.object({
  mode: z.enum(["llm", "demo"]),
  model: z.string()
});

const filtersSchema = z.object({
  count: z.int(),
  line: z.string(),
  machine: z.string(),
  shift: z.string(),
  status: z.string(),
  defect: z.string(),
  since: z.string(),
  until: z.string(),
  offset: z.int(),
  view: z.string(),
  metric: z.string(),
  compare: z.string(),
  lag: z.boolean(),
  top: z.int(),
  min: z.int(),
  threshold: z.number(),
  grain: z.enum(["shift", "hour"]),
  tool: z.string(),
  basis: z.string()
});

const kpisSchema = z.object({
  good: z.number(),
  plan: z.number(),
  bad: z.number(),
  rate: z.nullable(z.number()),
  down: z.number(),
  load: z.nullable(z.number())
});

const seriesPointSchema = z.object({
  tick: z.int(),
  label: z.string(),
  actual: z.nullable(z.number()),
  plan: z.nullable(z.number()),
  previous: z.nullable(z.number()),
  downtime: z.number()
});

export const reportSchema = z.object({
  schema_version: z.literal("1.0"),
  tool: z.string(),
  mode: z.enum(["direct", "llm"]),
  model: z.string(),
  filters: filtersSchema,
  metric_label: z.string(),
  unit: z.string(),
  kpis: kpisSchema,
  table: z.object({
    columns: z.array(z.object({ key: z.string(), label: z.string(), unit: z.string() })),
    rows: z.array(z.record(z.string(), cellSchema))
  }),
  series: z.array(seriesPointSchema),
  facts: z.array(z.string()),
  summary: z.string(),
  recommendations: z.array(z.string())
});

export const clarificationTopicSchema = z.enum(["period", "equipment", "metric", "scope"]);

export type Cell = z.infer<typeof cellSchema>;
export type Config = z.infer<typeof configSchema>;
export type Filters = z.infer<typeof filtersSchema>;
export type Kpis = z.infer<typeof kpisSchema>;
export type Report = z.infer<typeof reportSchema>;
export type ClarificationTopic = z.infer<typeof clarificationTopicSchema>;

export interface ClarificationAnswer {
  topic: ClarificationTopic;
  answer: string;
}

export interface ChatRequest {
  question: string;
  context: Partial<Filters>;
  clarifications?: ClarificationAnswer[];
}

export interface Message {
  role: "user" | "bot";
  text: string;
  tips?: string[];
}
