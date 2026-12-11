export type ZoneCategory =
  | "bedroom"
  | "hallway"
  | "closet"
  | "bathroom"
  | "living"
  | "kitchen"
  | "other";

export interface ZoneRect {
  id: string;
  x: number; // Center X in meters
  z: number; // Center Z in meters
  width: number;
  depth: number;
}

export interface FloorZone {
  id: string;
  name: string;
  category: ZoneCategory;
  floorColor: string;
  showLabel: boolean;
  rects: ZoneRect[];
}

export interface WallSegment {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thickness: number;
  color: string;
  isExterior: boolean;
  /** true = generated from part boundaries, false = drawn by hand, null/undefined = legacy */
  auto?: boolean | null;
}

export type OpeningKind = "archway" | "door" | "window";

export interface WallOpening {
  id: string;
  wallId: string;
  kind: OpeningKind;
  offset: number; // Distance in meters from (x1, z1) to opening center
  width: number;
  flipDoor?: boolean;
}

export type FurnitureCatalogType =
  | "bed"
  | "nightstand"
  | "desk"
  | "tv_stand"
  | "wardrobe"
  | "closet_rack"
  | "toilet"
  | "sink_vanity"
  | "shower"
  | "sofa"
  | "dining_table"
  | "kitchen_counter"
  | "stairs"
  | "rug"
  | "custom_glb";

export interface FurnitureItem {
  id: string;
  catalogType: FurnitureCatalogType | string;
  label: string;
  position: [number, number, number]; // [x, y, z] on floor plane
  rotationY: number;
  scale: [number, number, number];
  color: string;
  customGlb: string | null;
}

export type DeviceMeshType =
  | "ceiling_light"
  | "lamp"
  | "smart_tv"
  | "smart_speaker"
  | "custom_glb";

export interface DeviceNode {
  id: string;
  deviceId: string;
  meshType: DeviceMeshType | string;
  position: [number, number, number];
  rotationY: number;
  customGlb: string | null;
}

export interface FloorLevel {
  id: string;
  name: string;
  levelIndex: number;
  wallHeight: number;
  zones: FloorZone[];
  walls: WallSegment[];
  openings: WallOpening[];
  furniture: FurnitureItem[];
  deviceNodes: DeviceNode[];
  customGlb: string | null;
}

export interface HouseLayout {
  version: number;
  houseName: string;
  floors: FloorLevel[];
}

export interface BaseDeviceState {
  id: string;
  name: string;
  kind: "light" | "tv" | "speaker";
  brand: string;
  paired: boolean;
  simulated: boolean;
  online: boolean;
  status_message?: string;
}

export interface LightDeviceState extends BaseDeviceState {
  kind: "light";
  is_on: boolean;
  brightness: number;
  color_hex: string;
  color_temp: number;
  color_mode: "rgb" | "white";
  awaiting_otp?: boolean;
  /** true = regular bulb placed in the room; controls nothing */
  decorative?: boolean;
  smart?: boolean;
  cync_targets?: Array<{ id: string; name: string }>;
  selected_target_id?: string | null;
}

export interface TvDeviceState extends BaseDeviceState {
  kind: "tv";
  host: string;
  is_on: boolean;
  volume: number;
  muted: boolean;
  current_app: string;
  awaiting_pin?: boolean;
}

export interface SpeakerDeviceState extends BaseDeviceState {
  kind: "speaker";
  is_speaking: boolean;
  volume: number;
  last_announcement: string;
  last_routine: string;
  available_routines: string[];
  has_tts_webhook: boolean;
  webhook_preview?: string;
}

export type AnyDeviceState =
  | LightDeviceState
  | TvDeviceState
  | SpeakerDeviceState;

export type AppMode = "control" | "build";
export type EditorViewMode = "split" | "2d" | "3d";
export type BuilderTool =
  | "select"
  | "extend_zone"
  | "draw_wall"
  | "place_opening"
  | "erase";

export interface SelectedEntity {
  kind: "zone" | "zoneRect" | "wall" | "opening" | "furniture" | "deviceNode";
  id: string;
  parentZoneId?: string;
}
