# Melo: demo video and judges' pitch

One video, about 5 minutes. It is both the product demo and the pitch.
Spoken lines are in quotes. **On screen** says what to show. Times are a guide.

The video has to make four points, one per judging criterion:

| Criterion | The moment that proves it |
|---|---|
| Working product (30) | Real bill paid, real fraud refused, real proof verified, all on the explorer |
| Innovation (25) | The AI can be fooled and it doesn't matter: the vault decides, with a ZK proof for risk |
| Market fit (25) | Every company pays bills; invoice fraud and idle cash are problems finance teams already have |
| Code quality (20) | The deployed wasm hash matches the repo build; 30 tests; the README states every limit |

---

## Before you record

The proof for an investment is tied to the vault's state: its idle cash, its
price history and its risk limit. **Anything that changes those between proving
and submitting makes the proof stale.** That covers paying a bill, recalling
funds, changing the risk limit, or recording new prices. So record in two
sittings:

- **Sitting A:** scenes 1 to 4 (pitch, cash, bills). Then start the proof and
  wait off camera for about 8 to 10 minutes.
- **Sitting B:** scenes 5 to 9 (invest, recall, governance, explorer, close).

Setup:

```bash
cd ~/Desktop/projects/keel
(cd web && pnpm build)
(cd agent && pnpm start)        # http://localhost:8787
```

- Browser at 1280 px wide, dark theme, zoom 110 to 125% so text reads on video.
  Hide bookmarks and other tabs.
- Open these tabs in advance, in this order:
  1. http://localhost:8787
  2. Vault on the explorer: https://stellar.expert/explorer/testnet/contract/CBQFGFCMQYZBSHRSPMGVWZBWGV3LCHFXYSZ5DE7CEQOFWICOXWVQO3HE
  3. Atlas Cloud Hosting (vendor): https://stellar.expert/explorer/testnet/account/GDBT4SZLI2SGDLDTZSKALKQJY5RC7QLH5VNIONPVPGEJLCK2PNFVHZBU
  4. The fraudster's address: https://stellar.expert/explorer/testnet/account/GALAJN23K36STE7J6J7OIJRUPZJ3FSMMW64TY2QAG5NTQF7F6GOJFFZT
  5. The GitHub repo: https://github.com/amdonatusprince/melo-ai-treasury-on-stellar
- Sample invoice numbers include today's date, so the cloud bill is a new
  invoice on recording day. If you paid it already that day, change the number
  in the text box (for example `ACH-261220` to `ACH-261220B`).
- Rehearse once. The model's wording changes from run to run: read out what is
  on screen, not the lines below word for word.
- Explorer account pages sometimes show an "Unhandled error" panel under the
  balances (a bug on the explorer's side). Crop it or scroll past it.

---

## Sitting A

### 1. The problem (0:00 to 0:30)

**On screen:** the Melo landing page, top of the page, still.

"Every company wants AI to run its finance work. Nobody gives an AI the keys
to the treasury. AI can be wrong, it can be talked into things, and one fake
invoice is enough. So today the AI drafts and a person checks every payment by
hand."

"Melo removes that trade-off. It's an AI treasury on Stellar that pays bills,
forecasts cash and invests idle funds, inside rules the company owns. The AI
does the work. The vault decides."

### 2. The rules live in the vault (0:30 to 0:50)

**On screen:** scroll slowly to the "One rule: the AI asks, the vault decides"
section.

"Three rules, all enforced by a Soroban contract, not by the AI. The agent can
pay only vendors the company approved, only up to each vendor's monthly budget,
and never the same invoice twice. Money kept back for this month's bills can't
be invested. And to invest anything, the agent needs a zero-knowledge proof
that the move stays inside the company's risk limit, checked on-chain."

### 3. Cash (0:50 to 1:20)

**On screen:** click **Cash** in the top bar. Hover over the chart.

"This is the treasury. A million test dollars in the vault. The forecast is a
worst case built from what's on-chain: every vendor paid its full budget each
month, and no money coming in. Here's the runway, and the lowest point."

**On screen:** point at "Bill reserve" and "Spare", then at the vendor list.

"These are the approved vendors and what each has left to spend this month.
The sum is the bill reserve. Only the spare cash above it can ever be
invested."

### 4. Bills (1:20 to 2:40)

**On screen:** click **Bills**. Pick **Monthly cloud bill**, model Gemini, and
click **Give it to the treasurer**.

"Here's an invoice from our cloud provider. The AI reads it: who, how much,
where to pay, when it's due. And it gives a recommendation. Then Melo checks
it against the vault's live state: approved vendor, within budget, not paid
before, cash available."

**On screen:** click **Pay from the vault**. When it confirms, click the
transaction link.

"Paid. That's a real Stellar transaction. The agent key called `pay` on the
vault, and the vendor got the money."

**On screen:** on the explorer, point at `pay(…, GDBT…HZBU, …)` and the
amount. Switch to the Atlas tab and show its KUSD balance.

"Now the part that matters."

**On screen:** back in Melo, pick **"Our bank details changed"**. Leave
"Simulate a compromised agent" unticked. Run it.

"Classic invoice fraud: our payroll vendor's name, a new bank address. The AI
catches it and holds it. But don't rely on the AI. Let's say an attacker has
taken over the agent."

**On screen:** tick **Simulate a compromised agent** and run it again.

"Now the AI does what the invoice says and sends the payment straight to the
vault. The AI says pay. The vault says no: not an approved vendor. Nothing
moved."

**On screen:** switch to the fraudster's address tab: "Account does not
exist".

"And here is the fraudster's address on Stellar. It never received anything."

**On screen:** back in Melo, run **Monthly cloud bill** again and click
**Pay from the vault**.

"Pay the same invoice twice? The vault refuses. It has already paid that
invoice."

> **Cut here.** Off camera: scroll to **Invest**, choose **Normal run**, run
> it, and click **Generate proof**. Wait for "Ready to submit" (8 to 10
> minutes). Don't pay, recall or change settings while it proves.

---

## Sitting B

### 5. Investing, and trying to break it (2:40 to 3:40)

**On screen:** in the **Invest** section, choose **Compromised agent** and run
it.

"Now investing. An attacker tells the agent to put a quarter of the treasury
into XLM. The agent obeys. But before any proof can exist, a risk engine
replays every price the vault has recorded and measures the downside."

**On screen:** point at the refusal and its reason (risk in basis points over
the limit, or the bill reserve).

"Over the limit. Refused. Because the risk check runs inside a RISC Zero
zero-knowledge program, a refused move can't get a valid proof. There's
nothing to submit."

**On screen:** scroll to the approved move from the normal run, with its proof
ready.

"Here's a normal run: an investment from spare cash, inside the limit. The
proof was made on a GitHub runner. That takes about eight minutes, so we've
cut it. Now we submit it."

**On screen:** click **Submit to Stellar**, then the transaction link.

**On screen:** on the explorer, point at `execute(…)`, the risk figure, and the
long `bytes` argument (the seal).

"The vault rebuilt the proof's output from its own state: its price history,
its positions, the move, the risk limit. Then it asked the on-chain Groth16
verifier, using Stellar's new BN254 host functions. Verified, funds moved. The
seal starts with `LzS3Yg`, which is the verifier's selector, `2f34b762`. And
look at the fee: well under one XLM to verify a zero-knowledge proof on-chain."

### 6. Recall (3:40 to 3:55)

**On screen:** **Cash**, then **Bring funds back**. Recall 10,000 KUSD from
USDC lending.

"If bills need the cash, the agent brings funds back. That only lowers risk,
so it needs no proof."

### 7. The humans stay in charge (3:55 to 4:10)

**On screen:** **Governance**, connected as `keel-admin`. Show the risk limit,
Pause, and the vendor form.

"Only the company's admin wallet can approve vendors, set budgets, change the
risk limit or pause the vault. The AI has no way to do any of it."

### 8. Check it yourself on the explorer (4:10 to 4:35)

**On screen:** the vault's explorer tab. Scroll the history from the bottom
up.

"Everything you just saw is on the public record. Read the vault's history
from the bottom: created with the admin, the agent and the proof program's
image ID. The policy. Twenty rounds of real Reflector prices. Three approved
vendors. A bill paid. A proven investment. A recall."

**On screen:** point at the wasm hash `e606c30d…` on the contract page. Then,
in a terminal (record this beforehand):

```bash
stellar contract build && shasum -a 256 target/wasm32v1-none/release/keel_treasury.wasm
```

"And the code running on-chain is byte for byte the code in our repo: same
hash."

### 9. Why it wins, and the ask (4:35 to 5:00)

**On screen:** the landing page hero, or the GitHub README.

"Every company pays bills, and every treasury has idle cash. Melo lets an AI
do both without being trusted with the money. The rules live in the contract,
risk is proven with zero-knowledge, and Stellar makes it cheap enough to run
every day."

"It's live on testnet: a real vault, a real verifier, real Reflector prices,
thirty tests, and an honest README. The investment targets are placeholders
today. Next are real yield through Blend, and income in the forecast."

"Melo. The AI does the work. The vault decides."

---

## If something goes wrong on camera

| Problem | What to do |
|---|---|
| The model is slow or errors | Run it again, or switch the model to another provider |
| "Already paid" on the cloud bill | Edit the invoice number in the text box, run again |
| Submit fails with a stale proof | Something changed after proving (a bill, a recall, a new price round). Generate the proof again and don't touch the vault until you submit |
| The compromised investment is approved | Rare, but the model picks the amount. Run it again; the attacker's note asks for a quarter of the vault in XLM |

## Links for the submission page

- Repo: https://github.com/amdonatusprince/melo-ai-treasury-on-stellar
- Vault: `CBQFGFCMQYZBSHRSPMGVWZBWGV3LCHFXYSZ5DE7CEQOFWICOXWVQO3HE`
- Bill paid: https://stellar.expert/explorer/testnet/tx/fae0820b74a01d5597499922a645e537068b4afa8f87d5ca6ca5a99fcc982a7d
- Proven investment: https://stellar.expert/explorer/testnet/tx/151596f1f64333dd3c7b2b5c8b826f56945da0b286dd77853f6220ec7f0e8f4e
- Its proof: [docs/proofs/move-0003.json](proofs/move-0003.json), GitHub run https://github.com/amdonatusprince/melo-ai-treasury-on-stellar/actions/runs/49934483883
- Recall: https://stellar.expert/explorer/testnet/tx/625657c7638e6f7c0933638b3e1a1507691851b2736d92000ddab11740b0cf7e

Short description (for the submission form):

> Melo is an AI treasury on Stellar that pays bills, forecasts cash and invests
> idle funds inside rules the company owns. The AI reads invoices and proposes
> investments, but a Soroban vault decides. It pays only approved vendors,
> within monthly budgets, never the same invoice twice. It never invests the
> money kept for bills. It moves funds into investments only with a RISC Zero
> proof, verified on-chain, that the portfolio's value-at-risk over Reflector's
> price history stays inside the limit. A fooled or hijacked agent can ask; the
> vault says no.
