// HashProve's MCP server for ChatGPT and Claude on the web, which cannot start a program on the user's computer. It checks
// sealed texts and reads providers' logs on Hedera. It seals nothing, and it leaves the proof check out: one takes 60 to 300 ms
// of computing, and Cloudflare's free plan allows 10 ms a request. It points to the checker in the browser instead.
import { createHandler } from "../../src/mcp.js";

const handler = createHandler({ proofs: false });

export const onRequest = ({ request }) => handler(request, request.headers.get("cf-connecting-ip") ?? undefined);
