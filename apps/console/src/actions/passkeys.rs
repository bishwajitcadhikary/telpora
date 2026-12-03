use laravel::model::{create, update};
use url::Url;
use uuid::Uuid;
use webauthn_rs::prelude::{
    CreationChallengeResponse, Passkey as WebAuthnPasskey, PasskeyAuthentication, PasskeyRegistration,
    PublicKeyCredential, RegisterPublicKeyCredential, RequestChallengeResponse, Webauthn, WebauthnBuilder,
};

use crate::config::Telpora;
use crate::models::{Passkey, User};

pub fn build_webauthn() -> laravel::Result<Webauthn> {
    let telpora = Telpora::current();
    let app_cfg = laravel::config();
    let app_url = app_cfg.app.url.trim();
    let parsed_app_url = Url::parse(if app_url.is_empty() {
        "http://localhost:8000"
    } else {
        app_url
    })
    .ok();

    let scheme = parsed_app_url
        .as_ref()
        .map(Url::scheme)
        .filter(|s| *s == "http" || *s == "https")
        .unwrap_or("http");

    let candidate_rp_id = telpora
        .app_host
        .split(':')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    let is_valid_domain_rp = !candidate_rp_id.is_empty() && candidate_rp_id.parse::<std::net::IpAddr>().is_err();

    let (rp_id, rp_origin) = if let Some(ref url) = parsed_app_url
        && let Some(origin_host) = url.host_str()
        && origin_host.parse::<std::net::IpAddr>().is_err()
    {
        let origin_host_lc = origin_host.to_ascii_lowercase();
        if is_valid_domain_rp
            && (origin_host_lc == candidate_rp_id || origin_host_lc.ends_with(&format!(".{candidate_rp_id}")))
        {
            (candidate_rp_id, url.clone())
        } else {
            (origin_host_lc, url.clone())
        }
    } else if is_valid_domain_rp {
        let host_with_port = telpora.app_host.trim();
        let origin = Url::parse(&format!("{scheme}://{host_with_port}"))
            .unwrap_or_else(|_| Url::parse("http://localhost:8000").expect("valid fallback origin"));
        (candidate_rp_id, origin)
    } else {
        (
            "localhost".to_owned(),
            Url::parse("http://localhost:8000").expect("valid fallback origin"),
        )
    };

    WebauthnBuilder::new(&rp_id, &rp_origin)
        .map_err(|e| laravel::Error::msg(format!("WebAuthn builder failed: {e}")))?
        .rp_name("Telpora")
        .build()
        .map_err(|e| laravel::Error::msg(format!("WebAuthn build failed: {e}")))
}

fn user_webauthn_uuid(user_id: i64) -> Uuid {
    Uuid::from_u128(user_id.max(0) as u128 + 0x5445_4c50_4f52_4100_0000_0000_0000_0000)
}

pub async fn start_registration(user: &User) -> laravel::Result<(CreationChallengeResponse, PasskeyRegistration)> {
    let webauthn = build_webauthn()?;
    let existing_rows = Passkey::query().filter(Passkey::user_id.eq(user.id)).get().await?;
    let exclude: Vec<_> = existing_rows
        .iter()
        .filter_map(|row| serde_json::from_slice::<WebAuthnPasskey>(&row.public_key_cbor).ok())
        .map(|pk| pk.cred_id().clone())
        .collect();

    let (ccr, reg_state) = webauthn
        .start_passkey_registration(
            user_webauthn_uuid(user.id),
            &user.email,
            &user.name,
            if exclude.is_empty() { None } else { Some(exclude) },
        )
        .map_err(|e| laravel::Error::msg(format!("passkey registration start failed: {e}")))?;

    Ok((ccr, reg_state))
}

pub async fn finish_registration(
    user: &User,
    name: &str,
    response: &RegisterPublicKeyCredential,
    reg_state: &PasskeyRegistration,
) -> laravel::Result<Result<Passkey, String>> {
    let webauthn = build_webauthn()?;
    let passkey = match webauthn.finish_passkey_registration(response, reg_state) {
        Ok(pk) => pk,
        Err(err) => return Ok(Err(format!("Passkey attestation verification failed: {err}"))),
    };

    let credential_id = passkey.cred_id().as_ref().to_vec();
    let public_key_cbor =
        serde_json::to_vec(&passkey).map_err(|e| laravel::Error::msg(format!("passkey serialization failed: {e}")))?;

    let clean_name = name.trim();
    let label = if clean_name.is_empty() {
        "Security Key"
    } else {
        clean_name
    };

    let saved = create!(Passkey {
        user_id: user.id,
        name: label.to_owned(),
        credential_id,
        public_key_cbor,
        sign_count: 0_i64,
        transports: serde_json::json!([]),
        last_used_at: None,
    })
    .await?;

    Ok(Ok(saved))
}

pub async fn start_authentication_for_email(
    email: &str,
) -> laravel::Result<Option<(RequestChallengeResponse, PasskeyAuthentication, i64)>> {
    let normalized = email.trim().to_ascii_lowercase();
    let Some(user) = User::query().filter(User::email.eq(&normalized)).first().await? else {
        return Ok(None);
    };
    if user.is_suspended() {
        return Ok(None);
    }

    let rows = Passkey::query().filter(Passkey::user_id.eq(user.id)).get().await?;
    let creds: Vec<WebAuthnPasskey> = rows
        .iter()
        .filter_map(|row| serde_json::from_slice::<WebAuthnPasskey>(&row.public_key_cbor).ok())
        .collect();
    if creds.is_empty() {
        return Ok(None);
    }

    let webauthn = build_webauthn()?;
    let (rcr, auth_state) = webauthn
        .start_passkey_authentication(&creds)
        .map_err(|e| laravel::Error::msg(format!("passkey auth start failed: {e}")))?;

    Ok(Some((rcr, auth_state, user.id)))
}

pub async fn finish_authentication(
    user_id: i64,
    response: &PublicKeyCredential,
    auth_state: &PasskeyAuthentication,
) -> laravel::Result<Result<User, String>> {
    let webauthn = build_webauthn()?;
    let auth_result = match webauthn.finish_passkey_authentication(response, auth_state) {
        Ok(res) => res,
        Err(err) => return Ok(Err(format!("Passkey verification failed: {err}"))),
    };

    let cred_bytes = auth_result.cred_id().as_ref().to_vec();
    if let Some(mut row) = Passkey::query()
        .filter(Passkey::user_id.eq(user_id) & Passkey::credential_id.eq(cred_bytes))
        .first()
        .await?
        && let Ok(mut pk) = serde_json::from_slice::<WebAuthnPasskey>(&row.public_key_cbor)
    {
        pk.update_credential(&auth_result);
        if let Ok(updated_cbor) = serde_json::to_vec(&pk) {
            update!(row {
                public_key_cbor: updated_cbor,
                sign_count: i64::from(auth_result.counter()),
                last_used_at: Some(laravel::now()),
            })
            .await?;
        }
    }

    let user = User::find_or_fail(user_id).await?;
    if user.is_suspended() {
        return Ok(Err("Your account is suspended.".to_owned()));
    }

    Ok(Ok(user))
}
