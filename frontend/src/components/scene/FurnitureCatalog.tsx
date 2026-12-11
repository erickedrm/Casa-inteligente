import React from "react";
import { ThreeEvent } from "@react-three/fiber";
import { FurnitureItem } from "../../types";
import { GlbModel } from "./GlbModel";

interface FurnitureMeshProps {
  item: FurnitureItem;
  isSelected: boolean;
  isBuildMode: boolean;
  onSelect: () => void;
  onStartDrag: () => void;
}

export const FurnitureMesh: React.FC<FurnitureMeshProps> = React.memo(({
  item,
  isSelected,
  isBuildMode,
  onSelect,
  onStartDrag,
}) => {
  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (!isBuildMode) return;
    e.stopPropagation();
    onSelect();
    onStartDrag();
  };

  const renderShape = () => {
    if (item.customGlb) {
      return <GlbModel url={item.customGlb} />;
    }

    switch (item.catalogType) {
      case "bed":
        return (
          <group>
            {/* Base frame */}
            <mesh position={[0, 0.16, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.45, 0.28, 2.0]} />
              <meshStandardMaterial color="#3e2723" roughness={0.8} />
            </mesh>
            {/* Headboard */}
            <mesh position={[0, 0.55, -0.95]} castShadow receiveShadow>
              <boxGeometry args={[1.48, 0.85, 0.1]} />
              <meshStandardMaterial color="#2d1e1b" roughness={0.75} />
            </mesh>
            {/* Mattress */}
            <mesh position={[0, 0.36, 0.02]} castShadow receiveShadow>
              <boxGeometry args={[1.36, 0.2, 1.88]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.9} />
            </mesh>
            {/* Blanket */}
            <mesh position={[0, 0.38, 0.28]} castShadow receiveShadow>
              <boxGeometry args={[1.39, 0.21, 1.32]} />
              <meshStandardMaterial color={item.color || "#3b82f6"} roughness={0.85} />
            </mesh>
            {/* Pillows */}
            <mesh position={[-0.34, 0.5, -0.68]} castShadow>
              <boxGeometry args={[0.52, 0.11, 0.34]} />
              <meshStandardMaterial color="#ffffff" roughness={0.8} />
            </mesh>
            <mesh position={[0.34, 0.5, -0.68]} castShadow>
              <boxGeometry args={[0.52, 0.11, 0.34]} />
              <meshStandardMaterial color="#ffffff" roughness={0.8} />
            </mesh>
          </group>
        );

      case "nightstand":
        return (
          <group>
            <mesh position={[0, 0.26, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.48, 0.52, 0.44]} />
              <meshStandardMaterial color={item.color || "#5c3d28"} roughness={0.75} />
            </mesh>
            <mesh position={[0, 0.3, 0.23]}>
              <boxGeometry args={[0.16, 0.03, 0.03]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.6} roughness={0.3} />
            </mesh>
          </group>
        );

      case "desk":
        return (
          <group>
            {/* Desktop */}
            <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.25, 0.05, 0.65]} />
              <meshStandardMaterial color={item.color || "#475569"} roughness={0.65} />
            </mesh>
            {/* Legs */}
            {[
              [-0.56, 0.36, -0.26],
              [0.56, 0.36, -0.26],
              [-0.56, 0.36, 0.26],
              [0.56, 0.36, 0.26],
            ].map(([lx, ly, lz], idx) => (
              <mesh key={idx} position={[lx, ly, lz]} castShadow>
                <boxGeometry args={[0.05, 0.72, 0.05]} />
                <meshStandardMaterial color="#1e293b" metalness={0.5} />
              </mesh>
            ))}
            {/* Monitor on desk */}
            <mesh position={[0, 0.98, -0.14]} castShadow>
              <boxGeometry args={[0.56, 0.34, 0.03]} />
              <meshStandardMaterial color="#0f172a" roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.8, -0.14]}>
              <cylinderGeometry args={[0.04, 0.08, 0.1, 16]} />
              <meshStandardMaterial color="#334155" />
            </mesh>
          </group>
        );

      case "tv_stand":
        return (
          <group>
            <mesh position={[0, 0.26, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.5, 0.48, 0.44]} />
              <meshStandardMaterial color={item.color || "#334155"} roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.51, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.54, 0.04, 0.46]} />
              <meshStandardMaterial color="#1e293b" roughness={0.5} />
            </mesh>
          </group>
        );

      case "wardrobe":
        return (
          <group>
            <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.2, 2.0, 0.58]} />
              <meshStandardMaterial color={item.color || "#64748b"} roughness={0.75} />
            </mesh>
            <mesh position={[-0.06, 1.0, 0.3]}>
              <boxGeometry args={[0.02, 0.24, 0.03]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.7} />
            </mesh>
            <mesh position={[0.06, 1.0, 0.3]}>
              <boxGeometry args={[0.02, 0.24, 0.03]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.7} />
            </mesh>
          </group>
        );

      case "door":
        return (
          <group>
            <mesh position={[0, 1.02, 0]} castShadow>
              <boxGeometry args={[0.9, 2.04, 0.08]} />
              <meshStandardMaterial color={item.color || "#64748b"} roughness={0.65} />
            </mesh>
            <mesh position={[0.34, 0.98, 0.06]}>
              <sphereGeometry args={[0.035, 16, 16]} />
              <meshStandardMaterial color="#fbbf24" metalness={0.8} roughness={0.2} />
            </mesh>
          </group>
        );

      case "window":
        return (
          <group position={[0, 1.35, 0]}>
            <mesh>
              <boxGeometry args={[1.2, 1.0, 0.08]} />
              <meshStandardMaterial color="#e2e8f0" />
            </mesh>
            <mesh position={[0, 0, 0.01]}>
              <boxGeometry args={[1.08, 0.88, 0.09]} />
              <meshStandardMaterial
                color="#38bdf8"
                emissive="#0284c7"
                emissiveIntensity={0.35}
                transparent
                opacity={0.7}
              />
            </mesh>
          </group>
        );

      case "rug":
        return (
          <mesh position={[0, 0.01, 0]} receiveShadow>
            <boxGeometry args={[1.8, 0.02, 1.3]} />
            <meshStandardMaterial color={item.color || "#1e293b"} roughness={0.95} />
          </mesh>
        );

      case "floor_tile":
        return (
          <mesh position={[0, -0.04, 0]} receiveShadow>
            <boxGeometry args={[1.6, 0.08, 1.6]} />
            <meshStandardMaterial color={item.color || "#7c5333"} roughness={0.82} />
          </mesh>
        );

      case "wall_segment":
        return (
          <mesh position={[0, 0.805, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.6, 1.61, 0.1]} />
            <meshStandardMaterial color={item.color || "#cbd5e1"} roughness={0.9} />
          </mesh>
        );

      case "wall_doorway":
        return (
          <group>
            {/* Left pillar */}
            <mesh position={[-0.75, 0.805, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.5, 1.61, 0.1]} />
              <meshStandardMaterial color={item.color || "#cbd5e1"} roughness={0.9} />
            </mesh>
            {/* Right pillar */}
            <mesh position={[0.75, 0.805, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.5, 1.61, 0.1]} />
              <meshStandardMaterial color={item.color || "#cbd5e1"} roughness={0.9} />
            </mesh>
          </group>
        );

      case "toilet":
        return (
          <group>
            {/* Base & Bowl */}
            <mesh position={[0, 0.2, 0.06]} castShadow receiveShadow>
              <cylinderGeometry args={[0.17, 0.13, 0.4, 20]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.25} />
            </mesh>
            {/* Seat */}
            <mesh position={[0, 0.41, 0.06]} castShadow>
              <cylinderGeometry args={[0.18, 0.18, 0.03, 20]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.3} />
            </mesh>
            {/* Tank */}
            <mesh position={[0, 0.5, -0.17]} castShadow receiveShadow>
              <boxGeometry args={[0.38, 0.42, 0.18]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.25} />
            </mesh>
          </group>
        );

      case "sink_vanity":
        return (
          <group>
            {/* Cabinet */}
            <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.76, 0.8, 0.48]} />
              <meshStandardMaterial color={item.color || "#64748b"} roughness={0.7} />
            </mesh>
            {/* Countertop */}
            <mesh position={[0, 0.82, 0]} castShadow>
              <boxGeometry args={[0.8, 0.04, 0.52]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.2} />
            </mesh>
            {/* Basin */}
            <mesh position={[0, 0.85, 0.02]}>
              <cylinderGeometry args={[0.18, 0.14, 0.06, 20]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.15} />
            </mesh>
            {/* Faucet */}
            <mesh position={[0, 0.92, -0.14]}>
              <cylinderGeometry args={[0.018, 0.02, 0.14, 12]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.2} />
            </mesh>
          </group>
        );

      case "shower":
        return (
          <group>
            {/* Shower Tray */}
            <mesh position={[0, 0.04, 0]} receiveShadow>
              <boxGeometry args={[0.95, 0.08, 0.95]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.35} />
            </mesh>
            {/* Drain */}
            <mesh position={[0, 0.085, 0]}>
              <cylinderGeometry args={[0.05, 0.05, 0.01, 16]} />
              <meshStandardMaterial color="#64748b" metalness={0.7} />
            </mesh>
            {/* Glass panels */}
            <mesh position={[0.46, 0.72, 0]}>
              <boxGeometry args={[0.02, 1.32, 0.93]} />
              <meshStandardMaterial
                color="#bae6fd"
                transparent
                opacity={0.32}
                roughness={0.1}
              />
            </mesh>
            <mesh position={[0, 0.72, 0.46]}>
              <boxGeometry args={[0.93, 1.32, 0.02]} />
              <meshStandardMaterial
                color="#bae6fd"
                transparent
                opacity={0.32}
                roughness={0.1}
              />
            </mesh>
            {/* Shower head */}
            <mesh position={[-0.3, 1.28, -0.3]}>
              <cylinderGeometry args={[0.08, 0.03, 0.04, 16]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.8} />
            </mesh>
          </group>
        );

      case "closet_rack":
        return (
          <group>
            {/* Back & side frame */}
            <mesh position={[0, 0.85, -0.22]} castShadow receiveShadow>
              <boxGeometry args={[1.3, 1.7, 0.04]} />
              <meshStandardMaterial color={item.color || "#78716c"} roughness={0.8} />
            </mesh>
            {/* Top & bottom shelves */}
            <mesh position={[0, 1.45, 0]} castShadow>
              <boxGeometry args={[1.3, 0.04, 0.46]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.25, 0]} castShadow>
              <boxGeometry args={[1.3, 0.45, 0.46]} />
              <meshStandardMaterial color={item.color || "#57534e"} roughness={0.75} />
            </mesh>
            {/* Hanging rod */}
            <mesh position={[0, 1.32, 0.05]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.015, 0.015, 1.24, 12]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.8} />
            </mesh>
          </group>
        );

      case "sofa":
        return (
          <group>
            <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.9, 0.36, 0.85]} />
              <meshStandardMaterial color={item.color || "#475569"} roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.48, -0.32]} castShadow>
              <boxGeometry args={[1.9, 0.48, 0.2]} />
              <meshStandardMaterial color={item.color || "#334155"} roughness={0.85} />
            </mesh>
            <mesh position={[-0.85, 0.38, 0]} castShadow>
              <boxGeometry args={[0.2, 0.36, 0.85]} />
              <meshStandardMaterial color={item.color || "#334155"} roughness={0.85} />
            </mesh>
            <mesh position={[0.85, 0.38, 0]} castShadow>
              <boxGeometry args={[0.2, 0.36, 0.85]} />
              <meshStandardMaterial color={item.color || "#334155"} roughness={0.85} />
            </mesh>
          </group>
        );

      case "stairs":
        return (
          <group>
            {Array.from({ length: 10 }).map((_, idx) => {
              const stepH = 0.26;
              const stepD = 0.24;
              const y = (idx + 0.5) * stepH;
              const z = -1.08 + idx * stepD;
              return (
                <mesh
                  key={idx}
                  position={[0, y / 2, z]}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry args={[1.0, y, stepD - 0.01]} />
                  <meshStandardMaterial
                    color={item.color || "#7c5333"}
                    roughness={0.78}
                  />
                </mesh>
              );
            })}
          </group>
        );

      default:
        return (
          <mesh position={[0, 0.35, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.7, 0.7, 0.7]} />
            <meshStandardMaterial color={item.color || "#64748b"} />
          </mesh>
        );
    }
  };

  return (
    <group
      position={item.position}
      rotation={[0, item.rotationY, 0]}
      scale={item.scale}
      onPointerDown={handlePointerDown}
    >
      {renderShape()}
      {isSelected && isBuildMode && (
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.75, 0.86, 32]} />
          <meshBasicMaterial color="#38bdf8" side={2} />
        </mesh>
      )}
    </group>
  );
});
