import { describe, expect, it } from "vitest";
import {
  MIGRATION_RANGES,
  checkMigrationNames,
  editedMigrationErrors,
  listMigrationFiles,
} from "../scripts/check-migrations.mjs";

describe("migration ranges", () => {
  it("reserves a range for each feature and leaves gaps legal", () => {
    expect(MIGRATION_RANGES.map((range) => range.name)).toEqual([
      "foundation",
      "comments",
      "contact",
      "reactions",
      "views",
      "cross-feature",
    ]);
    const gapped = checkMigrationNames([
      "0001_foundation_baseline.sql",
      "0005_foundation_followup.sql",
      "0100_comments_init.sql",
      "0200_contact_init.sql",
      "0300_reactions_init.sql",
      "0400_views_init.sql",
      "0900_cross_feature.sql",
    ]);
    expect(gapped.ok).toBe(true);
    expect(gapped.migrations.map((migration) => migration.number)).toEqual([
      1, 5, 100, 200, 300, 400, 900,
    ]);
  });

  it("rejects duplicates, bad names, and numbers outside the ranges", () => {
    const checked = checkMigrationNames([
      "0001_foundation_baseline.sql",
      "0001_other.sql",
      "10_missing_padding.sql",
      "0500_unreserved.sql",
      "0199_comments_ok.sql",
    ]);
    expect(checked.ok).toBe(false);
    expect(checked.errors.join("\n")).toMatch(/duplicate number 0001/);
    expect(checked.errors.join("\n")).toMatch(/10_missing_padding/);
    expect(checked.errors.join("\n")).toMatch(/0500_unreserved/);
  });

  it("rejects edits, deletions, and renames of existing files", () => {
    const errors = editedMigrationErrors(
      [
        "M\tapps/api/migrations/0001_foundation_baseline.sql",
        "D\tapps/api/migrations/0100_comments_init.sql",
        "R100\tapps/api/migrations/0200_contact_old.sql",
        "A\tapps/api/migrations/0300_reactions_init.sql",
      ].join("\n"),
    );
    expect(errors).toHaveLength(3);
    expect(errors.join("\n")).toMatch(/0001_foundation_baseline.sql/);
    expect(errors.join("\n")).toMatch(/0100_comments_init.sql/);
    expect(errors.join("\n")).toMatch(/0200_contact_old.sql/);
    expect(errors.join("\n")).not.toMatch(/0300_reactions_init.sql/);
  });

  it("accepts the migrations that ship with the foundation", () => {
    const checked = checkMigrationNames(listMigrationFiles("migrations"));
    expect(checked.ok).toBe(true);
    expect(checked.migrations[0]).toMatchObject({
      name: "0001_foundation_baseline.sql",
      range: "foundation",
    });
  });
});
