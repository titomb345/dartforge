use log::{error, info, warn};
use std::net::{SocketAddr, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio::time::{timeout, Duration, Instant};

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, SignatureScheme};
use std::sync::Arc;
use tokio::sync::Mutex as TokioMutex;
use tokio_rustls::TlsConnector;

use crate::ansi;
use crate::companion::CompanionMessage;
use crate::events::{ConnectionStatusPayload, GmcpPayload, MudOutputPayload};

/// Shared type for tracking the last connection status.
pub type LastStatus = Arc<TokioMutex<Option<(bool, String)>>>;

async fn set_status(last_status: &LastStatus, connected: bool, message: &str) {
    // Every caller is async, so wait for the lock: a dropped update here would
    // leave the companion and the reload-recovery path with a stale status.
    *last_status.lock().await = Some((connected, message.to_string()));
}

/// Where the game connection's output and status go
pub struct SessionEvents {
    pub output: &'static str,
    pub status: &'static str,
    /// GMCP messages
    pub gmcp: &'static str,
    pub companion: Option<tokio::sync::broadcast::Sender<CompanionMessage>>,
    /// Read back by get_connection_status after a webview reload
    pub last_status: LastStatus,
}

/// Tell the frontend, the companion and the reload-recovery status alike.
pub async fn report_status(
    app: &AppHandle,
    events: &SessionEvents,
    connected: bool,
    message: String,
) {
    let _ = app.emit(
        events.status,
        ConnectionStatusPayload {
            connected,
            message: message.clone(),
        },
    );
    if let Some(companion) = &events.companion {
        let _ = companion.send(CompanionMessage::ConnectionStatus {
            connected,
            message: message.clone(),
        });
    }
    set_status(&events.last_status, connected, &message).await;
}

const MUD_HOST: &str = "dartmud.com";
/// Plain telnet
const MUD_PORT: u16 = 2525;
/// Telnet over TLS (since the Dec 2026 upgrade)
const TLS_PORT: u16 = 2526;
/// The name the certificate is made out to
const CERT_NAMES: &[&str] = &["dartmud.com"];
const READ_BUF_SIZE: usize = 4096;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TLS_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_RETRIES: u32 = 3;
const RETRY_DELAY: Duration = Duration::from_secs(2);
/// Max time a single write may block before we treat the connection as stalled.
/// Commands are tiny, so a write that can't drain in this window means the
/// socket is half-open (server gone / TCP backpressure with no drain) and the
/// connection should be torn down rather than silently swallowing input.
const WRITE_TIMEOUT: Duration = Duration::from_secs(10);

/// What the frontend sends down a connection
pub enum Outgoing {
    /// A command line (CR LF is added)
    Line(String),
    /// A GMCP message ("Package.Name <json>"); dropped unless GMCP is on
    Gmcp(String),
    /// Say Core.Hello and Core.Supports.Set again (after login: the game may
    /// keep what the login screen was told apart from the character)
    GmcpHello,
    /// Turn GMCP off and on again, then greet as if it were new
    GmcpRestart,
}

/// What DartForge tells a GMCP server about itself once GMCP is on
fn gmcp_hello() -> String {
    format!(
        "Core.Hello {{\"client\":\"DartForge\",\"version\":\"{}\"}}",
        env!("CARGO_PKG_VERSION")
    )
}

/// The GMCP packages DartForge asks for. What DartMUD sends is unknown, so
/// this asks for the common ones broadly; a server ignores names it doesn't
/// have, and anything it sends unasked still arrives.
const GMCP_SUPPORTS: &str = "Core.Supports.Set [\"Core 1\", \"Char 1\", \"Char.Vitals 1\", \
\"Char.Status 1\", \"Char.Body 1\", \"Char.Skills 1\", \"Char.Items 1\", \"Char.Afflictions 1\", \
\"Char.Defences 1\", \"Room 1\", \"Room.Info 1\", \"Comm 1\", \"Comm.Channel 1\", \
\"Group 1\", \"Game 1\", \"Client.Media 1\"]";

type MudReader = Box<dyn AsyncRead + Unpin + Send>;
type MudWriter = Box<dyn AsyncWrite + Unpin + Send>;

/// Checks the server's certificate with the operating system, as a browser
/// would, but accepts it for any of `names` rather than only the name
/// dialed. The OS verifier also fetches a missing intermediate certificate,
/// which DartMUD leaves out (it sends only its own), where rustls's built-in
/// verifier would reject the chain.
#[derive(Debug)]
struct NamedCertVerifier {
    inner: rustls_platform_verifier::Verifier,
    names: &'static [&'static str],
}

impl ServerCertVerifier for NamedCertVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        let mut last_err = rustls::Error::General("no certificate names to accept".into());
        for name in self.names {
            let name = ServerName::try_from(*name)
                .map_err(|e| rustls::Error::General(format!("bad name {name}: {e}")))?;
            match self.inner.verify_server_cert(
                end_entity,
                intermediates,
                &name,
                ocsp_response,
                now,
            ) {
                Ok(verified) => return Ok(verified),
                Err(e) => last_err = e,
            }
        }
        Err(last_err)
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
    }
}

fn tls_connector(names: &'static [&'static str]) -> Result<TlsConnector, String> {
    // ring, not rustls's default aws-lc-rs: aws-lc needs CMake/NASM to build
    // on Windows. ring's provider is deprecated only for lacking post-quantum
    // key exchange, which a MUD session does not need.
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let inner =
        rustls_platform_verifier::Verifier::new(provider.clone()).map_err(|e| e.to_string())?;
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(NamedCertVerifier { inner, names }))
        .with_no_client_auth();
    Ok(TlsConnector::from(Arc::new(config)))
}

/// An encrypted connection on TLS_PORT to the first address that completes
/// a handshake, or why none did
async fn connect_tls(
    addrs: &[SocketAddr],
    names: &'static [&'static str],
) -> Result<(MudReader, MudWriter), String> {
    let connector = tls_connector(names)?;
    let server_name = ServerName::try_from(names[0]).map_err(|e| e.to_string())?;
    let mut last_err = "no address to try".to_string();
    for addr in addrs {
        let mut addr = *addr;
        addr.set_port(TLS_PORT);
        let tcp = match timeout(CONNECT_TIMEOUT, TcpStream::connect(addr)).await {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => {
                last_err = e.to_string();
                continue;
            }
            Err(_) => {
                last_err = "timed out".to_string();
                continue;
            }
        };
        match timeout(
            TLS_HANDSHAKE_TIMEOUT,
            connector.connect(server_name.clone(), tcp),
        )
        .await
        {
            Ok(Ok(tls)) => {
                let (reader, writer) = tokio::io::split(tls);
                return Ok((Box::new(reader), Box::new(writer)));
            }
            Ok(Err(e)) => last_err = e.to_string(),
            Err(_) => last_err = "handshake timed out".to_string(),
        }
    }
    Err(last_err)
}

/// The greeting sent when GMCP comes on, and again on request
fn gmcp_greeting() -> [Vec<u8>; 2] {
    [
        ansi::gmcp_frame(&gmcp_hello()),
        ansi::gmcp_frame(GMCP_SUPPORTS),
    ]
}

/// What to do about the server's IAC WILL GMCP
#[derive(Debug, PartialEq)]
enum GmcpWill {
    /// The yes to our own request
    Agreed,
    /// An offer we did not ask for: the game makes one when a login is handed
    /// over to the character, and sends its updates to a client that takes it
    /// (https://dartmud.com/docs/gmcp)
    Offered,
    /// The echo of our taking an offer
    Echo,
}

/// Tells the server's IAC WILL GMCPs apart. Taking an offer sends the same
/// IAC DO that asks, and a server may answer that with a WILL again: without
/// this the two would go on for ever.
#[derive(Default)]
struct GmcpOffers {
    /// Requests of ours not answered yet
    asked: AtomicU32,
    /// When an offer was last taken
    taken: std::sync::Mutex<Option<Instant>>,
}

/// A WILL this soon after taking an offer is its echo
const GMCP_ECHO: Duration = Duration::from_secs(2);

impl GmcpOffers {
    fn asked(&self) {
        self.asked.fetch_add(1, Ordering::SeqCst);
    }

    fn will(&self, now: Instant) -> GmcpWill {
        let answered = self
            .asked
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1));
        if answered.is_ok() {
            return GmcpWill::Agreed;
        }
        let mut taken = self.taken.lock().unwrap_or_else(|e| e.into_inner());
        if taken.is_some_and(|at| now.duration_since(at) < GMCP_ECHO) {
            return GmcpWill::Echo;
        }
        *taken = Some(now);
        GmcpWill::Offered
    }
}

/// `gmcp_on`: set here when the server agrees to GMCP, read by the
/// gmcp_status command (and cleared when the session stops)
pub async fn connect(
    app: AppHandle,
    mut cmd_rx: mpsc::Receiver<Outgoing>,
    events: SessionEvents,
    gmcp_on: Arc<AtomicBool>,
) {
    gmcp_on.store(false, Ordering::SeqCst);
    let host = MUD_HOST;
    let addr = format!("{host}:{MUD_PORT}");
    info!("Connecting to {host}...");
    report_status(&app, &events, false, format!("Connecting to {host}...")).await;

    // Resolve DNS on a blocking thread to get the actual IP address
    let resolved =
        tokio::task::spawn_blocking(move || format!("{host}:{MUD_PORT}").to_socket_addrs()).await;

    let addrs: Vec<SocketAddr> = match resolved {
        Ok(Ok(iter)) => iter.collect(),
        Ok(Err(e)) => {
            error!("DNS resolution failed for {addr}: {e}");
            let msg = format!("DNS resolution failed: {e}");
            report_status(&app, &events, false, msg).await;
            return;
        }
        Err(e) => {
            error!("DNS resolution task failed: {e}");
            let msg = format!("DNS resolution failed: {e}");
            report_status(&app, &events, false, msg).await;
            return;
        }
    };

    info!("Resolved {addr} to {addrs:?}");

    // Encrypted first. If that fails, plain telnet still gets the player in,
    // and the status says it isn't encrypted.
    let mut halves: Option<(MudReader, MudWriter)> = None;
    let connected_msg = match connect_tls(&addrs, CERT_NAMES).await {
        Ok(h) => {
            info!("Connected to {host}:{TLS_PORT} (encrypted)");
            halves = Some(h);
            format!("Connected to {host}:{TLS_PORT}, encrypted")
        }
        Err(e) => {
            warn!("Encrypted connection to {host}:{TLS_PORT} failed: {e}");
            report_status(
                &app,
                &events,
                false,
                format!("Encrypted connection failed ({e}), connecting without it..."),
            )
            .await;
            format!("Connected to {addr}, not encrypted ({e})")
        }
    };

    if halves.is_none() {
        let mut stream: Option<TcpStream> = None;
        for attempt in 1..=MAX_RETRIES {
            for resolved_addr in &addrs {
                info!("Connection attempt {attempt}/{MAX_RETRIES} to {resolved_addr}");
                match timeout(CONNECT_TIMEOUT, TcpStream::connect(resolved_addr)).await {
                    Ok(Ok(s)) => {
                        info!("Connected to {addr} ({resolved_addr})");
                        stream = Some(s);
                        break;
                    }
                    Ok(Err(e)) => {
                        warn!("Failed to connect to {resolved_addr}: {e}");
                    }
                    Err(_) => {
                        warn!(
                            "Connection to {resolved_addr} timed out after {}s",
                            CONNECT_TIMEOUT.as_secs()
                        );
                    }
                }
            }
            if stream.is_some() {
                break;
            }
            if attempt < MAX_RETRIES {
                info!("Retrying in {}s...", RETRY_DELAY.as_secs());
                let msg = format!("Connection failed, retrying ({attempt}/{MAX_RETRIES})...");
                report_status(&app, &events, false, msg).await;
                tokio::time::sleep(RETRY_DELAY).await;
            }
        }
        if let Some(s) = stream {
            let (reader, writer) = s.into_split();
            halves = Some((Box::new(reader), Box::new(writer)));
        }
    }

    let Some((mut reader, mut writer)) = halves else {
        error!("Failed to connect to {addr} after {MAX_RETRIES} attempts");
        let msg = format!("Failed to connect after {MAX_RETRIES} attempts");
        report_status(&app, &events, false, msg).await;
        return;
    };
    report_status(&app, &events, true, connected_msg).await;

    // Channel for sending data to the writer (both user commands and telnet responses)
    let (write_tx, mut write_rx) = mpsc::channel::<Vec<u8>>(100);
    let write_tx_for_cmds = write_tx.clone();

    // Spawn write loop — handles both user commands and telnet responses.
    // Each write is bounded by WRITE_TIMEOUT so a stalled/half-open socket
    // tears the task down instead of blocking forever (which would leave the
    // connection looking healthy while silently dropping commands).
    let mut write_handle = tokio::spawn(async move {
        while let Some(data) = write_rx.recv().await {
            // flush: a TLS writer holds the record until flushed (a no-op on
            // plain TCP)
            let write = async {
                writer.write_all(&data).await?;
                writer.flush().await
            };
            match timeout(WRITE_TIMEOUT, write).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => {
                    error!("Write error: {e}");
                    break;
                }
                Err(_) => {
                    error!(
                        "Write stalled (>{}s); treating connection as dead",
                        WRITE_TIMEOUT.as_secs()
                    );
                    break;
                }
            }
        }
    });

    // Forward user commands (and GMCP sends) to the write channel
    let gmcp_on_for_cmds = gmcp_on.clone();
    let offers = Arc::new(GmcpOffers::default());
    let offers_for_cmds = offers.clone();
    // What was sent while connecting (a walk going on, say) was not meant for
    // the login prompt
    while cmd_rx.try_recv().is_ok() {}
    let cmd_handle = tokio::spawn(async move {
        while let Some(out) = cmd_rx.recv().await {
            let frames = match out {
                Outgoing::Line(cmd) => {
                    let mut data = Vec::with_capacity(cmd.len() + 2);
                    data.extend_from_slice(cmd.as_bytes());
                    data.extend_from_slice(b"\r\n");
                    vec![data]
                }
                Outgoing::Gmcp(_) | Outgoing::GmcpHello | Outgoing::GmcpRestart
                    if !gmcp_on_for_cmds.load(Ordering::SeqCst) =>
                {
                    warn!("GMCP is not on; not sending");
                    continue;
                }
                Outgoing::Gmcp(message) => vec![ansi::gmcp_frame(&message)],
                Outgoing::GmcpHello => gmcp_greeting().to_vec(),
                Outgoing::GmcpRestart => {
                    offers_for_cmds.asked();
                    let mut frames = vec![ansi::gmcp_stop(), ansi::gmcp_request()];
                    frames.extend(gmcp_greeting());
                    frames
                }
            };
            for data in frames {
                if write_tx_for_cmds.send(data).await.is_err() {
                    return;
                }
            }
        }
    });

    // GMCP: ask first. The game's IAC WILL GMCP is the yes; then say who we
    // are and what we'd like. A WILL we did not ask for is an offer, taken
    // the same way (see GmcpWill).
    offers.asked();
    let _ = write_tx.send(ansi::gmcp_request()).await;

    // Read loop — remainder holds partial IAC sequences between reads
    let mut buf = vec![0u8; READ_BUF_SIZE];
    let mut remainder: Vec<u8> = Vec::new();
    loop {
        let read_result = tokio::select! {
            result = reader.read(&mut buf) => result,
            _ = &mut write_handle => {
                // Writer task exited (write error or stall). Output may still be
                // arriving, but we can no longer send commands — tear the
                // connection down so a disconnect is surfaced and the normal
                // reconnect path can run, rather than appearing healthy while
                // silently dropping input.
                warn!("Writer task exited; tearing down half-open connection");
                break;
            }
        };

        match read_result {
            Ok(0) => {
                info!("Connection closed by server");
                break;
            }
            Ok(n) => {
                // Prepend any leftover bytes from the previous read
                // Reuse remainder's allocation when possible to avoid per-read Vec allocs
                let input = if remainder.is_empty() {
                    // Fast path: borrow buf directly via a temporary vec
                    buf[..n].to_vec()
                } else {
                    let mut combined = std::mem::take(&mut remainder);
                    combined.extend_from_slice(&buf[..n]);
                    combined
                };

                let processed = ansi::process_output(&input, true); // GMCP was asked for above
                remainder = processed.remainder;

                // Send telnet responses back to server
                for response in processed.responses {
                    if write_tx.send(response).await.is_err() {
                        break;
                    }
                }

                for _ in 0..processed.gmcp_wills {
                    let will = offers.will(Instant::now());
                    let was_on = gmcp_on.swap(true, Ordering::SeqCst);
                    if will == GmcpWill::Offered {
                        info!("GMCP offered; taking it");
                        // (Into the session log, to see whether it helps)
                        let note = "DartForge.Restart \"the game offered GMCP again: taken\"";
                        let _ = app.emit(events.gmcp, GmcpPayload::parse(note));
                        let _ = write_tx.send(ansi::gmcp_request()).await;
                    }
                    if will == GmcpWill::Offered || !was_on {
                        info!("GMCP on");
                        for data in gmcp_greeting() {
                            let _ = write_tx.send(data).await;
                        }
                    }
                }
                // Text and GMCP go out in the order they came: a Room.Info
                // describes the room of the text before it (see OutputPart).
                // The companion gets post-gag output from the frontend.
                for part in processed.parts {
                    match part {
                        ansi::OutputPart::Gmcp(message) => {
                            let _ = app.emit(events.gmcp, GmcpPayload::parse(&message));
                        }
                        ansi::OutputPart::Text { text, ga } => {
                            if !text.is_empty() {
                                let _ =
                                    app.emit(events.output, MudOutputPayload { data: text, ga });
                            }
                        }
                    }
                }
            }
            Err(e) => {
                error!("Read error: {e}");
                break;
            }
        }
    }

    cmd_handle.abort();
    write_handle.abort();
    gmcp_on.store(false, Ordering::SeqCst);

    report_status(&app, &events, false, "Disconnected".to_string()).await;
}

/// Checks against the real encrypted ports. They need the network, so they
/// are skipped by default: `cargo test tls -- --ignored`
#[cfg(test)]
mod tests {
    use super::*;

    fn addrs() -> Vec<SocketAddr> {
        format!("{MUD_HOST}:{MUD_PORT}")
            .to_socket_addrs()
            .expect("host resolves")
            .collect()
    }

    #[test]
    fn an_offer_of_gmcp_is_taken_once() {
        let offers = GmcpOffers::default();
        let start = Instant::now();
        let after = |s: u64| start + Duration::from_secs(s);
        offers.asked();
        // The answer can take the game's whole startup
        assert_eq!(offers.will(after(40)), GmcpWill::Agreed);
        // At login, right after or much later
        assert_eq!(offers.will(after(41)), GmcpWill::Offered);
        assert_eq!(offers.will(after(41)), GmcpWill::Echo);
        assert_eq!(offers.will(after(42)), GmcpWill::Echo);
        assert_eq!(offers.will(after(900)), GmcpWill::Offered);
        offers.asked();
        assert_eq!(offers.will(after(901)), GmcpWill::Agreed);
    }

    #[tokio::test]
    #[ignore]
    async fn tls_accepts_its_certificate_and_greets() {
        let (mut reader, _writer) = connect_tls(&addrs(), CERT_NAMES)
            .await
            .expect("encrypted connection");
        let mut text = Vec::new();
        let mut buf = vec![0u8; READ_BUF_SIZE];
        while !String::from_utf8_lossy(&text).contains("Welcome to DartMUD") {
            let n = timeout(Duration::from_secs(10), reader.read(&mut buf))
                .await
                .expect("greeting in time")
                .expect("read");
            assert!(n > 0, "closed before the greeting");
            text.extend_from_slice(&buf[..n]);
        }
    }

    #[tokio::test]
    #[ignore]
    async fn tls_rejects_a_certificate_for_another_name() {
        let result = connect_tls(&addrs(), &["example.com"]).await;
        assert!(
            result.is_err(),
            "a certificate for another name was accepted"
        );
    }
}
