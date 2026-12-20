declare module "node:fs" {
  export function readFileSync(path: URL | string, encoding: "utf8"): string;
  export function readdirSync(path: string): string[];
  export function statSync(path: string): { isDirectory(): boolean };
}

declare module "node:path" {
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function dirname(path: string): string;
  export function relative(from: string, to: string): string;
}

declare module "node:url" {
  export function fileURLToPath(url: URL | string): string;
}

interface ImportMeta {
  url: string;
}

declare module "node:sqlite" {
  interface StatementSync {
    run(...params: Array<string | number | null | bigint>): {
      changes: number;
    };
    all(
      ...params: Array<string | number | null | bigint>
    ): Record<string, unknown>[];
    get(
      ...params: Array<string | number | null | bigint>
    ): Record<string, unknown> | undefined;
  }

  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
