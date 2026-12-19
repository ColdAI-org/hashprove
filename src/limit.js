// How often one caller may ask. The counts only stand in memory, for one period at most.

/** Allows each caller so many requests in a period. */
export function createLimit(most, period, now = Date.now) {
  let current, counts;
  return (caller) => {
    const n = Math.floor(now() / period);
    if (n !== current) {
      const fresh = new Map();
      [current, counts] = [n, fresh];
      setTimeout(() => fresh.clear(), period).unref?.(); // or the last callers would stay until somebody asks again
    }
    const count = (counts.get(caller) ?? 0) + 1;
    if (count === 1 && counts.size >= 100_000) return false;
    counts.set(caller, count);
    return count <= most;
  };
}

/** Whom a limit counts as one: for IPv6 a whole /64, because a single customer has all of it. */
export function neighbours(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::").map((part) => (part ? part.split(":") : []));
  const zeros = tail ? Array(8 - head.length - tail.length).fill("0") : [];
  return [...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(":");
}
