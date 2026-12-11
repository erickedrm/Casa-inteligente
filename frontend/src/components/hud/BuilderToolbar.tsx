import React, { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Copy,
  Layers,
  Lightbulb,
  Plus,
  RotateCcw,
  RotateCw,
  Speaker,
  Trash2,
  Tv,
  Upload,
} from "lucide-react";
import { useHouseStore } from "../../store/useHouseStore";
import { OpeningKind, ZoneCategory } from "../../types";
import {
  computeZoneAreas,
  wallLength,
  ZONE_CATEGORY_META,
} from "../../geometry/floorplanGeometry";

const CATALOG_GROUPS = [
  {
    title: "Baño y Clóset",
    items: [
      { type: "toilet", label: "Inodoro (WC)", color: "#f8fafc" },
      { type: "sink_vanity", label: "Lavabo", color: "#64748b" },
      { type: "shower", label: "Regadera", color: "#bae6fd" },
      { type: "wardrobe", label: "Clóset", color: "#64748b" },
      { type: "closet_rack", label: "Vestidor", color: "#78716c" },
    ],
  },
  {
    title: "Cuarto y Casa",
    items: [
      { type: "bed", label: "Cama", color: "#3b82f6" },
      { type: "nightstand", label: "Buró", color: "#5c3d28" },
      { type: "desk", label: "Escritorio", color: "#475569" },
      { type: "tv_stand", label: "Mueble TV", color: "#334155" },
      { type: "sofa", label: "Sillón", color: "#475569" },
      { type: "stairs", label: "Escaleras", color: "#7c5333" },
      { type: "rug", label: "Alfombra", color: "#1e293b" },
    ],
  },
];

export const BuilderToolbar: React.FC = () => {
  const layout = useHouseStore((s) => s.layout);
  const devices = useHouseStore((s) => s.devices);
  const activeFloorId = useHouseStore((s) => s.activeFloorId);
  const selectedEntity = useHouseStore((s) => s.selectedEntity);
  const setActiveFloorId = useHouseStore((s) => s.setActiveFloorId);
  const setSelectedEntity = useHouseStore((s) => s.setSelectedEntity);

  const addFloor = useHouseStore((s) => s.addFloor);
  const updateFloorMeta = useHouseStore((s) => s.updateFloorMeta);
  const deleteFloor = useHouseStore((s) => s.deleteFloor);
  const resetFloorCleanRoom = useHouseStore((s) => s.resetFloorCleanRoom);

  const updateZone = useHouseStore((s) => s.updateZone);
  const updateZoneRect = useHouseStore((s) => s.updateZoneRect);
  const deleteZoneRect = useHouseStore((s) => s.deleteZoneRect);
  const mergeZonesAction = useHouseStore((s) => s.mergeZonesAction);
  const splitRectAction = useHouseStore((s) => s.splitRectAction);

  const updateWallSegment = useHouseStore((s) => s.updateWallSegment);
  const deleteWallSegment = useHouseStore((s) => s.deleteWallSegment);

  const updateWallOpening = useHouseStore((s) => s.updateWallOpening);
  const deleteWallOpening = useHouseStore((s) => s.deleteWallOpening);

  const addFurniture = useHouseStore((s) => s.addFurniture);
  const updateFurniture = useHouseStore((s) => s.updateFurniture);
  const deleteFurniture = useHouseStore((s) => s.deleteFurniture);

  const addSmartDeviceWithNode = useHouseStore((s) => s.addSmartDeviceWithNode);
  const updateDeviceNode = useHouseStore((s) => s.updateDeviceNode);
  const deleteDeviceNode = useHouseStore((s) => s.deleteDeviceNode);
  const renameDevice = useHouseStore((s) => s.renameDevice);
  const setDeviceDecorative = useHouseStore((s) => s.setDeviceDecorative);
  const uploadGlbFile = useHouseStore((s) => s.uploadGlbFile);
  const pushUndoSnapshot = useHouseStore((s) => s.pushUndoSnapshot);
  const commitLayout = useHouseStore((s) => s.commitLayout);
  const commitLayoutDebounced = useHouseStore((s) => s.commitLayoutDebounced);

  const [activeTab, setActiveTab] = useState<"catalog" | "zones" | "devices">(
    "catalog"
  );
  const [uploadStatus, setUploadStatus] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const floorGlbInputRef = useRef<HTMLInputElement>(null);

  const floor = useMemo(() => {
    if (!layout || layout.floors.length === 0) return null;
    return (
      layout.floors.find((f) => f.id === activeFloorId) || layout.floors[0]
    );
  }, [layout, activeFloorId]);

  if (!layout || !floor) return null;

  const selectedFurniture =
    selectedEntity?.kind === "furniture"
      ? floor.furniture.find((f) => f.id === selectedEntity.id) || null
      : null;

  const selectedDeviceNode =
    selectedEntity?.kind === "deviceNode"
      ? floor.deviceNodes.find((n) => n.id === selectedEntity.id) || null
      : null;

  const selectedWall =
    selectedEntity?.kind === "wall"
      ? floor.walls.find((w) => w.id === selectedEntity.id) || null
      : null;

  const selectedOpening =
    selectedEntity?.kind === "opening"
      ? floor.openings.find((o) => o.id === selectedEntity.id) || null
      : null;

  const selectedOpeningWall = selectedOpening
    ? floor.walls.find((w) => w.id === selectedOpening.wallId) || null
    : null;

  const selectedZonePair = useMemo(() => {
    if (selectedEntity?.kind !== "zoneRect") return null;
    for (const z of floor.zones) {
      const r = z.rects.find((rc) => rc.id === selectedEntity.id);
      if (r) return { zone: z, rect: r };
    }
    return null;
  }, [selectedEntity, floor.zones]);

  const zoneAreas = useMemo(() => computeZoneAreas(floor.zones), [floor.zones]);

  const persistCurrent = () => {
    const latest = useHouseStore.getState().layout;
    if (latest) void commitLayout(latest, false);
  };

  const handleUploadFurnitureGlb = async (
    ev: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setUploadStatus("Subiendo .glb...");
    try {
      const url = await uploadGlbFile(file);
      await addFurniture({
        catalogType: "custom_glb",
        label: file.name.replace(/\.(glb|gltf)$/i, ""),
        position: [0, 0, 0],
        rotationY: 0,
        scale: [1, 1, 1],
        color: "#ffffff",
        customGlb: url,
      });
      setUploadStatus("Modelo 3D agregado");
    } catch (err) {
      setUploadStatus(`Error: ${(err as Error).message}`);
    } finally {
      ev.target.value = "";
    }
  };

  const handleUploadFloorGlb = async (
    ev: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setUploadStatus("Subiendo escaneo .glb...");
    try {
      const url = await uploadGlbFile(file);
      await updateFloorMeta(floor.id, { customGlb: url });
      setUploadStatus("Escaneo .glb aplicado a esta planta");
    } catch (err) {
      setUploadStatus(`Error: ${(err as Error).message}`);
    } finally {
      ev.target.value = "";
    }
  };

  return (
    <aside className="builder-sidebar">
      {/* Contextual Inspector right at the top whenever something is selected! */}
      {selectedOpening && selectedOpeningWall && (
        <div className="builder-section highlight-box">
          <div className="inspector-header">
            <strong>
              Abertura:{" "}
              {selectedOpening.kind === "archway"
                ? "Hueco Completo"
                : selectedOpening.kind === "door"
                ? "Puerta"
                : "Ventana"}
            </strong>
            <button
              type="button"
              className="btn-danger-icon"
              title="Eliminar abertura (cierra la pared)"
              onClick={() => void deleteWallOpening(selectedOpening.id)}
            >
              <Trash2 size={14} />
            </button>
          </div>

          <div className="wall-style-pills">
            {(
              [
                ["archway", "Hueco Pasillo"],
                ["door", "Puerta"],
                ["window", "Ventana"],
              ] as Array<[OpeningKind, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`mini-pill ${
                  selectedOpening.kind === k ? "active" : ""
                }`}
                onClick={() => {
                  pushUndoSnapshot();
                  void updateWallOpening(selectedOpening.id, { kind: k });
                }}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label className="field-row">
            <span>Ancho: {selectedOpening.width.toFixed(2)} m</span>
            <input
              type="range"
              min="0.45"
              max={Math.max(
                0.6,
                Number((wallLength(selectedOpeningWall) - 0.1).toFixed(2))
              )}
              step="0.05"
              value={selectedOpening.width}
              onPointerDown={() => pushUndoSnapshot()}
              onChange={(e) =>
                void updateWallOpening(
                  selectedOpening.id,
                  { width: Number(e.target.value) },
                  false
                )
              }
              onPointerUp={persistCurrent}
            />
          </label>

          <label className="field-row">
            <span>
              Posición en muro: {selectedOpening.offset.toFixed(2)} m
            </span>
            <input
              type="range"
              min={Number((selectedOpening.width / 2 + 0.05).toFixed(2))}
              max={Math.max(
                0.6,
                Number(
                  (
                    wallLength(selectedOpeningWall) -
                    selectedOpening.width / 2 -
                    0.05
                  ).toFixed(2)
                )
              )}
              step="0.05"
              value={selectedOpening.offset}
              onPointerDown={() => pushUndoSnapshot()}
              onChange={(e) =>
                void updateWallOpening(
                  selectedOpening.id,
                  { offset: Number(e.target.value) },
                  false
                )
              }
              onPointerUp={persistCurrent}
            />
          </label>

          {selectedOpening.kind === "door" && (
            <button
              type="button"
              className="btn-secondary full-width"
              onClick={() => {
                pushUndoSnapshot();
                void updateWallOpening(selectedOpening.id, {
                  flipDoor: !selectedOpening.flipDoor,
                });
              }}
            >
              <RotateCw size={14} /> Invertir sentido de puerta
            </button>
          )}
        </div>
      )}

      {selectedWall && (
        <div className="builder-section highlight-box">
          <div className="inspector-header">
            <strong>
              Pared ({wallLength(selectedWall).toFixed(2)} m ·{" "}
              {selectedWall.isExterior ? "Exterior" : "División Interior"})
            </strong>
            <button
              type="button"
              className="btn-danger-icon"
              title="Demoler pared"
              onClick={() => void deleteWallSegment(selectedWall.id)}
            >
              <Trash2 size={14} />
            </button>
          </div>

          <div className="row-between">
            <label className="color-row">
              <span>Color muro</span>
              <input
                type="color"
                value={selectedWall.color}
                onChange={(e) => {
                  void updateWallSegment(
                    selectedWall.id,
                    { color: e.target.value },
                    false
                  );
                  const latest = useHouseStore.getState().layout;
                  if (latest) commitLayoutDebounced(latest);
                }}
              />
            </label>
            <span className="hint-text">
              Tip: Arrastra sus puntas azules en el plano 2D
            </span>
          </div>
        </div>
      )}

      {selectedZonePair && (
        <div className="builder-section highlight-box">
          <div className="inspector-header">
            <strong>Zona: {selectedZonePair.zone.name}</strong>
            <button
              type="button"
              className="btn-danger-icon"
              title="Eliminar este bloque de piso"
              onClick={() =>
                void deleteZoneRect(
                  selectedZonePair.zone.id,
                  selectedZonePair.rect.id
                )
              }
            >
              <Trash2 size={14} />
            </button>
          </div>

          <div className="grid-2">
            <label>
              <span>Nombre zona</span>
              <input
                type="text"
                value={selectedZonePair.zone.name}
                onChange={(e) =>
                  void updateZone(selectedZonePair.zone.id, {
                    name: e.target.value,
                  })
                }
              />
            </label>
            <label className="color-row">
              <span>Piso</span>
              <input
                type="color"
                value={selectedZonePair.zone.floorColor}
                onChange={(e) =>
                  void updateZone(selectedZonePair.zone.id, {
                    floorColor: e.target.value,
                  })
                }
              />
            </label>
          </div>

          <p className="hint-text">
            Bloque: {selectedZonePair.rect.width.toFixed(2)}m ×{" "}
            {selectedZonePair.rect.depth.toFixed(2)}m · Total{" "}
            {selectedZonePair.zone.name}:{" "}
            <strong>
              {(zoneAreas[selectedZonePair.zone.id] ?? 0).toFixed(1)} m²
            </strong>
          </p>

          {floor.zones.length > 1 && (
            <div className="field-row">
              <span>Unir con otra parte (quita la pared entre ellas):</span>
              <div className="room-chips">
                {floor.zones
                  .filter((z) => z.id !== selectedZonePair.zone.id)
                  .map((other) => (
                    <button
                      key={other.id}
                      type="button"
                      className="mini-pill"
                      onClick={() => {
                        pushUndoSnapshot();
                        void mergeZonesAction(
                          selectedZonePair.zone.id,
                          other.id
                        );
                      }}
                    >
                      + Unir a {other.name}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {selectedZonePair.zone.rects.length >= 2 && (
            <div className="field-row">
              <span>Separar este bloque con sus propias paredes:</span>
              <div className="room-chips">
                {(["hallway", "closet", "bathroom"] as ZoneCategory[]).map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      className="mini-pill"
                      onClick={() => {
                        pushUndoSnapshot();
                        void splitRectAction(
                          selectedZonePair.zone.id,
                          selectedZonePair.rect.id,
                          cat
                        );
                      }}
                    >
                      {ZONE_CATEGORY_META[cat].emoji}{" "}
                      {ZONE_CATEGORY_META[cat].label}
                    </button>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {selectedFurniture && (
        <div className="builder-section highlight-box">
          <div className="inspector-header">
            <strong>Editando: {selectedFurniture.label}</strong>
            <div className="inline-actions">
              <button
                type="button"
                className="btn-secondary"
                title="Duplicar"
                onClick={() =>
                  void addFurniture({
                    catalogType: selectedFurniture.catalogType,
                    label: selectedFurniture.label,
                    position: [
                      Number((selectedFurniture.position[0] + 0.35).toFixed(2)),
                      selectedFurniture.position[1],
                      Number((selectedFurniture.position[2] + 0.35).toFixed(2)),
                    ],
                    rotationY: selectedFurniture.rotationY,
                    scale: [...selectedFurniture.scale],
                    color: selectedFurniture.color,
                    customGlb: selectedFurniture.customGlb,
                  })
                }
              >
                <Copy size={13} />
              </button>
              <button
                type="button"
                className="btn-danger-icon"
                title="Eliminar"
                onClick={() => void deleteFurniture(selectedFurniture.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>

          <div className="nudge-row">
            <span className="hint-text">
              Pos ({selectedFurniture.position[0].toFixed(1)},{" "}
              {selectedFurniture.position[2].toFixed(1)})
            </span>
            <div className="nudge-pad">
              {(
                [
                  [-0.1, 0, ArrowLeft],
                  [0, -0.1, ArrowUp],
                  [0, 0.1, ArrowDown],
                  [0.1, 0, ArrowRight],
                ] as const
              ).map(([dx, dz, Icon], idx) => (
                <button
                  key={idx}
                  type="button"
                  className="nudge-btn"
                  onClick={() => {
                    pushUndoSnapshot();
                    const p = selectedFurniture.position;
                    void updateFurniture(selectedFurniture.id, {
                      position: [
                        Number((p[0] + dx).toFixed(2)),
                        p[1],
                        Number((p[2] + dz).toFixed(2)),
                      ],
                    });
                  }}
                >
                  <Icon size={13} />
                </button>
              ))}
            </div>
          </div>

          <label className="field-row">
            <span>
              Rotación:{" "}
              {Math.round((selectedFurniture.rotationY * 180) / Math.PI) % 360}°
            </span>
            <input
              type="range"
              min="0"
              max="6.283"
              step="0.087"
              value={selectedFurniture.rotationY % (Math.PI * 2)}
              onPointerDown={() => pushUndoSnapshot()}
              onChange={(e) =>
                void updateFurniture(
                  selectedFurniture.id,
                  { rotationY: Number(e.target.value) },
                  false
                )
              }
              onPointerUp={persistCurrent}
            />
          </label>

          <div className="row-between">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                pushUndoSnapshot();
                void updateFurniture(selectedFurniture.id, {
                  rotationY: Number(
                    (
                      (selectedFurniture.rotationY + Math.PI / 2) %
                      (Math.PI * 2)
                    ).toFixed(4)
                  ),
                });
              }}
            >
              <RotateCw size={14} /> Girar 90°
            </button>

            <label className="color-row">
              <span>Color</span>
              <input
                type="color"
                value={selectedFurniture.color || "#3b82f6"}
                onChange={(e) => {
                  void updateFurniture(
                    selectedFurniture.id,
                    { color: e.target.value },
                    false
                  );
                  const latest = useHouseStore.getState().layout;
                  if (latest) commitLayoutDebounced(latest);
                }}
              />
            </label>
          </div>

          <div className="grid-2">
            <label className="field-row">
              <span>Escala ({selectedFurniture.scale[0].toFixed(1)}x)</span>
              <input
                type="range"
                min="0.4"
                max="3.5"
                step="0.1"
                value={selectedFurniture.scale[0]}
                onPointerDown={() => pushUndoSnapshot()}
                onChange={(e) => {
                  const s = Number(e.target.value);
                  void updateFurniture(
                    selectedFurniture.id,
                    { scale: [s, s, s] },
                    false
                  );
                }}
                onPointerUp={persistCurrent}
              />
            </label>
            <label className="field-row">
              <span>Altura Y ({selectedFurniture.position[1].toFixed(1)}m)</span>
              <input
                type="range"
                min="0"
                max="2.5"
                step="0.05"
                value={selectedFurniture.position[1]}
                onPointerDown={() => pushUndoSnapshot()}
                onChange={(e) => {
                  const p = selectedFurniture.position;
                  void updateFurniture(
                    selectedFurniture.id,
                    { position: [p[0], Number(e.target.value), p[2]] },
                    false
                  );
                }}
                onPointerUp={persistCurrent}
              />
            </label>
          </div>
        </div>
      )}

      {selectedDeviceNode && (
        <div className="builder-section highlight-box">
          <div className="inspector-header">
            <strong>
              {devices[selectedDeviceNode.deviceId]?.name || "Dispositivo Smart 3D"}
            </strong>
            <button
              type="button"
              className="btn-danger-icon"
              title="Eliminar dispositivo"
              onClick={() => void deleteDeviceNode(selectedDeviceNode.id)}
            >
              <Trash2 size={14} />
            </button>
          </div>
          {devices[selectedDeviceNode.deviceId] && (
            <label className="field-row">
              <span>Nombre del dispositivo</span>
              <input
                type="text"
                defaultValue={devices[selectedDeviceNode.deviceId].name}
                key={selectedDeviceNode.deviceId}
                onBlur={(e) => {
                  const val = e.target.value.trim();
                  if (
                    val &&
                    val !== devices[selectedDeviceNode.deviceId]?.name
                  ) {
                    void renameDevice(selectedDeviceNode.deviceId, val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
            </label>
          )}
          {devices[selectedDeviceNode.deviceId]?.kind === "light" && (
            <label className="tiny-check" style={{ margin: "6px 0" }}>
              <input
                type="checkbox"
                checked={Boolean(
                  (devices[selectedDeviceNode.deviceId] as { decorative?: boolean })
                    .decorative
                )}
                onChange={(e) =>
                  void setDeviceDecorative(
                    selectedDeviceNode.deviceId,
                    e.target.checked
                  )
                }
              />
              <span>Foco normal (no inteligente, no controla nada)</span>
            </label>
          )}
          <label className="field-row">
            <span>Altura Y: {selectedDeviceNode.position[1].toFixed(2)} m</span>
            <input
              type="range"
              min="0.1"
              max="3.2"
              step="0.05"
              value={selectedDeviceNode.position[1]}
              onPointerDown={() => pushUndoSnapshot()}
              onChange={(e) => {
                const p = selectedDeviceNode.position;
                void updateDeviceNode(
                  selectedDeviceNode.id,
                  { position: [p[0], Number(e.target.value), p[2]] },
                  false
                );
              }}
              onPointerUp={persistCurrent}
            />
          </label>
          <button
            type="button"
            className="btn-secondary full-width"
            onClick={() => {
              pushUndoSnapshot();
              void updateDeviceNode(selectedDeviceNode.id, {
                rotationY: Number(
                  (
                    (selectedDeviceNode.rotationY + Math.PI / 2) %
                    (Math.PI * 2)
                  ).toFixed(4)
                ),
              });
            }}
          >
            <RotateCw size={14} /> Girar 90°
          </button>
        </div>
      )}

      {/* Main Builder Tabs */}
      <div className="builder-tabs">
        <button
          type="button"
          className={`builder-tab-btn ${activeTab === "catalog" ? "active" : ""}`}
          onClick={() => setActiveTab("catalog")}
        >
          🛋️ Muebles
        </button>
        <button
          type="button"
          className={`builder-tab-btn ${activeTab === "zones" ? "active" : ""}`}
          onClick={() => setActiveTab("zones")}
        >
          📐 Zonas y Pisos
        </button>
        <button
          type="button"
          className={`builder-tab-btn ${activeTab === "devices" ? "active" : ""}`}
          onClick={() => setActiveTab("devices")}
        >
          💡 Smart
        </button>
      </div>

      {activeTab === "catalog" && (
        <div className="builder-section">
          {CATALOG_GROUPS.map((grp) => (
            <div key={grp.title} className="catalog-group-block">
              <h3>{grp.title}</h3>
              <div className="catalog-grid">
                {grp.items.map((c) => (
                  <button
                    key={c.type}
                    type="button"
                    className="catalog-btn"
                    onClick={() =>
                      void addFurniture({
                        catalogType: c.type,
                        label: c.label,
                        position: [0, 0, 0],
                        rotationY: 0,
                        scale: [1, 1, 1],
                        color: c.color,
                        customGlb: null,
                      })
                    }
                  >
                    <Box size={14} /> {c.label}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <input
            ref={fileInputRef}
            type="file"
            accept=".glb,.gltf"
            hidden
            onChange={handleUploadFurnitureGlb}
          />
          <button
            type="button"
            className="btn-secondary full-width"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> Importar mueble u objeto .glb
          </button>
          {uploadStatus && <p className="hint-text">{uploadStatus}</p>}
        </div>
      )}

      {activeTab === "zones" && (
        <>
          <div className="builder-section">
            <h3>Partes en {floor.name}</h3>
            <p className="hint-text">
              Usa <strong>Extender Zona</strong> arriba del plano 2D para trazar
              tu pasillo (unido abierto al cuarto), clóset o baño.
            </p>
            {floor.zones.map((z) => (
              <div key={z.id} className="zone-list-row">
                <input
                  type="text"
                  value={z.name}
                  onChange={(e) =>
                    void updateZone(z.id, { name: e.target.value })
                  }
                />
                <span className="hint-text" style={{ textAlign: "right" }}>
                  {(zoneAreas[z.id] ?? 0).toFixed(1)}m²
                </span>
                <input
                  type="color"
                  title="Color de piso"
                  value={z.floorColor}
                  onChange={(e) =>
                    void updateZone(z.id, { floorColor: e.target.value })
                  }
                />
                <label className="tiny-check" title="Mostrar etiqueta en 3D">
                  <input
                    type="checkbox"
                    checked={z.showLabel}
                    onChange={(e) =>
                      void updateZone(z.id, { showLabel: e.target.checked })
                    }
                  />
                  <span>Txt</span>
                </label>
              </div>
            ))}

            <button
              type="button"
              className="btn-secondary full-width"
              onClick={() => void resetFloorCleanRoom()}
            >
              <RotateCcw size={14} /> Reiniciar cuarto base limpio (conserva
              focos/TV)
            </button>
          </div>

          <div className="builder-section">
            <h3>
              <Layers size={14} /> Pisos de la Casa (Multi-Planta)
            </h3>
            <div className="room-chips">
              {layout.floors
                .slice()
                .sort((a, b) => a.levelIndex - b.levelIndex)
                .map((fl) => (
                  <button
                    key={fl.id}
                    type="button"
                    className={`chip ${fl.id === floor.id ? "active" : ""}`}
                    onClick={() => setActiveFloorId(fl.id)}
                  >
                    {fl.name}
                  </button>
                ))}
            </div>

            <div className="grid-2">
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  void addFloor(`Planta ${layout.floors.length + 1}`, true)
                }
              >
                <Plus size={14} /> + Piso (copiar muros)
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  void addFloor(`Planta ${layout.floors.length + 1}`, false)
                }
              >
                <Plus size={14} /> + Piso vacío
              </button>
            </div>

            <div className="inspector-box">
              <div className="inspector-header">
                <strong>Ajustes de {floor.name}</strong>
                {layout.floors.length > 1 && (
                  <button
                    type="button"
                    className="btn-danger-icon"
                    title="Eliminar esta planta"
                    onClick={() => void deleteFloor(floor.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <label className="field-row">
                <span>Nombre de planta</span>
                <input
                  type="text"
                  value={floor.name}
                  onChange={(e) =>
                    void updateFloorMeta(floor.id, { name: e.target.value })
                  }
                />
              </label>
              <label className="field-row">
                <span>Altura de techo: {floor.wallHeight.toFixed(1)} m</span>
                <input
                  type="range"
                  min="2.2"
                  max="4.2"
                  step="0.1"
                  value={floor.wallHeight}
                  onChange={(e) =>
                    void updateFloorMeta(floor.id, {
                      wallHeight: Number(e.target.value),
                    })
                  }
                />
              </label>

              <input
                ref={floorGlbInputRef}
                type="file"
                accept=".glb,.gltf"
                hidden
                onChange={handleUploadFloorGlb}
              />
              <button
                type="button"
                className="btn-secondary full-width"
                onClick={() => floorGlbInputRef.current?.click()}
              >
                <Upload size={14} />{" "}
                {floor.customGlb
                  ? "Cambiar escaneo 3D (.glb)"
                  : "Usar escaneo 3D (.glb) para esta planta"}
              </button>
              {floor.customGlb && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() =>
                    void updateFloorMeta(floor.id, { customGlb: null })
                  }
                >
                  Volver a paredes dibujadas
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {activeTab === "devices" && (
        <div className="builder-section">
          <h3>Agregar Dispositivo en {floor.name}</h3>
          <div className="catalog-grid">
            <button
              type="button"
              className="catalog-btn"
              onClick={() =>
                void addSmartDeviceWithNode({
                  name: `Foco ${floor.name}`,
                  kind: "light",
                  brand: "GE Cync",
                  meshType: "ceiling_light",
                })
              }
            >
              <Lightbulb size={14} /> + Foco Smart
            </button>
            <button
              type="button"
              className="catalog-btn"
              onClick={() =>
                void addSmartDeviceWithNode({
                  name: `Foco normal ${floor.name}`,
                  kind: "light",
                  brand: "Foco normal",
                  meshType: "ceiling_light",
                  decorative: true,
                })
              }
            >
              <Lightbulb size={14} /> + Foco normal (no smart)
            </button>
            <button
              type="button"
              className="catalog-btn"
              onClick={() =>
                void addSmartDeviceWithNode({
                  name: `TV ${floor.name}`,
                  kind: "tv",
                  brand: "TCL Google TV",
                  meshType: "smart_tv",
                })
              }
            >
              <Tv size={14} /> + Smart TV
            </button>
            <button
              type="button"
              className="catalog-btn"
              onClick={() =>
                void addSmartDeviceWithNode({
                  name: `Alexa ${floor.name}`,
                  kind: "speaker",
                  brand: "Amazon Alexa",
                  meshType: "smart_speaker",
                })
              }
            >
              <Speaker size={14} /> + Bocina Alexa
            </button>
          </div>
          <p className="hint-text">
            Tus dispositivos activos actuales se conservan vinculados; puedes
            arrastrarlos a cualquier parte del plano 2D o 3D.
          </p>
        </div>
      )}
    </aside>
  );
};
