extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger},
    vec, Address, Bytes, BytesN, Env,
};

// ------------------------------------------------------------------ mocks

/// Oracle whose prices the test sets directly.
#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set(env: Env, asset: OracleAsset, price: i128, timestamp: u64) {
        env.storage()
            .instance()
            .set(&asset, &PriceData { price, timestamp });
    }
    pub fn lastprice(env: Env, asset: OracleAsset) -> Option<PriceData> {
        env.storage().instance().get(&asset)
    }
    /// History: `records` rounds, newest first, every 300s back from the last
    /// price, with the price moving +1 per round going forward.
    pub fn prices(env: Env, asset: OracleAsset, records: u32) -> Option<Vec<PriceData>> {
        let last: PriceData = env.storage().instance().get(&asset)?;
        let mut v = Vec::new(&env);
        // Like Reflector on testnet: one more record than asked for.
        for i in 0..=records {
            v.push_back(PriceData {
                price: last.price - i as i128,
                timestamp: last.timestamp - 300 * i as u64,
            });
        }
        Some(v)
    }
}

/// Stand-in for the Groth16 verifier: a "seal" is valid only if it equals the
/// journal digest it claims to prove. Good enough to test that the contract
/// binds the proof to its own state.
#[contract]
pub struct MockVerifier;

#[contractimpl]
impl MockVerifier {
    pub fn verify(_env: Env, seal: Bytes, _image_id: BytesN<32>, journal: BytesN<32>) {
        if seal != Bytes::from(journal) {
            panic!("invalid proof");
        }
    }
}

/// Allocation target that returns funds to the vault, like the hold adapter.
#[contract]
pub struct MockAdapter;

#[contractimpl]
impl MockAdapter {
    pub fn init(env: Env, vault: Address, token: Address) {
        env.storage().instance().set(&0u32, &vault);
        env.storage().instance().set(&1u32, &token);
    }
    pub fn release(env: Env, amount: i128) {
        let vault: Address = env.storage().instance().get(&0u32).unwrap();
        vault.require_auth();
        let tok: Address = env.storage().instance().get(&1u32).unwrap();
        token::Client::new(&env, &tok).transfer(&env.current_contract_address(), &vault, &amount);
    }
}

// ---------------------------------------------------------------- fixture

struct Fx<'a> {
    env: Env,
    vault: TreasuryClient<'a>,
    oracle: MockOracleClient<'a>,
    token: Address,
    usdc: Address,
    xlm: Address,
    targets: [Address; 2],
    admin: Address,
    agent: Address,
}

const INTERVAL: u64 = 300;

fn setup<'a>() -> Fx<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = sac.address();

    let oracle_id = env.register(MockOracle, ());
    let oracle = MockOracleClient::new(&env, &oracle_id);
    let verifier = env.register(MockVerifier, ());

    let usdc = Address::generate(&env);
    let xlm = Address::generate(&env);
    let assets = vec![
        &env,
        OracleAsset::Stellar(usdc.clone()),
        OracleAsset::Stellar(xlm.clone()),
    ];
    let targets = [env.register(MockAdapter, ()), env.register(MockAdapter, ())];
    let agent = Address::generate(&env);
    let policy = Policy {
        targets: vec![
            &env,
            Target { addr: targets[0].clone(), asset: 0 },
            Target { addr: targets[1].clone(), asset: 1 },
        ],
        max_move_bps: 2_500,
        max_var_bps: 200,
        cooldown_secs: 600,
        snapshot_interval_secs: INTERVAL,
        max_price_age_secs: 120,
    };

    let vault_id = env.register(
        Treasury,
        (
            admin.clone(),
            agent.clone(),
            token.clone(),
            oracle_id,
            assets,
            verifier,
            BytesN::from_array(&env, &[7u8; 32]),
            policy,
        ),
    );
    token::StellarAssetClient::new(&env, &token).mint(&vault_id, &1_000_000);
    for t in &targets {
        MockAdapterClient::new(&env, t).init(&vault_id, &token);
    }

    Fx {
        vault: TreasuryClient::new(&env, &vault_id),
        oracle,
        token,
        env,
        usdc,
        xlm,
        targets,
        admin,
        agent,
    }
}

impl Fx<'_> {
    fn prices(&self, usdc: i128, xlm: i128) {
        let now = self.env.ledger().timestamp();
        self.oracle.set(&OracleAsset::Stellar(self.usdc.clone()), &usdc, &now);
        self.oracle.set(&OracleAsset::Stellar(self.xlm.clone()), &xlm, &now);
    }

    fn advance(&self, secs: u64) {
        let t = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(t + secs);
    }

    /// What an honest prover would produce for this action.
    fn prove(&self, action: &Action, var_bps: u32) -> Bytes {
        let j = self.vault.expected_journal(action, &var_bps);
        Bytes::from(self.env.crypto().sha256(&j).to_bytes())
    }
}

// ------------------------------------------------------------------ tests

#[test]
fn snapshot_extends_hash_chain() {
    let fx = setup();
    let h0 = fx.vault.head();
    fx.prices(10_000_000, 1_200_000);
    let h1 = fx.vault.snapshot();
    assert_ne!(h0, h1);
    assert_eq!(fx.vault.snapshot_seq(), 1);

    fx.advance(INTERVAL);
    fx.prices(10_000_000, 1_250_000);
    let h2 = fx.vault.snapshot();
    assert_ne!(h1, h2);
    assert_eq!(fx.vault.head(), h2);
}

#[test]
fn snapshot_rate_limited() {
    let fx = setup();
    fx.prices(1, 1);
    fx.vault.snapshot();
    fx.advance(INTERVAL - 1);
    fx.prices(1, 1);
    let r = fx.vault.try_snapshot();
    assert_eq!(r, Err(Ok(Error::SnapshotTooSoon.into())));
}

#[test]
fn snapshot_rejects_stale_price() {
    let fx = setup();
    fx.prices(1, 1);
    fx.advance(121);
    assert_eq!(fx.vault.try_snapshot(), Err(Ok(Error::StalePrice.into())));
}

#[test]
fn valid_proof_moves_funds() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();

    let action = Action { target: 0, amount: 200_000 };
    let seal = fx.prove(&action, 50);
    fx.vault.execute(&action, &50, &seal);

    assert_eq!(fx.vault.positions(), vec![&fx.env, 200_000i128, 0]);
    assert_eq!(fx.vault.idle(), 800_000);
    assert_eq!(fx.vault.nonce(), 1);
    let tok = token::Client::new(&fx.env, &fx.token);
    assert_eq!(tok.balance(&fx.targets[0]), 200_000);
}

#[test]
fn lying_about_var_is_rejected() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();

    // Real proof says VaR = 190; agent claims 50 to look safer.
    let action = Action { target: 1, amount: 200_000 };
    let seal = fx.prove(&action, 190);
    assert!(fx.vault.try_execute(&action, &50, &seal).is_err());
}

#[test]
fn proof_for_different_action_is_rejected() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();

    let proven = Action { target: 0, amount: 100_000 };
    let seal = fx.prove(&proven, 50);
    let swapped = Action { target: 1, amount: 100_000 };
    assert!(fx.vault.try_execute(&swapped, &50, &seal).is_err());
}

#[test]
fn proof_goes_stale_after_new_snapshot() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    let action = Action { target: 0, amount: 100_000 };
    let seal = fx.prove(&action, 50);

    fx.advance(INTERVAL);
    fx.prices(10_000_000, 900_000);
    fx.vault.snapshot();
    assert!(fx.vault.try_execute(&action, &50, &seal).is_err());
}

#[test]
fn proof_cannot_be_replayed() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    let action = Action { target: 0, amount: 100_000 };
    let seal = fx.prove(&action, 50);
    fx.vault.execute(&action, &50, &seal);

    fx.advance(600);
    assert!(fx.vault.try_execute(&action, &50, &seal).is_err());
}

#[test]
fn policy_limits_checked_before_proof() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();

    let too_big = Action { target: 0, amount: 250_001 };
    let seal = fx.prove(&too_big, 50);
    assert_eq!(
        fx.vault.try_execute(&too_big, &50, &seal),
        Err(Ok(Error::MoveTooLarge.into()))
    );

    let over_var = Action { target: 0, amount: 1_000 };
    let seal = fx.prove(&over_var, 201);
    assert_eq!(
        fx.vault.try_execute(&over_var, &201, &seal),
        Err(Ok(Error::VarAboveLimit.into()))
    );

    let bad_target = Action { target: 9, amount: 1_000 };
    assert_eq!(
        fx.vault.try_execute(&bad_target, &50, &Bytes::new(&fx.env)),
        Err(Ok(Error::BadTarget.into()))
    );
}

#[test]
fn cooldown_and_pause() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    let a = Action { target: 0, amount: 1_000 };
    fx.vault.execute(&a, &10, &fx.prove(&a, 10));

    let seal = fx.prove(&a, 10);
    assert_eq!(
        fx.vault.try_execute(&a, &10, &seal),
        Err(Ok(Error::Cooldown.into()))
    );

    fx.advance(600);
    fx.vault.set_paused(&true);
    let seal = fx.prove(&a, 10);
    assert_eq!(
        fx.vault.try_execute(&a, &10, &seal),
        Err(Ok(Error::Paused.into()))
    );
    fx.vault.set_paused(&false);
    fx.vault.execute(&a, &10, &seal);
    assert_eq!(fx.vault.nonce(), 2);
}

#[test]
fn journal_layout_is_100_bytes() {
    let fx = setup();
    let j = fx
        .vault
        .expected_journal(&Action { target: 0, amount: 1 }, &0);
    assert_eq!(j.len(), 100);
}

/// Same vectors as `prover/core` `cross_check_vectors`: if these two tests
/// pass, the contract and the zkVM guest hash prices and positions the same.
#[test]
fn cross_check_vectors_with_prover() {
    fn hex(b: &[u8; 32]) -> std::string::String {
        b.iter().map(|x| std::format!("{x:02x}")).collect()
    }
    let fx = setup();
    assert_eq!(
        hex(&fx.vault.positions_hash().to_array()),
        "65b554b7345f7dce0ddd8d9ddb4e78dced12be1cf9b40211432e1e9a6a6fdd5e"
    );
    fx.prices(10_000_000, 1_200_000);
    assert_eq!(
        hex(&fx.vault.snapshot().to_array()),
        "5800259924a6244bd2d1a86290c4ed832dfaf29216489767706eceb22b886b13"
    );
}

#[test]
fn backfill_matches_replaying_rounds_one_by_one() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    // Mock returns records + 1 rounds, like Reflector; all are used.
    let head = fx.vault.backfill(&3);
    assert_eq!(fx.vault.snapshot_seq(), 4);

    // Recompute the chain by hand, oldest round first.
    let now = fx.env.ledger().timestamp();
    let mut h = [0u8; 32];
    for i in (0..4u64).rev() {
        let mut b = Bytes::from_array(&fx.env, &h);
        for base in [10_000_000i128, 1_200_000] {
            b.extend_from_array(&(base - i as i128).to_be_bytes());
            b.extend_from_array(&(now - 300 * i).to_be_bytes());
        }
        h = fx.env.crypto().sha256(&b).to_array();
    }
    assert_eq!(head.to_array(), h);
}

#[test]
fn backfill_only_once_and_before_snapshots() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    assert_eq!(fx.vault.try_backfill(&5), Err(Ok(Error::AlreadySeeded.into())));
}

#[test]
fn snapshot_event_carries_hashed_data() {
    use soroban_sdk::testutils::Events;
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    let events = fx.env.events().all();
    assert!(!events.events().is_empty());
}

// ------------------------------------------------------- bills and reserve

fn invoice(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn last_auth(env: &Env) -> Address {
    env.auths().last().unwrap().0.clone()
}

#[test]
fn agent_pays_approved_vendor_within_budget() {
    let fx = setup();
    let payroll = Address::generate(&fx.env);
    fx.vault.set_vendor(&payroll, &String::from_str(&fx.env, "Payroll"), &100_000);
    assert_eq!(last_auth(&fx.env), fx.admin);

    fx.vault.pay(&invoice(&fx.env, 1), &payroll, &60_000);
    assert_eq!(last_auth(&fx.env), fx.agent);
    let tok = token::Client::new(&fx.env, &fx.token);
    assert_eq!(tok.balance(&payroll), 60_000);
    assert_eq!(fx.vault.idle(), 940_000);
    assert_eq!(fx.vault.vendors().get(0).unwrap().spent, 60_000);
    assert_eq!(fx.vault.paid(&invoice(&fx.env, 1)), Some(60_000));
}

#[test]
fn unknown_or_disabled_vendor_is_refused() {
    let fx = setup();
    let stranger = Address::generate(&fx.env);
    assert_eq!(
        fx.vault.try_pay(&invoice(&fx.env, 1), &stranger, &10),
        Err(Ok(Error::UnknownVendor.into()))
    );
    fx.vault.set_vendor(&stranger, &String::from_str(&fx.env, "Was approved"), &0);
    assert_eq!(
        fx.vault.try_pay(&invoice(&fx.env, 1), &stranger, &10),
        Err(Ok(Error::UnknownVendor.into()))
    );
}

#[test]
fn budget_is_enforced_and_resets_each_period() {
    let fx = setup();
    let cloud = Address::generate(&fx.env);
    fx.vault.set_vendor(&cloud, &String::from_str(&fx.env, "Cloud"), &50_000);
    fx.vault.pay(&invoice(&fx.env, 1), &cloud, &30_000);
    assert_eq!(
        fx.vault.try_pay(&invoice(&fx.env, 2), &cloud, &20_001),
        Err(Ok(Error::OverBudget.into()))
    );
    fx.vault.pay(&invoice(&fx.env, 2), &cloud, &20_000);

    fx.advance(PERIOD_SECS);
    assert_eq!(fx.vault.vendors().get(0).unwrap().spent, 0);
    fx.vault.pay(&invoice(&fx.env, 3), &cloud, &50_000);
}

#[test]
fn invoice_is_paid_only_once() {
    let fx = setup();
    let legal = Address::generate(&fx.env);
    fx.vault.set_vendor(&legal, &String::from_str(&fx.env, "Legal"), &100_000);
    fx.vault.pay(&invoice(&fx.env, 7), &legal, &1_000);
    assert_eq!(
        fx.vault.try_pay(&invoice(&fx.env, 7), &legal, &1_000),
        Err(Ok(Error::AlreadyPaid.into()))
    );
}

#[test]
fn paying_bills_stops_when_paused() {
    let fx = setup();
    let v = Address::generate(&fx.env);
    fx.vault.set_vendor(&v, &String::from_str(&fx.env, "V"), &100);
    fx.vault.set_paused(&true);
    assert_eq!(fx.vault.try_pay(&invoice(&fx.env, 1), &v, &10), Err(Ok(Error::Paused.into())));
}

#[test]
fn investments_never_touch_the_bill_reserve() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    let payroll = Address::generate(&fx.env);
    fx.vault.set_vendor(&payroll, &String::from_str(&fx.env, "Payroll"), &800_000);
    assert_eq!(fx.vault.reserve(), 800_000);

    // Idle 1,000,000 - reserve 800,000 = 200,000 spare.
    let too_much = Action { target: 0, amount: 200_001 };
    assert_eq!(
        fx.vault.try_execute(&too_much, &10, &fx.prove(&too_much, 10)),
        Err(Ok(Error::BelowReserve.into()))
    );
    let ok = Action { target: 0, amount: 200_000 };
    fx.vault.execute(&ok, &10, &fx.prove(&ok, 10));

    // Paying a bill uses up budget, so the reserve shrinks with it.
    fx.vault.pay(&invoice(&fx.env, 1), &payroll, &300_000);
    assert_eq!(fx.vault.reserve(), 500_000);
    assert_eq!(fx.vault.idle(), 500_000);
}

#[test]
fn agent_recalls_funds_without_a_proof() {
    let fx = setup();
    fx.prices(10_000_000, 1_200_000);
    fx.vault.snapshot();
    let a = Action { target: 1, amount: 100_000 };
    fx.vault.execute(&a, &10, &fx.prove(&a, 10));
    let before = fx.vault.positions_hash();

    fx.vault.recall(&1, &40_000);
    assert_eq!(fx.vault.positions(), vec![&fx.env, 0i128, 60_000]);
    assert_eq!(fx.vault.idle(), 940_000);
    // A pending proof for the old positions no longer matches.
    assert_ne!(fx.vault.positions_hash(), before);
    assert_eq!(fx.vault.try_recall(&1, &60_001), Err(Ok(Error::BadAmount.into())));
}
