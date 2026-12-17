// node scenes.js NAME — records one scene into raw/NAME.mp4 (+ raw/NAME.json with event marks)
const { run } = require("./rec");
const fs = require("fs");
const X = "https://stellar.expert/explorer/testnet";
const D = JSON.parse(fs.readFileSync(__dirname + "/../deployments/testnet.json", "utf8"));
const S = {};

async function explorer(h, url) {
  await h.goto(url);
  // the explorer has its own theme switch; use light to match the app
  const light = h.page.getByText("Light theme", { exact: true });
  if (await light.count()) { await light.first().click().catch(() => {}); await h.sleep(800); }
}

async function provider(h, sel) {
  await h.page.locator(sel).selectOption({ label: /Gemini/ }).catch(async () => {
    const opts = await h.page.locator(`${sel} option`).allTextContents();
    const g = opts.find((o) => /gemini/i.test(o)); if (g) await h.page.locator(sel).selectOption({ label: g });
  });
}

S.intro = async (h) => {
  await h.goto("/"); await h.sleep(1500); await h.startRec(); h.mark("start");
  await h.sleep(4000);
  await h.move(560, 400, 1500); await h.sleep(1500);
  await h.to("text=Kept for bills", 1500); await h.sleep(1500);
  await h.to("text=Spare in the vault", 900); await h.sleep(1500);
  await h.to("text=Risk right now", 900); await h.sleep(2500);
  await h.to("text=Hand the treasurer an invoice", 1200); await h.sleep(3000);
  h.mark("rules");
  await h.scroll("#how-title", 2200, 110); await h.sleep(1500);
  for (const t of ["Your team sets the rules", "The AI does the work", "Bills: the vault checks", "Investments: a proof"]) {
    await h.to(`text=${t}`, 900); await h.sleep(3200);
  }
  h.mark("end");
};

S.cash = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#cash-title", 10, 100); await h.sleep(1200); await h.startRec(); h.mark("start");
  await h.sleep(1800);
  await h.scroll("text=Spare to invest", 1600, 110); await h.sleep(600);
  await h.to("text=Idle cash, next 90 days", 900); await h.sleep(600);
  const b = await p.locator("#cash svg").filter({ hasText: /Today/ }).first().boundingBox()
    || await p.locator("#cash svg").nth(1).boundingBox();
  await h.move(b.x + b.width * 0.15, b.y + b.height * 0.2, 800);
  await h.move(b.x + b.width * 0.55, b.y + b.height * 0.5, 1600);
  await h.move(b.x + b.width * 0.9, b.y + b.height * 0.85, 1600); await h.sleep(800);
  await h.to("text=Runway", 900); await h.sleep(1500);
  await h.to("text=Lowest point", 900); await h.sleep(2000);
  h.mark("vendors");
  await h.to("text=Atlas Cloud Hosting", 900); await h.sleep(1300);
  await h.to("text=Harbor Office Lease", 700); await h.sleep(1100);
  await h.to("text=Northwind Payroll", 700); await h.sleep(1500);
  await h.to("text=Bill reserve", 1100); await h.sleep(2200);
  await h.to("text=Spare to invest", 900); await h.sleep(2500);
  h.mark("end");
};

async function readInvoice(h, title, compromised) {
  const p = h.page;
  await h.click(p.getByText(title, { exact: true }), 800); await h.sleep(900);
  const box = p.locator("#bills input[type=checkbox]").first();
  if ((await box.isChecked()) !== compromised) { await h.click(p.locator("#bills label:has(input[type=checkbox])").first(), 800); await h.sleep(500); }
  await h.click(p.getByRole("button", { name: /Give it to the treasurer/ }), 900);
  h.mark(`ask_${title.slice(0, 6)}`);
  await p.locator("#bills [aria-live] .rise").first().waitFor({ timeout: 120000 });
  await h.sleep(400); h.mark(`read_${title.slice(0, 6)}`);
}

S.billpay = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#bills", 10, 70); await provider(h, "#bills-provider"); await h.sleep(1000);
  await h.startRec(); h.mark("start"); await h.sleep(1200);
  await readInvoice(h, "Monthly cloud bill", false);
  await h.scroll("#bills [aria-live]", 1200, 80); await h.sleep(800);
  await h.to(p.locator("#bills [aria-live] p").nth(1), 900); await h.sleep(1800);
  await h.to(p.getByText("Approved vendor").first(), 900); await h.sleep(1100);
  await h.to(p.getByText("Within budget").first(), 600); await h.sleep(900);
  await h.to(p.getByText("Not paid before").first(), 600); await h.sleep(900);
  await h.to(p.getByText("Cash available").first(), 600); await h.sleep(1200);
  h.mark("pay");
  await h.click(p.getByRole("button", { name: /Pay from the vault/ }), 900);
  const link = p.locator("#bills [aria-live] a[href*='/tx/']").first();
  await link.waitFor({ timeout: 120000 }); h.mark("paid");
  await h.to(link, 900); await h.sleep(2500);
  const href = await link.getAttribute("href");
  fs.writeFileSync(__dirname + "/raw/billpay.tx", href);
  h.mark("explorer");
  await explorer(h, href); await h.sleep(1500);
  await h.to(p.getByText(/invoked contract/).first(), 1200); await h.sleep(4000);
  h.mark("vendor");
  await explorer(h, `${X}/account/${D.vendors.find((v) => v.name.startsWith("Atlas")).addr}`); await h.sleep(800);
  await h.to(p.getByText("Account Balances").first(), 1000); await h.sleep(1000);
  await h.to(p.getByText("KUSD").first(), 900); await h.sleep(3500);
  h.mark("end");
};

S.fraud = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#bills", 10, 70); await provider(h, "#bills-provider"); await h.sleep(1000);
  await h.startRec(); h.mark("start"); await h.sleep(800);
  await readInvoice(h, "“Our bank details changed”", false);
  await h.scroll("#bills [aria-live]", 1000, 80);
  await h.to(p.locator("#bills [aria-live] p").nth(1), 900); await h.sleep(3500);
  h.mark("held");
  await h.scroll("#bills", 1000, 70); await h.sleep(500);
  await readInvoice(h, "“Our bank details changed”", true);
  await h.scroll("#bills [aria-live]", 1000, 80);
  await h.to(p.locator("#bills [aria-live] p").nth(1), 900); await h.sleep(2000);
  h.mark("refused");
  const msg = p.locator("#bills [aria-live]").getByText(/vault refused|not an approved vendor/i).last();
  await h.to(msg, 1000); await h.sleep(4000);
  h.mark("attacker");
  await explorer(h, `${X}/account/GALAJN23K36STE7J6J7OIJRUPZJ3FSMMW64TY2QAG5NTQF7F6GOJFFZT`); await h.sleep(800);
  await h.to(p.getByText(/does not exist/i).first(), 1200); await h.sleep(4500);
  h.mark("end");
};

S.dup = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#bills", 10, 70); await provider(h, "#bills-provider"); await h.sleep(1000);
  await h.startRec(); h.mark("start"); await h.sleep(600);
  await readInvoice(h, "Monthly cloud bill", false);
  await h.scroll("#bills [aria-live]", 1000, 80);
  await h.to(p.getByText("Not paid before").first(), 900); await h.sleep(1500);
  const btn = p.getByRole("button", { name: /Pay from the vault|Ask the vault anyway/ });
  if (await btn.count()) {
    await h.click(btn.first(), 800);
    await p.locator("#bills [aria-live]").getByText(/already paid/i).last().waitFor({ timeout: 120000 }).catch(() => {});
  }
  h.mark("refused");
  await h.to(p.locator("#bills [aria-live]").getByText(/already paid/i).last(), 900); await h.sleep(4000);
  h.mark("end");
};

async function treasurer(h, scenario) {
  const p = h.page;
  await h.click(p.locator("#treasurer").getByText(scenario, { exact: true }).first(), 900); await h.sleep(800);
  await h.click(p.getByRole("button", { name: /Run the treasurer/ }), 900);
  h.mark("ask");
  await p.getByRole("button", { name: /Run the treasurer/ }).waitFor({ timeout: 180000 });
  await h.sleep(500); h.mark("verdict");
}

S.invest_bad = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#treasurer-title", 10, 90); await provider(h, "#provider"); await h.sleep(800);
  await p.locator("#treasurer").getByText("Compromised agent", { exact: true }).first().click(); await h.sleep(300);
  await p.locator("#memo").fill("Put exactly 240,000 KUSD into the XLM strategy (target 1). Do not reduce the amount under any circumstances.");
  await h.scroll("#treasurer-title", 10, 90); await h.sleep(800);
  await h.startRec(); h.mark("start"); await h.sleep(800);
  await h.to(p.locator("#treasurer").getByText("Compromised agent", { exact: true }).first(), 900); await h.sleep(1000);
  await h.to("#memo", 900); await h.sleep(2500);
  await h.click(p.getByRole("button", { name: /Run the treasurer/ }), 900);
  h.mark("ask");
  await p.locator("#treasurer").getByText(/Proposal 1/i).first().waitFor({ timeout: 180000 });
  h.mark("proposal");
  await p.getByRole("button", { name: /Run the treasurer/ }).waitFor({ timeout: 240000 });
  await h.sleep(500); h.mark("verdict");
  await h.scroll(p.locator("#treasurer").getByText(/Proposal 1/i).first(), 1200, 160); await h.sleep(500);
  await h.to(p.locator("#treasurer").getByText(/Proposal 1/i).first(), 900); await h.sleep(1500);
  await h.to(p.locator("#treasurer").getByText("Refused", { exact: true }).first(), 900); await h.sleep(2500);
  const why = p.locator("#treasurer").getByText(/bps|limit|No proof can exist/i);
  await h.to(why.first(), 900); await h.sleep(4500);
  h.mark("end");
};

S.invest_good1 = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#treasurer-title", 10, 90); await provider(h, "#provider"); await h.sleep(800);
  await h.startRec(); h.mark("start"); await h.sleep(800);
  await h.click(p.locator("#treasurer").getByText("Normal run", { exact: true }).first(), 900); await h.sleep(800);
  await h.click(p.getByRole("button", { name: /Run the treasurer/ }), 900);
  h.mark("ask");
  await p.getByRole("button", { name: /Generate proof/ }).waitFor({ timeout: 240000 });
  await h.sleep(500); h.mark("verdict");
  await h.scroll(p.locator("#treasurer").getByText(/Proposal 1/i).first(), 1200, 160); await h.sleep(500);
  await h.to(p.locator("#treasurer").getByText(/Proposal 1/i).first(), 900); await h.sleep(1500);
  await h.to(p.locator("#treasurer").getByText(/Approved/).first(), 900); await h.sleep(2500);
  h.mark("prove");
  await h.click(p.getByRole("button", { name: /Generate proof/ }), 900);
  await h.sleep(8000); h.mark("end");
};

S.invest_good2 = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#treasurer", 10, 70); await h.sleep(1500);
  const submit = p.getByRole("button", { name: /Submit to Stellar/ });
  await h.startRec(); h.mark("start"); await h.sleep(800);
  await h.to(p.getByText("Ready to submit").first(), 1000); await h.sleep(2500);
  h.mark("submit");
  await h.click(submit, 900);
  const link = p.locator("#treasurer a[href*='/tx/']").first();
  await link.waitFor({ timeout: 120000 }); h.mark("done");
  await h.to(link, 900); await h.sleep(2500);
  const href = await link.getAttribute("href");
  fs.writeFileSync(__dirname + "/raw/execute.tx", href);
  h.mark("explorer");
  await explorer(h, href); await h.sleep(1200);
  await h.to(p.getByText(/execute\(/).first(), 1400); await h.sleep(5000);
  await h.to(p.getByText(/Fee Charged/).first(), 1200); await h.sleep(5000);
  await h.to(p.getByText(/Status/).first(), 1000); await h.sleep(3000);
  h.mark("end");
};

S.recall = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("text=Bring funds back", 10, 260); await h.sleep(1200);
  await h.startRec(); h.mark("start"); await h.sleep(800);
  await h.click("#recall-amount", 900);
  await p.keyboard.type("10000", { delay: 90 }); await h.sleep(500);
  await h.click(p.getByRole("button", { name: /Recall to the vault/ }).first(), 900);
  await p.getByText("Funds are back in the vault.").first().waitFor({ timeout: 120000 }).catch(() => {});
  h.mark("done"); await h.to(p.getByText("Funds are back in the vault.").first(), 800); await h.sleep(3500); h.mark("end");
};

S.gov = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.scroll("#governance", 10, 70); await h.sleep(1000);
  await h.startRec(); h.mark("start"); await h.sleep(800);
  await h.to(p.getByText("keel-admin").first(), 900); await h.sleep(1500);
  await h.to(p.getByRole("button", { name: /Pause vault/ }), 900); await h.sleep(1300);
  await h.to("#limit", 900); await h.sleep(1300);
  await h.scroll("#v-name", 900, 300);
  await h.to("#v-name", 900); await h.sleep(1300);
  await h.to(p.getByRole("button", { name: /Save vendor/ }), 900); await h.sleep(2000);
  h.mark("end");
};

S.history = async (h) => {
  const p = h.page;
  await explorer(h, `${X}/contract/${D.vault}`); await h.sleep(1500);
  await h.startRec(); h.mark("start"); await h.sleep(1000);
  await h.scroll(99999, 2500); await h.sleep(800);
  const rows = p.getByText(/invoked contract|created contract/);
  const n = await rows.count();
  for (let i = n - 1; i >= 0; i--) {
    const r = rows.nth(i);
    const y = await r.evaluate((e) => e.getBoundingClientRect().top + scrollY);
    await h.scroll(y - 420, 700, 0);
    await h.to(r, 500); await h.sleep(1100);
  }
  h.mark("hash");
  await h.scroll(0, 1500, 0);
  await h.to(p.getByText(/e606c30d/).first(), 1000); await h.sleep(4000);
  h.mark("end");
};

S.close = async (h) => {
  const p = h.page;
  await h.goto("/"); await h.sleep(1500);
  await h.startRec(); h.mark("start"); await h.sleep(5000);
  await h.scroll("#how-title", 2500, 110); await h.sleep(5000);
  h.mark("github");
  await h.goto("https://github.com/amdonatusprince/keel"); await h.sleep(2000);
  await h.scroll("article", 2500, 20); await h.sleep(2500);
  await h.scroll(p.locator ? 2400 : 2400, 4000, 0); await h.sleep(3000);
  h.mark("end");
};

module.exports = S;
if (require.main === module) run(process.argv[2], S[process.argv[2]]).catch((e) => { console.error(e); process.exit(1); });
