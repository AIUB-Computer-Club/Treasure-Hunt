import React, { useState, useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { tokenFor, sharedTokenFor, createChainedPayload } from "../../core/crypto.js";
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

  const perTeamMissions = missions.length > 1 ? missions.slice(0, -1) : [];
  const finalMission = missions[missions.length - 1] || null;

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

  const downloadCard = (key, filename, teamId = null) => {
    const canvas = canvasRefs.current[key];
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = filename;
    link.click();
    if (teamId) markTeamPrinted(teamId);
    notify(`QR downloaded (${filename})`);
  };

  const handlePrintPage = () => {
    teamsToRender.forEach((t) => markTeamPrinted(t.id));
    window.print();
  };

  // Determine location hint for the Shared Final Treasure QR
  const anyFinalRiddleId = finalMission
    ? Object.values(allocations).map((a) => a?.[finalMission.id]).find(Boolean)
    : null;
  const finalRiddle = riddleBank.find((r) => r.id === anyFinalRiddleId) ||
    riddleBank.find((r) => Number(r.missionId) === Number(finalMission?.id));
  const finalToken = finalMission ? sharedTokenFor(finalMission) : "";
  const finalPayload = finalMission
    ? createChainedPayload({
        teamId: "ALL",
        stageId: finalMission.id,
        token: finalToken,
        nextRiddle: "",
      })
    : "";

  return (
    <div className="qr-print-container">
      <div className="page-intro no-print">
        <div>
          <span className="eyebrow">PHYSICAL ASSET GENERATION</span>
          <h1>QR Code Print Center</h1>
          <p>
            Per-team QRs for <b>Missions 1–{Math.max(1, missions.length - 1)}</b> + 1 shared <b>Final Treasure QR</b> placed with the physical treasure item.
          </p>
        </div>
        <div className="token-line">
          <button className="primary-btn" onClick={handlePrintPage} disabled={missions.length === 0}>
            🖨️ Print Sheets ({teamsToRender.length} Team{teamsToRender.length === 1 ? "" : "s"})
          </button>
        </div>
      </div>

      {/* Shared Final Treasure QR Card */}
      {finalMission && (
        <div style={{ marginBottom: "28px" }}>
          <div className="no-print" style={{ marginBottom: "10px" }}>
            <h3 style={{ margin: 0, font: "800 15px Manrope" }}>
              🏆 Shared Final Treasure QR (All Teams — {finalMission.name})
            </h3>
          </div>
          <div className="printable-qr-grid">
            <div className="card print-checkpoint-card" style={{ borderColor: "#f29140" }}>
              <div className="print-card-header">
                <span className="print-brand-tag">{event.title.toUpperCase()} · AIUB ACC</span>
                <span className="print-team-tag">ALL TEAMS</span>
              </div>
              <div className="print-card-body">
                <div className="print-mission-badge">FINAL TREASURE ({finalMission.name.toUpperCase()})</div>
                <h2 className="print-location-name">
                  {finalRiddle?.location || finalMission.name}
                </h2>
                <small className="print-puzzle-title">
                  Place at the final treasure location alongside the physical item
                </small>
                <div className="print-qr-canvas-wrap">
                  <QRCodeCanvas
                    ref={(el) => (canvasRefs.current["SHARED-FINAL"] = el)}
                    value={finalPayload}
                    size={180}
                    level="H"
                    includeMargin
                  />
                </div>
                <div className="print-token-row">
                  <code>TOKEN: {finalToken}</code>
                </div>
              </div>
              <div className="print-card-footer no-print">
                <button
                  className="outline-btn btn-small"
                  onClick={() => downloadCard("SHARED-FINAL", "ALL-FINAL-TREASURE-QR.png")}
                >
                  ⭳ Download PNG
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Per-Team Filter Bar */}
      {perTeamMissions.length > 0 && (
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
      )}

      {perTeamMissions.length > 0 && teamsToRender.length === 0 ? (
        <div className="card empty-state-card">
          <span>✓</span>
          <p>All teams are up to date — no pending or stale QR sheets.</p>
        </div>
      ) : (
        perTeamMissions.length > 0 &&
        teamsToRender.map((team) => (
          <div key={team.id} style={{ marginBottom: "28px" }}>
            <div className="no-print" style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
              <h3 style={{ margin: 0, font: "800 15px Manrope" }}>{team.name} ({team.id})</h3>
              {isStaleOrNew(team.id) && (
                <span className="status-badge" style={{ background: "#fffbeb", color: "#b45309" }}>
                  ⚠️ Reprint Needed
                </span>
              )}
            </div>
            <div className="printable-qr-grid">
              {perTeamMissions.map((m, idx) => {
                const token = tokenFor(team, m);
                const currentRiddleId = allocations[team.id]?.[m.id];
                const currentRiddle = riddleBank.find((r) => r.id === currentRiddleId);

                const nextMission = missions[idx + 1];
                const nextRiddleId = nextMission ? allocations[team.id]?.[nextMission.id] : null;
                const nextRiddle = riddleBank.find((r) => r.id === nextRiddleId);
                const nextClueText = nextRiddle?.content || `Solve ${nextMission.name}`;

                const chainedPayload = createChainedPayload({
                  teamId: team.id,
                  stageId: m.id,
                  token,
                  nextRiddle: nextClueText,
                });

                const key = `${team.id}-${m.id}`;

                return (
                  <div className="card print-checkpoint-card" key={key}>
                    <div className="print-card-header">
                      <span className="print-brand-tag">{event.title.toUpperCase()} · AIUB ACC</span>
                      <span className="print-team-tag">{team.id}</span>
                    </div>

                    <div className="print-card-body">
                      <div className="print-mission-badge">{m.name.toUpperCase()} CHECKPOINT</div>
                      <h2 className="print-location-name">
                        {currentRiddle?.location || m.name}
                      </h2>
                      <small className="print-puzzle-title">
                        Unlocks: {nextMission.name}
                      </small>

                      <div className="print-qr-canvas-wrap">
                        <QRCodeCanvas
                          ref={(el) => (canvasRefs.current[key] = el)}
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
                        onClick={() => downloadCard(key, `${team.id}-${m.name}.png`, team.id)}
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
