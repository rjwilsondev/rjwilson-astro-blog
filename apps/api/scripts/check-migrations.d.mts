export interface MigrationRange {
  name: string;
  min: number;
  max: number;
}

export interface CheckedMigration {
  name: string;
  number: number;
  range: string | null;
}

export const MIGRATION_RANGES: MigrationRange[];

export function rangeFor(number: number): MigrationRange | undefined;

export function checkMigrationNames(filenames: string[]): {
  ok: boolean;
  errors: string[];
  migrations: CheckedMigration[];
};

export function editedMigrationErrors(nameStatus: string): string[];

export function listMigrationFiles(directory: string): string[];
