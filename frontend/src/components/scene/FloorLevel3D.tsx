import React, { useMemo, useRef } from "react";
import { ThreeEvent, useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import {
  AnyDeviceState,
  FloorLevel,
  SelectedEntity,
  WallOpening,
  WallSegment,
} from "../../types";
import {
  splitWallByOpenings,
  wallAngleY,
} from "../../geometry/floorplanGeometry";
import { FurnitureMesh } from "./FurnitureCatalog";
import { SmartDeviceMesh } from "./SmartDeviceMeshes";
import { GlbModel } from "./GlbModel";

interface Wall3DMeshProps {
  wall: WallSegment;
  openings: WallOpening[];
  wallHeight: number;
  floorCenter: [number, number];
  elevationY: number;
  cutawayWalls: boolean;
  isSelected: boolean;
  selectedOpeningId: string | null;
  isBuildMode: boolean;
  onSelectWall: () => void;
  onSelectOpening: (id: string) => void;
}

const EMPTY_OPENINGS: WallOpening[] = [];

const Wall3DMesh: React.FC<Wall3DMeshProps> = React.memo(({
  wall,
  openings,
  wallHeight,
  floorCenter,
  cutawayWalls,
  isSelected,
  selectedOpeningId,
  isBuildMode,
  onSelectWall,
  onSelectOpening,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const { spans, openings: normOpenings, length } = useMemo(
    () => splitWallByOpenings(wall, openings),
    [wall, openings]
  );

  const angle = wallAngleY(wall);
  const mx = (wall.x1 + wall.x2) / 2;
  const mz = (wall.z1 + wall.z2) / 2;

  useFrame(({ camera }) => {
    const grp = groupRef.current;
    if (!grp) return;

    let targetScale = 1.0;
    if (cutawayWalls) {
      if (!wall.isExterior) {
        // Interior partition walls (closet, bathroom, hallway) stay at crisp dollhouse height
        targetScale = 0.56;
      } else {
        // Outward vector from floor center to wall midpoint
        const outX = mx - floorCenter[0];
        const outZ = mz - floorCenter[1];
        const outLen = Math.hypot(outX, outZ) || 1;
        const camX = camera.position.x - mx;
        const camZ = camera.position.z - mz;
        const camLen = Math.hypot(camX, camZ) || 1;
        const dot = (outX / outLen) * (camX / camLen) + (outZ / outLen) * (camZ / camLen);
        targetScale = dot > 0.22 ? 0.11 : 0.62;
      }
    }

    if (Math.abs(grp.scale.y - targetScale) > 0.002) {
      grp.scale.y = THREE.MathUtils.lerp(grp.scale.y, targetScale, 0.16);
    }
  });

  if (length < 0.05) return null;

  const wallMatColor = isSelected && isBuildMode ? "#38bdf8" : wall.color;

  return (
    <group
      ref={groupRef}
      position={[wall.x1, 0, wall.z1]}
      rotation={[0, angle, 0]}
    >
      {/* Solid Wall Spans (origin at y=0 so group.scale.y scales cleanly from the floor up!) */}
      {spans.map((sp, idx) => {
        const halfT = wall.thickness / 2;
        const extStart = sp.start < 0.01 ? sp.start - halfT : sp.start;
        const extEnd = sp.end > length - 0.01 ? sp.end + halfT : sp.end;
        const segLen = extEnd - extStart;
        const centerAlong = (extStart + extEnd) / 2;
        return (
          <mesh
            key={idx}
            position={[centerAlong, wallHeight / 2, 0]}
            castShadow
            receiveShadow
            onClick={(e) => {
              if (!isBuildMode) return;
              e.stopPropagation();
              onSelectWall();
            }}
          >
            <boxGeometry args={[segLen, wallHeight, wall.thickness]} />
            <meshStandardMaterial color={wallMatColor} roughness={0.88} />
          </mesh>
        );
      })}

      {/* Openings: Archway (100% open top-to-bottom!), Door, Window */}
      {normOpenings.map(({ opening, center, width, start }) => {
        const isOpSel = isBuildMode && selectedOpeningId === opening.id;
        if (opening.kind === "archway") {
          // Full floor-to-top gap with no top bar, as requested!
          return null;
        }

        if (opening.kind === "window") {
          const sillH = wallHeight * 0.34;
          const glassH = wallHeight * 0.48;
          return (
            <group
              key={opening.id}
              onClick={(e) => {
                if (!isBuildMode) return;
                e.stopPropagation();
                onSelectOpening(opening.id);
              }}
            >
              {/* Lower sill wall */}
              <mesh
                position={[center, sillH / 2, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[width, sillH, wall.thickness]} />
                <meshStandardMaterial color={wallMatColor} roughness={0.88} />
              </mesh>
              {/* Translucent window pane */}
              <mesh position={[center, sillH + glassH / 2, 0]}>
                <boxGeometry args={[width, glassH, 0.035]} />
                <meshStandardMaterial
                  color={isOpSel ? "#38bdf8" : "#bae6fd"}
                  emissive="#0284c7"
                  emissiveIntensity={0.25}
                  transparent
                  opacity={0.48}
                  roughness={0.15}
                />
              </mesh>
            </group>
          );
        }

        // Door leaf (slightly ajar 25° so it looks great in 3D floorplan!)
        const doorH = Math.min(wallHeight * 0.85, 2.1);
        const swingAngle = opening.flipDoor ? -0.42 : 0.42;
        return (
          <group
            key={opening.id}
            position={[start, 0, 0]}
            rotation={[0, swingAngle, 0]}
            onClick={(e) => {
              if (!isBuildMode) return;
              e.stopPropagation();
              onSelectOpening(opening.id);
            }}
          >
            <mesh position={[width / 2, doorH / 2, 0]} castShadow>
              <boxGeometry args={[width * 0.96, doorH, 0.045]} />
              <meshStandardMaterial
                color={isOpSel ? "#38bdf8" : "#64748b"}
                roughness={0.65}
              />
            </mesh>
            <mesh position={[width * 0.84, doorH * 0.48, 0.04]}>
              <sphereGeometry args={[0.03, 12, 12]} />
              <meshStandardMaterial
                color="#fbbf24"
                metalness={0.8}
                roughness={0.2}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
});

interface FloorLevel3DProps {
  floor: FloorLevel;
  isActiveFloor: boolean;
  devices: Record<string, AnyDeviceState>;
  cutawayWalls: boolean;
  isBuildMode: boolean;
  selectedEntity: SelectedEntity | null;
  isDragging3D: boolean;
  onStartDrag: () => void;
  onEndDrag: () => void;
  onDragMoveWorld: (wx: number, wz: number) => void;
  onSelectEntity: (sel: SelectedEntity) => void;
  onOpenDeviceModal: (deviceId: string) => void;
  onQuickToggleDevice: (deviceId: string) => void;
}

export const FloorLevel3D: React.FC<FloorLevel3DProps> = React.memo(({
  floor,
  isActiveFloor,
  devices,
  cutawayWalls,
  isBuildMode,
  selectedEntity,
  isDragging3D,
  onStartDrag,
  onEndDrag,
  onDragMoveWorld,
  onSelectEntity,
  onOpenDeviceModal,
  onQuickToggleDevice,
}) => {
  const elevationY = floor.levelIndex * floor.wallHeight;

  const openingsByWall = useMemo(() => {
    const map = new Map<string, WallOpening[]>();
    for (const op of floor.openings) {
      const arr = map.get(op.wallId);
      if (arr) arr.push(op);
      else map.set(op.wallId, [op]);
    }
    return map;
  }, [floor.openings]);

  const floorCenter = useMemo<[number, number]>(() => {
    const rects = floor.zones.flatMap((z) => z.rects);
    if (rects.length === 0) return [0, 0];
    const sumX = rects.reduce((acc, r) => acc + r.x, 0);
    const sumZ = rects.reduce((acc, r) => acc + r.z, 0);
    return [sumX / rects.length, sumZ / rects.length];
  }, [floor.zones]);

  const handleDragPlaneMove = (e: ThreeEvent<PointerEvent>) => {
    if (!isBuildMode || !isDragging3D || !isActiveFloor) return;
    e.stopPropagation();
    const sx = Math.round(e.point.x * 10) / 10;
    const sz = Math.round(e.point.z * 10) / 10;
    onDragMoveWorld(sx, sz);
  };

  const handleDragPlaneUp = (e: ThreeEvent<PointerEvent>) => {
    if (!isBuildMode || !isDragging3D) return;
    e.stopPropagation();
    onEndDrag();
  };

  return (
    <group position={[0, elevationY, 0]}>
      {/* Build-mode metric grid on active floor */}
      {isBuildMode && isActiveFloor && (
        <gridHelper
          args={[24, 48, "#38bdf8", "#1e293b"]}
          position={[floorCenter[0], 0.004, floorCenter[1]]}
        />
      )}

      {/* Invisible drag catcher plane while dragging furniture/devices in 3D */}
      {isBuildMode && isActiveFloor && isDragging3D && (
        <mesh
          position={[floorCenter[0], 0.03, floorCenter[1]]}
          rotation={[-Math.PI / 2, 0, 0]}
          onPointerMove={handleDragPlaneMove}
          onPointerUp={handleDragPlaneUp}
        >
          <planeGeometry args={[48, 48]} />
          <meshBasicMaterial transparent opacity={0} />
        </mesh>
      )}

      {/* Zone Floor Slabs (L-shaped, hallways, bathroom tiles, closets) */}
      {floor.zones.map((zone, zIdx) =>
        zone.rects.map((rect, rIdx) => {
          const isRectSel =
            isBuildMode &&
            selectedEntity?.kind === "zoneRect" &&
            selectedEntity.id === rect.id;
          // Tiny 0.001m y-offset per zone prevents z-fighting if two different zones slightly touch
          const yOff = -0.04 + zIdx * 0.0005;
          return (
            <group key={rect.id}>
              <mesh
                position={[rect.x, yOff, rect.z]}
                receiveShadow
                onClick={(e) => {
                  if (!isBuildMode || !isActiveFloor) return;
                  e.stopPropagation();
                  onSelectEntity({
                    kind: "zoneRect",
                    id: rect.id,
                    parentZoneId: zone.id,
                  });
                }}
              >
                <boxGeometry args={[rect.width, 0.08, rect.depth]} />
                <meshStandardMaterial
                  color={zone.floorColor}
                  roughness={zone.category === "bathroom" ? 0.35 : 0.82}
                />
              </mesh>

              {zone.showLabel && rIdx === 0 && (
                <Html
                  position={[
                    rect.x - rect.width / 2 + 0.45,
                    0.06,
                    rect.z - rect.depth / 2 + 0.28,
                  ]}
                  center
                  distanceFactor={11}
                  zIndexRange={[10, 0]}
                >
                  <div
                    className={`room-badge ${isRectSel ? "selected" : ""}`}
                    onClick={() =>
                      isBuildMode &&
                      onSelectEntity({
                        kind: "zoneRect",
                        id: rect.id,
                        parentZoneId: zone.id,
                      })
                    }
                  >
                    {zone.name}
                  </div>
                </Html>
              )}
            </group>
          );
        })
      )}

      {/* Optional Full-Floor 3D Scan (.glb) */}
      {floor.customGlb ? (
        <GlbModel url={floor.customGlb} />
      ) : (
        floor.walls.map((w) => (
          <Wall3DMesh
            key={w.id}
            wall={w}
            openings={openingsByWall.get(w.id) || EMPTY_OPENINGS}
            wallHeight={floor.wallHeight}
            floorCenter={floorCenter}
            elevationY={elevationY}
            cutawayWalls={cutawayWalls}
            isSelected={
              selectedEntity?.kind === "wall" && selectedEntity.id === w.id
            }
            selectedOpeningId={
              selectedEntity?.kind === "opening" ? selectedEntity.id : null
            }
            isBuildMode={isBuildMode && isActiveFloor}
            onSelectWall={() => onSelectEntity({ kind: "wall", id: w.id })}
            onSelectOpening={(opId) =>
              onSelectEntity({ kind: "opening", id: opId })
            }
          />
        ))
      )}

      {/* Furniture */}
      {floor.furniture.map((item) => (
        <FurnitureMesh
          key={item.id}
          item={item}
          isSelected={
            selectedEntity?.kind === "furniture" &&
            selectedEntity.id === item.id
          }
          isBuildMode={isBuildMode && isActiveFloor}
          onSelect={() => onSelectEntity({ kind: "furniture", id: item.id })}
          onStartDrag={onStartDrag}
        />
      ))}

      {/* Smart Devices */}
      {floor.deviceNodes.map((node) => (
        <SmartDeviceMesh
          key={node.id}
          node={node}
          device={devices[node.deviceId]}
          isSelected={
            selectedEntity?.kind === "deviceNode" &&
            selectedEntity.id === node.id
          }
          isBuildMode={isBuildMode && isActiveFloor}
          onSelect={() => {
            if (isBuildMode) {
              onSelectEntity({ kind: "deviceNode", id: node.id });
            } else {
              onOpenDeviceModal(node.deviceId);
            }
          }}
          onStartDrag={onStartDrag}
          onQuickToggle={() => onQuickToggleDevice(node.deviceId)}
        />
      ))}
    </group>
  );
});
