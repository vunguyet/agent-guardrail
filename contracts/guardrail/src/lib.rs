#![no_std]
//! Agent Payment Guardrail — a Soroban treasury that lets an AI agent spend
//! inside owner-set limits: a daily cap, a per-provider daily cap, and a
//! provider allowlist. Over-limit or non-allowlisted payment attempts are
//! blocked (no transfer) and recorded as on-chain events, so every blocked
//! attempt is verifiable after the fact.
//!
//! The contract holds a Stellar Asset Contract (SAC) token balance (native
//! XLM SAC on testnet for the demo; USDC SAC on mainnet). The owner funds the
//! contract address with a normal transfer; the agent can only move funds
//! through `pay`, which enforces the policy before transferring.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, String,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidAmount = 3,
    InvalidCap = 4,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Owner,
    Agent,
    Token,
    DailyCap,
    ProviderCap,
    Paused,
    Allow(Address),
    SpentDay(u64),
    SpentProvider(Address, u64),
    PaymentCount,
    BlockedCount,
}

const DAY_SECS: u64 = 86_400;

fn day_index(env: &Env) -> u64 {
    env.ledger().timestamp() / DAY_SECS
}

#[contract]
pub struct Guardrail;

#[contractimpl]
impl Guardrail {
    /// Initialize once: owner, agent signer, SAC token, caps (token base
    /// units; XLM SAC uses 7 decimals, so 1 XLM = 10_000_000).
    pub fn init(
        env: Env,
        owner: Address,
        agent: Address,
        token: Address,
        daily_cap: i128,
        provider_cap: i128,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Owner) {
            return Err(Error::AlreadyInitialized);
        }
        if daily_cap <= 0 || provider_cap <= 0 || provider_cap > daily_cap {
            return Err(Error::InvalidCap);
        }
        owner.require_auth();
        let s = env.storage().instance();
        s.set(&DataKey::Owner, &owner);
        s.set(&DataKey::Agent, &agent);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::DailyCap, &daily_cap);
        s.set(&DataKey::ProviderCap, &provider_cap);
        s.set(&DataKey::Paused, &false);
        s.set(&DataKey::PaymentCount, &0u64);
        s.set(&DataKey::BlockedCount, &0u64);
        env.events().publish(
            (symbol_short!("init"),),
            (owner, agent, daily_cap, provider_cap),
        );
        Ok(())
    }

    pub fn set_caps(env: Env, daily_cap: i128, provider_cap: i128) -> Result<(), Error> {
        Self::require_owner(&env)?;
        if daily_cap <= 0 || provider_cap <= 0 || provider_cap > daily_cap {
            return Err(Error::InvalidCap);
        }
        env.storage().instance().set(&DataKey::DailyCap, &daily_cap);
        env.storage()
            .instance()
            .set(&DataKey::ProviderCap, &provider_cap);
        env.events()
            .publish((symbol_short!("caps"),), (daily_cap, provider_cap));
        Ok(())
    }

    pub fn set_agent(env: Env, agent: Address) -> Result<(), Error> {
        Self::require_owner(&env)?;
        env.storage().instance().set(&DataKey::Agent, &agent);
        env.events().publish((symbol_short!("agent"),), agent);
        Ok(())
    }

    pub fn allow_provider(env: Env, provider: Address, allowed: bool) -> Result<(), Error> {
        Self::require_owner(&env)?;
        env.storage()
            .persistent()
            .set(&DataKey::Allow(provider.clone()), &allowed);
        env.events()
            .publish((symbol_short!("allow"), provider), allowed);
        Ok(())
    }

    pub fn set_paused(env: Env, paused: bool) -> Result<(), Error> {
        Self::require_owner(&env)?;
        env.storage().instance().set(&DataKey::Paused, &paused);
        env.events().publish((symbol_short!("paused"),), paused);
        Ok(())
    }

    pub fn withdraw(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        Self::require_owner(&env)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let token_addr: Address = Self::get(&env, &DataKey::Token)?;
        token::Client::new(&env, &token_addr).transfer(
            &env.current_contract_address(),
            &to,
            &amount,
        );
        env.events()
            .publish((symbol_short!("withdraw"), to), amount);
        Ok(())
    }

    /// Agent attempts to pay `provider` `amount` base units for `memo`
    /// (e.g. an x402 endpoint id). Returns true if paid. Policy violations
    /// (paused, not allowlisted, daily cap, per-provider cap) transfer
    /// nothing, emit a `blocked` event with the reason, and return false —
    /// the blocked attempt stays verifiable on-chain.
    pub fn pay(env: Env, provider: Address, amount: i128, memo: String) -> Result<bool, Error> {
        let agent: Address = Self::get(&env, &DataKey::Agent)?;
        agent.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let day = day_index(&env);
        let paused: bool = Self::get(&env, &DataKey::Paused)?;
        let allowed: bool = env
            .storage()
            .persistent()
            .get(&DataKey::Allow(provider.clone()))
            .unwrap_or(false);
        let daily_cap: i128 = Self::get(&env, &DataKey::DailyCap)?;
        let provider_cap: i128 = Self::get(&env, &DataKey::ProviderCap)?;
        let spent_today: i128 = env
            .storage()
            .persistent()
            .get(&DataKey::SpentDay(day))
            .unwrap_or(0);
        let spent_provider: i128 = env
            .storage()
            .persistent()
            .get(&DataKey::SpentProvider(provider.clone(), day))
            .unwrap_or(0);

        let reason = if paused {
            Some(symbol_short!("paused"))
        } else if !allowed {
            Some(symbol_short!("not_allow"))
        } else if spent_today + amount > daily_cap {
            Some(symbol_short!("daily_cap"))
        } else if spent_provider + amount > provider_cap {
            Some(symbol_short!("prov_cap"))
        } else {
            None
        };

        if let Some(reason) = reason {
            let blocked: u64 = Self::get(&env, &DataKey::BlockedCount)?;
            env.storage()
                .instance()
                .set(&DataKey::BlockedCount, &(blocked + 1));
            env.events().publish(
                (symbol_short!("blocked"), provider),
                (amount, reason, memo),
            );
            return Ok(false);
        }

        let token_addr: Address = Self::get(&env, &DataKey::Token)?;
        token::Client::new(&env, &token_addr).transfer(
            &env.current_contract_address(),
            &provider,
            &amount,
        );
        env.storage()
            .persistent()
            .set(&DataKey::SpentDay(day), &(spent_today + amount));
        env.storage().persistent().set(
            &DataKey::SpentProvider(provider.clone(), day),
            &(spent_provider + amount),
        );
        let count: u64 = Self::get(&env, &DataKey::PaymentCount)?;
        env.storage()
            .instance()
            .set(&DataKey::PaymentCount, &(count + 1));
        env.events()
            .publish((symbol_short!("paid"), provider), (amount, memo));
        Ok(true)
    }

    pub fn config(env: Env) -> Result<(Address, Address, Address, i128, i128, bool), Error> {
        Ok((
            Self::get(&env, &DataKey::Owner)?,
            Self::get(&env, &DataKey::Agent)?,
            Self::get(&env, &DataKey::Token)?,
            Self::get(&env, &DataKey::DailyCap)?,
            Self::get(&env, &DataKey::ProviderCap)?,
            Self::get(&env, &DataKey::Paused)?,
        ))
    }

    pub fn spent_today(env: Env) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::SpentDay(day_index(&env)))
            .unwrap_or(0)
    }

    pub fn remaining_today(env: Env) -> Result<i128, Error> {
        let cap: i128 = Self::get(&env, &DataKey::DailyCap)?;
        Ok(cap - Self::spent_today(env))
    }

    pub fn spent_with(env: Env, provider: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::SpentProvider(provider, day_index(&env)))
            .unwrap_or(0)
    }

    pub fn is_allowed(env: Env, provider: Address) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::Allow(provider))
            .unwrap_or(false)
    }

    pub fn counts(env: Env) -> Result<(u64, u64), Error> {
        Ok((
            Self::get(&env, &DataKey::PaymentCount)?,
            Self::get(&env, &DataKey::BlockedCount)?,
        ))
    }

    pub fn balance(env: Env) -> Result<i128, Error> {
        let token_addr: Address = Self::get(&env, &DataKey::Token)?;
        Ok(token::Client::new(&env, &token_addr).balance(&env.current_contract_address()))
    }

    fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(
        env: &Env,
        key: &DataKey,
    ) -> Result<T, Error> {
        env.storage()
            .instance()
            .get(key)
            .ok_or(Error::NotInitialized)
    }

    fn require_owner(env: &Env) -> Result<(), Error> {
        let owner: Address = Self::get(env, &DataKey::Owner)?;
        owner.require_auth();
        Ok(())
    }
}

mod test;
