from __future__ import annotations

import asyncio
import json
from pathlib import Path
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
    # Interpolate between cool daylight (#dbeafe) and warm incandescent (#ffb36b)
    r = int(219 + (255 - 219) * t)
    g = int(234 + (179 - 234) * t)
    b = int(254 + (107 - 254) * t)
    return _rgb_to_hex((r, g, b))


class CyncLightAdapter(DeviceAdapter):
    """Adapter for GE Cync smart bulbs via official Cync account (pycync + 2FA OTP)."""

    def __init__(
        self,
        device_id: str,
        name: str,
        secrets_dir: Path,
        on_state_change: StateCallback,
        initial_secrets: dict[str, Any] | None = None,
        save_secrets: Any = None,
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

        self.paired: bool = False
        self.online: bool = True
        self.awaiting_otp: bool = False

        self.is_on: bool = True
        self.brightness: int = 80
        self.color_hex: str = "#ffd6a5"
        self.color_temp: int = 70
        self.color_mode: str = "rgb"  # "rgb" | "white"
        self.selected_target_id: str | None = None
        self.status_message: str = "Modo simulación (inicia sesión con tu cuenta Cync para control real)"

        self._http_session: aiohttp.ClientSession | None = None
        self._pending_auth: Auth | None = None
        self._cync: Cync | None = None

    async def _ensure_http_session(self) -> aiohttp.ClientSession:
        if self._http_session is None or self._http_session.closed:
            self._http_session = aiohttp.ClientSession()
        return self._http_session

    async def connect(self) -> None:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        saved: dict[str, Any] | None = None
        if self.initial_secrets and "access_token" in self.initial_secrets:
            saved = self.initial_secrets
        elif self.session_file.exists():
            try:
                saved = json.loads(self.session_file.read_text(encoding="utf-8"))
            except Exception:
                saved = None

        if not saved or "access_token" not in saved:
            return
        try:
            user = User(
                access_token=saved["access_token"],
                refresh_token=saved["refresh_token"],
                authorize=saved["authorize"],
                user_id=int(saved["user_id"]),
                expires_at=float(saved["expires_at"]),
            )
            self.selected_target_id = saved.get("selected_target_id")
            session = await self._ensure_http_session()
            auth = Auth(session=session, user=user, username=saved.get("email"))
            await self._initialize_cync_client(auth)
        except Exception as exc:
            self.paired = False
            self.status_message = f"Sesión Cync expirada o desconectada ({exc}). Vuelve a vincular."

    async def _initialize_cync_client(self, auth: Auth) -> None:
        if self._cync:
            try:
                await self._cync.shut_down()
            except Exception:
                pass
            self._cync = None

        cync_client = await asyncio.wait_for(Cync.create(auth), timeout=15.0)
        self._cync = cync_client
        self.paired = True
        self.awaiting_otp = False

        lights = self._get_cync_lights()
        if lights and not self.selected_target_id:
            self.selected_target_id = lights[0].unique_id

        self._sync_from_target_device()
        cync_client.set_update_callback(self._on_cync_push_update)
        self.status_message = (
            f"Conectado a GE Cync ({len(lights)} foco(s) detectado(s))"
            if lights
            else "Cuenta Cync conectada (no se detectaron focos Wi-Fi en la cuenta)"
        )

    def _get_cync_lights(self) -> list[CyncLight]:
        if not self._cync:
            return []
        devices = self._cync.get_devices() or []
        return [d for d in devices if isinstance(d, CyncLight)]

    def _get_target_light(self) -> CyncLight | None:
        lights = self._get_cync_lights()
        if not lights:
            return None
        if self.selected_target_id:
            found = next((l for l in lights if l.unique_id == self.selected_target_id), None)
            if found:
                return found
        return lights[0]

    def _sync_from_target_device(self) -> None:
        target = self._get_target_light()
        if not target:
            return
        self.online = bool(target.is_online)
        if target.supports_capability(CyncCapability.ON_OFF):
            self.is_on = bool(target.is_on)
        if target.supports_capability(CyncCapability.DIMMING) and target.brightness > 0:
            self.brightness = int(target.brightness)
        if target.supports_capability(CyncCapability.RGB_COLOR):
            r, g, b = target.rgb
            if (r, g, b) != (0, 0, 0):
                self.color_hex = _rgb_to_hex((r, g, b))
                self.color_mode = "rgb"

    async def _on_cync_push_update(self, _updated: Any) -> None:
        self._sync_from_target_device()
        await self.emit_state()

    def _persist_user(self, user: User, email: str | None = None) -> None:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        existing_email = email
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
        if self.save_secrets:
            self.save_secrets(payload)
        else:
            self.session_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    async def start_login(self, email: str, password: str) -> dict[str, Any]:
        session = await self._ensure_http_session()
        auth = Auth(session=session, username=email.strip(), password=password)
        try:
            user = await asyncio.wait_for(auth.login(), timeout=12.0)
            await self._initialize_cync_client(auth)
            self._persist_user(user, email=email.strip())
        except TwoFactorRequiredError:
            self._pending_auth = auth
            self.awaiting_otp = True
            self.status_message = f"Código 2FA enviado a {email.strip()}. Ingrésalo para completar la vinculación."
        except (AuthFailedError, CyncError) as exc:
            raise ValueError(f"Error de autenticación Cync: {exc}") from exc
        return await self.emit_state()

    async def verify_otp(self, otp_code: str) -> dict[str, Any]:
        if not self._pending_auth:
            raise ValueError("Primero inicia sesión con tu correo y contraseña de Cync.")
        try:
            user = await asyncio.wait_for(
                self._pending_auth.login(two_factor_code=otp_code.strip()),
                timeout=12.0,
            )
            email = self._pending_auth.username
            await self._initialize_cync_client(self._pending_auth)
            self._persist_user(user, email=email)
            self._pending_auth = None
        except (AuthFailedError, CyncError) as exc:
            raise ValueError(
                f"Cync rechazó el código o la contraseña ({exc}). "
                "Verifica que tu contraseña de la app Cync sea exacta y pide un código nuevo."
            ) from exc
        return await self.emit_state()

    async def reset_login(self) -> dict[str, Any]:
        self._pending_auth = None
        self.awaiting_otp = False
        self.status_message = "Modo simulación (inicia sesión con tu cuenta Cync para control real)"
        return await self.emit_state()

    async def select_target(self, target_id: str) -> dict[str, Any]:
        self.selected_target_id = target_id
        self._sync_from_target_device()
        if self._cync:
            self._persist_user(self._cync.get_logged_in_user())
        return await self.emit_state()

    async def disconnect(self) -> None:
        if self._cync:
            try:
                await self._cync.shut_down()
            except Exception:
                pass
            self._cync = None
        if self._http_session and not self._http_session.closed:
            await self._http_session.close()

    async def execute_command(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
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

        return await self.emit_state()

    async def _safe_cync_call(self, coro: Any) -> None:
        try:
            await asyncio.wait_for(coro, timeout=8.0)
        except Exception as exc:
            self.status_message = f"Aviso Cync: {exc}"

    def get_state(self) -> dict[str, Any]:
        targets = [
            {"id": l.unique_id, "name": l.name or f"Foco {l.device_id}"}
            for l in self._get_cync_lights()
        ]
        return {
            "id": self.device_id,
            "name": self.name,
            "kind": self.kind,
            "brand": self.brand,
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
