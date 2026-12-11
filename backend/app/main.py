from __future__ import annotations

from contextlib import asynccontextmanager
import functools
import os
import re
import socket
import uuid
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env.local")

from fastapi import (
    Depends,
    FastAPI,
    File,
    Header,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .adapters.alexa_speaker import AlexaSpeakerAdapter
from .adapters.cync_light import CyncLightAdapter
from .adapters.tcl_google_tv import TclGoogleTvAdapter
from .auth import AuthService, hash_password, verify_password
from .device_manager import MultiUserManager
from .models import (
    AlexaConfigRequest,
    AuthCredentialsRequest,
    CreateDeviceRequest,
    CyncLoginRequest,
    CyncSelectTargetRequest,
    CyncVerifyRequest,
    DeviceCommandRequest,
    HouseLayout,
    TclPairFinishRequest,
    TclPairStartRequest,
    UpdateDeviceRequest,
)


@functools.lru_cache(maxsize=1)
def _detect_lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return str(s.getsockname()[0])
    except Exception:
        return "127.0.0.1"


def _is_truthy(val: str | None, default: bool = False) -> bool:
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def create_app(
    data_dir: Path | None = None,
    database_url: str | None = None,
) -> FastAPI:
    resolved_data_dir = data_dir or Path(
        os.environ.get(
            "CASA3D_DATA_DIR",
            str(Path(__file__).resolve().parent.parent / "data"),
        )
    )
    allow_signup = _is_truthy(os.environ.get("ALLOW_SIGNUP"), default=True)
    cloud_mode = _is_truthy(os.environ.get("CLOUD_MODE"), default=bool(os.environ.get("RENDER")))

    # When an explicit data_dir is passed (e.g. isolated unit tests) without database_url,
    # force local SQLite in that data_dir so tests never write to production DATABASE_URL.
    resolved_db_url = (
        database_url
        if database_url is not None
        else ("" if data_dir is not None else None)
    )

    manager = MultiUserManager(data_dir=resolved_data_dir, database_url=resolved_db_url)
    auth_service = AuthService(data_dir=resolved_data_dir)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        await manager.shutdown()

    app = FastAPI(
        title="Casa 3D · Gemelo Digital Inteligente API",
        version="2.2.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.manager = manager
    app.state.auth = auth_service

    app.mount("/models", StaticFiles(directory=str(manager.models_dir)), name="models")

    async def get_current_user(
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Inicia sesión para acceder a tu casa.",
            )
        token = authorization.split(" ", 1)[1].strip()
        claims = auth_service.decode_token(token)
        user = manager.storage.get_user_by_id(claims["sub"])
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Usuario no encontrado.",
            )
        return user

    @app.get("/api/health")
    async def health_check() -> dict[str, str]:
        return {
            "status": "ok",
            "version": "2.2.0",
            "db_backend": "postgres" if manager.storage.is_postgres else "sqlite",
        }

    @app.get("/api/info")
    async def get_server_info() -> dict[str, Any]:
        return {
            "lan_ip": _detect_lan_ip(),
            "models_count": len(list(manager.models_dir.glob("*.glb"))),
            "cloud_mode": cloud_mode,
            "allow_signup": allow_signup,
            "db_backend": "postgres" if manager.storage.is_postgres else "sqlite",
        }

    @app.get("/api/auth/config")
    async def auth_config() -> dict[str, Any]:
        return {
            "allow_signup": allow_signup,
            "cloud_mode": cloud_mode,
            "has_users": manager.storage.count_users() > 0,
        }

    @app.post("/api/auth/register")
    async def register_user(req: AuthCredentialsRequest) -> dict[str, Any]:
        if not allow_signup and manager.storage.count_users() > 0:
            raise HTTPException(
                status_code=403,
                detail="El registro público está deshabilitado en este servidor.",
            )
        clean_user = req.username.strip().lower()
        if manager.storage.get_user_by_username(clean_user):
            raise HTTPException(
                status_code=400,
                detail="Ese nombre de usuario ya está registrado.",
            )

        is_first_user = manager.storage.count_users() == 0
        user_id = f"usr-{uuid.uuid4().hex[:10]}"
        user = manager.storage.create_user(
            user_id=user_id,
            username=clean_user,
            password_hash=hash_password(req.password),
        )
        if is_first_user:
            manager.seed_first_user_from_legacy_files_if_present(
                user_id, clean_user
            )
        else:
            manager.seed_new_user_house(user_id, clean_user)

        token = auth_service.create_token(user_id, clean_user)
        return {"token": token, "user": user}

    @app.post("/api/auth/login")
    async def login_user(req: AuthCredentialsRequest) -> dict[str, Any]:
        user = manager.storage.get_user_by_username(req.username)
        if not user or not verify_password(req.password, user["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Usuario o contraseña incorrectos.",
            )
        token = auth_service.create_token(user["id"], user["username"])
        return {
            "token": token,
            "user": {
                "id": user["id"],
                "username": user["username"],
                "created_at": user["created_at"],
            },
        }

    @app.get("/api/auth/me")
    async def get_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        return {"user": user, "cloud_mode": cloud_mode}

    @app.get("/api/house", response_model=HouseLayout)
    async def get_house(
        user: dict[str, Any] = Depends(get_current_user),
    ) -> HouseLayout:
        ws = await manager.get_workspace(user["id"])
        return ws.load_house()

    @app.put("/api/house", response_model=HouseLayout)
    async def update_house(
        layout: HouseLayout,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> HouseLayout:
        ws = await manager.get_workspace(user["id"])
        return await ws.save_house(layout)

    @app.get("/api/devices")
    async def list_devices(
        user: dict[str, Any] = Depends(get_current_user),
    ) -> list[dict[str, Any]]:
        ws = await manager.get_workspace(user["id"])
        ws.refresh_live_states(min_interval_sec=4.0)
        return ws.list_states()

    @app.post("/api/devices")
    async def create_device(
        req: CreateDeviceRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            return await ws.register_device(
                device_id=req.device_id,
                name=req.name,
                kind=req.kind,
                brand=req.brand,
                decorative=req.decorative,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.patch("/api/devices/{device_id}")
    async def rename_device(
        device_id: str,
        req: UpdateDeviceRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            state: dict[str, Any] | None = None
            if req.name is not None:
                state = await ws.rename_device(device_id, req.name)
            if req.decorative is not None:
                state = await ws.set_device_decorative(device_id, req.decorative)
            return state if state is not None else ws.get_adapter(device_id).get_state()
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/api/devices/{device_id}")
    async def delete_device(
        device_id: str,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, str]:
        ws = await manager.get_workspace(user["id"])
        try:
            await ws.remove_device(device_id)
            return {"status": "deleted", "device_id": device_id}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/devices/{device_id}/command")
    async def send_command(
        device_id: str,
        req: DeviceCommandRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return await adapter.execute_command(req.action, req.payload)

    @app.post("/api/devices/{device_id}/tcl/pair/start")
    async def tcl_pair_start(
        device_id: str,
        req: TclPairStartRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, TclGoogleTvAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es una TV TCL Google TV")
        try:
            return await adapter.start_pairing(req.host)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"No se pudo iniciar emparejamiento con {req.host}: {exc}") from exc

    @app.post("/api/devices/{device_id}/tcl/pair/finish")
    async def tcl_pair_finish(
        device_id: str,
        req: TclPairFinishRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, TclGoogleTvAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es una TV TCL Google TV")
        try:
            return await adapter.finish_pairing(req.pin)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"PIN rechazado o conexión cerrada: {exc}") from exc

    @app.post("/api/devices/{device_id}/cync/login")
    async def cync_login(
        device_id: str,
        req: CyncLoginRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, CyncLightAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es un foco GE Cync")
        try:
            return await adapter.start_login(req.email, req.password)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/devices/{device_id}/cync/verify")
    async def cync_verify(
        device_id: str,
        req: CyncVerifyRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, CyncLightAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es un foco GE Cync")
        try:
            return await adapter.verify_otp(req.otp_code)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/devices/{device_id}/cync/reset")
    async def cync_reset(
        device_id: str,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, CyncLightAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es un foco GE Cync")
        return await adapter.reset_login()

    @app.post("/api/devices/{device_id}/cync/select-target")
    async def cync_select_target(
        device_id: str,
        req: CyncSelectTargetRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, CyncLightAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es un foco GE Cync")
        return await adapter.select_target(req.target_id)

    @app.post("/api/devices/{device_id}/alexa/config")
    async def alexa_configure(
        device_id: str,
        req: AlexaConfigRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        ws = await manager.get_workspace(user["id"])
        try:
            adapter = ws.get_adapter(device_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not isinstance(adapter, AlexaSpeakerAdapter):
            raise HTTPException(status_code=400, detail="Este dispositivo no es una bocina Alexa")
        state = adapter.configure_webhooks(req.tts_webhook_url, req.routine_webhooks)
        await ws.broadcast({"type": "device_state", "device": state})
        return state

    @app.post("/api/models/upload")
    async def upload_glb_model(
        file: UploadFile = File(...),
        _user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, str]:
        orig_name = file.filename or "modelo.glb"
        ext = Path(orig_name).suffix.lower()
        if ext not in {".glb", ".gltf"}:
            raise HTTPException(status_code=400, detail="Solo se permiten modelos 3D en formato .glb o .gltf")
        safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(orig_name).stem).strip("_") or "modelo"
        target_name = f"{safe_stem}{ext}"
        counter = 1
        while (manager.models_dir / target_name).exists():
            target_name = f"{safe_stem}_{counter}{ext}"
            counter += 1
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="El archivo subido está vacío")
        (manager.models_dir / target_name).write_bytes(content)
        return {"filename": target_name, "url": f"/models/{target_name}"}

    @app.get("/api/models")
    async def list_uploaded_models(
        _user: dict[str, Any] = Depends(get_current_user),
    ) -> list[dict[str, str]]:
        files = sorted(manager.models_dir.glob("*.gl*"))
        return [{"filename": f.name, "url": f"/models/{f.name}"} for f in files]

    @app.websocket("/ws")
    async def websocket_endpoint(
        websocket: WebSocket,
        token: str | None = Query(default=None),
    ) -> None:
        if not token:
            await websocket.close(code=4401)
            return
        try:
            claims = auth_service.decode_token(token)
            user = manager.storage.get_user_by_id(claims["sub"])
            if not user:
                await websocket.close(code=4401)
                return
        except Exception:
            await websocket.close(code=4401)
            return

        ws = await manager.get_workspace(user["id"])
        await websocket.accept()
        ws.ws_clients.add(websocket)
        ws.refresh_live_states(min_interval_sec=3.0)
        try:
            await websocket.send_json(
                {
                    "type": "snapshot",
                    "house": ws.load_house().model_dump(),
                    "devices": ws.list_states(),
                }
            )
            while True:
                data = await websocket.receive_json()
                if data.get("type") == "ping":
                    ws.refresh_live_states(min_interval_sec=20.0)
                    await websocket.send_json({"type": "pong"})
        except WebSocketDisconnect:
            ws.ws_clients.discard(websocket)
        except Exception:
            ws.ws_clients.discard(websocket)

    frontend_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    if frontend_dist.exists():
        app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")

    return app


app = create_app()
