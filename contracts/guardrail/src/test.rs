#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, String,
};

struct Setup {
    env: Env,
    client: GuardrailClient<'static>,
    token: Address,
    owner: Address,
    agent: Address,
    provider: Address,
    provider2: Address,
    stranger: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_800_000_000);
    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let provider = Address::generate(&env);
    let provider2 = Address::generate(&env);
    let stranger = Address::generate(&env);
    let token_admin = Address::generate(&env);
    let token = env
        .register_stellar_asset_contract_v2(token_admin)
        .address();
    let contract_id = env.register(Guardrail, ());
    let client = GuardrailClient::new(&env, &contract_id);
    // daily cap 100, per-provider cap 60 (base units)
    client.init(&owner, &agent, &token, &100, &60);
    StellarAssetClient::new(&env, &token).mint(&contract_id, &1_000);
    client.allow_provider(&provider, &true);
    client.allow_provider(&provider2, &true);
    Setup {
        env,
        client,
        token,
        owner,
        agent,
        provider,
        provider2,
        stranger,
    }
}

fn memo(env: &Env) -> String {
    String::from_str(env, "x402:/data")
}

#[test]
fn pay_within_caps_transfers_and_tracks() {
    let s = setup();
    assert!(s.client.pay(&s.provider, &40, &memo(&s.env)));
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.provider), 40);
    assert_eq!(s.client.spent_today(), 40);
    assert_eq!(s.client.remaining_today(), 60);
    assert_eq!(s.client.spent_with(&s.provider), 40);
    assert_eq!(s.client.counts(), (1, 0));
    assert_eq!(s.client.balance(), 960);
}

#[test]
fn over_provider_cap_blocked_no_transfer() {
    let s = setup();
    assert!(s.client.pay(&s.provider, &50, &memo(&s.env)));
    // 50 + 20 > provider cap 60, still under daily 100
    assert!(!s.client.pay(&s.provider, &20, &memo(&s.env)));
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.provider), 50);
    assert_eq!(s.client.spent_today(), 50);
    assert_eq!(s.client.counts(), (1, 1));
}

#[test]
fn over_daily_cap_blocked_across_providers() {
    let s = setup();
    assert!(s.client.pay(&s.provider, &60, &memo(&s.env)));
    assert!(s.client.pay(&s.provider2, &40, &memo(&s.env)));
    assert!(!s.client.pay(&s.provider2, &1, &memo(&s.env)));
    assert_eq!(s.client.spent_today(), 100);
    assert_eq!(s.client.remaining_today(), 0);
    assert_eq!(s.client.counts(), (2, 1));
}

#[test]
fn non_allowlisted_blocked() {
    let s = setup();
    assert!(!s.client.pay(&s.stranger, &10, &memo(&s.env)));
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.stranger), 0);
    assert_eq!(s.client.counts(), (0, 1));
}

#[test]
fn paused_blocks_then_unpause_allows() {
    let s = setup();
    s.client.set_paused(&true);
    assert!(!s.client.pay(&s.provider, &10, &memo(&s.env)));
    s.client.set_paused(&false);
    assert!(s.client.pay(&s.provider, &10, &memo(&s.env)));
    assert_eq!(s.client.counts(), (1, 1));
}

#[test]
fn caps_reset_next_day() {
    let s = setup();
    assert!(s.client.pay(&s.provider, &60, &memo(&s.env)));
    assert!(!s.client.pay(&s.provider, &1, &memo(&s.env)));
    s.env
        .ledger()
        .set_timestamp(s.env.ledger().timestamp() + 86_400);
    assert_eq!(s.client.spent_today(), 0);
    assert!(s.client.pay(&s.provider, &60, &memo(&s.env)));
}

#[test]
fn owner_withdraw_and_policy_updates() {
    let s = setup();
    s.client.set_caps(&200, &150);
    let (_, _, _, daily, prov, _) = s.client.config();
    assert_eq!((daily, prov), (200, 150));
    s.client.withdraw(&s.owner, &300);
    assert_eq!(TokenClient::new(&s.env, &s.token).balance(&s.owner), 300);
    assert_eq!(s.client.balance(), 700);
    let _ = s.agent;
}

#[test]
fn invalid_amount_and_double_init_rejected() {
    let s = setup();
    assert!(s.client.try_pay(&s.provider, &0, &memo(&s.env)).is_err());
    assert!(s
        .client
        .try_init(&s.owner, &s.agent, &s.token, &100, &60)
        .is_err());
}
