use std::net::IpAddr;

use axum::http::HeaderMap;
use telpora_protocol::policy::EdgePolicyConfig;

use crate::tcp::cidr_matches;

pub fn extract_trusted_client_ip(headers: &HeaderMap, peer_ip: Option<IpAddr>, trusted_proxies: &[String]) -> IpAddr {
    let peer = peer_ip.unwrap_or_else(|| IpAddr::from([127, 0, 0, 1]));
    let is_trusted_proxy = trusted_proxies.iter().any(|cidr| cidr_matches(cidr, peer));

    if is_trusted_proxy && let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        // Walk right-to-left: skip trusted proxy hops and return the rightmost untrusted client IP.
        // This prevents attackers from spoofing leftmost X-Forwarded-For entries.
        let mut last_valid: Option<IpAddr> = None;
        for part in xff.rsplit(',') {
            let Ok(parsed) = part.trim().parse::<IpAddr>() else {
                continue;
            };
            last_valid = Some(parsed);
            if !trusted_proxies.iter().any(|cidr| cidr_matches(cidr, parsed)) {
                return parsed;
            }
        }
        if let Some(ip) = last_valid {
            return ip;
        }
    }

    peer
}

pub fn is_ip_allowed(policy: &EdgePolicyConfig, client_ip: IpAddr, preset_cidrs: &[String]) -> bool {
    if policy.deny_cidrs.iter().any(|cidr| cidr_matches(cidr, client_ip)) {
        return false;
    }

    let has_allowlist = !policy.allow_cidrs.is_empty() || !policy.allow_presets.is_empty();
    if !has_allowlist {
        return true;
    }

    if policy.allow_cidrs.iter().any(|cidr| cidr_matches(cidr, client_ip)) {
        return true;
    }

    preset_cidrs.iter().any(|cidr| cidr_matches(cidr, client_ip))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_deny_before_allow_and_presets() {
        let policy = EdgePolicyConfig {
            allow_cidrs: vec!["10.0.0.0/8".to_owned()],
            deny_cidrs: vec!["10.0.0.99/32".to_owned()],
            allow_presets: vec!["stripe".to_owned()],
            ..EdgePolicyConfig::default()
        };
        let presets = vec!["54.187.174.169/32".to_owned()];

        assert!(is_ip_allowed(&policy, "10.0.0.5".parse().unwrap(), &presets));
        assert!(!is_ip_allowed(&policy, "10.0.0.99".parse().unwrap(), &presets));
        assert!(is_ip_allowed(&policy, "54.187.174.169".parse().unwrap(), &presets));
        assert!(!is_ip_allowed(&policy, "198.51.100.7".parse().unwrap(), &presets));
    }

    #[test]
    fn xff_returns_rightmost_untrusted_ip_and_blocks_spoofing() {
        let trusted = vec!["127.0.0.1/32".to_owned(), "10.0.0.0/8".to_owned()];

        // Attacker prepends Stripe IP; trusted proxy appends real IP 203.0.113.9.
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            "54.187.174.169, 203.0.113.9, 10.0.0.5".parse().unwrap(),
        );
        let extracted = extract_trusted_client_ip(&headers, Some("127.0.0.1".parse().unwrap()), &trusted);
        assert_eq!(extracted, "203.0.113.9".parse::<IpAddr>().unwrap());

        // Untrusted peer cannot spoof X-Forwarded-For at all.
        let extracted_untrusted = extract_trusted_client_ip(&headers, Some("198.51.100.8".parse().unwrap()), &trusted);
        assert_eq!(extracted_untrusted, "198.51.100.8".parse::<IpAddr>().unwrap());
    }
}
