import React, { useState, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { tokenFor, hashAnswer, createChainedPayload } from "../../core/crypto.js";
import { computeAllocationFingerprint } from "../../core/adminStore.js";

export function QRPrintCenter({ event, updateEvent, notify }) {
  const teams = event.teams || [];
  const missions = event.missions || [];
  const riddleBank = event.riddleBank || [];
  const allocations = event.allocations || {};
  const printedSnapshots = event.printedSnapshots || {};

  const [selectedTeamId, setSelectedTeamId] = useState(teams[0]?.id || "");
  const [filterMode, setFilterMode] = useState("single"); // 'single' | 'needs_print' | 'all'
  const canvasRefs = useRef({});

  const isStaleOrNew = (tId) => {
    const currentFp = computeAllocationFingerprint(tId, missions, allocations, riddleBank);
    return printedSnapshots[tId] !== currentFp;
  };

  const teamsToRender =
    filterMode === "all"
      ? teams
      : filterMode === "needs_print"
      ? teams.filter((t) => isStaleOrNew(t.id))
      : teams.filter((t) => t.id === selectedTeamId);

  const markTeamPrinted = (tId) => {
    const fp = computeAllocationFingerprint(tId, missions, allocations, riddleBank);
    updateEvent((prev) => ({
      ...prev,
      printedSnapshots: { ...(prev.printedSnapshots || {}), [tId]: fp },
    }));
  };

  const downloadCard = (teamId, mId, token, filename) => {
    const canvas = canvasRefs.current[`${teamId}-${mId}`];
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = filename || `${token}.png`;
    link.click();
    markTeamPrinted(teamId);
    notify(`QR downloaded (${filename})`);
  };

  const handlePrintPage = () => {
    teamsToRender.forEach((t) => markTeamPrinted(t.id));
    window.print();
  };

  // Physical QRs are needed for Missions 2..N (Mission 1 is delivered directly to the phone on kickoff)
  const printableMissions = missions.slice(1);

  return (
    <div className="qr-print-container">
      <div className="page-intro no-print">
        <div>
          <span className="eyebrow">PHYSICAL ASSET GENERATION</span>
          <h1>QR Code Print Center</h1>
          <p>
            Prints physical QRs for <b>Mission 2 → {missions[missions.length - 1]?.name || "Final"}</b> (Mission 1 appears on phones at kickoff).
          </p>
        </div>
        <div className="token-line">
          <button className="primary-btn" onClick={handlePrintPage} disabled={teamsToRender.length === 0 || printableMissions.length === 0}>
            🖨️ Print Sheets ({teamsToRender.length} Team{teamsToRender.length === 1 ? "" : "s"})
          </button>
        </div>
      </div>

      <div className="card no-print" style={{ marginBottom: "20px" }}>
        <div className="card-heading" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className={`filter-btn ${filterMode === "single" ? "active" : ""}`} onClick={() => setFilterMode("single")}>
              Single Team
            </button>
            <button className={`filter-btn ${filterMode === "needs_print" ? "active" : ""}`} onClick={() => setFilterMode("needs_print")}>
              New / Reprint Needed ({teams.filter((t) => isStaleOrNew(t.id)).length})
            </button>
            <button className={`filter-btn ${filterMode === "all" ? "active" : ""}`} onClick={() => setFilterMode("all")}>
              All Teams ({teams.length})
            </button>
          </div>

          {filterMode === "single" && (
            <select
              value={selectedTeamId}
              onChange={(e) => setSelectedTeamId(e.target.value)}
              className="verify-team-select"
              style={{ width: "260px", margin: 0 }}
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.id}) {isStaleOrNew(t.id) ? "⚠️ Reprint Needed" : "✓ Printed"}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {printableMissions.length === 0 ? (
        <div className="card empty-state-card">
          <span>ℹ️</span>
          <p>Add at least 2 missions to generate physical checkpoint QR codes (Mission 1 is shown on the phone at kickoff).</p>
        </div>
      ) : teamsToRender.length === 0 ? (
        <div className="card empty-state-card">
          <span>✓</span>
          <p>All teams are up to date — no pending or stale QR sheets.</p>
        </div>
      ) : (
        teamsToRender.map((team) => (
          <div key={team.id} style={{ marginBottom: "28px" }}>
            <div className="no-print" style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
              <h3 style={{ margin: 0, font: "800 15px Manrope" }}>{team.name} ({team.id})</h3>
              {isStaleOrNew(team.id) && <span className="status-badge" style={{ background: "#fffbeb", color: "#b45309" }}>⚠️ Reprint Needed</span>}
            </div>
            <div className="printable-qr-grid">
              {printableMissions.map((m, pIdx) => {
                const prevMission = missions[pIdx]; // Mission whose solution points to this physical QR
                const prevRiddleId = allocations[team.id]?.[prevMission.id];
                const prevRiddle = riddleBank.find((r) => r.id === prevRiddleId);

                const token = tokenFor(team, m);
                const currentRiddleId = allocations[team.id]?.[m.id];
                const currentRiddle = riddleBank.find((r) => r.id === currentRiddleId);
                const isFinalMission = pIdx === printableMissions.length - 1;

                const chainedPayload = createChainedPayload({
                  teamId: team.id,
                  stageId: m.id,
                  token,
                  nextRiddle: currentRiddle?.content || `Solve ${m.name}`,
                  answerHash: isFinalMission && currentRiddle?.answer ? hashAnswer(currentRiddle.answer, team.id) : "",
                });

                return (
                  <div className="card print-checkpoint-card" key={`${team.id}-${m.id}`}>
                    <div className="print-card-header">
                      <span className="print-brand-tag">{event.title.toUpperCase()} · AIUB ACC</span>
                      <span className="print-team-tag">{team.id}</span>
                    </div>

                    <div className="print-card-body">
                      <div className="print-mission-badge">QR FOR {m.name.toUpperCase()}</div>
                      <h2 className="print-location-name">
                        Place at: {prevRiddle?.location || prevMission.name}
                      </h2>
                      <small className="print-puzzle-title">
                        Unlocks: {currentRiddle?.title || m.name} {isFinalMission ? "(Final Answer)" : ""}
                      </small>

                      <div className="print-qr-canvas-wrap">
                        <QRCodeCanvas
                          ref={(el) => (canvasRefs.current[`${team.id}-${m.id}`] = el)}
                          value={chainedPayload}
                          size={180}
                          level="H"
                          includeMargin
                        />
                      </div>

                      <div className="print-token-row">
                        <code>TOKEN: {token}</code>
                      </div>
                    </div>

                    <div className="print-card-footer no-print">
                      <button
                        className="outline-btn btn-small"
                        onClick={() => downloadCard(team.id, m.id, token, `${team.id}-${m.name}.png`)}
                      >
                        ⭳ Download PNG
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
