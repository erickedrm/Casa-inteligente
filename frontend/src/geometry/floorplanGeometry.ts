import {
  FloorLevel,
  FloorZone,
  WallOpening,
  WallSegment,
  ZoneCategory,
  ZoneRect,
} from "../types";

export const uid = (prefix: string): string =>
  `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

const r2 = (v: number): number => Number(v.toFixed(2));

export function snap(val: number, step = 0.1): number {
  return Number((Math.round(val / step) * step).toFixed(2));
}

export function wallLength(w: WallSegment): number {
  return Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
}

export function wallAngleY(w: WallSegment): number {
  return Math.atan2(-(w.z2 - w.z1), w.x2 - w.x1);
}

/* ------------------------------------------------------------------ */
/* Zone categories (parts of a room)                                   */
/* ------------------------------------------------------------------ */

export const ZONE_CATEGORY_META: Record<
  ZoneCategory,
  { label: string; color: string; join: boolean; emoji: string }
> = {
  bedroom: { label: "Cuarto", color: "#7c5333", join: true, emoji: "🛏️" },
  hallway: { label: "Pasillo", color: "#7c5333", join: true, emoji: "🚶" },
  closet: { label: "Clóset", color: "#6b4f3a", join: false, emoji: "👕" },
  bathroom: { label: "Baño", color: "#cbd5e1", join: false, emoji: "🚿" },
  living: { label: "Sala", color: "#8b5a2b", join: false, emoji: "🛋️" },
  kitchen: { label: "Cocina", color: "#94a3b8", join: false, emoji: "🍳" },
  other: { label: "Otro", color: "#64748b", join: false, emoji: "⬜" },
};

export const ZONE_CATEGORY_ORDER: ZoneCategory[] = [
  "bedroom",
  "hallway",
  "closet",
  "bathroom",
  "living",
  "kitchen",
  "other",
];

/* ------------------------------------------------------------------ */
/* Rect helpers                                                        */
/* ------------------------------------------------------------------ */

export interface RectBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const EPS = 0.02;

export function rectBounds(r: ZoneRect): RectBounds {
  return {
    minX: r2(r.x - r.width / 2),
    maxX: r2(r.x + r.width / 2),
    minZ: r2(r.z - r.depth / 2),
    maxZ: r2(r.z + r.depth / 2),
  };
}

export function boundsToRect(b: RectBounds, id: string): ZoneRect {
  return {
    id,
    x: r2((b.minX + b.maxX) / 2),
    z: r2((b.minZ + b.maxZ) / 2),
    width: r2(b.maxX - b.minX),
    depth: r2(b.maxZ - b.minZ),
  };
}

/** Subtract `cut` from `a`, returning up to 4 remaining rectangles. */
export function subtractBounds(a: RectBounds, cut: RectBounds): RectBounds[] {
  if (
    cut.maxX <= a.minX + EPS ||
    cut.minX >= a.maxX - EPS ||
    cut.maxZ <= a.minZ + EPS ||
    cut.minZ >= a.maxZ - EPS
  ) {
    return [a];
  }
  const out: RectBounds[] = [];
  if (cut.minZ > a.minZ + EPS)
    out.push({ minX: a.minX, maxX: a.maxX, minZ: a.minZ, maxZ: cut.minZ });
  if (cut.maxZ < a.maxZ - EPS)
    out.push({ minX: a.minX, maxX: a.maxX, minZ: cut.maxZ, maxZ: a.maxZ });
  const mz1 = Math.max(a.minZ, cut.minZ);
  const mz2 = Math.min(a.maxZ, cut.maxZ);
  if (cut.minX > a.minX + EPS)
    out.push({ minX: a.minX, maxX: cut.minX, minZ: mz1, maxZ: mz2 });
  if (cut.maxX < a.maxX - EPS)
    out.push({ minX: cut.maxX, maxX: a.maxX, minZ: mz1, maxZ: mz2 });
  return out.filter((b) => b.maxX - b.minX >= 0.2 && b.maxZ - b.minZ >= 0.2);
}

/**
 * Weld nearly-coincident rect edges together (gaps < tol are always mistakes,
 * since a wall itself is 12 cm thick). Earlier zones keep their coordinates.
 */
export function weldZoneEdges(zones: FloorZone[], tol = 0.15): FloorZone[] {
  const repsX: number[] = [];
  const repsZ: number[] = [];
  const weld = (v: number, reps: number[]): number => {
    let best: number | null = null;
    for (const r of reps) {
      if (Math.abs(r - v) <= tol && (best === null || Math.abs(r - v) < Math.abs(best - v))) {
        best = r;
      }
    }
    if (best !== null) return best;
    reps.push(v);
    return v;
  };

  return zones.map((z) => ({
    ...z,
    rects: z.rects.map((r) => {
      const b = rectBounds(r);
      let minX = weld(b.minX, repsX);
      let maxX = weld(b.maxX, repsX);
      let minZ = weld(b.minZ, repsZ);
      let maxZ = weld(b.maxZ, repsZ);
      if (maxX - minX < 0.3) {
        minX = b.minX;
        maxX = b.maxX;
      }
      if (maxZ - minZ < 0.3) {
        minZ = b.minZ;
        maxZ = b.maxZ;
      }
      if (minX === b.minX && maxX === b.maxX && minZ === b.minZ && maxZ === b.maxZ) {
        return r;
      }
      return boundsToRect({ minX, maxX, minZ, maxZ }, r.id);
    }),
  }));
}

/* ------------------------------------------------------------------ */
/* Ownership grid: which zone owns each cell of the floor              */
/* ------------------------------------------------------------------ */

interface OwnerGrid {
  xs: number[];
  zs: number[];
  owner: (number | null)[][]; // owner[i][j] = zone index or null
}

const uniqSorted = (vals: number[]): number[] => {
  const sorted = [...vals].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]) > 0.005) out.push(v);
  }
  return out;
};

function buildOwnerGrid(zones: FloorZone[]): OwnerGrid | null {
  const all = zones.flatMap((z, zi) => z.rects.map((r) => ({ zi, b: rectBounds(r) })));
  if (all.length === 0) return null;
  const xs = uniqSorted(all.flatMap((o) => [o.b.minX, o.b.maxX]));
  const zs = uniqSorted(all.flatMap((o) => [o.b.minZ, o.b.maxZ]));
  const owner: (number | null)[][] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const col: (number | null)[] = [];
    const cx = (xs[i] + xs[i + 1]) / 2;
    for (let j = 0; j < zs.length - 1; j++) {
      const cz = (zs[j] + zs[j + 1]) / 2;
      let who: number | null = null;
      for (const o of all) {
        if (cx > o.b.minX && cx < o.b.maxX && cz > o.b.minZ && cz < o.b.maxZ) {
          who = o.zi; // later zones win
        }
      }
      col.push(who);
    }
    owner.push(col);
  }
  return { xs, zs, owner };
}

export function zoneAtPoint(floor: FloorLevel, x: number, z: number): FloorZone | null {
  let found: FloorZone | null = null;
  for (const zone of floor.zones) {
    for (const r of zone.rects) {
      const b = rectBounds(r);
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) found = zone;
    }
  }
  return found;
}

/** Real floor area (m²) of each zone, without double counting overlaps. */
export function computeZoneAreas(zones: FloorZone[]): Record<string, number> {
  const out: Record<string, number> = {};
  const grid = buildOwnerGrid(zones);
  if (!grid) return out;
  for (let i = 0; i < grid.xs.length - 1; i++) {
    for (let j = 0; j < grid.zs.length - 1; j++) {
      const who = grid.owner[i][j];
      if (who === null) continue;
      const id = zones[who].id;
      out[id] = (out[id] || 0) + (grid.xs[i + 1] - grid.xs[i]) * (grid.zs[j + 1] - grid.zs[j]);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Wall projection helpers                                             */
/* ------------------------------------------------------------------ */

export interface WallProjection {
  wall: WallSegment;
  distance: number;
  offset: number;
  projX: number;
  projZ: number;
  length: number;
}

export function projectPointToWall(px: number, pz: number, wall: WallSegment): WallProjection {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-5) {
    return {
      wall,
      distance: Math.hypot(px - wall.x1, pz - wall.z1),
      offset: 0,
      projX: wall.x1,
      projZ: wall.z1,
      length: 0,
    };
  }
  const rawT = ((px - wall.x1) * dx + (pz - wall.z1) * dz) / (len * len);
  const t = Math.max(0, Math.min(1, rawT));
  const projX = wall.x1 + t * dx;
  const projZ = wall.z1 + t * dz;
  return {
    wall,
    distance: Math.hypot(px - projX, pz - projZ),
    offset: r2(t * len),
    projX,
    projZ,
    length: len,
  };
}

export function findNearestWall(
  px: number,
  pz: number,
  walls: WallSegment[],
  maxDistance = 0.45
): WallProjection | null {
  let best: WallProjection | null = null;
  for (const w of walls) {
    const p = projectPointToWall(px, pz, w);
    if (p.distance <= maxDistance && (!best || p.distance < best.distance)) best = p;
  }
  return best;
}

export function snapEndpointToExistingCorners(
  px: number,
  pz: number,
  walls: WallSegment[],
  gridStep = 0.1,
  cornerSnapRadius = 0.22
): [number, number] {
  let bestPt: [number, number] | null = null;
  let bestDist = cornerSnapRadius;
  for (const w of walls) {
    const d1 = Math.hypot(px - w.x1, pz - w.z1);
    if (d1 <= bestDist) {
      bestDist = d1;
      bestPt = [w.x1, w.z1];
    }
    const d2 = Math.hypot(px - w.x2, pz - w.z2);
    if (d2 <= bestDist) {
      bestDist = d2;
      bestPt = [w.x2, w.z2];
    }
  }
  if (bestPt) return bestPt;
  return [snap(px, gridStep), snap(pz, gridStep)];
}

/* ------------------------------------------------------------------ */
/* Magnetic snapping to existing edges                                 */
/* ------------------------------------------------------------------ */

export interface SnapFeatures {
  xs: number[];
  zs: number[];
}

export function collectSnapFeatures(floor: FloorLevel, excludeRectId?: string): SnapFeatures {
  const xs: number[] = [];
  const zs: number[] = [];
  for (const z of floor.zones) {
    for (const r of z.rects) {
      if (r.id === excludeRectId) continue;
      const b = rectBounds(r);
      xs.push(b.minX, b.maxX);
      zs.push(b.minZ, b.maxZ);
    }
  }
  for (const w of floor.walls) {
    if (w.auto !== false) continue; // auto walls already follow the rects
    xs.push(w.x1, w.x2);
    zs.push(w.z1, w.z2);
  }
  return { xs: uniqSorted(xs), zs: uniqSorted(zs) };
}

export function snapToFeatures(
  v: number,
  feats: number[],
  tol = 0.22,
  grid = 0.1
): { v: number; snapped: boolean } {
  let best: number | null = null;
  for (const f of feats) {
    if (Math.abs(f - v) <= tol && (best === null || Math.abs(f - v) < Math.abs(best - v))) best = f;
  }
  if (best !== null) return { v: best, snapped: true };
  return { v: snap(v, grid), snapped: false };
}

/* ------------------------------------------------------------------ */
/* Openings splitting                                                  */
/* ------------------------------------------------------------------ */

export interface SolidWallSpan {
  start: number;
  end: number;
}

export interface NormalizedOpening {
  opening: WallOpening;
  start: number;
  end: number;
  center: number;
  width: number;
}

export function splitWallByOpenings(
  wall: WallSegment,
  allOpenings: WallOpening[]
): { spans: SolidWallSpan[]; openings: NormalizedOpening[]; length: number } {
  const len = wallLength(wall);
  if (len < 0.05) return { spans: [], openings: [], length: len };

  const hosted = allOpenings
    .filter((o) => o.wallId === wall.id)
    .sort((a, b) => a.offset - b.offset);

  if (hosted.length === 0) {
    return { spans: [{ start: 0, end: len }], openings: [], length: len };
  }

  const normalized: NormalizedOpening[] = [];
  const spans: SolidWallSpan[] = [];
  let cursor = 0;

  for (const op of hosted) {
    const w = Math.min(len, Math.max(0.35, op.width));
    const center = Math.max(w / 2, Math.min(len - w / 2, op.offset));
    const start = Math.max(cursor, center - w / 2);
    const end = Math.min(len, center + w / 2);
    if (end - start < 0.15) continue;
    if (start - cursor > 0.04) spans.push({ start: cursor, end: start });
    normalized.push({ opening: op, start, end, center: (start + end) / 2, width: end - start });
    cursor = end;
  }
  if (len - cursor > 0.04) spans.push({ start: cursor, end: len });

  return { spans, openings: normalized, length: len };
}

/* ------------------------------------------------------------------ */
/* Exterior classification for manual walls                            */
/* ------------------------------------------------------------------ */

export function isPointInsideAnyZone(px: number, pz: number, zones: FloorZone[], margin = 0.02): boolean {
  for (const z of zones) {
    for (const r of z.rects) {
      const b = rectBounds(r);
      if (px >= b.minX - margin && px <= b.maxX + margin && pz >= b.minZ - margin && pz <= b.maxZ + margin) {
        return true;
      }
    }
  }
  return false;
}

export function reclassifyExteriorWalls(zones: FloorZone[], walls: WallSegment[]): WallSegment[] {
  if (zones.length === 0) return walls;
  return walls.map((w) => {
    if (w.auto !== false) return w;
    const len = wallLength(w);
    if (len < 0.05) return w;
    const mx = (w.x1 + w.x2) / 2;
    const mz = (w.z1 + w.z2) / 2;
    const nx = -(w.z2 - w.z1) / len;
    const nz = (w.x2 - w.x1) / len;
    const a = isPointInsideAnyZone(mx + nx * 0.22, mz + nz * 0.22, zones);
    const b = isPointInsideAnyZone(mx - nx * 0.22, mz - nz * 0.22, zones);
    return { ...w, isExterior: !(a && b) };
  });
}

/* ------------------------------------------------------------------ */
/* Automatic walls: generated from the boundaries between parts        */
/* ------------------------------------------------------------------ */

function mostCommonColor(walls: WallSegment[]): string | null {
  const counts: Record<string, number> = {};
  for (const w of walls) counts[w.color] = (counts[w.color] || 0) + 1;
  let best: string | null = null;
  for (const [c, n] of Object.entries(counts)) if (!best || n > counts[best]) best = c;
  return best;
}

/**
 * Rebuild every automatic wall from the zone layout:
 *  - Between two DIFFERENT parts (or a part and the outside) → wall.
 *  - Inside the SAME part (e.g. bedroom + its hallway) → no wall.
 * Manual walls are kept. Openings are re-attached to the new walls by position.
 */
export function regenerateWalls(floor: FloorLevel, defaultColor?: string): FloorLevel {
  const zones = weldZoneEdges(floor.zones);
  const prevWalls = floor.walls;
  const fallbackColor = defaultColor || mostCommonColor(prevWalls) || "#d3e4f8";

  const colorNear = (x: number, z: number): string => {
    let best: { c: string; d: number } | null = null;
    for (const w of prevWalls) {
      const p = projectPointToWall(x, z, w);
      if (p.distance <= 0.16 && (!best || p.distance < best.d)) best = { c: w.color, d: p.distance };
    }
    return best ? best.c : fallbackColor;
  };

  const autoWalls: WallSegment[] = [];
  const grid = buildOwnerGrid(zones);

  if (grid) {
    const { xs, zs, owner } = grid;
    const nx = xs.length - 1;
    const nz = zs.length - 1;
    const at = (i: number, j: number): number | null =>
      i < 0 || j < 0 || i >= nx || j >= nz ? null : owner[i][j];

    const pushWall = (x1: number, z1: number, x2: number, z2: number, ext: boolean, dir: string) => {
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      autoWalls.push({
        id: `aw-${dir}-${r2(x1)}_${r2(z1)}_${r2(x2)}_${r2(z2)}`,
        x1: r2(x1),
        z1: r2(z1),
        x2: r2(x2),
        z2: r2(z2),
        thickness: 0.12,
        color: colorNear(mx, mz),
        isExterior: ext,
        auto: true,
      });
    };

    // Vertical boundary lines (x = const)
    for (let i = 0; i <= nx; i++) {
      let cur: { a: number; b: number; ext: boolean } | null = null;
      for (let j = 0; j < nz; j++) {
        const left = at(i - 1, j);
        const right = at(i, j);
        const isWall = left !== right && (left !== null || right !== null);
        const ext = left === null || right === null;
        if (isWall) {
          if (cur && Math.abs(cur.b - zs[j]) < 1e-6 && cur.ext === ext) cur.b = zs[j + 1];
          else {
            if (cur) pushWall(xs[i], cur.a, xs[i], cur.b, cur.ext, "v");
            cur = { a: zs[j], b: zs[j + 1], ext };
          }
        } else if (cur) {
          pushWall(xs[i], cur.a, xs[i], cur.b, cur.ext, "v");
          cur = null;
        }
      }
      if (cur) pushWall(xs[i], cur.a, xs[i], cur.b, cur.ext, "v");
    }

    // Horizontal boundary lines (z = const)
    for (let j = 0; j <= nz; j++) {
      let cur: { a: number; b: number; ext: boolean } | null = null;
      for (let i = 0; i < nx; i++) {
        const top = at(i, j - 1);
        const bottom = at(i, j);
        const isWall = top !== bottom && (top !== null || bottom !== null);
        const ext = top === null || bottom === null;
        if (isWall) {
          if (cur && Math.abs(cur.b - xs[i]) < 1e-6 && cur.ext === ext) cur.b = xs[i + 1];
          else {
            if (cur) pushWall(cur.a, zs[j], cur.b, zs[j], cur.ext, "h");
            cur = { a: xs[i], b: xs[i + 1], ext };
          }
        } else if (cur) {
          pushWall(cur.a, zs[j], cur.b, zs[j], cur.ext, "h");
          cur = null;
        }
      }
      if (cur) pushWall(cur.a, zs[j], cur.b, zs[j], cur.ext, "h");
    }
  }

  // Manual walls are always kept. Legacy walls (from older versions) are kept
  // only if they are a real free-standing partition, not a zone boundary.
  const tmpFloor: FloorLevel = { ...floor, zones };
  const kept: WallSegment[] = [];
  for (const w of prevWalls) {
    if (w.auto === true) continue;
    if (w.auto === false) {
      kept.push(w);
      continue;
    }
    const mx = (w.x1 + w.x2) / 2;
    const mz = (w.z1 + w.z2) / 2;
    const nearAuto = autoWalls.some((aw) => projectPointToWall(mx, mz, aw).distance <= 0.16);
    if (nearAuto) continue;
    const len = wallLength(w);
    if (len > 0.05) {
      const nxv = -(w.z2 - w.z1) / len;
      const nzv = (w.x2 - w.x1) / len;
      const za = zoneAtPoint(tmpFloor, mx + nxv * 0.2, mz + nzv * 0.2);
      const zb = zoneAtPoint(tmpFloor, mx - nxv * 0.2, mz - nzv * 0.2);
      if (za && zb && za.id === zb.id) continue;
    }
    kept.push({ ...w, auto: false });
  }

  const manual = reclassifyExteriorWalls(zones, kept);
  const allWalls = [...autoWalls, ...manual];

  // Re-attach openings to the new walls by their world position
  const openings: WallOpening[] = [];
  for (const op of floor.openings) {
    const old = prevWalls.find((w) => w.id === op.wallId);
    if (!old) {
      if (allWalls.some((w) => w.id === op.wallId)) openings.push(op);
      continue;
    }
    const len = wallLength(old);
    if (len < 1e-4) continue;
    const t = Math.max(0, Math.min(1, op.offset / len));
    const px = old.x1 + (old.x2 - old.x1) * t;
    const pz = old.z1 + (old.z2 - old.z1) * t;
    const best = findNearestWall(px, pz, allWalls, 0.2);
    if (!best) continue;
    openings.push({ ...op, wallId: best.wall.id, offset: best.offset });
  }

  return { ...floor, zones, walls: allWalls, openings };
}

/** Does this floor still have walls from the old (pre-automatic) system? */
export function floorNeedsWallMigration(floor: FloorLevel): boolean {
  return floor.walls.some((w) => w.auto === undefined || w.auto === null);
}

/* ------------------------------------------------------------------ */
/* High level edit operations                                          */
/* ------------------------------------------------------------------ */

/** Which existing part does this rectangle touch or overlap the most? */
export function findTouchingZone(floor: FloorLevel, b: RectBounds): FloorZone | null {
  let best: { zone: FloorZone; score: number } | null = null;
  for (const zone of floor.zones) {
    let score = 0;
    for (const r of zone.rects) {
      const rb = rectBounds(r);
      const ovX = Math.min(b.maxX, rb.maxX) - Math.max(b.minX, rb.minX);
      const ovZ = Math.min(b.maxZ, rb.maxZ) - Math.max(b.minZ, rb.minZ);
      if (ovX > EPS && ovZ > EPS) score += ovX * ovZ * 4; // overlap area
      // shared vertical edge
      if ((Math.abs(b.minX - rb.maxX) < 0.05 || Math.abs(b.maxX - rb.minX) < 0.05) && ovZ > EPS) score += ovZ;
      // shared horizontal edge
      if ((Math.abs(b.minZ - rb.maxZ) < 0.05 || Math.abs(b.maxZ - rb.minZ) < 0.05) && ovX > EPS) score += ovX;
    }
    if (score > 0 && (!best || score > best.score)) best = { zone, score };
  }
  return best ? best.zone : null;
}

export interface ZoneExtensionResult {
  floor: FloorLevel;
  joinedZone: FloorZone | null;
  createdZoneName: string | null;
}

/**
 * Add a rectangle to the floor plan.
 *  - mode "join": it becomes part of the part it touches (no wall between them).
 *  - mode "separate": it becomes a new part (walls appear around it automatically).
 * The new rectangle always takes priority: it carves its area out of other parts,
 * so you can even draw a closet INSIDE your bedroom.
 */
export function applyZoneExtension(
  floor: FloorLevel,
  p: {
    x1: number;
    z1: number;
    x2: number;
    z2: number;
    mode: "join" | "separate";
    targetZoneId?: string | null;
    newZoneName: string;
    category: ZoneCategory;
    floorColor: string;
  }
): ZoneExtensionResult {
  const b: RectBounds = {
    minX: r2(Math.min(p.x1, p.x2)),
    maxX: r2(Math.max(p.x1, p.x2)),
    minZ: r2(Math.min(p.z1, p.z2)),
    maxZ: r2(Math.max(p.z1, p.z2)),
  };
  if (b.maxX - b.minX < 0.4 || b.maxZ - b.minZ < 0.4) {
    return { floor, joinedZone: null, createdZoneName: null };
  }

  let target: FloorZone | null = null;
  if (p.mode === "join") {
    target =
      (p.targetZoneId ? floor.zones.find((z) => z.id === p.targetZoneId) || null : null) ||
      findTouchingZone(floor, b);
  }

  const newRect = boundsToRect(b, uid("rect"));

  let zones: FloorZone[] = floor.zones
    .map((z) => {
      if (target && z.id === target.id) return z;
      return {
        ...z,
        rects: z.rects.flatMap((r) => {
          const rb = rectBounds(r);
          const parts = subtractBounds(rb, b);
          if (parts.length === 1 && parts[0] === rb) return [r];
          return parts.map((nb) => boundsToRect(nb, uid("rect")));
        }),
      };
    })
    .filter((z) => z.rects.length > 0);

  let createdZoneName: string | null = null;
  if (target) {
    zones = zones.map((z) => (z.id === target!.id ? { ...z, rects: [...z.rects, newRect] } : z));
  } else {
    createdZoneName = p.newZoneName.trim() || ZONE_CATEGORY_META[p.category].label;
    zones.push({
      id: uid("zone"),
      name: createdZoneName,
      category: p.category,
      floorColor: p.floorColor,
      showLabel: true,
      rects: [newRect],
    });
  }

  return {
    floor: regenerateWalls({ ...floor, zones }),
    joinedZone: target,
    createdZoneName,
  };
}

/** Merge part `sourceId` into part `targetId` → the wall between them disappears. */
export function mergeZones(floor: FloorLevel, sourceId: string, targetId: string): FloorLevel {
  if (sourceId === targetId) return floor;
  const source = floor.zones.find((z) => z.id === sourceId);
  if (!source) return floor;
  const zones = floor.zones
    .filter((z) => z.id !== sourceId)
    .map((z) => (z.id === targetId ? { ...z, rects: [...z.rects, ...source.rects] } : z));
  return regenerateWalls({ ...floor, zones });
}

/** Turn one block of a part into its own part → walls appear around it. */
export function splitRectAsNewZone(
  floor: FloorLevel,
  zoneId: string,
  rectId: string,
  category: ZoneCategory
): FloorLevel {
  const zone = floor.zones.find((z) => z.id === zoneId);
  const rect = zone?.rects.find((r) => r.id === rectId);
  if (!zone || !rect || zone.rects.length < 2) return floor;
  const meta = ZONE_CATEGORY_META[category];
  const zones: FloorZone[] = floor.zones.map((z) =>
    z.id === zoneId ? { ...z, rects: z.rects.filter((r) => r.id !== rectId) } : z
  );
  zones.push({
    id: uid("zone"),
    name: meta.label,
    category,
    floorColor: meta.color,
    showLabel: true,
    rects: [rect],
  });
  return regenerateWalls({ ...floor, zones });
}

/** Approximate 2D footprint [widthX, depthZ] in meters */
export function getFurnitureFootprint(catalogType: string): [number, number] {
  switch (catalogType) {
    case "bed":
      return [1.45, 2.0];
    case "nightstand":
      return [0.48, 0.44];
    case "desk":
      return [1.25, 0.65];
    case "tv_stand":
      return [1.5, 0.44];
    case "wardrobe":
      return [1.2, 0.58];
    case "closet_rack":
      return [1.3, 0.48];
    case "toilet":
      return [0.42, 0.62];
    case "sink_vanity":
      return [0.8, 0.52];
    case "shower":
      return [0.95, 0.95];
    case "sofa":
      return [1.9, 0.85];
    case "stairs":
      return [1.0, 2.4];
    case "rug":
      return [1.8, 1.3];
    default:
      return [0.75, 0.75];
  }
}
