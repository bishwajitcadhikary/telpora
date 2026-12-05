use std::net::IpAddr;

use async_trait::async_trait;
use hickory_resolver::TokioResolver;
use laravel::event::dispatch;
use laravel::model::update;
use rand::Rng;

use crate::config::Telpora;
use crate::events::DomainDnsFailed;
use crate::models::{CustomDomain, TunnelSession};

pub fn generate_verification_token() -> String {
    let mut bytes = [0_u8; 16];
    rand::rng().fill(&mut bytes);
    format!("tlp-verify-{}", hex::encode(bytes))
}

pub fn validate_fqdn(raw: &str) -> Result<String, String> {
    let candidate = raw.trim().trim_end_matches('.').to_ascii_lowercase();
    if candidate.is_empty() || candidate.len() > 253 {
        return Err("Domain must be between 1 and 253 characters.".to_owned());
    }
    if candidate.parse::<IpAddr>().is_ok() {
        return Err("IP addresses cannot be registered as custom domains.".to_owned());
    }

    let labels: Vec<&str> = candidate.split('.').collect();
    if labels.len() < 2 {
        return Err("Domain must be a valid FQDN (e.g. tunnels.example.com).".to_owned());
    }

    for label in &labels {
        if label.is_empty() || label.len() > 63 {
            return Err("Each domain label must be 1–63 characters.".to_owned());
        }
        if label.starts_with('-') || label.ends_with('-') {
            return Err("Domain labels cannot start or end with a hyphen.".to_owned());
        }
        if !label
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        {
            return Err("Domain may only contain lowercase letters, digits, hyphens, and dots.".to_owned());
        }
    }

    let telpora = Telpora::current();
    let app_host = telpora.app_host.trim().to_ascii_lowercase();
    let tunnel_domain = telpora.tunnel_domain.trim().to_ascii_lowercase();
    if candidate == app_host
        || candidate == tunnel_domain
        || candidate.ends_with(&format!(".{app_host}"))
        || candidate.ends_with(&format!(".{tunnel_domain}"))
    {
        return Err("Platform infrastructure domains cannot be added as custom domains.".to_owned());
    }

    Ok(candidate)
}

pub fn sanitize_error_page_html(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let cleaned = ammonia::clean(trimmed);

    cleaned.chars().take(16_384).collect()
}

#[async_trait]
pub trait DnsLookup: Send + Sync {
    async fn lookup_txt(&self, host: &str) -> Result<Vec<String>, String>;
    async fn lookup_cname(&self, host: &str) -> Result<Vec<String>, String>;
    async fn lookup_ips(&self, _host: &str) -> Result<Vec<std::net::IpAddr>, String> {
        Ok(Vec::new())
    }
}

pub struct HickoryDnsLookup {
    resolver: TokioResolver,
}

impl HickoryDnsLookup {
    pub fn system() -> Result<Self, String> {
        let resolver = TokioResolver::builder_tokio()
            .map_err(|err| format!("failed to initialize DNS resolver: {err}"))?
            .build();
        Ok(Self { resolver })
    }
}

#[async_trait]
impl DnsLookup for HickoryDnsLookup {
    async fn lookup_txt(&self, host: &str) -> Result<Vec<String>, String> {
        let lookup = self.resolver.txt_lookup(host).await.map_err(|err| err.to_string())?;
        Ok(lookup
            .iter()
            .map(|txt| {
                txt.txt_data()
                    .iter()
                    .map(|chunk| String::from_utf8_lossy(chunk).into_owned())
                    .collect::<String>()
            })
            .collect())
    }

    async fn lookup_cname(&self, host: &str) -> Result<Vec<String>, String> {
        let lookup = self
            .resolver
            .lookup(host, hickory_resolver::proto::rr::RecordType::CNAME)
            .await
            .map_err(|err| err.to_string())?;
        Ok(lookup
            .iter()
            .filter_map(|rdata| {
                rdata
                    .as_cname()
                    .map(|c| c.to_utf8().trim_end_matches('.').to_ascii_lowercase())
            })
            .collect())
    }

    async fn lookup_ips(&self, host: &str) -> Result<Vec<std::net::IpAddr>, String> {
        let lookup = self.resolver.lookup_ip(host).await.map_err(|err| err.to_string())?;
        Ok(lookup.iter().collect())
    }
}

pub async fn verify_domain_with_resolver(
    mut domain: CustomDomain,
    resolver: &dyn DnsLookup,
) -> laravel::Result<CustomDomain> {
    let was_verified = domain.is_verified();
    let txt_host = format!("_telpora-verify.{}", domain.domain);
    let expected_cname = Telpora::current().tunnel_domain.trim().to_ascii_lowercase();

    let txt_records = resolver.lookup_txt(&txt_host).await.unwrap_or_default();
    let txt_ok = txt_records
        .iter()
        .any(|record| record.trim() == domain.verification_token);

    let cname_records = resolver.lookup_cname(&domain.domain).await.unwrap_or_default();
    let cname_ok = cname_records
        .iter()
        .any(|target| target.trim_end_matches('.').eq_ignore_ascii_case(&expected_cname));

    // Apex domains and Cloudflare-proxied CNAMEs flatten the CNAME into A/AAAA records.
    // Only fall back to IP matching when no explicit non-matching CNAME exists.
    let flattened_ok = if !cname_ok && cname_records.is_empty() {
        let domain_ips = resolver.lookup_ips(&domain.domain).await.unwrap_or_default();
        let target_ips = resolver.lookup_ips(&expected_cname).await.unwrap_or_default();
        !domain_ips.is_empty()
            && !target_ips.is_empty()
            && domain_ips.iter().any(|ip| target_ips.contains(ip))
    } else {
        false
    };

    let routing_ok = cname_ok || flattened_ok;

    if txt_ok && routing_ok {
        update!(domain {
            dns_status: "verified",
            dns_failure_reason: None,
            verified_at: Some(laravel::now()),
            last_checked_at: Some(laravel::now()),
        })
        .await?;
    } else {
        let reason = match (txt_ok, routing_ok) {
            (false, false) => format!(
                "Missing TXT record at `{txt_host}` and CNAME record pointing `{}` to `{expected_cname}`.",
                domain.domain
            ),
            (false, true) => format!("TXT record at `{txt_host}` did not match expected verification token."),
            (true, false) => format!(
                "CNAME record for `{}` does not point to `{expected_cname}` (nor do resolved A/AAAA records match `{expected_cname}`).",
                domain.domain
            ),
            (true, true) => unreachable!(),
        };

        update!(domain {
            dns_status: "failed",
            dns_failure_reason: Some(reason.clone()),
            last_checked_at: Some(laravel::now()),
        })
        .await?;

        if was_verified {
            let _ = dispatch(DomainDnsFailed {
                workspace_id: domain.workspace_id,
                custom_domain_id: domain.id,
                domain: domain.domain.clone(),
                reason,
            })
            .await;
        }
    }

    Ok(domain)
}

pub async fn verify_domain_dns(domain: CustomDomain) -> laravel::Result<CustomDomain> {
    match HickoryDnsLookup::system() {
        Ok(resolver) => verify_domain_with_resolver(domain, &resolver).await,
        Err(err) => {
            let mut domain = domain;
            update!(domain {
                dns_status: "failed",
                dns_failure_reason: Some(err),
                last_checked_at: Some(laravel::now()),
            })
            .await?;
            Ok(domain)
        }
    }
}

pub async fn can_issue_certificate(raw_domain: &str) -> laravel::Result<bool> {
    let host = raw_domain
        .split(':')
        .next()
        .unwrap_or(raw_domain)
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase();

    if host.is_empty() || host.parse::<IpAddr>().is_ok() {
        return Ok(false);
    }

    let telpora = Telpora::current();
    let app_host = telpora.app_host.trim().to_ascii_lowercase();
    let tunnel_domain = telpora.tunnel_domain.trim().to_ascii_lowercase();

    if host == app_host || host == tunnel_domain {
        return Ok(true);
    }

    // Exact match on a verified custom domain.
    if CustomDomain::query()
        .filter(CustomDomain::domain.eq(&host) & CustomDomain::dns_status.eq("verified"))
        .first()
        .await?
        .is_some()
    {
        return Ok(true);
    }

    // Subdomain under default tunnel domain with an active session OR offline webhook inbox enabled.
    if let Some(sub) = host.strip_suffix(&format!(".{tunnel_domain}"))
        && !sub.is_empty()
        && !sub.contains('.')
    {
        if TunnelSession::query()
            .filter(
                TunnelSession::subdomain.eq(sub)
                    & TunnelSession::custom_domain_id.is_null()
                    & TunnelSession::disconnected_at.is_null(),
            )
            .first()
            .await?
            .is_some()
        {
            return Ok(true);
        }
        if crate::models::ReservedSubdomain::query()
            .filter(
                crate::models::ReservedSubdomain::subdomain.eq(sub)
                    & crate::models::ReservedSubdomain::custom_domain_id.is_null()
                    & crate::models::ReservedSubdomain::webhook_inbox_enabled.eq(true),
            )
            .first()
            .await?
            .is_some()
        {
            return Ok(true);
        }
    }

    // Subdomain under a verified custom domain with an active session.
    if let Some((sub, parent)) = host.split_once('.')
        && !sub.is_empty()
        && let Some(custom) = CustomDomain::query()
            .filter(CustomDomain::domain.eq(parent) & CustomDomain::dns_status.eq("verified"))
            .first()
            .await?
        && TunnelSession::query()
            .filter(
                TunnelSession::subdomain.eq(sub)
                    & TunnelSession::custom_domain_id.eq(Some(custom.id))
                    & TunnelSession::disconnected_at.is_null(),
            )
            .first()
            .await?
            .is_some()
    {
        return Ok(true);
    }

    Ok(false)
}

pub async fn lookup_offline_error_page(raw_host: &str) -> laravel::Result<Option<String>> {
    let host = raw_host
        .split(':')
        .next()
        .unwrap_or(raw_host)
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase();

    if host.is_empty() {
        return Ok(None);
    }

    // Check exact custom domain first, then parent domain (`sub.mybrand.com`).
    let (matched, subdomain) = if let Some(exact) = CustomDomain::query()
        .filter(CustomDomain::domain.eq(&host) & CustomDomain::dns_status.eq("verified"))
        .first()
        .await?
    {
        (Some(exact), String::new())
    } else if let Some((sub, parent)) = host.split_once('.') {
        let found = CustomDomain::query()
            .filter(CustomDomain::domain.eq(parent) & CustomDomain::dns_status.eq("verified"))
            .first()
            .await?;
        (found, sub.to_owned())
    } else {
        (None, String::new())
    };

    let Some(custom) = matched else {
        return Ok(None);
    };

    let Some(html) = custom.error_page_html.as_deref() else {
        return Ok(None);
    };
    let trimmed = html.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    let safe_sub = telpora_edge::http_util::escape_html(&subdomain);
    Ok(Some(trimmed.replace("%%subdomain%%", &safe_sub)))
}
