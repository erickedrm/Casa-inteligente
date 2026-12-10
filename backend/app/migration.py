from __future__ import annotations

import math
from typing import Any

from .models import (
    DeviceNode,
    FloorLevel,
    FloorZone,
    FurnitureItem,
    HouseLayout,
    WallOpening,
    WallSegment,
    ZoneRect,
)


def _point_on_segment_offset(
    px: float, pz: float, w: WallSegment
) -> tuple[float, float]:
    """Return (perpendicular_distance, offset_along_wall) from (px, pz) to wall segment."""
    dx = w.x2 - w.x1
    dz = w.z2 - w.z1
    length = math.hypot(dx, dz)
    if length < 1e-6:
        return (math.hypot(px - w.x1, pz - w.z1), 0.0)
    t = ((px - w.x1) * dx + (pz - w.z1) * dz) / (length * length)
    t_clamped = max(0.0, min(1.0, t))
    proj_x = w.x1 + t_clamped * dx
    proj_z = w.z1 + t_clamped * dz
    dist = math.hypot(px - proj_x, pz - proj_z)
    return (dist, round(t_clamped * length, 2))


def migrate_house_dict(raw: dict[str, Any]) -> HouseLayout:
    """Validate v2 HouseLayout or transparently migrate a v1 rooms-based layout to v2 multi-floor."""
    if raw.get("version") == 2 and "floors" in raw:
        layout = HouseLayout.model_validate(raw)
        if not layout.floors:
            layout.floors.append(FloorLevel(id="floor-1", name="Planta 1", levelIndex=0))
        return layout

    house_name = str(raw.get("houseName", "Mi Casa 3D"))
    v1_rooms = raw.get("rooms", []) or []
    v1_furniture = raw.get("furniture", []) or []
    v1_nodes = raw.get("deviceNodes", []) or []

    room_origins: dict[str, tuple[float, float]] = {}
    zones: list[FloorZone] = []
    walls: list[WallSegment] = []
    openings: list[WallOpening] = []
    wall_height = 2.8
    floor_custom_glb: str | None = None

    for idx, r in enumerate(v1_rooms):
        rid = str(r.get("id", f"room-{idx + 1}"))
        rname = str(r.get("name", f"Cuarto {idx + 1}"))
        origin = r.get("origin", [0.0, 0.0])
        ox, oz = float(origin[0]), float(origin[1])
        room_origins[rid] = (ox, oz)

        size = r.get("size", [4.2, 3.6, 2.8])
        w, d, h = float(size[0]), float(size[1]), float(size[2])
        wall_height = max(2.2, min(4.5, h))
        wall_color = str(r.get("wallColor", "#d3e4f8"))
        floor_color = str(r.get("floorColor", "#7c5333"))
        if r.get("customGlb") and not floor_custom_glb:
            floor_custom_glb = str(r["customGlb"])

        zones.append(
            FloorZone(
                id=f"zone-{rid}",
                name=rname,
                category="bedroom",
                floorColor=floor_color,
                showLabel=True,
                rects=[
                    ZoneRect(
                        id=f"rect-{rid}-1",
                        x=round(ox, 2),
                        z=round(oz, 2),
                        width=round(w, 2),
                        depth=round(d, 2),
                    )
                ],
            )
        )

        x_min = round(ox - w / 2, 2)
        x_max = round(ox + w / 2, 2)
        z_min = round(oz - d / 2, 2)
        z_max = round(oz + d / 2, 2)

        sides = [
            ("north", x_min, z_min, x_max, z_min, w),
            ("south", x_min, z_max, x_max, z_max, w),
            ("west", x_min, z_min, x_min, z_max, d),
            ("east", x_max, z_min, x_max, z_max, d),
        ]
        wall_openings_cfg = r.get("wallOpenings", {}) or {}

        for side_name, x1, z1, x2, z2, side_len in sides:
            cfg = wall_openings_cfg.get(side_name, {}) or {}
            style = cfg.get("style", "solid")
            if style == "open":
                continue
            wall_id = f"wall-{rid}-{side_name}"
            walls.append(
                WallSegment(
                    id=wall_id,
                    x1=x1,
                    z1=z1,
                    x2=x2,
                    z2=z2,
                    thickness=0.12,
                    color=wall_color,
                    isExterior=True,
                )
            )
            if style == "doorway":
                open_w = float(cfg.get("openingWidth", 1.1))
                open_off = float(cfg.get("openingOffset", 0.0))
                center_dist = max(
                    open_w / 2 + 0.1,
                    min(side_len - open_w / 2 - 0.1, side_len / 2 + open_off),
                )
                openings.append(
                    WallOpening(
                        id=f"open-{rid}-{side_name}",
                        wallId=wall_id,
                        kind="archway",
                        offset=round(center_dist, 2),
                        width=round(open_w, 2),
                    )
                )

    furniture: list[FurnitureItem] = []
    for f in v1_furniture:
        rid = str(f.get("roomId", ""))
        ox, oz = room_origins.get(rid, (0.0, 0.0))
        pos = f.get("position", [0.0, 0.0, 0.0])
        wx = round(ox + float(pos[0]), 2)
        wy = round(float(pos[1]), 2)
        wz = round(oz + float(pos[2]), 2)
        cat = str(f.get("catalogType", "bed"))
        rot_y = float(f.get("rotationY", 0.0))
        scale = f.get("scale", [1.0, 1.0, 1.0])

        # Convert legacy wall_segment items into true editable vector WallSegments
        if cat in ("wall_segment", "wall_doorway"):
            half_len = 0.8 * float(scale[0])
            dx = math.cos(rot_y) * half_len
            dz = -math.sin(rot_y) * half_len
            wid = f"wall-{f.get('id', 'seg')}"
            walls.append(
                WallSegment(
                    id=wid,
                    x1=round(wx - dx, 2),
                    z1=round(wz - dz, 2),
                    x2=round(wx + dx, 2),
                    z2=round(wz + dz, 2),
                    thickness=0.12,
                    color=str(f.get("color", "#d3e4f8")),
                    isExterior=False,
                )
            )
            if cat == "wall_doorway":
                openings.append(
                    WallOpening(
                        id=f"open-{wid}",
                        wallId=wid,
                        kind="archway",
                        offset=round(half_len, 2),
                        width=round(min(1.0, half_len * 1.2), 2),
                    )
                )
            continue

        # Convert legacy floor_tile items into a hallway ZoneRect
        if cat == "floor_tile":
            zones.append(
                FloorZone(
                    id=f"zone-{f.get('id', 'tile')}",
                    name="Pasillo",
                    category="hallway",
                    floorColor=str(f.get("color", "#7c5333")),
                    showLabel=False,
                    rects=[
                        ZoneRect(
                            id=f"rect-{f.get('id', 'tile')}",
                            x=wx,
                            z=wz,
                            width=round(1.6 * float(scale[0]), 2),
                            depth=round(1.6 * float(scale[2]), 2),
                        )
                    ],
                )
            )
            continue

        # Convert legacy standalone door/window near a wall into a hosted WallOpening
        if cat in ("door", "window") and walls:
            best_wall: WallSegment | None = None
            best_dist = 999.0
            best_off = 0.0
            for w_seg in walls:
                dist, off = _point_on_segment_offset(wx, wz, w_seg)
                if dist < best_dist:
                    best_dist = dist
                    best_wall = w_seg
                    best_off = off
            if best_wall is not None and best_dist <= 0.35:
                openings.append(
                    WallOpening(
                        id=f"open-{f.get('id', cat)}",
                        wallId=best_wall.id,
                        kind="door" if cat == "door" else "window",
                        offset=best_off,
                        width=0.9 if cat == "door" else 1.2,
                    )
                )
                continue

        furniture.append(
            FurnitureItem(
                id=str(f.get("id")),
                catalogType=cat,
                label=str(f.get("label", cat)),
                position=(wx, wy, wz),
                rotationY=rot_y,
                scale=(float(scale[0]), float(scale[1]), float(scale[2])),
                color=str(f.get("color", "#64748b")),
                customGlb=f.get("customGlb"),
            )
        )

    device_nodes: list[DeviceNode] = []
    for n in v1_nodes:
        rid = str(n.get("roomId", ""))
        ox, oz = room_origins.get(rid, (0.0, 0.0))
        pos = n.get("position", [0.0, 2.5, 0.0])
        device_nodes.append(
            DeviceNode(
                id=str(n.get("id")),
                deviceId=str(n.get("deviceId")),
                meshType=str(n.get("meshType", "ceiling_light")),
                position=(
                    round(ox + float(pos[0]), 2),
                    round(float(pos[1]), 2),
                    round(oz + float(pos[2]), 2),
                ),
                rotationY=float(n.get("rotationY", 0.0)),
                customGlb=n.get("customGlb"),
            )
        )

    floor_1 = FloorLevel(
        id="floor-1",
        name="Planta 1",
        levelIndex=0,
        wallHeight=wall_height,
        zones=zones,
        walls=walls,
        openings=openings,
        furniture=furniture,
        deviceNodes=device_nodes,
        customGlb=floor_custom_glb,
    )
    return HouseLayout(version=2, houseName=house_name, floors=[floor_1])
