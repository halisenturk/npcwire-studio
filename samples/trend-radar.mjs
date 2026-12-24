// Trend radar: what is rising now, not what was big last month.
//
// Total views favour old videos. The radar compares each recent video with two fairer yardsticks:
//   - views per hour since it was published;
//   - how many times it beats the median of its own channel (a small channel's hit counts as much as a big one's).
//
//   export YOUTUBE_API_KEY=...            YouTube Data API v3, official
//   node trend-radar.mjs watchlist.json --days=7 --match="my game"
//   watchlist.json: [{ "name": "Some channel", "id": "UC..." }]
//
// Cost: three units per channel, out of the 10,000 the API gives per day. Search is not used here: it has its own small quota.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const median = (values) => {
  const v = [...values].sort((a, b) => a - b), mid = v.length >> 1;
  return v.length ? (v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2) : 0;
};

/** Adds hours, viewsPerHour and timesMedian. The median uses videos older than 72 h: younger ones are still growing. */
export function score(videos, now = Date.now()) {
  const aged = videos.map((v) => ({ ...v, hours: Math.max(1, (now - Date.parse(v.publishedAt)) / 36e5) }));
  const usual = median(aged.filter((v) => v.hours > 72).map((v) => v.views));
  return aged.map((v) => ({ ...v, viewsPerHour: Math.round(v.views / v.hours), timesMedian: usual ? +(v.views / usual).toFixed(1) : null }));
}

async function api(path, params) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: process.env.YOUTUBE_API_KEY })}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);   // the address is left out: it contains the key
  return res.json();
}

/** The last 50 uploads of a channel. "UC..." is the channel, "UU..." the playlist of its uploads. */
async function uploads(channelId) {
  const list = await api("playlistItems", { part: "contentDetails", playlistId: "UU" + channelId.slice(2), maxResults: 50 });
  const ids = list.items.map((i) => i.contentDetails.videoId).join(",");
  const { items } = await api("videos", { part: "snippet,statistics", id: ids });
  return items.map((v) => ({ id: v.id, title: v.snippet.title, publishedAt: v.snippet.publishedAt, views: Number(v.statistics.viewCount ?? 0) }));
}

async function main() {
  const option = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const watchlist = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const match = option("match", "").toLowerCase(), days = Number(option("days", 7));
  const found = await Promise.allSettled(watchlist.map(async ({ name, id }) =>
    score((await uploads(id)).filter((v) => v.title.toLowerCase().includes(match))).map((v) => ({ ...v, channel: name }))));
  found.forEach((r, i) => r.status === "rejected" && console.error(`! ${watchlist[i].name}: ${r.reason.message}`));   // one dead channel must not stop the rest
  const rising = found.flatMap((r) => r.value ?? []).filter((v) => v.hours <= days * 24 && v.timesMedian >= 1.5);
  for (const v of rising.sort((a, b) => b.timesMedian - a.timesMedian).slice(0, 25))
    console.log(`${String(v.timesMedian).padStart(5)}x ${String(v.viewsPerHour).padStart(7)}/h  ${v.title.slice(0, 80)}  (${v.channel})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2] || !process.env.YOUTUBE_API_KEY) { console.error("usage: YOUTUBE_API_KEY=... node trend-radar.mjs watchlist.json [--days=7] [--match=words]"); process.exit(1); }
  await main();
}
