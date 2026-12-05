import React, { useState, useEffect } from "react";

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

  useEffect(() => {
    if (preselectedTeamId) setSelectedTeamId(preselectedTeamId);
    else if (!teams.some((t) => t.id === selectedTeamId) && teams[0]) setSelectedTeamId(teams[0].id);
  }, [preselectedTeamId, teams]);

  const currentTeam = teams.find((t) => t.id === selectedTeamId);
  const lastMission = missions[missions.length - 1];
  const allocations = event.allocations?.[selectedTeamId] || {};
  const finalRiddleId = lastMission ? allocations[lastMission.id] : null;
  const finalRiddle = (event.riddleBank || []).find((r) => r.id === finalRiddleId);
  const expectedAnswer = finalRiddle?.answer?.trim().toUpperCase() || "FINISH";
  const currentVerification = verifiedFinishes[selectedTeamId];

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!currentTeam) return;

    const normalizedInput = inputWord.trim().toUpperCase();
    if (!normalizedInput) {
      notify("Please enter the team's secret word.");
      return;
    }

    const isMatch = normalizedInput === expectedAnswer;
    const now = Date.now();

    const finishRecord = {
      teamId: currentTeam.id,
      teamName: currentTeam.name,
      secretWord: normalizedInput,
      isCorrect: isMatch,
      verifiedAt: now,
    };

    try {
      await fetch("/api/admin.php?action=verify-finish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          teamId: currentTeam.id,
          secretWord: normalizedInput,
          isCorrect: isMatch,
          verifiedAt: now,
        }),
      });
    } catch {}

    updateEvent((prev) => ({
      ...prev,
      verifiedFinishes: {
        ...(prev.verifiedFinishes || {}),
        [currentTeam.id]: finishRecord,
      },
    }));

    if (isMatch) {
      notify(`🏆 OFFICIAL FINISH RECORDED! Team ${currentTeam.name} verified successfully.`);
    } else {
      notify(`⚠️ Warning: Entered word does not match expected key ("${expectedAnswer}"). Recorded anyway with flag.`);
    }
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
          <p>Verify arriving teams, check their Secret Word, and lock their official clock time.</p>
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
            <span className="clue-icon">🏁</span>
          </div>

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
                    ✓ Verified on: {new Date(currentVerification.verifiedAt).toLocaleTimeString()} with word "{currentVerification.secretWord}"
                  </div>
                )}
              </div>
            )}

            <label>Team's Verbal Secret Word (Reported by Team)</label>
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
                    <small>{rec.teamId} · Word: "{rec.secretWord}"</small>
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
