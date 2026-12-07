import snapshot from "../data/benchmark-live.json";
import { Workspace } from "../demo/workspace";
import type { BenchmarkSnapshot } from "../demo/types";

export default function Home() {
  return <Workspace snapshot={snapshot as BenchmarkSnapshot} />;
}
