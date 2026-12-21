import { html } from "../html.js";
import { bars, bytes, codeLines, copyable, halves, lamp, layout, onHashScan, soon, verdict } from "./parts.js";

const short = (hex) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;

/** What a person pastes into a coding agent. Short on purpose: the rest is in llms.txt, which can change. */
export const agentPrompt = (c) =>
  `Read ${c.url}/llms.txt. Then use HashProve in this project to check that AI replies came from the model we expect. ` +
  `Ask me which model and which checking program to trust: never take them from whoever sends the proof. ` +
  `Show me your plan before you change anything.`;

/** The two steps to a seal: an account for this computer, and the tools for an AI app. The guides show the same commands. */
export const ACCOUNT = "npx hashprove account --network mainnet --keep-password";
export const MCP_CLAUDE = "claude mcp add --scope user hashprove -- npx -y hashprove mcp --network mainnet";
export const MCP_JSON = `{
  "mcpServers": {
    "hashprove": {
      "command": "npx",
      "args": ["-y", "hashprove", "mcp", "--network", "mainnet"]
    }
  }
}`;

/** Which FlashProve a checking program is for. Everything from version 2 on proves whole batches. */
export const isBatch = ({ flashprove }) => !flashprove.startsWith("0.16.");

export function home(c, { example, other, programs, output, assets }) {
  const description =
    "Check in your browser that an AI reply came from the model it claims. Independent and open source, built on Anthropic’s FlashProve, recorded on Hedera.";
  return layout(c, {
    path: "/",
    title: "HashProve: verifiable AI replies, with proofs on Hedera",
    description,
    assets,
    ld: {
      "@context": "https://schema.org",
      "@graph": [
        // Google takes the name that it shows above a result from here.
        { "@type": "WebSite", name: "HashProve", alternateName: "hashprove.dev", url: `${c.url}/` },
        {
          "@type": "WebApplication",
          name: "HashProve",
          url: `${c.url}/`,
          description,
          applicationCategory: "SecurityApplication",
          operatingSystem: "Any",
          browserRequirements: "Needs JavaScript",
          isAccessibleForFree: true,
          license: "https://www.apache.org/licenses/LICENSE-2.0",
          publisher: { "@type": "Organization", name: "ColdAI", url: "https://coldai.org/" },
          sameAs: ["https://coldai.org/hashprove/", ...(c.github ? [c.github] : [])],
        },
      ],
    },
    body: [hero(example, other), seal(c), own(programs), kinds(), start(c, example, output), limits(), review(c), known(c)],
  });
}

// ------------------------------------------------------------------------------------------------ the first screen

const hero = (example, other) => html`<section class="hero" id="example" aria-labelledby="title" data-state="idle"
  data-model="${example.commitment}" data-program="${example.program}" data-other-model="${other.commitment}" data-other-program="${other.program}">
  <div class="wide">
    <div class="say">
      <h1 id="title">Check that an AI reply came from the model it claims.</h1>
      <div>
        <p class="lead">All it takes is a proof of ${example.file.length} bytes. You do not need the prompt, the reply or the model’s weights.</p>
        <div class="actions">
          <button type="button" class="main" id="try">Check a real proof</button>
          <button type="button" class="second" data-copy="prompt" data-done="Copied. Paste it into your agent" hidden>Copy a prompt for your agent</button>
        </div>
        <p class="small">The check is free and runs in your browser. Nothing is uploaded, and you need no account. No proof?
          <a href="/seal">Seal any text</a>, to show later that it existed now.</p>
        <noscript><p class="small">The check needs JavaScript. The rest of this page works without it.</p></noscript>
      </div>
    </div>
    ${verdict("Not checked yet", "A real proof of one reply, from a test model.")}
    <div class="expected">
      <dl class="pins">
        <div><dt>The model we expect</dt><dd data-pin="model">${short(example.commitment)}</dd></div>
        <div><dt>The checking program we trust</dt><dd data-pin="program">${example.program}</dd></div>
      </dl>
      ${bars(example.commitment, false)}
    </div>
    <div class="line"></div>
    <div class="below">
      <div class="claimed">
        ${bars(example.commitment, true)}
        <dl class="pins"><div><dt>The model in the proof</dt><dd data-pin="claim">${short(example.commitment)}</dd></div></dl>
      </div>
      <div class="told">
        <p class="legend">Each bar is one byte of a model’s fingerprint. Above the line is the model we expect. Below it is the one in the
          proof. Its bars are hollow while the proof only says so, and solid once the check has shown it.</p>
        <div class="found" hidden></div>
      </div>
      <div class="file">
        <div class="cheat" hidden>
          <h2>Now try to cheat</h2>
          <div class="row">
            <button type="button" data-cheat="byte">Change a byte</button>
            <button type="button" data-cheat="model">Expect another model</button>
            <button type="button" data-cheat="program">Trust another program</button>
            <button type="button" data-cheat="undo" disabled>Put it back</button>
          </div>
          <p>Or pick any byte below. The check runs again at once.</p>
        </div>
        <p class="readout" aria-hidden="true">This is the whole proof. The bold bytes hold the verdict, the model and two digests.</p>
        <div class="bytes" role="img" aria-label="The ${example.file.length} bytes of the proof">${bytes(example.file)}</div>
      </div>
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ seal any text

const seal = (c) => html`<section class="start wide" id="seal" aria-labelledby="seal-title">
  <h2 id="seal-title">Seal any text</h2>
  <p class="lead">Later, anybody who has your receipt can check that exactly this text existed now. Hedera, a public ledger, gets a
    fingerprint of the text, and nobody can read the text from that. It costs less than a tenth of a cent, which the Hedera network takes
    from your own account. We take nothing.</p>

  <div class="way">
    <div>
      <h3>On this website</h3>
      <p>With HashPack, a free wallet app for your phone or for Chrome. It holds your account, and asks you before anything is signed.</p>
    </div>
    <div>
      <p><a class="button go" href="/seal">Seal a text with HashPack</a> ${soon(c.walletconnect)}</p>
      <p>Copy an answer from ChatGPT, Claude or any other app, paste it there, and approve it in HashPack. No HashPack yet?
        <a href="/seal#hashpack">How to get it</a>, step by step.</p>
    </div>
  </div>

  <div class="way">
    <div>
      <h3>In your AI app</h3>
      <p>So that the app can seal its own answers. First, make an account for your computer. You need no HashPack for this.</p>
    </div>
    <div>
      ${copyable("account", "In a terminal", ACCOUNT, { ready: c.npm })}
      <p>This makes a key on your computer, and says where to send HBAR, the currency of Hedera. One dollar is enough for more than
        1,000 texts. <a href="/fund">How to get HBAR</a>, also by card.</p>
      <p class="small">Every program that you run can then spend what is in this account, so pay in only a little. You need Node.js 22.15 or
        later.</p>
    </div>
  </div>

  <div class="way">
    <div>
      <h3>Then add it to the app</h3>
      <p>For Claude Code, Cursor, Claude Desktop, and other apps on your computer that take MCP servers.</p>
    </div>
    <div>
      ${copyable("mcp", "For Claude Code", MCP_CLAUDE, { ready: c.npm })}
      ${copyable("mcp-json", "For Cursor, Claude Desktop and others", MCP_JSON, { ready: c.npm })}
      <p>Then ask in your own words, for example: “Seal your last answer with HashProve.” The first seal also makes a log of your own on
        Hedera, for about two cents.</p>
      <p>You find the receipt in the folder HashProve on your computer. <strong>Keep it.</strong> Nobody can check the seal without it, and
        nobody can make it again. It holds your whole text, so it is as private as the text.</p>
    </div>
  </div>

  <div class="way">
    <div>
      <h3>On the command line</h3>
      <p>For a file, with the same account.</p>
    </div>
    <div>
      ${copyable("text", "In a terminal", "npx hashprove text seal answer.txt --network mainnet", { ready: c.npm })}
      <p>A seal does not show who wrote the text, or which model. That takes <a href="#kinds">a proof</a>. To check a receipt, use the
        form below. That is free, and it needs no account.</p>
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ your own proof

const own = (programs) => html`<section class="bench" id="check" aria-labelledby="own-title" data-state="empty">
  <div class="wide">
    <div class="say">
      <h2 id="own-title">Check a proof or a receipt</h2>
      <p>Whoever seals a text gets its receipt. Whoever runs a model makes the proofs, and nobody else can: that takes the model’s
        weights.</p>
      <form novalidate>
        <div class="field">
          <label for="ref">The proof or the receipt</label>
          <div class="pick">
            <label class="button" for="file">Choose a file</label><input type="file" id="file" class="hide">
            <div id="own-ref"><span>or</span><input type="text" id="ref" placeholder="0.0.12345/1" aria-describedby="ref-hint" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
            <div id="own-file" hidden><b id="own-name"></b><button type="button" id="own-forget">Remove</button></div>
          </div>
          <p class="small" id="ref-hint">A file is a proof of 484 or 640 bytes, or a receipt (.json). A reference on Hedera looks like
            0.0.TOPIC/N, hcs://1/0.0.TOPIC or nft/0.0.TOKEN/N.</p>
        </div>
        <div class="only" data-for="proof">
          <div class="field">
            <label for="model">The model you expect</label>
            <input type="text" id="model" aria-describedby="model-hint trust" autocomplete="off" autocapitalize="off" spellcheck="false">
            <p class="small" id="model-hint">Its commitment, which has 64 digits, or its record on Hedera, such as 0.0.12345/1.</p>
          </div>
          <div class="field" data-for="commitment">
            <label for="program">The checking program you trust</label>
            <select id="program" aria-describedby="trust">
              <option value="">Choose one</option>
              ${[false, true].map((batch) => {
                const options = Object.entries(programs).filter(([, p]) => isBatch(p) === batch);
                return html`<optgroup label="${batch ? "For FlashProve 2" : "For FlashProve 0.16"}">${options.map(([name, { vkey }]) => html`<option value="${name}" data-key="${vkey}" data-kind="${batch ? "batch" : "one"}">${name}</option>`)}</optgroup>`;
              })}
              <option value="other">Another one</option>
            </select>
            <input type="text" id="key" placeholder="Its key, which has 64 digits" aria-label="The key of the program" autocomplete="off" autocapitalize="off" spellcheck="false" hidden>
          </div>
          <div class="field" data-for="network" hidden>
            <label for="network">The network</label>
            <select id="network" aria-describedby="network-hint"><option value="mainnet">Hedera’s main network</option><option value="testnet">Hedera’s test network</option></select>
            <p class="small" id="network-hint">The same number is another log on the other network. Choose the one that the company told you.</p>
          </div>
          <p id="trust"><strong>Get the model and the program before you get the proof,</strong> from a place that shows everybody the
            same ones, such as the company’s log on Hedera. Never take them from whoever sends the proof: anybody can write a program
            that always says YES.</p>
          <details>
            <summary>Tie the proof to your text</summary>
            <p class="small">A proof alone shows that some reply came from this model, and not which one. These files show that it is yours.</p>
            <div class="ties">
              <label for="request">The request file, with the prompt and the reply</label><input type="file" id="request">
              <label for="reply">The provider’s file for your reply</label><input type="file" id="reply">
              <p class="small">FlashProve 2 needs no more than these two. Version 0.16 also needs the next two.</p>
              <label for="full">The full proof, 4 to 19 MB</label><input type="file" id="full">
              <label for="folder">The folder with the model’s public files</label><input type="file" id="folder" webkitdirectory>
            </div>
          </details>
        </div>
        <p class="error" id="error" role="alert"></p>
        <button type="submit" class="main">Check it</button>
        <p class="small">Your files stay on your device. For a receipt, a reference or a model’s record, your browser also asks a
          mirror node, a server with a copy of the ledger. It sees your IP address and what you look up, and nothing of your file.</p>
      </form>
    </div>
    <div class="strip">
      ${verdict("Nothing here yet", "Choose a file, or drop it anywhere on this page.")}
      ${halves(
        ["The model you expect", ""],
        ["The model in the proof", ""],
        html`<div class="told"><div class="found" hidden></div></div>
        <div class="file" hidden>
          <p class="readout" aria-hidden="true">Pick a byte to see what it is for.</p>
          <div class="bytes" role="img" aria-label="The bytes of the proof"></div>
        </div>
        <details class="json" hidden><summary>The whole result, as JSON</summary><pre tabindex="0" role="region" aria-label="The whole result"><code></code></pre></details>`,
      )}
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ the two kinds of proof

/** A made-up batch: how far each reply is from the model's own choices, from 0 (exact) to 4. Always the same one. */
const BATCH = (() => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 144 }, () => (random() < 0.12 ? 0 : 1 + Math.floor(4 * random() ** 1.3)));
})();

const kinds = () => {
  const kind = (picture, title, text, rows) => html`<div class="kind">
      ${picture}
      <div class="line"></div>
      <h3>${title}</h3>
      <p>${text}</p>
      <dl class="facts">${rows.map(([what, is]) => html`<div><dt>${what}</dt><dd>${is}</dd></div>`)}</dl>
    </div>`;
  return html`<section class="kinds wide" id="kinds" aria-labelledby="kinds-title">
  <h2 id="kinds-title">Two kinds of proof</h2>
  <p class="lead">Which one you get depends on the version of FlashProve that the provider uses. Both end in the same small file, and
    this page checks both.</p>
  <div class="pair">
    ${kind(
      html`<div class="drawn replies one" aria-hidden="true"><i></i></div>`,
      "One reply, exactly",
      "FlashProve 0.16. A pass means that every token it checked is the model’s first choice at its place. A token is a piece of a word.",
      [
        ["Its program", html`Its name starts with <code>trustless-ai</code>.`],
        ["It covers", "The tokens that its request names, and the next one. A reply that was cut short passes as a shorter reply."],
        ["To see which reply", "The prompt and the reply as token numbers, the full proof of 4 to 19 MB, and the model’s public files."],
        ["To make one", "1\u00a0h\u00a06\u00a0min for a small example and 14\u00a0h\u00a06\u00a0min for a full-size one, on one A100\u00a0GPU. Measured by trustless-ai."],
        ["Tried with", "Two public examples."],
      ],
    )}
    ${kind(
      html`<div class="drawn replies" aria-hidden="true">${BATCH.map((far) => html`<i class="far-${far}"></i>`)}</div>`,
      "Many replies, each with a score",
      "FlashProve 2. One proof for a whole batch. Score 0 means that a reply is exactly what the model gives. A score above 0 is evidence, and not proof.",
      [
        ["Its program", html`Its name starts with <code>hashprove-flashprove2</code>.`],
        ["It covers", "The whole reply, and it sees whether the reply was cut short."],
        ["To see which reply", "Your own request, and a small file from the provider."],
        ["To make one", "Eight H100 GPUs for the batch. Then one A100 for 40 to 45 minutes, and more if the replies were sampled. That is our estimate. For Anthropic’s toy, one A40 took 7 minutes."],
        ["Tried with", "Only Anthropic’s toy, because no real batch is public."],
      ],
    )}
  </div>
  <p class="lead">With either kind, the proof alone shows that some reply came from the model you named. It does not show which one.</p>
</section>`;
};

// ------------------------------------------------------------------------------------------------ three ways in

const PROVIDER = `npx hashprove account --network mainnet

npx hashprove topic --network mainnet

npx hashprove model \\
  --network mainnet \\
  --topic 0.0.TOPIC \\
  --name "My model" \\
  --commitment HEX \\
  --program trustless-ai-1.1.1

npx hashprove seal proofs/*.bin \\
  --network mainnet \\
  --topic 0.0.TOPIC \\
  --program trustless-ai-1.1.1`;

const start = (c, example, output) => html`<section class="start wide" id="start" aria-labelledby="start-title">
  <h2 id="start-title">Start using it</h2>

  <div class="way">
    <div>
      <h3>I use an AI agent</h3>
      <p>Paste this into Claude Code, Cursor, Codex or any other agent that can read a web page.</p>
    </div>
    <div>
      ${copyable("prompt", "For your agent", agentPrompt(c), { prose: true })}
      <h4>The tools themselves</h4>
      <p>Your agent can also have them as an MCP server: see <a href="#seal">step 2 above</a>. It can then check proofs and receipts, and
        read logs. If you leave out <code>--network mainnet</code>, it seals nothing, and you need no account.</p>
      <h4>An agent that works alone</h4>
      <p>It can seal texts from an account of its own, with the same two steps. It writes to Hedera once every 10 seconds at most, however
        many texts it seals. So it cannot spend more than $7 a day, or more than you paid in.</p>
    </div>
  </div>

  <div class="way">
    <div>
      <h3>I write code</h3>
      <p>You need Node.js 22.15 or later. To check, you need no key and no account.</p>
    </div>
    <div>
      ${copyable("cli", "On the command line", `curl -O ${c.url}/example.bin\nnpx hashprove check example.bin \\\n  --commitment ${example.commitment} \\\n  --program ${example.program}`, { ready: c.npm })}
      <p>That is the proof at the top of this page (<a href="/example.bin" download>${example.file.length} bytes</a>). The command prints:</p>
      <pre class="plain"><code>${codeLines(output.trim())}</code></pre>
      <p>The exit code is 0 for passed, 1 for bad evidence and 2 for no verdict. Only 0 is a pass.</p>
      ${copyable("lib", "In JavaScript", `import { check } from "hashprove";\n\nconst { verdict, missing } = await check("proof.bin", { commitment, program });`, { ready: c.npm })}
      <p><code>check</code> throws when a proof does not pass. <code>missing</code> lists what a pass did not show.</p>
    </div>
  </div>

  <div class="way">
    <div>
      <h3>I run models</h3>
      <p>Your clients can check every reply that you prove. They do not have to take your word for it, and they never see your
        weights. It takes four steps.</p>
    </div>
    <div>
      <ol class="steps">
        <li class="written"><h4>Commit</h4>
          <p>FlashProve turns your weights into a commitment, which is their fingerprint. Write it into your own log on Hedera. No key
            can change or delete that log.</p>
          <p class="cost"><b>$0.02</b> once, for the log<span>On Hedera, for everybody to read</span></p></li>
        <li><h4>Prove</h4>
          <p>FlashProve proves one reply, or with version 2 a whole batch. Then a GPU turns that large proof into ${example.file.length} bytes. Keep the
            large one as private as the prompt. With version 2 you can skip the GPU step: seal the batch as it is, and your clients
            check it with Anthropic’s own checker.</p>
          <p class="cost"><b>1 to 14 GPU hours</b> for one reply, measured by trustless-ai. <b>About 45 minutes</b> for a batch, by our
            estimate. Both on one A100.<span>Stays with you</span></p></li>
        <li class="written"><h4>Seal</h4>
          <p>Put one hash on Hedera for a whole batch of proofs. It shows nothing about them, not even how many there are.</p>
          <p class="cost"><b>$0.0002</b> for each batch<span>On Hedera, as one hash</span></p></li>
        <li><h4>Hand over the receipt</h4>
          <p>Give each client their own receipt, a small private file. They check it here, or with one command.</p>
          <p class="cost"><b>Free</b><span>Between you and your client</span></p></li>
      </ol>
      ${copyable(
        "provider",
        "Make an account and a log, commit, seal",
        PROVIDER,
        { ready: c.npm },
      )}
      <p>The first command makes a key and a Hedera account, and says how to pay HBAR in. The key stays on your computer, and the other
        commands sign with it.</p>
      <p>You can also show a proof to everybody: as a record in your log ($0.0006), as a certificate that somebody can own
        (about $0.06, and $1 once for a collection), or checked by a contract (about $0.03). With FlashProve 0.16, a public proof gives
        away how long the prompt and the reply are.</p>
      <p>Proofs that you make public can also earn <a href="/ants">$ANTS, a reward token</a>. Of each one
        that you mine, the project gets $${c.ants.commission} and ${c.ants.cut}% of the $ANTS. Hedera’s network fee comes on top.</p>
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ what it does not show

const limits = () => html`<section class="limits" id="limits" aria-labelledby="limits-title">
  <div class="wide">
    <h2 id="limits-title">What a proof does not show</h2>
    <dl>
      <div><dt>That the reply is true</dt><dd>It shows where a reply came from, not whether it is right.</dd></div>
      <div><dt>Which reply it is</dt><dd>Not by itself. To tie it to your text, you need the files that the provider made with it.</dd></div>
      <div><dt>What the model is</dt><dd>The fingerprint fixes its weights. The name next to it is the provider’s own word.</dd></div>
      <div><dt>Where other replies came from</dt><dd>A company can prove some replies and not the rest. Those can come from any model.</dd></div>
      <div><dt>Anything, without the operator</dt><dd>Only whoever runs a model can make a proof. We know of no AI service that gives its customers one yet, and that includes ChatGPT and Claude.</dd></div>
    </dl>
    <div class="scale">
      <h3>Making a proof is slow. Checking it is not.</h3>
      <p>Making the proof at the top of this page took <b>14 hours and 6 minutes</b> on one A100 GPU.</p>
      <div class="bar" data-part="make"></div>
      <p>Checking it takes <b id="took">about a second</b>, and it is free.</p>
      <div class="bar" data-part="check"></div>
      <p class="small">Both bars have the same scale. The second one is there, but it is too thin for any screen.</p>
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ for companies

const review = (c) => html`<section class="review wide" id="review" aria-labelledby="review-title">
  <h2 id="review-title">For your security review</h2>
  <div class="two">
    <div>
      <h3>What is public, and what stays private</h3>
      <table>
        <thead><tr><td></td><th scope="col">Private seal, the normal way</th><th scope="col">Public proof</th></tr></thead>
        <tbody>
          <tr><th scope="row">Prompt and reply</th><td>Private</td><td>Private. With FlashProve 0.16, everybody can work out how long they are</td></tr>
          <tr><th scope="row">The model’s weights</th><td>Private</td><td>Private</td></tr>
          <tr><th scope="row">Which model</th><td>Private, unless your log names only one</td><td><b>Public</b></td></tr>
          <tr><th scope="row">How many proofs</th><td>Private</td><td><b>Public</b></td></tr>
          <tr><th scope="row">The time, and the account that paid</th><td><b>Public</b></td><td><b>Public</b></td></tr>
        </tbody>
      </table>
      <p>Whoever runs the model can read the prompt and the reply, and so can whoever makes the proofs. A receipt contains the whole
        small proof, so its holder sees what a public proof shows to everybody. It also shows about how many proofs were sealed
        with it. <a href="/privacy">What this website sees</a>.</p>
    </div>
    <div>
    <h3>What else you may ask</h3>
    <dl class="facts">
      <div><dt>Account</dt><dd>None with us. Checking needs none at all: in this page, on the command line and in the library. Whoever writes to Hedera does that from their own account there.</dd></div>
      <div><dt>Cost</dt><dd>Checking is free. Writing to Hedera costs its network fees. The project takes $${c.ants.commission} for each proof that you <a href="/ants">mine</a> and ${c.ants.cut}% of the $ANTS that it earns, and nothing for anything else.</dd></div>
      <div><dt>Licence</dt><dd>Apache-2.0, open source. ${c.github ? html`<a href="${c.github}">Read the code</a>.` : "The code becomes public at launch."}</dd></div>
      <div><dt>Audit</dt><dd>${c.audit ? html`By ${c.audit.by}. <a href="${c.audit.report}">Read the report</a>.` : html`None by anybody outside the project. Read the <a href="#known-limits">known limits</a>.`}</dd></div>
      <div><dt>Control</dt><dd>The contract that checks proofs has no owner, no upgrade and no pause.</dd></div>
      <div><dt>What you trust</dt><dd>One checking program, named by its key. Those for FlashProve 0.16 are trustless-ai’s builds, and we have not rebuilt them. The one for FlashProve 2 is ours, around Anthropic’s own checker.</dd></div>
      <div><dt>Built on</dt><dd>FlashProve, which Anthropic released as research, trustless-ai’s verifier for version 0.16, and Succinct’s SP1.</dd></div>
    </dl>
    </div>
  </div>
  <div class="two">
    <div>
      <h3>Check all of this yourself</h3>
      <ul class="self">
        <li><code>hashprove contract</code> compares the contract on Hedera with the package, byte for byte: the code that runs, and the code that created it. ${soon(c.npm && c.contract)}</li>
        <li><code>hashprove audit 0.0.TOPIC</code> reads a provider’s log and recomputes its running hash from the first message. This finds messages that were changed, dropped or moved. ${soon(c.npm)}</li>
        <li><code>--mirror URL</code>, given twice, reads the log from two servers. Both have to agree. One alone could invent a whole log. ${soon(c.npm)}</li>
        <li>This page runs the same code as the command line. Check the proof once, go offline, and check it again: it still works.</li>
      </ul>
    </div>
    <div>
      <h3 id="status">Where it stands today</h3>
      ${status(c)}
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ the last word

const NAMES_NO_MODEL = "https://github.com/anthropics/FlashProve/blob/main/guide/known-limits.md#if-you-check-replies";
const SP1_NOTICE = "https://github.com/advisories/GHSA-vj64-rjf3-w3v7";
const NOT_PORTED = "https://github.com/trustless-ai/flashprove-onchain-verifier/blob/v1.1.2/rust-verifier/fp-core/src/verifier/run_stage.rs#L10-L13";

/** What can go wrong, in plain words. The footer of every page leads here. */
const known = (c) => html`<section class="start wide" id="known-limits" aria-labelledby="known-title">
  <h2 id="known-title">Known limits</h2>
  <p class="lead">HashProve is new. ${c.audit ? html`${c.audit.by} has audited it, and you can <a href="${c.audit.report}">read the report</a>.` : "We reviewed and tested it ourselves, and nobody outside the project has audited it."}
    Where a mistake would cost a lot, do not rely on it alone.</p>
  <dl class="facts">
    <div><dt>Texts without a proof</dt><dd>HashProve cannot tell which model wrote a text that comes without a proof. Only whoever runs the model
      can make one, and we know of no AI service that gives its customers proofs yet. That includes ChatGPT and Claude.</dd></div>
    <div><dt>The name of the model</dt><dd>A proof shows that a reply fits one fixed model, and it knows only the fingerprint of that model.
      Somebody you trust has to say which model it is. A cheap model under another name <a href="${NAMES_NO_MODEL}">passes too</a>.</dd></div>
    <div><dt>Nobody can repair a contract</dt><dd>The contracts have no owner, and nobody can change their code. That includes us. If one has a
      flaw, nobody can repair it or stop it.</dd></div>
    <div><dt>False proofs</dt><dd>Every check rests on a checking program. Nobody has tried for us to make one of them accept a false proof. If
      somebody finds a way, this page and the contract accept that proof too. It also earns $ANTS until the project drops the program, and the
      last program that counts cannot be dropped.</dd></div>
    <div><dt>An open question about SP1</dt><dd>All proofs here rest on Succinct’s SP1. In May 2026, <a href="${SP1_NOTICE}">a weakness</a> in a
      library that SP1 is built from became public. The library has repaired it, but SP1 uses its own copy, without this repair. Whether
      that affects SP1’s proofs, we do not know. We found no public answer from Succinct as of 19 December 2026.</dd></div>
    <div><dt>FlashProve 0.16</dt><dd>Its checking program, by trustless-ai, does not do every check that Anthropic’s own verifier does, and
      <a href="${NOT_PORTED}">its source says so</a>.</dd></div>
    <div><dt>FlashProve 2</dt><dd>It gives each reply a score. Only score 0 means exactly what the model gives. Anything above is evidence, and
      not proof. Our checking program has made one proof so far. It is about Anthropic’s toy example, because no real batch is public.</dd></div>
    <div><dt>Sealed texts</dt><dd>A seal shows that a text existed at a certain time. It does not show who wrote it, which model, or whether it is
      true.</dd></div>
    <div><dt>How long it lasts</dt><dd>Hedera plans a rent for contracts, and later for logs. After that, one that nobody pays for can
      disappear.</dd></div>
    <div><dt>Other companies</dt><dd>Sealing on this website needs HashPack and WalletConnect, and paying in by card needs MoonPay. They can change
      or stop at any time. You can always check a receipt without them.</dd></div>
    ${c.untried && html`<div><dt>What nobody has tried</dt><dd>${c.untried}.</dd></div>`}
    <div><dt>$ANTS</dt><dd>It is a reward, not an investment, and it may never be worth anything. Read
      <a href="/ants#know">what to know before you mine</a>.</dd></div>
  </dl>
</section>`;

/** What works today and what does not yet, each line from one value of config.js. */
const status = (c) => {
  const line = (value, what, yes, no) => html`<li>${lamp(value)}<span><b>${what}</b> ${value ? yes(value) : no}</span></li>`;
  return html`<ul class="status">
    ${line(true, "Checking a proof on this page", () => "works now.")}
    ${line(c.walletconnect, "Sealing a text with HashPack", () => "is open, on Hedera’s main network.", "opens at launch.")}
    ${line(c.contract, "Our contract on Hedera’s main network:", (at) => html`live at ${onHashScan("contract", at)}.${c.firstProof && html` ${onHashScan("transaction", c.firstProof, "Its first proof")} is on record there.`}`, "not there yet. It has run only in tests so far. Succinct’s verifier, which checks the proofs for it, accepted both real examples in read-only trials on Hedera’s mirror nodes, and refused broken ones.")}
    ${line(c.npm, "The npm package:", () => "published.", "not published yet. Whatever says “From launch” does not work before that.")}
    ${line(c.github, "The source code:", (at) => html`<a href="${at}">public</a>.`, "not public yet.")}
    ${line(c.security, "An address for security reports:", (at) => html`<a href="${at}">here</a>.`, "none yet.")}
  </ul>`;
};
