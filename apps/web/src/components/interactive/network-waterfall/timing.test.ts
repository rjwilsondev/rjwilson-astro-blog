import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { REQUESTS } from "./dataset.ts";
import {
  activeRequestsAt,
  bytesTransferredAt,
  clampTooltip,
  clampWindow,
  filterRequests,
  firstRoundTripTime,
  FIRST_RTT_BYTES,
  milestones,
  panWindow,
  phaseTotal,
  responseStart,
  scalePhases,
  scheduleRequests,
  spanEnd,
  THROTTLES,
  zoomWindow,
  type ThrottleProfile,
  type WaterfallRequest,
} from "./timing.ts";

const slow: ThrottleProfile = {
  id: "slow-3g",
  label: "Slow 3G",
  latency: 12,
  bandwidth: 28,
  queue: 3,
};

function request(
  overrides: Partial<WaterfallRequest> & Pick<WaterfallRequest, "id">,
): WaterfallRequest {
  return {
    name: overrides.id,
    url: `https://example.test/${overrides.id}`,
    status: 200,
    statusText: "OK",
    protocol: "h3",
    priority: "High",
    type: "other",
    transferBytes: 1000,
    decodedBytes: 2000,
    initiator: "test",
    discoverDelay: 0,
    contentType: "text/plain",
    cache: "miss",
    requestHeaders: [],
    responseHeaders: [],
    timings: { queued: 10, dns: 10, tcp: 10, tls: 10, ttfb: 10, download: 50 },
    ...overrides,
  };
}

describe("phase totals and throttle scaling", () => {
  it("sums every phase", () => {
    assert.equal(
      phaseTotal({
        queued: 2,
        dns: 12,
        tcp: 16,
        tls: 28,
        ttfb: 36,
        download: 12,
      }),
      106,
    );
  });

  it("scales latency phases and download independently", () => {
    const scaled = scalePhases(
      { queued: 2, dns: 10, tcp: 10, tls: 10, ttfb: 10, download: 5 },
      slow,
    );
    assert.equal(scaled.queued, 6);
    assert.equal(scaled.dns, 120);
    assert.equal(scaled.tcp, 120);
    assert.equal(scaled.tls, 120);
    assert.equal(scaled.ttfb, 120);
    assert.equal(scaled.download, 140);
    assert.equal(phaseTotal(scaled), 6 + 120 * 4 + 140);
  });

  it("stretches DNS, TLS, TTFB, and download on the blog dataset", () => {
    const fiber = scheduleRequests(REQUESTS, THROTTLES.fiber);
    const mobile = scheduleRequests(REQUESTS, THROTTLES["slow-3g"]);
    const fiberDoc = fiber.find((row) => row.id === "document");
    const slowDoc = mobile.find((row) => row.id === "document");
    const fiberHero = fiber.find((row) => row.id === "hero");
    const slowHero = mobile.find((row) => row.id === "hero");
    assert.ok(fiberDoc && slowDoc && fiberHero && slowHero);
    assert.equal(
      slowDoc.scaled.dns,
      fiberDoc.scaled.dns * THROTTLES["slow-3g"].latency,
    );
    assert.equal(
      slowDoc.scaled.tls,
      fiberDoc.scaled.tls * THROTTLES["slow-3g"].latency,
    );
    assert.equal(
      slowDoc.scaled.ttfb,
      fiberDoc.scaled.ttfb * THROTTLES["slow-3g"].latency,
    );
    assert.equal(
      slowHero.scaled.download,
      fiberHero.scaled.download * THROTTLES["slow-3g"].bandwidth,
    );
    assert.ok(spanEnd(mobile) > spanEnd(fiber) * 5);
  });
});

describe("schedule, active requests, and filtering", () => {
  it("starts a child when its initiator response starts", () => {
    const rows = scheduleRequests(
      [
        request({ id: "parent", discoverDelay: 0 }),
        request({
          id: "child",
          dependsOn: "parent",
          discoverDelay: 5,
          timings: { queued: 0, dns: 0, tcp: 0, tls: 0, ttfb: 4, download: 6 },
        }),
      ],
      THROTTLES.fiber,
    );
    const parent = rows[0];
    const child = rows[1];
    assert.ok(parent && child);
    assert.equal(child.start, responseStart(parent) + 5);
    assert.equal(parent.start, 0);
  });

  it("moves the child later when latency stretches the parent", () => {
    const requests = [
      request({ id: "parent" }),
      request({ id: "child", dependsOn: "parent", discoverDelay: 5 }),
    ];
    const fiber = scheduleRequests(requests, THROTTLES.fiber);
    const mobile = scheduleRequests(requests, slow);
    const fiberChild = fiber[1];
    const slowChild = mobile[1];
    assert.ok(fiberChild && slowChild);
    assert.ok(slowChild.start > fiberChild.start);
  });

  it("rejects an initiator that has not been scheduled", () => {
    assert.throws(
      () =>
        scheduleRequests(
          [request({ id: "child", dependsOn: "missing" })],
          THROTTLES.fiber,
        ),
      /Missing initiator/,
    );
  });

  it("treats the end timestamp as exclusive", () => {
    const rows = scheduleRequests(
      [
        request({
          id: "only",
          timings: {
            queued: 0,
            dns: 0,
            tcp: 0,
            tls: 0,
            ttfb: 0,
            download: 100,
          },
        }),
      ],
      THROTTLES.fiber,
    );
    assert.deepEqual(
      activeRequestsAt(rows, 0).map((row) => row.id),
      ["only"],
    );
    assert.deepEqual(
      activeRequestsAt(rows, 99).map((row) => row.id),
      ["only"],
    );
    assert.deepEqual(activeRequestsAt(rows, 100), []);
  });

  it("finds the blog requests in flight at 100 ms on fiber", () => {
    const rows = scheduleRequests(REQUESTS, THROTTLES.fiber);
    assert.deepEqual(
      activeRequestsAt(rows, 100).map((row) => row.id),
      ["document", "css", "geist"],
    );
    const doc = rows.find((row) => row.id === "document");
    assert.ok(doc);
    const bytes = bytesTransferredAt(rows, 100);
    assert.equal(bytes, doc.transferBytes * 0.5);
  });

  it("filters by resource type without dropping the All set", () => {
    assert.equal(filterRequests(REQUESTS, "all").length, REQUESTS.length);
    assert.deepEqual(
      filterRequests(REQUESTS, "font").map((row) => row.id),
      ["geist", "fraunces"],
    );
    assert.deepEqual(
      filterRequests(REQUESTS, "script").map((row) => row.id),
      ["island", "runtime"],
    );
    assert.equal(filterRequests(REQUESTS, "image").length, 2);
  });
});

describe("panning, zooming, and clamping", () => {
  it("pans inside the span and clamps at both edges", () => {
    assert.deepEqual(panWindow({ start: 0, end: 100 }, 50, 200, 40), {
      start: 50,
      end: 150,
    });
    assert.deepEqual(panWindow({ start: 0, end: 100 }, 500, 200, 40), {
      start: 100,
      end: 200,
    });
    assert.deepEqual(panWindow({ start: 50, end: 150 }, -1000, 200, 40), {
      start: 0,
      end: 100,
    });
  });

  it("zooms around an anchor and refuses a window wider than the span", () => {
    assert.deepEqual(zoomWindow({ start: 0, end: 200 }, 2, 0.5, 200, 40), {
      start: 50,
      end: 150,
    });
    assert.deepEqual(zoomWindow({ start: 0, end: 200 }, 0.5, 0.5, 200, 40), {
      start: 0,
      end: 200,
    });
    assert.deepEqual(zoomWindow({ start: 0, end: 200 }, 100, 0.5, 200, 40), {
      start: 80,
      end: 120,
    });
  });

  it("keeps a minimum width when the requested window is tiny", () => {
    assert.deepEqual(clampWindow({ start: 10, end: 12 }, 200, 40), {
      start: 10,
      end: 50,
    });
  });

  it("clamps a tooltip inside the container", () => {
    const flipped = clampTooltip(300, 40, 120, 80, 320, 200);
    assert.ok(flipped.x >= 8);
    assert.ok(flipped.x + 120 <= 320 - 8);
    assert.ok(flipped.y >= 8);
    const shiftedUp = clampTooltip(20, 180, 100, 80, 320, 200);
    assert.ok(shiftedUp.y + 80 <= 200 - 8);
  });
});

describe("blog-post dataset", () => {
  it("models a realistic post load", () => {
    assert.ok(REQUESTS.length >= 10 && REQUESTS.length <= 12);
    const types = new Set(REQUESTS.map((row) => row.type));
    for (const type of ["doc", "font", "image", "script", "other"]) {
      assert.ok(types.has(type), type);
    }
    assert.ok(REQUESTS.some((row) => row.status === 304));
    assert.ok(REQUESTS.some((row) => row.status === 200));
    assert.ok(REQUESTS.some((row) => row.protocol === "h3"));
    assert.ok(REQUESTS.some((row) => row.protocol === "h2"));
    assert.ok(REQUESTS.some((row) => row.name.endsWith(".woff2")));
    assert.ok(REQUESTS.some((row) => row.name.endsWith(".avif")));
    assert.ok(REQUESTS.some((row) => row.name.endsWith(".svg")));
    const doc = REQUESTS.find((row) => row.id === "document");
    assert.ok(doc);
    assert.ok(doc.transferBytes > FIRST_RTT_BYTES);

    const rows = scheduleRequests(REQUESTS, THROTTLES.fiber);
    const scheduledDoc = rows[0];
    assert.ok(scheduledDoc);
    const rtt = firstRoundTripTime(scheduledDoc);
    assert.ok(rtt > responseStart(scheduledDoc));
    assert.ok(rtt < scheduledDoc.end);

    const marks = milestones(rows);
    const byId = Object.fromEntries(marks.map((mark) => [mark.id, mark.time]));
    assert.ok(byId.fcp !== undefined && byId.dcl !== undefined);
    assert.ok(byId.lcp !== undefined && byId.load !== undefined);
    assert.ok(byId.fcp <= byId.dcl);
    assert.ok(byId.lcp <= byId.load);
    assert.ok(byId.load <= spanEnd(rows));
  });
});
