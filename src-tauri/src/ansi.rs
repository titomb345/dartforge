/// Telnet protocol constants
const IAC: u8 = 0xFF;
const WILL: u8 = 0xFB;
const WONT: u8 = 0xFC;
const DO: u8 = 0xFD;
const DONT: u8 = 0xFE;
const SB: u8 = 0xFA;
const SE: u8 = 0xF0;
const GA: u8 = 0xF9;
/// GMCP (Generic MUD Communication Protocol): structured game data sent
/// beside the text, as "Package.Name <json>" inside IAC SB GMCP ... IAC SE.
/// DartMUD offers it only when the client asks first (IAC DO GMCP).
const GMCP: u8 = 201;

/// One piece of a read, in the order the server sent it: display text, or
/// a GMCP message that came between two stretches of text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OutputPart {
    /// Display text with IAC stripped. `ga`: an IAC GA (Go Ahead) came in
    /// this stretch: the server has finished sending and awaits input.
    Text { text: String, ga: bool },
    /// A GMCP message, as sent ("Char.Vitals {...}")
    Gmcp(String),
}

/// Result of processing raw MUD output: the display text and GMCP messages
/// in stream order, any Telnet responses to send back, and any leftover
/// bytes from an incomplete IAC sequence.
///
/// Order matters: a GMCP message describes the game as it stood when it
/// was sent, after every line before it. Room.Info names the room of the
/// last room text BEFORE it, so the frontend must get the text first. (Up
/// to v1.29 each read's GMCP went out ahead of the read's text, and a room
/// message sometimes looked like it described the next room.)
pub struct ProcessedOutput {
    pub parts: Vec<OutputPart>,
    pub responses: Vec<Vec<u8>>,
    /// Unconsumed bytes from a partial IAC sequence at the end of the buffer.
    /// Must be prepended to the next read.
    pub remainder: Vec<u8>,
    /// The server agreed to GMCP (IAC WILL GMCP) in this chunk. Only set
    /// when the caller accepts GMCP; otherwise it is refused like any option.
    pub gmcp_wills: u32,
}

/// Builds the parts: text collects until a GMCP message (or the end) closes it
struct Parts {
    parts: Vec<OutputPart>,
    text: Vec<u8>,
    ga: bool,
}

impl Parts {
    fn new(capacity: usize) -> Self {
        Parts {
            parts: Vec::new(),
            text: Vec::with_capacity(capacity),
            ga: false,
        }
    }

    /// Close the text collected so far (if any) as a part of its own
    fn close_text(&mut self) {
        if !self.text.is_empty() {
            let bytes = std::mem::take(&mut self.text);
            self.parts.push(OutputPart::Text {
                text: display_string(bytes),
                ga: self.ga,
            });
        }
        self.ga = false;
    }

    /// A Go Ahead: it ends the text being collected, or when a GMCP message
    /// has just closed that, the last text before it (the prompt the
    /// server finished on), so a GA is never lost
    fn go_ahead(&mut self) {
        if self.text.is_empty() {
            let last_text = self.parts.iter_mut().rev().find_map(|p| match p {
                OutputPart::Text { ga, .. } => Some(ga),
                OutputPart::Gmcp(_) => None,
            });
            if let Some(ga) = last_text {
                *ga = true;
                return;
            }
        }
        self.ga = true;
    }

    fn gmcp(&mut self, message: String) {
        self.close_text();
        self.parts.push(OutputPart::Gmcp(message));
    }

    fn finish(mut self) -> Vec<OutputPart> {
        self.close_text();
        self.parts
    }
}

/// Asking the server for GMCP: IAC DO GMCP
pub fn gmcp_request() -> Vec<u8> {
    vec![IAC, DO, GMCP]
}

/// Telling the server to stop GMCP: IAC DONT GMCP
pub fn gmcp_stop() -> Vec<u8> {
    vec![IAC, DONT, GMCP]
}

/// A GMCP message framed for sending: IAC SB GMCP <message> IAC SE. UTF-8
/// never contains a 0xFF byte, so nothing in the message needs doubling.
pub fn gmcp_frame(message: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(message.len() + 5);
    out.extend_from_slice(&[IAC, SB, GMCP]);
    out.extend_from_slice(message.as_bytes());
    out.extend_from_slice(&[IAC, SE]);
    out
}

/// A subnegotiation's body with doubled IAC bytes made single again
fn unescape_iac(body: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(body.len());
    let mut i = 0;
    while i < body.len() {
        out.push(body[i]);
        if body[i] == IAC && i + 1 < body.len() && body[i + 1] == IAC {
            i += 1;
        }
        i += 1;
    }
    out
}

/// Process raw bytes from the MUD server.
/// Strips Telnet IAC sequences and generates appropriate responses.
/// Passes ANSI escape sequences through for xterm.js to render.
/// Returns any trailing partial IAC sequence as `remainder` for reassembly.
/// Convert display bytes to String, using fast path for valid UTF-8
fn display_string(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
}

/// `accept_gmcp`: the client asked for GMCP on this connection, so the
/// server's IAC WILL GMCP is its yes (counted in `gmcp_wills`, no reply) and
/// not an offer to refuse.
pub fn process_output(raw: &[u8], accept_gmcp: bool) -> ProcessedOutput {
    let mut out = Parts::new(raw.len());
    let mut responses: Vec<Vec<u8>> = Vec::with_capacity(4);
    let mut gmcp_wills = 0;
    let mut i = 0;

    // Everything from `at` on waits for the next read (an incomplete
    // sequence); what came before it is returned now
    macro_rules! partial_from {
        ($at:expr) => {
            return ProcessedOutput {
                parts: out.finish(),
                responses,
                remainder: raw[$at..].to_vec(),
                gmcp_wills,
            }
        };
    }

    while i < raw.len() {
        if raw[i] == IAC {
            // Not enough bytes to determine the IAC command — save as remainder
            if i + 1 >= raw.len() {
                partial_from!(i);
            }

            match raw[i + 1] {
                // Double IAC = literal 0xFF byte
                IAC => {
                    out.text.push(IAC);
                    i += 2;
                }
                // 3-byte negotiations: DO, WILL, WONT, DONT
                DO | WILL | WONT | DONT => {
                    if i + 2 >= raw.len() {
                        // Incomplete 3-byte sequence — save as remainder
                        partial_from!(i);
                    }
                    let cmd = raw[i + 1];
                    let option = raw[i + 2];
                    match cmd {
                        // We asked for it (IAC DO GMCP on connect): this is
                        // the yes, which takes no reply
                        WILL if option == GMCP && accept_gmcp => gmcp_wills += 1,
                        DO => responses.push(vec![IAC, WONT, option]),
                        WILL => responses.push(vec![IAC, DONT, option]),
                        _ => {} // WONT/DONT — just acknowledge by skipping
                    }
                    i += 3;
                }
                // Subnegotiation: GMCP messages are kept, the rest skipped
                SB => {
                    // Search for the IAC SE terminator. A doubled IAC is a
                    // 0xFF data byte, not the start of IAC SE.
                    let mut end = None;
                    let mut j = i + 2;
                    while j + 1 < raw.len() {
                        if raw[j] == IAC {
                            if raw[j + 1] == SE {
                                end = Some(j);
                                break;
                            }
                            if raw[j + 1] == IAC {
                                j += 2;
                                continue;
                            }
                        }
                        j += 1;
                    }
                    let Some(end) = end else {
                        // Incomplete subnegotiation — save everything from IAC SB onward
                        partial_from!(i);
                    };
                    if accept_gmcp && i + 2 < end && raw[i + 2] == GMCP {
                        let body = unescape_iac(&raw[i + 3..end]);
                        out.gmcp(String::from_utf8_lossy(&body).into_owned());
                    }
                    i = end + 2;
                }
                // Go Ahead — server is done sending, prompt is ready
                GA => {
                    out.go_ahead();
                    i += 2;
                }
                // Other 2-byte IAC commands (NOP, EOR, etc.) — skip
                _ => {
                    i += 2;
                }
            }
        } else {
            out.text.push(raw[i]);
            i += 1;
        }
    }

    ProcessedOutput {
        parts: out.finish(),
        responses,
        remainder: Vec::new(),
        gmcp_wills,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    impl ProcessedOutput {
        /// All the display text, joined
        fn display(&self) -> String {
            self.parts
                .iter()
                .filter_map(|p| match p {
                    OutputPart::Text { text, .. } => Some(text.as_str()),
                    OutputPart::Gmcp(_) => None,
                })
                .collect()
        }

        /// The GMCP messages, in order
        fn gmcp(&self) -> Vec<&str> {
            self.parts
                .iter()
                .filter_map(|p| match p {
                    OutputPart::Gmcp(m) => Some(m.as_str()),
                    OutputPart::Text { .. } => None,
                })
                .collect()
        }
    }

    fn sb_gmcp(msg: &[u8]) -> Vec<u8> {
        let mut v = vec![IAC, SB, GMCP];
        v.extend_from_slice(msg);
        v.extend_from_slice(&[IAC, SE]);
        v
    }

    #[test]
    fn gmcp_will_is_taken_as_yes_only_when_asked() {
        let asked = process_output(&[IAC, WILL, GMCP], true);
        assert_eq!(asked.gmcp_wills, 1);
        assert!(asked.responses.is_empty());

        let not_asked = process_output(&[IAC, WILL, GMCP], false);
        assert_eq!(not_asked.gmcp_wills, 0);
        assert_eq!(not_asked.responses, vec![vec![IAC, DONT, GMCP]]);
    }

    #[test]
    fn gmcp_messages_are_kept_in_order_and_text_still_shows() {
        let mut raw = b"Hello ".to_vec();
        raw.extend(sb_gmcp(b"Char.Vitals {\"hp\":10}"));
        raw.extend_from_slice(b"world");
        raw.extend(sb_gmcp(b"Room.Info {}"));
        let out = process_output(&raw, true);
        assert_eq!(out.display(), "Hello world");
        assert_eq!(out.gmcp(), vec!["Char.Vitals {\"hp\":10}", "Room.Info {}"]);
        assert!(out.remainder.is_empty());
    }

    #[test]
    fn gmcp_messages_stay_where_they_came_in_the_text() {
        // A room's text, its Room.Info, then the next line and a prompt
        let mut raw = b"Market\r\nThere are four exits.\r\n".to_vec();
        raw.extend(sb_gmcp(b"Room.Info {\"num\":\"a\"}"));
        raw.extend_from_slice(b"Noom the porter.\r\n> ");
        raw.extend_from_slice(&[IAC, GA]);
        let out = process_output(&raw, true);
        assert_eq!(
            out.parts,
            vec![
                OutputPart::Text {
                    text: "Market\r\nThere are four exits.\r\n".into(),
                    ga: false
                },
                OutputPart::Gmcp("Room.Info {\"num\":\"a\"}".into()),
                OutputPart::Text {
                    text: "Noom the porter.\r\n> ".into(),
                    ga: true
                },
            ]
        );
    }

    #[test]
    fn a_go_ahead_stays_with_the_text_it_ended() {
        let mut raw = b"> ".to_vec();
        raw.extend_from_slice(&[IAC, GA]);
        raw.extend(sb_gmcp(b"Char.Vitals {}"));
        let out = process_output(&raw, true);
        assert_eq!(
            out.parts,
            vec![
                OutputPart::Text {
                    text: "> ".into(),
                    ga: true
                },
                OutputPart::Gmcp("Char.Vitals {}".into()),
            ]
        );
        // A GA after a message still marks the prompt before it
        let mut raw = b"> ".to_vec();
        raw.extend(sb_gmcp(b"Char.Vitals {}"));
        raw.extend_from_slice(&[IAC, GA]);
        let out = process_output(&raw, true);
        assert!(matches!(&out.parts[0], OutputPart::Text { ga: true, .. }));
        assert_eq!(out.parts.len(), 2);
        // Back to back messages make no empty text between them
        let mut two = sb_gmcp(b"A");
        two.extend(sb_gmcp(b"B"));
        let out = process_output(&two, true);
        assert_eq!(
            out.parts,
            vec![OutputPart::Gmcp("A".into()), OutputPart::Gmcp("B".into())]
        );
    }

    #[test]
    fn gmcp_is_dropped_when_not_asked_for() {
        let out = process_output(&sb_gmcp(b"Core.Ping"), false);
        assert!(out.gmcp().is_empty());
        assert_eq!(out.display(), "");
    }

    #[test]
    fn a_gmcp_message_split_across_reads_waits_for_its_end() {
        let full = sb_gmcp(b"Room.Info {\"num\":1}");
        let (a, b) = full.split_at(8);
        let first = process_output(a, true);
        assert!(first.gmcp().is_empty());
        assert_eq!(first.remainder, a);
        let mut joined = first.remainder;
        joined.extend_from_slice(b);
        let second = process_output(&joined, true);
        assert_eq!(second.gmcp(), vec!["Room.Info {\"num\":1}"]);
    }

    #[test]
    fn gmcp_frame_wraps_a_message() {
        assert_eq!(gmcp_frame("Core.Ping"), sb_gmcp(b"Core.Ping"));
    }

    #[test]
    fn a_doubled_iac_inside_gmcp_does_not_end_it() {
        // x, a 0xFF data byte, then SE as data, then y
        let raw = sb_gmcp(&[b'x', IAC, IAC, SE, b'y']);
        let out = process_output(&raw, true);
        let gmcp = out.gmcp();
        assert_eq!(gmcp.len(), 1);
        assert!(gmcp[0].starts_with('x'));
        assert!(gmcp[0].ends_with('y'));
        assert_eq!(out.display(), "");
        assert!(out.remainder.is_empty());
    }
}
