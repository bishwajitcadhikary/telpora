use std::time::{SystemTime, UNIX_EPOCH};

use subtle::ConstantTimeEq;

use crate::policy::hmac::hmac_sha256;

pub fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub fn sign_expiring_cookie(scope: &str, exp: u64, secret: &str) -> String {
    let msg = format!("{}:{exp}", scope.to_ascii_lowercase());
    let sig = hex::encode(hmac_sha256(secret.as_bytes(), msg.as_bytes()));
    format!("{exp}.{sig}")
}

pub fn verify_expiring_cookie(value: &str, scope: &str, secret: &str, now: u64) -> bool {
    let Some((exp_str, sig)) = value.split_once('.') else {
        return false;
    };
    let Ok(exp) = exp_str.parse::<u64>() else {
        return false;
    };
    if exp < now {
        return false;
    }

    let msg = format!("{}:{exp}", scope.to_ascii_lowercase());
    let expected = hex::encode(hmac_sha256(secret.as_bytes(), msg.as_bytes()));
    sig.len() == expected.len() && bool::from(sig.as_bytes().ct_eq(expected.as_bytes()))
}

pub fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3])
                    && let Ok(val) = u8::from_str_radix(hex_str, 16)
                {
                    out.push(val);
                    i += 3;
                    continue;
                }
                out.push(b'%');
                i += 1;
            }
            byte => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}
