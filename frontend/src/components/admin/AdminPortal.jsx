import React, { useState } from "react";
import { AdminHeader } from "./AdminHeader.jsx";
import { LiveRadar } from "./LiveRadar.jsx";
import { FinishVerification } from "./FinishVerification.jsx";
import { RiddleBank } from "./RiddleBank.jsx";
import { AllocationMatrix } from "./AllocationMatrix.jsx";
import { TeamsManager } from "./TeamsManager.jsx";
import { QRPrintCenter } from "./QRPrintCenter.jsx";
import { EventsManager } from "./EventsManager.jsx";
import { OrganizersManager } from "./OrganizersManager.jsx";

export function AdminPortal({
  user,
  store,
  setStore,
  editingEvent,
  updateEditingEvent,
  notify,
}) {
  const realAdminRole = user?.adminRole === "operator" ? "operator" : "super";
  const [activeTab, setActiveTab] = useState("radar");
  const [adminRole, setAdminRole] = useState(realAdminRole);
  const [targetVerifyTeamId, setTargetVerifyTeamId] = useState("");

  const effectiveRole = realAdminRole === "operator" ? "operator" : adminRole;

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
        adminRole={effectiveRole}
        realAdminRole={realAdminRole}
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

        {effectiveRole === "super" && (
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
            <button className={`tab-pill ${activeTab === "organizers" ? "active" : ""}`} onClick={() => setActiveTab("organizers")}>
              <span>🔑</span> Organizers
            </button>
          </>
        )}
      </div>

      <div className="admin-tab-content">
        {activeTab === "radar" && (
          <LiveRadar
            event={editingEvent}
            updateEvent={updateEditingEvent}
            adminRole={effectiveRole}
            notify={notify}
            onSelectForVerification={handleSelectForVerification}
          />
        )}

        {activeTab === "verify" && (
          <FinishVerification
            event={editingEvent}
            updateEvent={updateEditingEvent}
            notify={notify}
            preselectedTeamId={targetVerifyTeamId}
          />
        )}

        {activeTab === "riddles" && effectiveRole === "super" && (
          <RiddleBank event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "matrix" && effectiveRole === "super" && (
          <AllocationMatrix event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "teams" && effectiveRole === "super" && (
          <TeamsManager event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "print" && effectiveRole === "super" && (
          <QRPrintCenter event={editingEvent} updateEvent={updateEditingEvent} notify={notify} />
        )}

        {activeTab === "events" && effectiveRole === "super" && (
          <EventsManager store={store} setStore={setStore} editingEvent={editingEvent} notify={notify} />
        )}

        {activeTab === "organizers" && effectiveRole === "super" && (
          <OrganizersManager currentUsername={user?.username} notify={notify} />
        )}
      </div>
    </div>
  );
}
