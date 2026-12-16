//! Placeholder allocation target: holds whatever the vault sends it and only
//! releases funds back to the vault. Stands in for a Blend / DeFindex adapter
//! in the testnet demo so funds never go to a bare address.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, token, Address, Env, String};

#[contracttype]
enum Key {
    Vault,
    Token,
    Label,
}

#[contract]
pub struct HoldAdapter;

#[contractimpl]
impl HoldAdapter {
    pub fn __constructor(env: Env, vault: Address, token: Address, label: String) {
        let s = env.storage().instance();
        s.set(&Key::Vault, &vault);
        s.set(&Key::Token, &token);
        s.set(&Key::Label, &label);
    }

    /// Send `amount` back to the vault. Only the vault can ask.
    pub fn release(env: Env, amount: i128) {
        let s = env.storage().instance();
        let vault: Address = s.get(&Key::Vault).unwrap();
        vault.require_auth();
        let tok: Address = s.get(&Key::Token).unwrap();
        token::Client::new(&env, &tok).transfer(&env.current_contract_address(), &vault, &amount);
    }

    pub fn balance(env: Env) -> i128 {
        let tok: Address = env.storage().instance().get(&Key::Token).unwrap();
        token::Client::new(&env, &tok).balance(&env.current_contract_address())
    }

    pub fn label(env: Env) -> String {
        env.storage().instance().get(&Key::Label).unwrap()
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn only_vault_can_release() {
        let env = Env::default();
        let admin = Address::generate(&env);
        let tok = env.register_stellar_asset_contract_v2(admin).address();
        let vault = Address::generate(&env);
        let id = env.register(
            HoldAdapter,
            (vault.clone(), tok.clone(), String::from_str(&env, "hold")),
        );
        let c = HoldAdapterClient::new(&env, &id);
        env.mock_all_auths();
        token::StellarAssetClient::new(&env, &tok).mint(&id, &100);
        c.release(&40);
        assert_eq!(env.auths()[0].0, vault);
        assert_eq!(c.balance(), 60);
        assert_eq!(token::Client::new(&env, &tok).balance(&vault), 40);
    }
}
