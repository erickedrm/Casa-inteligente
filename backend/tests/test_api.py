from __future__ import annotations

import json
from pathlib import Path
from fastapi.testclient import TestClient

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
        # Unauthenticated requests must be rejected
        assert client.get("/api/house").status_code == 401
        assert client.get("/api/devices").status_code == 401

        # First registered user ("erick") inherits the local v1 house migrated to v2
        reg_a = client.post("/api/auth/register", json={"username": "erick", "password": "secret123"})
        assert reg_a.status_code == 200
        headers_a = {"Authorization": f"Bearer {reg_a.json()['token']}"}

        house_a = client.get("/api/house", headers=headers_a).json()
        assert house_a["version"] == 2
        assert house_a["houseName"] == "Casa Heredada"
        assert any(o["kind"] == "archway" for o in house_a["floors"][0]["openings"])

        # Second registered user ("ana") gets a fresh isolated starter house
        reg_b = client.post("/api/auth/register", json={"username": "ana", "password": "secret456"})
        assert reg_b.status_code == 200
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


def test_websocket_sync_and_glb_upload(tmp_path: Path) -> None:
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
