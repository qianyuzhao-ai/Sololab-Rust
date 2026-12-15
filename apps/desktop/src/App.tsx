import { useState } from "react";
import { tauriBridge } from "./bridge/tauriBridge";
import { useWorkbenchBootstrap } from "./stores/workbenchStore";
import { Sidebar } from "./views/Sidebar";
import { SessionStage } from "./views/SessionStage";
import { Inspector } from "./views/Inspector";
import { DoctorModal } from "./views/DoctorModal";

export function App() {
  const { agents, workspaces, loading } = useWorkbenchBootstrap(tauriBridge);
  const [doctorOpen, setDoctorOpen] = useState(false);

  return (
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        overflow: "hidden",
      }}
    >
      <Sidebar
        workspaces={workspaces}
        onOpenDoctor={() => setDoctorOpen(true)}
      />
      <SessionStage agents={agents} loading={loading} />
      <Inspector />
      <DoctorModal
        open={doctorOpen}
        agents={agents}
        onClose={() => setDoctorOpen(false)}
      />
    </div>
  );
}
