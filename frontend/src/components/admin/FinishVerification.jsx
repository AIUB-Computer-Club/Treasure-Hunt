import React, { useState, useEffect } from "react";
import { Html5QrcodeScanner } from "html5-qrcode";
import { verifyVictoryProof } from "../../core/crypto.js";

export function FinishVerification({
  event,
  updateEvent,
  notify,
  preselectedTeamId = "",
}) {
  const teams = event.teams || [];
  const missions = event.missions || [];
  const verifiedFinishes = event.verifiedFinishes || {};

  const [selectedTeamId, setSelectedTeamId] = useState(preselectedTeamId || teams[0]?.id || "");
  const [hasPhysicalItem, setHasPhysicalItem] = useState(true);
  const [scanningQr, setScanningQr] = useState(false);

  useEffect(() => {
    if (preselectedTeamId) setSelectedTeamId(preselectedTeamId);
    else if (!teams.some((t) => t.id === selectedTeamId) && teams[0]) setSelectedTeamId(teams[0].id);
  }, [preselectedTeamId, teams]);

  useEffect(() => {
    if (!scanningQr) return;
    const scanner = new Html5QrcodeScanner("desk-victory-qr", { fps: 10, qrbox: { width: 220, height: 220 } }, false);
    scanner.render(
      (decoded) => {
        const res = verifyVictoryProof(decoded, teams);
        setScanningQr(false);
        scanner.clear().catch(() => {});
        if (!res.ok) {
          notify(res.message);
          return;
        }
        setSelectedTeamId(res.teamId);
        recordFinish(
          res.teamId,
          res.teamName,
          hasPhysicalItem ? "ITEM_VERIFIED" : "QR_VERIFIED",
          res.finishedAt
        );
      },
      () => {}
    );
    return () => {
      scanner.clear().catch(() => {});
    };
  }, [scanningQr, teams, hasPhysicalItem]);

  const currentTeam = teams.find((t) => t.id === selectedTeamId);
  const currentVerification = verifiedFinishes[selectedTeamId];

  const recordFinish = async (teamId, teamName, proofTag, verifiedAt = Date.now()) => {
    const finishRecord = {
      teamId,
      teamName,
      secretWord: proofTag,
      isCorrect: true,
      verifiedAt,
    };

    try {
      await fetch("/api/admin.php?action=verify-finish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          teamId,
          secretWord: proofTag,
          isCorrect: true,
          verifiedAt,
        }),
      });
    } catch {}

    updateEvent((prev) => ({
      ...prev,
      verifiedFinishes: {
        ...(prev.verifiedFinishes || {}),
        [teamId]: finishRecord,
      },
    }));

    notify(`🏆 OFFICIAL FINISH RECORDED! ${teamName} (${proofTag === "ITEM_VERIFIED" ? "Item + QR Verified" : "QR Verified"}).`);
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!currentTeam) return;
    const proofTag = hasPhysicalItem ? "ITEM_VERIFIED" : "QR_VERIFIED";
    await recordFinish(currentTeam.id, currentTeam.name, proofTag);
  };

  const handleResetFinish = (teamId) => {
    if (!window.confirm("Remove this team's verified finish record?")) return;
    updateEvent((prev) => {
      const copy = { ...(prev.verifiedFinishes || {}) };
      delete copy[teamId];
      return { ...prev, verifiedFinishes: copy };
    });
    notify("Verification record cleared.");
  };

  const verifiedList = Object.values(verifiedFinishes).sort((a, b) => a.verifiedAt - b.verifiedAt);

  return (
    <div className="verify-desk-container">
      <div className="page-intro">
        <div>
          <span className="eyebrow">FINAL VERIFICATION GATE</span>
          <h1>Finish Desk Verifier</h1>
          <p>Scan the arriving team's Victory QR and confirm whether they brought the physical treasure item.</p>
        </div>
        <span className="stage-chip">{verifiedList.length} TEAMS FINISHED</span>
      </div>

      <div className="dashboard-grid">
        <section className="card verify-active-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">FINISH CHECK-IN</span>
              <h2>Verify Arriving Team</h2>
            </div>
            <button
              type="button"
              className="outline-btn btn-small"
              onClick={() => setScanningQr((v) => !v)}
            >
              {scanningQr ? "Close Scanner" : "📷 Scan Victory QR"}
            </button>
          </div>

          {scanningQr && (
            <div style={{ margin: "12px 0", padding: "10px", background: "#f8fafc", borderRadius: "10px" }}>
              <div id="desk-victory-qr" />
            </div>
          )}

          <form onSubmit={handleVerify}>
            <label>Select Team Arrived at Desk</label>
            <select
              value={selectedTeamId}
              onChange={(e) => setSelectedTeamId(e.target.value)}
              className="verify-team-select"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.id}) — {(t.completed || []).length}/{missions.length} Cleared
                  {verifiedFinishes[t.id] ? " (Already Verified)" : ""}
                </option>
              ))}
            </select>

            {currentTeam && (
              <div className="team-glance-box">
                <div className="glance-row">
                  <span>Missions Cleared:</span>
                  <b>{(currentTeam.completed || []).length} / {missions.length}</b>
                </div>
                {currentVerification && (
                  <div className="glance-alert success">
                    ✓ Verified at {new Date(currentVerification.verifiedAt).toLocaleTimeString()} ({currentVerification.secretWord === "ITEM_VERIFIED" ? "🏆 Item + QR Verified" : "✓ QR Verified"})
                  </div>
                )}
              </div>
            )}

            <label style={{ display: "flex", alignItems: "center", gap: "8px", margin: "12px 0 16px", cursor: "pointer", fontSize: "12px" }}>
              <input
                type="checkbox"
                checked={hasPhysicalItem}
                onChange={(e) => setHasPhysicalItem(e.target.checked)}
                style={{ width: "auto", margin: 0 }}
              />
              <b>Brought Physical Treasure Item</b>
            </label>

            <button className="primary-btn full-btn" type="submit" disabled={!currentTeam}>
              ✓ Confirm Official Finish & Lock Rank
            </button>
          </form>
        </section>

        <section className="card finish-log-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">OFFICIAL FINISH LOG</span>
              <h2>Verified Podium Arrivals</h2>
            </div>
          </div>

          {verifiedList.length === 0 ? (
            <div className="empty-state-card">
              <span>⏱</span>
              <p>No teams have crossed the finish line yet. Arriving teams will appear here in chronological order.</p>
            </div>
          ) : (
            <div className="finish-log-list">
              {verifiedList.map((rec, i) => (
                <div className="finish-log-row" key={rec.teamId}>
                  <div className={`finish-rank-pill rank-${i + 1}`}>#{i + 1}</div>
                  <div className="finish-info">
                    <strong>{rec.teamName}</strong>
                    <small>
                      {rec.teamId} · {rec.secretWord === "ITEM_VERIFIED" ? "🏆 Item + QR Verified" : "✓ QR Verified"}
                    </small>
                  </div>
                  <div className="finish-time">
                    <b>{new Date(rec.verifiedAt).toLocaleTimeString()}</b>
                    <button
                      className="text-button-danger"
                      onClick={() => handleResetFinish(rec.teamId)}
                      title="Undo verification"
                    >
                      Undo
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
