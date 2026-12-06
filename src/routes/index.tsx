import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType } from "react";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const [App, setApp] = useState<ComponentType | null>(null);
  useEffect(() => {
    let live = true;
    import("@/components/mission/MissionApp").then((m) => {
      if (live) setApp(() => m.MissionApp);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!App) return <Boot />;
  return <App />;
}

function Boot() {
  return (
    <main className="grid h-dvh place-items-center bg-bg px-6 text-fg">
      <div className="max-w-md text-center">
        <p className="font-mono text-xs tracking-[0.28em] text-cyan">LUNAR MOBILITY</p>
        <h1 className="mt-3 font-sans text-5xl font-semibold tracking-tight">HelionX</h1>
        <p className="mt-3 text-muted">Bringing MuJoCo online for the surface mission.</p>
      </div>
    </main>
  );
}
