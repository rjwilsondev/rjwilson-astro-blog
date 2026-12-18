import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reactionKindSchema } from "@rjwilson/shared";
import {
  applyOptimisticToggle,
  emptyReactionBarState,
  reactionBarStateFromResponse,
  reactionButtonViews,
  reactionKinds,
  reactionsApiBase,
} from "./reactions.ts";

describe("reaction allowlist", () => {
  it("matches the shared reaction kinds", () => {
    assert.deepEqual([...reactionKinds], reactionKindSchema.options);
  });
});

describe("reactionsApiBase", () => {
  it("is a no-op when the public base URL is unset", () => {
    assert.equal(reactionsApiBase(undefined), null);
    assert.equal(reactionsApiBase(null), null);
    assert.equal(reactionsApiBase("  "), null);
    assert.equal(reactionsApiBase("not a url"), null);
  });

  it("returns the origin and drops a trailing slash", () => {
    assert.equal(
      reactionsApiBase("http://127.0.0.1:8787/"),
      "http://127.0.0.1:8787",
    );
    assert.equal(
      reactionsApiBase("https://api.rjwilson.dev"),
      "https://api.rjwilson.dev",
    );
  });
});

describe("reaction bar state", () => {
  it("fills missing kinds with zero and keeps allowlist order", () => {
    const state = reactionBarStateFromResponse({
      counts: [{ kind: "insight", count: 2 }],
      active: ["insight", "insight"],
    });
    assert.deepEqual(state, {
      counts: { like: 0, love: 0, celebrate: 0, insight: 2 },
      active: ["insight"],
    });
    const views = reactionButtonViews(state ?? emptyReactionBarState());
    assert.equal(views[3]?.pressed, true);
    assert.equal(views[3]?.ariaLabel, "Insight, 2");
    assert.equal(views[0]?.count, 0);
  });

  it("rejects a kind outside the allowlist and a negative count", () => {
    assert.equal(
      reactionBarStateFromResponse({
        counts: [{ kind: "upvote", count: 1 }],
        active: [],
      }),
      null,
    );
    assert.equal(
      reactionBarStateFromResponse({
        counts: [{ kind: "like", count: -1 }],
        active: [],
      }),
      null,
    );
  });

  it("toggles on and off without changing the previous snapshot", () => {
    const previous = emptyReactionBarState();
    const on = applyOptimisticToggle(previous, "like");
    assert.deepEqual(on.counts.like, 1);
    assert.deepEqual(on.active, ["like"]);
    assert.equal(previous.counts.like, 0);
    assert.deepEqual(previous.active, []);

    const off = applyOptimisticToggle(on, "like");
    assert.deepEqual(off, emptyReactionBarState());
    const view = reactionButtonViews(off)[0];
    assert.equal(view?.pressed, false);
    assert.equal(view?.ariaLabel, "Like, 0");
  });

  it("does not drive a count below zero when rolling a stale active kind off", () => {
    const stale = emptyReactionBarState();
    stale.active = ["celebrate"];
    const next = applyOptimisticToggle(stale, "celebrate");
    assert.equal(next.counts.celebrate, 0);
    assert.deepEqual(next.active, []);
  });
});
