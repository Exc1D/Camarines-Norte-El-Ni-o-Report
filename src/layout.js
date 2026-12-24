// Where the map can actually be seen. The page lays sheets (masthead, index, dossier, ranking)
// over a full-bleed map; both the WebGL map and the flat SVG fallback frame their subject in the
// space those sheets leave free, and keep labels out from under them.

/** Rectangles of every visible UI block that sits over the map. */
export function uiRects() {
  const out = [];
  for (const el of document.querySelectorAll("[data-obstacle], .mapctl, .mapscale, .mapzoom, .hint, .nomap, .peek, .away:not([hidden])")) {
    if (el.hidden || !el.offsetParent) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) continue;
    out.push(el.getBoundingClientRect());
  }
  return out;
}

/**
 * Padding (top, right, bottom, left, in px) that leaves the free area. The free area is the
 * tallest horizontal band no full-width block covers (masthead, docked index, sheet), narrowed by
 * side panels. Measuring the gap rather than guessing each block's side keeps it right when a
 * block sits mid-screen, as the phone index does.
 */
export function freePad() {
  const W = innerWidth, H = innerHeight;
  const wide = [], side = { left: 0, right: 0 };
  for (const el of document.querySelectorAll("[data-obstacle]")) {
    if (el.hidden || !el.offsetParent) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || +cs.opacity === 0 || cs.visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    const x = el.offsetLeft, y = el.offsetTop, w = r.width, h = r.height;
    if (!w || !h) continue;
    if (w > W * 0.6) wide.push([Math.max(0, y), Math.min(H, y + h)]);
    else if (x + w / 2 < W / 2) side.left = Math.max(side.left, x + w);
    else side.right = Math.max(side.right, W - x);
  }
  wide.sort((p, q) => p[0] - q[0]);
  let best = [0, H], bestLen = -1, cur = 0;
  for (const [y0, y1] of [...wide, [H, H]]) {
    if (y0 - cur > bestLen) { bestLen = y0 - cur; best = [cur, y0]; }
    cur = Math.max(cur, y1);
  }
  const phone = W <= 760;
  const m = phone ? 12 : 36;
  // map furniture along the top edge (controls, the flat-map caption) also takes room
  let ctlBottom = best[0] + (phone ? 10 : 58);
  for (const el of document.querySelectorAll(".mapctl, .nomap, .peek")) {
    if (el.hidden || !el.offsetParent || getComputedStyle(el).display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.top < H / 2) ctlBottom = Math.max(ctlBottom, r.bottom + 6);
  }
  const out = { top: Math.max(best[0] + (phone ? 10 : 58), ctlBottom), bottom: H - best[1] + (phone ? 52 : 46), left: side.left + m, right: side.right + m };
  // never let the free area collapse (tiny or odd viewports)
  if (W - out.left - out.right < 160) { const k = (W - 160) / Math.max(1, out.left + out.right); out.left *= k; out.right *= k; }
  if (H - out.top - out.bottom < 120) { const k = (H - 120) / Math.max(1, out.top + out.bottom); out.top *= k; out.bottom *= k; }
  return out;
}
