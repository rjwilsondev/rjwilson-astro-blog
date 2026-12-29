import type { Repositories } from "./ports/repositories.ts";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    repos?: Repositories;
    accessEmail?: string | null;
  };
};
