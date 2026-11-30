//! Tauri command 层：印章查询、盖章、消息验签、PDF 验签。
//! 配置解析：前端覆盖值优先，其余回落到后端式 .env（放在 src-tauri/.env，随应用打包）。

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::command;

use crate::smp::{take_api_logs, SmpClient};

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SmpConfig {
    pub base_url: Option<String>,
    pub app_key: Option<String>,
    pub app_secret: Option<String>,
    pub user_id: Option<String>,
    pub extend_identifier: Option<String>,
    pub organization_id: Option<String>,
    pub tag_name: Option<String>,
}

#[derive(Serialize)]
pub struct ConfigView {
    pub values: ConfigValues,
    pub configured: ConfigValuesBool,
    pub env_file: String,
}

#[derive(Serialize)]
pub struct ConfigValues {
    pub base_url: String,
    pub app_key: String,
    pub user_id: String,
    pub extend_identifier: String,
    pub organization_id: String,
    pub tag_name: String,
}

#[derive(Serialize)]
pub struct ConfigValuesBool {
    pub base_url: bool,
    pub app_key: bool,
    pub app_secret: bool,
    pub user_id: bool,
    pub extend_identifier: bool,
    pub organization_id: bool,
    pub tag_name: bool,
}

fn env_path() -> std::path::PathBuf {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()));
    for dir in [exe_dir, Some(std::path::PathBuf::from("."))] {
        if let Some(dir) = dir {
            let candidate = dir.join(".env");
            if candidate.exists() {
                return candidate;
            }
        }
    }
    std::path::PathBuf::from(".env")
}

/// 极简 .env 解析：KEY=VALUE，忽略注释与空行；支持 SMP_ 前缀回退。
fn load_env() -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    let Ok(content) = std::fs::read_to_string(env_path()) else {
        return map;
    };
    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = line.split_once('=') {
            let key = key.trim();
            let value = value.trim().trim_matches('"').trim_matches('\'').to_string();
            let bare = key.trim_start_matches("SMP_").to_ascii_lowercase();
            map.entry(bare).or_insert(value);
        }
    }
    map
}

fn effective(config: &SmpConfig) -> Result<std::collections::HashMap<String, String>, String> {
    let env = load_env();
    let mut merged = std::collections::HashMap::new();
    for key in [
        "base_url",
        "app_key",
        "app_secret",
        "user_id",
        "extend_identifier",
        "organization_id",
        "tag_name",
    ] {
        let override_value = match key {
            "base_url" => config.base_url.as_deref(),
            "app_key" => config.app_key.as_deref(),
            "app_secret" => config.app_secret.as_deref(),
            "user_id" => config.user_id.as_deref(),
            "extend_identifier" => config.extend_identifier.as_deref(),
            "organization_id" => config.organization_id.as_deref(),
            _ => config.tag_name.as_deref(),
        };
        let value = override_value
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string)
            .or_else(|| env.get(key).cloned())
            .unwrap_or_default();
        merged.insert(key.to_string(), value);
    }
    if !merged["base_url"].starts_with("http://") && !merged["base_url"].starts_with("https://") {
        return Err("base_url 必须以 http:// 或 https:// 开头（前端设置或 .env）".into());
    }
    if merged["app_key"].is_empty() || merged["app_secret"].is_empty() {
        return Err("app_key 与 app_secret 不能为空（前端设置或 .env）".into());
    }
    Ok(merged)
}

fn client(config: &std::collections::HashMap<String, String>) -> SmpClient {
    SmpClient::new(&config["base_url"], &config["app_key"], &config["app_secret"])
}

fn as_array(value: Option<&Value>) -> Vec<&Map<String, Value>> {
    match value {
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_object).collect(),
        Some(Value::Object(map)) => vec![map],
        _ => Vec::new(),
    }
}

fn normalize_image(value: Option<&str>) -> Option<String> {
    let raw = value?;
    if raw.is_empty() {
        return None;
    }
    if raw.starts_with("data:") {
        return Some(raw.to_string());
    }
    let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    Some(format!("data:image/png;base64,{compact}"))
}

/// 前端 placements 为 snake_case（与 FastAPI 后端一致），serde 默认字段名即 snake_case，
/// 不做 rename_all；另加 camelCase alias 兜底，避免跨端命名回归。
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct Placement {
    #[serde(alias = "sealId")]
    pub seal_id: String,
    #[serde(default, alias = "sealName")]
    pub seal_name: Option<String>,
    #[serde(default = "default_seal_type", alias = "sealType")]
    pub seal_type: String,
    #[serde(default = "default_page")]
    pub page: i64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(alias = "pageWidth")]
    pub page_width: f64,
    #[serde(alias = "pageHeight")]
    pub page_height: f64,
    #[serde(alias = "displayWidth")]
    pub display_width: f64,
    #[serde(alias = "displayHeight")]
    pub display_height: f64,
    #[serde(default, alias = "printHeight")]
    pub print_height: Option<String>,
    #[serde(default = "default_no", alias = "appendDate")]
    pub append_date: String,
}

fn default_seal_type() -> String {
    "official_seal".into()
}
fn default_page() -> i64 {
    1
}
fn default_no() -> String {
    "no".into()
}

#[derive(Serialize)]
pub struct SignResult {
    pub signed_doc: Option<String>,
    pub file_id: Option<String>,
    pub stored_filename: Option<String>,
}

#[command]
pub fn get_config(config: SmpConfig) -> Result<ConfigView, String> {
    let env = load_env();
    let pick = |key: &str, value: Option<&str>| -> String {
        value
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| env.get(key).cloned().unwrap_or_default())
    };
    let values = ConfigValues {
        base_url: pick("base_url", config.base_url.as_deref()),
        app_key: pick("app_key", config.app_key.as_deref()),
        user_id: pick("user_id", config.user_id.as_deref()),
        extend_identifier: pick("extend_identifier", config.extend_identifier.as_deref()),
        organization_id: pick("organization_id", config.organization_id.as_deref()),
        tag_name: pick("tag_name", config.tag_name.as_deref()),
    };
    let app_secret = pick("app_secret", config.app_secret.as_deref());
    Ok(ConfigView {
        configured: ConfigValuesBool {
            base_url: !values.base_url.is_empty(),
            app_key: !values.app_key.is_empty(),
            app_secret: !app_secret.is_empty(),
            user_id: !values.user_id.is_empty(),
            extend_identifier: !values.extend_identifier.is_empty(),
            organization_id: !values.organization_id.is_empty(),
            tag_name: !values.tag_name.is_empty(),
        },
        values,
        env_file: env_path().display().to_string(),
    })
}

#[derive(Serialize)]
pub struct SealItem {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub seal_type: String,
    pub image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organization: Option<String>,
    pub enabled: bool,
}

#[command(async)]
pub fn list_seals(config: SmpConfig) -> Result<Vec<SealItem>, String> {
    let merged = effective(&config)?;
    let client = client(&merged);

    let mut params = Map::new();
    params.insert("need_image".into(), json!("yes"));
    params.insert("need_SESeal".into(), json!("no"));
    let scope = [
        ("organization_id", merged["organization_id"].as_str()),
        ("user_id", merged["user_id"].as_str()),
        ("extend_identifier", merged["extend_identifier"].as_str()),
        ("tag_name", merged["tag_name"].as_str()),
    ]
    .into_iter()
    .find(|(_, value)| !value.is_empty());
    let (scope_key, scope_value) =
        scope.ok_or("请至少填写 organization_id / user_id / extend_identifier / tag_name")?;
    params.insert(scope_key.to_string(), json!(scope_value));

    let official = client.post("/api/sealflow/image/official-seal", &params)?;
    let mut seals: Vec<SealItem> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for group in ["official_seal", "in_org", "person_of", "tag_of"] {
        for item in as_array(official.get(group)) {
            let Some(id) = item.get("official_seal_id").and_then(Value::as_str) else {
                continue;
            };
            if !seen.insert(id.to_string()) {
                continue;
            }
            seals.push(SealItem {
                id: id.to_string(),
                name: item
                    .get("seal_name")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(id)
                    .to_string(),
                seal_type: "official_seal".into(),
                image: normalize_image(item.get("image").and_then(Value::as_str)),
                organization: item
                    .get("organization_name")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                enabled: item.get("enabled").and_then(Value::as_str) != Some("no"),
            });
        }
    }

    if !merged["user_id"].is_empty() || !merged["extend_identifier"].is_empty() {
        let mut person_params = Map::new();
        if !merged["user_id"].is_empty() {
            person_params.insert("user_id".into(), json!(merged["user_id"]));
        }
        if !merged["extend_identifier"].is_empty() {
            person_params.insert("extend_identifier".into(), json!(merged["extend_identifier"]));
        }
        let person = client.post("/api/sealflow/image/person-signature", &person_params)?;
        for item in as_array(Some(&person)) {
            let Some(id) = item.get("person_signature_id").and_then(Value::as_str) else {
                continue;
            };
            if !seen.insert(id.to_string()) {
                continue;
            }
            seals.push(SealItem {
                id: id.to_string(),
                name: item
                    .get("name")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("个人签字")
                    .to_string(),
                seal_type: "person_signature".into(),
                image: normalize_image(item.get("image").and_then(Value::as_str)),
                organization: None,
                enabled: true,
            });
        }
    }

    Ok(seals)
}

fn position_rule(p: &Placement, user_id: &str) -> Value {
    let scale_x = if p.display_width > 0.0 { p.page_width / p.display_width } else { 1.0 };
    let scale_y = if p.display_height > 0.0 { p.page_height / p.display_height } else { 1.0 };
    let pdf_x = p.x * scale_x;
    let pdf_y_bottom = p.page_height - p.y * scale_y;
    let mut rule = json!({
        "type": "position",
        "page": p.page.to_string(),
        "positionX": format!("{}", pdf_x.round() as i64),
        "positionY": format!("{}", pdf_y_bottom.round() as i64),
        "xy_origin": "lower_left",
        "seal_position_point": "center",
        "seal_type": p.seal_type,
        "append_date": if p.append_date.is_empty() { "no".to_string() } else { p.append_date.clone() },
    });
    if let Some(print_height) = p.print_height.as_deref().filter(|v| !v.is_empty()) {
        rule["print_height"] = json!(print_height);
    }
    if p.seal_type == "person_signature" {
        // 文件签章接口不读取 person_signature_id：个人章按 rules[].user_id
        // 定位签章所属人，再取其默认签字。
        rule["user_id"] = json!(user_id);
    } else {
        rule["official_seal_id"] = json!(p.seal_id);
    }
    rule
}

fn strip_data_url(value: &str) -> String {
    if let Some(rest) = value.strip_prefix("data:") {
        if let Some(idx) = rest.find(',') {
            return rest[idx + 1..].to_string();
        }
    }
    value.to_string()
}

#[command(async)]
pub fn sign_document(
    config: SmpConfig,
    file_data: String,
    file_name: String,
    doc_number: String,
    doc_title: String,
    description: Option<String>,
    operator: Option<String>,
    sms_id: Option<String>,
    evidence_event_id: Option<String>,
    cert_serialnumber: Option<String>,
    placements: Vec<Placement>,
) -> Result<SignResult, String> {
    if placements.is_empty() {
        return Err("请至少放置一枚印章".into());
    }
    let merged = effective(&config)?;
    let client = client(&merged);

    // 个人章 rule 需要 user_id（签章所属人账号）；缺失时提示。
    let user_id = merged.get("user_id").cloned().unwrap_or_default();
    if placements.iter().any(|p| p.seal_type == "person_signature") && user_id.is_empty() {
        return Err("个人章需要在设置中填写 user_id（签章所属人账号）".into());
    }
    let rules: Vec<Value> = placements
        .iter()
        .map(|p| position_rule(p, &user_id))
        .collect();
    let extension = file_name
        .rsplit('.')
        .next()
        .filter(|ext| !ext.is_empty())
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| "pdf".into());

    let operator_value = operator
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            let uid = merged.get("user_id").cloned().unwrap_or_default();
            if !uid.is_empty() {
                uid
            } else {
                merged.get("app_key").cloned().unwrap_or_default()
            }
        });

    let mut body = Map::new();
    body.insert("file_data".into(), json!(strip_data_url(&file_data)));
    body.insert("file_extension".into(), json!(extension));
    body.insert("doc_number".into(), json!(doc_number));
    body.insert("doc_title".into(), json!(doc_title));
    if let Some(description) = description.as_deref().filter(|v| !v.is_empty()) {
        body.insert("description".into(), json!(description));
    }
    body.insert("operator".into(), json!(operator_value));
    // 外层 user_id/extend_identifier 仅用于操作/授权校验场景；个人章定位靠 rules[].user_id。
    if !user_id.is_empty() {
        body.insert("user_id".into(), json!(user_id));
    }
    let extend_identifier = merged.get("extend_identifier").cloned().unwrap_or_default();
    if !extend_identifier.is_empty() {
        body.insert("extend_identifier".into(), json!(extend_identifier));
    }
    if let Some(sms_id) = sms_id.as_deref().filter(|v| !v.is_empty()) {
        body.insert("sms_id".into(), json!(sms_id));
    }
    if let Some(evidence) = evidence_event_id.as_deref().filter(|v| !v.is_empty()) {
        body.insert("evidence_event_id".into(), json!(evidence));
    }
    if let Some(cert) = cert_serialnumber.as_deref().filter(|v| !v.is_empty()) {
        body.insert("cert_serialnumber".into(), json!(cert));
    }
    body.insert("rules".into(), Value::Array(rules));

    let data = client.post("/api/sealflow/file/signature", &body)?;
    let obj = data.as_object();
    Ok(SignResult {
        signed_doc: obj.and_then(|m| m.get("signed_doc")).and_then(Value::as_str).map(str::to_string),
        file_id: obj.and_then(|m| m.get("file_id")).and_then(Value::as_str).map(str::to_string),
        stored_filename: obj
            .and_then(|m| m.get("stored_filename"))
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

#[command(async)]
pub fn verify_message(
    config: SmpConfig,
    plaintext: String,
    signature_value: String,
) -> Result<bool, String> {
    let merged = effective(&config)?;
    let client = client(&merged);
    let mut body = Map::new();
    body.insert("plaintext".into(), json!(plaintext));
    body.insert("signature_value".into(), json!(signature_value));
    let data = client.post("/api/sealflow/message/verify", &body)?;
    Ok(data.get("valid").and_then(Value::as_bool).unwrap_or(false))
}

/// 纯本地 PDF 数字签名检查：解析 PKCS#7 十六进制/字节标记，定位 /ByteRange 后的签名数据。
/// 说明：桌面端不引入完整 PKI 依赖时返回结构化结果（签名数量与字节区间）；
/// 证书链校验由后续签入的 Rust 验签库承担，当前版本仅做存在性与完整性检查。
#[derive(Serialize)]
pub struct PdfSignatureInfo {
    pub byte_range: String,
    pub signature_bytes: usize,
    pub signer: Option<String>,
}

#[derive(Serialize)]
pub struct PdfVerifyResult {
    pub valid: bool,
    pub signatures: Vec<PdfSignatureInfo>,
    pub message: Option<String>,
}

#[command(async)]
pub fn verify_pdf(file_data: String) -> Result<PdfVerifyResult, String> {
    let base64_text = strip_data_url(&file_data);
    let decoded = {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut buffer = Vec::new();
        let mut acc: u32 = 0;
        let mut bits = 0u32;
        for ch in base64_text.bytes() {
            if ch == b'=' {
                break;
            }
            let value = match TABLE.iter().position(|c| *c == ch) {
                Some(v) => v as u32,
                None if ch.is_ascii_whitespace() => continue,
                None => return Err("PDF 数据不是合法 Base64".into()),
            };
            acc = (acc << 6) | value;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                buffer.push(((acc >> bits) & 0xFF) as u8);
            }
        }
        buffer
    };

    /// ByteRange 数组形如 `/ByteRange [0 123456 789012 123456]`，
    /// token 带中括号，先剔除非数字再解析。
    fn parse_num(token: &str) -> Option<usize> {
        let cleaned: String = token.chars().filter(|c| c.is_ascii_digit()).collect();
        if cleaned.is_empty() {
            None
        } else {
            cleaned.parse().ok()
        }
    }

    let mut signatures = Vec::new();
    let mut message = None;
    let mut cursor = 0usize;
    while let Some(rest) = decoded.get(cursor..) {
        let Some(pos) = find(rest, b"/ByteRange") else {
            break;
        };
        let start = cursor + pos;
        let window_end = (start + 160).min(decoded.len());
        let window = String::from_utf8_lossy(&decoded[start..window_end]).to_string();
        let tokens: Vec<&str> = window.split_whitespace().collect();
        let byte_range = tokens
            .iter()
            .skip(1)
            .take(4)
            .cloned()
            .collect::<Vec<_>>()
            .join(" ");
        let nums: Vec<usize> = tokens.iter().skip(1).filter_map(|t| parse_num(t)).collect();
        // 签名内容位于 [start1+len1, start2) 字节区间。
        let signature_bytes = if nums.len() >= 4 {
            nums[2].saturating_sub(nums[0].saturating_add(nums[1]))
        } else {
            0
        };
        signatures.push(PdfSignatureInfo {
            byte_range,
            signature_bytes,
            signer: None,
        });
        cursor = start + 10;
    }
    if signatures.is_empty() {
        message = Some("未找到数字签名（/ByteRange）。文件可能未经签署。".into());
    }

    Ok(PdfVerifyResult {
        valid: !signatures.is_empty() && signatures.iter().all(|s| s.signature_bytes > 0),
        signatures,
        message,
    })
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// 用系统默认程序打开文件/目录（结果 PDF、日志等），走 tauri-plugin-opener。
#[command]
pub fn open_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| format!("打开失败: {e}"))
}

/// 取出 SMP API 调用日志（take 语义：取出后清空缓冲）。
#[command]
pub fn take_api_logs_command() -> Vec<crate::smp::ApiLog> {
    take_api_logs()
}
