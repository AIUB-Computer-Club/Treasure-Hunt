import React, { useEffect, useState } from "react";

export function AdminHeader({
  event,
  updateEvent,
  adminRole,
  realAdminRole = "super",
  setAdminRole,
  notify,
}) {
  const [now, setNow] = useState(Date.now());
  const gameClock = event.gameClock || { status: "idle", durationMinutes: 60 };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const durationMinutes = Math.max(1, Number(gameClock.durationMinutes) || 60);
  const totalSeconds = durationMinutes * 60;
  let elapsedSeconds = 0;

  if (gameClock.status === "running" && gameClock.startedAt) {
    elapsedSeconds = Math.floor((now - gameClock.startedAt) / 1000) - (gameClock.pauseElapsedSeconds || 0);
  } else if (gameClock.status === "paused" && gameClock.pausedAt) {
    elapsedSeconds = Math.floor((gameClock.pausedAt - gameClock.startedAt) / 1000) - (gameClock.pauseElapsedSeconds || 0);
  } else if (gameClock.status === "finished") {
    elapsedSeconds = totalSeconds;
  }

  const remainingSeconds = Math.max(0, totalSeconds - Math.max(0, elapsedSeconds));
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const timeDisplay = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  const setClock = (updater) => {
    updateEvent((prev) => ({
      ...prev,
      gameClock: updater(prev.gameClock || { status: "idle", durationMinutes: 60 }),
    }));
  };

  const teams = event.teams || [];
  const readyCount = teams.filter((t) => Boolean(t.readyAt)).length;
  const notReadyTeams = teams.filter((t) => !t.readyAt);

  const startHunt = () => {
    if (notReadyTeams.length > 0) {
      const preview = notReadyTeams
        .slice(0, 6)
        .map((t) => `${t.id} (${t.name})`)
        .join(", ");
      const extra = notReadyTeams.length > 6 ? ` and ${notReadyTeams.length - 6} more` : "";
      const ok = window.confirm(
        `${notReadyTeams.length} of ${teams.length} teams are NOT ready yet:\n${preview}${extra}\n\nStart the hunt anyway?`
      );
      if (!ok) return;
    }
    setClock((prev) => ({
      ...prev,
      status: "running",
      startedAt: Date.now(),
      pauseElapsedSeconds: 0,
    }));
    notify(`🚀 HUNT OFFICIALLY STARTED! ${durationMinutes}-minute countdown active.`);
  };

  const pauseHunt = () => {
    setClock((prev) => ({
      ...prev,
      status: "paused",
      pausedAt: Date.now(),
    }));
    notify("⏸️ Game paused. Clocks frozen across all devices.");
  };

  const resumeHunt = () => {
    const additionalPause = gameClock.pausedAt ? Math.floor((Date.now() - gameClock.pausedAt) / 1000) : 0;
    setClock((prev) => ({
      ...prev,
      status: "running",
      pausedAt: null,
      pauseElapsedSeconds: (prev.pauseElapsedSeconds || 0) + additionalPause,
    }));
    notify("▶️ Game resumed.");
  };

  const resetClock = () => {
    if (!window.confirm("Reset the master game clock?")) return;
    setClock((prev) => ({
      ...prev,
      status: "idle",
      startedAt: null,
      pausedAt: null,
      pauseElapsedSeconds: 0,
    }));
    notify("Game clock reset to standby.");
  };

  const handleDurationChange = (val) => {
    const clamped = Math.max(1, Math.min(240, Number(val) || 1));
    setClock((prev) => ({ ...prev, durationMinutes: clamped }));
  };

  return (
    <div className="admin-banner-card">
      <div className="admin-banner-left">
        {realAdminRole === "super" ? (
          <div className="role-selector-pill">
            <button
              className={`role-btn ${adminRole === "super" ? "active" : ""}`}
              onClick={() => setAdminRole("super")}
            >
              ⚡ Super Admin
            </button>
            <button
              className={`role-btn ${adminRole === "operator" ? "active" : ""}`}
              onClick={() => setAdminRole("operator")}
            >
              📋 Desk Operator
            </button>
          </div>
        ) : (
          <span className="status-badge" style={{ background: "#241a12", color: "#fdc713", padding: "8px 12px" }}>
            📋 Desk Operator
          </span>
        )}
        <div className="admin-status-text">
          <strong>Treasure Hunt Dashboard</strong>
          <span>
            Editing: <b>{event.title}</b> ({event.status === "active" ? "🟢 LIVE" : event.status.toUpperCase()})
            {gameClock.status === "idle" && teams.length > 0 && (
              <> · Ready: <b style={{ color: notReadyTeams.length === 0 ? "#10b981" : "#fdc713" }}>{readyCount}/{teams.length}</b></>
            )}
          </span>
        </div>
      </div>

      <div className="admin-banner-center">
        <div className={`clock-pill status-${gameClock.status}`}>
          <span className="clock-icon">⏱</span>
          <div className="clock-readout">
            <span className="clock-digits">{timeDisplay}</span>
            <small>
              {gameClock.status === "idle" && "STANDBY (READY)"}
              {gameClock.status === "running" && "LIVE RACE TIME"}
              {gameClock.status === "paused" && "PAUSED FOR SAFETY"}
              {gameClock.status === "finished" && "TIME EXPIRED"}
            </small>
          </div>
        </div>
      </div>

      <div className="admin-banner-right">
        {adminRole === "super" && (
          <div className="clock-actions">
            <div className="quick-config-group" title="Adjust game duration anytime">
              <label className="quick-config-item">
                <span>MINS</span>
                <input
                  type="number"
                  min="1"
                  max="240"
                  value={durationMinutes}
                  onChange={(e) => handleDurationChange(e.target.value)}
                />
              </label>
            </div>
            {gameClock.status === "idle" && (
              <button className="primary-btn pulse-glow" onClick={startHunt}>
                ▶ Start Hunt
              </button>
            )}
            {gameClock.status === "running" && (
              <button className="outline-btn warning-border" onClick={pauseHunt}>
                ⏸ Pause
              </button>
            )}
            {gameClock.status === "paused" && (
              <button className="primary-btn" onClick={resumeHunt}>
                ▶ Resume
              </button>
            )}
            {gameClock.status !== "idle" && (
              <button className="text-button" onClick={resetClock}>
                Reset
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
