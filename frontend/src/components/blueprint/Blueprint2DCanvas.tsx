import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DoorOpen,
  Eraser,
  Maximize2,
  MousePointer,
  Pencil,
  PlusSquare,
  Redo2,
  RotateCw,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useHouseStore } from "../../store/useHouseStore";
import {
  collectSnapFeatures,
  computeZoneAreas,
  findNearestWall,
  findTouchingZone,
  getFurnitureFootprint,
  projectPointToWall,
  snap,
  snapEndpointToExistingCorners,
  snapToFeatures,
  splitWallByOpenings,
  wallLength,
  ZONE_CATEGORY_META,
  ZONE_CATEGORY_ORDER,
} from "../../geometry/floorplanGeometry";
import { FurnitureItem, OpeningKind, WallSegment, ZoneRect } from "../../types";

type DragAction =
  | { type: "pan"; startClientX: number; startClientY: number; origPanX: number; origPanY: number }
  | { type: "draw_zone"; x1: number; z1: number; x2: number; z2: number }
  | { type: "draw_wall"; x1: number; z1: number; x2: number; z2: number }
  | { type: "move_furniture"; id: string; offsetX: number; offsetZ: number }
  | { type: "move_device"; id: string; offsetX: number; offsetZ: number }
  | { type: "move_opening"; id: string; wallId: string }
  | { type: "move_wall_endpoint"; wallId: string; endpoint: 1 | 2 }
  | {
      type: "resize_rect_edge";
      zoneId: string;
      rectId: string;
      edge: "N" | "S" | "W" | "E";
      origRect: ZoneRect;
    };

export const Blueprint2DCanvas: React.FC = () => {
  const layout = useHouseStore((s) => s.layout);
  const devices = useHouseStore((s) => s.devices);
  const activeFloorId = useHouseStore((s) => s.activeFloorId);
  const builderTool = useHouseStore((s) => s.builderTool);
  const setBuilderTool = useHouseStore((s) => s.setBuilderTool);

  const extendCategory = useHouseStore((s) => s.extendCategory);
  const extendZoneName = useHouseStore((s) => s.extendZoneName);
  const extendOpenMerge = useHouseStore((s) => s.extendOpenMerge);
  const setExtendOptions = useHouseStore((s) => s.setExtendOptions);

  const openingKindToPlace = useHouseStore((s) => s.openingKindToPlace);
  const openingWidthToPlace = useHouseStore((s) => s.openingWidthToPlace);
  const setOpeningOptions = useHouseStore((s) => s.setOpeningOptions);

  const selectedEntity = useHouseStore((s) => s.selectedEntity);
  const setSelectedEntity = useHouseStore((s) => s.setSelectedEntity);

  const pastLayouts = useHouseStore((s) => s.pastLayouts);
  const futureLayouts = useHouseStore((s) => s.futureLayouts);
  const undo = useHouseStore((s) => s.undo);
  const redo = useHouseStore((s) => s.redo);
  const pushUndoSnapshot = useHouseStore((s) => s.pushUndoSnapshot);
  const commitLayout = useHouseStore((s) => s.commitLayout);

  const extendZoneByBox = useHouseStore((s) => s.extendZoneByBox);
  const updateZoneRect = useHouseStore((s) => s.updateZoneRect);
  const deleteZoneRect = useHouseStore((s) => s.deleteZoneRect);
  const addWallSegment = useHouseStore((s) => s.addWallSegment);
  const updateWallSegment = useHouseStore((s) => s.updateWallSegment);
  const deleteWallSegment = useHouseStore((s) => s.deleteWallSegment);
  const addWallOpening = useHouseStore((s) => s.addWallOpening);
  const updateWallOpening = useHouseStore((s) => s.updateWallOpening);
  const deleteWallOpening = useHouseStore((s) => s.deleteWallOpening);
  const updateFurniture = useHouseStore((s) => s.updateFurniture);
  const deleteFurniture = useHouseStore((s) => s.deleteFurniture);
  const updateDeviceNode = useHouseStore((s) => s.updateDeviceNode);
  const deleteDeviceNode = useHouseStore((s) => s.deleteDeviceNode);
  const deleteSelectedEntity = useHouseStore((s) => s.deleteSelectedEntity);

  const svgRef = useRef<SVGSVGElement>(null);
  const [ppm, setPpm] = useState<number>(64); // pixels per meter
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({
    w: 700,
    h: 600,
  });
  const [drag, setDrag] = useState<DragAction | null>(null);
  const [hoverWorld, setHoverWorld] = useState<[number, number] | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ xs: number[]; zs: number[] }>({
    xs: [],
    zs: [],
  });

  const floor = useMemo(() => {
    if (!layout || layout.floors.length === 0) return null;
    return (
      layout.floors.find((f) => f.id === activeFloorId) || layout.floors[0]
    );
  }, [layout, activeFloorId]);

  const lowerFloor = useMemo(() => {
    if (!layout || !floor || floor.levelIndex <= 0) return null;
    return (
      layout.floors.find((f) => f.levelIndex === floor.levelIndex - 1) || null
    );
  }, [layout, floor]);

  // Observe SVG container resize (especially when toggling Split <-> Full 2D)
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 10 && height > 10) {
          setSvgSize({ w: width, h: height });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Touch: pinch to zoom + two-finger pan (cancels any single-finger drawing/drag)
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    let last: { dist: number; cx: number; cy: number } | null = null;
    const info = (t: TouchList) => {
      const a = t[0];
      const b = t[1];
      return {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
        cx: (a.clientX + b.clientX) / 2,
        cy: (a.clientY + b.clientY) / 2,
      };
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        last = info(e.touches);
        setDrag(null);
        setSnapGuides({ xs: [], zs: [] });
      }
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && last) {
        e.preventDefault();
        const cur = info(e.touches);
        const prev = last;
        const factor = cur.dist / prev.dist;
        setPpm((p) => Math.max(24, Math.min(180, Math.round(p * factor))));
        setPan((p) => ({
          x: p.x + (cur.cx - prev.cx),
          y: p.y + (cur.cy - prev.cy),
        }));
        last = cur;
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) last = null;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  // Keyboard shortcuts: Ctrl+Z, Ctrl+Y, R (rotate 90°), Delete
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) void redo();
        else void undo();
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") {
        ev.preventDefault();
        void redo();
      } else if (ev.key === "Delete" || ev.key === "Backspace") {
        if (selectedEntity) {
          ev.preventDefault();
          void deleteSelectedEntity();
        }
      } else if (ev.key.toLowerCase() === "r" && selectedEntity && floor) {
        if (selectedEntity.kind === "furniture") {
          const it = floor.furniture.find((f) => f.id === selectedEntity.id);
          if (it) {
            pushUndoSnapshot();
            void updateFurniture(it.id, {
              rotationY: Number(
                ((it.rotationY + Math.PI / 2) % (Math.PI * 2)).toFixed(4)
              ),
            });
          }
        } else if (selectedEntity.kind === "deviceNode") {
          const nd = floor.deviceNodes.find((n) => n.id === selectedEntity.id);
          if (nd) {
            pushUndoSnapshot();
            void updateDeviceNode(nd.id, {
              rotationY: Number(
                ((nd.rotationY + Math.PI / 2) % (Math.PI * 2)).toFixed(4)
              ),
            });
          }
        }
      } else if (ev.key === "Escape") {
        setDrag(null);
        setBuilderTool("select");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    undo,
    redo,
    selectedEntity,
    deleteSelectedEntity,
    floor,
    pushUndoSnapshot,
    updateFurniture,
    updateDeviceNode,
    setBuilderTool,
  ]);

  const worldToScreen = (wx: number, wz: number): [number, number] => [
    svgSize.w / 2 + pan.x + wx * ppm,
    svgSize.h / 2 + pan.y + wz * ppm,
  ];

  const clientToWorld = (clientX: number, clientY: number): [number, number] => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - svgSize.w / 2 - pan.x) / ppm;
    const wz = (sy - svgSize.h / 2 - pan.y) / ppm;
    return [wx, wz];
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setPpm((prev) => Math.max(24, Math.min(180, Math.round(prev * factor))));
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!floor) return;
    if (!e.isPrimary) return;
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    const [wx, wz] = clientToWorld(e.clientX, e.clientY);

    // Middle or Right mouse button always pans
    if (e.button === 1 || e.button === 2) {
      setDrag({
        type: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      });
      return;
    }

    if (builderTool === "extend_zone") {
      const feats = collectSnapFeatures(floor);
      const sx = snapToFeatures(wx, feats.xs, 0.22, 0.1).v;
      const sz = snapToFeatures(wz, feats.zs, 0.22, 0.1).v;
      setDrag({ type: "draw_zone", x1: sx, z1: sz, x2: sx, z2: sz });
      return;
    }

    if (builderTool === "draw_wall") {
      const [sx, sz] = snapEndpointToExistingCorners(wx, wz, floor.walls, 0.1);
      setDrag({ type: "draw_wall", x1: sx, z1: sz, x2: sx, z2: sz });
      return;
    }

    if (builderTool === "place_opening") {
      const hit = findNearestWall(wx, wz, floor.walls, 0.45);
      if (hit) {
        void addWallOpening(
          hit.wall.id,
          hit.offset,
          openingKindToPlace,
          openingWidthToPlace
        );
      }
      return;
    }

    // Default in 'select' or 'erase' on empty space: deselect & pan
    setSelectedEntity(null);
    setDrag({
      type: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!floor) return;
    if (!e.isPrimary) return;
    const [wx, wz] = clientToWorld(e.clientX, e.clientY);
    setHoverWorld([wx, wz]);

    if (!drag) return;

    if (drag.type === "pan") {
      setPan({
        x: drag.origPanX + (e.clientX - drag.startClientX),
        y: drag.origPanY + (e.clientY - drag.startClientY),
      });
      return;
    }

    if (drag.type === "draw_zone") {
      const feats = collectSnapFeatures(floor);
      const rx = snapToFeatures(wx, feats.xs, 0.22, 0.1);
      const rz = snapToFeatures(wz, feats.zs, 0.22, 0.1);
      setSnapGuides({
        xs: rx.snapped ? [rx.v] : [],
        zs: rz.snapped ? [rz.v] : [],
      });
      setDrag({
        ...drag,
        x2: rx.v,
        z2: rz.v,
      });
      return;
    }

    if (drag.type === "draw_wall") {
      let [tx, tz] = snapEndpointToExistingCorners(wx, wz, floor.walls, 0.1);
      // Orthogonal snap helper if nearly horizontal or vertical (unless Shift held)
      if (!e.shiftKey) {
        if (Math.abs(tx - drag.x1) < 0.16) tx = drag.x1;
        else if (Math.abs(tz - drag.z1) < 0.16) tz = drag.z1;
      }
      setDrag({ ...drag, x2: tx, z2: tz });
      return;
    }

    if (drag.type === "move_furniture") {
      const targetX = snap(wx - drag.offsetX, 0.05);
      const targetZ = snap(wz - drag.offsetZ, 0.05);
      const item = floor.furniture.find((f) => f.id === drag.id);
      if (!item) return;

      // Soft wall-angle alignment if dragged close to a wall
      let nextRot = item.rotationY;
      const nearWall = findNearestWall(targetX, targetZ, floor.walls, 0.35);
      if (nearWall && !e.shiftKey && item.catalogType !== "rug") {
        const wallAng = Math.atan2(
          -(nearWall.wall.z2 - nearWall.wall.z1),
          nearWall.wall.x2 - nearWall.wall.x1
        );
        // Snap orientation to nearest 90-deg relative to wall if very close
        const diff = ((item.rotationY - wallAng) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2);
        if (diff < 0.12 || diff > Math.PI / 2 - 0.12) {
          nextRot = Number(
            (Math.round((item.rotationY - wallAng) / (Math.PI / 2)) * (Math.PI / 2) + wallAng).toFixed(4)
          );
        }
      }

      void updateFurniture(
        drag.id,
        {
          position: [targetX, item.position[1], targetZ],
          rotationY: nextRot,
        },
        false
      );
      return;
    }

    if (drag.type === "move_device") {
      const node = floor.deviceNodes.find((n) => n.id === drag.id);
      if (!node) return;
      void updateDeviceNode(
        drag.id,
        {
          position: [
            snap(wx - drag.offsetX, 0.05),
            node.position[1],
            snap(wz - drag.offsetZ, 0.05),
          ],
        },
        false
      );
      return;
    }

    if (drag.type === "move_opening") {
      const hostWall = floor.walls.find((w) => w.id === drag.wallId);
      const op = floor.openings.find((o) => o.id === drag.id);
      if (!hostWall || !op) return;
      const proj = projectPointToWall(wx, wz, hostWall);
      const minOff = op.width / 2 + 0.05;
      const maxOff = Math.max(minOff, proj.length - op.width / 2 - 0.05);
      const clampedOffset = snap(
        Math.max(minOff, Math.min(maxOff, proj.offset)),
        0.05
      );
      void updateWallOpening(op.id, { offset: clampedOffset }, false);
      return;
    }

    if (drag.type === "move_wall_endpoint") {
      const otherWalls = floor.walls.filter((w) => w.id !== drag.wallId);
      const [sx, sz] = snapEndpointToExistingCorners(wx, wz, otherWalls, 0.1);
      if (drag.endpoint === 1) {
        void updateWallSegment(drag.wallId, { x1: sx, z1: sz }, false);
      } else {
        void updateWallSegment(drag.wallId, { x2: sx, z2: sz }, false);
      }
      return;
    }

    if (drag.type === "resize_rect_edge") {
      const r = drag.origRect;
      const feats = collectSnapFeatures(floor, drag.rectId);
      let minX = r.x - r.width / 2;
      let maxX = r.x + r.width / 2;
      let minZ = r.z - r.depth / 2;
      let maxZ = r.z + r.depth / 2;

      const guideXs: number[] = [];
      const guideZs: number[] = [];

      if (drag.edge === "W") {
        const s = snapToFeatures(wx, feats.xs, 0.22, 0.1);
        minX = Math.min(maxX - 0.5, s.v);
        if (s.snapped) guideXs.push(s.v);
      }
      if (drag.edge === "E") {
        const s = snapToFeatures(wx, feats.xs, 0.22, 0.1);
        maxX = Math.max(minX + 0.5, s.v);
        if (s.snapped) guideXs.push(s.v);
      }
      if (drag.edge === "N") {
        const s = snapToFeatures(wz, feats.zs, 0.22, 0.1);
        minZ = Math.min(maxZ - 0.5, s.v);
        if (s.snapped) guideZs.push(s.v);
      }
      if (drag.edge === "S") {
        const s = snapToFeatures(wz, feats.zs, 0.22, 0.1);
        maxZ = Math.max(minZ + 0.5, s.v);
        if (s.snapped) guideZs.push(s.v);
      }
      setSnapGuides({ xs: guideXs, zs: guideZs });

      void updateZoneRect(
        drag.zoneId,
        drag.rectId,
        {
          x: Number(((minX + maxX) / 2).toFixed(2)),
          z: Number(((minZ + maxZ) / 2).toFixed(2)),
          width: Number((maxX - minX).toFixed(2)),
          depth: Number((maxZ - minZ).toFixed(2)),
        },
        false
      );
    }
  };

  const handleSvgPointerUp = async () => {
    if (!drag) return;
    const finished = drag;
    setDrag(null);
    setSnapGuides({ xs: [], zs: [] });

    if (finished.type === "draw_zone") {
      if (
        Math.abs(finished.x2 - finished.x1) >= 0.4 &&
        Math.abs(finished.z2 - finished.z1) >= 0.4
      ) {
        await extendZoneByBox(
          finished.x1,
          finished.z1,
          finished.x2,
          finished.z2
        );
      }
      return;
    }

    if (finished.type === "draw_wall") {
      if (Math.hypot(finished.x2 - finished.x1, finished.z2 - finished.z1) >= 0.2) {
        await addWallSegment(
          finished.x1,
          finished.z1,
          finished.x2,
          finished.z2
        );
      }
      return;
    }

    if (
      finished.type === "move_furniture" ||
      finished.type === "move_device" ||
      finished.type === "move_opening" ||
      finished.type === "move_wall_endpoint" ||
      finished.type === "resize_rect_edge"
    ) {
      const latest = useHouseStore.getState().layout;
      if (latest) {
        await commitLayout(latest, false);
      }
    }
  };

  const zoneAreas = useMemo(
    () => (floor ? computeZoneAreas(floor.zones) : {}),
    [floor]
  );

  const openingHoverPreview = useMemo(() => {
    if (builderTool !== "place_opening" || !hoverWorld || !floor) return null;
    return findNearestWall(hoverWorld[0], hoverWorld[1], floor.walls, 0.45);
  }, [builderTool, hoverWorld, floor]);

  if (!floor) return null;

  const renderGrid = () => {
    const lines: React.ReactNode[] = [];
    const worldMinX = Math.floor((-svgSize.w / 2 - pan.x) / ppm) - 1;
    const worldMaxX = Math.ceil((svgSize.w / 2 - pan.x) / ppm) + 1;
    const worldMinZ = Math.floor((-svgSize.h / 2 - pan.y) / ppm) - 1;
    const worldMaxZ = Math.ceil((svgSize.h / 2 - pan.y) / ppm) + 1;

    const minorStep = ppm >= 48 ? 0.2 : 0.5;
    for (
      let x = Math.floor(worldMinX / minorStep) * minorStep;
      x <= worldMaxX;
      x = Number((x + minorStep).toFixed(2))
    ) {
      const [sx] = worldToScreen(x, 0);
      const isMajor = Math.abs(x - Math.round(x)) < 0.01;
      lines.push(
        <line
          key={`gx-${x}`}
          x1={sx}
          y1={0}
          x2={sx}
          y2={svgSize.h}
          stroke={isMajor ? "rgba(148,163,184,0.22)" : "rgba(148,163,184,0.08)"}
          strokeWidth={isMajor ? 1.2 : 0.8}
        />
      );
    }

    for (
      let z = Math.floor(worldMinZ / minorStep) * minorStep;
      z <= worldMaxZ;
      z = Number((z + minorStep).toFixed(2))
    ) {
      const [, sy] = worldToScreen(0, z);
      const isMajor = Math.abs(z - Math.round(z)) < 0.01;
      lines.push(
        <line
          key={`gz-${z}`}
          x1={0}
          y1={sy}
          x2={svgSize.w}
          y2={sy}
          stroke={isMajor ? "rgba(148,163,184,0.22)" : "rgba(148,163,184,0.08)"}
          strokeWidth={isMajor ? 1.2 : 0.8}
        />
      );
    }
    return lines;
  };

  const renderWall2D = (w: WallSegment) => {
    const isSel =
      selectedEntity?.kind === "wall" && selectedEntity.id === w.id;
    const { spans, openings, length } = splitWallByOpenings(w, floor.openings);
    if (length < 0.05) return null;
    const ux = (w.x2 - w.x1) / length;
    const uz = (w.z2 - w.z1) / length;
    const nx = -uz;
    const nz = ux;
    const strokePx = Math.max(5, w.thickness * ppm);

    const [mxScreen, mzScreen] = worldToScreen(
      (w.x1 + w.x2) / 2 + nx * 0.22,
      (w.z1 + w.z2) / 2 + nz * 0.22
    );

    return (
      <g key={w.id}>
        {/* Solid wall spans */}
        {spans.map((sp, idx) => {
          const [sx1, sy1] = worldToScreen(
            w.x1 + ux * sp.start,
            w.z1 + uz * sp.start
          );
          const [sx2, sy2] = worldToScreen(
            w.x1 + ux * sp.end,
            w.z1 + uz * sp.end
          );
          return (
            <line
              key={`${w.id}-sp-${idx}`}
              x1={sx1}
              y1={sy1}
              x2={sx2}
              y2={sy2}
              stroke={
                builderTool === "erase"
                  ? "#f87171"
                  : isSel
                  ? "#38bdf8"
                  : "#e2e8f0"
              }
              strokeWidth={strokePx}
              strokeLinecap="square"
              style={{ cursor: builderTool === "erase" ? "not-allowed" : "pointer" }}
              onPointerDown={(ev) => {
                if (builderTool === "place_opening" || builderTool === "extend_zone" || builderTool === "draw_wall") {
                  return;
                }
                ev.stopPropagation();
                if (builderTool === "erase") {
                  void deleteWallSegment(w.id);
                } else {
                  setSelectedEntity({ kind: "wall", id: w.id });
                }
              }}
            />
          );
        })}

        {/* Openings hosted on this wall */}
        {openings.map(({ opening, start, end, center, width }) => {
          const [ox1, oy1] = worldToScreen(
            w.x1 + ux * start,
            w.z1 + uz * start
          );
          const [ox2, oy2] = worldToScreen(w.x1 + ux * end, w.z1 + uz * end);
          const [ocx, ocy] = worldToScreen(
            w.x1 + ux * center,
            w.z1 + uz * center
          );
          const isOpSel =
            selectedEntity?.kind === "opening" &&
            selectedEntity.id === opening.id;

          const dirSign = opening.flipDoor ? -1 : 1;
          const [leafTipX, leafTipY] = worldToScreen(
            w.x1 + ux * start + nx * width * dirSign,
            w.z1 + uz * start + nz * width * dirSign
          );

          return (
            <g
              key={opening.id}
              style={{ cursor: "grab" }}
              onPointerDown={(ev) => {
                ev.stopPropagation();
                if (builderTool === "erase") {
                  void deleteWallOpening(opening.id);
                  return;
                }
                pushUndoSnapshot();
                setSelectedEntity({ kind: "opening", id: opening.id });
                setDrag({
                  type: "move_opening",
                  id: opening.id,
                  wallId: w.id,
                });
              }}
            >
              {/* Invisible thick hit target */}
              <line
                x1={ox1}
                y1={oy1}
                x2={ox2}
                y2={oy2}
                stroke="transparent"
                strokeWidth={strokePx + 12}
              />

              {opening.kind === "archway" && (
                <line
                  x1={ox1}
                  y1={oy1}
                  x2={ox2}
                  y2={oy2}
                  stroke={isOpSel ? "#38bdf8" : "#fbbf24"}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}

              {opening.kind === "window" && (
                <>
                  <line
                    x1={ox1}
                    y1={oy1}
                    x2={ox2}
                    y2={oy2}
                    stroke="#0f172a"
                    strokeWidth={strokePx}
                  />
                  <line
                    x1={ox1}
                    y1={oy1}
                    x2={ox2}
                    y2={oy2}
                    stroke={isOpSel ? "#38bdf8" : "#7dd3fc"}
                    strokeWidth={3}
                  />
                </>
              )}

              {opening.kind === "door" && (
                <>
                  <line
                    x1={ox1}
                    y1={oy1}
                    x2={leafTipX}
                    y2={leafTipY}
                    stroke={isOpSel ? "#38bdf8" : "#fbbf24"}
                    strokeWidth={2.5}
                  />
                  <line
                    x1={leafTipX}
                    y1={leafTipY}
                    x2={ox2}
                    y2={oy2}
                    stroke="rgba(251,191,36,0.45)"
                    strokeWidth={1.3}
                    strokeDasharray="3 3"
                  />
                </>
              )}

              {/* Opening grip dot */}
              <circle
                cx={ocx}
                cy={ocy}
                r={isOpSel ? 5.5 : 4}
                fill={
                  opening.kind === "window"
                    ? "#38bdf8"
                    : "#fbbf24"
                }
                stroke="#0f172a"
                strokeWidth={1.5}
              />
            </g>
          );
        })}

        {/* Metric length label */}
        {length >= 0.5 && ppm >= 36 && (
          <text
            x={mxScreen}
            y={mzScreen}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={isSel ? "#38bdf8" : "rgba(226,232,240,0.72)"}
            fontSize={10.5}
            fontWeight={600}
            style={{ pointerEvents: "none", userSelect: "none" }}
          >
            {length.toFixed(2)} m
          </text>
        )}

        {/* Draggable Wall Endpoints when wall is selected */}
        {isSel &&
          (
            [
              [1, w.x1, w.z1],
              [2, w.x2, w.z2],
            ] as const
          ).map(([ep, ex, ez]) => {
            const [esx, esy] = worldToScreen(ex, ez);
            return (
              <circle
                key={`ep-${ep}`}
                cx={esx}
                cy={esy}
                r={6.5}
                fill="#38bdf8"
                stroke="#090d16"
                strokeWidth={2}
                style={{ cursor: "crosshair" }}
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  pushUndoSnapshot();
                  setDrag({
                    type: "move_wall_endpoint",
                    wallId: w.id,
                    endpoint: ep,
                  });
                }}
              />
            );
          })}
      </g>
    );
  };

  const renderFurniture2D = (item: FurnitureItem) => {
    const [baseW, baseD] = getFurnitureFootprint(item.catalogType);
    const wPx = baseW * item.scale[0] * ppm;
    const dPx = baseD * item.scale[2] * ppm;
    const [cx, cy] = worldToScreen(item.position[0], item.position[2]);
    const rotDeg = (-item.rotationY * 180) / Math.PI;
    const isSel =
      selectedEntity?.kind === "furniture" && selectedEntity.id === item.id;

    return (
      <g
        key={item.id}
        transform={`translate(${cx}, ${cy}) rotate(${rotDeg})`}
        style={{ cursor: builderTool === "erase" ? "not-allowed" : "grab" }}
        onPointerDown={(ev) => {
          if (builderTool === "extend_zone" || builderTool === "draw_wall" || builderTool === "place_opening") {
            return;
          }
          ev.stopPropagation();
          if (builderTool === "erase") {
            void deleteFurniture(item.id);
            return;
          }
          const [wx, wz] = clientToWorld(ev.clientX, ev.clientY);
          pushUndoSnapshot();
          setSelectedEntity({ kind: "furniture", id: item.id });
          setDrag({
            type: "move_furniture",
            id: item.id,
            offsetX: wx - item.position[0],
            offsetZ: wz - item.position[2],
          });
        }}
      >
        <rect
          x={-wPx / 2}
          y={-dPx / 2}
          width={wPx}
          height={dPx}
          rx={4}
          fill={
            item.catalogType === "shower"
              ? "rgba(56,189,248,0.22)"
              : item.catalogType === "toilet" || item.catalogType === "sink_vanity"
              ? "rgba(248,250,252,0.85)"
              : "rgba(30,41,59,0.86)"
          }
          stroke={isSel ? "#38bdf8" : "rgba(203,213,225,0.65)"}
          strokeWidth={isSel ? 2.2 : 1.2}
        />

        {/* Architectural inner detail for bed / stairs / toilet */}
        {item.catalogType === "bed" && (
          <>
            <rect
              x={-wPx * 0.4}
              y={-dPx * 0.42}
              width={wPx * 0.34}
              height={dPx * 0.16}
              rx={2}
              fill="#f8fafc"
            />
            <rect
              x={wPx * 0.06}
              y={-dPx * 0.42}
              width={wPx * 0.34}
              height={dPx * 0.16}
              rx={2}
              fill="#f8fafc"
            />
          </>
        )}

        {item.catalogType === "stairs" &&
          [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((f) => (
            <line
              key={f}
              x1={-wPx / 2}
              y1={-dPx / 2 + dPx * f}
              x2={wPx / 2}
              y2={-dPx / 2 + dPx * f}
              stroke="#94a3b8"
              strokeWidth={1}
            />
          ))}

        <text
          x={0}
          y={2}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={
            item.catalogType === "toilet" || item.catalogType === "sink_vanity"
              ? "#0f172a"
              : "#f1f5f9"
          }
          fontSize={Math.max(8.5, Math.min(11, wPx * 0.22))}
          fontWeight={600}
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          {item.label}
        </text>
      </g>
    );
  };

  return (
    <div className="blueprint-pane">
      {/* Top 2D Architectural Tool Ribbon */}
      <div className="blueprint-ribbon">
        <div className="tool-group">
          <button
            type="button"
            className={`bp-tool-btn ${builderTool === "select" ? "active" : ""}`}
            title="Seleccionar y mover muebles, esquinas, huecos o estirar pisos"
            onClick={() => setBuilderTool("select")}
          >
            <MousePointer size={14} /> Mover
          </button>
          <button
            type="button"
            className={`bp-tool-btn ${
              builderTool === "extend_zone" ? "active" : ""
            }`}
            title="Arrastra un rectángulo para agregar/extender pasillo, cuarto, clóset o baño"
            onClick={() => setBuilderTool("extend_zone")}
          >
            <PlusSquare size={14} /> Extender Zona
          </button>
          <button
            type="button"
            className={`bp-tool-btn ${
              builderTool === "draw_wall" ? "active" : ""
            }`}
            title="Dibuja cualquier muro punto a punto con medidas reales"
            onClick={() => setBuilderTool("draw_wall")}
          >
            <Pencil size={14} /> Pared
          </button>
          <button
            type="button"
            className={`bp-tool-btn ${
              builderTool === "place_opening" ? "active" : ""
            }`}
            title="Haz clic sobre cualquier pared para insertar hueco de pasillo, puerta o ventana"
            onClick={() => setBuilderTool("place_opening")}
          >
            <DoorOpen size={14} /> Hueco / Puerta
          </button>
          <button
            type="button"
            className={`bp-tool-btn danger ${
              builderTool === "erase" ? "active" : ""
            }`}
            title="Haz clic en cualquier pared, hueco, piso o mueble para demolerlo"
            onClick={() => setBuilderTool("erase")}
          >
            <Eraser size={14} /> Demoler
          </button>
        </div>

        <div className="tool-group">
          <button
            type="button"
            className="bp-icon-btn"
            disabled={pastLayouts.length === 0}
            title="Deshacer (Ctrl+Z)"
            onClick={() => void undo()}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="bp-icon-btn"
            disabled={futureLayouts.length === 0}
            title="Rehacer (Ctrl+Y)"
            onClick={() => void redo()}
          >
            <Redo2 size={15} />
          </button>
          {selectedEntity &&
            (selectedEntity.kind === "furniture" ||
              selectedEntity.kind === "deviceNode") && (
              <button
                type="button"
                className="bp-icon-btn"
                title="Girar 90° (Tecla R)"
                onClick={() => {
                  if (selectedEntity.kind === "furniture") {
                    const it = floor.furniture.find(
                      (f) => f.id === selectedEntity.id
                    );
                    if (it) {
                      pushUndoSnapshot();
                      void updateFurniture(it.id, {
                        rotationY: Number(
                          ((it.rotationY + Math.PI / 2) % (Math.PI * 2)).toFixed(4)
                        ),
                      });
                    }
                  } else {
                    const nd = floor.deviceNodes.find(
                      (n) => n.id === selectedEntity.id
                    );
                    if (nd) {
                      pushUndoSnapshot();
                      void updateDeviceNode(nd.id, {
                        rotationY: Number(
                          ((nd.rotationY + Math.PI / 2) % (Math.PI * 2)).toFixed(4)
                        ),
                      });
                    }
                  }
                }}
              >
                <RotateCw size={15} />
              </button>
            )}
        </div>
      </div>

      {/* Contextual Sub-Toolbar for Extend Zone OR Place Opening */}
      {builderTool === "extend_zone" && (
        <div className="blueprint-subbar">
          <span className="subbar-title">Qué vas a trazar:</span>
          {ZONE_CATEGORY_ORDER.filter((c) => c !== "other").map((cat) => {
            const meta = ZONE_CATEGORY_META[cat];
            const isSel = extendCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                className={`mini-pill ${isSel ? "active" : ""}`}
                onClick={() =>
                  setExtendOptions({
                    extendCategory: cat,
                    extendZoneName: meta.label,
                    extendFloorColor: meta.color,
                    extendOpenMerge: meta.join,
                    extendTargetZoneId:
                      meta.join && floor.zones[0] ? floor.zones[0].id : "new",
                  })
                }
              >
                {meta.emoji} {meta.label}
              </button>
            );
          })}
          <label className="subbar-toggle">
            <input
              type="checkbox"
              checked={extendOpenMerge}
              onChange={(e) =>
                setExtendOptions({
                  extendOpenMerge: e.target.checked,
                  extendTargetZoneId:
                    e.target.checked && floor.zones[0]
                      ? floor.zones[0].id
                      : "new",
                })
              }
            />
            <span>Unir abierto (sin pared entre medio)</span>
          </label>
        </div>
      )}

      {builderTool === "place_opening" && (
        <div className="blueprint-subbar">
          <span className="subbar-title">Tipo de abertura en pared:</span>
          {(
            [
              ["archway", "Hueco Pasillo (Completo)", 1.1],
              ["door", "Puerta", 0.9],
              ["window", "Ventana", 1.2],
            ] as Array<[OpeningKind, string, number]>
          ).map(([k, lbl, defW]) => (
            <button
              key={k}
              type="button"
              className={`mini-pill ${openingKindToPlace === k ? "active" : ""}`}
              onClick={() =>
                setOpeningOptions({
                  openingKindToPlace: k,
                  openingWidthToPlace: defW,
                })
              }
            >
              {lbl}
            </button>
          ))}
          <label className="subbar-inline-slider">
            <span>Ancho: {openingWidthToPlace.toFixed(1)} m</span>
            <input
              type="range"
              min="0.5"
              max="2.6"
              step="0.1"
              value={openingWidthToPlace}
              onChange={(e) =>
                setOpeningOptions({
                  openingWidthToPlace: Number(e.target.value),
                })
              }
            />
          </label>
        </div>
      )}

      {/* Main 2D Vector Blueprint SVG */}
      <svg
        ref={svgRef}
        className="blueprint-svg"
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={() => void handleSvgPointerUp()}
      >
        {renderGrid()}

        {/* Onion-skin ghost walls of the floor below (for multi-story 2+ floors!) */}
        {lowerFloor &&
          lowerFloor.walls.map((lw) => {
            const [x1, y1] = worldToScreen(lw.x1, lw.z1);
            const [x2, y2] = worldToScreen(lw.x2, lw.z2);
            return (
              <line
                key={`ghost-${lw.id}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="rgba(148,163,184,0.28)"
                strokeWidth={Math.max(4, lw.thickness * ppm)}
                strokeDasharray="6 6"
                style={{ pointerEvents: "none" }}
              />
            );
          })}

        {/* Floor Zones & Push/Pull Rectangles */}
        {floor.zones.map((zone) =>
          zone.rects.map((rect, rIdx) => {
            const [tlX, tlY] = worldToScreen(
              rect.x - rect.width / 2,
              rect.z - rect.depth / 2
            );
            const wPx = rect.width * ppm;
            const dPx = rect.depth * ppm;
            const isRectSel =
              selectedEntity?.kind === "zoneRect" &&
              selectedEntity.id === rect.id;

            return (
              <g key={rect.id}>
                <rect
                  x={tlX}
                  y={tlY}
                  width={wPx}
                  height={dPx}
                  fill={zone.floorColor}
                  fillOpacity={0.38}
                  stroke={
                    isRectSel ? "#38bdf8" : "rgba(255,255,255,0.12)"
                  }
                  strokeWidth={isRectSel ? 2 : 1}
                  onPointerDown={(ev) => {
                    if (
                      builderTool !== "select" &&
                      builderTool !== "erase"
                    ) {
                      return;
                    }
                    ev.stopPropagation();
                    if (builderTool === "erase") {
                      void deleteZoneRect(zone.id, rect.id);
                    } else {
                      setSelectedEntity({
                        kind: "zoneRect",
                        id: rect.id,
                        parentZoneId: zone.id,
                      });
                    }
                  }}
                />
                {zone.showLabel && rIdx === 0 && (
                  <text
                    x={tlX + wPx / 2}
                    y={tlY + dPx / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="rgba(241,245,249,0.75)"
                    fontSize={12}
                    fontWeight={700}
                    style={{ pointerEvents: "none", userSelect: "none" }}
                  >
                    {zone.name} ({(zoneAreas[zone.id] ?? rect.width * rect.depth).toFixed(1)} m²)
                  </text>
                )}

                {/* Sims-style Push/Pull Edge Handles when Floor Rect is selected */}
                {isRectSel &&
                  (
                    [
                      ["N", tlX + wPx / 2, tlY, "ns-resize"],
                      ["S", tlX + wPx / 2, tlY + dPx, "ns-resize"],
                      ["W", tlX, tlY + dPx / 2, "ew-resize"],
                      ["E", tlX + wPx, tlY + dPx / 2, "ew-resize"],
                    ] as const
                  ).map(([edge, hx, hy, cur]) => (
                    <rect
                      key={edge}
                      x={hx - 6}
                      y={hy - 6}
                      width={12}
                      height={12}
                      rx={3}
                      fill="#38bdf8"
                      stroke="#090d16"
                      strokeWidth={1.5}
                      style={{ cursor: cur }}
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        pushUndoSnapshot();
                        setDrag({
                          type: "resize_rect_edge",
                          zoneId: zone.id,
                          rectId: rect.id,
                          edge,
                          origRect: { ...rect },
                        });
                      }}
                    />
                  ))}
              </g>
            );
          })
        )}

        {/* Furniture footprints */}
        {floor.furniture.map(renderFurniture2D)}

        {/* Walls & Hosted Openings */}
        {floor.walls.map(renderWall2D)}

        {/* Smart Devices 2D Markers */}
        {floor.deviceNodes.map((node) => {
          const dev = devices[node.deviceId];
          const [sx, sy] = worldToScreen(node.position[0], node.position[2]);
          const isSel =
            selectedEntity?.kind === "deviceNode" &&
            selectedEntity.id === node.id;
          const glow =
            dev?.kind === "light" && dev.is_on
              ? dev.color_hex
              : dev?.kind === "tv" && dev.is_on
              ? "#38bdf8"
              : "#1e293b";
          const emoji =
            dev?.kind === "light" ? "💡" : dev?.kind === "tv" ? "📺" : "🔊";

          return (
            <g
              key={node.id}
              transform={`translate(${sx}, ${sy})`}
              style={{ cursor: "grab" }}
              onPointerDown={(ev) => {
                if (
                  builderTool === "extend_zone" ||
                  builderTool === "draw_wall" ||
                  builderTool === "place_opening"
                ) {
                  return;
                }
                ev.stopPropagation();
                if (builderTool === "erase") {
                  void deleteDeviceNode(node.id);
                  return;
                }
                const [wx, wz] = clientToWorld(ev.clientX, ev.clientY);
                pushUndoSnapshot();
                setSelectedEntity({ kind: "deviceNode", id: node.id });
                setDrag({
                  type: "move_device",
                  id: node.id,
                  offsetX: wx - node.position[0],
                  offsetZ: wz - node.position[2],
                });
              }}
            >
              <circle
                r={13}
                fill={glow}
                fillOpacity={0.85}
                stroke={isSel ? "#fbbf24" : "#38bdf8"}
                strokeWidth={isSel ? 2.8 : 1.6}
              />
              <text
                x={0}
                y={1}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={12}
                style={{ pointerEvents: "none", userSelect: "none" }}
              >
                {emoji}
              </text>
            </g>
          );
        })}

        {/* Magnetic alignment guide lines */}
        {snapGuides.xs.map((gx) => {
          const [sx] = worldToScreen(gx, 0);
          return (
            <line
              key={`sgx-${gx}`}
              x1={sx}
              y1={0}
              x2={sx}
              y2={svgSize.h}
              stroke="#38bdf8"
              strokeWidth={1.2}
              strokeDasharray="4 4"
              style={{ pointerEvents: "none" }}
            />
          );
        })}
        {snapGuides.zs.map((gz) => {
          const [, sy] = worldToScreen(0, gz);
          return (
            <line
              key={`sgz-${gz}`}
              x1={0}
              y1={sy}
              x2={svgSize.w}
              y2={sy}
              stroke="#38bdf8"
              strokeWidth={1.2}
              strokeDasharray="4 4"
              style={{ pointerEvents: "none" }}
            />
          );
        })}

        {/* Live Preview: Zone Extension Box */}
        {drag?.type === "draw_zone" &&
          (() => {
            const minX = Math.min(drag.x1, drag.x2);
            const maxX = Math.max(drag.x1, drag.x2);
            const minZ = Math.min(drag.z1, drag.z2);
            const maxZ = Math.max(drag.z1, drag.z2);
            const [sx, sy] = worldToScreen(minX, minZ);
            const wM = maxX - minX;
            const dM = maxZ - minZ;
            const touched = extendOpenMerge
              ? findTouchingZone(floor, { minX, maxX, minZ, maxZ })
              : null;
            return (
              <g style={{ pointerEvents: "none" }}>
                <rect
                  x={sx}
                  y={sy}
                  width={wM * ppm}
                  height={dM * ppm}
                  fill={
                    touched
                      ? "rgba(34,197,94,0.2)"
                      : "rgba(56,189,248,0.22)"
                  }
                  stroke={touched ? "#4ade80" : "#38bdf8"}
                  strokeWidth={2}
                  strokeDasharray="6 4"
                />
                <text
                  x={sx + (wM * ppm) / 2}
                  y={sy + (dM * ppm) / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#e0f2fe"
                  fontSize={11.5}
                  fontWeight={700}
                >
                  {touched
                    ? `Unir a ${touched.name} (${wM.toFixed(1)}×${dM.toFixed(1)}m)`
                    : `${extendZoneName} (${wM.toFixed(1)}×${dM.toFixed(1)}m)`}
                </text>
              </g>
            );
          })()}

        {/* Live Preview: Drawing Wall Segment */}
        {drag?.type === "draw_wall" &&
          (() => {
            const [sx1, sy1] = worldToScreen(drag.x1, drag.z1);
            const [sx2, sy2] = worldToScreen(drag.x2, drag.z2);
            const len = Math.hypot(drag.x2 - drag.x1, drag.z2 - drag.z1);
            return (
              <g style={{ pointerEvents: "none" }}>
                <line
                  x1={sx1}
                  y1={sy1}
                  x2={sx2}
                  y2={sy2}
                  stroke="#38bdf8"
                  strokeWidth={Math.max(5, 0.12 * ppm)}
                />
                <text
                  x={(sx1 + sx2) / 2}
                  y={(sy1 + sy2) / 2 - 12}
                  textAnchor="middle"
                  fill="#38bdf8"
                  fontSize={12}
                  fontWeight={700}
                >
                  {len.toFixed(2)} m
                </text>
              </g>
            );
          })()}

        {/* Live Preview: Hovering Opening on Wall */}
        {openingHoverPreview &&
          (() => {
            const [px, py] = worldToScreen(
              openingHoverPreview.projX,
              openingHoverPreview.projZ
            );
            return (
              <circle
                cx={px}
                cy={py}
                r={(openingWidthToPlace * ppm) / 2}
                fill="rgba(251,191,36,0.22)"
                stroke="#fbbf24"
                strokeWidth={2}
                strokeDasharray="4 3"
                style={{ pointerEvents: "none" }}
              />
            );
          })()}
      </svg>

      {/* Bottom-left Zoom Controls */}
      <div className="blueprint-zoom-controls">
        <button
          type="button"
          className="bp-icon-btn"
          title="Acercar"
          onClick={() => setPpm((p) => Math.min(180, Math.round(p * 1.2)))}
        >
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          className="bp-icon-btn"
          title="Alejar"
          onClick={() => setPpm((p) => Math.max(24, Math.round(p * 0.82)))}
        >
          <ZoomOut size={15} />
        </button>
        <button
          type="button"
          className="bp-icon-btn"
          title="Centrar plano"
          onClick={() => {
            setPan({ x: 0, y: 0 });
            setPpm(64);
          }}
        >
          <Maximize2 size={15} />
        </button>
        <span className="zoom-scale-label">Cuadrícula: 0.2m / 1.0m</span>
      </div>
    </div>
  );
};
