// A proof as a hashinal: HIP-412 metadata that any wallet shows, with the proof itself inside.
import { COMPACT } from "./bundle.js";
import { base64, hash32, reject, sha256 } from "./util.js";

const COLORS = ["#8259ef", "#2d84eb", "#3ec878", "#e8b93b"];

/** A picture that the proof decides: the same proof always gives the same one. */
export function card(bundle) {
  const bits = sha256("HashProve/card-v1\0", bundle.compact);
  const cells = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 4; x++) {
      const byte = bits[y * 4 + x];
      if (byte & 1) continue;
      const look = `fill="${COLORS[(byte >> 1) & 3]}" opacity="${0.45 + ((byte >> 3) & 3) * 0.18}"`;
      for (const column of [x, 7 - x]) cells.push(`<rect x="${140 + column * 40}" y="${92 + y * 40}" width="36" height="36" rx="8" ${look}/>`);
    }
  }
  const line = (y, size, fill, value, font = "ui-sans-serif,system-ui,sans-serif") =>
    `<text x="300" y="${y}" font-family="${font}" font-size="${size}" fill="${fill}" text-anchor="middle">${value}</text>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><rect width="600" height="600" fill="#0d0f14"/>` +
    line(56, 22, "#f2f4f8", "HashProve") +
    cells.join("") +
    line(474, 34, "#f2f4f8", bundle.verdict) +
    line(512, 16, "#9aa3b2", `model ${bundle.commitment.slice(0, 16)}…`, "ui-monospace,monospace") +
    line(538, 16, "#9aa3b2", `input ${bundle.input.slice(0, 16)}…`, "ui-monospace,monospace") +
    `</svg>`
  );
}

/** @param shown what the owner chose to reveal: { request, reply } as files, or nothing */
export function certificate({ bundle, program, name, image, mime, model, shown }) {
  return JSON.stringify({
    name: name ?? `HashProve ${bundle.input.slice(0, 8)}`,
    creator: "HashProve",
    description:
      "A zero-knowledge proof that one committed AI model gave one reply. " +
      "Anybody can check it: the proof is in this file, under properties.hashprove.",
    image,
    type: mime,
    format: "HIP412@2.0.0",
    attributes: [
      { trait_type: "Verdict", value: bundle.verdict },
      { trait_type: "Model commitment", value: bundle.commitment },
      { trait_type: "Input digest", value: bundle.input },
    ],
    properties: {
      hashprove: {
        v: 1,
        program,
        proof: bundle.compact.toString("base64"),
        ...(model && { model }),
        ...(shown && { request: shown.request.toString("base64"), reply: shown.reply.toString("base64") }),
      },
    },
  });
}

export function parseCertificate({ mime, file }) {
  let h;
  try {
    h = mime === "application/json" && JSON.parse(file.toString("utf8"))?.properties?.hashprove;
  } catch {
    h = null;
  }
  const proof = base64(h?.proof);
  if (h?.v !== 1 || proof?.length !== COMPACT) reject("this hashinal carries no HashProve proof");
  const shown = (v) => base64(v) ?? undefined;
  return { compact: proof, program: hash32(h.program, "the certificate's program"), request: shown(h.request), reply: shown(h.reply) };
}
