//! SMP 签章客户端：HMAC-SHA256 签名 + form-urlencoded 请求。
//! 与此前 Python 后端行为一致：过滤空值、附加 nonce/timestamp、按 key 排序拼接后签名。

use hmac::{Hmac, Mac};
use serde_json::{Map, Value};
use sha2::Sha256;
use std::collections::HashMap;

const SUCCESS_CODES: [&str; 2] = ["1", "00000"];

pub struct SmpClient {
    base_url: String,
    app_key: String,
    app_secret: String,
    timeout_secs: u64,
}

fn fmt_value(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Bool(true) => "yes".into(),
        Value::Bool(false) => "no".into(),
        Value::Null => String::new(),
        Value::Number(n) => n.to_string(),
        other => serde_json::to_string(other).unwrap_or_default(),
    }
}

impl SmpClient {
    pub fn new(base_url: impl Into<String>, app_key: impl Into<String>, app_secret: impl Into<String>) -> Self {
        Self {
            base_url: base_url.into().trim_end_matches('/').to_string(),
            app_key: app_key.into(),
            app_secret: app_secret.into(),
            timeout_secs: 60,
        }
    }

    fn signature(&self, body: &HashMap<String, String>) -> String {
        let mut keys: Vec<&String> = body.keys().collect();
        keys.sort();
        let raw = keys
            .iter()
            .map(|k| format!("{}={}", k, body[*k]))
            .collect::<Vec<_>>()
            .join("&");
        let mut mac = Hmac::<Sha256>::new_from_slice(self.app_secret.as_bytes())
            .expect("hmac accepts any key length");
        mac.update(raw.as_bytes());
        hex::encode_upper(mac.finalize().into_bytes())
    }

    /// 发送 POST 请求并解析 SMP 应答；业务失败返回 Err(消息)。
    pub fn post(&self, path: &str, params: &Map<String, Value>) -> Result<Value, String> {
        let mut body: HashMap<String, String> = params
            .iter()
            .filter(|(_, v)| !v.is_null())
            .filter(|(_, v)| !(v.is_string() && v.as_str().map(str::is_empty).unwrap_or(false)))
            .map(|(k, v)| (k.clone(), fmt_value(v)))
            .collect();
        body.entry("nonce".into())
            .or_insert_with(|| uuid::Uuid::new_v4().simple().to_string());
        body.entry("timestamp".into())
            .or_insert_with(|| {
                let now = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default();
                now.as_millis().to_string()
            });

        let url = format!("{}{}", self.base_url, path);
        let client = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(self.timeout_secs))
            .build()
            .map_err(|e| format!("HTTP 客户端初始化失败: {e}"))?;
        let response = client
            .post(&url)
            .header("Content-AppKey", &self.app_key)
            .header("Content-Signature", self.signature(&body))
            .header("Accept", "application/json")
            .form(&body)
            .send()
            .map_err(|e| format!("{path} 请求失败: {e}"))?;

        let status = response.status();
        let text = response.text().map_err(|e| format!("{path} 读取响应失败: {e}"))?;
        if !status.is_success() {
            return Err(format!("{path} HTTP {status}: {}", truncate(&text, 200)));
        }

        let payload: Value =
            serde_json::from_str(&text).map_err(|_| format!("{path} 返回非 JSON: {}", truncate(&text, 200)))?;
        let code = payload.get("code").and_then(Value::as_str).unwrap_or_default().to_string();
        if !SUCCESS_CODES.contains(&code.as_str()) {
            let msg = payload.get("msg").and_then(Value::as_str).unwrap_or_default();
            return Err(format!("{path} 调用失败 [{code}]: {msg}"));
        }
        Ok(payload.get("data").cloned().unwrap_or(payload))
    }
}

fn truncate(text: &str, max: usize) -> String {
    if text.len() <= max {
        text.to_string()
    } else {
        let mut end = max;
        while end > 0 && !text.is_char_boundary(end) {
            end -= 1;
        }
        format!("{}…", &text[..end])
    }
}
