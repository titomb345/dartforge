//! Web requests of the player's scripts. The webview's own `fetch` says which
//! page asks (`Origin`), and some services refuse every page but their own:
//! ntfy.sh does (Dec 2026), so no alert reached the phone. An ordinary program
//! names no page, and neither do requests from here.

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Deserialize)]
pub struct WebRequest {
    url: String,
    method: String,
    headers: Vec<(String, String)>,
    body: Option<Vec<u8>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebResponse {
    /// After redirects
    url: String,
    status: u16,
    status_text: String,
    headers: Vec<(String, String)>,
    /// Base64
    body: String,
}

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    use rustls_platform_verifier::BuilderVerifierExt;
    // (As for the game connection: see there)
    #[allow(deprecated)]
    let provider = std::sync::Arc::new(rustls::crypto::ring::default_provider());
    let tls = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .and_then(|b| b.with_platform_verifier())
        .map_err(|e| e.to_string())?
        .with_no_client_auth();
    let client = reqwest::Client::builder()
        .tls_backend_preconfigured(tls)
        .user_agent("DartForge")
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| innermost(&e))?;
    Ok(CLIENT.get_or_init(|| client))
}

/// The reason itself, without the address: that can hold a key
fn innermost(e: &dyn std::error::Error) -> String {
    let mut at = e;
    while let Some(source) = at.source() {
        at = source;
    }
    at.to_string()
}

fn why(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "no answer in time".to_string()
    } else {
        innermost(&e.without_url())
    }
}

#[tauri::command]
pub async fn web_request(request: WebRequest) -> Result<WebResponse, String> {
    let method = reqwest::Method::from_bytes(request.method.as_bytes())
        .map_err(|_| format!("\"{}\" is no method", request.method))?;
    let mut asking = client()?.request(method, &request.url);
    for (name, value) in &request.headers {
        asking = asking.header(name, value);
    }
    if let Some(body) = request.body {
        asking = asking.body(body);
    }
    let answer = asking.send().await.map_err(why)?;
    let status = answer.status();
    Ok(WebResponse {
        url: answer.url().to_string(),
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers: answer
            .headers()
            .iter()
            .map(|(k, v)| {
                let value = String::from_utf8_lossy(v.as_bytes()).into_owned();
                (k.to_string(), value)
            })
            .collect(),
        body: base64::engine::general_purpose::STANDARD.encode(answer.bytes().await.map_err(why)?),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    fn ask(url: String, headers: &[(&str, &str)], body: Option<&str>) -> WebRequest {
        WebRequest {
            url,
            method: if body.is_some() { "POST" } else { "GET" }.to_string(),
            headers: headers
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            body: body.map(|b| b.as_bytes().to_vec()),
        }
    }

    #[tokio::test]
    async fn web_request_sends_what_it_is_given_and_names_no_page() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut heard = String::new();
            while !heard.ends_with("hello") {
                let mut buf = [0; 1024];
                let n = socket.read(&mut buf).await.unwrap();
                assert!(n > 0, "closed early: {heard}");
                heard.push_str(&String::from_utf8_lossy(&buf[..n]));
            }
            socket
                .write_all(b"HTTP/1.1 429 Too Many Requests\r\nX-Why: often\r\nContent-Length: 2\r\n\r\nno")
                .await
                .unwrap();
            heard
        });
        let request = ask(
            format!("http://{addr}/topic"),
            &[("title", "DartMUD SZ")],
            Some("hello"),
        );
        let answer = web_request(request).await.unwrap();
        let heard = server.await.unwrap().to_lowercase();
        assert!(heard.starts_with("post /topic http/1.1"), "{heard}");
        assert!(heard.contains("title: dartmud sz"), "{heard}");
        assert!(!heard.contains("origin:"), "{heard}");
        assert_eq!((answer.status, answer.body.as_str()), (429, "bm8="));
        assert!(answer
            .headers
            .contains(&("x-why".to_string(), "often".to_string())));
    }

    #[tokio::test]
    async fn web_request_does_not_tell_the_address_in_an_error() {
        // (A port nobody listens on: taken, then let go)
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        let request = ask(format!("http://{addr}/api/secretkey"), &[], None);
        let said = web_request(request).await.err().unwrap();
        assert!(!said.is_empty() && !said.contains("secretkey"), "{said}");
    }

    /// The delay is not one, so nothing is ever delivered
    #[tokio::test]
    #[ignore = "asks ntfy.sh"]
    async fn web_request_is_not_refused_by_ntfy() {
        let url = "https://ntfy.sh/dartforge-preflight-only".to_string();
        let request = ask(url, &[("title", "x"), ("delay", "not-a-time")], Some("x"));
        assert_eq!(web_request(request).await.unwrap().status, 400);
    }
}
