#!/usr/bin/env bash
# Build the Nethermind RISC Zero Groth16 verifier for Keel:
#   - pinned upstream commit
#   - soroban-sdk bumped 25.1 -> 30.0 (Stellar's advice for ZK contracts)
#   - parameters.json for RISC Zero 3.2 (verifier/parameters.json, exported by
#     `keel-prove verifier-params`)
# Prints the selector, which must equal `keel-prove selector`.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO=https://github.com/NethermindEth/stellar-risc0-verifier.git
COMMIT=e8ff6ea
WORK="$ROOT/verifier/.upstream"

if [ ! -d "$WORK/.git" ]; then
  git clone -q "$REPO" "$WORK"
fi
git -C "$WORK" fetch -q origin
git -C "$WORK" checkout -q -f "$COMMIT"
sed -i.bak 's/^soroban-sdk = "25.1.0"/soroban-sdk = "30.0.0"/' "$WORK/Cargo.toml" && rm -f "$WORK/Cargo.toml.bak"
cp "$ROOT/verifier/parameters.json" "$WORK/contracts/groth16-verifier/parameters.json"

(cd "$WORK" && stellar contract build --package groth16-verifier 2>&1) | grep -E "SELECTOR|VERSION|Build Complete" | sed 's/.*warning[:=] *//'
cp "$WORK/target/wasm32v1-none/release/groth16_verifier.wasm" "$ROOT/verifier/groth16_verifier.wasm"
echo "wrote verifier/groth16_verifier.wasm"
