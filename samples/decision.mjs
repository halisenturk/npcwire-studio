#!/usr/bin/env node
// "Decision screen": split-screen choice video, own look (torn paper, print dots, paper labels), no template font/colour word.
// Colour code is always the same: option A = yellow ink, option B = blue ink. The side being explained turns from print to full colour.
// 24 Dec: side "full" = full-screen story shot; scene.img {image,x,y} (or a list: shown one after the other) = own picture for that scene (stays on its side until the next one); spoken captions from voice.json (scene.cap overrides); a.from = first clip frame to use (skips a dark start).
// Moving game footage (24 Dec): img item or side a/b with "shot": "<id>" from shots.json (official Rockstar trailers, 4K) instead of "image"; optional from (s into the shot), speed, x, y, zoom, still (0-1, frame used on the slides). Plays once, then holds.
// Usage: node pipeline/social/decision.mjs <video-dir> [--stills <out-dir> | --preview <sheet.jpg> [from to]]   needs decision.json + voice-00..NN,99.wav in the folder
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";
import { spawnSync } from "node:child_process";
import { Resvg } from "@resvg/resvg-js"; import sharp from "sharp"; import ffmpeg from "ffmpeg-static";
import { ROOT } from "./render.mjs";
const W = 1080, H = 1920, FPS = +(process.env.FPS || 60), IW = 1700;
const F = "/usr/share/fonts/opentype/urw-base35/";
const FONT = { fontFiles: [F + "NimbusSansNarrow-Bold.otf", F + "C059-Bold.otf", F + "NimbusSans-Bold.otf"], loadSystemFonts: false, defaultFontFamily: "Nimbus Sans" };
const INK = "#15130f", PAPER = "#f6f1e4", YEL = "#f7c325", BLU = "#7cc4ee", RED = "#d8321f";
// Official originals (4K stills, 1-1.5 s character clips) from rockstargames.com/VI/downloads, kept outside the repo. Falls back to the site's 1600 px copy.
const MEDIA = process.env.MEDIA_DIR || path.join(ROOT, "media");   // official game footage, not included
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
function original(id) {
  const hit = [...walk(MEDIA + "/screenshots"), ...walk(MEDIA + "/artwork")].filter((f) => !/_(ultrawide|tablet|square|portrait|phone)(_[a-z])?\.jpe?g$/i.test(f) && !/with_logos?/i.test(f)).find((f) => path.basename(f).replace(/\.jpe?g$/i, "").replace(/_landscape$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") === id);
  return hit || path.join(ROOT, "public/img/gta6", `${id}-1600.webp`);
}
// Frames of one trailer shot, already scaled and cropped to IW x H (x = subject position in the picture, 0-1).
const SHOTS = () => (SHOTS.L ||= JSON.parse(fs.readFileSync(new URL("./shots.json", import.meta.url), "utf8")));
function shotFrames(g, dirOut, sec) {
  const q = SHOTS()[g.shot]; if (!q) throw new Error("sahne yok: " + g.shot);
  const src = `${MEDIA}/trailers/${q.file}`, [cw, ch, cx, cy] = q.crop || [3840, 2160, 0, 0], hh = 2 * Math.round(H * (g.zoom || q.zoom || 1) / 2), ww = 2 * Math.round(cw / ch * hh / 2), x = g.x ?? q.x ?? 0.5;
  const left = Math.round(clamp(x * ww - IW / 2, 0, ww - IW)), top = Math.round(clamp((g.y ?? q.y ?? 0.5) * hh - H / 2, 0, hh - H)), from = q.start + (g.from || 0), sp = (g.speed ||= clamp((q.end - from) / sec, 0.6, 1)), d = Math.max(0.2, Math.min(q.end - from, sec * sp));
  fs.mkdirSync(dirOut, { recursive: true });
  const r = spawnSync(ffmpeg, ["-loglevel", "error", "-ss", from.toFixed(2), "-t", d.toFixed(2), "-i", src, "-an", "-dn", "-vf", `crop=${cw}:${ch}:${cx}:${cy},scale=${ww}:${hh}:flags=lanczos,crop=${IW}:${H}:${left}:${top}`, "-q:v", "2", "-pix_fmt", "yuvj444p", `${dirOut}/%04d.jpg`], { encoding: "utf8" });
  const L = fs.readdirSync(dirOut).sort().map((n) => `${dirOut}/${n}`); if (!L.length) throw new Error("could not read shot: " + g.shot + " " + r.stderr);
  return { L, focus: (x * ww - left) / IW };
}
const cache = new Map();
const uri = (f) => { if (!cache.has(f)) { if (cache.size > 60) cache.delete(cache.keys().next().value); cache.set(f, "data:image/jpeg;base64," + fs.readFileSync(f).toString("base64")); } return cache.get(f); };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const out3 = (x) => 1 - (1 - clamp(x)) ** 3;
const back = (x) => { x = clamp(x); const c = 1.4; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
const io = (x) => { x = clamp(x); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; };

// Approximate advance widths, enough to size paper labels.
const wOf = (s, size, fam) => { let w = 0; for (const c of s) w += /[ilI.,'!:|]/.test(c) ? 0.29 : /[mwMW]/.test(c) ? 0.86 : c === " " ? 0.27 : /[A-Z]/.test(c) ? 0.70 : 0.56; return w * size * (fam === "n" ? 0.84 : fam === "c" ? 1.13 : 1.0); };
const FAM = { n: "Nimbus Sans Narrow", c: "C059", s: "Nimbus Sans" };
const text = (x, y, s, size, fam, fill, anchor = "start", extra = "") => `<text x="${x}" y="${y}" font-family="${FAM[fam]}" font-weight="bold" font-size="${size}" fill="${fill}" text-anchor="${anchor}" ${extra}>${esc(s)}</text>`;
// Slightly uneven paper label with a hard shadow.
function label({ x, y, s, size, fam = "n", bg = PAPER, fg = INK, rot = 0, anchor = "start", pad = 0.32, k = 1 }) {
  if (k <= 0) return "";
  const lines = Array.isArray(s) ? s : [s]; const tw = Math.max(...lines.map((l) => wOf(l, size, fam))); const p = size * pad, lh = size * 1.06;
  const w = tw + p * 2, hh = lh * lines.length + p * 1.1; const x0 = anchor === "middle" ? -w / 2 : anchor === "end" ? -w : 0;
  const pts = (dx, dy) => `${x0 + dx},${dy + 3} ${x0 + w * 0.5 + dx},${dy} ${x0 + w + dx},${dy + 4} ${x0 + w - 4 + dx},${hh * 0.55 + dy} ${x0 + w + 2 + dx},${hh + dy - 2} ${x0 + w * 0.4 + dx},${hh + dy + 3} ${x0 + 3 + dx},${hh + dy - 1}`;
  const tx = anchor === "middle" ? 0 : anchor === "end" ? -w / 2 : w / 2;
  return `<g transform="translate(${x},${y}) rotate(${rot}) scale(${k})"><polygon points="${pts(9, 11)}" fill="#000" fill-opacity="0.42"/><polygon points="${pts(0, 0)}" fill="${bg}"/>${lines.map((l, i) => text(tx, p * 0.55 + size * 0.80 + i * lh, l, size, fam, fg, "middle")).join("")}</g>`;
}
// Phone notification (states a fact, never an invented quote).
function notif({ y, from, body, sub, tag, k, color }) {
  if (k <= 0) return ""; const x = 70, w = 850, hh = 210, dy = (1 - k) * 420;
  return `<g transform="translate(${x},${y + dy})" opacity="${clamp(k * 2)}"><rect x="8" y="12" width="${w}" height="${hh}" rx="44" fill="#000" fill-opacity="0.45"/><rect width="${w}" height="${hh}" rx="44" fill="#fbfbf9"/>
  <circle cx="104" cy="105" r="62" fill="${color}"/>${text(104, 130, from[0], 76, "c", INK, "middle")}
  ${text(196, 62, from, 36, "s", "#6b675f")}${text(w - 40, 62, "now", 32, "s", "#a19c92", "end")}
  ${text(196, 124, body, 58, "s", INK)}${text(196, 174, sub, 36, "s", "#55514a")}</g>`;
}
const jag = (() => { let s = 77; const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32); return Array.from({ length: 49 }, (_, i) => [i * 42 - 40, (r() - 0.5) * 34, (r() - 0.5) * 16]); })();
const seamX = (cx, y) => cx + (H / 2 - y) * 0.085;

function frame(t, D, A) {
  const { spec, T } = D; const n = T.length - 1; let i = 0; while (i < n - 1 && t >= T[i + 1]) i++;
  const sc = spec.scenes[i], prev = spec.scenes[Math.max(0, i - 1)], lt = t - T[i], dur = T[i + 1] - T[i];
  const SEAM = { a: 905, b: 175, mid: 540, full: 1260 }, NA = A.aC.length;
  // Opening (scene 0): option A fills the screen in full colour and moves; at HIT the paper tears, the screen shakes and splits, then both sides pull the tear back and forth.
  const HIT = D.hit, intro = i === 0, pre = intro && lt < HIT && !D.still, h2 = lt - HIT;
  const tug = intro && !pre && !D.still ? Math.sin((h2 - 0.3) * 2 * Math.PI / 1.25) * clamp((h2 - 0.3) / 0.15) * clamp((dur - lt) / 0.25) : 0;
  const m = intro ? 1 : io(lt / 0.4); let cx = SEAM[prev.side] + (SEAM[sc.side] - SEAM[prev.side]) * m + Math.sin(t * 2.1) * 9 + Math.sin(t * 5.3) * 3;
  if (pre) cx = 1260; else if (intro && !D.still) cx = 1260 + (540 - 1260) * back(h2 / 0.3) + tug * 165;
  const act = (s) => { if (intro) return D.still ? 0 : pre ? (s === "a" ? 1 : 0) : clamp(s === "a" ? Math.max(1 - h2 / 0.25, tug * 1.4) : -tug * 1.4); const on = (z) => (z.side === s || (z.side === "full" && s === "a") ? 1 : 0); return on(prev) + (on(sc) - on(prev)) * m; };
  const colA = act("a"), colB = act("b");
  // A clip plays exactly ONCE (user, 23 Dec: no looping or replay): side A in the opening shot, side B the first time it opens. Then it holds its last frame; only the camera moves.
  const clipFrame = (z) => { const N = A[z + "C"].length; if (N === 1) return 0; if (D.still) return Math.round((N - 1) * (spec[z].still ?? 1)); if (z === "a") return pre ? Math.min(N - 1, lt / HIT * N) : N - 1; const k = spec.scenes.findIndex((q) => q.side === "b"); return k < 0 || t < T[k] ? 0 : Math.min(N - 1, (t - T[k]) * 30 * (spec.b.speed || (spec.b.shot ? 1 : 0.7))); };
  // Picture of a side: its base picture/clip, or the latest scene picture on that side. A full-screen story picture belongs to its own scene only.
  const own = (z) => { if (z === "a" && prev.side === "full" && sc.side !== "full" && m < 0.5) return i - 1; for (let j = i; j > 0; j--) { const q = spec.scenes[j]; if (q.img && (q.side === "full" ? z === "a" && j === i : (q.img[0].on || q.side) === z)) return j; } return -1; };
  const nImg = !intro && sc.img ? sc.img.length : 1, kImg = Math.min(nImg - 1, Math.floor(clamp(lt / dur) * nImg)), li = lt - kImg * dur / nImg;   // li = time since the current picture appeared
  const sub = (j) => (j === i ? kImg : spec.scenes[j].img.length - 1);
  const drift = Math.sin(t * 0.55) * 60, O = intro ? 0 : Math.max(colA, colB);
  const foc = (z, on) => { const j0 = own(z); if (j0 >= 0) return spec.scenes[j0].img[sub(j0)].focus; const q = spec[z], f = q.focus; let g = q.focusOpen ?? f, d = 0; if (q.trackF) { const nn = clipFrame(z), L = q.trackF; let j = 0; while (j < L.length - 2 && nn >= L[j + 1][0]) j++; g = L[j][1] + (L[j + 1][1] - L[j][1]) * clamp((nn - L[j][0]) / Math.max(1, L[j + 1][0] - L[j][0])); d = (g - L.at(-1)[1]) * 0.7; } return f + d + (g - f - d) * on; };
  const wide = pre ? W : Math.min(cx, W), cut = sc.side !== prev.side || (sc.img && !intro); const ax = wide / 2 - foc("a", colA) * IW - drift, bx = (cx + W) / 2 - foc("b", colB) * IW + drift;
  // Slow push-in on every shot plus a punch on each change of side.
  const punch = (d) => 0.10 * Math.exp(-Math.max(0, d) * 5); const zA = 1.03 + (pre ? 0.22 * (1 - out3(lt / HIT)) * (NA === 1 ? 1 : 0.35) : 0) + 0.018 * (intro ? Math.max(0, h2) : nImg > 1 ? li * 2 : lt) + (intro ? (pre ? 0 : punch(h2)) : cut ? punch(li) : 0), zB = 1.03 + 0.018 * lt + (intro ? (pre ? 0 : punch(h2)) : cut ? punch(li) : 0);
  const sh = intro && !pre && !D.still ? 26 * Math.exp(-h2 * 8) : !intro && sc.side !== prev.side ? 9 * Math.exp(-lt * 9) : 0, sx = sh * Math.sin(t * 95), sy = sh * Math.cos(t * 83);
  const cl = (v) => clamp(v, W - IW, 0);
  const ptsL = jag.map(([y, d]) => [seamX(cx, y) + d - 15, y]), ptsR = jag.map(([y, d, e]) => [seamX(cx, y) + d + e + 15, y]);
  const P = (a) => a.map(([x, y]) => `${x.toFixed(1)},${y}`).join(" ");
  const pick = (id) => { const j0 = own(id[0]); if (j0 >= 0) { const L = A[`s${j0}_${sub(j0)}${id[1]}`]; if (!Array.isArray(L)) return L; const g = spec.scenes[j0].img[sub(j0)]; if (D.still) return L[Math.round((L.length - 1) * (g.still ?? 0.5))]; return j0 === i && sub(j0) === kImg && !(prev.side === "full" && sc.side !== "full" && j0 !== i) ? L[Math.min(L.length - 1, Math.floor(li * 30 * (g.speed || 1)))] : L.at(-1); } const L = A[id], N = A[id[0] + "C"].length; if (L.length === 1) return L[0]; return L[Math.min(L.length - 1, Math.floor(clipFrame(id[0])))] || L.at(-1); };
  const zoom = (cx0, z) => `transform="translate(${(cx0 + sx).toFixed(1)},${(800 + sy).toFixed(1)}) scale(${z.toFixed(4)}) translate(${(-cx0).toFixed(1)},-800)"`;
  const im = (id, x, o) => (o > 0.01 ? `<image href="${uri(pick(id))}" x="${x.toFixed(1)}" y="0" width="${IW}" height="${H}" opacity="${o.toFixed(2)}"/>` : "");
  const pop = (d, len = 0.32) => (i === 0 && d === 0 ? 1 : back((lt - d) / len));
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><clipPath id="l"><polygon points="-10,-50 ${P(ptsL)} -10,2000"/></clipPath><clipPath id="r"><polygon points="1090,-50 ${P(ptsR)} 1090,2000"/></clipPath></defs><rect width="${W}" height="${H}" fill="${PAPER}"/>
  <g clip-path="url(#l)"><g ${zoom(wide / 2, zA)}>${colA > 0.99 ? "" : im("aP", cl(ax), 1)}${im("aC", cl(ax), colA)}</g></g><g clip-path="url(#r)"><g ${zoom((cx + W) / 2, zB)}>${colB > 0.99 ? "" : im("bP", cl(bx), 1)}${im("bC", cl(bx), colB)}</g></g>`;
  // Option words: big when the side is open, tucked away when closed.
  const word = (o, side) => { const w = side === "a" ? cx : W - cx; const k = clamp((w - 260) / 280); if (k <= 0 || sc.board || sc.side === "full" || pre || (side === "a" && prev.side === "full" && m < (sc.side === "a" ? 0.5 : 0.9))) return ""; const mid = side === "a" ? seamX(cx, 880) / 2 : (seamX(cx, 880) + W) / 2; const big = 1 + 0.35 * act(side); const size = Math.min(150 * big, (w - 90) / (wOf(o.word, 1, "n") + 0.64)); return label({ x: mid, y: 800 + 100 * O, s: sc.end ? o.end : o.word, size: sc.end ? Math.min(size, (w - 90) / (wOf(o.end, 1, "n") + 0.64)) : size, bg: side === "a" ? YEL : BLU, rot: side === "a" ? -4 : 3, anchor: "middle", k: (0.2 + 0.8 * k) * (intro && !D.still ? (pre ? 0 : back((h2 - (side === "a" ? 0.12 : 0.24)) / 0.22)) * (1 + 0.10 * Math.max(0, side === "a" ? tug : -tug)) : 1 + 0.012 * Math.sin(t * 4 + (side === "a" ? 0 : 2))) }); };
  s += word(spec.a, "a") + word(spec.b, "b");
  const qy = 560 - 88 * (spec.question.length - 1);
  if (!sc.board) s += label({ x: 540, y: qy + (pre ? 560 : intro && !D.still ? 560 * (1 - out3(h2 / 0.25)) : 0), s: spec.question, size: 80, fam: "c", rot: -1.5, anchor: "middle", k: 1 - O }) + label({ x: 540 + (60 + (wOf(spec.where, 40, "s") + 26) / 2 - 540) * O, y: qy + (pre ? 560 : intro && !D.still ? 560 * (1 - out3(h2 / 0.25)) : 0) + 80 * 1.06 * spec.question.length + 44 + (232 - qy - 80 * 1.06 * spec.question.length - 44) * O, s: spec.where, size: 40, fam: "s", bg: INK, fg: PAPER, rot: 1 - O, anchor: "middle" });
  if (sc.notif) s += notif({ y: 1170, ...sc.notif, k: back((lt - 0.55) / 0.45), color: sc.side === "a" ? YEL : BLU });
  if (sc.note) s += label({ x: 80, y: sc.meter ? 1438 : sc.notif ? 1402 : 1170, s: sc.note, size: sc.notif || sc.meter ? 62 : Math.min(96, 760 / wOf(sc.note, 1, "n")), bg: sc.noteBad ? RED : PAPER, fg: sc.noteBad ? "#fff" : INK, rot: -2, k: pop(sc.notif || sc.meter ? Math.min(1.7, dur * 0.5) : 0.2) });
  if (sc.meter) { const k = back((lt - 0.3) / 0.4), v = sc.meter.down ? 1 - io((lt - 0.8) / 1.1) : io((lt - 0.8) / 1.1); s += `<g transform="translate(70,${1170 + (1 - clamp(k)) * 400})" opacity="${clamp(k * 2)}"><rect x="9" y="11" width="850" height="250" fill="#000" fill-opacity="0.42"/><rect width="850" height="250" fill="${PAPER}"/>${text(44, 74, sc.meter.title, 48, "s", INK)}<rect x="44" y="112" width="762" height="40" fill="none" stroke="${INK}" stroke-width="5"/><rect x="50" y="118" width="${(230 + 330 * v).toFixed(0)}" height="28" fill="${sc.meter.down ? RED : BLU}"/><polygon points="${280 + 330 * v},100 ${264 + 330 * v},76 ${296 + 330 * v},76" fill="${RED}"/>${text(44, 212, sc.meter.lo, 42, "s", "#6b675f")}${text(806, 212, sc.meter.hi, 42, "s", INK, "end")}</g>`; }
  if (sc.tape) { const k = out3((lt - 0.15) / 0.35); s += `<g transform="translate(0,1150) rotate(-5 540 60)"><rect x="-60" y="0" width="${1200 * k}" height="150" fill="#000" fill-opacity="0.4" transform="translate(6,12)"/><rect x="-60" y="0" width="${1200 * k}" height="150" fill="${PAPER}"/>${k > 0.95 ? text(500, 104, sc.tape, 88, "n", INK, "middle") : ""}</g>`; }
  if (sc.board) { const k = out3(lt / 0.35); s += `<g transform="translate(0,${(1 - k) * 1500})"><g transform="rotate(-1.2 500 860)"><rect x="82" y="354" width="850" height="960" fill="#000" fill-opacity="0.45"/><rect x="70" y="340" width="850" height="960" fill="${PAPER}"/>${text(120, 450, sc.board.title, 78, "c", INK)}<rect x="120" y="482" width="750" height="7" fill="${INK}"/>` +
      sc.board.rows.map((r, j) => { const y = 620 + j * 225, a = clamp((lt - 0.35 - j * 0.45) / 0.2); return `<g opacity="${a}">${r.hot ? `<rect x="96" y="${y - 88}" width="800" height="178" fill="${YEL}"/>` : ""}${text(120, y, r.t, 82, "n", r.late ? "#8d877b" : INK)}${text(120, y + 56, r.d, 44, "s", r.late ? RED : "#4d4941")}${r.late ? `<rect x="116" y="${y - 32}" width="${wOf(r.t, 82, "n") * clamp((lt - 1.7) / 0.35)}" height="9" fill="${RED}"/>` : ""}</g>`; }).join("") + `</g></g>`; }
  if (sc.ask) s += label({ x: 530, y: 1130, s: sc.ask, size: Math.min(80, 860 / wOf(sc.ask, 1, "c")), fam: "c", rot: -2, anchor: "middle", k: pop(0.12) });
  // Spoken captions, 2-4 words at a time, for viewers without sound. Not on the question and the last shot (their text is already on screen).
  if (!D.still && !intro && !sc.end && D.cap[i] && (i > 1 || lt > 0.3)) { const L = D.cap[i], tot = L.reduce((a, c) => a + c.length + 2, 0), x = clamp((lt - 0.06) / Math.max(0.2, dur - 0.3)) * tot; let a = 0, j = 0; while (j < L.length - 1 && x >= a + L[j].length + 2) a += L[j++].length + 2; const st = 0.06 + a / tot * (dur - 0.3); s += label({ x: 510, y: sc.board ? 1338 : 318, s: L[j], size: Math.min(74, 860 / wOf(L[j], 1, "n")), bg: INK, fg: PAPER, anchor: "middle", k: 0.9 + 0.1 * back((lt - st) / 0.12) }); }
  if (D.still && i === 0) s += label({ x: 540, y: 1290, s: "SWIPE >>", size: 60, bg: INK, fg: PAPER, rot: -2, anchor: "middle" });
  if (intro && !pre && !D.still && h2 < 0.35) s += `<rect width="${W}" height="${H}" fill="#fff" opacity="${(0.55 * Math.exp(-h2 * 15)).toFixed(2)}"/>`;
  s += label({ x: 60, y: 168, s: "npcwire.com", size: 32, fam: "s", bg: PAPER, rot: 0 }) + text(70, 1530, spec.credit || "Images: Rockstar Games", 24, "s", "#fff", "start", 'stroke="#000" stroke-opacity="0.55" stroke-width="5" paint-order="stroke"') + "</svg>";
  return s;
}
const raster = (svg) => new Resvg(svg, { font: FONT, imageRendering: 1 }).render();

async function print(file, focusPx, ink, bg) {   // two-ink dot print
  const { data, info } = await sharp(file).greyscale().normalise().linear(1.15, -8).raw().toBuffer({ resolveWithObject: true });
  const hex = (c) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)); const a = hex(ink), b = hex(bg); const o = Buffer.alloc(info.width * info.height * 3); const C = 11, R = Math.SQRT1_2;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const u = (x + y) * R / C, v = (x - y) * R / C; const th = (Math.cos(u * 2 * Math.PI) + Math.cos(v * 2 * Math.PI)) / 4 + 0.5; const g = data[(y * info.width + x) * info.channels] / 255; const k = clamp(((1 - g) - (1 - th)) * 5 + 0.5); const p = (y * info.width + x) * 3; for (let c = 0; c < 3; c++) o[p + c] = b[c] + (a[c] - b[c]) * k; }
  return sharp(o, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
}

if (!isMainThread) {
  const { D, A, frames, tmp } = workerData;
  for (const f of frames) { fs.writeFileSync(path.join(tmp, `f${String(f).padStart(5, "0")}.jpg`), await sharp(raster(frame(f / FPS, D, A)).pixels, { raw: { width: W, height: H, channels: 4 } }).removeAlpha().jpeg({ quality: 94, chromaSubsampling: "4:4:4" }).toBuffer()); }
  parentPort.postMessage("ok");
} else {
  const args = process.argv.slice(2), dir = path.resolve(args[0]); const si = args.indexOf("--stills");
  const spec = JSON.parse(fs.readFileSync(path.join(dir, "decision.json"), "utf8"));
  const keys = spec.scenes.map((_, i) => (i === spec.scenes.length - 1 ? "99" : String(i).padStart(2, "0")));
  const len = (k) => { const b = fs.readFileSync(path.join(dir, `voice-${k}.wav`)); return (b.length - b.indexOf("data") - 8) / b.readUInt32LE(28); };
  const T = [0]; keys.forEach((k, i) => T.push(T[i] + Math.max(spec.scenes[i].min || 0, len(k) + 0.14))); T[T.length - 1] += 0.7;
  const A = {}, art = fs.mkdtempSync(path.join(os.tmpdir(), "npcwire-art-"));
  for (const k of ["a", "b"]) {
    let srcs; if (spec[k].shot) { const { L, focus } = shotFrames(spec[k], `${art}/${k}`, k === "a" ? (spec.hit || 1.3) : 4); A[k + "C"] = L; A[k + "P"] = L.map(() => null); spec[k].focus = spec[k].focusOpen = focus; for (const n of [0, L.length - 1]) { const q = `${art}/${k}P${n}.jpg`; fs.writeFileSync(q, await print(L[n], 0, INK, k === "a" ? YEL : BLU)); A[k + "P"][n] = q; } continue; }
    if (spec[k].clip) spec[k] = { ...JSON.parse(fs.readFileSync(new URL("./clips.json", import.meta.url)))[spec[k].clip], ...spec[k] };
    if (spec[k].clip) { const f = walk(MEDIA + "/videos").find((v) => path.basename(v).startsWith(spec[k].clip)); if (!f) throw new Error("clip not found: " + spec[k].clip); fs.mkdirSync(`${art}/${k}`); spawnSync(ffmpeg, ["-loglevel", "error", "-i", f, "-q:v", "2", `${art}/${k}/%03d.jpg`]); srcs = fs.readdirSync(`${art}/${k}`).sort().map((n) => `${art}/${k}/${n}`); const cut = spec[k].from || 0; if (cut) { srcs = srcs.slice(cut); if (spec[k].track) spec[k].track = spec[k].track.map(([n, x]) => [Math.max(0, n - cut), x]); } } else srcs = [original(spec[k].image)];
    A[k + "C"] = []; A[k + "P"] = [];
    const meta = await sharp(srcs[0]).metadata(); const hh = Math.round(H * (spec[k].zoom || 1)), ww = Math.max(IW, Math.round((meta.width / meta.height) * hh));
    const left = Math.round(clamp(spec[k].x * ww - IW / 2, 0, ww - IW)), top = Math.round(clamp((spec[k].y ?? 0.5) * hh - H / 2, 0, hh - H)); spec[k].focus = ((spec[k].xMid ?? spec[k].x) * ww - left) / IW; spec[k].focusOpen = ((spec[k].xOpen ?? spec[k].xMid ?? spec[k].x) * ww - left) / IW; if (spec[k].track) { spec[k].trackF = spec[k].track.map(([n, x]) => [n, (x * ww - left) / IW]); spec[k].focusOpen = spec[k].trackF.at(-1)[1]; }
    await Promise.all(srcs.map(async (src, n) => {
      const c = `${art}/${k}C${n}.jpg`, q = `${art}/${k}P${n}.jpg`; A[k + "C"][n] = c; A[k + "P"][n] = q;
      const col = await sharp(src).resize(ww, hh, { kernel: "lanczos3", fit: "cover" }).extract({ left, top, width: IW, height: H }).jpeg({ quality: 94, chromaSubsampling: "4:4:4" }).toBuffer(); fs.writeFileSync(c, col);
      if (n === 0 || n === srcs.length - 1) fs.writeFileSync(q, await print(col, 0, INK, k === "a" ? YEL : BLU)); else A[k + "P"][n] = null;
    }));
  }
  for (const z of spec.scenes) if (z.img && !Array.isArray(z.img)) z.img = [z.img];
  await Promise.all(spec.scenes.flatMap((z, i) => (z.img || []).map(async (g, k) => { if (g.shot) { const n = `s${i}_${k}`, { L, focus } = shotFrames(g, `${art}/${n}`, (T[i + 1] - T[i]) / z.img.length + 0.1); g.focus = focus; A[n + "C"] = L; A[n + "P"] = `${art}/${n}P.jpg`; fs.writeFileSync(A[n + "P"], await print(L.at(-1), 0, INK, (g.on || z.side) === "b" ? BLU : YEL)); return; }
    const src = original(g.image), meta = await sharp(src).metadata(), hh = Math.round(H * (g.zoom || 1)), ww = Math.max(IW, Math.round((meta.width / meta.height) * hh)), left = Math.round(clamp(g.x * ww - IW / 2, 0, ww - IW)), top = Math.round(clamp((g.y ?? 0.5) * hh - H / 2, 0, hh - H)); g.focus = (g.x * ww - left) / IW;
    const col = await sharp(src).resize(ww, hh, { kernel: "lanczos3", fit: "cover" }).extract({ left, top, width: IW, height: H }).jpeg({ quality: 94, chromaSubsampling: "4:4:4" }).toBuffer(), n = `s${i}_${k}`; A[n + "C"] = `${art}/${n}C.jpg`; A[n + "P"] = `${art}/${n}P.jpg`; fs.writeFileSync(A[n + "C"], col); fs.writeFileSync(A[n + "P"], await print(col, 0, INK, (g.on || z.side) === "b" ? BLU : YEL)); })));
  const VJ = fs.existsSync(path.join(dir, "voice.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "voice.json"), "utf8")) : {};
  const chunk = (s) => { const out = []; for (const w of s.split(/\s+/)) { const l = out.at(-1); if (l && (l + " " + w).length <= (/[.?!,]$/.test(w) ? 31 : 24) && !/[.?!,]$/.test(l)) out[out.length - 1] = l + " " + w; else out.push(w); } return out; };
  const cap = keys.map((k, i) => { const s = spec.scenes[i].cap ?? VJ[k]; return s ? chunk(s.replace(/G-T-A-six/gi, "GTA 6").replace(/\b([AP])-M\b/g, "$1M").trim()) : null; });
  const D = { spec, T, cap, hit: spec.hit || (A.aC.length > 1 ? Math.min(spec.a.shot ? 1.3 : 1.1, A.aC.length / 30) : 0.6) };
  const pi = args.indexOf("--preview");
  if (pi >= 0) { const N = 16, w = 270, hh = 480; const tiles = []; const P0 = +(args[pi + 2] || 0), P1 = +(args[pi + 3] || T.at(-1) - 0.1); for (let j = 0; j < N; j++) tiles.push({ input: await sharp(raster(frame(P0 + (P1 - P0) * j / (N - 1), D, A)).pixels, { raw: { width: W, height: H, channels: 4 } }).resize(w, hh).png().toBuffer(), left: (j % 8) * w, top: Math.floor(j / 8) * hh }); await sharp({ create: { width: w * 8, height: hh * 2, channels: 3, background: "#000" } }).composite(tiles).jpeg({ quality: 82 }).toFile(path.resolve(args[pi + 1])); fs.rmSync(art, { recursive: true, force: true }); process.exit(0); }
  if (si >= 0) {
    D.still = true;
    const o = path.resolve(args[si + 1]); for (const [n, top, hh] of [["TikTok-9x16", 0, 1920], ["Instagram-Facebook-4x5", 150, 1350]]) { fs.rmSync(path.join(o, n), { recursive: true, force: true }); fs.mkdirSync(path.join(o, n), { recursive: true });
      for (let i = 0; i < keys.length; i++) { const t = i === 0 ? 0 : T[i + 1] - 0.05; await sharp(raster(frame(t, D, A)).pixels, { raw: { width: W, height: H, channels: 4 } }).removeAlpha().extract({ left: 0, top, width: W, height: hh }).jpeg({ quality: 93 }).toFile(path.join(o, n, `${i + 1}.jpg`)); } }
    fs.rmSync(art, { recursive: true, force: true }); console.log("stills", keys.length); process.exit(0);
  }
  const total = T.at(-1), N = Math.floor(total * FPS), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "npcwire-karar-")), nw = +(process.env.WORKERS || Math.max(2, os.cpus().length - 2));
  await Promise.all(Array.from({ length: nw }, (_, w) => new Promise((res, rej) => { const k = new Worker(new URL(import.meta.url), { workerData: { D, A, tmp, frames: Array.from({ length: N }, (_, f) => f).filter((f) => f % nw === w) } }); k.on("message", res); k.on("error", rej); })));
  const out = path.join(dir, "..", spec.slug + "-karar.mp4");
  // Sound: voice mastering (low cut, light presence, compression) + quiet paper/notification sounds synthesised here, no samples.
  const ev = [["hit", D.hit], ["tear", D.hit + 0.02]]; spec.scenes.forEach((z, i) => { const p = spec.scenes[i - 1]; if (p && (p.side !== z.side || z.board || z.img)) ev.push(["tear", T[i] + 0.02]); if (z.notif) ev.push(["ping", T[i] + 0.6]); if (z.meter) ev.push(["tap", T[i] + 0.35]); if (z.tape) ev.push(["tear", T[i] + 0.15]); if (z.note) ev.push(["tap", T[i] + (z.notif || z.meter ? Math.min(1.7, (T[i + 1] - T[i]) * 0.5) : 0.2)]); });
  const SFX = { hit: "aevalsrc='0.9*sin(2*PI*(52+60*exp(-22*t))*t)*exp(-9*t)+0.25*(random(0)*2-1)*exp(-40*t)':d=0.5:s=48000,volume=0.5", tear: "anoisesrc=d=0.34:c=pink:r=48000:a=0.9:seed=7,highpass=f=1400,lowpass=f=7500,tremolo=f=38:d=0.6,afade=t=in:d=0.05,afade=t=out:st=0.12:d=0.22,volume=0.16", ping: "aevalsrc='0.5*sin(2*PI*1174*t)*exp(-9*t)+0.4*sin(2*PI*1568*max(0,t-0.09))*exp(-9*max(0,t-0.09))':d=0.6:s=48000,volume=0.17", tap: "aevalsrc='sin(2*PI*150*t)*exp(-38*t)+0.3*sin(2*PI*900*t)*exp(-90*t)':d=0.16:s=48000,volume=0.3" };
  const fc = keys.map((_, i) => `[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=40|40,apad,atrim=0:${(T[i + 1] - T[i]).toFixed(3)}[a${i}]`).join(";") + ";" + keys.map((_, i) => `[a${i}]`).join("") + `concat=n=${keys.length}:v=0:a=1,highpass=f=75,equalizer=f=250:t=q:w=1:g=-1.5,equalizer=f=3600:t=q:w=1:g=2,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=2[v];` + ev.map(([k, at], j) => `${SFX[k]},aformat=channel_layouts=stereo,adelay=${Math.round(at * 1000)}|${Math.round(at * 1000)}[s${j}]`).join(";") + `;[v]${ev.map((_, j) => `[s${j}]`).join("")}amix=inputs=${ev.length + 1}:normalize=0:duration=first,loudnorm=I=-15:TP=-1.5:LRA=7[a]`;
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(tmp, "f%05d.jpg"), ...keys.flatMap((k) => ["-i", path.join(dir, `voice-${k}.wav`)]), "-filter_complex", fc, "-map", "0:v", "-map", "[a]", "-t", total.toFixed(2), "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-maxrate", `${Math.min(8500, Math.floor(28 * 8388.6 / total - 200))}k`, "-bufsize", "12000k", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", out], { encoding: "utf8" });
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(art, { recursive: true, force: true }); console.log(r.status === 0 ? `✓ ${out} (${total.toFixed(1)} s)` : r.stderr);
}
