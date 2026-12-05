import React, { useState } from "react";
import { AdminHeader } from "./AdminHeader.jsx";
import { LiveRadar } from "./LiveRadar.jsx";
import { FinishVerification } from "./FinishVerification.jsx";
import { RiddleBank } from "./RiddleBank.jsx";
import { AllocationMatrix } from "./AllocationMatrix.jsx";
import { TeamsManager } from "./TeamsManager.jsx";
import { QRPrintCenter } from "./QRPrintCenter.jsx";
import { EventsManager } from "./EventsManager.jsx";

export function AdminPortal({
  store,
  setStore,
  editingEvent,
  updateEditingEvent,
  notify,
}) {
  const [activeTab, setActiveTab] = useState("radar");
  const [adminRole, setAdminRole] = useState("super"); // 'super' | 'operator'
  const [targetVerifyTeamId, setTargetVerifyTeamId] = useState("");

  const handleSelectForVerification = (teamId) => {
    setTargetVerifyTeamId(teamId);
    setActiveTab("verify");
  };

  if (!editingEvent) {
    return (
      <div className="admin-portal-wrapper">
        <EventsManager store={store} setStore={setStore} editingEvent={null} notify={notify} />
      </div>
    );
  }

  return (
    <div className="admin-portal-wrapper">
      <AdminHeader
        event={editingEvent}
        updateEvent={updateEditingEvent}
        adminRole={adminRole}
        setAdminRole={setAdminRole}
        notify={notify}
      />

      <div className="admin-tabs-nav no-print">
        <button className={`tab-pill ${activeTab === "radar" ? "active" : ""}`} onClick={() => setActiveTab("radar")}>
          <span>⚡</span> Live Radar
        </button>
        <button className={`tab-pill ${activeTab === "verify" ? "active" : ""}`} onClick={() => setActiveTab("verify")}>
          <span>🏁</span> Finish Desk
        </button>

        {adminRole === "super" && (
          <>
            <button className={`tab-pill ${activeTab === "riddles" ? "active" : ""}`} onClick={() => setActiveTab("riddles")}>
              <span>🧩</span> Missions & Riddles
            </button>
            <button className={`tab-pill ${activeTab === "matrix" ? "active" : ""}`} onClick={() => setActiveTab("matrix")}>
              <span>🗺️</span> Allocation Matrix
            </button>
            <button className={`tab-pill ${activeTab === "teams" ? "active" : ""}`} onClick={() => setActiveTab("teams")}>
              <span>👥</span> Participants & Teams
            </button>
            <button className={`tab-pill ${activeTab === "print" ? "active" : ""}`} onClick={() => setActiveTab("print")}>
              <span>🖨️</span> QR Print Center
            </button>
            <button className={`tab-pill ${activeTab === "events" ? "active" : ""}`} onClick={() => setActiveTab("events")}>
              <span>📅</span> Events
            </button>
          </>
        )}
      </div>

      <div className="admin-tab-content">
        {activeTab === "radar" && (
          <LiveRadar event={editingEvent} onSelectForVerification={handleSelectForVerification} />
        )}

        {activeTab === "verify" && (
          <FinishVerification
            event={editingEvent}
            updateEvent={updateEditingEvent}
            notify={notify}
            preselectedTeamId={targetVerifyTeamId}
          />
        )}

        {activeTab === "riddles" && adminRole === "super" && (
          <RiddleBank event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "matrix" && adminRole === "super" && (
          <AllocationMatrix event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "teams" && adminRole === "super" && (
          <TeamsManager event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "print" && adminRole === "super" && (
          <QRPrintCenter event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "events" && adminRole === "super" && (
          <EventsManager store={store} setStore={setStore} editingEvent={editingEvent} notify={notify} />
        )}
      </div>
    </div>
  );
}
