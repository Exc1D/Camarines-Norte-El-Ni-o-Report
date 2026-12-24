// Label placement for the map: every data label is placed, none is silently dropped.
// Where a label could only sit far from its place (a phone's small map), it may give way to a
// pin: a small numbered disc on the place itself, keyed to the ranking list beside the map.
//
// Each frame, labels are placed in priority order (most important first). A label tries a set of
// positions around its anchor (below it first, then beside it, then further out on a leader
// line) and takes the first one that collides with neither a placed label nor a UI sheet. If every
// position collides, a data label still takes the least-crowded one; only decorative labels (sea
// and province names, margin notes) may stand down. Far positions are rings around the anchor,
// reached only when every nearer one is taken. Positions are sticky between frames, so labels
// do not jump while the camera moves.

const SVGNS = "http://www.w3.org/2000/svg";

export function createLabels(map, { obstacles, avoid = () => [] }) {
  const root = map.getContainer();
  const layer = document.createElement("div");
  layer.className = "labels";
  layer.setAttribute("aria-hidden", "true"); // the same facts are in the ranking, the dossier and the table
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("class", "labels__leaders");
  layer.appendChild(svg);
  root.appendChild(layer);

  /** id -> { id, lngLat, kind, priority, droppable, html, cls, el, w, h, line, prev } */
  const items = new Map();
  let queued = false;

  function set(list) {
    const keep = new Set(list.map((x) => x.id));
    for (const [id, it] of items) if (!keep.has(id)) { it.el.remove(); it.line?.remove(); it.pinEl?.remove(); items.delete(id); }
    for (const spec of list) {
      let it = items.get(spec.id);
      if (!it) {
        it = { ...spec, el: document.createElement("div"), prev: null };
        it.el.style.visibility = "hidden";
        layer.appendChild(it.el);
        items.set(spec.id, it);
      } else {
        Object.assign(it, spec);
        // optional settings a new spec leaves out must not linger from the last one
        for (const k of ["droppable", "maxLeader", "markBox", "minZoom", "cls", "pin"]) if (!(k in spec)) delete it[k];
      }
      if (spec.pin) {
        if (!it.pinEl) { it.pinEl = document.createElement("div"); it.pinEl.style.visibility = "hidden"; layer.appendChild(it.pinEl); }
        if (it.pinEl.dataset.html !== spec.pin) { it.pinEl.className = `lb lb--pin ${spec.cls ?? ""}`; it.pinEl.innerHTML = spec.pin; it.pinEl.dataset.html = spec.pin; it.pw = 0; }
      } else if (it.pinEl) { it.pinEl.remove(); it.pinEl = null; }
      if (it.el.dataset.html !== spec.html || it.el.dataset.cls !== spec.cls) {
        it.el.className = `lb lb--${spec.kind} ${spec.cls ?? ""}`;
        it.el.innerHTML = spec.html;
        it.el.dataset.html = spec.html;
        it.el.dataset.cls = spec.cls ?? "";
        it.w = it.h = 0;
      }
    }
    queue();
  }

  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(place);
  }

  // candidate offsets for the label box's top-left corner, relative to the anchor
  function candidates(it, geo) {
    const { w, h } = it;
    const g = it.kind === "place" ? 0 : geo?.gap ?? 7;
    if (it.kind === "place") return [[-w / 2, -h / 2]];
    if (it.kind === "note") {
      const out = [];
      for (const [dx, dy] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) for (const d of [56, 84, 112]) out.push([dx > 0 ? d : -d - w, dy < 0 ? -d * 0.75 - h : d * 0.5]);
      return out;
    }
    const near = [
      ...(geo?.up ? [[-w / 2, -h - g], [4, -h - g], [-w - 4, -h - g]] : []), // a column: on top of it
      [-w / 2, g], // below, centred
      [6, g - 2], [-w - 6, g - 2], // below right / left
      [g + 6, -h / 2], [-w - g - 6, -h / 2], // beside
      [-w / 2, g + h + 6], [w * 0.35, g + h * 0.9], [-w * 1.35, g + h * 0.9], // further below, on a leader
      [g + 34, -h / 2 - 12], [-w - g - 34, -h / 2 - 12],
      [-w / 2, g + 2 * h + 14], [g + 56, g + 10], [-w - g - 56, g + 10],
      [-w / 2, -h - 54], [g + 60, -h - 34], [-w - g - 60, -h - 34], // above the column, on a leader
    ];
    // then rings further out, so a crowded map still finds every label a clear spot
    for (const r of [70, 95, 125, 160, 200]) {
      for (let a = 0; a < 16; a++) {
        const t = (a / 16) * Math.PI * 2 + (r % 2 ? 0.2 : 0);
        const x = Math.cos(t) * r, y = Math.sin(t) * r * 0.8;
        near.push([x >= 0 ? x : x - w, y - h / 2]);
      }
    }
    return near;
  }

  function place() {
    queued = false;
    const W = root.clientWidth, H = root.clientHeight;
    // read phase: sizes and UI sheets
    for (const it of items.values()) {
      if (!it.w) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; }
      if (it.pinEl && !it.pw) { it.pw = it.pinEl.offsetWidth; it.ph = it.pinEl.offsetHeight; }
    }
    const blocks = obstacles().map((r) => ({ l: r.left - 4, t: r.top - 4, r: r.right + 4, b: r.bottom + 4 }));
    const order = [...items.values()].sort((a, b) => b.priority - a.priority);
    const placed = [];
    const leaders = []; // [x1, y1, x2, y2] of leaders already drawn this frame
    const cross = (a, b) => {
      const d = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      const p1 = [a[0], a[1]], p2 = [a[2], a[3]], q1 = [b[0], b[1]], q2 = [b[2], b[3]];
      return d(p1, p2, q1) * d(p1, p2, q2) < 0 && d(q1, q2, p1) * d(q1, q2, p2) < 0;
    };
    // does segment s pass through box r (sampled; leaders are short)
    const through = (sg, r) => { for (let t = 0.15; t < 0.9; t += 0.15) { const x = sg[0] + (sg[2] - sg[0]) * t, y = sg[1] + (sg[3] - sg[1]) * t; if (x > r.l && x < r.r && y > r.t && y < r.b) return true; } return false; };
    const leaderOf = (p, box) => [p.x, p.y, Math.max(box.l + 2, Math.min(p.x, box.r - 2)), Math.max(box.t + 1, Math.min(p.y, box.b - 1))];
    const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
    const inside = (p, r) => p.x >= r.l && p.x <= r.r && p.y >= r.t && p.y <= r.b;
    const out = [];
    // every data anchor is a small keep-out zone, so a label does not sit on someone else's mark
    // A mark's real footprint on screen (a 3D column's whole silhouette, a circle's disc) comes
    // from markBox() when the map provides it; otherwise a small square round the anchor.
    // avoid(): boxes a label should step round without hiding what lies under them
    const marks = avoid().map((r) => ({ id: null, ...r })), geos = new Map();
    for (const it of order) {
      if (it.kind !== "mun" && it.kind !== "bgy") continue;
      const geo = it.markBox?.() ?? null;
      geos.set(it, geo);
      const p = map.project(it.lngLat);
      marks.push({ id: it.id, ...(geo?.box ?? { l: p.x - 9, t: p.y - 9, r: p.x + 9, b: p.y + 9 }) });
    }
    for (const it of order) {
      const base = map.project(it.lngLat);
      const visible = base.x > -20 && base.y > -20 && base.x < W + 20 && base.y < H + 20 && !blocks.some((r) => inside(base, r)) && !(it.minZoom && map.getZoom() < it.minZoom);
      if (!visible) { out.push([it, null]); continue; }
      const geo = geos.get(it);
      const p = geo?.anchor ?? base; // a column is labelled from its top
      const cands = candidates(it, geo);
      const order2 = it.prev != null && it.prev < cands.length ? [it.prev, ...cands.keys()] : [...cands.keys()];
      let best = null, bestCost = Infinity, bestHit = Infinity;
      const data = it.kind === "mun" || it.kind === "bgy";
      for (const k of order2) {
        const [dx, dy] = cands[k];
        const box = { l: p.x + dx - 2, t: p.y + dy - 1, r: p.x + dx + it.w + 2, b: p.y + dy + it.h + 1 };
        const offscreen = box.l < 2 || box.t < 2 || box.r > W - 2 || box.b > H - 2;
        let hit = offscreen ? 1e7 : 0;
        for (const r of blocks) hit += overlap(box, r) * 50;
        for (const q of placed) hit += overlap(box, q) * 10;
        if (data) {
          for (const q of marks) hit += overlap(box, q) * (q.id === it.id ? 1.5 : 4); // never on another's mark
          // a leader that crosses another leader, or runs under a label, reads as the wrong pairing
          const sg = leaderOf(p, box);
          if (Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) > 13) {
            for (const o of leaders) if (cross(sg, o)) hit += 1600;
            for (const q of placed) if (through(sg, q)) hit += 400;
          }
          for (const o of leaders) if (through(o, box)) hit += 400; // nor may a box cut through one
        } else if (it.kind === "note") {
          // a note's leader may not run under a label or across a data leader
          const sg = leaderOf(p, box);
          for (const q of placed) if (through(sg, q)) hit += 400;
          for (const o of leaders) if (cross(sg, o)) hit += 400;
          for (const q of marks) hit += overlap(box, q) * 4;
        }
        // the cost of distance: a short leader beats a long one, the last frame's spot is sticky
        const sg = leaderOf(p, box);
        const cost = hit + Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) * 3 + k * 0.5 - (k === it.prev ? 25 : 0);
        if (cost < bestCost) { bestCost = cost; bestHit = hit; best = { k, box }; }
        if (hit === 0 && (k === 0 || k === it.prev)) break; // the natural spot is free
      }
      let drop = bestHit > 0 && it.droppable;
      // a neighbour's name only helps beside its place: one that would need a long leader is left out
      if (!drop && it.droppable && (it.kind === "quiet" || it.maxLeader) && best) {
        const sg = leaderOf(p, best.box);
        drop = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) > (it.maxLeader ?? 44);
      }
      if (drop) {
        if (it.pinEl && it.pw) {
          // the pin sits on the place itself: no leader, nothing to misread
          const box = { l: p.x - it.pw / 2, t: p.y - it.ph / 2, r: p.x + it.pw / 2, b: p.y + it.ph / 2 };
          placed.push(box);
          out.push([it, null, null, box]);
        } else out.push([it, null]);
        continue;
      }
      it.prev = best.k;
      placed.push(best.box);
      if (it.kind === "mun" || it.kind === "bgy") { const sg = leaderOf(p, best.box); if (Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) > 13) leaders.push(sg); }
      out.push([it, best.box, p]);
    }
    // write phase
    for (const [it, box, p, pin] of out) {
      if (it.pinEl) {
        it.pinEl.style.visibility = pin ? "" : "hidden";
        if (pin) it.pinEl.style.transform = `translate(${Math.round(pin.l)}px, ${Math.round(pin.t)}px)`;
      }
      if (!box) {
        it.el.style.visibility = "hidden";
        if (it.line) it.line.style.display = "none";
        continue;
      }
      it.el.style.visibility = "";
      it.el.style.transform = `translate(${Math.round(box.l + 2)}px, ${Math.round(box.t + 1)}px)`;
      // a leader line once the label has moved away from its anchor
      const cx = Math.max(box.l + 2, Math.min(p.x, box.r - 2));
      const cy = Math.max(box.t + 1, Math.min(p.y, box.b - 1));
      const far = Math.hypot(cx - p.x, cy - p.y) > (it.kind === "note" ? 4 : 13);
      if (far && it.kind !== "place") {
        if (!it.line) {
          it.line = document.createElementNS(SVGNS, "path");
          svg.appendChild(it.line);
        }
        it.line.setAttribute("class", `leader leader--${it.kind}`);
        // a data label's leader ends in a dot on its place, so a label set off to the side
        // still reads as belonging there and not to the neighbour it happens to sit beside
        const dot = it.kind === "mun" || it.kind === "bgy" ? `M${(p.x - 2).toFixed(1)},${p.y.toFixed(1)}a2,2 0 1,0 4,0a2,2 0 1,0 -4,0` : "";
        it.line.setAttribute("d", `M${p.x.toFixed(1)},${p.y.toFixed(1)}L${cx.toFixed(1)},${cy.toFixed(1)}${dot}`);
        it.line.style.display = "";
      } else if (it.line) it.line.style.display = "none";
    }
  }

  map.on("render", queue);
  addEventListener("resize", queue);
  return { set, refresh: queue, get size() { return items.size; } };
}
