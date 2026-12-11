from __future__ import annotations

import asyncio
import json
from pathlib import Path
import time
from typing import Any
import aiohttp

from pycync import Auth, Cync, CyncLight, User
from pycync.devices.capabilities import CyncCapability
from pycync.exceptions import AuthFailedError, CyncError, TwoFactorRequiredError

from .base_adapter import DeviceAdapter, StateCallback


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) != 6:
        return (255, 214, 170)
    return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    r = max(0, min(255, int(rgb[0])))
    g = max(0, min(255, int(rgb[1])))
    b = max(0, min(255, int(rgb[2])))
    return f"#{r:02x}{g:02x}{b:02x}"


def _temp_to_preview_hex(temp_1_100: int) -> str:
    """Convert Cync 1..100 temp (1=cool blue-white, 100=warm amber) to warm/cool white hex for 3D light."""
    t = max(1, min(100, int(temp_1_100))) / 100.0
    r = int(219 + (255 - 219) * t)
    g = int(234 + (179 - 234) * t)
    b = int(254 + (107 - 254) * t)
    return _rgb_to_hex((r, g, b))


class CyncAccountHub:
    """Shares a single GE Cync cloud/TCP session across all CyncLightAdapter instances of a user."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._http_session: aiohttp.ClientSession | None = None
        self._cync: Cync | None = None
        self._pending_auth: Auth | None = None
        self._email: str = ""
        self._adapters: dict[str, CyncLightAdapter] = {}
        self._startup_attempted: bool = False
        self.has_live_state: bool = False
        self._initial_sync_event = asyncio.Event()
        self._last_refresh_ts: float = 0.0

    @property
    def is_connected(self) -> bool:
        return self._cync is not None

    def register(self, adapter: CyncLightAdapter) -> None:
        self._adapters[adapter.device_id] = adapter

    def unregister(self, device_id: str) -> None:
        self._adapters.pop(device_id, None)

    async def ensure_http_session(self) -> aiohttp.ClientSession:
        if self._http_session is None or self._http_session.closed:
            self._http_session = aiohttp.ClientSession()
        return self._http_session

    def get_lights(self) -> list[CyncLight]:
        if not self._cync:
            return []
        devices = self._cync.get_devices() or []
        return [d for d in devices if isinstance(d, CyncLight)]

    def pick_next_available_target(self, exclude_device_id: str) -> str | None:
        lights = self.get_lights()
        if not lights:
            return None
        used = {
            a.selected_target_id
            for dev_id, a in self._adapters.items()
            if dev_id != exclude_device_id and a.selected_target_id
        }
        for light in lights:
            if light.unique_id not in used:
                return light.unique_id
        return lights[0].unique_id

    async def ensure_connected_from_saved(self) -> None:
        async with self._lock:
            if self._cync is not None or self._startup_attempted:
                return
            self._startup_attempted = True

            candidates: list[dict[str, Any]] = []
            seen_tokens: set[str] = set()
            for adapter in self._adapters.values():
                saved = adapter.load_saved_credentials()
                if saved and "access_token" in saved:
                    tok = str(saved["access_token"])
                    if tok not in seen_tokens:
                        seen_tokens.add(tok)
                        candidates.append(saved)

            if not candidates:
                return

            # Try freshest token first so an older invalidated token never wins
            candidates.sort(key=lambda s: float(s.get("expires_at") or 0.0), reverse=True)
            session = await self.ensure_http_session()
            last_exc: Exception | None = None

            for saved in candidates:
                try:
                    user = User(
                        access_token=saved["access_token"],
                        refresh_token=saved["refresh_token"],
                        authorize=saved["authorize"],
                        user_id=int(saved["user_id"]),
                        expires_at=float(saved["expires_at"]),
                    )
                    email = str(saved.get("email") or "")
                    auth = Auth(session=session, user=user, username=email or None)
                    await self._activate_client_unlocked(auth, email=email)
                    self._persist_all_adapters(user, email=email)
                    return
                except Exception as exc:
                    last_exc = exc

            if last_exc is not None:
                for adapter in self._adapters.values():
                    adapter.paired = False
                    adapter.status_message = (
                        f"Sesión Cync expirada o desconectada ({last_exc}). Vuelve a vincular."
                    )

    async def _activate_client_unlocked(self, auth: Auth, email: str = "") -> None:
        if self._cync is not None:
            try:
                await self._cync.shut_down()
            except Exception:
                pass
            self._cync = None

        self.has_live_state = False
        self._initial_sync_event.clear()

        cync_client = await asyncio.wait_for(Cync.create(auth), timeout=15.0)
        self._cync = cync_client
        if email:
            self._email = email
        cync_client.set_update_callback(self._on_cync_push_update)

        # Query real hardware state (on/off, brightness, RGB/CCT) over Cync TCP immediately!
        self._last_refresh_ts = time.monotonic()
        cync_client.update_device_states()
        try:
            await asyncio.wait_for(self._initial_sync_event.wait(), timeout=4.5)
        except asyncio.TimeoutError:
            pass

        self._sync_all_adapters_unlocked()

    def request_state_refresh(self, min_interval_sec: float = 4.0) -> None:
        """Trigger a non-blocking TCP status query to Cync bulbs if connected and not recently polled."""
        if self._cync is None:
            return
        now = time.monotonic()
        if now - self._last_refresh_ts < min_interval_sec:
            return
        self._last_refresh_ts = now
        try:
            self._cync.update_device_states()
        except Exception:
            pass

    def _sync_all_adapters_unlocked(self) -> None:
        lights = self.get_lights()
        msg = (
            f"Conectado a GE Cync ({len(lights)} foco(s) detectado(s))"
            if lights
            else "Cuenta Cync conectada (no se detectaron focos Wi-Fi en la cuenta)"
        )
        for adapter in self._adapters.values():
            adapter.paired = True
            adapter.awaiting_otp = False
            if lights and not adapter.selected_target_id:
                adapter.selected_target_id = self.pick_next_available_target(adapter.device_id)
            adapter.sync_from_target_device()
            adapter.status_message = msg

    def _persist_all_adapters(self, user: User, email: str | None = None) -> None:
        resolved_email = email if email is not None else self._email
        for adapter in self._adapters.values():
            adapter.persist_user(user, email=resolved_email)

    async def _emit_all_adapters(self) -> None:
        for adapter in list(self._adapters.values()):
            await adapter.emit_state()

    async def _on_cync_push_update(self, _updated: Any) -> None:
        self.has_live_state = True
        self._initial_sync_event.set()
        for adapter in list(self._adapters.values()):
            adapter.sync_from_target_device()
            await adapter.emit_state()

    async def start_login(self, initiator: CyncLightAdapter, email: str, password: str) -> dict[str, Any]:
        async with self._lock:
            session = await self.ensure_http_session()
            clean_email = email.strip()
            auth = Auth(session=session, username=clean_email, password=password)
            try:
                user = await asyncio.wait_for(auth.login(), timeout=12.0)
                await self._activate_client_unlocked(auth, email=clean_email)
                self._persist_all_adapters(user, email=clean_email)
            except TwoFactorRequiredError:
                self._pending_auth = auth
                self._email = clean_email
                for adapter in self._adapters.values():
                    adapter.awaiting_otp = True
                    adapter.status_message = (
                        f"Código 2FA enviado a {clean_email}. Ingrésalo para completar la vinculación."
                    )
            except (AuthFailedError, CyncError) as exc:
                raise ValueError(f"Error de autenticación Cync: {exc}") from exc

        await self._emit_all_adapters()
        return initiator.get_state()

    async def verify_otp(self, initiator: CyncLightAdapter, otp_code: str) -> dict[str, Any]:
        async with self._lock:
            if not self._pending_auth:
                raise ValueError("Primero inicia sesión con tu correo y contraseña de Cync.")
            try:
                user = await asyncio.wait_for(
                    self._pending_auth.login(two_factor_code=otp_code.strip()),
                    timeout=12.0,
                )
                email = self._pending_auth.username or self._email
                await self._activate_client_unlocked(self._pending_auth, email=email)
                self._persist_all_adapters(user, email=email)
                self._pending_auth = None
            except (AuthFailedError, CyncError) as exc:
                raise ValueError(
                    f"Cync rechazó el código o la contraseña ({exc}). "
                    "Verifica que tu contraseña de la app Cync sea exacta y pide un código nuevo."
                ) from exc

        await self._emit_all_adapters()
        return initiator.get_state()

    async def reset_login(self, initiator: CyncLightAdapter) -> dict[str, Any]:
        async with self._lock:
            self._pending_auth = None
            for adapter in self._adapters.values():
                adapter.awaiting_otp = False
                if not self.is_connected:
                    adapter.status_message = (
                        "Modo simulación (inicia sesión con tu cuenta Cync para control real)"
                    )
        await self._emit_all_adapters()
        return initiator.get_state()

    def get_logged_in_user(self) -> User | None:
        return self._cync.get_logged_in_user() if self._cync else None

    async def shutdown(self) -> None:
        async with self._lock:
            if self._cync is not None:
                try:
                    await self._cync.shut_down()
                except Exception:
                    pass
                self._cync = None
            if self._http_session and not self._http_session.closed:
                await self._http_session.close()
                self._http_session = None


class CyncLightAdapter(DeviceAdapter):
    """Adapter for GE Cync smart bulbs via shared CyncAccountHub (pycync + 2FA OTP)."""

    def __init__(
        self,
        device_id: str,
        name: str,
        secrets_dir: Path,
        on_state_change: StateCallback,
        initial_secrets: dict[str, Any] | None = None,
        save_secrets: Any = None,
        hub: CyncAccountHub | None = None,
    ) -> None:
        super().__init__(
            device_id=device_id,
            name=name,
            kind="light",
            brand="GE Cync",
            on_state_change=on_state_change,
        )
        self.secrets_dir = secrets_dir
        self.session_file = self.secrets_dir / f"{self.device_id}_cync.json"
        self.initial_secrets = initial_secrets or {}
        self.save_secrets = save_secrets

        self._owns_hub = hub is None
        self.hub = hub or CyncAccountHub()
        # Decorative = regular (non-smart) bulb: placed in the 3D room but never controlled
        self.decorative: bool = bool(self.initial_secrets.get("decorative"))
        if not self.decorative:
            self.hub.register(self)

        self.paired: bool = False
        self.online: bool = True
        self.awaiting_otp: bool = False

        self.is_on: bool = True
        self.brightness: int = 80
        self.color_hex: str = "#ffd6a5"
        self.color_temp: int = 70
        self.color_mode: str = "rgb"  # "rgb" | "white"
        self.selected_target_id: str | None = (
            None if self.decorative else self.initial_secrets.get("selected_target_id")
        )
        self.status_message: str = (
            "Foco no inteligente: solo decorativo, no controla nada"
            if self.decorative
            else "Modo simulación (inicia sesión con tu cuenta Cync para control real)"
        )

    async def set_decorative(self, decorative: bool) -> dict[str, Any]:
        if decorative == self.decorative:
            return self.get_state()
        self.decorative = decorative
        payload = dict(self.initial_secrets)
        if decorative:
            self.hub.unregister(self.device_id)
            self.paired = False
            self.awaiting_otp = False
            self.selected_target_id = None
            self.is_on = True
            payload["decorative"] = True
            payload.pop("selected_target_id", None)
            self.status_message = "Foco no inteligente: solo decorativo, no controla nada"
        else:
            payload.pop("decorative", None)
            self.hub.register(self)
            self.status_message = "Modo simulación (inicia sesión con tu cuenta Cync para control real)"
        self.initial_secrets = payload
        if self.save_secrets:
            self.save_secrets(payload)
        if not decorative:
            await self.connect()
        return await self.emit_state()

    def load_saved_credentials(self) -> dict[str, Any] | None:
        if self.initial_secrets and "access_token" in self.initial_secrets:
            return self.initial_secrets
        if self.session_file.exists():
            try:
                saved = json.loads(self.session_file.read_text(encoding="utf-8"))
                if not self.selected_target_id:
                    self.selected_target_id = saved.get("selected_target_id")
                return saved
            except Exception:
                return None
        return None

    async def connect(self) -> None:
        if self.decorative:
            return
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        self.load_saved_credentials()

        if not self.hub.is_connected:
            await self.hub.ensure_connected_from_saved()

        if self.hub.is_connected:
            self.paired = True
            self.awaiting_otp = False
            lights = self.hub.get_lights()
            if lights and not self.selected_target_id:
                self.selected_target_id = self.hub.pick_next_available_target(self.device_id)
            self.sync_from_target_device()
            self.status_message = (
                f"Conectado a GE Cync ({len(lights)} foco(s) detectado(s))"
                if lights
                else "Cuenta Cync conectada (no se detectaron focos Wi-Fi en la cuenta)"
            )
            logged_user = self.hub.get_logged_in_user()
            if logged_user:
                self.persist_user(logged_user)

    def _get_target_light(self) -> CyncLight | None:
        lights = self.hub.get_lights()
        if not lights:
            return None
        if self.selected_target_id:
            found = next((l for l in lights if l.unique_id == self.selected_target_id), None)
            if found:
                return found
        return lights[0]

    def sync_from_target_device(self) -> None:
        target = self._get_target_light()
        if not target:
            return
        self.online = bool(target.is_online)
        # Do not overwrite state with pycync's uninitialized False/0 defaults before first TCP status packet arrives
        if not self.hub.has_live_state:
            return
        if target.supports_capability(CyncCapability.ON_OFF):
            self.is_on = bool(target.is_on)
        if target.supports_capability(CyncCapability.DIMMING) and target.brightness > 0:
            self.brightness = int(target.brightness)

        cct = (
            int(target.color_temp)
            if target.supports_capability(CyncCapability.CCT_COLOR)
            else 0
        )
        rgb = (
            target.rgb
            if target.supports_capability(CyncCapability.RGB_COLOR)
            else (0, 0, 0)
        )
        if 1 <= cct <= 100:
            self.color_temp = cct
            self.color_mode = "white"
            self.color_hex = _temp_to_preview_hex(cct)
        elif rgb != (0, 0, 0):
            self.color_hex = _rgb_to_hex(rgb)
            self.color_mode = "rgb"

    def persist_user(self, user: User, email: str | None = None) -> None:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        existing_email = email or self.initial_secrets.get("email")
        if not existing_email and self.session_file.exists():
            try:
                existing_email = json.loads(self.session_file.read_text(encoding="utf-8")).get("email")
            except Exception:
                pass
        payload = {
            "email": existing_email or "",
            "access_token": user.access_token,
            "refresh_token": user.refresh_token,
            "authorize": user.authorize,
            "user_id": user.user_id,
            "expires_at": user.expires_at,
            "selected_target_id": self.selected_target_id,
        }
        if self.decorative:
            payload["decorative"] = True
        self.initial_secrets = payload
        if self.save_secrets:
            self.save_secrets(payload)
        else:
            self.session_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    async def start_login(self, email: str, password: str) -> dict[str, Any]:
        return await self.hub.start_login(self, email, password)

    async def verify_otp(self, otp_code: str) -> dict[str, Any]:
        return await self.hub.verify_otp(self, otp_code)

    async def reset_login(self) -> dict[str, Any]:
        return await self.hub.reset_login(self)

    async def select_target(self, target_id: str) -> dict[str, Any]:
        self.selected_target_id = target_id
        self.sync_from_target_device()
        user = self.hub.get_logged_in_user()
        if user:
            self.persist_user(user)
        return await self.emit_state()

    async def disconnect(self) -> None:
        self.hub.unregister(self.device_id)
        if self._owns_hub:
            await self.hub.shutdown()

    async def execute_command(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        if self.decorative:
            self.status_message = "Foco no inteligente: solo decorativo, no controla nada"
            return await self.emit_state()
        target = self._get_target_light() if self.paired else None

        if action == "toggle":
            self.is_on = not self.is_on
            if target:
                await self._safe_cync_call(target.turn_on() if self.is_on else target.turn_off())

        elif action == "set_power":
            self.is_on = bool(payload.get("is_on", not self.is_on))
            if target:
                await self._safe_cync_call(target.turn_on() if self.is_on else target.turn_off())

        elif action == "set_brightness":
            val = max(1, min(100, int(payload.get("brightness", self.brightness))))
            self.brightness = val
            self.is_on = val > 0
            if target and target.supports_capability(CyncCapability.DIMMING):
                await self._safe_cync_call(target.set_brightness(val))

        elif action == "set_color_rgb":
            hex_val = str(payload.get("color_hex", self.color_hex))
            rgb = _hex_to_rgb(hex_val)
            self.color_hex = _rgb_to_hex(rgb)
            self.color_mode = "rgb"
            self.is_on = True
            if target and target.supports_capability(CyncCapability.RGB_COLOR):
                await self._safe_cync_call(target.set_rgb(rgb))

        elif action == "set_color_temp":
            temp_val = max(1, min(100, int(payload.get("color_temp", self.color_temp))))
            self.color_temp = temp_val
            self.color_mode = "white"
            self.color_hex = _temp_to_preview_hex(temp_val)
            self.is_on = True
            if target and target.supports_capability(CyncCapability.CCT_COLOR):
                await self._safe_cync_call(target.set_color_temp(temp_val))

        elif action == "refresh":
            self.hub.request_state_refresh(min_interval_sec=0.5)

        return await self.emit_state()

    async def _safe_cync_call(self, coro: Any) -> None:
        try:
            await asyncio.wait_for(coro, timeout=8.0)
        except Exception as exc:
            self.status_message = f"Aviso Cync: {exc}"

    def get_state(self) -> dict[str, Any]:
        targets = [
            {"id": l.unique_id, "name": l.name or f"Foco {l.device_id}"}
            for l in self.hub.get_lights()
        ]
        return {
            "id": self.device_id,
            "name": self.name,
            "kind": self.kind,
            "brand": self.brand,
            "decorative": self.decorative,
            "smart": not self.decorative,
            "paired": self.paired,
            "simulated": not self.paired,
            "online": self.online,
            "awaiting_otp": self.awaiting_otp,
            "is_on": self.is_on,
            "brightness": self.brightness,
            "color_hex": self.color_hex,
            "color_temp": self.color_temp,
            "color_mode": self.color_mode,
            "cync_targets": targets,
            "selected_target_id": self.selected_target_id,
            "status_message": self.status_message,
        }
