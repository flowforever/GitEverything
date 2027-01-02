import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewDocumentPanels } from "@/features/review-windows/ReviewDocumentPanels";
import { ReviewScrollScope } from "@/features/review-windows/ReviewScrollScope";
import { retainReviewReads } from "@/features/review-windows/review-read-retention";
import { useMrScopedDraft } from "@/lib/pulls/mr-document-drafts";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";

const probe = vi.hoisted(() => ({
  documents: [] as MrDocument[],
  active: new Set<number>(),
  scroll: new Map<string, Record<string, { top: number; left: number }>>(),
}));

vi.mock("@/lib/stores/ui", () => ({
  useUiStore: (
    select: (state: { workDocuments: { documents: MrDocument[] } }) => unknown,
  ) => select({ workDocuments: { documents: probe.documents } }),
}));
vi.mock("@/features/review-windows/bridge", () => ({
  getReviewScroll: (id: string) => probe.scroll.get(id) ?? {},
  saveReviewScroll: (
    id: string,
    slot: string,
    pos: { top: number; left: number },
  ) => probe.scroll.set(id, { ...probe.scroll.get(id), [slot]: pos }),
}));
vi.mock("@/features/pulls/RemotePrView", () => ({
  RemotePrView: ({ number }: { number: number }) => {
    const [draft, setDraft] = useMrScopedDraft("test");
    useEffect(() => {
      probe.active.add(number);
      return () => {
        probe.active.delete(number);
      };
    }, [number]);
    return (
      <textarea
        aria-label={`draft ${number}`}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    );
  },
}));

function coreKey(repo: string, number: number, leaf?: string) {
  return ["repo", repo, "pr", "origin", number, ...(leaf ? [leaf] : [])];
}

afterEach(() => {
  cleanup();
  probe.active.clear();
  probe.scroll.clear();
  vi.restoreAllMocks();
});

describe("MR tab review read retention and scroll ownership", () => {
  it("uses one cache-wide listener for twenty visited tabs, preserves exact reads, and releases closed tabs", async () => {
    const client = new QueryClient();
    const cache = client.getQueryCache();
    const subscribe = vi.spyOn(cache, "subscribe");
    const getAll = vi.spyOn(cache, "getAll");
    const fetch = vi.fn(() => Promise.resolve("unexpected"));
    const repo = "/synthetic/repo";
    const docs = Array.from(
      { length: 20 },
      (_, index): MrDocument => ({
        host: "git.example.test",
        repoFullName: "demo/repo",
        number: 200 + index,
        title: `Test ${index}`,
        repoPath: repo,
        repoName: "repo",
      }),
    );
    probe.documents = docs;
    for (const doc of docs) {
      client.setQueryDefaults(coreKey(repo, doc.number), { queryFn: fetch });
      client.setQueryData(coreKey(repo, doc.number), "core");
      for (const leaf of ["diff", "review-threads", "timeline", "other"])
        client.setQueryData(coreKey(repo, doc.number, leaf), leaf);
    }

    const beforeMount = getAll.mock.calls.length;
    const renderPanels = (doc: MrDocument, host?: HTMLElement) => (
      <QueryClientProvider client={client}>
        <ReviewDocumentPanels
          focused={documentId(doc)}
          moving={null}
          titlebarHost={host}
        />
      </QueryClientProvider>
    );
    const view = render(renderPanels(docs[0]));
    for (const doc of docs) {
      view.rerender(renderPanels(doc));
      expect([...probe.active]).toEqual([doc.number]);
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: `draft ${doc.number}` },
      });
    }
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(getAll.mock.calls.length - beforeMount).toBe(1);
    for (const doc of docs) {
      expect(
        cache
          .find({ queryKey: coreKey(repo, doc.number), exact: true })
          ?.getObserversCount(),
      ).toBe(1);
      expect(
        cache
          .find({ queryKey: coreKey(repo, doc.number, "other"), exact: true })
          ?.getObserversCount(),
      ).toBe(0);
    }

    // Different titlebar hosts emulate the parent layout retargeting without
    // rebuilding the real shell. Exactly one actual React Activity is visible.
    for (const _layout of ["horizontal", "expanded", "compact"]) {
      view.rerender(renderPanels(docs[0], document.createElement("div")));
      expect([...probe.active]).toEqual([docs[0].number]);
      expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
        `draft ${docs[0].number}`,
      );
    }

    const lateKey = ["repo", repo, "pr", "upstream", docs[0].number, "diff"];
    client.setQueryData(lateKey, "new lens");
    expect(
      cache.find({ queryKey: lateKey, exact: true })?.getObserversCount(),
    ).toBe(1);
    const unrelated = coreKey("/synthetic/other", docs[0].number);
    client.setQueryData(unrelated, "other repository");
    expect(
      cache.find({ queryKey: unrelated, exact: true })?.getObserversCount(),
    ).toBe(0);

    // Activity hide, close, and reopen retain the exact scoped draft but not
    // a closed document's cache lease or active effects.
    probe.documents = docs.slice(1);
    view.rerender(renderPanels(docs[1]));
    expect(
      cache.find({ queryKey: lateKey, exact: true })?.getObserversCount(),
    ).toBe(0);
    probe.documents = docs;
    view.rerender(renderPanels(docs[0]));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      `draft ${docs[0].number}`,
    );
    expect(
      cache.find({ queryKey: lateKey, exact: true })?.getObserversCount(),
    ).toBe(1);
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    view.unmount();
    expect(
      cache.find({ queryKey: lateKey, exact: true })?.getObserversCount(),
    ).toBe(0);
    expect(probe.active.size).toBe(0);
    client.clear();
  });

  it("reference-counts coincident exact queries and isolates different QueryClients", () => {
    const first = new QueryClient(),
      second = new QueryClient();
    const key = coreKey("/synthetic/repo", 420);
    for (const client of [first, second]) client.setQueryData(key, "cached");
    const acquire = () => retainReviewReads(first, "/synthetic/repo", 420);
    const a = acquire(),
      b = acquire();
    const c = retainReviewReads(second, "/synthetic/repo", 420);
    const observers = (client: QueryClient) =>
      client
        .getQueryCache()
        .find({ queryKey: key, exact: true })
        ?.getObserversCount();
    expect(observers(first)).toBe(1);
    expect(observers(second)).toBe(1);
    a();
    a();
    expect(observers(first)).toBe(1);
    b();
    expect(observers(first)).toBe(0);
    expect(observers(second)).toBe(1);
    c();
    expect(observers(second)).toBe(0);
    first.clear();
    second.clear();
  });

  it("restores saved scroll positions and avoids exhausted mutation scans or unrelated scrolls", async () => {
    const selector =
      '[data-slot="scroll-area-viewport"], [data-mr-review-scroller]';
    const spy = vi.spyOn(Element.prototype, "querySelectorAll");
    const id = "synthetic-scroll";
    probe.scroll.set(id, { diff: { top: 70, left: 4 } });
    const view = render(
      <ReviewScrollScope id={id}>
        <div data-testid="scroll" data-mr-review-scroller="" />
        <div data-testid="unrelated" />
      </ReviewScrollScope>,
    );
    const pane = screen.getByTestId("scroll");
    vi.spyOn(pane, "getClientRects").mockReturnValue({
      length: 1,
    } as DOMRectList);
    for (const [key, value] of Object.entries({
      scrollHeight: 400,
      clientHeight: 100,
      scrollWidth: 200,
      clientWidth: 100,
    }))
      Object.defineProperty(pane, key, { value });
    await act(async () => {
      pane.append(document.createElement("span"));
    });
    expect(pane.scrollTop).toBe(70);
    expect(pane.scrollLeft).toBe(4);
    const count = () =>
      spy.mock.calls.filter(([value]) => value === selector).length;
    const restored = count();
    await act(async () => {
      for (let i = 0; i < 20; i++) pane.append(document.createElement("span"));
    });
    expect(count()).toBe(restored);
    fireEvent.scroll(screen.getByTestId("unrelated"));
    expect(count()).toBe(restored);
    pane.scrollTop = 96;
    fireEvent.scroll(pane);
    expect(probe.scroll.get(id)?.diff.top).toBe(96);
    view.unmount();
  });
});
