// Create the demo vendors for a testnet deployment: real Stellar accounts,
// funded by Friendbot, with a trustline to the KUSD test dollar so the vault
// can pay them. Their secret keys are used once to add the trustline and then
// discarded: in a real company, vendors hold their own keys.
//
//   node src/setup-vendors.ts <KUSD issuer G...>   prints JSON [{name, address}]
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

const VENDORS = ["Northwind Payroll", "Atlas Cloud Hosting", "Harbor Office Lease"];

const issuer = process.argv[2];
if (!issuer?.startsWith("G")) {
  console.error("usage: node src/setup-vendors.ts <KUSD issuer address>");
  process.exit(1);
}
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const kusd = new Asset("KUSD", issuer);

const out: { name: string; address: string }[] = [];
for (const name of VENDORS) {
  const kp = Keypair.random();
  const fb = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!fb.ok) throw new Error(`friendbot failed for ${name}: ${fb.status}`);
  const account = await horizon.loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: kusd }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  await horizon.submitTransaction(tx);
  out.push({ name, address: kp.publicKey() });
}
console.log(JSON.stringify(out));
