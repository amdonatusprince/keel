//! Melo treasury vault.
//!
//! Every way money leaves the vault is bounded by rules the company owns:
//! - Investing: an AI agent may move idle funds only with a RISC Zero proof
//!   that the move keeps the portfolio's Value-at-Risk inside the policy. The
//!   proof's inputs are bound to an on-chain price hash chain, so the agent
//!   cannot feed the prover fake prices. An investment may also never dip into
//!   the bill reserve: what approved vendors may still be paid this period.
//! - Bills: the agent key may pay only vendors the admin approved, within each
//!   vendor's monthly budget, and each invoice only once.
//! - Recalling: the agent key may bring invested funds back to the vault,
//!   which only lowers risk.
//! See ARCHITECTURE.md.
#![no_std]
#![allow(deprecated)] // env.events().publish is fine for a scaffold

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error,
    symbol_short, token, Address, Bytes, BytesN, Env, Map, String, Symbol, Vec,
};

#[cfg(test)]
mod test;

const BPS: i128 = 10_000;
/// Vendor budgets reset every 30 days (fixed windows from the Unix epoch).
pub const PERIOD_SECS: u64 = 30 * 24 * 60 * 60;
/// Paid-invoice records live about a year.
const PAID_TTL: u32 = 6_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    BadTarget = 1,
    BadAmount = 2,
    MoveTooLarge = 3,
    Cooldown = 4,
    Paused = 5,
    SnapshotTooSoon = 6,
    NoPrice = 7,
    StalePrice = 8,
    InsufficientIdle = 9,
    VarAboveLimit = 10,
    BadPolicy = 11,
    AlreadySeeded = 12,
    /// The investment would leave less idle cash than the bill reserve.
    BelowReserve = 13,
    UnknownVendor = 14,
    OverBudget = 15,
    AlreadyPaid = 16,
}

/// Matches the asset type of Reflector-style oracles (SEP-40).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OracleAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData>;
    /// Last `records` prices, newest first.
    fn prices(env: Env, asset: OracleAsset, records: u32) -> Option<Vec<PriceData>>;
}

/// Interface of the Nethermind RISC Zero Groth16 verifier on Stellar.
/// `journal` is the sha256 digest of the guest's journal bytes.
#[contractclient(name = "VerifierClient")]
pub trait Verifier {
    fn verify(env: Env, seal: Bytes, image_id: BytesN<32>, journal: BytesN<32>);
}

/// Allocation targets (hold adapters today; Blend / DeFindex later) return
/// funds to the vault on request.
#[contractclient(name = "AdapterClient")]
pub trait Adapter {
    fn release(env: Env, amount: i128);
}

/// A destination the agent may allocate to. `asset` is the index into the
/// tracked oracle assets whose price drives this position's value.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Target {
    pub addr: Address,
    pub asset: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub targets: Vec<Target>,
    /// Largest single move, as bps of total treasury value.
    pub max_move_bps: u32,
    /// Largest one-period 95% VaR the portfolio may have after a move, in bps.
    pub max_var_bps: u32,
    pub cooldown_secs: u64,
    pub snapshot_interval_secs: u64,
    pub max_price_age_secs: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Action {
    pub target: u32,
    /// Units of the treasury token to allocate from the idle balance.
    pub amount: i128,
}

/// An approved payee and its budget. `spent` counts payments in `period`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vendor {
    pub name: String,
    pub monthly_cap: i128,
    pub spent: i128,
    pub period: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VendorInfo {
    pub addr: Address,
    pub name: String,
    pub monthly_cap: i128,
    /// Paid so far in the current period.
    pub spent: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Agent,
    Vendors,
    Paid(BytesN<32>),
    Admin,
    Token,
    Oracle,
    Assets,
    Verifier,
    ImageId,
    Policy,
    Positions,
    Head,
    SnapSeq,
    LastSnap,
    Nonce,
    LastExec,
    Paused,
}

#[contract]
pub struct Treasury;

#[contractimpl]
impl Treasury {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        agent: Address,
        token: Address,
        oracle: Address,
        assets: Vec<OracleAsset>,
        verifier: Address,
        image_id: BytesN<32>,
        policy: Policy,
    ) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Agent, &agent);
        s.set(&Key::Vendors, &Map::<Address, Vendor>::new(&env));
        s.set(&Key::Token, &token);
        s.set(&Key::Oracle, &oracle);
        s.set(&Key::Assets, &assets);
        s.set(&Key::Verifier, &verifier);
        s.set(&Key::ImageId, &image_id);
        s.set(&Key::Head, &BytesN::from_array(&env, &[0u8; 32]));
        s.set(&Key::SnapSeq, &0u64);
        s.set(&Key::LastSnap, &0u64);
        s.set(&Key::Nonce, &0u64);
        s.set(&Key::LastExec, &0u64);
        s.set(&Key::Paused, &false);
        Self::store_policy(&env, &policy, true);
    }

    // ---------------------------------------------------------------- admin

    /// Replace the policy. Existing positions are kept when the target list
    /// keeps its length; otherwise the policy must be set while all funds are
    /// idle.
    pub fn set_policy(env: Env, policy: Policy) {
        Self::admin(&env).require_auth();
        Self::store_policy(&env, &policy, false);
        env.events().publish((symbol_short!("policy"),), policy.max_var_bps);
    }

    /// Point the vault at a new guest program (a new risk engine release).
    pub fn set_image_id(env: Env, image_id: BytesN<32>) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&Key::ImageId, &image_id);
    }

    pub fn set_paused(env: Env, paused: bool) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&Key::Paused, &paused);
        env.events().publish((symbol_short!("paused"),), paused);
    }

    /// The key that may pay bills and recall funds. It cannot invest: that
    /// needs a proof.
    pub fn set_agent(env: Env, agent: Address) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&Key::Agent, &agent);
    }

    /// Approve a vendor with a monthly budget, or change its budget. A cap of
    /// 0 stops all payments to it. Spending this period is kept.
    pub fn set_vendor(env: Env, vendor: Address, name: String, monthly_cap: i128) {
        Self::admin(&env).require_auth();
        if monthly_cap < 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let s = env.storage().instance();
        let mut vendors: Map<Address, Vendor> = s.get(&Key::Vendors).unwrap();
        let period = Self::period(&env);
        let spent = match vendors.get(vendor.clone()) {
            Some(v) if v.period == period => v.spent,
            _ => 0,
        };
        vendors.set(vendor.clone(), Vendor { name, monthly_cap, spent, period });
        s.set(&Key::Vendors, &vendors);
        env.events().publish((symbol_short!("vendor"), vendor), monthly_cap);
    }

    // ---------------------------------------------------------------- bills

    /// Pay an invoice. Only the agent key may call; the vault checks the
    /// vendor is approved, the payment fits its budget for this period, and
    /// the invoice (an id the agent derives from vendor and invoice number)
    /// was never paid before.
    pub fn pay(env: Env, invoice: BytesN<32>, vendor: Address, amount: i128) {
        Self::agent(env.clone()).require_auth();
        let s = env.storage().instance();
        if s.get::<_, bool>(&Key::Paused).unwrap() {
            panic_with_error!(&env, Error::Paused);
        }
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let mut vendors: Map<Address, Vendor> = s.get(&Key::Vendors).unwrap();
        let mut v = vendors
            .get(vendor.clone())
            .filter(|v| v.monthly_cap > 0)
            .unwrap_or_else(|| panic_with_error!(&env, Error::UnknownVendor));
        let paid = Key::Paid(invoice.clone());
        if env.storage().persistent().has(&paid) {
            panic_with_error!(&env, Error::AlreadyPaid);
        }
        let period = Self::period(&env);
        if v.period != period {
            v.period = period;
            v.spent = 0;
        }
        if v.spent + amount > v.monthly_cap {
            panic_with_error!(&env, Error::OverBudget);
        }
        if amount > Self::idle(env.clone()) {
            panic_with_error!(&env, Error::InsufficientIdle);
        }

        v.spent += amount;
        vendors.set(vendor.clone(), v);
        s.set(&Key::Vendors, &vendors);
        env.storage().persistent().set(&paid, &amount);
        env.storage().persistent().extend_ttl(&paid, PAID_TTL, PAID_TTL);

        let tok = token::Client::new(&env, &s.get::<_, Address>(&Key::Token).unwrap());
        tok.transfer(&env.current_contract_address(), &vendor, &amount);
        env.events().publish((symbol_short!("paid"), vendor), (invoice, amount));
    }

    /// Bring `amount` back from a target to the vault's idle balance. Only
    /// the agent key; no proof, because moving funds to idle only lowers risk.
    pub fn recall(env: Env, target: u32, amount: i128) {
        Self::agent(env.clone()).require_auth();
        let s = env.storage().instance();
        let policy = Self::policy(env.clone());
        let t = policy
            .targets
            .get(target)
            .unwrap_or_else(|| panic_with_error!(&env, Error::BadTarget));
        let mut positions: Vec<i128> = s.get(&Key::Positions).unwrap();
        let cur = positions.get(target).unwrap();
        if amount <= 0 || amount > cur {
            panic_with_error!(&env, Error::BadAmount);
        }
        positions.set(target, cur - amount);
        s.set(&Key::Positions, &positions);
        AdapterClient::new(&env, &t.addr).release(&amount);
        env.events().publish((symbol_short!("recall"), target), amount);
    }

    // ------------------------------------------------------------ snapshots

    /// Read every tracked price from the oracle and fold it into the price
    /// hash chain. Permissionless; rate-limited by `snapshot_interval_secs`.
    pub fn snapshot(env: Env) -> BytesN<32> {
        let s = env.storage().instance();
        let policy = Self::policy(env.clone());
        let now = env.ledger().timestamp();
        let last: u64 = s.get(&Key::LastSnap).unwrap();
        let seq: u64 = s.get(&Key::SnapSeq).unwrap();
        if seq > 0 && now < last + policy.snapshot_interval_secs {
            panic_with_error!(&env, Error::SnapshotTooSoon);
        }

        let oracle = Self::oracle(&env);
        let mut round: Vec<PriceData> = Vec::new(&env);
        for asset in Self::assets(&env).iter() {
            let p = oracle
                .lastprice(&asset)
                .unwrap_or_else(|| panic_with_error!(&env, Error::NoPrice));
            Self::check_fresh(&env, &p, now, policy.max_price_age_secs);
            round.push_back(p);
        }
        let head = Self::fold(&env, seq + 1, &round);
        s.set(&Key::LastSnap, &now);
        head
    }

    /// One-time seeding of the hash chain from the oracle's own on-chain
    /// history (SEP-40 `prices`), so a new vault has enough history for the
    /// risk engine without waiting `records` intervals. Only valid before the
    /// first snapshot. Permissionless: the data comes from the oracle, not
    /// the caller.
    pub fn backfill(env: Env, records: u32) -> BytesN<32> {
        let s = env.storage().instance();
        if s.get::<_, u64>(&Key::SnapSeq).unwrap() != 0 || records == 0 {
            panic_with_error!(&env, Error::AlreadySeeded);
        }
        let policy = Self::policy(env.clone());
        let now = env.ledger().timestamp();
        let oracle = Self::oracle(&env);
        let assets = Self::assets(&env);

        // history[a] is newest-first, as SEP-40 returns it. Reflector returns
        // up to `records + 1` entries; use every round all assets share.
        let mut history: Vec<Vec<PriceData>> = Vec::new(&env);
        let mut rounds = u32::MAX;
        for asset in assets.iter() {
            let h = oracle
                .prices(&asset, &records)
                .unwrap_or_else(|| panic_with_error!(&env, Error::NoPrice));
            if h.len() < records {
                panic_with_error!(&env, Error::NoPrice);
            }
            Self::check_fresh(&env, &h.get(0).unwrap(), now, policy.max_price_age_secs);
            rounds = rounds.min(h.len());
            history.push_back(h);
        }
        // Rounds must line up across assets, or the "same moment" assumption
        // behind portfolio returns breaks.
        for r in 0..rounds {
            let ts = history.get(0).unwrap().get(r).unwrap().timestamp;
            if history.iter().any(|h| h.get(r).unwrap().timestamp != ts) {
                panic_with_error!(&env, Error::StalePrice);
            }
        }

        let mut head = Self::head(env.clone());
        for (i, r) in (0..rounds).rev().enumerate() {
            let mut round: Vec<PriceData> = Vec::new(&env);
            for h in history.iter() {
                let p = h.get(r).unwrap();
                if p.price <= 0 {
                    panic_with_error!(&env, Error::StalePrice);
                }
                round.push_back(p);
            }
            head = Self::fold(&env, i as u64 + 1, &round);
        }
        s.set(&Key::LastSnap, &now);
        head
    }

    // ------------------------------------------------------------- execute

    /// Allocate funds to a target. Callable by anyone (the agent holds no
    /// spending keys); authorised only by a valid proof.
    pub fn execute(env: Env, action: Action, var_bps: u32, seal: Bytes) {
        let s = env.storage().instance();
        if s.get::<_, bool>(&Key::Paused).unwrap() {
            panic_with_error!(&env, Error::Paused);
        }
        let policy = Self::policy(env.clone());
        let target = policy
            .targets
            .get(action.target)
            .unwrap_or_else(|| panic_with_error!(&env, Error::BadTarget));
        if action.amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        // Cheap checks on-chain; the proof only covers what is too heavy here.
        if var_bps > policy.max_var_bps {
            panic_with_error!(&env, Error::VarAboveLimit);
        }
        let now = env.ledger().timestamp();
        let last_exec: u64 = s.get(&Key::LastExec).unwrap();
        let nonce: u64 = s.get(&Key::Nonce).unwrap();
        if nonce > 0 && now < last_exec + policy.cooldown_secs {
            panic_with_error!(&env, Error::Cooldown);
        }
        let idle = Self::idle(env.clone());
        if action.amount > idle {
            panic_with_error!(&env, Error::InsufficientIdle);
        }
        let total = Self::total_value(env.clone());
        if action.amount * BPS > total * policy.max_move_bps as i128 {
            panic_with_error!(&env, Error::MoveTooLarge);
        }
        // Money set aside for bills is never invested.
        if idle - action.amount < Self::reserve(env.clone()) {
            panic_with_error!(&env, Error::BelowReserve);
        }

        // Rebuild the journal from our own state and verify the proof.
        let journal = Self::expected_journal(env.clone(), action.clone(), var_bps);
        let digest: BytesN<32> = env.crypto().sha256(&journal).to_bytes();
        let verifier = VerifierClient::new(&env, &s.get::<_, Address>(&Key::Verifier).unwrap());
        let image_id: BytesN<32> = s.get(&Key::ImageId).unwrap();
        verifier.verify(&seal, &image_id, &digest);

        // Effects, then interaction.
        let mut positions: Vec<i128> = s.get(&Key::Positions).unwrap();
        let cur = positions.get(action.target).unwrap();
        positions.set(action.target, cur + action.amount);
        s.set(&Key::Positions, &positions);
        s.set(&Key::Nonce, &(nonce + 1));
        s.set(&Key::LastExec, &now);

        // TODO: call the target's adapter (Blend supply, DeFindex deposit,
        // CCTP depositForBurn). For now funds go to the adapter address.
        let tok = token::Client::new(&env, &s.get::<_, Address>(&Key::Token).unwrap());
        tok.transfer(&env.current_contract_address(), &target.addr, &action.amount);

        env.events().publish(
            (symbol_short!("exec"), nonce),
            (action.target, action.amount, var_bps),
        );
    }

    // --------------------------------------------------------------- views

    /// The exact bytes the zkVM guest must commit for `action` to execute.
    /// Public so the prover and tests can check they agree with the contract.
    pub fn expected_journal(env: Env, action: Action, var_bps: u32) -> Bytes {
        let s = env.storage().instance();
        let head: BytesN<32> = s.get(&Key::Head).unwrap();
        let nonce: u64 = s.get(&Key::Nonce).unwrap();
        let policy = Self::policy(env.clone());

        let mut j = Bytes::new(&env);
        j.extend_from_array(&head.to_array());
        j.extend_from_array(&Self::positions_hash(env.clone()).to_array());
        j.extend_from_array(&nonce.to_be_bytes());
        j.extend_from_array(&action.target.to_be_bytes());
        j.extend_from_array(&action.amount.to_be_bytes());
        j.extend_from_array(&policy.max_var_bps.to_be_bytes());
        j.extend_from_array(&var_bps.to_be_bytes());
        j
    }

    /// sha256 over each target's `asset (u32) || allocated (i128)`, then the
    /// idle balance (i128).
    pub fn positions_hash(env: Env) -> BytesN<32> {
        let policy = Self::policy(env.clone());
        let positions = Self::positions(env.clone());
        let mut b = Bytes::new(&env);
        for (i, t) in policy.targets.iter().enumerate() {
            b.extend_from_array(&t.asset.to_be_bytes());
            b.extend_from_array(&positions.get(i as u32).unwrap().to_be_bytes());
        }
        b.extend_from_array(&Self::idle(env.clone()).to_be_bytes());
        env.crypto().sha256(&b).to_bytes()
    }

    pub fn policy(env: Env) -> Policy {
        env.storage().instance().get(&Key::Policy).unwrap()
    }

    pub fn positions(env: Env) -> Vec<i128> {
        env.storage().instance().get(&Key::Positions).unwrap()
    }

    pub fn idle(env: Env) -> i128 {
        let tok: Address = env.storage().instance().get(&Key::Token).unwrap();
        token::Client::new(&env, &tok).balance(&env.current_contract_address())
    }

    /// Nominal value: idle plus allocated amounts (at cost).
    pub fn total_value(env: Env) -> i128 {
        let mut total = Self::idle(env.clone());
        for p in Self::positions(env).iter() {
            total += p;
        }
        total
    }

    pub fn head(env: Env) -> BytesN<32> {
        env.storage().instance().get(&Key::Head).unwrap()
    }

    pub fn snapshot_seq(env: Env) -> u64 {
        env.storage().instance().get(&Key::SnapSeq).unwrap()
    }

    pub fn nonce(env: Env) -> u64 {
        env.storage().instance().get(&Key::Nonce).unwrap()
    }

    pub fn agent(env: Env) -> Address {
        env.storage().instance().get(&Key::Agent).unwrap()
    }

    /// Approved vendors with this period's spending.
    pub fn vendors(env: Env) -> Vec<VendorInfo> {
        let period = Self::period(&env);
        let vendors: Map<Address, Vendor> = env.storage().instance().get(&Key::Vendors).unwrap();
        let mut out = Vec::new(&env);
        for (addr, v) in vendors.iter() {
            let spent = if v.period == period { v.spent } else { 0 };
            out.push_back(VendorInfo { addr, name: v.name, monthly_cap: v.monthly_cap, spent });
        }
        out
    }

    /// Idle cash investments may not touch: what approved vendors may still
    /// be paid in the current period.
    pub fn reserve(env: Env) -> i128 {
        let mut r = 0;
        for v in Self::vendors(env).iter() {
            r += (v.monthly_cap - v.spent).max(0);
        }
        r
    }

    /// Amount paid for `invoice`, if it was paid.
    pub fn paid(env: Env, invoice: BytesN<32>) -> Option<i128> {
        env.storage().persistent().get(&Key::Paid(invoice))
    }

    /// Start of the current budget period (Unix seconds).
    pub fn period_start(env: Env) -> u64 {
        Self::period(&env) * PERIOD_SECS
    }

    // ------------------------------------------------------------- helpers

    /// `head = sha256(head || price_1 || ts_1 || ... )`, then store and emit.
    /// The event carries exactly what was hashed, so anyone can rebuild the
    /// chain from RPC `getEvents`.
    fn fold(env: &Env, seq: u64, round: &Vec<PriceData>) -> BytesN<32> {
        let s = env.storage().instance();
        let head: BytesN<32> = s.get(&Key::Head).unwrap();
        let mut buf = Bytes::new(env);
        buf.extend_from_array(&head.to_array());
        for p in round.iter() {
            buf.extend_from_array(&p.price.to_be_bytes());
            buf.extend_from_array(&p.timestamp.to_be_bytes());
        }
        let new_head: BytesN<32> = env.crypto().sha256(&buf).to_bytes();
        s.set(&Key::Head, &new_head);
        s.set(&Key::SnapSeq, &seq);
        env.events()
            .publish((symbol_short!("snap"), seq), round.clone());
        new_head
    }

    /// Oracles report seconds or milliseconds; accept either for the age check.
    fn check_fresh(env: &Env, p: &PriceData, now: u64, max_age: u64) {
        let ts = if p.timestamp > 100_000_000_000 { p.timestamp / 1000 } else { p.timestamp };
        if p.price <= 0 || now.saturating_sub(ts) > max_age {
            panic_with_error!(env, Error::StalePrice);
        }
    }

    fn oracle(env: &Env) -> OracleClient<'_> {
        OracleClient::new(env, &env.storage().instance().get::<_, Address>(&Key::Oracle).unwrap())
    }

    fn assets(env: &Env) -> Vec<OracleAsset> {
        env.storage().instance().get(&Key::Assets).unwrap()
    }

    fn period(env: &Env) -> u64 {
        env.ledger().timestamp() / PERIOD_SECS
    }

    fn admin(env: &Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    fn store_policy(env: &Env, policy: &Policy, init: bool) {
        let n_assets = env
            .storage()
            .instance()
            .get::<_, Vec<OracleAsset>>(&Key::Assets)
            .unwrap()
            .len();
        if policy.targets.is_empty()
            || policy.max_move_bps == 0
            || policy.max_move_bps > BPS as u32
            || policy.max_var_bps > BPS as u32
            || policy.targets.iter().any(|t| t.asset >= n_assets)
        {
            panic_with_error!(env, Error::BadPolicy);
        }
        let s = env.storage().instance();
        let n = policy.targets.len();
        let positions = if init {
            None
        } else {
            s.get::<_, Vec<i128>>(&Key::Positions)
        };
        let positions = match positions {
            Some(p) if p.len() == n => p,
            Some(p) if p.iter().any(|v| v != 0) => panic_with_error!(env, Error::BadPolicy),
            _ => {
                let mut z = Vec::new(env);
                for _ in 0..n {
                    z.push_back(0i128);
                }
                z
            }
        };
        s.set(&Key::Positions, &positions);
        s.set(&Key::Policy, policy);
    }
}
