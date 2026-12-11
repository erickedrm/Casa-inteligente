from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


ZoneCategory = Literal[
    "bedroom",
    "hallway",
    "closet",
    "bathroom",
    "living",
    "kitchen",
    "other",
]


class ZoneRect(BaseModel):
    id: str
    x: float  # Center X in meters on floor plane
    z: float  # Center Z in meters on floor plane
    width: float = 2.0
    depth: float = 2.0


class FloorZone(BaseModel):
    id: str
    name: str
    category: ZoneCategory = "bedroom"
    floorColor: str = "#7c5333"
    showLabel: bool = True
    rects: list[ZoneRect] = Field(default_factory=list)


class WallSegment(BaseModel):
    id: str
    x1: float
    z1: float
    x2: float
    z2: float
    thickness: float = 0.12
    color: str = "#d3e4f8"
    isExterior: bool = True
    auto: bool | None = None  # True = generated from zones, False = hand-drawn


class WallOpening(BaseModel):
    id: str
    wallId: str
    kind: Literal["archway", "door", "window"] = "archway"
    offset: float = 1.0  # Distance in meters from (x1, z1) to center of opening
    width: float = 1.0
    flipDoor: bool = False


class FurnitureItem(BaseModel):
    id: str
    catalogType: str
    label: str
    position: tuple[float, float, float] = (0.0, 0.0, 0.0)
    rotationY: float = 0.0
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0)
    color: str = "#64748b"
    customGlb: str | None = None


class DeviceNode(BaseModel):
    id: str
    deviceId: str
    meshType: str = "ceiling_light"
    position: tuple[float, float, float] = (0.0, 2.5, 0.0)
    rotationY: float = 0.0
    customGlb: str | None = None


class FloorLevel(BaseModel):
    id: str
    name: str = "Planta 1"
    levelIndex: int = 0
    wallHeight: float = 2.8
    zones: list[FloorZone] = Field(default_factory=list)
    walls: list[WallSegment] = Field(default_factory=list)
    openings: list[WallOpening] = Field(default_factory=list)
    furniture: list[FurnitureItem] = Field(default_factory=list)
    deviceNodes: list[DeviceNode] = Field(default_factory=list)
    customGlb: str | None = None


class HouseLayout(BaseModel):
    version: int = 2
    houseName: str = "Mi Casa 3D"
    floors: list[FloorLevel] = Field(default_factory=list)


class DeviceCommandRequest(BaseModel):
    action: str
    payload: dict[str, Any] = Field(default_factory=dict)


class CreateDeviceRequest(BaseModel):
    device_id: str
    name: str
    kind: Literal["light", "tv", "speaker"]
    brand: str = "generic"
    decorative: bool = False


class UpdateDeviceRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    decorative: bool | None = None


class TclPairStartRequest(BaseModel):
    host: str


class TclPairFinishRequest(BaseModel):
    pin: str


class CyncLoginRequest(BaseModel):
    email: str
    password: str


class CyncVerifyRequest(BaseModel):
    otp_code: str


class CyncSelectTargetRequest(BaseModel):
    target_id: str


class AlexaConfigRequest(BaseModel):
    tts_webhook_url: str = ""
    routine_webhooks: dict[str, str] = Field(default_factory=dict)


class AuthCredentialsRequest(BaseModel):
    username: str = Field(min_length=2, max_length=40)
    password: str = Field(min_length=4, max_length=120)

