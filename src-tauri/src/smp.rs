//! SMP 签章客户端：HMAC-SHA256 签名 + form-urlencoded 请求。
//! 与此前 Python 后端行为一致：过滤空值、附加 nonce/timestamp、按 key 排序拼接后签名。
//! 每次调用记录 Postman 风格的详细报文（参数、请求头、状态码、原始响应、耗时），
//! 供前端「API 日志」面板展示。

use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::Sha256;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;

const SUCCESS_CODES: [&str; 2] = ["1", "00000"];
/// 单条日志保留的响应字符上限（Base64 签名结果可能很大）。
const RESPONSE_LOG_CAP: usize = 20_000;
/// 参数值展示截断长度（file_data 等超大字段只展示前缀）。
const PARAM_LOG_CAP: usize = 200;

/// API 调用日志（一条 = 一次 SMP 请求）。
#[derive(Serialize, Deserialize, Clone)]
pub struct ApiLog {
    /// 唯一 ID（前端选中态用）。
    pub id: String,
    /// 本地时间（HH:MM:SS）。
    pub time: String,
    /// HTTP 方法。
    pub method: String,
    /// 接口路径，如 /api/sealflow/file/signature。
    pub path: String,
    /// 完整 URL。
    pub url: String,
    /// 业务成功（HTTP 成功且 code ∈ {1, 00000}）。
    pub ok: bool,
    /// HTTP 状态码（网络失败为 0）。
    pub http_status: u16,
    /// 耗时（毫秒）。
    pub elapsed_ms: u64,
    /// 请求头（Content-AppKey / Content-Signature / Accept）。
    pub request_headers: Value,
    /// 实际发送的表单参数（长值截断展示）。
    pub request: Value,
    /// 原始响应文本；网络失败时为错误说明。
    pub response: String,
    /// 响应原始字节数。
    pub response_size: usize,
    /// 响应头（Content-Type / Content-Length / Server 等）。
    pub response_headers: Value,
}

/// 全局日志缓冲：最新在后，最多保留 50 条。
static API_LOGS: Mutex<Vec<ApiLog>> = Mutex::new(Vec::new());
const API_LOGS_CAP: usize = 50;

fn now_hms() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs() % 86_400;
    let (h, m, s) = (secs / 3600, (secs % 3600) / 60, secs % 60);
    format!("{h:02}:{m:02}:{s:02}")
}

/// 记录一条日志；超出容量时丢弃最旧的。
pub fn push_api_log(log: ApiLog) {
    if let Ok(mut logs) = API_LOGS.lock() {
        logs.push(log);
        if logs.len() > API_LOGS_CAP {
            let drain = logs.len() - API_LOGS_CAP;
            logs.drain(..drain);
        }
    }
}

/// 取出全部日志（take 语义，取出后清空）。
pub fn take_api_logs() -> Vec<ApiLog> {
    API_LOGS
        .lock()
        .map(|mut l| std::mem::take(&mut *l))
        .unwrap_or_default()
}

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

/// 日志展示用的参数视图：长值（如 file_data Base64）截断。
fn request_view(body: &HashMap<String, String>) -> Value {
    let mut view = Map::new();
    for (k, v) in body {
        let shown = if v.len() > PARAM_LOG_CAP {
            let cut = v
                .char_indices()
                .map(|(i, _)| i)
                .take_while(|i| *i <= PARAM_LOG_CAP)
                .last()
                .unwrap_or(PARAM_LOG_CAP);
            format!("{}…[{} chars]", &v[..cut], v.len())
        } else {
            v.clone()
        };
        view.insert(k.clone(), json!(shown));
    }
    Value::Object(view)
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

    /// 记录一次调用的完整报文。网络失败时 response 为错误说明。
    #[allow(clippy::too_many_arguments)]
    fn record(
        &self,
        path: &str,
        started: &Instant,
        body: &HashMap<String, String>,
        signature: &str,
        http_status: u16,
        response_headers: Value,
        response_text: &str,
        error: Option<&str>,
    ) {
        let response = if response_text.is_empty() {
            error.unwrap_or("").to_string()
        } else {
            truncate(response_text, RESPONSE_LOG_CAP)
        };
        push_api_log(ApiLog {
            id: uuid::Uuid::new_v4().simple().to_string(),
            time: now_hms(),
            method: "POST".into(),
            path: path.into(),
            url: format!("{}{}", self.base_url, path),
            ok: error.is_none(),
            http_status,
            elapsed_ms: started.elapsed().as_millis() as u64,
            request_headers: json!({
                "Content-AppKey": self.app_key,
                "Content-Signature": signature,
                "Accept": "application/json",
                "Content-Type": "application/x-www-form-urlencoded",
            }),
            request: request_view(body),
            response,
            response_size: response_text.len(),
            response_headers,
        });
    }

    /// 发送 POST 请求并解析 SMP 应答；业务失败返回 Err(消息)。
    /// 每次调用（无论成败）都记录详细输入/输出到 API 日志。
    pub fn post(&self, path: &str, params: &Map<String, Value>) -> Result<Value, String> {
        let started = Instant::now();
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
        let signature = self.signature(&body);
        let client = match reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(self.timeout_secs))
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                let msg = format!("HTTP 客户端初始化失败: {e}");
                self.record(path, &started, &body, &signature, 0, json!({}), "", Some(&msg));
                return Err(msg);
            }
        };

        let response = match client
            .post(&url)
            .header("Content-AppKey", &self.app_key)
            .header("Content-Signature", &signature)
            .header("Accept", "application/json")
            .form(&body)
            .send()
        {
            Ok(r) => r,
            Err(e) => {
                let msg = format!("{path} 请求失败: {e}");
                self.record(path, &started, &body, &signature, 0, json!({}), "", Some(&msg));
                return Err(msg);
            }
        };

        // 收集响应头（多值头以逗号合并）。
        let response_headers: Value = {
            let mut map: HashMap<String, String> = HashMap::new();
            for (name, value) in response.headers() {
                let key = name.as_str().to_string();
                let rendered = value.to_str().unwrap_or_default().to_string();
                let entry = map.entry(key).or_default();
                if !entry.is_empty() {
                    entry.push_str(", ");
                }
                entry.push_str(&rendered);
            }
            json!(map)
        };

        let status = response.status();
        let status_code = status.as_u16();
        let text = match response.text() {
            Ok(t) => t,
            Err(e) => {
                let msg = format!("{path} 读取响应失败: {e}");
                self.record(path, &started, &body, &signature, status_code, response_headers.clone(), "", Some(&msg));
                return Err(msg);
            }
        };

        if !status.is_success() {
            let msg = format!("{path} HTTP {status}: {}", truncate(&text, 200));
            self.record(path, &started, &body, &signature, status_code, response_headers.clone(), &text, Some(&msg));
            return Err(msg);
        }

        let payload: Value = match serde_json::from_str(&text) {
            Ok(p) => p,
            Err(_) => {
                let msg = format!("{path} 返回非 JSON: {}", truncate(&text, 200));
                self.record(path, &started, &body, &signature, status_code, response_headers.clone(), &text, Some(&msg));
                return Err(msg);
            }
        };

        let code = payload.get("code").and_then(Value::as_str).unwrap_or_default().to_string();
        let ok = SUCCESS_CODES.contains(&code.as_str());
        let error = if ok {
            None
        } else {
            let msg = payload.get("msg").and_then(Value::as_str).unwrap_or_default();
            Some(format!("{path} 调用失败 [{code}]: {msg}"))
        };
        self.record(
            path,
            &started,
            &body,
            &signature,
            status_code,
            response_headers,
            &text,
            error.as_deref(),
        );
        if let Some(msg) = error {
            return Err(msg);
        }
        Ok(payload.get("data").cloned().unwrap_or(payload))
    }
}
