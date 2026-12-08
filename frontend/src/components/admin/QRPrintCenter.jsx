import React, { useState, useRef, useMemo, useEffect } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { jsPDF } from "jspdf";
import { tokenFor, sharedTokenFor, createChainedPayload } from "../../core/crypto.js";
import { computeAllocationFingerprint } from "../../core/adminStore.js";

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const rawParagraphs = String(text || "").split(/\r?\n/);
  const lines = [];

  for (const para of rawParagraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = "";

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) {
            return truncateLastLine(ctx, lines, maxWidth);
          }
        }
        // Handle single ultra-long token
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              if (lines.length >= maxLines) {
                return truncateLastLine(ctx, lines, maxWidth);
              }
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }

    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) {
        return truncateLastLine(ctx, lines, maxWidth);
      }
    }
  }

  return lines.length > 0 ? lines : ["Campus"];
}

function truncateLastLine(ctx, lines, maxWidth) {
  const lastIdx = lines.length - 1;
  let last = lines[lastIdx];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  lines[lastIdx] = `${last}…`;
  return lines;
}

export function QRPrintCenter({ event, updateEvent, notify }) {
  const teams = event.teams || [];
  const missions = event.missions || [];
  const riddleBank = event.riddleBank || [];
  const allocations = event.allocations || {};
  const printedSnapshots = event.printedSnapshots || {};

  const canvasRefs = useRef({});
  const [sortBy, setSortBy] = useState("team"); // 'team' | 'location'
  const [searchQuery, setSearchQuery] = useState("");
  const [showChecklist, setShowChecklist] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const perTeamMissions = missions.length > 1 ? missions.slice(0, -1) : [];
  const finalMission = missions[missions.length - 1] || null;

  const isTeamStaleOrNew = (tId) => {
    const currentFp = computeAllocationFingerprint(tId, missions, allocations, riddleBank);
    return printedSnapshots[tId] !== currentFp;
  };

  // Build unified list of all printable QR items
  const allQrItems = useMemo(() => {
    const items = [];

    if (finalMission) {
      const anyFinalRiddleId = Object.values(allocations)
        .map((a) => a?.[finalMission.id])
        .find(Boolean);
      const finalRiddle =
        riddleBank.find((r) => r.id === anyFinalRiddleId) ||
        riddleBank.find((r) => Number(r.missionId) === Number(finalMission.id));
      const finalToken = sharedTokenFor(finalMission);
      const finalPayload = createChainedPayload({
        teamId: "ALL",
        stageId: finalMission.id,
        token: finalToken,
        nextRiddle: "",
      });

      items.push({
        id: "SHARED-FINAL",
        isSharedFinal: true,
        teamId: "ALL",
        teamName: "All Teams",
        missionId: finalMission.id,
        missionName: finalMission.name,
        location: finalRiddle?.location || finalMission.name,
        payload: finalPayload,
        organizerLabel: `ALL TEAMS · FINAL (${finalMission.name})`,
        needsReprint: printedSnapshots["SHARED-FINAL"] !== finalPayload,
      });
    }

    teams.forEach((team) => {
      const teamNeedsReprint = isTeamStaleOrNew(team.id);
      perTeamMissions.forEach((m, idx) => {
        const token = tokenFor(team, m);
        const currentRiddleId = allocations[team.id]?.[m.id];
        const currentRiddle = riddleBank.find((r) => r.id === currentRiddleId);

        const nextMission = missions[idx + 1];
        const nextRiddleId = nextMission ? allocations[team.id]?.[nextMission.id] : null;
        const nextRiddle = riddleBank.find((r) => r.id === nextRiddleId);
        const nextClueText = nextRiddle?.content || (nextMission ? `Solve ${nextMission.name}` : "");

        const chainedPayload = createChainedPayload({
          teamId: team.id,
          stageId: m.id,
          token,
          nextRiddle: nextClueText,
        });

        items.push({
          id: `${team.id}-${m.id}`,
          isSharedFinal: false,
          teamId: team.id,
          teamName: team.name,
          missionId: m.id,
          missionName: m.name,
          location: currentRiddle?.location || m.name,
          payload: chainedPayload,
          organizerLabel: `${team.id} · ${m.name}`,
          needsReprint: teamNeedsReprint,
        });
      });
    });

    return items;
  }, [teams, missions, riddleBank, allocations, printedSnapshots]);

  const [selectedIds, setSelectedIds] = useState(() => new Set(allQrItems.map((i) => i.id)));

  // Reset to all selected when switching active event, and prune removed IDs
  const prevEventIdRef = useRef(event.id);
  useEffect(() => {
    if (prevEventIdRef.current !== event.id) {
      prevEventIdRef.current = event.id;
      setSelectedIds(new Set(allQrItems.map((i) => i.id)));
      return;
    }
    setSelectedIds((prev) => {
      const validIds = new Set(allQrItems.map((i) => i.id));
      const next = new Set();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      return next;
    });
  }, [event.id, allQrItems]);

  const reprintCount = useMemo(
    () => allQrItems.filter((i) => i.needsReprint).length,
    [allQrItems]
  );

  const selectAll = () => setSelectedIds(new Set(allQrItems.map((i) => i.id)));
  const selectReprintNeeded = () =>
    setSelectedIds(new Set(allQrItems.filter((i) => i.needsReprint).map((i) => i.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const toggleItem = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleTeam = (teamId) => {
    const teamItems = allQrItems.filter((i) => i.teamId === teamId);
    if (teamItems.length === 0) return;
    const allSelected = teamItems.every((i) => selectedIds.has(i.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      teamItems.forEach((i) => {
        if (allSelected) next.delete(i.id);
        else next.add(i.id);
      });
      return next;
    });
  };

  // Selected items sorted for A4 packing
  const selectedItems = useMemo(() => {
    const filtered = allQrItems.filter((i) => selectedIds.has(i.id));
    if (sortBy === "location") {
      return [...filtered].sort((a, b) =>
        a.location.localeCompare(b.location, undefined, { sensitivity: "base" }) ||
        a.organizerLabel.localeCompare(b.organizerLabel)
      );
    }
    return filtered;
  }, [allQrItems, selectedIds, sortBy]);

  // Pack selected items into 6-per-A4 pages (2 cols x 3 rows)
  const pages = useMemo(() => {
    const result = [];
    for (let i = 0; i < selectedItems.length; i += 6) {
      result.push(selectedItems.slice(i, i + 6));
    }
    return result;
  }, [selectedItems]);

  // Filter checklist items by search query
  const checklistItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allQrItems;
    return allQrItems.filter(
      (i) =>
        i.location.toLowerCase().includes(q) ||
        i.organizerLabel.toLowerCase().includes(q) ||
        i.teamName.toLowerCase().includes(q)
    );
  }, [allQrItems, searchQuery]);

  // Mark printed snapshots for teams whose full set of QRs (or shared final) was included
  const markSelectedPrinted = () => {
    const nextSnapshots = { ...printedSnapshots };
    let changed = false;

    const sharedItem = allQrItems.find((i) => i.id === "SHARED-FINAL");
    if (sharedItem && selectedIds.has("SHARED-FINAL")) {
      if (nextSnapshots["SHARED-FINAL"] !== sharedItem.payload) {
        nextSnapshots["SHARED-FINAL"] = sharedItem.payload;
        changed = true;
      }
    }

    teams.forEach((team) => {
      const teamItems = allQrItems.filter((i) => i.teamId === team.id);
      if (teamItems.length > 0 && teamItems.every((i) => selectedIds.has(i.id))) {
        const fp = computeAllocationFingerprint(team.id, missions, allocations, riddleBank);
        if (nextSnapshots[team.id] !== fp) {
          nextSnapshots[team.id] = fp;
          changed = true;
        }
      }
    });

    if (changed) {
      updateEvent((prev) => ({
        ...prev,
        printedSnapshots: { ...(prev.printedSnapshots || {}), ...nextSnapshots },
      }));
    }
  };

  const handlePrintA4 = () => {
    if (selectedItems.length === 0) return;
    markSelectedPrinted();
    window.print();
  };

  const renderA4SheetCanvas = (pageItems) => {
    // Exact A4 @ 200 DPI: 210mm x 297mm -> 1654 x 2339 px
    const W = 1654;
    const H = 2339;
    const marginX = 57;
    const marginY = 58;
    const colW = 770; // 2 * 770 + 2 * 57 = 1654
    const rowH = 741; // 3 * 741 + 2 * 58 = 2339

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);

    const eventTitle = (event.title || "TREASURE HUNT").toUpperCase();

    for (let slot = 0; slot < 6; slot++) {
      const col = slot % 2;
      const row = Math.floor(slot / 2);
      const x = marginX + col * colW;
      const y = marginY + row * rowH;

      // Outer straight cutter grid border
      ctx.save();
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.strokeRect(x, y, colW, rowH);
      ctx.restore();

      const item = pageItems[slot];
      if (!item) continue;

      const cutY = y + 505;

      // 1. Top Wall Sticker (ONLY Event Title + QR Code)
      ctx.save();
      ctx.fillStyle = "#0f172a";
      ctx.font = "800 25px Manrope, Segoe UI, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const titleLines = wrapCanvasText(ctx, eventTitle, colW - 60, 1);
      ctx.fillText(titleLines[0], x + colW / 2, y + 48);

      const qrSource = canvasRefs.current[item.id];
      if (qrSource) {
        const qrSize = 392;
        const qrX = Math.round(x + (colW - qrSize) / 2);
        const qrY = y + 82;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(qrSource, qrX, qrY, qrSize, qrSize);
        ctx.imageSmoothingEnabled = true;
      }
      ctx.restore();

      // 2. Dashed Paper-Cutter Line
      ctx.save();
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 9]);
      ctx.beginPath();
      ctx.moveTo(x, cutY);
      ctx.lineTo(x + colW, cutY);
      ctx.stroke();

      ctx.setLineDash([]);
      const cutLabel = "✂ CUT OFF BEFORE PLACING";
      ctx.font = "700 13px Manrope, Segoe UI, Arial, sans-serif";
      const pillW = ctx.measureText(cutLabel).width + 20;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x + 22, cutY - 10, pillW, 20);
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(cutLabel, x + 32, cutY);
      ctx.restore();

      // 3. Bottom Cut-Off Organizer Strip (Multi-line Location + Team/Mission)
      ctx.save();
      const padX = 28;
      ctx.fillStyle = "#c05a20";
      ctx.font = "800 15px Manrope, Segoe UI, Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("PLACE AT:", x + padX, cutY + 20);

      ctx.fillStyle = "#0f172a";
      ctx.font = "800 22px Manrope, Segoe UI, Arial, sans-serif";
      const locLines = wrapCanvasText(ctx, item.location, colW - padX * 2, 4);
      locLines.forEach((line, idx) => {
        ctx.fillText(line, x + padX, cutY + 46 + idx * 29);
      });

      ctx.fillStyle = "#64748b";
      ctx.font = "700 16px Manrope, Segoe UI, Arial, sans-serif";
      ctx.textBaseline = "bottom";
      ctx.fillText(item.organizerLabel, x + padX, y + rowH - 18);
      ctx.restore();
    }

    return canvas;
  };

  const handleDownloadA4Pdf = () => {
    if (pages.length === 0 || isExportingPdf) return;
    setIsExportingPdf(true);

    try {
      const safeSlug =
        (event.title || "event")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "event";

      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
        compress: true,
      });

      pages.forEach((pageItems, idx) => {
        if (idx > 0) doc.addPage("a4", "portrait");
        const sheetCanvas = renderA4SheetCanvas(pageItems);
        const imgData = sheetCanvas.toDataURL("image/png");
        doc.addImage(imgData, "PNG", 0, 0, 210, 297, undefined, "FAST");
      });

      const filename = `${safeSlug}-qr-sheets.pdf`;
      doc.save(filename);
      markSelectedPrinted();
      notify(
        `Downloaded ${filename} (${pages.length} A4 page${pages.length === 1 ? "" : "s"}, ${selectedItems.length} QR${selectedItems.length === 1 ? "" : "s"}).`
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="qr-print-container">
      {/* Top Intro & Primary Download / Print Actions */}
      <div className="page-intro no-print">
        <div>
          <span className="eyebrow">A4 CUT-SHEET GENERATOR · 6 QRS PER PAGE</span>
          <h1>QR Code Print Center</h1>
          <p>
            Clean wall stickers (<b>{event.title}</b> + QR only) with a dashed <b>✂ cut-off placement strip</b> underneath.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            className="outline-btn"
            onClick={handlePrintA4}
            disabled={selectedItems.length === 0 || isExportingPdf}
          >
            🖨️ Print Directly
          </button>
          <button
            className="primary-btn"
            onClick={handleDownloadA4Pdf}
            disabled={selectedItems.length === 0 || isExportingPdf}
          >
            {isExportingPdf
              ? "Generating PDF..."
              : `⭳ Download A4 PDF (${selectedItems.length} QR${selectedItems.length === 1 ? "" : "s"} · ${pages.length} Page${pages.length === 1 ? "" : "s"})`}
          </button>
        </div>
      </div>

      {/* Selection & Filter Controls */}
      <div className="card no-print" style={{ marginBottom: "22px" }}>
        <div className="qr-toolbar-top">
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className={`filter-btn ${selectedIds.size === allQrItems.length && allQrItems.length > 0 ? "active" : ""}`}
              onClick={selectAll}
            >
              All QRs ({allQrItems.length})
            </button>
            <button
              type="button"
              className={`filter-btn ${reprintCount > 0 && selectedIds.size === reprintCount ? "active" : ""}`}
              onClick={selectReprintNeeded}
              disabled={reprintCount === 0}
            >
              New / Reprint Needed ({reprintCount})
            </button>
            <button
              type="button"
              className="filter-btn"
              onClick={clearSelection}
              disabled={selectedIds.size === 0}
            >
              Clear
            </button>
            <button
              type="button"
              className={`filter-btn ${showChecklist ? "active" : ""}`}
              onClick={() => setShowChecklist((v) => !v)}
            >
              {showChecklist ? "▾ Hide Individual QR Picker" : "▸ Pick Specific QRs"}
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "10px", fontWeight: 800, color: "#64748b" }}>ORDER:</span>
            <button
              type="button"
              className={`filter-btn ${sortBy === "team" ? "active" : ""}`}
              onClick={() => setSortBy("team")}
            >
              By Team
            </button>
            <button
              type="button"
              className={`filter-btn ${sortBy === "location" ? "active" : ""}`}
              onClick={() => setSortBy("location")}
            >
              By Location
            </button>
          </div>
        </div>

        {/* Team Quick-Toggle Pills */}
        <div className="qr-team-pills">
          {finalMission && (
            <button
              type="button"
              className={`qr-team-pill ${selectedIds.has("SHARED-FINAL") ? "selected" : ""}`}
              onClick={() => toggleItem("SHARED-FINAL")}
              title="Toggle Shared Final Treasure QR"
            >
              <span>{selectedIds.has("SHARED-FINAL") ? "✓" : "+"}</span>
              🏆 Final Treasure QR
            </button>
          )}
          {perTeamMissions.length > 0 &&
            teams.map((t) => {
              const tItems = allQrItems.filter((i) => i.teamId === t.id);
              const selCount = tItems.filter((i) => selectedIds.has(i.id)).length;
              const isAll = tItems.length > 0 && selCount === tItems.length;
              const isPartial = selCount > 0 && selCount < tItems.length;
              const stale = isTeamStaleOrNew(t.id);

              return (
                <button
                  type="button"
                  key={t.id}
                  className={`qr-team-pill ${isAll ? "selected" : isPartial ? "partial" : ""}`}
                  onClick={() => toggleTeam(t.id)}
                  title={`${t.name} (${selCount}/${tItems.length} QRs selected)`}
                >
                  <span>{isAll ? "✓" : isPartial ? "◐" : "+"}</span>
                  {t.id}
                  {stale && <i className="qr-stale-dot" title="New or changed since last print" />}
                </button>
              );
            })}
        </div>

        {/* Expandable Individual QR Picker */}
        {showChecklist && (
          <div className="qr-individual-picker">
            <input
              className="token-input"
              style={{ marginBottom: "10px", padding: "8px 12px" }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter specific QRs by team ID, mission, or placement location..."
            />
            <div className="qr-checklist-grid">
              {checklistItems.map((item) => {
                const checked = selectedIds.has(item.id);
                return (
                  <label
                    key={item.id}
                    className={`qr-check-item ${checked ? "checked" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(item.id)}
                    />
                    <div>
                      <b>{item.organizerLabel}</b>
                      <small>📍 {item.location}</small>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* A4 Cut-Sheets Preview & Print Target (6 QRs = 2x3 per page) */}
      {selectedItems.length === 0 ? (
        <div className="card empty-state-card no-print">
          <span>▦</span>
          <p>No QRs selected. Pick teams above or click "All QRs" to generate A4 sheets.</p>
        </div>
      ) : (
        <div className="a4-sheets-wrapper">
          {pages.map((pageItems, pageIdx) => (
            <div className="a4-sheet-block" key={pageIdx}>
              <div className="a4-sheet-caption no-print">
                <b>A4 Sheet {pageIdx + 1} of {pages.length}</b>
                <span>{pageItems.length} QR{pageItems.length === 1 ? "" : "s"} on this page · 2 × 3 paper-cutter grid</span>
              </div>
              <div className="a4-print-page">
                {Array.from({ length: 6 }, (_, slotIdx) => {
                  const item = pageItems[slotIdx];
                  if (!item) {
                    return <div className="a4-qr-card a4-qr-card-empty" key={`empty-${slotIdx}`} />;
                  }
                  return (
                    <div className="a4-qr-card" key={item.id}>
                      <button
                        type="button"
                        className="a4-card-remove no-print"
                        onClick={() => toggleItem(item.id)}
                        title="Remove this QR from current selection"
                      >
                        ×
                      </button>

                      {/* Top Wall Sticker: ONLY Event Title + QR */}
                      <div className="a4-sticker-area">
                        <div className="a4-event-title">{event.title}</div>
                        <div className="a4-qr-box">
                          <QRCodeCanvas
                            ref={(el) => {
                              if (el) canvasRefs.current[item.id] = el;
                            }}
                            value={item.payload}
                            size={256}
                            level="M"
                            includeMargin
                          />
                        </div>
                      </div>

                      {/* Paper Cutter Divider */}
                      <div className="a4-cut-divider">
                        <span>✂ CUT OFF BEFORE PLACING</span>
                      </div>

                      {/* Bottom Organizer Strip: Multi-line Placement Location + Team/Mission */}
                      <div className="a4-cutoff-strip">
                        <div className="a4-place-eyebrow">📍 PLACE AT:</div>
                        <div className="a4-place-location">{item.location}</div>
                        <div className="a4-org-meta">{item.organizerLabel}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
