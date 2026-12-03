pub mod control;
pub mod error;
pub mod frame;
pub mod mux;
pub mod policy;
pub mod transport;

pub const PROTOCOL_VERSION: u16 = 1;
pub const CONTROL_PATH: &str = "/_telpora/control";
pub const HEADER_PROTOCOL: &str = "x-telpora-protocol";
pub const HEADER_CLIENT_VERSION: &str = "x-telpora-client-version";
pub const HEADER_REQUEST_ID: &str = "x-telpora-request-id";
pub const MAX_CONTROL_FRAME_BYTES: usize = 256 * 1024;
pub const MAX_STREAM_HEADER_BYTES: usize = 16 * 1024;
