import React, { useState } from "react";
import { scoreFor } from "../../core/stateMachine.js";

export function LiveRadar({ event, updateEvent, adminRole = "super", notify, onSelectForVerification }) {
  const [filter, setFilter] = useState("all");
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  const teams = event.teams || [];
  const missions = event.missions || [];
  const verifiedFinishes = event.verifiedFinishes || {};
  const penalties = event.penalties || {};
  const deviceBindings = event.deviceBindings || {};
  const isIdle = (event.gameClock?.status || "idle") === "idle";

  const teamList = teams.map((t) => {
    const total = missions.length;
    const done = (t.completed || []).length;
    const isFinished = (total > 0 && done >= total) || !!verifiedFinishes[t.id];
    const score = scoreFor(t, missions, penalties);
    const verification = verifiedFinishes[t.id] || null;
    const isReady = Boolean(t.readyAt);
    const isBound = Boolean(deviceBindings[t.id]);

    return {
      team: t,
      done,
      total,
      score,
      isFinished,
      verification,
      isReady,
      isBound,
      percent: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
    };
  });

  const filtered = teamList.filter((item) => {
    if (filter === "not_ready") return !item.isReady;
    if (filter === "active") return !item.isFinished && item.done > 0;
    if (filter === "finished") return item.isFinished;
    return true;
  });

  const finishedCount = teamList.filter((t) => t.isFinished).length;
  const racingCount = teamList.filter((t) => !t.isFinished && t.done > 0).length;
  const readyCount = teamList.filter((t) => t.isReady).length;
  const notReadyCount = teamList.length - readyCount;

  const handleResetProgress = async (e) => {
    e.preventDefault();
    if (resetConfirmText.trim().toUpperCase() !== "RESET" || isResetting) return;
    setIsResetting(true);
    try {
      const res = await fetch("/api/admin.php?action=reset-progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: event.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body?.ok) {
        if (body.event) {
          updateEvent?.(() => body.event);
        } else {
          updateEvent?.((prev) => ({
            ...prev,
            teams: (prev.teams || []).map((t) => ({ ...t, completed: [], readyAt: null, riddleOverrides: {} })),
            verifiedFinishes: {},
            penalties: {},
            deviceBindings: {},
            gameClock: { ...(prev.gameClock || {}), status: "idle", startedAt: null, pausedAt: null, pauseElapsedSeconds: 0 },
          }));
        }
        notify?.("Test run progress reset! Ready for a fresh start.");
        setShowResetModal(false);
        setResetConfirmText("");
      } else {
        notify?.(body?.error || "Could not reset progress.");
      }
    } catch {
      notify?.("Network error while resetting progress.");
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="radar-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">REAL-TIME MONITOR · AUTO-REFRESHES EVERY 5S</span>
          <h1>Live Team Radar</h1>
          <p>Watch readiness and mission progress across all {missions.length} configured missions.</p>
        </div>
        <div className="radar-stat-pills">
          <span className="stat-pill"><b>{teams.length}</b> Teams</span>
          <span className="stat-pill text-green"><b>{readyCount}/{teams.length}</b> Ready</span>
          <span className="stat-pill text-orange"><b>{racingCount}</b> Racing</span>
          <span className="stat-pill text-green"><b>{finishedCount}</b> Finished</span>
        </div>
      </div>

      <div className="radar-filter-bar" style={{ justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button className={`filter-btn ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>
            All Teams ({teams.length})
          </button>
          <button className={`filter-btn ${filter === "not_ready" ? "active" : ""}`} onClick={() => setFilter("not_ready")}>
            Not Ready ({notReadyCount})
          </button>
          <button className={`filter-btn ${filter === "active" ? "active" : ""}`} onClick={() => setFilter("active")}>
            Racing ({racingCount})
          </button>
          <button className={`filter-btn ${filter === "finished" ? "active" : ""}`} onClick={() => setFilter("finished")}>
            Finished 🏆 ({finishedCount})
          </button>
        </div>
        {adminRole === "super" && teams.length > 0 && (
          <button
            type="button"
            className="outline-btn btn-small"
            style={{ borderColor: "#fca5a5", color: "#b91c1c", background: "#fef2f2" }}
            onClick={() => {
              setResetConfirmText("");
              setShowResetModal(true);
            }}
          >
            🔄 Reset Game Progress
          </button>
        )}
      </div>

      {teams.length === 0 ? (
        <div className="card empty-state-card">
          <span>👥</span>
          <p>No teams registered in this event yet. Head to Participants & Teams to import a CSV and generate teams.</p>
        </div>
      ) : (
        <div className="radar-grid">
          {filtered.map(({ team, done, total, score, isFinished, verification, isReady, isBound, percent }) => (
            <div className={`card radar-team-card ${isFinished ? "team-finished" : ""}`} key={team.id}>
              <div className="radar-team-top">
                <div className="team-badge">
                  <span className="avatar-chip">{team.name[0]}</span>
                  <div>
                    <strong>{team.name}</strong>
                    <small>{team.id} · {(team.members || []).length} Members</small>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  {(isIdle || done === 0) && (
                    <span
                      className="status-badge"
                      style={{
                        background: isReady ? "#ecfdf5" : isBound ? "#fffbeb" : "#fef2f2",
                        color: isReady ? "#047857" : isBound ? "#b45309" : "#b91c1c",
                      }}
                    >
                      {isReady ? "✓ Ready" : isBound ? "⏳ Not Ready" : "⚪ Not Logged In"}
                    </span>
                  )}
                  <div className="score-badge">
                    <b>{score} {score === 1 ? "PT" : "PTS"}</b>
                  </div>
                </div>
              </div>

              <div className="radar-mission-track">
                {missions.map((m, idx) => {
                  const isCleared = (team.completed || []).includes(m.id);
                  const isCurrent = !isCleared && done === idx;
                  return (
                    <div
                      key={m.id}
                      className={`mission-step ${isCleared ? "cleared" : isCurrent ? "active" : "locked"}`}
                      title={`${m.name}: ${isCleared ? "Cleared" : isCurrent ? "Currently Active" : "Locked"}`}
                    >
                      <span>{isCleared ? "✓" : idx + 1}</span>
                      <small>M{idx + 1}</small>
                    </div>
                  );
                })}
              </div>

              <div className="radar-card-footer">
                <div className="progress-mini">
                  <span style={{ width: `${percent}%` }}></span>
                </div>
                <div className="footer-meta">
                  <small>{done} / {total} Missions</small>
                  {isFinished ? (
                    <span className="status-badge success">
                      {verification ? `Verified (${verification.secretWord})` : "Finished"}
                    </span>
                  ) : (
                    <button
                      className="text-button"
                      onClick={() => onSelectForVerification(team.id)}
                    >
                      Verify Finish →
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showResetModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="card-heading">
              <div>
                <span className="eyebrow" style={{ color: "#b91c1c" }}>TEST RUN CLEANUP</span>
                <h2>Reset Game Progress?</h2>
              </div>
              <button className="close-btn" onClick={() => setShowResetModal(false)}>✕</button>
            </div>
            <div className="warning-box" style={{ background: "#fef2f2", borderColor: "#fecaca", color: "#991b1b" }}>
              <b>What gets reset vs. kept:</b>
              <p>
                Wipes all team mission completions, scores, ready-checks, device locks, penalties, finish verifications, and resets the clock to Standby.
              </p>
              <small style={{ color: "#047857", fontWeight: 700 }}>
                ✓ Keeps all Teams, Passwords, Missions, Riddles, Allocations, and printed QR codes!
              </small>
            </div>
            <form onSubmit={handleResetProgress}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 700, marginBottom: "6px" }}>
                Type <code>RESET</code> to confirm:
              </label>
              <input
                className="token-input"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Type RESET"
                autoFocus
              />
              <div className="token-line modal-actions">
                <button
                  type="submit"
                  className="primary-btn"
                  style={{ background: "#dc2626", boxShadow: "none" }}
                  disabled={resetConfirmText.trim().toUpperCase() !== "RESET" || isResetting}
                >
                  {isResetting ? "Resetting..." : "Reset Progress Now"}
                </button>
                <button
                  type="button"
                  className="outline-btn"
                  onClick={() => setShowResetModal(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
