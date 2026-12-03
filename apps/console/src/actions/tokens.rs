use laravel::model::{create, update};
use laravel::time::Timestamp;
use rand::Rng;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::models::{ApiToken, Plan, User, VALID_SCOPES, Workspace};

const BASE62: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const USER_CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

pub struct IssuedToken {
    pub record: ApiToken,
    pub plaintext: String,
}

pub fn generate_raw_token() -> String {
    let mut rng = rand::rng();
    let suffix: String = (0..32)
        .map(|_| BASE62[rng.random_range(0..BASE62.len())] as char)
        .collect();

    format!("tlp_live_{suffix}")
}

pub fn generate_device_code() -> String {
    let mut rng = rand::rng();
    (0..40)
        .map(|_| BASE62[rng.random_range(0..BASE62.len())] as char)
        .collect()
}

pub fn generate_user_code() -> String {
    let mut rng = rand::rng();
    let left: String = (0..4)
        .map(|_| USER_CODE_ALPHABET[rng.random_range(0..USER_CODE_ALPHABET.len())] as char)
        .collect();
    let right: String = (0..4)
        .map(|_| USER_CODE_ALPHABET[rng.random_range(0..USER_CODE_ALPHABET.len())] as char)
        .collect();

    format!("{left}-{right}")
}

pub fn hash_secret(raw: &str) -> String {
    let digest = Sha256::digest(raw.as_bytes());
    hex::encode(digest)
}

pub fn constant_time_hash_matches(raw: &str, stored_hash: &str) -> bool {
    let computed = hash_secret(raw);
    computed.as_bytes().ct_eq(stored_hash.as_bytes()).into()
}

pub fn token_prefix(raw: &str) -> String {
    raw.chars().take(13).collect()
}

pub fn sanitize_scopes(requested: &[String]) -> Vec<String> {
    let mut scopes: Vec<String> = requested
        .iter()
        .filter(|scope| VALID_SCOPES.contains(&scope.as_str()))
        .cloned()
        .collect();
    scopes.sort();
    scopes.dedup();

    if scopes.is_empty() {
        scopes.push("tunnel:http".to_owned());
    }

    scopes
}

pub async fn issue(
    workspace: &Workspace,
    user: &User,
    name: &str,
    scopes: &[String],
    allowed_subdomains: Option<Vec<String>>,
    expires_at: Option<Timestamp>,
) -> laravel::Result<IssuedToken> {
    let plaintext = generate_raw_token();
    let prefix = token_prefix(&plaintext);
    let hash = hash_secret(&plaintext);
    let scopes_json = serde_json::json!(sanitize_scopes(scopes));
    let allowed_json = allowed_subdomains
        .filter(|list| !list.is_empty())
        .map(|list| serde_json::json!(list));

    let record = create!(ApiToken {
        workspace_id: workspace.id,
        user_id: user.id,
        name,
        token_prefix: prefix,
        token_hash: hash,
        scopes: scopes_json,
        allowed_subdomains: allowed_json,
        expires_at,
    })
    .await?;

    Ok(IssuedToken { record, plaintext })
}

pub async fn authenticate_bearer(
    raw_token: &str,
    client_ip: Option<&str>,
) -> laravel::Result<Option<(ApiToken, User, Workspace, Plan)>> {
    let hash = hash_secret(raw_token);
    let Some(mut token) = ApiToken::query().filter(ApiToken::token_hash.eq(&hash)).first().await? else {
        return Ok(None);
    };

    if !constant_time_hash_matches(raw_token, &token.token_hash) || !token.is_active() {
        return Ok(None);
    }

    let user = User::find_or_fail(token.user_id).await?;
    if user.is_suspended() {
        return Ok(None);
    }

    let workspace = Workspace::find_or_fail(token.workspace_id).await?;
    if workspace.owner_id != user.id {
        let still_member = crate::models::WorkspaceMember::query()
            .filter(
                crate::models::WorkspaceMember::workspace_id.eq(workspace.id)
                    & crate::models::WorkspaceMember::user_id.eq(user.id),
            )
            .first()
            .await?
            .is_some();
        if !still_member {
            return Ok(None);
        }
    }
    let plan = Plan::find_or_fail(workspace.plan_id).await?;

    // Debounce last_used_at updates to at most once every 5 minutes to avoid write amplification.
    let now_ts: Timestamp = laravel::now().into();
    let should_touch = match token.last_used_at {
        None => true,
        Some(prev) => now_ts.as_second().saturating_sub(prev.as_second()) >= 300,
    };
    if should_touch {
        let ip = client_ip.map(ToOwned::to_owned);
        update!(token {
            last_used_at: Some(laravel::now()),
            last_used_ip: ip,
        })
        .await?;
    }

    Ok(Some((token, user, workspace, plan)))
}
