#!/usr/bin/env bash
# Deploy Melo to Stellar testnet and write deployments/testnet.json.
#
#   scripts/deploy-testnet.sh
#
# Deploys: a test dollar token (KUSD, issued by the admin key), the RISC Zero
# 3.2 Groth16 verifier, the Melo vault, and two hold adapters as allocation
# targets. Then funds the vault, seeds its price history from Reflector,
# creates three demo vendors and approves them with monthly budgets.
# TOKEN=... VERIFIER=... reuse an existing token and verifier.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p deployments; : > deployments/deploy.log

NET=testnet
ID=keel-admin
AGENT_ID=${AGENT_ID:-keel-agent} # pays bills and recalls funds; cannot invest without a proof
ORACLE=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63 # Reflector, external CEX/DEX feed (testnet)
ASSETS='[{"Other":"USDC"},{"Other":"XLM"}]'
BACKFILL=${BACKFILL:-20} # Reflector serves at most 20 (+1) records per call
FUND=${FUND:-10000000000000} # 1,000,000 KUSD (7 decimals)
export PATH="$PATH:$HOME/.risc0/bin"

# Network flags go right after the subcommand (`contract deploy`), before any
# `--` that starts constructor arguments.
run() { local a=$1 b=$2; shift 2; stellar "$a" "$b" --network "$NET" --source-account "$ID" "$@" 2>>"$ROOT/deployments/deploy.log" | tail -1; }
invoke() { local id=$1; shift; stellar contract invoke --network "$NET" --source-account "$ID" --id "$id" -- "$@" 2>>"$ROOT/deployments/deploy.log" | tail -1; }

stellar keys address "$ID" >/dev/null 2>&1 || stellar keys generate "$ID" --network "$NET" --fund
ADMIN=$(stellar keys address "$ID")
echo "admin:     $ADMIN"
stellar keys address "$AGENT_ID" >/dev/null 2>&1 || stellar keys generate "$AGENT_ID" --network "$NET" --fund
AGENT=$(stellar keys address "$AGENT_ID")
echo "agent:     $AGENT"

echo "building contracts..."
stellar contract build >/dev/null 2>&1
[ -f verifier/groth16_verifier.wasm ] || scripts/build-verifier.sh
IMAGE_ID=$(prover/target/release/keel-prove image-id)
SELECTOR=$(prover/target/release/keel-prove selector)

if [ -n "${TOKEN:-}" ]; then :; else TOKEN=$(stellar contract asset deploy --asset "KUSD:$ADMIN" --network "$NET" --source-account "$ID" 2>/dev/null | tail -1 \
  || stellar contract id asset --asset "KUSD:$ADMIN" --network "$NET"); fi
echo "token:     $TOKEN (KUSD)"

VERIFIER=${VERIFIER:-$(run contract deploy --wasm verifier/groth16_verifier.wasm)}
ONCHAIN_SELECTOR=$(invoke "$VERIFIER" selector | tr -d '"')
echo "verifier:  $VERIFIER (selector $ONCHAIN_SELECTOR, prover $SELECTOR)"
[ "$ONCHAIN_SELECTOR" = "$SELECTOR" ] || { echo "selector mismatch: proofs would be rejected" >&2; exit 1; }

policy() { # $1 = targets JSON
  printf '{"targets":%s,"max_move_bps":2500,"max_var_bps":3,"cooldown_secs":60,"snapshot_interval_secs":300,"max_price_age_secs":900}' "$1"
}
target() { printf '{"addr":"%s","asset":%s}' "$1" "$2"; }

# Event scans start here (RPC getEvents is windowed; scanning from genesis misses events).
START_LEDGER=$(curl -s -X POST https://soroban-testnet.stellar.org -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["result"]["sequence"])')
POLICY0=$(policy "[$(target "$ADMIN" 0)]")
VAULT=$(run contract deploy --wasm target/wasm32v1-none/release/keel_treasury.wasm -- \
  --admin "$ADMIN" --agent "$AGENT" --token "$TOKEN" --oracle "$ORACLE" --assets "$ASSETS" \
  --verifier "$VERIFIER" --image_id "$IMAGE_ID" \
  --policy "$POLICY0")
echo "vault:     $VAULT"

HOLD_USDC=$(run contract deploy --wasm target/wasm32v1-none/release/keel_hold_adapter.wasm -- \
  --vault "$VAULT" --token "$TOKEN" --label "USDC lending (hold adapter)")
HOLD_XLM=$(run contract deploy --wasm target/wasm32v1-none/release/keel_hold_adapter.wasm -- \
  --vault "$VAULT" --token "$TOKEN" --label "XLM strategy (hold adapter)")
echo "targets:   $HOLD_USDC (USDC), $HOLD_XLM (XLM)"

POLICY=$(policy "[$(target "$HOLD_USDC" 0),$(target "$HOLD_XLM" 1)]")
invoke "$VAULT" set_policy --policy "$POLICY" >/dev/null
invoke "$TOKEN" mint --to "$VAULT" --amount "$FUND" >/dev/null
echo "funded:    $(invoke "$VAULT" idle) units"

HEAD=$(invoke "$VAULT" backfill --records "$BACKFILL")
echo "backfill:  $BACKFILL rounds, head $HEAD"

echo "vendors:   creating accounts with KUSD trustlines..."
VENDORS=$( (cd agent && node src/setup-vendors.ts "$ADMIN") )
CAPS=(3000000000000 400000000000 600000000000) # 300,000 / 40,000 / 60,000 KUSD a month
VENDORS_JSON="["
for i in 0 1 2; do
  NAME=$(echo "$VENDORS" | python3 -c "import json,sys;print(json.load(sys.stdin)[$i]['name'])")
  ADDR=$(echo "$VENDORS" | python3 -c "import json,sys;print(json.load(sys.stdin)[$i]['address'])")
  invoke "$VAULT" set_vendor --vendor "$ADDR" --name "$NAME" --monthly_cap "${CAPS[$i]}" >/dev/null
  echo "           $NAME $ADDR, cap ${CAPS[$i]}"
  VENDORS_JSON+="$( [ $i -gt 0 ] && echo , || true ){ \"name\": \"$NAME\", \"addr\": \"$ADDR\" }"
done
VENDORS_JSON+="]"
echo "reserve:   $(invoke "$VAULT" reserve) units"

mkdir -p deployments
cat > deployments/testnet.json <<JSON
{
  "network": "testnet",
  "rpc": "https://soroban-testnet.stellar.org",
  "start_ledger": $START_LEDGER,
  "admin": "$ADMIN",
  "agent": "$AGENT",
  "token": "$TOKEN",
  "oracle": "$ORACLE",
  "verifier": "$VERIFIER",
  "selector": "$SELECTOR",
  "image_id": "$IMAGE_ID",
  "vault": "$VAULT",
  "targets": [
    { "addr": "$HOLD_USDC", "asset": 0, "label": "USDC lending (hold adapter)" },
    { "addr": "$HOLD_XLM", "asset": 1, "label": "XLM strategy (hold adapter)" }
  ],
  "assets": ["USDC", "XLM"],
  "vendors": $VENDORS_JSON
}
JSON
echo "wrote deployments/testnet.json"
