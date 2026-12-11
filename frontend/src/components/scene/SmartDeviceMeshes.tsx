import React, { useRef } from "react";
import { useFrame, ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import {
  AnyDeviceState,
  DeviceNode,
  LightDeviceState,
  SpeakerDeviceState,
  TvDeviceState,
} from "../../types";
import { GlbModel } from "./GlbModel";

interface SmartDeviceMeshProps {
  node: DeviceNode;
  device: AnyDeviceState | undefined;
  isSelected: boolean;
  isBuildMode: boolean;
  onSelect: () => void;
  onStartDrag: () => void;
  onQuickToggle: () => void;
}

function appGlowColor(appName: string): string {
  const lower = (appName || "").toLowerCase();
  if (lower.includes("netflix")) return "#e50914";
  if (lower.includes("youtube")) return "#ff2e2e";
  if (lower.includes("disney")) return "#2563eb";
  if (lower.includes("prime")) return "#06b6d4";
  if (lower.includes("spotify")) return "#10b981";
  return "#38bdf8";
}

export const SmartDeviceMesh: React.FC<SmartDeviceMeshProps> = React.memo(({
  node,
  device,
  isSelected,
  isBuildMode,
  onSelect,
  onStartDrag,
  onQuickToggle,
}) => {
  const alexaRingRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const ring = alexaRingRef.current;
    if (!ring || device?.kind !== "speaker") return;
    if (device.is_speaking) {
      const pulse = 1 + Math.sin(clock.getElapsedTime() * 8) * 0.14;
      ring.scale.set(pulse, pulse, 1);
    } else if (ring.scale.x !== 1) {
      ring.scale.set(1, 1, 1);
    }
  });

  const handleMeshPointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onSelect();
    if (isBuildMode) {
      onStartDrag();
    }
  };

  const renderLight = (light?: LightDeviceState) => {
    const isDecorative = Boolean(light?.decorative);
    const isOn = isDecorative ? true : light?.is_on ?? true;
    const colorHex = isDecorative ? "#ffe8c4" : light?.color_hex || "#ffd6a5";
    const brightness = isDecorative ? 60 : light?.brightness ?? 80;
    const intensity = isOn ? (brightness / 100) * 8.0 : 0;

    return (
      <group>
        {/* Ceiling mount */}
        <mesh position={[0, 0.04, 0]}>
          <cylinderGeometry args={[0.14, 0.16, 0.06, 24]} />
          <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
        </mesh>
        {/* Glowing Cync bulb globe */}
        <mesh position={[0, -0.07, 0]}>
          <sphereGeometry args={[0.12, 24, 24]} />
          <meshStandardMaterial
            color={isOn ? colorHex : "#475569"}
            emissive={isOn ? colorHex : "#0f172a"}
            emissiveIntensity={isOn ? 1.4 + (brightness / 100) * 1.6 : 0.05}
            roughness={0.2}
          />
        </mesh>
        {/* Actual 3D dynamic room light (no cubemap shadow pass per bulb -> 4x higher GPU FPS) */}
        {isOn && (
          <pointLight
            position={[0, -0.22, 0]}
            color={colorHex}
            intensity={intensity}
            distance={10}
            decay={1.5}
          />
        )}
      </group>
    );
  };

  const renderTv = (tv?: TvDeviceState) => {
    const isOn = tv?.is_on ?? false;
    const screenColor = isOn ? appGlowColor(tv?.current_app || "") : "#090d16";

    return (
      <group>
        {/* TV Outer Bezel (55 inch ratio) */}
        <mesh castShadow>
          <boxGeometry args={[1.24, 0.72, 0.045]} />
          <meshStandardMaterial color="#0f172a" roughness={0.35} metalness={0.4} />
        </mesh>
        {/* Active Screen */}
        <mesh position={[0, 0, 0.026]}>
          <planeGeometry args={[1.18, 0.66]} />
          <meshStandardMaterial
            color={isOn ? screenColor : "#0b0f19"}
            emissive={isOn ? screenColor : "#000000"}
            emissiveIntensity={isOn ? 0.95 : 0}
            roughness={0.25}
          />
        </mesh>
        {/* TV Legs */}
        <mesh position={[-0.45, -0.4, 0]}>
          <boxGeometry args={[0.04, 0.1, 0.22]} />
          <meshStandardMaterial color="#1e293b" />
        </mesh>
        <mesh position={[0.45, -0.4, 0]}>
          <boxGeometry args={[0.04, 0.1, 0.22]} />
          <meshStandardMaterial color="#1e293b" />
        </mesh>
        {/* Screen bounce light into the room when TV is on */}
        {isOn && (
          <pointLight
            position={[0, 0, 0.45]}
            color={screenColor}
            intensity={1.8}
            distance={4.2}
            decay={1.8}
          />
        )}
      </group>
    );
  };

  const renderSpeaker = (spk?: SpeakerDeviceState) => {
    const speaking = spk?.is_speaking ?? false;
    return (
      <group>
        {/* Echo Dot sphere body */}
        <mesh position={[0, 0.06, 0]} castShadow>
          <sphereGeometry args={[0.085, 24, 24]} />
          <meshStandardMaterial color="#1e293b" roughness={0.85} />
        </mesh>
        {/* Flat base */}
        <mesh position={[0, 0.008, 0]}>
          <cylinderGeometry args={[0.072, 0.072, 0.016, 24]} />
          <meshStandardMaterial color="#0f172a" />
        </mesh>
        {/* Alexa Cyan/Blue Light Ring */}
        <mesh
          ref={alexaRingRef}
          position={[0, 0.012, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.07, 0.086, 32]} />
          <meshBasicMaterial
            color={speaking ? "#00f0ff" : "#0284c7"}
            side={2}
          />
        </mesh>
        {speaking && (
          <pointLight
            position={[0, 0.12, 0]}
            color="#00f0ff"
            intensity={1.4}
            distance={2.2}
          />
        )}
      </group>
    );
  };

  const renderDeviceGeometry = () => {
    if (node.customGlb) {
      return <GlbModel url={node.customGlb} />;
    }
    if (node.meshType === "smart_tv" || device?.kind === "tv") {
      return renderTv(device as TvDeviceState | undefined);
    }
    if (node.meshType === "smart_speaker" || device?.kind === "speaker") {
      return renderSpeaker(device as SpeakerDeviceState | undefined);
    }
    return renderLight(device as LightDeviceState | undefined);
  };

  const badgeOffsetY =
    node.meshType === "ceiling_light"
      ? -0.28
      : node.meshType === "smart_tv"
      ? 0.48
      : 0.22;

  const isDecorativeLight = device?.kind === "light" && Boolean(device.decorative);
  const isActive =
    device?.kind === "light"
      ? !isDecorativeLight && device.is_on
      : device?.kind === "tv"
      ? device.is_on
      : device?.kind === "speaker"
      ? device.is_speaking
      : false;

  const iconSymbol =
    device?.kind === "light"
      ? "💡"
      : device?.kind === "tv"
      ? "📺"
      : "🔊";

  return (
    <group
      position={node.position}
      rotation={[0, node.rotationY, 0]}
      onPointerDown={handleMeshPointerDown}
    >
      {renderDeviceGeometry()}

      {isSelected && isBuildMode && (
        <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.35, 0.43, 32]} />
          <meshBasicMaterial color="#fbbf24" side={2} />
        </mesh>
      )}

      {device && (
        <Html
          position={[0, badgeOffsetY, 0]}
          center
          distanceFactor={9}
          zIndexRange={[20, 0]}
        >
          <div
            className={`device-icon-marker ${isActive ? "active" : ""}`}
            style={isDecorativeLight ? { opacity: 0.55 } : undefined}
            title={device.name}
          >
            <button
              type="button"
              className="marker-main-btn"
              onClick={(ev) => {
                ev.stopPropagation();
                if (!isBuildMode && (device.kind === "light" || device.kind === "tv")) {
                  onSelect();
                } else {
                  onSelect();
                }
              }}
            >
              <span>{iconSymbol}</span>
            </button>
            {!isBuildMode && !isDecorativeLight && (device.kind === "light" || device.kind === "tv") && (
              <button
                type="button"
                className={`marker-power-dot ${isActive ? "on" : ""}`}
                title="Encender / Apagar rápido"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onQuickToggle();
                }}
              >
                ⏻
              </button>
            )}
            <span className="marker-tooltip">
              {device.name}
              {isDecorativeLight ? " · no smart" : ""}
            </span>
          </div>
        </Html>
      )}
    </group>
  );
});
