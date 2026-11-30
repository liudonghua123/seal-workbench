# Seal Workbench · 电子签章工作台

桌面端（Tauri v2）+ Web 端双形态的电子签章工作台：上传 PDF → 获取印章 → 拖拽定位 → 调用 SMP 签章 → 验证签名。

> English documentation: [README.md](README.md)

## 功能

- **印章库** — 从 SMP 服务获取公章与个人签章，含缩略图预览
- **可视化盖章** — 印章拖入 PDF 页面；拖动移位、角柄缩放、方向键微调、`Delete` 删除
- **坐标换算** — 屏幕 CSS px → PDF 点位（lower-left 原点）自动完成
- **消息验签** — 通过 SMP 验签接口校验 `plaintext + signature_value`
- **PDF 验签** — 本地 `/ByteRange` 结构检查（证书链信任校验规划中）
- **操作指引** — driver.js 全流程引导
- **双语界面** — English / 简体中文，客户端本地记忆

## 架构

```
frontend/                  React 18 + Vite 6（毛玻璃 UI，Plus Jakarta Sans，Phosphor 图标）
  src/api.js               请求层：Tauri invoke ⇄ FastAPI fetch 双通道
  src/App.jsx              工作台主界面 + driver.js 指引
  src/components/          SealLibrary / SettingsDialog / VerifyPanel
src-tauri/                 Tauri v2 桌面壳（Rust）
  src/smp.rs               SMP 客户端：HMAC-SHA256 请求签名 + form POST
  src/commands.rs          命令层：get_config / list_seals / sign_document / verify_message / verify_pdf / open_path
  .env.example             配置模板（BASE_URL / APP_KEY / APP_SECRET / USER_ID…）
backend/                   FastAPI + pyhanko（仅浏览器回退模式）
design-system/             UI 设计系统文档
```

**双通道**：桌面端所有 SMP 请求（含 HMAC 签名）在 Rust 进程内完成，`APP_SECRET` 不进入 WebView；浏览器开发模式下前端自动回退 FastAPI 代理。

## 桌面端运行

前置：Rust 1.85+（MSVC）、Node 20+。

```bash
cd frontend
npm install

# 仓库根目录执行
npx --prefix frontend tauri dev
```

打包发布（NSIS 安装包 + 独立 exe）：

```bash
npx --prefix frontend tauri build
# 产物：src-tauri/target/release/bundle/nsis/
```

配置：把 `src-tauri/.env.example` 复制为 `.env`（开发时放 `src-tauri/`；发布后放安装目录，与 exe 同级），填写 SMP 地址与凭据。前端 Settings 中的非空覆盖值优先于 `.env`；`APP_SECRET` 只保存在本机，不会回传前端。

## 浏览器开发模式（回退）

```bash
cd backend && uv sync --extra verify && uv run uvicorn app.main:app --port 8010
cd frontend && npm run dev   # http://127.0.0.1:5173，代理 /api → 8010
```

## 安全说明

- 所有 SMP 请求在 Rust 进程内以 HMAC-SHA256 签名，密钥不暴露给前端。
- PDF 验签当前为本地结构检查（定位 `/ByteRange` 签名对象并校验区间）；完整 PKI 证书链校验规划中。
- 每次 SMP 请求附带 nonce + timestamp 防重放。

## 贡献指南

1. Fork 并新建分支（`feat/...` 或 `fix/...`）
2. 保持双通道请求层同步：新增 API 必须同时存在于 `frontend/src/api.js` 的两条路径
3. 提交前运行 `npm run build`（frontend）与 `cargo check`（src-tauri）
4. 发起 Pull Request，说明改动内容与测试情况

## 许可证

[MIT](LICENSE)
