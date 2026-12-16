//! zkVM guest: proves that `keel_core::evaluate` accepted the action.
//!
//! If the move breaks the risk policy, `evaluate` returns an error, the guest
//! panics, and no proof can be produced. On success the journal is exactly
//! the 100 bytes the treasury contract rebuilds in `expected_journal`.
use risc0_zkvm::guest::env;

fn main() {
    let input: keel_core::Input = env::read();
    match keel_core::evaluate(&input) {
        Ok(journal) => env::commit_slice(&journal),
        Err(e) => panic!("policy violated: {e:?}"),
    }
}
