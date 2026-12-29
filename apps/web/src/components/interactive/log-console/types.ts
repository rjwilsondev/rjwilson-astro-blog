export const LEVELS = ["DEBUG", "INFO", "WARN", "ERROR"] as const;

export type Level = (typeof LEVELS)[number];

export type FieldValue = string | number | boolean | null;

export type Fields = Record<string, FieldValue>;

export interface LogEntry {
  id: string;
  ts: string;
  level: Level;
  service: string;
  traceId: string;
  message: string;
  fields: Fields;
}

export type PresetId = "normal" | "retry-storm" | "db-timeout";

export interface Preset {
  id: PresetId;
  label: string;
  detail: string;
  entries: readonly LogEntry[];
}
