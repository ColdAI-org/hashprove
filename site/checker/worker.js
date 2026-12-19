// Runs checks beside the page, so that the page never freezes. One at a time: they share one file system.
import { inspect, run, runText } from "./run.js";

const jobs = { run, runText, inspect };
let last = Promise.resolve();

onmessage = ({ data: { id, job, input } }) => {
  last = last.then(async () => {
    const start = performance.now();
    try {
      const answer = await jobs[job](input);
      postMessage({ id, answer, ms: performance.now() - start });
    } catch (e) {
      postMessage({ id, error: String(e?.message ?? e) });
    }
  });
};
