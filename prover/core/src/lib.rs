//! Keel risk engine.
//!
//! Pure, deterministic Rust shared by the zkVM guest (which proves it ran)
//! and the host/agent (which runs it first to see whether a proof is even
//! possible). Every byte layout here must match `contracts/treasury`.
#![no_std]
extern crate alloc;

use alloc::vec::Vec;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const JOURNAL_LEN: usize = 100;
/// Fixed-point scale for returns.
pub const SCALE: i128 = 1_000_000_000;
/// Need at least this many returns for a 95% historical VaR to mean anything.
pub const MIN_RETURNS: usize = 20;
const BPS: i128 = 10_000;

/// One oracle reading.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Price {
    pub price: i128,
    pub timestamp: u64,
}

/// Everything the guest needs. All of it is either recomputed into a hash the
/// contract checks (prices, positions) or copied into the journal (action,
/// nonce, limit), so the host cannot lie about any field.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Input {
    /// Chain head before the first snapshot in `snapshots` (all zero = genesis).
    pub initial_head: [u8; 32],
    /// `snapshots[t][a]` = price of asset `a` at snapshot `t`, oldest first.
    pub snapshots: Vec<Vec<Price>>,
    /// Asset index of each target, in policy order.
    pub target_assets: Vec<u32>,
    /// Allocated amount per target before the action.
    pub positions: Vec<i128>,
    pub idle: i128,
    pub nonce: u64,
    pub target: u32,
    pub amount: i128,
    pub max_var_bps: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RiskError {
    NotEnoughHistory,
    BadTarget,
    BadAmount,
    BadPrice,
    RaggedSnapshots,
    VarAboveLimit { var_bps: u32, max_var_bps: u32 },
}

/// Replays the contract's `snapshot()` hash chain.
pub fn chain_head(initial: [u8; 32], snapshots: &[Vec<Price>]) -> [u8; 32] {
    let mut head = initial;
    for snap in snapshots {
        let mut h = Sha256::new();
        h.update(head);
        for p in snap {
            h.update(p.price.to_be_bytes());
            h.update(p.timestamp.to_be_bytes());
        }
        head = h.finalize().into();
    }
    head
}

/// Matches `Treasury::positions_hash`.
pub fn positions_hash(target_assets: &[u32], positions: &[i128], idle: i128) -> [u8; 32] {
    let mut h = Sha256::new();
    for (a, p) in target_assets.iter().zip(positions) {
        h.update(a.to_be_bytes());
        h.update(p.to_be_bytes());
    }
    h.update(idle.to_be_bytes());
    h.finalize().into()
}

/// One-period 95% historical-simulation VaR of the portfolio, in bps of
/// `total`. Idle funds are treated as risk-free.
pub fn var_bps(
    snapshots: &[Vec<Price>],
    target_assets: &[u32],
    positions: &[i128],
    total: i128,
) -> Result<u32, RiskError> {
    if snapshots.len() < MIN_RETURNS + 1 {
        return Err(RiskError::NotEnoughHistory);
    }
    let n_assets = snapshots[0].len();
    if snapshots.iter().any(|s| s.len() != n_assets) {
        return Err(RiskError::RaggedSnapshots);
    }

    // Exposure per asset.
    let mut exposure = alloc::vec![0i128; n_assets];
    for (a, p) in target_assets.iter().zip(positions) {
        let a = *a as usize;
        if a >= n_assets {
            return Err(RiskError::BadTarget);
        }
        exposure[a] += *p;
    }

    // Portfolio P&L for each period.
    let mut pnl: Vec<i128> = Vec::with_capacity(snapshots.len() - 1);
    for w in snapshots.windows(2) {
        let mut period = 0i128;
        for a in 0..n_assets {
            let (p0, p1) = (w[0][a].price, w[1][a].price);
            if p0 <= 0 || p1 <= 0 {
                return Err(RiskError::BadPrice);
            }
            let ret = (p1 - p0) * SCALE / p0;
            period += exposure[a] * ret / SCALE;
        }
        pnl.push(period);
    }
    pnl.sort_unstable();

    // 5th-percentile outcome; VaR is the loss there (never negative).
    let idx = pnl.len() * 5 / 100;
    let loss = (-pnl[idx]).max(0);
    if total <= 0 {
        return Ok(0);
    }
    // Round up so the engine never understates risk.
    let bps = (loss * BPS + total - 1) / total;
    Ok(bps.min(u32::MAX as i128) as u32)
}

/// Run the full check. Returns the journal bytes on success; the guest
/// panics on error, so no proof exists for a move that breaks the policy.
pub fn evaluate(input: &Input) -> Result<[u8; JOURNAL_LEN], RiskError> {
    let t = input.target as usize;
    if t >= input.positions.len() || input.target_assets.len() != input.positions.len() {
        return Err(RiskError::BadTarget);
    }
    if input.amount <= 0 || input.amount > input.idle {
        return Err(RiskError::BadAmount);
    }

    let total: i128 = input.idle + input.positions.iter().sum::<i128>();
    let mut after = input.positions.clone();
    after[t] += input.amount;

    let var = var_bps(&input.snapshots, &input.target_assets, &after, total)?;
    if var > input.max_var_bps {
        return Err(RiskError::VarAboveLimit {
            var_bps: var,
            max_var_bps: input.max_var_bps,
        });
    }

    let head = chain_head(input.initial_head, &input.snapshots);
    let pos = positions_hash(&input.target_assets, &input.positions, input.idle);
    Ok(journal(
        &head,
        &pos,
        input.nonce,
        input.target,
        input.amount,
        input.max_var_bps,
        var,
    ))
}

/// Matches `Treasury::expected_journal`.
pub fn journal(
    head: &[u8; 32],
    positions_hash: &[u8; 32],
    nonce: u64,
    target: u32,
    amount: i128,
    max_var_bps: u32,
    var_bps: u32,
) -> [u8; JOURNAL_LEN] {
    let mut j = [0u8; JOURNAL_LEN];
    j[0..32].copy_from_slice(head);
    j[32..64].copy_from_slice(positions_hash);
    j[64..72].copy_from_slice(&nonce.to_be_bytes());
    j[72..76].copy_from_slice(&target.to_be_bytes());
    j[76..92].copy_from_slice(&amount.to_be_bytes());
    j[92..96].copy_from_slice(&max_var_bps.to_be_bytes());
    j[96..100].copy_from_slice(&var_bps.to_be_bytes());
    j
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;
    use alloc::vec;

    fn hex(b: &[u8]) -> std::string::String {
        b.iter().map(|x| std::format!("{x:02x}")).collect()
    }

    /// USDC flat at 1.00; XLM alternates +/-`swing` percent around 0.30.
    fn history(n: usize, swing: i128) -> Vec<Vec<Price>> {
        (0..n)
            .map(|i| {
                let xlm = if i % 2 == 0 { 3_000_000 } else { 3_000_000 * (100 - swing) / 100 };
                vec![
                    Price { price: 10_000_000, timestamp: i as u64 },
                    Price { price: xlm, timestamp: i as u64 },
                ]
            })
            .collect()
    }

    fn input(amount: i128, target: u32, swing: i128) -> Input {
        Input {
            initial_head: [0; 32],
            snapshots: history(40, swing),
            target_assets: vec![0, 1],
            positions: vec![0, 0],
            idle: 1_000_000,
            nonce: 0,
            target,
            amount,
            max_var_bps: 200,
        }
    }

    #[test]
    fn stablecoin_allocation_has_zero_var() {
        let j = evaluate(&input(250_000, 0, 10)).unwrap();
        assert_eq!(u32::from_be_bytes(j[96..100].try_into().unwrap()), 0);
    }

    #[test]
    fn volatile_allocation_is_measured() {
        // 10% of book in an asset that drops 10%: VaR ~= 1% = 100 bps.
        let j = evaluate(&input(100_000, 1, 10)).unwrap();
        let v = u32::from_be_bytes(j[96..100].try_into().unwrap());
        assert!((100..=101).contains(&v), "var = {v}");
    }

    #[test]
    fn reckless_allocation_cannot_be_proven() {
        // 25% of book in an asset that drops 20%: VaR = 5% > 2% limit.
        let e = evaluate(&input(250_000, 1, 20)).unwrap_err();
        assert!(matches!(e, RiskError::VarAboveLimit { var_bps: 500, .. }));
    }

    #[test]
    fn needs_history() {
        let mut i = input(1, 0, 10);
        i.snapshots.truncate(MIN_RETURNS);
        assert_eq!(evaluate(&i), Err(RiskError::NotEnoughHistory));
    }

    #[test]
    fn rejects_bad_amounts_and_targets() {
        assert_eq!(evaluate(&input(0, 0, 1)), Err(RiskError::BadAmount));
        assert_eq!(evaluate(&input(2_000_000, 0, 1)), Err(RiskError::BadAmount));
        assert_eq!(evaluate(&input(1, 5, 1)), Err(RiskError::BadTarget));
    }

    #[test]
    fn journal_layout() {
        let j = journal(&[1; 32], &[2; 32], 3, 4, 5, 6, 7);
        assert_eq!(j.len(), 100);
        assert_eq!(&j[64..72], &3u64.to_be_bytes());
        assert_eq!(&j[96..100], &7u32.to_be_bytes());
    }

    /// Shared vectors: the contract tests assert the same hex values, which
    /// proves both sides hash identically.
    #[test]
    fn cross_check_vectors() {
        let snap = vec![vec![
            Price { price: 10_000_000, timestamp: 1_000_000 },
            Price { price: 1_200_000, timestamp: 1_000_000 },
        ]];
        assert_eq!(hex(&chain_head([0; 32], &snap)), CHAIN_VECTOR);
        assert_eq!(hex(&positions_hash(&[0, 1], &[0, 0], 1_000_000)), POSITIONS_VECTOR);
    }

    const CHAIN_VECTOR: &str = "5800259924a6244bd2d1a86290c4ed832dfaf29216489767706eceb22b886b13";
    const POSITIONS_VECTOR: &str = "65b554b7345f7dce0ddd8d9ddb4e78dced12be1cf9b40211432e1e9a6a6fdd5e";
}
