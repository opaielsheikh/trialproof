import type { SVGProps } from "react";
import type { Verdict } from "../lib/pipeline";
import { verdictLabel, verdictTone } from "./presentation";

type IconName = "shield" | "chart" | "upload" | "arrow" | "previous" | "next" | "chevron" | "sliders" | "reset" | "image" | "check" | "close" | "warning" | "code" | "bolt" | "layers" | "target" | "clock" | "coins" | "scan";
const paths: Record<IconName, string> = {
  shield: "M12 22c5-2.5 8-5.3 8-10V5l-8-3-8 3v7c0 4.7 3 7.5 8 10Z M9 12l2 2 4-4",
  chart: "M3 3v18h18M8 16v-3m5 3V8m5 8V5",
  upload: "M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  arrow: "M4 12h15m-5-5 5 5-5 5", previous: "m15 6-6 6 6 6", next: "m9 6 6 6-6 6", chevron: "m6 9 6 6 6-6",
  sliders: "M4 7h3m4 0h9M4 12h9m4 0h3M4 17h3m4 0h9M7 5v4m6 1v4m-6 1v4",
  reset: "M3 12a9 9 0 1 0 2.5-6.2L3 8m0-5v5h5",
  image: "M4 4h16v16H4z M8 8h.01M4 16l5-4 4 3 3-5 4 5",
  check: "m5 12 4 4L19 6", close: "m6 6 12 12M18 6 6 18", warning: "M12 3 2 20h20L12 3Zm0 6v4m0 3h.01",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18",
  bolt: "m13 2-9 12h7l-1 8 10-12h-7l1-8Z", layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  target: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-5 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-5 0h.01",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2",
  coins: "M20 6c0 2-3.6 4-8 4S4 8 4 6s3.6-4 8-4 8 2 8 4ZM4 6v6c0 2 3.6 4 8 4s8-2 8-4V6M4 12v6c0 2 3.6 4 8 4s8-2 8-4v-6",
  scan: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M8 12l3 3 5-6",
};

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]} /></svg>;
}

export function VerdictBadge({ verdict }: { verdict?: Verdict | null }) {
  return verdict ? <span className={`pill ${verdictTone[verdict]}`}><span className="status-dot" />{verdictLabel[verdict]}</span> : <span className="pill neutral">Unavailable</span>;
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="surface flex min-h-44 flex-col items-center justify-center gap-2 p-6 text-center"><Icon name="image" className="size-6 text-muted" /><h3 className="font-semibold">{title}</h3><div className="text-sm text-muted">{children}</div></div>;
}
