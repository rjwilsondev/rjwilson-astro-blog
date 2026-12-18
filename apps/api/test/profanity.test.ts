import { describe, expect, it } from "vitest";
import {
  PassthroughProfanityFilter,
  WordListProfanityFilter,
} from "../src/lib/profanity.ts";

const filter = new WordListProfanityFilter();

describe("word list profanity filter", () => {
  it("allows clean text, including allowlisted lookalikes", () => {
    expect(
      filter.inspect("Hello from Scunthorpe and a classic assembly."),
    ).toEqual({
      action: "allow",
      matches: [],
    });
    expect(new PassthroughProfanityFilter().inspect("shit")).toEqual({
      action: "allow",
      matches: [],
    });
  });

  it("blocks obfuscated profanity and flags milder words", () => {
    expect(filter.inspect("what the f.u.c.k")).toEqual({
      action: "block",
      matches: ["fuck"],
    });
    expect(filter.inspect("sh1t happens")).toMatchObject({ action: "block" });
    expect(filter.inspect("fuuuuck")).toMatchObject({
      action: "block",
      matches: ["fuck"],
    });
    expect(filter.inspect("fúck")).toMatchObject({ action: "block" });
    expect(filter.inspect("what the hell")).toEqual({
      action: "flag",
      matches: ["hell"],
    });
  });
});
