use serde::{Deserialize, Serialize};

pub const MUD_OUTPUT_EVENT: &str = "mud:output";
pub const CONNECTION_STATUS_EVENT: &str = "mud:connection-status";
/// The beta tab's own connection, next to the main one
pub const BETA_MUD_OUTPUT_EVENT: &str = "mud:beta-output";
pub const BETA_CONNECTION_STATUS_EVENT: &str = "mud:beta-connection-status";

#[derive(Clone, Serialize, Deserialize)]
pub struct MudOutputPayload {
    pub data: String,
    pub ga: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct ConnectionStatusPayload {
    pub connected: bool,
    pub message: String,
}
