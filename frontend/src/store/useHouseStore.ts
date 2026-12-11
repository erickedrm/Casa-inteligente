import { create } from "zustand";
import {
  AnyDeviceState,
  AppMode,
  BuilderTool,
  DeviceNode,
  EditorViewMode,
  FloorLevel,
  FloorZone,
  FurnitureItem,
  HouseLayout,
  OpeningKind,
  SelectedEntity,
  WallOpening,
  WallSegment,
  ZoneCategory,
  ZoneRect,
} from "../types";
import {
  applyZoneExtension,
  floorNeedsWallMigration,
  mergeZones,
  reclassifyExteriorWalls,
  regenerateWalls,
  splitRectAsNewZone,
  uid,
} from "../geometry/floorplanGeometry";
import {
  authFetch,
  getStoredToken,
  setStoredToken,
} from "../utils/apiClient";

const MAX_HISTORY = 40;
let layoutDebounceTimer: number | undefined;

export interface AuthUser {
  id: string;
  username: string;
}

interface HouseStore {
  authToken: string | null;
  authUser: AuthUser | null;
  authChecked: boolean;
  allowSignup: boolean;
  hasUsers: boolean;
  cloudMode: boolean;

  layout: HouseLayout | null;
  pastLayouts: HouseLayout[];
  futureLayouts: HouseLayout[];

  devices: Record<string, AnyDeviceState>;
  wsConnected: boolean;

  mode: AppMode;
  editorViewMode: EditorViewMode;
  builderTool: BuilderTool;

  // Tool options for Extend Zone
  extendCategory: ZoneCategory;
  extendZoneName: string;
  extendFloorColor: string;
  extendWallColor: string;
  extendOpenMerge: boolean;
  extendTargetZoneId: string;

  // Tool options for Place Opening
  openingKindToPlace: OpeningKind;
  openingWidthToPlace: number;

  ambientNightMode: boolean;
  cutawayWalls: boolean;
  showAllFloors3D: boolean;
  activeFloorId: string | null;
  activeDeviceModalId: string | null;
  selectedEntity: SelectedEntity | null;
  savingLayout: boolean;
  isDragging3D: boolean;

  setMode: (mode: AppMode) => void;
  setEditorViewMode: (v: EditorViewMode) => void;
  setBuilderTool: (tool: BuilderTool) => void;
  setExtendOptions: (
    patch: Partial<{
      extendCategory: ZoneCategory;
      extendZoneName: string;
      extendFloorColor: string;
      extendWallColor: string;
      extendOpenMerge: boolean;
      extendTargetZoneId: string;
    }>
  ) => void;
  setOpeningOptions: (
    patch: Partial<{
      openingKindToPlace: OpeningKind;
      openingWidthToPlace: number;
    }>
  ) => void;

  setAmbientNightMode: (night: boolean) => void;
  setCutawayWalls: (cutaway: boolean) => void;
  setShowAllFloors3D: (showAll: boolean) => void;
  setActiveFloorId: (floorId: string) => void;
  setActiveDeviceModalId: (deviceId: string | null) => void;
  setSelectedEntity: (sel: SelectedEntity | null) => void;
  setIsDragging3D: (dragging: boolean) => void;

  checkAuthStatus: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  logout: () => void;

  fetchInitialData: () => Promise<void>;
  connectWebSocket: () => () => void;
  sendDeviceCommand: (
    deviceId: string,
    action: string,
    payload?: Record<string, unknown>
  ) => Promise<void>;
  optimisticPatchDevice: (
    deviceId: string,
    patch: Partial<AnyDeviceState>
  ) => void;
  renameDevice: (deviceId: string, name: string) => Promise<void>;
  setDeviceDecorative: (deviceId: string, decorative: boolean) => Promise<void>;

  commitLayout: (nextLayout: HouseLayout, pushHistory?: boolean) => Promise<void>;
  commitLayoutDebounced: (nextLayout: HouseLayout, delayMs?: number) => void;
  previewLayout: (nextLayout: HouseLayout) => void;
  pushUndoSnapshot: () => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;

  getActiveFloor: () => FloorLevel | null;
  addFloor: (name?: string, copyWallsFromBelow?: boolean) => Promise<void>;
  updateFloorMeta: (
    floorId: string,
    patch: Partial<Pick<FloorLevel, "name" | "wallHeight" | "customGlb">>
  ) => Promise<void>;
  deleteFloor: (floorId: string) => Promise<void>;
  resetFloorCleanRoom: () => Promise<void>;

  // Architectural 2D/3D operations on active floor
  extendZoneByBox: (x1: number, z1: number, x2: number, z2: number) => Promise<void>;
  updateZone: (zoneId: string, patch: Partial<FloorZone>) => Promise<void>;
  updateZoneRect: (
    zoneId: string,
    rectId: string,
    patch: Partial<ZoneRect>,
    persist?: boolean
  ) => Promise<void>;
  deleteZoneRect: (zoneId: string, rectId: string) => Promise<void>;
  mergeZonesAction: (sourceId: string, targetId: string) => Promise<void>;
  splitRectAction: (
    zoneId: string,
    rectId: string,
    category: ZoneCategory
  ) => Promise<void>;

  addWallSegment: (x1: number, z1: number, x2: number, z2: number) => Promise<void>;
  updateWallSegment: (
    wallId: string,
    patch: Partial<WallSegment>,
    persist?: boolean
  ) => Promise<void>;
  deleteWallSegment: (wallId: string) => Promise<void>;

  addWallOpening: (
    wallId: string,
    offset: number,
    kind?: OpeningKind,
    width?: number
  ) => Promise<void>;
  updateWallOpening: (
    openingId: string,
    patch: Partial<WallOpening>,
    persist?: boolean
  ) => Promise<void>;
  deleteWallOpening: (openingId: string) => Promise<void>;

  addFurniture: (item: Omit<FurnitureItem, "id">) => Promise<void>;
  updateFurniture: (
    id: string,
    patch: Partial<FurnitureItem>,
    persist?: boolean
  ) => Promise<void>;
  deleteFurniture: (id: string) => Promise<void>;

  addSmartDeviceWithNode: (params: {
    name: string;
    kind: "light" | "tv" | "speaker";
    brand: string;
    meshType: string;
    customGlb?: string | null;
    decorative?: boolean;
  }) => Promise<void>;
  updateDeviceNode: (
    id: string,
    patch: Partial<DeviceNode>,
    persist?: boolean
  ) => Promise<void>;
  deleteDeviceNode: (id: string) => Promise<void>;

  deleteSelectedEntity: () => Promise<void>;
  uploadGlbFile: (file: File) => Promise<string>;
}

function normalizeAutoWallsIfNeeded(layout: HouseLayout): {
  layout: HouseLayout;
  changed: boolean;
} {
  let changed = false;
  const floors = layout.floors.map((fl) => {
    if (floorNeedsWallMigration(fl)) {
      changed = true;
      return regenerateWalls(fl);
    }
    return fl;
  });
  return { layout: changed ? { ...layout, floors } : layout, changed };
}

export const useHouseStore = create<HouseStore>((set, get) => ({
  authToken: getStoredToken(),
  authUser: null,
  authChecked: false,
  allowSignup: true,
  hasUsers: true,
  cloudMode: false,

  layout: null,
  pastLayouts: [],
  futureLayouts: [],

  devices: {},
  wsConnected: false,

  mode: "control",
  editorViewMode: "split",
  builderTool: "select",

  extendCategory: "hallway",
  extendZoneName: "Pasillo",
  extendFloorColor: "#7c5333",
  extendWallColor: "#d3e4f8",
  extendOpenMerge: true,
  extendTargetZoneId: "new",

  openingKindToPlace: "archway",
  openingWidthToPlace: 1.1,

  ambientNightMode: true,
  cutawayWalls: true,
  showAllFloors3D: true,
  activeFloorId: null,
  activeDeviceModalId: null,
  selectedEntity: null,
  savingLayout: false,
  isDragging3D: false,

  setMode: (mode) => {
    if (layoutDebounceTimer !== undefined) {
      window.clearTimeout(layoutDebounceTimer);
      layoutDebounceTimer = undefined;
      const latest = get().layout;
      if (latest) {
        void get().commitLayout(latest, false);
      }
    }
    set({
      mode,
      editorViewMode: mode === "build" ? "split" : get().editorViewMode,
      isDragging3D: false,
      activeDeviceModalId: mode === "build" ? null : get().activeDeviceModalId,
      selectedEntity: mode === "control" ? null : get().selectedEntity,
    });
  },

  setEditorViewMode: (editorViewMode) => set({ editorViewMode }),
  setBuilderTool: (builderTool) => set({ builderTool }),
  setExtendOptions: (patch) => set((s) => ({ ...s, ...patch })),
  setOpeningOptions: (patch) => set((s) => ({ ...s, ...patch })),

  setAmbientNightMode: (ambientNightMode) => set({ ambientNightMode }),
  setCutawayWalls: (cutawayWalls) => set({ cutawayWalls }),
  setShowAllFloors3D: (showAllFloors3D) => set({ showAllFloors3D }),
  setActiveFloorId: (activeFloorId) =>
    set({ activeFloorId, selectedEntity: null }),
  setActiveDeviceModalId: (activeDeviceModalId) => set({ activeDeviceModalId }),
  setSelectedEntity: (selectedEntity) => set({ selectedEntity }),
  setIsDragging3D: (isDragging3D) => set({ isDragging3D }),

  getActiveFloor: () => {
    const layout = get().layout;
    if (!layout || layout.floors.length === 0) return null;
    return (
      layout.floors.find((f) => f.id === get().activeFloorId) ||
      layout.floors[0]
    );
  },

  checkAuthStatus: async () => {
    try {
      const cfgRes = await fetch("/api/auth/config");
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        set({
          allowSignup: Boolean(cfg.allow_signup),
          hasUsers: Boolean(cfg.has_users),
          cloudMode: Boolean(cfg.cloud_mode),
        });
      }
      const token = getStoredToken();
      if (token) {
        const meRes = await authFetch("/api/auth/me");
        if (meRes.ok) {
          const data = await meRes.json();
          set({ authToken: token, authUser: data.user, authChecked: true });
          return;
        }
        setStoredToken(null);
      }
    } finally {
      set({ authChecked: true });
    }
  },

  login: async (username, password) => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Error de acceso" }));
      throw new Error(err.detail || "Usuario o contraseña incorrectos");
    }
    const data = await res.json();
    setStoredToken(data.token);
    set({ authToken: data.token, authUser: data.user, hasUsers: true });
  },

  register: async (username, password) => {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Error al crear cuenta" }));
      throw new Error(err.detail || "No se pudo crear la cuenta");
    }
    const data = await res.json();
    setStoredToken(data.token);
    set({ authToken: data.token, authUser: data.user, hasUsers: true });
  },

  logout: () => {
    setStoredToken(null);
    set({
      authToken: null,
      authUser: null,
      layout: null,
      devices: {},
      wsConnected: false,
      activeDeviceModalId: null,
      selectedEntity: null,
      pastLayouts: [],
      futureLayouts: [],
    });
  },

  fetchInitialData: async () => {
    const [houseRes, devRes] = await Promise.all([
      authFetch("/api/house"),
      authFetch("/api/devices"),
    ]);
    if (houseRes.ok) {
      const rawLayout: HouseLayout = await houseRes.json();
      const { layout, changed } = normalizeAutoWallsIfNeeded(rawLayout);
      const firstFloor = layout.floors[0];
      const firstZone = firstFloor?.zones[0];
      set({
        layout,
        activeFloorId: get().activeFloorId || firstFloor?.id || null,
        extendTargetZoneId: firstZone ? firstZone.id : "new",
      });
      if (changed) {
        void get().commitLayout(layout, false);
      }
    }
    if (devRes.ok) {
      const list: AnyDeviceState[] = await devRes.json();
      const map: Record<string, AnyDeviceState> = {};
      for (const d of list) map[d.id] = d;
      set({ devices: map });
    }
  },

  connectWebSocket: () => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;

    const clearPing = () => {
      if (pingTimer !== undefined) {
        window.clearInterval(pingTimer);
        pingTimer = undefined;
      }
    };

    const connect = () => {
      if (closed) return;
      const token = getStoredToken();
      if (!token) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`);
      ws.onopen = () => {
        set({ wsConnected: true });
        clearPing();
        // Keep WebSocket alive through cloud reverse proxies (e.g. Render 60s idle timeout)
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25000);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "snapshot") {
            const map: Record<string, AnyDeviceState> = {};
            for (const d of msg.devices || []) map[d.id] = d;
            set((state) => ({
              devices: map,
              layout: msg.house
                ? normalizeAutoWallsIfNeeded(msg.house).layout
                : state.layout,
              activeFloorId:
                state.activeFloorId || msg.house?.floors?.[0]?.id || null,
            }));
          } else if (msg.type === "device_state" && msg.device) {
            set((state) => ({
              devices: { ...state.devices, [msg.device.id]: msg.device },
            }));
          } else if (msg.type === "device_removed" && msg.device_id) {
            set((state) => {
              const nextDevs = { ...state.devices };
              delete nextDevs[msg.device_id];
              return {
                devices: nextDevs,
                activeDeviceModalId:
                  state.activeDeviceModalId === msg.device_id
                    ? null
                    : state.activeDeviceModalId,
              };
            });
          } else if (
            msg.type === "house_updated" &&
            msg.house &&
            !get().savingLayout &&
            layoutDebounceTimer === undefined
          ) {
            set({ layout: msg.house });
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        clearPing();
        set({ wsConnected: false });
        if (!closed) retryTimer = window.setTimeout(connect, 2000);
      };
    };

    connect();
    return () => {
      closed = true;
      clearPing();
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    };
  },

  sendDeviceCommand: async (deviceId, action, payload = {}) => {
    const res = await authFetch(`/api/devices/${deviceId}/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, payload }),
    });
    if (res.ok) {
      const updated: AnyDeviceState = await res.json();
      set((state) => ({
        devices: { ...state.devices, [updated.id]: updated },
      }));
    }
  },

  optimisticPatchDevice: (deviceId, patch) => {
    set((state) => {
      const existing = state.devices[deviceId];
      if (!existing) return state;
      return {
        devices: {
          ...state.devices,
          [deviceId]: { ...existing, ...patch } as AnyDeviceState,
        },
      };
    });
  },

  renameDevice: async (deviceId, name) => {
    const clean = name.trim();
    if (!clean) return;
    get().optimisticPatchDevice(deviceId, { name: clean });
    const res = await authFetch(`/api/devices/${deviceId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: clean }),
    });
    if (res.ok) {
      const updated: AnyDeviceState = await res.json();
      set((state) => ({
        devices: { ...state.devices, [updated.id]: updated },
      }));
    }
  },

  setDeviceDecorative: async (deviceId, decorative) => {
    const res = await authFetch(`/api/devices/${deviceId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decorative }),
    });
    if (res.ok) {
      const updated: AnyDeviceState = await res.json();
      set((state) => ({
        devices: { ...state.devices, [updated.id]: updated },
      }));
    }
  },

  pushUndoSnapshot: () => {
    const current = get().layout;
    if (!current) return;
    const snapCopy: HouseLayout = JSON.parse(JSON.stringify(current));
    set((s) => ({
      pastLayouts: [...s.pastLayouts.slice(-(MAX_HISTORY - 1)), snapCopy],
      futureLayouts: [],
    }));
  },

  previewLayout: (nextLayout) => set({ layout: nextLayout }),

  commitLayout: async (nextLayout, pushHistory = true) => {
    if (layoutDebounceTimer !== undefined) {
      window.clearTimeout(layoutDebounceTimer);
      layoutDebounceTimer = undefined;
    }
    if (pushHistory && get().layout) {
      const prevCopy: HouseLayout = JSON.parse(JSON.stringify(get().layout));
      set((s) => ({
        pastLayouts: [...s.pastLayouts.slice(-(MAX_HISTORY - 1)), prevCopy],
        futureLayouts: [],
      }));
    }
    set({ layout: nextLayout, savingLayout: true });
    try {
      const res = await authFetch("/api/house", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextLayout),
      });
      if (res.ok) {
        const saved: HouseLayout = await res.json();
        set({ layout: saved });
      }
    } finally {
      set({ savingLayout: false });
    }
  },

  commitLayoutDebounced: (nextLayout, delayMs = 350) => {
    set({ layout: nextLayout });
    if (layoutDebounceTimer !== undefined) {
      window.clearTimeout(layoutDebounceTimer);
    }
    layoutDebounceTimer = window.setTimeout(() => {
      layoutDebounceTimer = undefined;
      const latest = get().layout;
      if (latest) {
        void get().commitLayout(latest, false);
      }
    }, delayMs);
  },

  undo: async () => {
    const { pastLayouts, layout, futureLayouts } = get();
    if (pastLayouts.length === 0 || !layout) return;
    const previous = pastLayouts[pastLayouts.length - 1];
    const currentCopy: HouseLayout = JSON.parse(JSON.stringify(layout));
    set({
      pastLayouts: pastLayouts.slice(0, -1),
      futureLayouts: [currentCopy, ...futureLayouts.slice(0, MAX_HISTORY - 1)],
      selectedEntity: null,
    });
    await get().commitLayout(previous, false);
  },

  redo: async () => {
    const { futureLayouts, layout, pastLayouts } = get();
    if (futureLayouts.length === 0 || !layout) return;
    const next = futureLayouts[0];
    const currentCopy: HouseLayout = JSON.parse(JSON.stringify(layout));
    set({
      futureLayouts: futureLayouts.slice(1),
      pastLayouts: [...pastLayouts, currentCopy],
      selectedEntity: null,
    });
    await get().commitLayout(next, false);
  },

  addFloor: async (name, copyWallsFromBelow = false) => {
    const layout = get().layout;
    if (!layout) return;
    const maxIdx = layout.floors.reduce(
      (acc, f) => Math.max(acc, f.levelIndex),
      -1
    );
    const nextIdx = maxIdx + 1;
    const topFloor = layout.floors.find((f) => f.levelIndex === maxIdx);

    const newFloor: FloorLevel = {
      id: uid("floor"),
      name: name?.trim() || `Planta ${nextIdx + 1}`,
      levelIndex: nextIdx,
      wallHeight: topFloor?.wallHeight || 2.8,
      zones:
        copyWallsFromBelow && topFloor
          ? JSON.parse(JSON.stringify(topFloor.zones)).map((z: FloorZone) => ({
              ...z,
              id: uid("zone"),
              rects: z.rects.map((r) => ({ ...r, id: uid("rect") })),
            }))
          : [],
      walls:
        copyWallsFromBelow && topFloor
          ? JSON.parse(JSON.stringify(topFloor.walls)).map((w: WallSegment) => ({
              ...w,
              id: uid("wall"),
            }))
          : [],
      openings: [],
      furniture: [],
      deviceNodes: [],
      customGlb: null,
    };

    await get().commitLayout({
      ...layout,
      floors: [...layout.floors, newFloor],
    });
    set({ activeFloorId: newFloor.id, selectedEntity: null });
  },

  updateFloorMeta: async (floorId, patch) => {
    const layout = get().layout;
    if (!layout) return;
    const floors = layout.floors.map((f) =>
      f.id === floorId ? { ...f, ...patch } : f
    );
    if ("customGlb" in patch) {
      await get().commitLayout({ ...layout, floors });
    } else {
      get().commitLayoutDebounced({ ...layout, floors });
    }
  },

  deleteFloor: async (floorId) => {
    const layout = get().layout;
    if (!layout || layout.floors.length <= 1) return;
    const filtered = layout.floors
      .filter((f) => f.id !== floorId)
      .sort((a, b) => a.levelIndex - b.levelIndex)
      .map((f, idx) => ({ ...f, levelIndex: idx }));
    await get().commitLayout({ ...layout, floors: filtered });
    set({ activeFloorId: filtered[0]?.id || null, selectedEntity: null });
  },

  resetFloorCleanRoom: async () => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const cleanZoneId = uid("zone");
    const baseFloor: FloorLevel = {
      ...floor,
      zones: [
        {
          id: cleanZoneId,
          name: "Mi Cuarto",
          category: "bedroom",
          floorColor: "#7c5333",
          showLabel: true,
          rects: [{ id: uid("rect"), x: 0, z: 0, width: 4.2, depth: 3.6 }],
        },
      ],
      walls: [],
      openings: [],
      deviceNodes: floor.deviceNodes.map((n, idx) => ({
        ...n,
        position: [idx * 0.6 - 0.6, n.meshType === "ceiling_light" ? 2.5 : 0.8, 0],
      })),
    };
    const nextFloor = regenerateWalls(baseFloor);
    const floors = layout.floors.map((f) => (f.id === floor.id ? nextFloor : f));
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null, extendTargetZoneId: cleanZoneId });
  },

  extendZoneByBox: async (x1, z1, x2, z2) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const {
      extendTargetZoneId,
      extendZoneName,
      extendCategory,
      extendFloorColor,
      extendOpenMerge,
    } = get();

    const { floor: updatedFloor } = applyZoneExtension(floor, {
      x1,
      z1,
      x2,
      z2,
      mode: extendOpenMerge ? "join" : "separate",
      targetZoneId: extendOpenMerge ? extendTargetZoneId : null,
      newZoneName: extendZoneName,
      category: extendCategory,
      floorColor: extendFloorColor,
    });

    const floors = layout.floors.map((f) =>
      f.id === floor.id ? updatedFloor : f
    );
    await get().commitLayout({ ...layout, floors });
  },

  updateZone: async (zoneId, patch) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const zones = floor.zones.map((z) =>
      z.id === zoneId ? { ...z, ...patch } : z
    );
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, zones } : f
    );
    get().commitLayoutDebounced({ ...layout, floors });
  },

  updateZoneRect: async (zoneId, rectId, patch, persist = true) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const zones = floor.zones.map((z) =>
      z.id === zoneId
        ? {
            ...z,
            rects: z.rects.map((r) => (r.id === rectId ? { ...r, ...patch } : r)),
          }
        : z
    );
    const rebuilt = regenerateWalls({ ...floor, zones });
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? rebuilt : f
    );
    const next = { ...layout, floors };
    if (persist) await get().commitLayout(next, false);
    else set({ layout: next });
  },

  deleteZoneRect: async (zoneId, rectId) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const zones = floor.zones
      .map((z) =>
        z.id === zoneId
          ? { ...z, rects: z.rects.filter((r) => r.id !== rectId) }
          : z
      )
      .filter((z) => z.rects.length > 0);
    const rebuilt = regenerateWalls({ ...floor, zones });
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? rebuilt : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });
  },

  mergeZonesAction: async (sourceId, targetId) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const rebuilt = mergeZones(floor, sourceId, targetId);
    const floors = layout.floors.map((f) => (f.id === floor.id ? rebuilt : f));
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });
  },

  splitRectAction: async (zoneId, rectId, category) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const rebuilt = splitRectAsNewZone(floor, zoneId, rectId, category);
    const floors = layout.floors.map((f) => (f.id === floor.id ? rebuilt : f));
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });
  },

  addWallSegment: async (x1, z1, x2, z2) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    if (Math.hypot(x2 - x1, z2 - z1) < 0.2) return;
    const newWall: WallSegment = {
      id: uid("wall"),
      x1,
      z1,
      x2,
      z2,
      thickness: 0.12,
      color: get().extendWallColor || "#d3e4f8",
      isExterior: false,
      auto: false,
    };
    const walls = reclassifyExteriorWalls(floor.zones, [
      ...floor.walls,
      newWall,
    ]);
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, walls } : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: { kind: "wall", id: newWall.id } });
  },

  updateWallSegment: async (wallId, patch, persist = true) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const rawWalls = floor.walls.map((w) =>
      w.id === wallId ? { ...w, ...patch } : w
    );
    const walls = reclassifyExteriorWalls(floor.zones, rawWalls);
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, walls } : f
    );
    const next = { ...layout, floors };
    if (persist) await get().commitLayout(next, false);
    else set({ layout: next });
  },

  deleteWallSegment: async (wallId) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const walls = floor.walls.filter((w) => w.id !== wallId);
    const openings = floor.openings.filter((o) => o.wallId !== wallId);
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, walls, openings } : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });
  },

  addWallOpening: async (wallId, offset, kind, width) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const chosenKind = kind || get().openingKindToPlace;
    const chosenWidth =
      width ||
      get().openingWidthToPlace ||
      (chosenKind === "door" ? 0.9 : chosenKind === "window" ? 1.2 : 1.1);
    const created: WallOpening = {
      id: uid("open"),
      wallId,
      kind: chosenKind,
      offset,
      width: chosenWidth,
      flipDoor: false,
    };
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, openings: [...f.openings, created] } : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: { kind: "opening", id: created.id } });
  },

  updateWallOpening: async (openingId, patch, persist = true) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const openings = floor.openings.map((o) =>
      o.id === openingId ? { ...o, ...patch } : o
    );
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, openings } : f
    );
    const next = { ...layout, floors };
    if (persist) await get().commitLayout(next, false);
    else set({ layout: next });
  },

  deleteWallOpening: async (openingId) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const openings = floor.openings.filter((o) => o.id !== openingId);
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, openings } : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });
  },

  addFurniture: async (item) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const created: FurnitureItem = { ...item, id: uid("furn") };
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, furniture: [...f.furniture, created] } : f
    );
    await get().commitLayout({ ...layout, floors });
    set({
      selectedEntity: { kind: "furniture", id: created.id },
      builderTool: "select",
    });
  },

  updateFurniture: async (id, patch, persist = true) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const furniture = floor.furniture.map((it) =>
      it.id === id ? { ...it, ...patch } : it
    );
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, furniture } : f
    );
    const next = { ...layout, floors };
    if (persist) await get().commitLayout(next, false);
    else set({ layout: next });
  },

  deleteFurniture: async (id) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const floors = layout.floors.map((f) =>
      f.id === floor.id
        ? { ...f, furniture: f.furniture.filter((it) => it.id !== id) }
        : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });
  },

  addSmartDeviceWithNode: async ({
    name,
    kind,
    brand,
    meshType,
    customGlb = null,
    decorative = false,
  }) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const device_id = uid(kind);
    const res = await authFetch("/api/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_id, name, kind, brand, decorative }),
    });
    if (res.ok) {
      const dev: AnyDeviceState = await res.json();
      set((state) => ({ devices: { ...state.devices, [dev.id]: dev } }));
      const defaultY =
        meshType === "ceiling_light"
          ? floor.wallHeight - 0.15
          : meshType === "smart_tv"
          ? 1.0
          : 0.6;
      const newNode: DeviceNode = {
        id: uid("node"),
        deviceId: dev.id,
        meshType,
        position: [0, defaultY, 0],
        rotationY: 0,
        customGlb,
      };
      const floors = layout.floors.map((f) =>
        f.id === floor.id
          ? { ...f, deviceNodes: [...f.deviceNodes, newNode] }
          : f
      );
      await get().commitLayout({ ...layout, floors });
      set({
        selectedEntity: { kind: "deviceNode", id: newNode.id },
        builderTool: "select",
      });
    }
  },

  updateDeviceNode: async (id, patch, persist = true) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const deviceNodes = floor.deviceNodes.map((n) =>
      n.id === id ? { ...n, ...patch } : n
    );
    const floors = layout.floors.map((f) =>
      f.id === floor.id ? { ...f, deviceNodes } : f
    );
    const next = { ...layout, floors };
    if (persist) await get().commitLayout(next, false);
    else set({ layout: next });
  },

  deleteDeviceNode: async (id) => {
    const layout = get().layout;
    const floor = get().getActiveFloor();
    if (!layout || !floor) return;
    const removedNode = floor.deviceNodes.find((n) => n.id === id);
    const floors = layout.floors.map((f) =>
      f.id === floor.id
        ? { ...f, deviceNodes: f.deviceNodes.filter((n) => n.id !== id) }
        : f
    );
    await get().commitLayout({ ...layout, floors });
    set({ selectedEntity: null });

    if (removedNode) {
      const stillReferenced = floors.some((f) =>
        f.deviceNodes.some((n) => n.deviceId === removedNode.deviceId)
      );
      if (!stillReferenced) {
        const res = await authFetch(`/api/devices/${removedNode.deviceId}`, {
          method: "DELETE",
        });
        if (res.ok || res.status === 404) {
          set((state) => {
            const nextDevs = { ...state.devices };
            delete nextDevs[removedNode.deviceId];
            return {
              devices: nextDevs,
              activeDeviceModalId:
                state.activeDeviceModalId === removedNode.deviceId
                  ? null
                  : state.activeDeviceModalId,
            };
          });
        }
      }
    }
  },

  deleteSelectedEntity: async () => {
    const sel = get().selectedEntity;
    if (!sel) return;
    if (sel.kind === "wall") await get().deleteWallSegment(sel.id);
    else if (sel.kind === "opening") await get().deleteWallOpening(sel.id);
    else if (sel.kind === "furniture") await get().deleteFurniture(sel.id);
    else if (sel.kind === "deviceNode") await get().deleteDeviceNode(sel.id);
    else if (sel.kind === "zoneRect" && sel.parentZoneId) {
      await get().deleteZoneRect(sel.parentZoneId, sel.id);
    }
  },

  uploadGlbFile: async (file) => {
    const form = new FormData();
    form.append("file", file);
    const res = await authFetch("/api/models/upload", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(err || "Error al subir archivo .glb");
    }
    const data: { url: string } = await res.json();
    return data.url;
  },
}));
