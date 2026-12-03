use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model(table = "edge_otp_challenges")]
pub struct EdgeOtpChallenge {
    #[key]
    pub id: Uuid,
    pub tunnel_session_id: Uuid,
    pub email: String,
    #[serde(skip)]
    pub code_hash: String,
    #[serde(skip)]
    pub magic_token_hash: String,
    pub attempts: i16,
    pub expires_at: Timestamp,
    pub verified_at: Option<Timestamp>,
    pub created_at: Timestamp,
}
