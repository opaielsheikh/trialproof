"use client";

export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="workspace-width py-12"><section className="surface space-y-3 p-6"><h1 className="text-xl font-semibold">The workspace could not load</h1><p className="text-sm text-muted">Reload the workspace to continue.</p><button type="button" className="button-primary" onClick={reset}>Reload workspace</button></section></main>;
}
