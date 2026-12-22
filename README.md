# Ranvier Website

Ranvier’s website and investor relations (IR) materials: the product landing page, presentation decks, technical appendices, and versioned PDF releases.

- **Website:** [ranvier-network.vercel.app](https://ranvier-network.vercel.app/)
- **Current presentation:** [Read the deck](https://ranvier-network.vercel.app/checkpoint1)
- **Repository:** [junhoyeo/ranvier-website](https://github.com/junhoyeo/ranvier-website)
- **Protocol implementation:** [junhoyeo/ranvier](https://github.com/junhoyeo/ranvier)

## Hosting

Vercel serves the website and versioned presentation PDFs from this repository at `https://ranvier-network.vercel.app`.

- `/` is the Next.js App Router homepage in `src/app/(network)`. React components handle the glass hero’s ASCII field, mobile navigation, mandate simulator and sticky action bar.
- `/classic/` keeps the original Autopilot landing page in `src/app/(classic)`. The dial and simulator share React state. The homepage links to it as the classic site. Section links shared before the redesign, such as `/#ecosystem`, are forwarded to the same section at `/classic/`.
- `/network` and `/network/` redirect (307, temporary) to `/`.
- `/checkpoint1` redirects (307, temporary) to the PDF named in the redirect `destination` of `vercel.json`. It currently selects v3. When a new version ships, change that file name; the build reads it from there.
- `/app/` is built from `src/app/(dashboard)`. Its client entry loads the appropriate wallet or demo controller from `site/app/` after hydration. Each route group has an independent root layout, stylesheet and metadata.
- `npm run build` prepares generated assets in `public/` and runs `next build` to produce the deployable static export in `out/`. Pass the absolute path to **out/** to the shared market launcher. Vercel applies the redirects and preview-only API routing in `vercel.json`. The dashboard bundles, public verification worker, pinned archives, fonts and deck PDFs work without a Node server.
- Every file response carries `X-Robots-Tag: noindex`.

## Website development

- `/classic/` introduces Ranvier Autopilot. The physical dial and the simulator share a single per-trade limit. Visitors can test a 150 tUSDC order without connecting a wallet, then inspect a separate signed swap receipt. It then shows how Autopilot uses Ranvier, a shared Move runtime for DeFi apps on Bittensor. The four modules in the [ecosystem](https://ranvier-network.vercel.app/classic/#ecosystem) point to the Autopilot demo, local Native Market, payments module and supply-only lending prototype. The developer section links to local setup and source. See [Ranvier Studio](tools/studio/README.md) to rebuild the artwork.
- `/app/` opens a bilingual vault dashboard with **Overview**, **Autopilot**, **CLMM**, **Lending** and **Activity**. Use `?tab=autopilot` for the planner or `?wallet&native&tab=clmm` to open the signed market. Tabs share an in-memory login. Reloading a signed view requires signing in again. Use **Search** (⌘K or Ctrl+K) to find an action or receipt. The dashboard follows the system color scheme. The demo trend values today’s holdings at simulated daily prices; connected vaults show their current allocation instead.
- **Plan recurring buys** shows the order count, first and last times, total spend and estimated holdings before you start. Download the CSV without starting a schedule. The demo uses a fixed 45,000 tUSDC per tBTC (`DEMO_PRICE` in `site/app/plan.js`), close to the December 2026 market. The single-owner engine keeps the 80,000 that its contracts and recorded proofs use. The forecast excludes orders at or after expiry. **Run swap** opens a swap card with 25%, 50%, 75% and Max shortcuts, then a review with a live quote timer, and requires confirmation. A completed swap opens a summary with the received amount, balance changes and receipt. The demo, wallet vault, Native Market and CLMM tab share this card in `site/app/swap-view.js`. Practice activity and limits are restored in the same tab when session storage is available (up to 240 events or 96 KB). Reload pauses recurring buys. Reset clears that tab's demo. No wallet credentials are stored.
- A separate [shared test-credit launcher](https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/NATIVE_MARKET.md#share-a-disposable-local-chain) serves this build and the signed Move market together over HTTPS. Only that service enables the same-origin test market. Open **Open test market** with a test wallet on chain ID 1, get credits, set a mandate and preview a swap. The host records Move results on its local Anvil chain (31337). This ledger is not an escrow, ZK settlement or payout. Only the host needs to run the engine. The browser demo remains available without signing in.
- **MetaMask** uses a [site-specific network](https://support.metamask.com/configure/networks/how-to-change-networks/). The hosted sign-in sheet shows the current network and offers to request Ethereum Mainnet. Confirm the network switch, then sign the login message. If the wallet requires manual selection, open the connected site icon at the top right in MetaMask, choose the network, then Ethereum Mainnet. On mobile, open the link in the wallet browser. Login grants no trading permissions and sends no ETH.
- **CLMM → Pools** shows token balances, tick spacing, spot, active liquidity, price bands, TVL, volume and recent transactions. Open `/app/?tab=clmm&pool=lp` for the 0.30% pool or `?tab=clmm&pool=protected` for the 0.05% pool. Price comes from the Q64 square-root price and token ordering. The chart integrates actual liquidity by log-price band, valuing both sides in tUSDC at spot. It never treats the reserve ratio as pool price.
- **Liquidity** runs on a [separate shared Move test market](https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/NATIVE_MARKET.md#pool-analytics-and-lp-positions). Start the gateway with `--liquidity` and the matching build. Each connected owner starts with 100,000 test tUSDC and 2 test tBTC in the LP ledger. Choose a price range and deposit amount, review and sign, then increase, remove or collect in Positions. Removal makes principal collectible; **Collect** transfers that principal and fees to the LP balance. The public static build shows a labeled, read-only capture from local Move. Regenerate it from the core checkout with `uv run --offline tools/native-liquidity/capture_pools.py /absolute/website/site/app/pool-snapshot.json`.
- **Protected swaps** buy tBTC with an exact amount of tUSDC at the 0.05% tier. The maker owns this position. **Autopilot** shares the trading vault and its daily limits. Its connected CSV uses the current reference price and excludes fees and slippage. A fill by another wallet or a scheduled order can invalidate a quote.
- **Lending** needs the [host's optional Aave Move reserve](https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/NATIVE_MARKET.md#enable-the-lending-tab). Its assets, fees, delegation and Move receipts are separate. Try a cap of 400 base units, fund 500 plus 9 octas, supply 400 and withdraw 250. This leaves 150 aTokens in base units, with zero supply capacity. Revoke, recover 150, then return 500 to the local owner. **Activity** distinguishes signed Move execution, blocked actions and Anvil trading records.
- [Native Market](https://ranvier-network.vercel.app/app/?wallet&native) uses the [shared Move gateway](https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/NATIVE_MARKET.md) at `http://127.0.0.1:29817`. Sign in and authorize with chain ID 1; no Ethereum funds are needed. A signed budget, per-order cap, UTC daily cap, expiry and price tolerance apply to a single tUSDC → tBTC pool. Simulation, local credits, and escrow accounting are separate. The local scheduler can continue after logout. Stop pauses the scheduler; Revoke invalidates the grant.
- For the optional Anvil profile select chain 31337 for escrow transactions. Save a recovery card before funding. [Wallet recovery](https://ranvier-network.vercel.app/app/?recover&native) reads current rights directly from that chain; it does not use cached amounts to authorize payouts. The card carries public deployment metadata, not login credentials. Normal withdrawals have a separate EIP-712 signature; withdrawal claims become payable after proof acceptance. A freeze permanently ends trading for all owners. Private Subtensor settlement is operated by the checked CLI; this browser does not broadcast on chain 42.
- The browser checks the pinned RVNM verifier (`verify-native.wasm`) against the selected market, wallet, Move transaction and its effect. This does not verify L1 finality. Reproduce the Wasm from the core checkout's `proofs/sp1-groth16-independent-a` example `native-market`. Rebuild escrow templates with `uv run --offline tools/build-native-code-pins.py` using the matching core checkout. After `npm run build`, `npm run check:native` exercises responsive sign-in; `npm run check:native:escrow` starts its own local Anvil and API, tests decimal deposits and a signed withdrawal, then blocks the API and recovers both original token balances. Run `npm run check:native:wallet` with `RANVIER_TEST_NATIVE_API` pointing to a fresh local market whose wallet origin is `https://ranvier.test`.
- `/app/#execution` opens the signed Move execution example. The browser verifies a separate SP1 Groth16 proof over the 282-byte execution statement. The swap executes from a supplied Move parent. **Verify proof and settlement** additionally checks both signed private Subtensor transactions in blocks 781 and 786 under GRANDPA checkpoint 1024, including receipts, storage and deployed code hashes.
- [`/app/#funded`](https://ranvier-network.vercel.app/app/#funded) follows a test wallet from deposit through a denied 500 tUSDC order and an automatic 100 tUSDC buy to both withdrawals. SP1 verifies the signed Move swap. The lifecycle file records a separate check against that local Anvil chain. This run predates mirrored authorization on the reserve.
- `/app/#proof` opens a separate archived signed lab trade. **Verify proof and settlement** checks the transaction commitment, all 15 public fields and the SP1 Groth16 proof in a Web Worker, followed by the private checkpoint at 512 for blocks 32 and 290. The included proof covers policy arithmetic, not full Move execution. To independently verify the same exported public values and proof, run the Autopilot Solidity tests in the protocol repo.
- `/app/?connect` pairs a hosted page with the operator's private Move runtime. The pairing key stays in the tab until reload. No wallet key or privileged API configuration is shipped to Vercel.
- [The Blender studio](tools/studio/README.md) contains the original scene and render scripts for the vault, its three layers and all eight product icons.
- `/` covers the same product in the Arc Network layout: a centered navy hero with the Vector limit dial inside three glass orbits over a live ASCII ripple, a strip of figures from the recorded swap, an Agents section, a mandate simulator, four feature cards, a ribbed blue band with the glass mark and FAQs. The Agents section shows the Studio agent and vault in glass beside the four vaults agents can use today (Autopilot, Native Market, agent payments and lending), each with abort codes that its app or Move module reports. The simulator repeats four of the vault checks in the browser (outbound transfer, limit per trade, budget, slippage) and shows the abort code the app uses for each. It connects no wallet. `glass_dials.py` renders the wide hero, `glass.py` renders the original rings and mark, and `glass_vault.py` re-renders the older Studio scenes in the same look.

```sh
npm ci
npm run dev         # http://127.0.0.1:4321
npm run build       # static Next.js export in out/
npm run check       # route/visual checks, requires Playwright and Chrome
npm run check:app   # planner, quote review, activity, receipts and mobile layout
npm run check:plans # planner math, ledger replay, session expiry and stale quotes
npm run check:wallet-network # switching, cancellation, manual recovery and wallet changes
npm run check:pools # LP range amounts, signature binding and chart totals
npm run check:network # / centered hero, Agents, simulator, sticky bar, mobile menu and /classic/ links
```

### Verify a saved receipt

Open [Verify a saved swap](https://ranvier-network.vercel.app/app/#verify) and choose a completed receipt or a public proof JSON (up to 1 MB). The app checks SP1 in a worker without uploading your file or contacting the trading engine. The file's trade amount, output and Move transaction remain unverified until the check passes. A plain proof does not authenticate unrelated metadata or chain finality.

For a finalized trade with a compact witness, choose **Verify proof and settlement** and then **Save proof and settlement**. Reopen that JSON (up to 4 MB) in the same verifier on another device. It also checks both private Subtensor transactions, the GRANDPA checkpoint, contract identities, and vault and maker state. No wallet login, live gateway, or node is needed. The site still serves the pinned verifier and contract templates. Both public examples support this round trip.

For a funded execution, select the original wallet and Anvil network (31337). Enter the reserve address you saved when funding and choose **Check settlement in wallet**. In the connected app the same check uses the current vault. It reads the mined transaction, proof calldata, logs, five contracts and balances by canonical block hash. The signed grant is checked on new deployments; the previous reserve ABI is identified separately. These reads trust your wallet's RPC and need historical state. The app never sends a transaction or switches networks to verify a receipt.

To run the read-only Chrome test on a completed fill, set `RANVIER_TEST_RECEIPT` to its JSON path, `RANVIER_TEST_RESERVE` to the independently saved address, and `RANVIER_TEST_ANVIL` to the loopback RPC URL. Run `npm run check:receipt` after building. Regenerate the deployed-code fingerprints with `python3 tools/build-reserve-code-pins.py --output site/app/reserve-code-pins.js` against the sibling core repository with commit `05729556` available for the legacy template.

To check a dedicated, disposable shared market, run `RANVIER_CORE=/path/to/ranvier RANVIER_TEST_MARKET_ORIGIN=https://your-test-host npm run check:native:wallet`. This creates two test wallets, exercises scheduled fills and reads back local chain records. It uses two of the 15 test slots. For an enabled lending market, run `npm run check:defi` with the same environment variables and two more free slots. This checks separate owners, stale quotes, a rejected signature, the full supply and owner recovery flow, receipts, reload and account changes. Use `npm run check:plans` for offline planner and session checks. For a market started with `--liquidity`, run `npm run check:liquidity` with the same variables and two free wallet slots. This exercises the LP lifecycle, a competing swap, stale review rejection, fee/principal collection, chart interactions, and receipt isolation.

### Multi-wallet sign-in

`/app/?wallet` opens wallet sign-in. Each address gets an isolated test vault, agent, schedule and receipt history on a [wallet gateway](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot#sign-in-with-a-wallet). The initial EIP-712 SignIn challenge grants no authority to trade. A separate Grant message creates a trading mandate. Reloading or changing wallets requires a new login. To end scheduled trading, stop or revoke before signing out. For current engines, **Start agent** accepts whole tUSDC per buy, an interval and an optional tBTC balance. A fill can overshoot the target. These are scheduling preferences within the signed mandate. An older engine offers cadence only.

For a local engine, **Test balance** selects `http://127.0.0.1:29815` and [Token deposit](https://ranvier-network.vercel.app/app/?wallet&funded) selects `http://127.0.0.1:29816`. The second profile expects a `--reserve` engine and a separate Anvil chain, usually on port 18548. You can edit either address before signing in. For remote deployments, set `RANVIER_WALLET_API` to the exact HTTPS API origin at build time. The API must be configured for this website's exact origin. No query string can select a remote endpoint. The single-owner engine is still available through **Use a pairing key**.

For the multi-owner test, run a disposable gateway with `--wallet-origin https://ranvier.test`, build the app and run `RANVIER_TEST_WALLET_API=http://127.0.0.1:39715 npm run check:wallet`. Two ephemeral wallets sign different mandates at desktop and mobile screen sizes, then exercise autonomous execution after logout, a blocked trade and independent revocation. Set `RANVIER_TEST_TARGET=1` on a fresh gateway to buy 37 manually, buy 25 automatically, stop at 0.0607 tBTC and retain 138 tUSDC of budget.

To exercise the **public site** with an isolated local test gateway, configure that gateway's `--wallet-origin https://ranvier-network.vercel.app` and run `RANVIER_TEST_PUBLIC_SITE=1 RANVIER_TEST_WALLET_API=http://127.0.0.1:39716 npm run check:wallet`. Chrome loads the real production page without intercepting requests and grants local-network access only for that origin. Use a fresh data directory, port 39716 and two disposable wallet slots. No hosted transaction service is involved.

New test reserves register the Move wallet grant on the Anvil execution contract. Before approval and deposit, the wallet checks the issuer instance, agent, vault, epoch and mandate digest against the contract and the mined registration. This requires the current core engine and a fresh `--reserve` deployment. The independent recovery page still supports the older reserve ABI. A grant cannot replace one with a pending fill; revocation and owner recovery stay available.

For a funded vault and a second, isolated unfunded wallet, start a fresh core `stack.py` with `--wallet-origin https://ranvier.test --reserve --api-port 39731 --rpc-port 39732`, then run `RANVIER_TEST_WALLET_API=http://127.0.0.1:39731 RANVIER_TEST_ANVIL=http://127.0.0.1:39732 npm run check:funded`. To run the same test against the deployed app, use the production wallet origin on the local gateway and also set `RANVIER_TEST_PUBLIC_SITE=1` on the test command. The browser checks that the wallet's EIP-712 digest matches the registration and that an altered cap fails before approval. It exercises per-wallet deployment, exact approvals, funding, a rejected order, freeze, owner and maker withdrawals and conservation of both supplies. Selecting Anvil preserves the same owner's reserve session. Changing accounts requires a new login.

When connected to the optional [private settlement workers](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot#run-the-wallet-gateway-with-private-settlement), an execution receipt distinguishes the registry transaction, the market settlement and a verified private GRANDPA checkpoint. **Transaction IDs** exposes the full identifiers. When the finalizer supplies a compact witness bundle, **Verify proof and settlement** checks a live trade against private GRANDPA and both sides of the market. Only on demand, the active session requests `GET /api/v1/receipts/:id/chain`. The worker sees the public evidence, never the session token. Older or oversized histories with no bundle offer SP1-only verification. The archive examples use their own pinned files.

An optional multi-hour test uses a fresh `--reserve` stack on loopback Anvil only. With the same test API and RPC variables as above, run `RANVIER_TEST_FILL=submit npm run check:funded` once. It uses known disposable fixtures, deposits both tokens, rejects a 500 tUSDC trade and schedules a 100 tUSDC buy before logging out. Use `RANVIER_TEST_FILL=pending` to confirm the order is locked while proving. Once settled, `RANVIER_TEST_FILL=claim` starts a new login, checks the deployed program key, SP1 proof, exact settlement and balances, recovers the owner tokens, claims the maker remainder and checks both supplies and duplicate exits. Run each mode against the same isolated data directory and chain.

### Recover a test deposit when the engine is offline

Save the full **reserve contract** from **Save recovery address** in the funding dialog. If the gateway goes offline, open [Wallet recovery](https://ranvier-network.vercel.app/app/?recover), select the original Anvil 31337 in the owner wallet, paste the saved contract address and check the settled amounts. **Close permanently** freezes that ledger and cancels pending settlements. **Withdraw to wallet** returns settled balances to the fixed owner. An unmatched deposit has a separate refund action. A different chain, wallet, verifier key or mismatched ledger is rejected. This route needs the original Anvil state and a wallet, but does not call the trading API.

To exercise recovery against a disposable Anvil at port 39742 with the API port 39741 free, run `RANVIER_TEST_RECOVERY=1 RANVIER_TEST_WALLET_API=http://127.0.0.1:39741 RANVIER_TEST_ANVIL=http://127.0.0.1:39742 npm run check:funded`. It starts its own temporary engine, checks both wallets and shuts that engine down before owner recovery. Use the existing `RANVIER_CORE` override for a non-sibling core checkout and `RANVIER_TEST_RUNNER` if the execution host is outside its default location.

### Protected wallet preview

For a hosted private test with no visitor-side API setup, use the [core launcher](https://github.com/junhoyeo/ranvier/blob/feat/ranvier-autopilot/tools/autopilot/deploy/PREVIEW.md). The build-time `RANVIER_WALLET_RELAY=1` and `RANVIER_WALLET_API` modes are exclusive. The preview function only serves its own deployment origin and wallet routes. Supply `RANVIER_RELAY_KEY` and `RANVIER_RELAY_UPSTREAM` only as deployment-specific runtime variables. Never set them in the static build. Production requests cannot use this gateway.

Run `npm run check:gateway` and, against an isolated preview, `RANVIER_TEST_DEPLOYMENT=https://<deployment> npm run check:wallet`. The latter loads the deployed files and calls the real API through the locally authenticated Vercel CLI with two temporary wallets. It consumes two test ledger slots and queues three proofs.

The [browser verifier source and build recipe](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/proofs/sp1-groth16-independent-a#autopilot-browser-verifier) use the pinned SP1 cryptographic verifier. `verify-worker.js` checks the module hash, the program key and the receipt's public values before calling `verify.wasm`. Only proof data goes to the worker. For the two archived examples, `finality.js` also loads the [Rust GRANDPA verifier](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/qualification/subtensor-frontier-receipt#browser-verification), the pinned compact history and the state witnesses in `site/app/chain/{policy,execution}.json`. Regenerate the two files with `uv run --offline tools/build-settlement-examples.py` after verifying the core archives. Compare the printed SHA-256 pins to `site/app/finality.js`. The original full histories stay in the core evidence directory. The public files are read only after the user starts verification. To regenerate the runtime templates from the core checkout, run `uv run --offline tools/build-autopilot-templates.py`, compare the printed SHA-256 with `site/app/contract-code.js` and review the compiler and immutable offsets before accepting any change. Rebuild and independently validate both archives from the [core evidence directory](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/docs/evidence/autopilot-swap).

### Pair a hosted page

From the protocol checkout, follow [the build and pairing guide](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot#pair-the-hosted-app). Supply the exact origin of the website you opened, including `https://` and excluding any path. Enter the engine address and the generated 64-character pairing key in **Connect engine**. Allow the browser's local network prompt for loopback. The app never reads a pairing key or automatically connects to an engine from a hosted link. Disconnecting does not revoke mandates.

In optional `--reserve` mode, connect the same EVM test wallet to Anvil 31337 for token transfers. The first grant triggers the creation of fixed-supply test tokens. Approve exactly 20,000 tUSDC and 0.06 tBTC, then deposit both with **Fund vault**. Return to chain ID 1 for mandate signatures and the Move controls. To exit, stop the agent, wait for settlement, then close the ledger and withdraw on Anvil. These tokens have no value outside the private test chain.

### Sign a real test mandate

Build the [Autopilot runtime](https://github.com/junhoyeo/ranvier/tree/feat/ranvier-autopilot/tools/autopilot) in a sibling `ranvier` checkout. Run the local API on port 29813, start this website with `npm run dev`, then visit [the connected app](http://127.0.0.1:4321/app/?runtime=http://127.0.0.1:29813). Select an EVM test account with signing domain chain ID 1. The wallet signs typed data only; it does not send ETH. Each new lab directory binds one owner. A first valid grant receives 20,000 tUSDC and 0.06 tBTC. The scheduler runs on the API host until stopped, revoked, expired or exhausted. These assets are not redeemable.

To test with no wallet extension, point `RANVIER_TEST_ENGINE` at a fresh lab API and run `npm run check:app` with port 4321 free. The test opens Chrome, supplies a temporary EIP-1193 provider backed by the core repo's existing ethers dependency, signs a grant and revocation, executes trades through Move, and checks an autonomous fill. If the core checkout is not a sibling, set `RANVIER_CORE` to its path. For HTTPS pairing tests use a fresh engine with `--pair-origin https://ranvier.test --paired-only` and supply the path of its secret via `RANVIER_TEST_PAIR_FILE`. The test serves the built static files at this browser origin; all engine traffic goes to the actual server. For the reserve lifecycle test also set `RANVIER_TEST_ANVIL` to the disposable local Anvil RPC.

## Investor relations and presentation materials

`deck.html` is the presentation source. The current 21-page deck contains eight main slides, an appendix index, eleven technical slides, and a closing slide. It originated as the Track 1 (Build a Subnet) presentation; this repository also maintains its source assets, build tools, and archived releases.

| Release | Purpose | PDF |
| --- | --- | --- |
| v3 | Current draft, served by `/checkpoint1` | [Download v3](https://ranvier-network.vercel.app/Ranvier_Track1_Deck_draft_v3.pdf) |
| v2 | Previous draft, retained for reference | [Download v2](https://ranvier-network.vercel.app/Ranvier_Track1_Deck_draft_v2.pdf) |

The versioned files remain in Git and are published at their direct URLs. For a new release, add a new PDF and update the `/checkpoint1` destination in `vercel.json`; retain the earlier PDFs so shared links continue to work.

| Pages | Content |
| --- | --- |
| 1 | Cover |
| 2 to 8 | Problem, proposed solution, architecture, what works today, Bittensor integration plan, application roadmap, demo |
| 9 | Appendix index |
| 10 to 20 | Pipeline status, commit protocol, Move vault, latency, guest cost, Groth16 and verifier, statement and admission, scoring and Testnet, wallet access, DeFi ports, open deployment gates |
| 21 | Ending |

Technical claims and measurements are based on the [Ranvier implementation and documentation at `cafcb8c`](https://github.com/junhoyeo/ranvier/tree/cafcb8c) (December 6, 2026) and its related issues. The published materials distinguish local execution results, private-chain experiments, and planned milestones. v3 removes the source footers and internal repository identifiers from the slides.

## Build and check the presentation

```sh
./build.sh 4                        # prepare the next draft as Ranvier_Track1_Deck_draft_v4.pdf
node tools/audit-deck.cjs deck.html # layout and copy audit; needs Playwright and Google Chrome
pdffonts Ranvier_Track1_Deck_draft_v4.pdf
```

The audit reports text outside a slide, overlap with the footer or source line, clipped boxes, images or fonts that did not load, and copy that breaks the writing rules below. It does not replace looking at every rendered page.

## Presentation design rules

- Black and white only. Grays mark secondary information; the only filled black elements are kickers, the highlighted bar of a chart, status chips that mean "on main", and the card a slide is about.
- Type: Google Sans for text and Google Sans Code for code, both bundled in `assets/fonts/`.
- Emphasis: a gray marker behind the key phrase of a headline (`<em>` inside `.title`). One marker per headline.
- Logos: project logos are shown in grayscale inside a bordered tile. They identify the upstream project a component uses; they do not imply endorsement.
- Pages are 1920 by 1080 pixels. Content stays inside 120-pixel side margins and above the source line.

## Writing rules

The deck is written in formal American English and follows these rules.

- No middle dot, em dash, or en dash. Kickers use a colon ("A5 Proof cost: Guest execution"); ranges use "to".
- A headline is one full sentence that states the point of the slide.
- No "Not X, but Y" contrasts, no "X is where", "at the heart of", or "by design", and no closing line that repeats the headline.
- Plans take the future tense. Body text uses full sentences.
- Numbers keep the precision of their source. Each number on a slide appears in the cited document; derived figures (the two-point fit on slide 14) say how they were derived.

## Assets

- `assets/fonts/`: static instances of Google Sans and Google Sans Code, cut to Latin text and symbols by `tools/make_fonts.py` from the variable fonts in [google/fonts](https://github.com/google/fonts) (`ofl/googlesans`, `ofl/googlesanscode`). SIL Open Font License 1.1; see `OFL-GoogleSans.txt` and `OFL-GoogleSansCode.txt`.
- `assets/logos/`: avatars of the projects' GitHub organizations (`opentensor`, `aptos-foundation`, `move-language`, `succinctlabs`, `sqlite`, `ethereum`, `aave`) and the X profile image of FlowX (`@FlowX_finance`). These are trademarks of their owners. The dashboard shows `site/assets/logos/usdc.webp` and `btc.webp` for tUSDC and tBTC. They are the images [Jumper](https://jumper.xyz/) displays for USDC and BTC, from [Trust Wallet assets](https://github.com/trustwallet/assets) and [CoinGecko](https://www.coingecko.com/en/coins/bitcoin), resized to 128 pixels.

## License

Copyright (C) 2026 Junho Yeo. The code is licensed under AGPL-3.0-or-later; see [LICENSE](LICENSE). The fonts keep the SIL Open Font License 1.1 ([Google Sans](site/assets/fonts/OFL-GoogleSans.txt), [Google Sans Code](site/assets/fonts/OFL-GoogleSansCode.txt), [Geist](site/assets/fonts/Geist-OFL.txt)). Logos and token icons belong to their owners.
