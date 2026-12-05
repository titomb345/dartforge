use serde::{Deserialize, Serialize};

pub const MUD_OUTPUT_EVENT: &str = "mud:output";
pub const CONNECTION_STATUS_EVENT: &str = "mud:connection-status";
/// The beta tab's own connection, next to the main one
pub const BETA_MUD_OUTPUT_EVENT: &str = "mud:beta-output";
pub const BETA_CONNECTION_STATUS_EVENT: &str = "mud:beta-connection-status";
/// GMCP messages (beta only), per session
pub const GMCP_EVENT: &str = "mud:gmcp";
pub const BETA_GMCP_EVENT: &str = "mud:beta-gmcp";

/// One GMCP message: "Char.Vitals {...}" as `package` "Char.Vitals" and
/// `data` "{...}" (the JSON as sent, unparsed; empty when there is none)
#[derive(Clone, Serialize, Deserialize)]
pub struct GmcpPayload {
    pub package: String,
    pub data: String,
}

impl GmcpPayload {
    /// Split a message at the first whitespace: package, then its data
    pub fn parse(message: &str) -> Self {
        let message = message.trim();
        match message.split_once(char::is_whitespace) {
            Some((package, data)) => GmcpPayload {
                package: package.to_string(),
                data: data.trim().to_string(),
            },
            None => GmcpPayload {
                package: message.to_string(),
                data: String::new(),
            },
        }
    }
}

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
