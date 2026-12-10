//! Opt-in translation. Credentials stay in the local process and are never returned to a webview.
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::Write,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::Manager;

static CONFIG_LOCK: Mutex<()> = Mutex::new(());
static IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);
const MAX_TEXT: usize = 5000;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub enabled: bool,
    pub engine: String,
    pub incoming_target: String,
    pub outgoing_target: String,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            enabled: false,
            engine: "deepl-free".into(),
            incoming_target: "zh".into(),
            outgoing_target: "en".into(),
        }
    }
}
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Stored {
    preferences: Preferences,
    deepl_key: String,
    access_key: String,
    secret_key: String,
}
#[derive(Serialize)]
pub struct Status {
    preferences: Preferences,
    deepl_configured: bool,
    volcengine_configured: bool,
}
#[derive(Deserialize)]
pub struct Update {
    preferences: Preferences,
    deepl_key: Option<String>,
    access_key: Option<String>,
    secret_key: Option<String>,
}
fn load(app: &tauri::AppHandle) -> Result<Stored, String> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(|_| "Cannot locate translation configuration")?
        .join("translation.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| {
            "Translation configuration is unreadable; restore or remove translation.json".into()
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Stored::default()),
        Err(_) => Err("Cannot read translation configuration".into()),
    }
}
fn status(s: Stored) -> Status {
    Status {
        preferences: s.preferences,
        deepl_configured: !s.deepl_key.is_empty(),
        volcengine_configured: !s.access_key.is_empty() && !s.secret_key.is_empty(),
    }
}
fn local(window: &tauri::Webview, app: &tauri::AppHandle) -> Result<(), String> {
    if window.label() != "settings" || !crate::integration::trusted_local(window) {
        return Err("forbidden".into());
    }
    crate::lock::require_unlocked(app)
}
fn validate(p: &Preferences) -> Result<(), String> {
    if !matches!(p.engine.as_str(), "deepl-free" | "deepl-pro" | "volcengine") {
        return Err("Unsupported translation engine".into());
    }
    for lang in [&p.incoming_target, &p.outgoing_target] {
        if lang.len() < 2
            || lang.len() > 12
            || !lang.bytes().all(|c| c.is_ascii_alphabetic() || c == b'-')
        {
            return Err("Use a language code such as zh, en, ja or pt-BR".into());
        }
    }
    Ok(())
}
#[tauri::command]
pub fn get_translation_settings(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Status, String> {
    local(&window, &app)?;
    let _guard = CONFIG_LOCK
        .lock()
        .map_err(|_| "Translation configuration busy")?;
    load(&app).map(status)
}
#[tauri::command]
pub fn set_translation_settings(
    window: tauri::Webview,
    app: tauri::AppHandle,
    update: Update,
) -> Result<Status, String> {
    local(&window, &app)?;
    validate(&update.preferences)?;
    let _guard = CONFIG_LOCK
        .lock()
        .map_err(|_| "Translation configuration busy")?;
    let mut s = load(&app)?;
    s.preferences = update.preferences;
    for (dest, value) in [
        (&mut s.deepl_key, update.deepl_key),
        (&mut s.access_key, update.access_key),
        (&mut s.secret_key, update.secret_key),
    ] {
        if let Some(value) = value {
            let value = value.trim();
            if value.len() > 1024 || value.chars().any(char::is_control) {
                return Err("Invalid translation credential".into());
            }
            *dest = value.into();
        }
    }
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|_| "Cannot locate configuration directory")?;
    std::fs::create_dir_all(&dir).map_err(|_| "Cannot create configuration directory")?;
    let tmp = dir.join("translation.json.tmp");
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut f = options.open(&tmp).map_err(|_| {
        "Cannot create private translation configuration (check for a stale translation.json.tmp)"
    })?;

    let result = (|| -> Result<(), String> {
        f.write_all(
            &serde_json::to_vec(&s).map_err(|_| "Cannot encode translation configuration")?,
        )
        .map_err(|_| "Cannot write translation configuration")?;
        f.sync_all()
            .map_err(|_| "Cannot flush translation configuration")?;
        drop(f);
        std::fs::rename(&tmp, dir.join("translation.json"))
            .map_err(|_| "Cannot save translation configuration")?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result?;
    Ok(status(s))
}
#[tauri::command]
pub fn translation_state(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Preferences, String> {
    crate::integration::remote(&window)?;
    crate::lock::require_unlocked(&app)?;
    let _guard = CONFIG_LOCK
        .lock()
        .map_err(|_| "Translation configuration busy")?;
    Ok(load(&app)?.preferences)
}
struct Slot;
impl Drop for Slot {
    fn drop(&mut self) {
        IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
    }
}
#[tauri::command]
pub async fn translate_message(
    window: tauri::Webview,
    app: tauri::AppHandle,
    text: String,
    direction: String,
) -> Result<String, String> {
    crate::integration::remote(&window)?;
    crate::lock::require_unlocked(&app)?;
    if text.trim().is_empty() || text.chars().count() > MAX_TEXT {
        return Err("Translate between 1 and 5000 characters at a time".into());
    }
    let s = {
        let _guard = CONFIG_LOCK
            .lock()
            .map_err(|_| "Translation configuration busy")?;
        load(&app)?
    };
    if !s.preferences.enabled {
        return Err("Enable translation in Settings first".into());
    }
    let target = match direction.as_str() {
        "incoming" => s.preferences.incoming_target.clone(),
        "outgoing" => s.preferences.outgoing_target.clone(),
        _ => return Err("Invalid translation direction".into()),
    };
    if IN_FLIGHT.fetch_add(1, Ordering::SeqCst) >= 4 {
        IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
        return Err("Too many translation requests; try again shortly".into());
    }
    let slot = Slot;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        request(&s, &text, &target)
    })
    .await
    .map_err(|_| "Translation worker failed")??;
    crate::lock::require_unlocked(&app)?;
    Ok(result)
}
fn hex(bytes: impl AsRef<[u8]>) -> String {
    bytes.as_ref().iter().map(|b| format!("{b:02x}")).collect()
}
fn hash(value: &str) -> String {
    hex(Sha256::digest(value.as_bytes()))
}
fn hmac(key: &[u8], value: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC accepts keys of any length");
    mac.update(value.as_bytes());
    mac.finalize().into_bytes().to_vec()
}
fn volc_authorization(ak: &str, sk: &str, date: &str, body: &str) -> String {
    let digest = hash(body);
    let headers = format!("content-type:application/json\nhost:translate.volcengineapi.com\nx-content-sha256:{digest}\nx-date:{date}\n");
    let signed = "content-type;host;x-content-sha256;x-date";
    let canonical =
        format!("POST\n/\nAction=TranslateText&Version=2020-06-01\n{headers}\n{signed}\n{digest}");
    let day = &date[..8];
    let scope = format!("{day}/cn-north-1/translate/request");
    let key = hmac(
        &hmac(&hmac(&hmac(sk.as_bytes(), day), "cn-north-1"), "translate"),
        "request",
    );
    let signature = hex(hmac(
        &key,
        &format!("HMAC-SHA256\n{date}\n{scope}\n{}", hash(&canonical)),
    ));
    format!("HMAC-SHA256 Credential={ak}/{scope}, SignedHeaders={signed}, Signature={signature}")
}
struct Request {
    url: &'static str,
    body: String,
    headers: Vec<(&'static str, String)>,
}
fn build_request(s: &Stored, text: &str, target: &str, date: &str) -> Result<Request, String> {
    validate(&s.preferences)?;
    if s.preferences.engine == "volcengine" {
        if s.access_key.is_empty() || s.secret_key.is_empty() {
            return Err("Configure the Volcengine access key and secret key in Settings".into());
        }
        let body = json!({"TextList":[text],"TargetLanguage":target.to_lowercase()}).to_string();
        let auth = volc_authorization(&s.access_key, &s.secret_key, date, &body);
        Ok(Request {
            url: "https://translate.volcengineapi.com/?Action=TranslateText&Version=2020-06-01",
            headers: vec![
                ("Authorization", auth),
                ("X-Date", date.into()),
                ("X-Content-Sha256", hash(&body)),
            ],
            body,
        })
    } else {
        if s.deepl_key.is_empty() {
            return Err("Configure the DeepL API key in Settings".into());
        }
        Ok(Request {
            url: if s.preferences.engine == "deepl-pro" {
                "https://api.deepl.com/v2/translate"
            } else {
                "https://api-free.deepl.com/v2/translate"
            },
            body: json!({"text":[text],"target_lang":target.to_uppercase()}).to_string(),
            headers: vec![("Authorization", format!("DeepL-Auth-Key {}", s.deepl_key))],
        })
    }
}
fn parse_response(engine: &str, body: &str) -> Result<String, String> {
    let value: Value =
        serde_json::from_str(body).map_err(|_| "Translation service returned invalid JSON")?;
    let translated = if engine == "volcengine" {
        value.pointer("/TranslationList/0/Translation")
    } else {
        value.pointer("/translations/0/text")
    };
    translated
        .and_then(Value::as_str)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| {
            "Translation service returned no translation; check credentials, language and quota"
                .into()
        })
}
fn request(s: &Stored, text: &str, target: &str) -> Result<String, String> {
    let date = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let r = build_request(s, text, target, &date)?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(25)))
        .max_redirects(0)
        .http_status_as_error(false)
        .build()
        .into();
    let mut req = agent.post(r.url).header("Content-Type", "application/json");
    for (name, value) in r.headers {
        req = req.header(name, value);
    }
    let mut response = req
        .send(r.body.as_bytes())
        .map_err(|_| "Cannot reach translation service; check network access and retry")?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(match status {
            401 | 403 => "Translation authentication failed; check API credentials and permissions",
            429 | 456 => "Translation quota exceeded or too many requests",
            _ => "Translation service failed; retry later",
        }
        .into());
    }
    let body = response
        .body_mut()
        .with_config()
        .limit(128 * 1024)
        .read_to_string()
        .map_err(|_| "Cannot read translation response")?;
    parse_response(&s.preferences.engine, &body)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn defaults_are_opt_in_and_status_never_contains_credentials() {
        let s = Stored {
            deepl_key: "secret-deepl".into(),
            access_key: "secret-ak".into(),
            secret_key: "secret-sk".into(),
            ..Default::default()
        };
        assert!(!s.preferences.enabled);
        let json = serde_json::to_string(&status(s)).unwrap();
        assert!(!json.contains("secret-"));
        assert!(json.contains("deepl_configured\":true"));
    }
    #[test]
    fn deepl_request_preserves_unicode_and_selects_account_endpoint() {
        let mut s = Stored {
            deepl_key: "test".into(),
            ..Default::default()
        };
        let r = build_request(&s, "你好\nworld", "pt-BR", "20260101T000000Z").unwrap();
        assert_eq!(r.url, "https://api-free.deepl.com/v2/translate");
        assert_eq!(
            serde_json::from_str::<Value>(&r.body).unwrap(),
            json!({"text":["你好\nworld"],"target_lang":"PT-BR"})
        );
        s.preferences.engine = "deepl-pro".into();
        assert_eq!(
            build_request(&s, "text", "en", "20260101T000000Z")
                .unwrap()
                .url,
            "https://api.deepl.com/v2/translate"
        );
    }
    #[test]
    fn responses_are_provider_specific_and_never_echo_error_bodies() {
        assert_eq!(
            parse_response("deepl-free", r#"{"translations":[{"text":"你好"}]}"#).unwrap(),
            "你好"
        );
        assert_eq!(
            parse_response(
                "volcengine",
                r#"{"TranslationList":[{"Translation":"Hello"}]}"#
            )
            .unwrap(),
            "Hello"
        );
        for body in [
            "invalid",
            "{}",
            r#"{"error":"secret"}"#,
            r#"{"translations":[{"text":""}]}"#,
        ] {
            assert!(!parse_response("deepl-free", body)
                .unwrap_err()
                .contains("secret"));
        }
    }
    #[test]
    fn invalid_configuration_and_missing_credentials_fail_before_network() {
        let mut s = Stored::default();
        assert!(build_request(&s, "test", "en", "20260101T000000Z").is_err());
        s.preferences.engine = "http://evil.test".into();
        assert!(validate(&s.preferences).is_err());
        s.preferences.engine = "volcengine".into();
        s.preferences.outgoing_target = "en\r\nx".into();
        assert!(validate(&s.preferences).is_err());
    }
    #[test]
    fn signing_matches_independent_python_reference() {
        assert_eq!(volc_authorization("test-ak", "test-sk", "20260101T000000Z", "{}"), "HMAC-SHA256 Credential=test-ak/20260101/cn-north-1/translate/request, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=3f8f2cee46d758b0257a7c3740a360aa758ba32c73d359735990dc8153e36efb");
    }
}
