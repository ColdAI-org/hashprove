# hashprove.dev

The website of HashProve. It is plain HTML, CSS and JavaScript: no framework and no tracker. Nothing is loaded from somebody else,
except on `/seal`, and there only once a visitor connects a wallet. On Cloudflare Pages it costs nothing, however many people visit it.

| Page | What it is for |
| --- | --- |
| `/` | Checks proofs and receipts in the visitor's own browser, and shows how to seal a text and how to start |
| `/seal` | Seals a text with HashPack, a wallet app, and shows how to get HashPack on a phone or in Chrome. The visitor pays Hedera's fee |
| `/ants` | The rules of the reward token, and how to earn it |
| `/fund#0.0.12345` | For paying HBAR into one's own account by card. The command `hashprove account` links to it |
| `/film` | The film, two minutes. No page links to it, and it asks search engines to leave it out: people get the link from us |
| `/privacy` | Who sees what |
| `/llms.txt`, `/llms-full.txt` | For AI agents: the rules first, then all commands and formats |
| `/example.bin` | The proof from the first screen |

## Run it

You need Node.js 22.15 or later. The site uses the code and the libraries of the project around it. So install those first, once, in the
folder above this one:

```sh
npm ci --ignore-scripts        # exactly the versions in package-lock.json
```

Then run these in this folder:

```sh
npm ci --ignore-scripts        # the site has a list of its own
npm run dev                    # serves the site at http://localhost:4321, and builds it again after a change
npm run build                  # writes the finished site into dist/
npm test                       # see below
```

`npm run dev` sends the same headers as the real server, so a page that breaks the security policy breaks here too.

## The check is not a copy

`checker/run.js` calls `../src/check.js` and `../src/text.js`, and esbuild bundles them for browsers. `checker/node/` has small
stand-ins for the parts of Node.js that `src` uses, such as `node:crypto`. So the page and the command line cannot disagree, and
`npm test` asks both about every kind of proof: real ones, broken ones, receipts, public records, hashinals, and mirror
nodes that lie. Only the mathematics of the zero-knowledge proof comes from elsewhere: from Succinct's package, as on the command line.

The lists of commands come from `hashprove help`, and the results that the pages show come from a real run. `npm test` compares
every other command on the pages and in both llms files with that help text. After a change in `../src`, build the site again.

## At launch

Everything that changes is in **`config.js`**. While a value says "not yet", the pages say so too. Fill in what is true, run
`npm test` and `npm run build`, and put the site online again, see below.

| Value | When to fill it in |
| --- | --- |
| `contact` | **Before anything else.** The privacy page shows a gap where your name, your address and your e-mail belong. The build says so too |
| `npm` | Once the package is published under the name `hashprove`. Until then, all commands on the pages say "From launch", and the site warns people not to install a package with that name, because it would be somebody else's |
| `walletconnect` | It is there. For another address than `hashprove.dev`, you need a number of your own, see below. With `null`, `/seal` shows what it will do and says "From launch" |
| `untried` | The list of known limits on the first page names it. Take out what you have tried, and write `null` when nothing is left |
| `github`, `security`, `audit` | Once they exist |
| `contract`, `ants.contract`, `ants.token` | Never by hand. The site takes them from `../deployments/mainnet.json`, which the commands `deploy` and `mine launch` write |

The site can go online before the contracts, because checking and sealing do not need them. Until the contracts are there, the header says
"You can check and seal now. The rest comes at launch."

## Put it on Cloudflare Pages

Run these in this folder. Wrangler is Cloudflare's own tool. The first two are only for the first time. The first one opens your browser,
so that you can sign in. The second one makes the project. Without `--force`, Wrangler may make a Worker, which is Cloudflare's newer
product, and this website is built for Pages.

```sh
npx wrangler login
npx wrangler pages project create hashprove --production-branch main --force
```

```sh
npm run build
npx wrangler pages deploy dist --project-name hashprove --branch main
```

1. In the Cloudflare dashboard, open **Workers & Pages**, then the project, then **Custom domains**, then **Set up a custom
   domain**, and enter `hashprove.dev`. If the domain is in the same Cloudflare account, Cloudflare makes the DNS record by itself.
2. Open `https://hashprove.dev`, press **Check a real proof**, then **Change a byte**. The first has to pass, and the second to
   fail.

To update the site, run the last two commands again.

The free plan is enough. Pages cost nothing. [`functions/api/card.js`](functions/api/card.js) is the only part that runs on a server,
and only while somebody is about to pay by card. The free plan allows 100,000 such calls a day. After that, the page shows the number
to paste until the next day, and Cloudflare sends no bill.

## Let people seal with HashPack

`/seal` talks to HashPack through WalletConnect. That is free, but the website needs a number there. The one in `config.js` is only for
`hashprove.dev`. If you run this website under another address, get a number of your own:

1. Sign in at [dashboard.walletconnect.com](https://dashboard.walletconnect.com), and create a project for an app, not for a wallet.
2. Open **Configurations**, then **Domains**, then **Add domain**, and enter your address without `https://`. Then no other website can
   use your number. A change can take 15 minutes. `localhost` always works.
3. Copy the **project ID**, 32 digits and letters, into `config.js` as `walletconnect`. It is no secret: every visitor's browser gets it.
4. Run `npm test` and `npm run build`, and put the site online again. Then seal a text of your own, once with Chrome and once with a phone.

Four things must stay as they are:

- **`@walletconnect/sign-client` stays at 2.21.8.** It is the last version under the Apache License 2.0. Newer ones have a licence with
  conditions that an open-source project cannot pass on. So never run `npm audit fix --force` here: it would install a newer one.
- **`overrides` in `package.json`** replaces two old packages below it that have known flaws.
- **The guard in `client/wallet.js`** lets only one attempt to connect run at a time. Without it, version 2.21.8 freezes the page after
  about 15 seconds when a firewall blocks WalletConnect's server. `test/seal.test.mjs` tries that.
- **The second rule in `static/_headers`** lets `/seal`, and no other page, talk to WalletConnect.

## Let people pay by card in one click

Without this, `/fund` shows people their account number, and they paste it at MoonPay. With it, MoonPay's page opens with the number
already filled in. You need a partner account at MoonPay that is approved for real payments.

1. At MoonPay, copy your live **publishable key** and your live **secret key**.
2. In the Cloudflare dashboard, open the project, then **Settings**, then **Variables and Secrets**, then **Add**. Add the first key as
   `MOONPAY_KEY` and the second one as `MOONPAY_SECRET`, both as secrets. They stay at Cloudflare, and never go into this folder.
3. Put the site online again, as above. Cloudflare uses a new secret only after that.
4. Open `/fund#` with the number of your own account after the `#`. You should see the button **Go on to MoonPay**. MoonPay's page has
   to show your number.

Do not upload `dist/` by drag and drop: Cloudflare leaves out the function then.

`/fund` says that the Ecosystem Fee is $0.00. That is true only while the partner fee in your MoonPay account is zero.

## In the dashboard

Two things in the dashboard have to stay **off**, because both add a script or a cookie to the pages, and the footer says
that there are none: **Web Analytics** (in the project, under Metrics) and **Bot Fight Mode** (in the domain, under
Security).

The project is also reachable at `PROJECT.pages.dev`. To send that address to the real one, add a list under **Bulk
Redirects**: from `PROJECT.pages.dev` to `https://hashprove.dev`, 301, with "Preserve query string", "Subpath matching",
"Preserve path suffix" and "Include subdomains". Then make a rule that uses the list.

## Send www.hashprove.dev to hashprove.dev

Without this, people who type `www.` in front find nothing. In the domain `hashprove.dev`:

1. Under **DNS**, add a record of the type A, named `www`, with the address `192.0.2.1`, **Proxied**. Nothing runs at that address.
   Cloudflare answers before anybody gets there.
2. Under **Rules**, then **Redirect Rules**, make a rule with the custom filter expression `(http.host eq "www.hashprove.dev")`.
   Type: **Dynamic**. Expression: `concat("https://hashprove.dev", http.request.uri.path)`. Status: **301**. Switch on
   "Preserve query string".
3. Check it: `curl -I https://www.hashprove.dev/ants` has to show `location: https://hashprove.dev/ants`.

## What is where

| | |
| --- | --- |
| `pages/` | What the pages say. `parts.js` has what several pages share |
| `client/` | The style sheet, and one script for each part: `example.js` for the first screen, `own.js` for the visitor's own proof or receipt, `fund.js`. `words.js` turns every result into a sentence |
| `client/seal.js` | The page `/seal`. `sealing.js` has the steps of a seal, `ledger.js` looks things up on Hedera, `transaction.js` writes what HashPack signs, `hashpack.js` finds HashPack, and `wallet.js` is WalletConnect. A browser loads `wallet.js` only when somebody connects |
| `checker/` | The check itself, see above. A browser loads it only when somebody is about to use it |
| `bars.js`, `regions.js` | How a hash looks as 32 bars, and what each byte of a proof is for |
| `film/` | The captions and the first picture of the film. The film itself, `hashprove-film.mp4` (21 MB), is not in the repository. If you do not have it, save it from [hashprove.dev/film](https://hashprove.dev/film) into this folder before you build. Without it, the build leaves out `/film` and says so: do not put that build online, because people have the link |
| `functions/` | The links to MoonPay, see above. Cloudflare runs this, and `dist/` does not contain it |
| `static/` | Copied as it is: icons, the picture for social networks, and `_headers` with the security policy |
| `fonts/` | Barlow and Geist Mono, cut down to the characters that the site uses. `make.py` does that. `OFL.txt` is their licence |
| `charcoal/` | The grain of the paper and of filled areas. `node charcoal/make.mjs` draws both again |
| `pictures/` | `node pictures/make.mjs PATH_TO_CHROME` draws the icons and the social picture again |

The look is the same as in the launch film: charcoal on paper, one line, and no colour except on the $ANTS coin.
