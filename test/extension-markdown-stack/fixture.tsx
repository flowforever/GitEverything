import { createRoot } from "react-dom/client";
import { StructuredViewContent } from "@/features/extensions/StructuredViewContent";
import type { StructuredView } from "@/features/extensions/api";
import sample from "../../examples/plugins/markdown-stack-guide/manifest.json";
import "../../src/App.css";

const dark = new URLSearchParams(location.search).get("theme") === "dark";
document.documentElement.classList.toggle("dark", dark);
createRoot(document.getElementById("root")!).render(
  <main className="min-h-screen bg-background p-6 text-foreground">
    <h1 className="mb-4 text-xl font-semibold">
      Extension Host · Markdown and Stack
    </h1>
    <p className="mb-5 text-sm text-muted-foreground">
      Static synthetic fixture; no provider, app state, or plugin execution.
    </p>
    <div className="grid gap-4 md:grid-cols-2">
      {(sample.contributes.views as StructuredView[]).map((view) => (
        <article
          key={view.id}
          className="min-w-0 rounded-lg border bg-card p-4 text-card-foreground"
        >
          <h2 className="mb-3 text-base font-semibold">{view.title}</h2>
          <StructuredViewContent view={view} />
        </article>
      ))}
    </div>
  </main>,
);
