from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from fastapi import WebSocket

from .adapters.alexa_speaker import AlexaSpeakerAdapter
from .adapters.base_adapter import DeviceAdapter
from .adapters.cync_light import CyncAccountHub, CyncLightAdapter
from .adapters.tcl_google_tv import TclGoogleTvAdapter
from .migration import migrate_house_dict
from .models import (
    DeviceNode,
    FloorLevel,
    FloorZone,
    FurnitureItem,
    HouseLayout,
    WallSegment,
    ZoneRect,
)
from .storage import DatabaseStorage

DEFAULT_DEVICES_REGISTRY = [
    {
        "device_id": "cync-bulb-1",
        "name": "Foco GE Cync",
        "kind": "light",
        "brand": "GE Cync",
    },
    {
        "device_id": "tcl-google-tv-1",
        "name": "TV TCL Google TV",
        "kind": "tv",
        "brand": "TCL Google TV",
    },
    {
        "device_id": "alexa-echo-1",
        "name": "Alexa Cuarto",
        "kind": "speaker",
        "brand": "Amazon Alexa",
    },
]

DEFAULT_DEVICE_IDS = {d["device_id"] for d in DEFAULT_DEVICES_REGISTRY}


def build_starter_house(house_name: str = "Mi Casa 3D") -> HouseLayout:
    """Create a clean starter bedroom layout for newly registered users."""
    return HouseLayout(
        version=2,
        houseName=house_name,
        floors=[
            FloorLevel(
                id="floor-1",
                name="Planta 1",
                levelIndex=0,
                wallHeight=2.8,
                zones=[
                    FloorZone(
                        id="zone-cuarto-1",
                        name="Mi Cuarto",
                        category="bedroom",
                        floorColor="#7c5333",
                        showLabel=True,
                        rects=[
                            ZoneRect(
                                id="rect-cuarto-1",
                                x=0.0,
                                z=0.0,
                                width=4.2,
                                depth=3.6,
                            )
                        ],
                    )
                ],
                walls=[
                    WallSegment(id="aw-n", x1=-2.1, z1=-1.8, x2=2.1, z2=-1.8, thickness=0.12, color="#d3e4f8", isExterior=True, auto=True),
                    WallSegment(id="aw-s", x1=-2.1, z1=1.8, x2=2.1, z2=1.8, thickness=0.12, color="#d3e4f8", isExterior=True, auto=True),
                    WallSegment(id="aw-w", x1=-2.1, z1=-1.8, x2=-2.1, z2=1.8, thickness=0.12, color="#d3e4f8", isExterior=True, auto=True),
                    WallSegment(id="aw-e", x1=2.1, z1=-1.8, x2=2.1, z2=1.8, thickness=0.12, color="#d3e4f8", isExterior=True, auto=True),
                ],
                openings=[],
                furniture=[
                    FurnitureItem(id="furn-cama", catalogType="bed", label="Cama", position=(-1.0, 0.0, -0.6), rotationY=0.0, scale=(1.0, 1.0, 1.0), color="#3b82f6"),
                    FurnitureItem(id="furn-escritorio", catalogType="desk", label="Escritorio", position=(1.2, 0.0, -1.2), rotationY=0.0, scale=(1.0, 1.0, 1.0), color="#475569"),
                    FurnitureItem(id="furn-mueble-tv", catalogType="tv_stand", label="Mueble TV", position=(0.0, 0.0, 1.5), rotationY=3.14159, scale=(1.0, 1.0, 1.0), color="#334155"),
                ],
                deviceNodes=[
                    DeviceNode(id="node-foco-cuarto", deviceId="cync-bulb-1", meshType="ceiling_light", position=(0.0, 2.52, 0.0), rotationY=0.0),
                    DeviceNode(id="node-tv-tcl", deviceId="tcl-google-tv-1", meshType="smart_tv", position=(0.0, 0.98, 1.5), rotationY=3.14159),
                    DeviceNode(id="node-alexa-cuarto", deviceId="alexa-echo-1", meshType="smart_speaker", position=(1.2, 0.8, -1.2), rotationY=0.0),
                ],
            )
        ],
    )


class UserWorkspace:
    """Per-user isolated house layout, smart device adapters, shared Cync hub, and WebSocket hub."""

    def __init__(
        self,
        user_id: str,
        storage: DatabaseStorage,
        secrets_dir: Path,
    ) -> None:
        self.user_id = user_id
        self.storage = storage
        self.secrets_dir = secrets_dir / user_id
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        self.cync_hub = CyncAccountHub()
        self.adapters: dict[str, DeviceAdapter] = {}
        self.ws_clients: set[WebSocket] = set()
        self._started = False
        self._start_lock = asyncio.Lock()

    async def broadcast(self, message: dict[str, Any]) -> None:
        stale: list[WebSocket] = []
        for ws in list(self.ws_clients):
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.ws_clients.discard(ws)

    async def _on_device_state_change(self, _device_id: str, state: dict[str, Any]) -> None:
        await self.broadcast({"type": "device_state", "device": state})

    def _build_adapter(self, entry: dict[str, Any]) -> DeviceAdapter:
        dev_id = entry["device_id"]
        name = entry["name"]
        kind = entry["kind"]
        secrets = entry.get("secrets") or {}

        def save_sec(new_sec: dict[str, Any]) -> None:
            self.storage.update_device_secrets(self.user_id, dev_id, new_sec)

        if kind == "light":
            return CyncLightAdapter(
                device_id=dev_id,
                name=name,
                secrets_dir=self.secrets_dir,
                on_state_change=self._on_device_state_change,
                initial_secrets=secrets,
                save_secrets=save_sec,
                hub=self.cync_hub,
            )
        if kind == "tv":
            return TclGoogleTvAdapter(
                device_id=dev_id,
                name=name,
                secrets_dir=self.secrets_dir,
                on_state_change=self._on_device_state_change,
            )
        if kind == "speaker":
            return AlexaSpeakerAdapter(
                device_id=dev_id,
                name=name,
                secrets_dir=self.secrets_dir,
                on_state_change=self._on_device_state_change,
                initial_secrets=secrets,
                save_secrets=save_sec,
            )
        raise ValueError(f"Tipo de dispositivo no soportado: {kind}")

    async def ensure_started(self) -> None:
        if self._started:
            return
        async with self._start_lock:
            if self._started:
                return

            entries = self.storage.list_devices(self.user_id)
            if not entries:
                for d in DEFAULT_DEVICES_REGISTRY:
                    self.storage.upsert_device(
                        self.user_id,
                        d["device_id"],
                        d["name"],
                        d["kind"],
                        d["brand"],
                        {},
                    )
                entries = self.storage.list_devices(self.user_id)
            else:
                # Prune orphaned dynamically-added devices not placed in any floor
                house = self.load_house()
                referenced_ids = {
                    node.deviceId
                    for fl in house.floors
                    for node in fl.deviceNodes
                }
                kept_entries: list[dict[str, Any]] = []
                # Preserve any valid Cync token from an orphan before deleting it if needed
                donor_cync_sec = next(
                    (
                        e["secrets"]
                        for e in entries
                        if e["kind"] == "light" and "access_token" in (e.get("secrets") or {})
                    ),
                    None,
                )
                for entry in entries:
                    dev_id = entry["device_id"]
                    keep = (
                        (dev_id in referenced_ids)
                        if referenced_ids
                        else (dev_id in DEFAULT_DEVICE_IDS)
                    )
                    if keep:
                        if (
                            entry["kind"] == "light"
                            and donor_cync_sec
                            and "access_token" not in (entry.get("secrets") or {})
                            and not (entry.get("secrets") or {}).get("decorative")
                        ):
                            merged = {**donor_cync_sec}
                            merged.pop("selected_target_id", None)
                            entry["secrets"] = merged
                            self.storage.update_device_secrets(self.user_id, dev_id, merged)
                        kept_entries.append(entry)
                    else:
                        self.storage.delete_device(self.user_id, dev_id)
                entries = kept_entries

            # Register all adapters before connecting so CyncAccountHub sees every bulb's credentials
            for entry in entries:
                adapter = self._build_adapter(entry)
                self.adapters[adapter.device_id] = adapter

            if self.adapters:
                await asyncio.gather(
                    *(adapter.connect() for adapter in self.adapters.values()),
                    return_exceptions=True,
                )

            self._started = True

    async def shutdown(self) -> None:
        if self.adapters:
            await asyncio.gather(
                *(adapter.disconnect() for adapter in self.adapters.values()),
                return_exceptions=True,
            )
        await self.cync_hub.shutdown()

    def list_states(self) -> list[dict[str, Any]]:
        return [adapter.get_state() for adapter in self.adapters.values()]

    def refresh_live_states(self, min_interval_sec: float = 4.0) -> None:
        """Request fresh hardware status from Cync bulbs so newly opened clients see real power & color."""
        self.cync_hub.request_state_refresh(min_interval_sec=min_interval_sec)

    def get_adapter(self, device_id: str) -> DeviceAdapter:
        adapter = self.adapters.get(device_id)
        if not adapter:
            raise KeyError(f"Dispositivo '{device_id}' no encontrado")
        return adapter

    async def register_device(
        self,
        device_id: str,
        name: str,
        kind: str,
        brand: str,
        decorative: bool = False,
    ) -> dict[str, Any]:
        if device_id in self.adapters:
            raise ValueError(f"El ID '{device_id}' ya existe")
        secrets: dict[str, Any] = {"decorative": True} if (decorative and kind == "light") else {}
        entry = {
            "device_id": device_id,
            "name": name,
            "kind": kind,
            "brand": brand,
            "secrets": secrets,
        }
        self.storage.upsert_device(self.user_id, device_id, name, kind, brand, secrets)
        adapter = self._build_adapter(entry)
        self.adapters[device_id] = adapter
        await adapter.connect()
        state = adapter.get_state()
        await self._on_device_state_change(device_id, state)
        return state

    async def rename_device(self, device_id: str, new_name: str) -> dict[str, Any]:
        adapter = self.get_adapter(device_id)
        clean_name = new_name.strip()
        if not clean_name:
            raise ValueError("El nombre del dispositivo no puede estar vacío")
        adapter.name = clean_name
        self.storage.rename_device(self.user_id, device_id, clean_name)
        state = adapter.get_state()
        await self._on_device_state_change(device_id, state)
        return state

    async def set_device_decorative(self, device_id: str, decorative: bool) -> dict[str, Any]:
        adapter = self.get_adapter(device_id)
        if not isinstance(adapter, CyncLightAdapter):
            raise ValueError("Solo los focos pueden marcarse como no inteligentes")
        state = await adapter.set_decorative(decorative)
        await self._on_device_state_change(device_id, state)
        return state

    async def remove_device(self, device_id: str) -> None:
        adapter = self.adapters.pop(device_id, None)
        if not adapter:
            raise KeyError(f"Dispositivo '{device_id}' no encontrado")
        await adapter.disconnect()
        self.storage.delete_device(self.user_id, device_id)
        await self.broadcast({"type": "device_removed", "device_id": device_id})

    def load_house(self) -> HouseLayout:
        raw = self.storage.get_house_json(self.user_id)
        if raw is None:
            starter = build_starter_house()
            self.storage.save_house_json(self.user_id, starter.model_dump())
            return starter
        migrated = migrate_house_dict(raw)
        if raw.get("version") != 2:
            self.storage.save_house_json(self.user_id, migrated.model_dump())
        return migrated

    async def save_house(self, layout: HouseLayout) -> HouseLayout:
        data = layout.model_dump()
        self.storage.save_house_json(self.user_id, data)
        await self.broadcast({"type": "house_updated", "house": data})
        return layout


class MultiUserManager:
    """Coordinates all UserWorkspaces backed by DatabaseStorage (SQLite or Neon PostgreSQL)."""

    def __init__(self, data_dir: Path, database_url: str | None = None) -> None:
        self.data_dir = data_dir
        self.secrets_dir = data_dir / "secrets"
        self.models_dir = data_dir / "models"
        self.legacy_house_file = data_dir / "house_layout.json"
        self.legacy_registry_file = data_dir / "devices_registry.json"

        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        self.models_dir.mkdir(parents=True, exist_ok=True)

        self.storage = DatabaseStorage(data_dir=data_dir, database_url=database_url)
        self.workspaces: dict[str, UserWorkspace] = {}
        self._lock = asyncio.Lock()

    async def get_workspace(self, user_id: str) -> UserWorkspace:
        ws = self.workspaces.get(user_id)
        if ws is None:
            async with self._lock:
                ws = self.workspaces.get(user_id)
                if ws is None:
                    ws = UserWorkspace(
                        user_id=user_id,
                        storage=self.storage,
                        secrets_dir=self.secrets_dir,
                    )
                    self.workspaces[user_id] = ws
        await ws.ensure_started()
        return ws

    def seed_first_user_from_legacy_files_if_present(
        self, user_id: str, username: str
    ) -> None:
        """If registering the first user on a local PC with existing files, import their room & secrets."""
        if self.legacy_house_file.exists():
            try:
                raw_house = json.loads(
                    self.legacy_house_file.read_text(encoding="utf-8")
                )
                migrated = migrate_house_dict(raw_house)
                self.storage.save_house_json(user_id, migrated.model_dump())
            except Exception:
                pass
        else:
            starter = build_starter_house(f"Casa de {username}")
            self.storage.save_house_json(user_id, starter.model_dump())

        entries = DEFAULT_DEVICES_REGISTRY
        if self.legacy_registry_file.exists():
            try:
                entries = json.loads(
                    self.legacy_registry_file.read_text(encoding="utf-8")
                )
            except Exception:
                entries = DEFAULT_DEVICES_REGISTRY

        for entry in entries:
            dev_id = entry["device_id"]
            kind = entry["kind"]
            sec: dict[str, Any] = {}
            if kind == "light":
                cync_file = self.secrets_dir / f"{dev_id}_cync.json"
                if cync_file.exists():
                    try:
                        sec = json.loads(cync_file.read_text(encoding="utf-8"))
                    except Exception:
                        sec = {}
            elif kind == "tv":
                user_sec_dir = self.secrets_dir / user_id
                user_sec_dir.mkdir(parents=True, exist_ok=True)
                for suffix in ("_tv.json", "_cert.pem", "_key.pem"):
                    src = self.secrets_dir / f"{dev_id}{suffix}"
                    if src.exists():
                        (user_sec_dir / f"{dev_id}{suffix}").write_bytes(src.read_bytes())
            elif kind == "speaker":
                alexa_file = self.secrets_dir / f"{dev_id}_alexa.json"
                if alexa_file.exists():
                    try:
                        sec = json.loads(alexa_file.read_text(encoding="utf-8"))
                    except Exception:
                        sec = {}
            self.storage.upsert_device(
                user_id,
                dev_id,
                entry["name"],
                kind,
                entry.get("brand", "generic"),
                sec,
            )

    def seed_new_user_house(self, user_id: str, username: str) -> None:
        starter = build_starter_house(f"Casa de {username}")
        self.storage.save_house_json(user_id, starter.model_dump())
        for d in DEFAULT_DEVICES_REGISTRY:
            self.storage.upsert_device(
                user_id, d["device_id"], d["name"], d["kind"], d["brand"], {}
            )

    async def shutdown(self) -> None:
        for ws in list(self.workspaces.values()):
            await ws.shutdown()
        self.storage.close()
