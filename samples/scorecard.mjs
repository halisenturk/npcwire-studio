// Scorecard: every post measured at the same ages (24 h, 72 h, 7 days), so posts from different days can be compared.
//
// The counters are read about twice a day, never exactly 24 hours after a post. The value at a given age is
// interpolated between the two readings around it, and left empty when they are too far apart: no reading, no number.
//
//   node scorecard.mjs      runs the checks at the bottom
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const HOUR = 36e5, MAX_GAP = 30 * HOUR;

/** readings: [{ at: ms, views }] in any order → views at `age` hours, or null */
export function viewsAt(postedAt, readings, age) {
  const target = postedAt + age * HOUR;
  const points = [{ at: postedAt, views: 0 }, ...readings.filter((r) => r.at > postedAt).sort((a, b) => a.at - b.at)];
  const i = points.findIndex((p) => p.at >= target);
  if (i < 1 || points[i].at - points[i - 1].at > MAX_GAP) return null;
  const [a, b] = [points[i - 1], points[i]];
  return Math.round(a.views + ((b.views - a.views) * (target - a.at)) / (b.at - a.at));
}

/** One line per post. Younger than 72 h: no verdict, because search-driven videos keep growing on day two and three. */
export function scorecard(posts, now = Date.now()) {
  return posts.map(({ name, postedAt, readings }) => ({
    name, h24: viewsAt(postedAt, readings, 24), h72: viewsAt(postedAt, readings, 72), d7: viewsAt(postedAt, readings, 168),
    verdict: now - postedAt < 72 * HOUR ? "wait" : "ready",
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = (h, views) => ({ at: h * HOUR, views });
  assert.equal(viewsAt(0, [at(20, 200), at(28, 280)], 24), 240);       // between two readings
  assert.equal(viewsAt(0, [at(28, 280), at(20, 200)], 24), 240);       // order does not matter
  assert.equal(viewsAt(0, [at(10, 100), at(60, 600)], 24), null);      // 50 hours without a reading: do not guess
  assert.equal(viewsAt(0, [at(20, 200)], 24), null);                   // not that old yet
  assert.equal(scorecard([{ name: "a", postedAt: 0, readings: [] }], 71 * HOUR)[0].verdict, "wait");
  console.log("ok");
}
