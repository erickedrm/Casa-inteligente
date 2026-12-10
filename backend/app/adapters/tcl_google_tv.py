from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from androidtvremote2 import (
    AndroidTVRemote,
    CannotConnect,
    ConnectionClosed,
    InvalidAuth,
    VolumeInfo,
)

from .base_adapter import DeviceAdapter, StateCallback

APP_DEEP_LINKS: dict[str, str] = {
    "youtube": "https://www.youtube.com",
    "netflix": "https://www.netflix.com/title",
    "disney": "https://www.disneyplus.com",
    "prime": "https://app.primevideo.com",
    "spotify": "https://open.spotify.com",
}

FRIENDLY_APP_NAMES: dict[str, str] = {
    "com.google.android.youtube.tv": "YouTube",
    "com.netflix.ninja": "Netflix",
    "com.disney.disneyplus": "Disney+",
    "com.amazon.amazonvideo.livingroom": "Prime Video",
    "com.spotify.tv.android": "Spotify",
    "com.google.android.apps.tv.launcherx": "Google TV Home",
}

KEY_MAPPING: dict[str, str] = {
    "power": "POWER",
    "up": "DPAD_UP",
    "down": "DPAD_DOWN",
    "left": "DPAD_LEFT",
    "right": "DPAD_RIGHT",
    "select": "DPAD_CENTER",
    "back": "BACK",
    "home": "HOME",
    "volume_up": "VOLUME_UP",
    "volume_down": "VOLUME_DOWN",
    "mute": "MUTE",
    "play_pause": "MEDIA_PLAY_PAUSE",
}


class TclGoogleTvAdapter(DeviceAdapter):
    """Local LAN adapter for TCL Google TV using Android TV Remote protocol v2."""

    def __init__(
        self,
        device_id: str,
        name: str,
        secrets_dir: Path,
        on_state_change: StateCallback,
    ) -> None:
        super().__init__(
            device_id=device_id,
            name=name,
            kind="tv",
            brand="TCL Google TV",
            on_state_change=on_state_change,
        )
        self.secrets_dir = secrets_dir
        self.config_file = self.secrets_dir / f"{self.device_id}_tv.json"
        self.cert_file = self.secrets_dir / f"{self.device_id}_cert.pem"
        self.key_file = self.secrets_dir / f"{self.device_id}_key.pem"

        self.host: str = ""
        self.paired: bool = False
        self.online: bool = False
        self.awaiting_pin: bool = False

        self.is_on: bool = False
        self.volume: int = 25
        self.muted: bool = False
        self.current_app: str = "Google TV Home"
        self.status_message: str = "Modo simulación (vincula la IP de tu TV TCL para control real)"

        self._remote: AndroidTVRemote | None = None
        self._pairing_remote: AndroidTVRemote | None = None

    def _schedule_emit(self) -> None:
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.emit_state())
        except RuntimeError:
            pass

    def _attach_callbacks(self, remote: AndroidTVRemote) -> None:
        def on_power(is_on: bool) -> None:
            self.is_on = bool(is_on)
            self._schedule_emit()

        def on_app(app_pkg: str) -> None:
            if app_pkg:
                self.current_app = FRIENDLY_APP_NAMES.get(app_pkg, app_pkg)
                self._schedule_emit()

        def on_vol(vol: VolumeInfo) -> None:
            max_vol = getattr(vol, "max", 100) or 100
            level = getattr(vol, "level", 0) or 0
            if max_vol > 0:
                self.volume = int(round((level / max_vol) * 100))
            self.muted = bool(getattr(vol, "muted", False))
            self._schedule_emit()

        def on_avail(avail: bool) -> None:
            self.online = bool(avail)
            self.status_message = (
                f"Conectado a TCL Google TV ({self.host})"
                if avail
                else f"TV TCL ({self.host}) desconectada o en reposo profundo"
            )
            self._schedule_emit()

        remote.add_is_on_updated_callback(on_power)
        remote.add_current_app_updated_callback(on_app)
        remote.add_volume_info_updated_callback(on_vol)
        remote.add_is_available_updated_callback(on_avail)

    async def connect(self) -> None:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        if not self.config_file.exists():
            return
        try:
            cfg = json.loads(self.config_file.read_text(encoding="utf-8"))
            self.host = str(cfg.get("host", "")).strip()
            self.paired = bool(cfg.get("paired", False))
        except Exception:
            return

        if self.host and self.paired and self.cert_file.exists() and self.key_file.exists():
            await self._connect_paired_remote()

    async def _connect_paired_remote(self) -> None:
        if self._remote:
            self._remote.disconnect()
            self._remote = None

        remote = AndroidTVRemote(
            client_name="Casa 3D Gemelo Digital",
            certfile=str(self.cert_file),
            keyfile=str(self.key_file),
            host=self.host,
        )
        self._attach_callbacks(remote)
        try:
            await asyncio.wait_for(remote.async_connect(), timeout=6.0)
            self._remote = remote
            self.online = True
            if remote.is_on is not None:
                self.is_on = bool(remote.is_on)
            if remote.current_app:
                self.current_app = FRIENDLY_APP_NAMES.get(remote.current_app, remote.current_app)
            self.status_message = f"Conectado a TCL Google TV ({self.host})"
            remote.keep_reconnecting()
        except InvalidAuth:
            self.paired = False
            self.online = False
            self.status_message = "Emparejamiento expirado; vuelve a vincular con PIN"
        except (CannotConnect, ConnectionClosed, asyncio.TimeoutError) as exc:
            self.online = False
            self.status_message = f"No se pudo conectar a {self.host} ({exc})"

    async def disconnect(self) -> None:
        if self._pairing_remote:
            self._pairing_remote.disconnect()
            self._pairing_remote = None
        if self._remote:
            self._remote.disconnect()
            self._remote = None

    async def start_pairing(self, host: str) -> dict[str, Any]:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        clean_host = host.strip()
        if not clean_host:
            raise ValueError("Debes ingresar la dirección IP local de tu TV TCL.")

        if self._pairing_remote:
            self._pairing_remote.disconnect()

        pairing_remote = AndroidTVRemote(
            client_name="Casa 3D Gemelo Digital",
            certfile=str(self.cert_file),
            keyfile=str(self.key_file),
            host=clean_host,
        )
        await pairing_remote.async_generate_cert_if_missing()
        await asyncio.wait_for(pairing_remote.async_start_pairing(), timeout=8.0)

        self.host = clean_host
        self._pairing_remote = pairing_remote
        self.awaiting_pin = True
        self.status_message = f"PIN enviado a la pantalla de tu TV TCL ({clean_host}). Ingrésalo abajo."
        return await self.emit_state()

    async def finish_pairing(self, pin_code: str) -> dict[str, Any]:
        if not self._pairing_remote:
            raise ValueError("No hay un proceso de emparejamiento activo. Inicia primero con la IP.")
        clean_pin = pin_code.strip()
        await asyncio.wait_for(self._pairing_remote.async_finish_pairing(clean_pin), timeout=8.0)
        self._pairing_remote = None
        self.awaiting_pin = False
        self.paired = True
        self.config_file.write_text(
            json.dumps({"host": self.host, "paired": True}, indent=2),
            encoding="utf-8",
        )
        await self._connect_paired_remote()
        return await self.emit_state()

    async def execute_command(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        real_connected = bool(self.paired and self._remote and self.online)

        if action == "power":
            if "state" in payload:
                target_on = bool(payload["state"])
                if real_connected and target_on != self.is_on:
                    self._remote.send_key_command("POWER")
                self.is_on = target_on
            else:
                if real_connected:
                    self._remote.send_key_command("POWER")
                self.is_on = not self.is_on

        elif action in KEY_MAPPING:
            if real_connected:
                self._remote.send_key_command(KEY_MAPPING[action])
            if action == "volume_up":
                self.volume = min(100, self.volume + 5)
                self.muted = False
            elif action == "volume_down":
                self.volume = max(0, self.volume - 5)
            elif action == "mute":
                self.muted = not self.muted
            elif action == "home":
                self.current_app = "Google TV Home"

        elif action == "launch_app":
            app_key = str(payload.get("app", "")).strip().lower()
            deep_link = APP_DEEP_LINKS.get(app_key, app_key)
            self.is_on = True
            label_map = {
                "youtube": "YouTube",
                "netflix": "Netflix",
                "disney": "Disney+",
                "prime": "Prime Video",
                "spotify": "Spotify",
            }
            self.current_app = label_map.get(app_key, app_key or "App")
            if real_connected and deep_link:
                self._remote.send_launch_app_command(deep_link)

        elif action == "send_text":
            text = str(payload.get("text", ""))
            if real_connected and text:
                self._remote.send_text(text)

        return await self.emit_state()

    def get_state(self) -> dict[str, Any]:
        return {
            "id": self.device_id,
            "name": self.name,
            "kind": self.kind,
            "brand": self.brand,
            "host": self.host,
            "paired": self.paired,
            "simulated": not (self.paired and self.online),
            "online": self.online if self.paired else True,
            "awaiting_pin": self.awaiting_pin,
            "is_on": self.is_on,
            "volume": self.volume,
            "muted": self.muted,
            "current_app": self.current_app,
            "status_message": self.status_message,
        }
