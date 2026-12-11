import React, { useCallback, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import { useHouseStore } from "../../store/useHouseStore";
import { FloorLevel3D } from "./FloorLevel3D";

class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="canvas-wrapper"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "12px",
            padding: "24px",
            textAlign: "center",
          }}
        >
          <h3>Vista 3D no disponible (WebGL)</h3>
          <p className="hint-text">
            Activa la aceleración por hardware en tu navegador o usa el Plano 2D
            en Modo Edición.
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => this.setState({ hasError: false })}
          >
            Reintentar vista 3D
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const HouseCanvas: React.FC = () => {
  const layout = useHouseStore((s) => s.layout);
  const devices = useHouseStore((s) => s.devices);
  const mode = useHouseStore((s) => s.mode);
  const cutawayWalls = useHouseStore((s) => s.cutawayWalls);
  const ambientNightMode = useHouseStore((s) => s.ambientNightMode);
  const showAllFloors3D = useHouseStore((s) => s.showAllFloors3D);
  const activeFloorId = useHouseStore((s) => s.activeFloorId);
  const selectedEntity = useHouseStore((s) => s.selectedEntity);
  const setSelectedEntity = useHouseStore((s) => s.setSelectedEntity);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const sendDeviceCommand = useHouseStore((s) => s.sendDeviceCommand);
  const isDragging3D = useHouseStore((s) => s.isDragging3D);
  const setIsDragging3D = useHouseStore((s) => s.setIsDragging3D);
  const pushUndoSnapshot = useHouseStore((s) => s.pushUndoSnapshot);
  const updateFurniture = useHouseStore((s) => s.updateFurniture);
  const updateDeviceNode = useHouseStore((s) => s.updateDeviceNode);
  const commitLayout = useHouseStore((s) => s.commitLayout);

  const isBuildMode = mode === "build";
  const activeFloor = useMemo(() => {
    if (!layout || layout.floors.length === 0) return null;
    return (
      layout.floors.find((f) => f.id === activeFloorId) || layout.floors[0]
    );
  }, [layout, activeFloorId]);

  const visibleFloors = useMemo(() => {
    if (!layout) return [];
    if (showAllFloors3D || layout.floors.length <= 1) {
      return [...layout.floors].sort((a, b) => a.levelIndex - b.levelIndex);
    }
    return activeFloor ? [activeFloor] : [];
  }, [layout, showAllFloors3D, activeFloor]);

  const targetCenter = useMemo<[number, number, number]>(() => {
    if (!activeFloor) return [0, 0.9, 0];
    const elev = activeFloor.levelIndex * activeFloor.wallHeight;
    const rects = activeFloor.zones.flatMap((z) => z.rects);
    if (rects.length === 0) return [0, elev + 0.9, 0];
    const cx = rects.reduce((acc, r) => acc + r.x, 0) / rects.length;
    const cz = rects.reduce((acc, r) => acc + r.z, 0) / rects.length;
    return [cx, elev + 0.9, cz];
  }, [activeFloor]);

  const handleQuickToggle = useCallback(
    (deviceId: string) => {
      const dev = useHouseStore.getState().devices[deviceId];
      if (!dev) return;
      if (dev.kind === "light") void sendDeviceCommand(deviceId, "toggle");
      else if (dev.kind === "tv") void sendDeviceCommand(deviceId, "power");
    },
    [sendDeviceCommand]
  );

  const handleStartDrag3D = useCallback(() => {
    pushUndoSnapshot();
    setIsDragging3D(true);
  }, [pushUndoSnapshot, setIsDragging3D]);

  const handleDragMoveWorld = useCallback(
    (wx: number, wz: number) => {
      const state = useHouseStore.getState();
      const sel = state.selectedEntity;
      const fl = state.getActiveFloor();
      if (!sel || !fl) return;
      if (sel.kind === "furniture") {
        const furn = fl.furniture.find((f) => f.id === sel.id);
        if (furn) {
          void updateFurniture(
            furn.id,
            { position: [wx, furn.position[1], wz] },
            false
          );
        }
      } else if (sel.kind === "deviceNode") {
        const node = fl.deviceNodes.find((n) => n.id === sel.id);
        if (node) {
          void updateDeviceNode(
            node.id,
            { position: [wx, node.position[1], wz] },
            false
          );
        }
      }
    },
    [updateFurniture, updateDeviceNode]
  );

  const handleEndDrag3D = useCallback(() => {
    setIsDragging3D(false);
    const currentLayout = useHouseStore.getState().layout;
    if (currentLayout) {
      void commitLayout(currentLayout, false);
    }
  }, [setIsDragging3D, commitLayout]);

  return (
    <CanvasErrorBoundary>
      <div className="canvas-wrapper">
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [5.4, 5.6, 5.8], fov: 44 }}
          onPointerMissed={() => {
            if (isBuildMode) setSelectedEntity(null);
          }}
        >
          <color
            attach="background"
            args={[ambientNightMode ? "#090d16" : "#dbeafe"]}
          />

          <ambientLight intensity={ambientNightMode ? 0.25 : 0.85} />
          <directionalLight
            position={[8, 14, 7]}
            intensity={ambientNightMode ? 0.28 : 1.15}
            color={ambientNightMode ? "#93c5fd" : "#fffbeb"}
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />

          {/* Ground plot */}
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, -0.09, 0]}
            receiveShadow
          >
            <planeGeometry args={[60, 60]} />
            <meshStandardMaterial
              color={ambientNightMode ? "#0f172a" : "#cbd5e1"}
              roughness={0.95}
            />
          </mesh>

          {visibleFloors.map((fl) => (
            <FloorLevel3D
              key={fl.id}
              floor={fl}
              isActiveFloor={fl.id === activeFloor?.id}
              devices={devices}
              cutawayWalls={cutawayWalls}
              isBuildMode={isBuildMode}
              selectedEntity={selectedEntity}
              isDragging3D={isDragging3D}
              onStartDrag={handleStartDrag3D}
              onEndDrag={handleEndDrag3D}
              onDragMoveWorld={handleDragMoveWorld}
              onSelectEntity={setSelectedEntity}
              onOpenDeviceModal={setActiveDeviceModalId}
              onQuickToggleDevice={handleQuickToggle}
            />
          ))}

          <ContactShadows
            position={[0, -0.08, 0]}
            opacity={0.4}
            scale={32}
            blur={2}
            far={6}
          />

          <OrbitControls
            makeDefault
            enabled={!isDragging3D}
            target={targetCenter}
            minDistance={2.0}
            maxDistance={28}
            maxPolarAngle={Math.PI / 2.04}
            enableDamping
          />
        </Canvas>
      </div>
    </CanvasErrorBoundary>
  );
};
