import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { retainReviewReads } from "@/features/review-windows/review-read-retention";

it("retains replacement query after observer-added subscriber replaces the original", () => {
  const client = new QueryClient();
  const cache = client.getQueryCache();
  const key = ["repo", "/synthetic/repo", "pr", "upstream", 1, "diff"];
  let replaced = false;
  const replacementListener = cache.subscribe((event) => {
    if (event.type === "observerAdded" && !replaced) {
      replaced = true;
      cache.remove(event.query);
      client.setQueryData(key, "replacement");
    }
  });
  const release = retainReviewReads(client, "/synthetic/repo", 1);
  client.setQueryData(key, "original");
  const q = cache.find({ queryKey: key, exact: true });
  expect(q?.getObserversCount()).toBe(1);
  release();
  expect(q?.getObserversCount()).toBe(0);
  replacementListener();
  client.clear();
});
it("retains exact custom hash without creating default alias", () => {
  const client = new QueryClient();
  const cache = client.getQueryCache();
  const key = ["repo", "/synthetic/repo", "pr", "upstream", 1, "diff"];
  const q = cache.build(client, {
    queryKey: key,
    queryHash: "test-custom-hash",
  });
  const release = retainReviewReads(client, "/synthetic/repo", 1);
  expect(cache.getAll()).toEqual([q]);
  expect(q.getObserversCount()).toBe(1);
  release();
  expect(q.getObserversCount()).toBe(0);
  client.clear();
});

it("ignores stale added and removed notifications when earlier subscribers replace a query", () => {
  const client = new QueryClient();
  const cache = client.getQueryCache();
  const key = ["repo", "/synthetic/repo", "pr", "origin", 2, "timeline"];
  let replaceAdded = true,
    replaceRemoved = false;
  const stop = cache.subscribe((event) => {
    if (event.type === "added" && replaceAdded) {
      replaceAdded = false;
      cache.remove(event.query);
      client.setQueryData(key, "replacement on add");
    }
    if (event.type === "removed" && replaceRemoved) {
      replaceRemoved = false;
      client.setQueryData(key, "replacement on remove");
    }
  });
  const release = retainReviewReads(client, "/synthetic/repo", 2);
  client.setQueryData(key, "original");
  const current = cache.find({ queryKey: key, exact: true });
  expect(current?.getObserversCount()).toBe(1);
  if (!current) throw Error("missing original query");
  replaceRemoved = true;
  cache.remove(current);
  const next = cache.find({ queryKey: key, exact: true });
  expect(next).not.toBe(current);
  expect(next?.getObserversCount()).toBe(1);
  expect(current.getObserversCount()).toBe(0);
  release();
  expect(next?.getObserversCount()).toBe(0);
  stop();
  client.clear();
});
