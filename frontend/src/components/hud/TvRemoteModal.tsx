import React, { useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Home,
  Link2,
  Play,
  Power,
  Tv,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { TvDeviceState } from "../../types";
import { useHouseStore } from "../../store/useHouseStore";
import { authFetch } from "../../utils/apiClient";

const TV_APPS = [
  { id: "netflix", label: "Netflix", color: "#e50914" },
  { id: "youtube", label: "YouTube", color: "#dc2626" },
  { id: "disney", label: "Disney+", color: "#2563eb" },
  { id: "prime", label: "Prime Video", color: "#0891b2" },
  { id: "spotify", label: "Spotify", color: "#059669" },
];

export const TvRemoteModal: React.FC<{ device: TvDeviceState }> = ({
  device,
}) => {
  const sendDeviceCommand = useHouseStore((s) => s.sendDeviceCommand);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const fetchInitialData = useHouseStore((s) => s.fetchInitialData);
  const cloudMode = useHouseStore((s) => s.cloudMode);

  const [showPairing, setShowPairing] = useState(false);
  const [hostIp, setHostIp] = useState(device.host || "");
  const [pinCode, setPinCode] = useState("");
  const [pairLoading, setPairLoading] = useState(false);
  const [pairError, setPairError] = useState("");

  const handleStartPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairLoading(true);
    setPairError("");
    try {
      const res = await authFetch(`/api/devices/${device.id}/tcl/pair/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host: hostIp }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Error de red" }));
        throw new Error(err.detail || "No se pudo conectar a la TV TCL");
      }
      await fetchInitialData();
    } catch (err) {
      setPairError((err as Error).message);
    } finally {
      setPairLoading(false);
    }
  };

  const handleFinishPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairLoading(true);
    setPairError("");
    try {
      const res = await authFetch(`/api/devices/${device.id}/tcl/pair/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinCode }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "PIN inválido" }));
        throw new Error(err.detail || "PIN rechazado por la TV");
      }
      setPinCode("");
      await fetchInitialData();
    } catch (err) {
      setPairError((err as Error).message);
    } finally {
      setPairLoading(false);
    }
  };

  return (
    <div className="device-modal">
      <div className="modal-header">
        <div className="modal-title-group">
          <Tv size={20} className="accent-cyan" />
          <div>
            <h3>{device.name}</h3>
            <span
              className={`badge-status ${
                device.paired && device.online ? "real" : "sim"
              }`}
            >
              {device.paired && device.online
                ? `Google TV (${device.host})`
                : "Modo Simulación 3D"}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="icon-close"
          onClick={() => setActiveDeviceModalId(null)}
        >
          <X size={18} />
        </button>
      </div>

      {/* Top Power & Now Playing */}
      {cloudMode && (
        <p className="hint-text" style={{ background: "rgba(245,158,11,0.12)", padding: "8px", borderRadius: "8px", color: "#fcd34d" }}>
          Modo Nube activo: el control de TV TCL solo funciona cuando corres el servidor dentro del Wi-Fi de tu casa.
        </p>
      )}
      <div className="tv-top-bar">
        <button
          type="button"
          className={`big-power-btn ${device.is_on ? "on" : ""}`}
          onClick={() => void sendDeviceCommand(device.id, "power")}
        >
          <Power size={20} />
          <span>{device.is_on ? "Encendida" : "Apagada"}</span>
        </button>

        <div className="tv-now-playing">
          <span className="hint-text">App activa</span>
          <strong>{device.is_on ? device.current_app : "En espera"}</strong>
        </div>
      </div>

      {/* D-Pad Remote */}
      <div className="remote-layout">
        <div className="dpad-grid">
          <div />
          <button
            type="button"
            className="dpad-btn"
            onClick={() => void sendDeviceCommand(device.id, "up")}
          >
            <ChevronUp size={20} />
          </button>
          <div />

          <button
            type="button"
            className="dpad-btn"
            onClick={() => void sendDeviceCommand(device.id, "left")}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="dpad-btn ok"
            onClick={() => void sendDeviceCommand(device.id, "select")}
          >
            OK
          </button>
          <button
            type="button"
            className="dpad-btn"
            onClick={() => void sendDeviceCommand(device.id, "right")}
          >
            <ChevronRight size={20} />
          </button>

          <div />
          <button
            type="button"
            className="dpad-btn"
            onClick={() => void sendDeviceCommand(device.id, "down")}
          >
            <ChevronDown size={20} />
          </button>
          <div />
        </div>

        <div className="remote-side-controls">
          <div className="nav-row">
            <button
              type="button"
              className="remote-action-btn"
              title="Atrás"
              onClick={() => void sendDeviceCommand(device.id, "back")}
            >
              <ArrowLeft size={17} /> Atrás
            </button>
            <button
              type="button"
              className="remote-action-btn"
              title="Inicio Google TV"
              onClick={() => void sendDeviceCommand(device.id, "home")}
            >
              <Home size={17} /> Home
            </button>
          </div>

          <div className="vol-row">
            <button
              type="button"
              className="remote-action-btn"
              onClick={() => void sendDeviceCommand(device.id, "volume_down")}
            >
              Vol −
            </button>
            <button
              type="button"
              className={`remote-action-btn ${device.muted ? "active-red" : ""}`}
              onClick={() => void sendDeviceCommand(device.id, "mute")}
            >
              {device.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <button
              type="button"
              className="remote-action-btn"
              onClick={() => void sendDeviceCommand(device.id, "volume_up")}
            >
              Vol +
            </button>
          </div>

          <button
            type="button"
            className="remote-action-btn full-width"
            onClick={() => void sendDeviceCommand(device.id, "play_pause")}
          >
            <Play size={15} /> Play / Pausa
          </button>
        </div>
      </div>

      {/* Quick Apps */}
      <div className="modal-block">
        <span className="block-label">Abrir App en la TV</span>
        <div className="apps-grid">
          {TV_APPS.map((app) => (
            <button
              key={app.id}
              type="button"
              className="app-chip"
              style={{ borderColor: app.color }}
              onClick={() =>
                void sendDeviceCommand(device.id, "launch_app", { app: app.id })
              }
            >
              <span
                className="swatch-dot"
                style={{ backgroundColor: app.color }}
              />
              {app.label}
            </button>
          ))}
        </div>
      </div>

      {/* Local PIN Pairing Section */}
      <div className="pairing-accordion">
        <button
          type="button"
          className="btn-secondary full-width"
          onClick={() => setShowPairing((v) => !v)}
        >
          <Link2 size={15} />{" "}
          {device.paired
            ? `Cambiar vinculación Wi-Fi (${device.host})`
            : "Vincular con mi TV TCL por Wi-Fi (PIN)"}
        </button>

        {(showPairing || device.awaiting_pin) && (
          <div className="pairing-body">
            <p className="hint-text">
              {device.status_message}
              <br />
              <em>
                Tip: Busca la IP en tu TV TCL en Configuración → Red e Internet →
                tu red Wi-Fi (ej. 192.168.1.75).
              </em>
            </p>

            {!device.awaiting_pin ? (
              <form onSubmit={handleStartPair} className="stack-form">
                <input
                  type="text"
                  required
                  placeholder="IP de tu TV TCL (ej. 192.168.1.75)"
                  value={hostIp}
                  onChange={(e) => setHostIp(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={pairLoading}
                >
                  {pairLoading
                    ? "Buscando TV..."
                    : "Mostrar PIN de 6 dígitos en mi TV"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleFinishPair} className="stack-form">
                <input
                  type="text"
                  required
                  placeholder="Código PIN de 6 caracteres en pantalla"
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={pairLoading}
                >
                  {pairLoading ? "Confirmando..." : "Confirmar PIN"}
                </button>
              </form>
            )}

            {pairError && <p className="error-text">{pairError}</p>}
          </div>
        )}
      </div>
    </div>
  );
};
