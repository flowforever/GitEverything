import { type QueryClient, QueryObserver } from "@tanstack/react-query";

type CachedRead = {
  queryKey: readonly unknown[];
  queryHash: string;
};
type Observation = { query: CachedRead; release?: () => void };
type Lease = {
  count: number;
  observers: Map<string, Observation>;
};

function reviewIdentity(repoPath: string, number: number) {
  return JSON.stringify([repoPath, number]);
}

function readIdentity(key: readonly unknown[]) {
  if (
    key[0] !== "repo" ||
    typeof key[1] !== "string" ||
    key[2] !== "pr" ||
    typeof key[4] !== "number" ||
    !(
      key.length === 5 ||
      (key.length === 6 &&
        (key[5] === "diff" ||
          key[5] === "review-threads" ||
          key[5] === "timeline"))
    )
  )
    return null;
  return reviewIdentity(key[1], key[4]);
}

// One listener per QueryClient, not one cache-wide event fan-out per visited
// MR. Keep the exact same disabled read leases (including multiple provider
// lenses), with no new requests, polling or per-query notification work.
class ReviewReadRetention {
  private cached = new Map<string, Map<string, CachedRead>>();
  private leases = new Map<string, Lease>();
  private unsubscribe: () => void;
  private client: QueryClient;

  constructor(client: QueryClient) {
    this.client = client;
    const cache = client.getQueryCache();
    this.unsubscribe = cache.subscribe(({ type, query }) => {
      if (type === "added") this.add(query);
      if (type === "removed") this.remove(query);
    });
    for (const query of cache.getAll()) this.add(query);
  }

  private add(query: CachedRead) {
    const id = readIdentity(query.queryKey);
    // Another cache listener may synchronously replace an added query.
    if (
      id === null ||
      this.client.getQueryCache().get(query.queryHash) !== query
    )
      return;
    let bucket = this.cached.get(id);
    if (!bucket) this.cached.set(id, (bucket = new Map()));
    bucket.set(query.queryHash, query);
    const lease = this.leases.get(id);
    if (lease) this.observe(lease, query);
  }

  private remove(query: CachedRead) {
    const id = readIdentity(query.queryKey);
    if (id === null) return;
    const bucket = this.cached.get(id);
    if (bucket?.get(query.queryHash) === query) bucket.delete(query.queryHash);
    if (bucket?.size === 0) this.cached.delete(id);
    const lease = this.leases.get(id);
    const observation = lease?.observers.get(query.queryHash);
    if (lease && observation?.query === query) {
      lease.observers.delete(query.queryHash);
      observation.release?.();
    }
  }

  private observe(lease: Lease, query: CachedRead) {
    const hash = query.queryHash;
    const old = lease.observers.get(hash);
    if (old?.query === query) return;
    // Cache events are synchronous, including observerAdded/Removed. Reserve
    // this generation before subscribing so remove/add during subscription
    // cannot overwrite a replacement's disposer or retain a stale observer.
    const observation: Observation = { query };
    lease.observers.set(hash, observation);
    old?.release?.();
    const current = () =>
      lease.observers.get(hash) === observation &&
      this.client.getQueryCache().get(hash) === query;
    if (!current()) return;
    const observer = new QueryObserver(this.client, {
      queryKey: query.queryKey,
      queryHash: hash,
      enabled: false,
      notifyOnChangeProps: [],
    });
    if (!current()) {
      observer.destroy();
      return;
    }
    const release = observer.subscribe(() => undefined);
    if (current()) observation.release = release;
    else release();
  }

  retain(id: string) {
    let lease = this.leases.get(id);
    if (!lease) {
      this.leases.set(id, (lease = { count: 0, observers: new Map() }));
      for (const query of this.cached.get(id)?.values() ?? [])
        this.observe(lease, query);
    }
    lease.count += 1;
  }

  release(id: string) {
    const lease = this.leases.get(id);
    if (lease && --lease.count === 0) {
      this.leases.delete(id);
      const observations = [...lease.observers.values()];
      lease.observers.clear();
      for (const observation of observations) observation.release?.();
    }
    if (this.leases.size > 0) return false;
    this.unsubscribe();
    this.cached.clear();
    return true;
  }
}

const retention = new WeakMap<QueryClient, ReviewReadRetention>();

export function retainReviewReads(
  client: QueryClient,
  repoPath: string,
  number: number,
): () => void {
  let pool = retention.get(client);
  if (!pool) {
    pool = new ReviewReadRetention(client);
    retention.set(client, pool);
  }
  const id = reviewIdentity(repoPath, number);
  pool.retain(id);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (pool.release(id)) retention.delete(client);
  };
}
