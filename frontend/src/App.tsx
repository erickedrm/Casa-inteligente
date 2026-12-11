import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  Columns2,
  Eye,
  Hammer,
  Home,
  Layers,
  Lightbulb,
  LogOut,
  Moon,
  Speaker,
  Sun,
  Tv,
  Wifi,
} from "lucide-react";
import { HouseCanvas } from "./components/scene/HouseCanvas";
import { LoginScreen } from "./components/auth/LoginScreen";
import { useHouseStore } from "./store/useHouseStore";

const Blueprint2DCanvas = lazy(() =>
  import("./components/blueprint/Blueprint2DCanvas").then((m) => ({
    default: m.Blueprint2DCanvas,
  }))
);
const BuilderToolbar = lazy(() =>
  import("./components/hud/BuilderToolbar").then((m) => ({
    default: m.BuilderToolbar,
  }))
);
const LightControlModal = lazy(() =>
  import("./components/hud/LightControlModal").then((m) => ({
    default: m.LightControlModal,
  }))
);
const TvRemoteModal = lazy(() =>
  import("./components/hud/TvRemoteModal").then((m) => ({
    default: m.TvRemoteModal,
  }))
);
const AlexaControlModal = lazy(() =>
  import("./components/hud/AlexaControlModal").then((m) => ({
    default: m.AlexaControlModal,
  }))
);

export const App: React.FC = () => {
  const authUser = useHouseStore((s) => s.authUser);
  const authChecked = useHouseStore((s) => s.authChecked);
  const cloudMode = useHouseStore((s) => s.cloudMode);
  const checkAuthStatus = useHouseStore((s) => s.checkAuthStatus);
  const logout = useHouseStore((s) => s.logout);

  const layout = useHouseStore((s) => s.layout);
  const devices = useHouseStore((s) => s.devices);
  const wsConnected = useHouseStore((s) => s.wsConnected);
  const mode = useHouseStore((s) => s.mode);
  const setMode = useHouseStore((s) => s.setMode);
  const editorViewMode = useHouseStore((s) => s.editorViewMode);
  const setEditorViewMode = useHouseStore((s) => s.setEditorViewMode);
  const ambientNightMode = useHouseStore((s) => s.ambientNightMode);
  const setAmbientNightMode = useHouseStore((s) => s.setAmbientNightMode);
  const cutawayWalls = useHouseStore((s) => s.cutawayWalls);
  const setCutawayWalls = useHouseStore((s) => s.setCutawayWalls);
  const showAllFloors3D = useHouseStore((s) => s.showAllFloors3D);
  const setShowAllFloors3D = useHouseStore((s) => s.setShowAllFloors3D);
  const activeFloorId = useHouseStore((s) => s.activeFloorId);
  const setActiveFloorId = useHouseStore((s) => s.setActiveFloorId);
  const activeDeviceModalId = useHouseStore((s) => s.activeDeviceModalId);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const fetchInitialData = useHouseStore((s) => s.fetchInitialData);
  const connectWebSocket = useHouseStore((s) => s.connectWebSocket);

  const [lanIp, setLanIp] = useState<string>("");
  const [isMobile, setIsMobile] = useState<boolean>(
    () => window.matchMedia("(max-width: 760px)").matches
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // On phones, 2D+3D side by side is too cramped: show one pane at a time
  useEffect(() => {
    if (isMobile && mode === "build" && editorViewMode === "split") {
      setEditorViewMode("2d");
    }
  }, [isMobile, mode, editorViewMode, setEditorViewMode]);

  useEffect(() => {
    void checkAuthStatus();
    const onUnauthorized = () => logout();
    window.addEventListener("casa3d:unauthorized", onUnauthorized);
    return () => window.removeEventListener("casa3d:unauthorized", onUnauthorized);
  }, [checkAuthStatus, logout]);

  useEffect(() => {
    if (!authUser) return;
    void fetchInitialData();
    const disconnect = connectWebSocket();
    fetch("/api/info")
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info?.lan_ip) setLanIp(info.lan_ip);
      })
      .catch(() => undefined);
    return disconnect;
  }, [authUser, fetchInitialData, connectWebSocket]);

  if (!authChecked) {
    return (
      <div className="login-backdrop">
        <p className="hint-text">Cargando Mi Casa 3D...</p>
      </div>
    );
  }

  if (!authUser) {
    return <LoginScreen />;
  }

  const activeDevice = activeDeviceModalId
    ? devices[activeDeviceModalId]
    : null;

  const show2D = mode === "build" && (editorViewMode === "split" || editorViewMode === "2d");
  const show3D = mode === "control" || editorViewMode === "split" || editorViewMode === "3d";

  return (
    <div className={`app-shell ${mode === "build" ? "is-build" : ""}`}>
      <header className="top-header">
        <div className="brand-block">
          <Home size={20} className="accent-cyan" />
          <div>
            <h1>{layout?.houseName || "Mi Casa 3D"}</h1>
            <span className="status-sub">
              <Wifi
                size={12}
                className={wsConnected ? "online-dot" : "offline-dot"}
              />
              <span className="status-text">
                {wsConnected ? "Sincronizado en vivo" : "Reconectando..."}
                {!cloudMode && lanIp && !isMobile &&
                  ` · Celular Wi-Fi: http://${lanIp}:${
                    window.location.port || "8000"
                  }`}
                {` · @${authUser.username}`}
              </span>
            </span>
          </div>
        </div>

        {/* Floor Switcher (Planta 1, Planta 2, ...) */}
        {layout && layout.floors.length > 1 && (
          <div className="top-room-tabs">
            {layout.floors
              .slice()
              .sort((a, b) => a.levelIndex - b.levelIndex)
              .map((fl) => (
                <button
                  key={fl.id}
                  type="button"
                  className={`chip ${fl.id === activeFloorId ? "active" : ""}`}
                  onClick={() => setActiveFloorId(fl.id)}
                >
                  {fl.name}
                </button>
              ))}
            <button
              type="button"
              className="btn-ghost"
              title="Ver todos los pisos apilados o solo el piso seleccionado"
              onClick={() => setShowAllFloors3D(!showAllFloors3D)}
            >
              <Layers size={14} />
              <span>{showAllFloors3D ? "Casa Completa" : "Solo Piso"}</span>
            </button>
          </div>
        )}

        {/* 2D / Split / 3D Switcher while in Build Mode */}
        {mode === "build" && (
          <div className="view-mode-segmented">
            <button
              type="button"
              className={editorViewMode === "2d" ? "active" : ""}
              onClick={() => setEditorViewMode("2d")}
            >
              📐 Plano 2D
            </button>
            <button
              type="button"
              className={editorViewMode === "split" ? "active" : ""}
              onClick={() => setEditorViewMode("split")}
              style={isMobile ? { display: "none" } : undefined}
            >
              <Columns2 size={14} /> Dividido 2D+3D
            </button>
            <button
              type="button"
              className={editorViewMode === "3d" ? "active" : ""}
              onClick={() => setEditorViewMode("3d")}
            >
              🏠 Solo 3D
            </button>
          </div>
        )}

        <div className="header-actions">
          <button
            type="button"
            className="btn-ghost"
            title="Alternar corte automático de paredes"
            onClick={() => setCutawayWalls(!cutawayWalls)}
          >
            <Eye size={16} />
            <span>{cutawayWalls ? "Paredes Auto" : "Paredes Altas"}</span>
          </button>

          <button
            type="button"
            className="btn-ghost"
            title="Alternar ambiente Noche / Día"
            onClick={() => setAmbientNightMode(!ambientNightMode)}
          >
            {ambientNightMode ? <Moon size={16} /> : <Sun size={16} />}
            <span>{ambientNightMode ? "Noche" : "Día"}</span>
          </button>

          <button
            type="button"
            className={`mode-toggle-btn ${mode === "build" ? "active" : ""}`}
            onClick={() => setMode(mode === "control" ? "build" : "control")}
          >
            <Hammer size={16} />
            <span>
              {mode === "control" ? "Editar Casa" : "Guardar y Salir"}
            </span>
          </button>

          <button
            type="button"
            className="btn-ghost"
            title="Cerrar sesión"
            onClick={logout}
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <div className="workspace-area">
        {show2D && (
          <Suspense fallback={null}>
            <Blueprint2DCanvas />
          </Suspense>
        )}
        {show3D && <HouseCanvas />}
        {mode === "build" && (
          <Suspense fallback={null}>
            <BuilderToolbar />
          </Suspense>
        )}

        {mode === "control" && (
          <div className="bottom-dock">
            {Object.values(devices)
              .filter((dev) => !(dev.kind === "light" && dev.decorative))
              .map((dev) => {
              const isOn =
                dev.kind === "light"
                  ? dev.is_on
                  : dev.kind === "tv"
                  ? dev.is_on
                  : dev.is_speaking;
              return (
                <button
                  key={dev.id}
                  type="button"
                  className={`dock-card ${isOn ? "active" : ""}`}
                  onClick={() => setActiveDeviceModalId(dev.id)}
                >
                  {dev.kind === "light" ? (
                    <Lightbulb
                      size={18}
                      style={{
                        color: dev.is_on ? dev.color_hex : "#94a3b8",
                      }}
                    />
                  ) : dev.kind === "tv" ? (
                    <Tv size={18} />
                  ) : (
                    <Speaker size={18} />
                  )}
                  <div className="dock-card-text">
                    <strong>{dev.name}</strong>
                    <span>
                      {dev.kind === "light"
                        ? dev.is_on
                          ? `Encendido · ${dev.brightness}%`
                          : "Apagado"
                        : dev.kind === "tv"
                        ? dev.is_on
                          ? dev.current_app
                          : "Apagada"
                        : "Escenas y Voz"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {mode === "control" && activeDevice && (
          <div className="modal-overlay-panel">
            <Suspense fallback={null}>
              {activeDevice.kind === "light" && (
                <LightControlModal device={activeDevice} />
              )}
              {activeDevice.kind === "tv" && (
                <TvRemoteModal device={activeDevice} />
              )}
              {activeDevice.kind === "speaker" && (
                <AlexaControlModal device={activeDevice} />
              )}
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
};
