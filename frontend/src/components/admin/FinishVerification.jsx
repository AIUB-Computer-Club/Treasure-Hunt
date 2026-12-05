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
  const [inputWord, setInputWord] = useState("");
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
        recordFinish(res.teamId, res.teamName, "VICTORY_QR", true, res.finishedAt);
      },
      () => {}
    );
    return () => {
      scanner.clear().catch(() => {});
    };
  }, [scanningQr, teams]);

  const currentTeam = teams.find((t) => t.id === selectedTeamId);
  const lastMission = missions[missions.length - 1];
  const allocations = event.allocations?.[selectedTeamId] || {};
  const finalRiddleId = lastMission ? allocations[lastMission.id] : null;
  const finalRiddle = (event.riddleBank || []).find((r) => r.id === finalRiddleId);
  const expectedAnswer = finalRiddle?.answer?.trim().toUpperCase() || "FINISH";
  const currentVerification = verifiedFinishes[selectedTeamId];

  const recordFinish = async (teamId, teamName, secretWord, isCorrect, verifiedAt = Date.now()) => {
    const finishRecord = {
      teamId,
      teamName,
      secretWord,
      isCorrect,
      verifiedAt,
    };

    try {
      await fetch("/api/admin.php?action=verify-finish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          teamId,
          secretWord,
          isCorrect,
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

    if (isCorrect) {
      notify(`🏆 OFFICIAL FINISH RECORDED! Team ${teamName} verified successfully.`);
    } else {
      notify(`⚠️ Warning: Entered word does not match expected key ("${expectedAnswer}"). Recorded anyway with flag.`);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!currentTeam) return;
    const normalizedInput = inputWord.trim().toUpperCase();
    if (!normalizedInput) {
      notify("Please enter the team's secret word or scan their Victory QR.");
      return;
    }
    await recordFinish(currentTeam.id, currentTeam.name, normalizedInput, normalizedInput === expectedAnswer);
    setInputWord("");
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
          <p>Scan a team's phone Victory QR (even if they couldn't sync online) or verify their final answer manually.</p>
        </div>
        <span className="stage-chip">{verifiedList.length} TEAMS FINISHED</span>
      </div>

      <div className="dashboard-grid">
        <section className="card verify-active-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">STEP 1 & 2</span>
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
                <div className="glance-row">
                  <span>Expected Secret Word:</span>
                  <code className="text-orange">{expectedAnswer}</code>
                </div>
                {currentVerification && (
                  <div className="glance-alert success">
                    ✓ Verified on: {new Date(currentVerification.verifiedAt).toLocaleTimeString()} with "{currentVerification.secretWord}"
                  </div>
                )}
              </div>
            )}

            <label>Team's Final Answer (Manual Fallback)</label>
            <input
              className="token-input"
              value={inputWord}
              onChange={(e) => setInputWord(e.target.value)}
              placeholder={`e.g. ${expectedAnswer}`}
            />

            <button className="primary-btn full-btn" type="submit" disabled={!currentTeam}>
              ✓ Clock Official Finish & Lock Rank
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
                    <small>{rec.teamId} · Verified: "{rec.secretWord}"</small>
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
