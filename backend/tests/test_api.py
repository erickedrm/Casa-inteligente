from __future__ import annotations

import json
from pathlib import Path
from fastapi.testclient import TestClient

from app.adapters.cync_light import CyncLightAdapter
from app.main import create_app


def test_auth_isolation_and_v1_migration(tmp_path: Path) -> None:
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    v1_sample = {
        "version": 1,
        "houseName": "Casa Heredada",
        "rooms": [
            {
                "id": "room-1",
                "name": "Mi Cuarto",
                "origin": [0.0, 0.0],
                "size": [4.2, 3.6, 2.8],
                "wallColor": "#d3e4f8",
                "floorColor": "#7c5333",
                "customGlb": None,
                "wallOpenings": {
                    "west": {"style": "doorway", "openingWidth": 1.2, "openingOffset": 0.0}
                },
            }
        ],
        "furniture": [],
        "deviceNodes": [],
    }
    (data_dir / "house_layout.json").write_text(json.dumps(v1_sample), encoding="utf-8")

    app = create_app(data_dir=data_dir)
    with TestClient(app) as client:
        # Health endpoint & strict SQLite isolation from any .env.local DATABASE_URL
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["db_backend"] == "sqlite"

        # Unauthenticated requests must be rejected
        assert client.get("/api/house").status_code == 401
        assert client.get("/api/devices").status_code == 401

        # First registered user ("erick") inherits the local v1 house migrated to v2
        reg_a = client.post("/api/auth/register", json={"username": "erick", "password": "secret123"})
        assert reg_a.status_code == 200
        user_a_id = reg_a.json()["user"]["id"]
        headers_a = {"Authorization": f"Bearer {reg_a.json()['token']}"}

        house_a = client.get("/api/house", headers=headers_a).json()
        assert house_a["version"] == 2
        assert house_a["houseName"] == "Casa Heredada"
        assert any(o["kind"] == "archway" for o in house_a["floors"][0]["openings"])

        # Second registered user ("ana") gets a fresh isolated starter house
        reg_b = client.post("/api/auth/register", json={"username": "ana", "password": "secret456"})
        assert reg_b.status_code == 200
        user_b_id = reg_b.json()["user"]["id"]
        headers_b = {"Authorization": f"Bearer {reg_b.json()['token']}"}

        house_b = client.get("/api/house", headers=headers_b).json()
        assert house_b["houseName"] == "Casa de ana"
        assert len(house_b["floors"][0]["openings"]) == 0

        # Changing Erick's bulb color must NOT change Ana's bulb color
        client.post(
            "/api/devices/cync-bulb-1/command",
            headers=headers_a,
            json={"action": "set_color_rgb", "payload": {"color_hex": "#7c3aed"}},
        )
        devs_b = client.get("/api/devices", headers=headers_b).json()
        bulb_b = next(d for d in devs_b if d["id"] == "cync-bulb-1")
        assert bulb_b["color_hex"] != "#7c3aed"

        # Adding a 2nd Cync bulb for Erick must share Erick's CyncAccountHub (not Ana's)
        add_bulb = client.post(
            "/api/devices",
            headers=headers_a,
            json={
                "device_id": "light-closet",
                "name": "Foco Clóset",
                "kind": "light",
                "brand": "GE Cync",
            },
        )
        assert add_bulb.status_code == 200

        ws_a = app.state.manager.workspaces[user_a_id]
        ws_b = app.state.manager.workspaces[user_b_id]
        bulb1_a = ws_a.get_adapter("cync-bulb-1")
        bulb2_a = ws_a.get_adapter("light-closet")
        bulb1_b = ws_b.get_adapter("cync-bulb-1")
        assert isinstance(bulb1_a, CyncLightAdapter)
        assert isinstance(bulb2_a, CyncLightAdapter)
        assert isinstance(bulb1_b, CyncLightAdapter)
        assert bulb1_a.hub is bulb2_a.hub
        assert bulb1_a.hub is not bulb1_b.hub


def test_device_rename_delete_websocket_and_glb(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path / "data")
    with TestClient(app) as client:
        reg = client.post("/api/auth/register", json={"username": "tester", "password": "pass1234"})
        assert reg.status_code == 200
        token = reg.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        with client.websocket_connect(f"/ws?token={token}") as ws:
            snap = ws.receive_json()
            assert snap["type"] == "snapshot"
            assert len(snap["devices"]) == 3

            # Heartbeat ping/pong
            ws.send_json({"type": "ping"})
            assert ws.receive_json() == {"type": "pong"}

            # TV command broadcast
            cmd_res = client.post(
                "/api/devices/tcl-google-tv-1/command",
                headers=headers,
                json={"action": "launch_app", "payload": {"app": "netflix"}},
            )
            assert cmd_res.status_code == 200
            assert cmd_res.json()["current_app"] == "Netflix"
            ws_ev = ws.receive_json()
            assert ws_ev["type"] == "device_state"
            assert ws_ev["device"]["current_app"] == "Netflix"

            # Add, rename, and delete a smart bulb with live WebSocket broadcasts
            create_res = client.post(
                "/api/devices",
                headers=headers,
                json={
                    "device_id": "light-pasillo",
                    "name": "Foco Temporal",
                    "kind": "light",
                    "brand": "GE Cync",
                },
            )
            assert create_res.status_code == 200
            assert ws.receive_json()["type"] == "device_state"

            rename_res = client.patch(
                "/api/devices/light-pasillo",
                headers=headers,
                json={"name": "Foco Pasillo"},
            )
            assert rename_res.status_code == 200
            assert rename_res.json()["name"] == "Foco Pasillo"
            ren_ev = ws.receive_json()
            assert ren_ev["type"] == "device_state"
            assert ren_ev["device"]["name"] == "Foco Pasillo"

            del_res = client.delete("/api/devices/light-pasillo", headers=headers)
            assert del_res.status_code == 200
            del_ev = ws.receive_json()
            assert del_ev == {"type": "device_removed", "device_id": "light-pasillo"}

            # Verify removed from storage & workspace
            assert client.delete("/api/devices/light-pasillo", headers=headers).status_code == 404
            remaining_ids = {d["id"] for d in client.get("/api/devices", headers=headers).json()}
            assert "light-pasillo" not in remaining_ids

        # GLB upload validation
        bad = client.post(
            "/api/models/upload",
            headers=headers,
            files={"file": ("bad.exe", b"1234", "application/octet-stream")},
        )
        assert bad.status_code == 400

        ok = client.post(
            "/api/models/upload",
            headers=headers,
            files={"file": ("mesa.glb", b"glTF\x02\x00\x00\x00", "model/gltf-binary")},
        )
        assert ok.status_code == 200
        assert ok.json()["url"] == "/models/mesa.glb"


def test_decorative_non_smart_bulb(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path / "data")
    with TestClient(app) as client:
        reg = client.post("/api/auth/register", json={"username": "deco", "password": "pass1234"})
        headers = {"Authorization": f"Bearer {reg.json()['token']}"}

        res = client.post(
            "/api/devices",
            headers=headers,
            json={"device_id": "light-normal", "name": "Foco normal", "kind": "light",
                  "brand": "Foco normal", "decorative": True},
        )
        assert res.status_code == 200
        assert res.json()["decorative"] is True
        assert res.json()["smart"] is False

        cmd = client.post(
            "/api/devices/light-normal/command",
            headers=headers,
            json={"action": "set_color_rgb", "payload": {"color_hex": "#7c3aed"}},
        )
        assert cmd.status_code == 200
        assert cmd.json()["color_hex"] != "#7c3aed"

        back = client.patch("/api/devices/light-normal", headers=headers, json={"decorative": False})
        assert back.status_code == 200
        assert back.json()["decorative"] is False

        again = client.patch("/api/devices/light-normal", headers=headers, json={"decorative": True})
        assert again.json()["decorative"] is True


def test_cync_live_state_rgb_and_white_sync(tmp_path: Path) -> None:
    from pycync.devices.capabilities import CyncCapability
    from app.adapters.cync_light import CyncAccountHub, CyncLightAdapter

    class FakeCyncBulb:
        unique_id = "home1-1"
        name = "Cuarto"
        device_id = 1
        is_online = True
        is_on = True
        brightness = 100
        color_temp = 0
        rgb = (249, 115, 22)

        def supports_capability(self, cap: CyncCapability) -> bool:
            return cap in {
                CyncCapability.ON_OFF,
                CyncCapability.DIMMING,
                CyncCapability.CCT_COLOR,
                CyncCapability.RGB_COLOR,
            }

    fake_bulb = FakeCyncBulb()
    hub = CyncAccountHub()
    hub.get_lights = lambda: [fake_bulb]  # type: ignore[method-assign]

    async def noop_cb(_id: str, _state: dict) -> None:
        return None

    adapter = CyncLightAdapter(
        device_id="cync-bulb-1",
        name="Foco Cuarto",
        secrets_dir=tmp_path,
        on_state_change=noop_cb,
        hub=hub,
    )
    adapter.selected_target_id = "home1-1"

    # Before live TCP packet arrives, uninitialized False/0 must not overwrite state
    fake_bulb.is_on = False
    fake_bulb.brightness = 0
    adapter.sync_from_target_device()
    assert adapter.is_on is True
    assert adapter.brightness == 80

    # Once live TCP status arrives in RGB mode (color_temp=0, rgb=(249,115,22) -> #f97316)
    hub.has_live_state = True
    fake_bulb.is_on = True
    fake_bulb.brightness = 100
    fake_bulb.color_temp = 0
    fake_bulb.rgb = (249, 115, 22)
    adapter.sync_from_target_device()
    assert adapter.is_on is True
    assert adapter.brightness == 100
    assert adapter.color_mode == "rgb"
    assert adapter.color_hex == "#f97316"

    # When switched to White CCT mode (1..100), color_temp takes precedence over stale RGB bytes
    fake_bulb.color_temp = 80
    adapter.sync_from_target_device()
    assert adapter.color_mode == "white"
    assert adapter.color_temp == 80
    assert adapter.color_hex != "#f97316"

