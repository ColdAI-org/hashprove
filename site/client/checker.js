// Talks to the checker, which runs beside the page. It is loaded when somebody first shows interest in a check.
let worker;
let last = 0;
const waiting = new Map();

export function warmUp() {
  if (worker) return worker;
  worker = new Worker(CHECKER, { type: "module" }); // the build puts the address here
  worker.onmessage = ({ data: { id, answer, error, ms } }) => {
    const { done, fail } = waiting.get(id);
    waiting.delete(id);
    if (error) fail(new Error(error));
    else done({ answer, ms });
  };
  worker.onerror = () => {
    worker = null; // the next attempt loads it again
    for (const { fail } of waiting.values()) fail(new Error("the check did not load. Look at your connection, then try again"));
    waiting.clear();
  };
  return worker;
}

const ask = (job, input) =>
  new Promise((done, fail) => {
    waiting.set(++last, { done, fail });
    warmUp().postMessage({ id: last, job, input });
  });

/** An answer, and how many seconds it took. */
async function timed(job, input) {
  try {
    const { answer, ms } = await ask(job, input);
    return { ...answer, seconds: Math.max(ms / 1000, 0.01).toFixed(2) };
  } catch (e) {
    return { result: "no-verdict", reason: e.message };
  }
}

/**
 * What `hashprove check --json` prints for the same proof. There is one result more, "close": the proof holds, but its verdict is
 * WITHIN LIMITS. That is no pass, so `strict` has what the command line prints then.
 */
export async function run(input) {
  const strict = await timed("run", input);
  if (strict.result !== "failed" || !/^the verdict is WITHIN LIMITS/.test(strict.reason)) return strict;
  const weaker = await timed("run", { ...input, options: { ...input.options, allowWithinLimits: true } });
  return weaker.result === "passed" ? { ...weaker, result: "close", strict } : weaker;
}
/** What `hashprove text check --json` prints for the same receipt. */
export const runText = (bytes) => timed("runText", bytes);
export const inspect = async (bytes) => (await ask("inspect", bytes)).answer;
