# Seal Workbench · 电子签章工作台

Web 端电子签章工作台：上传 PDF → 获取印章 → 拖拽定位 → 调用 SMP 签章 → 验证签名。

> English documentation: [README.md](README.md)

> **桌面版**：Tauri v2 桌面应用位于 [`refactor/tauri-desktop`](../../tree/refactor/tauri-desktop) 分支 —— 无需 Web Server，SMP 请求由 Rust 本地直连。

## 功能

- **印章库** — 从 SMP 服务获取公章与个人签章，含缩略图预览
- **可视化盖章** — 印章拖入 PDF 页面；拖动移位、角柄缩放、方向键微调、`Delete` 删除
- **坐标换算** — 屏幕 CSS px → PDF 点位（lower-left 原点）自动完成
- **消息验签** — 通过 SMP 验签接口校验 `plaintext + signature_value`
- **PDF 验签** — 基于 pyhanko 的本地验证
- **操作指引** — driver.js 全流程引导
- **双语界面** — English / 简体中文，客户端本地记忆

## 架构

```
frontend/                  React 18 + Vite 6（毛玻璃 UI，Plus Jakarta Sans，Phosphor 图标）
  src/api.js               请求层：FastAPI 代理（/api）
  src/App.jsx              工作台主界面 + driver.js 指引
  src/components/          SealLibrary / SettingsDialog / VerifyPanel
backend/                   FastAPI + pyhanko
  app/smp_client.py       SMP 客户端：HMAC-SHA256 请求签名 + form POST
  app/main.py             API：config / seals / sign / verify 端点
design-system/             UI 设计系统文档
```

配置：在 `backend/.env` 填写 SMP 地址与凭据（`BASE_URL` / `APP_KEY` / `APP_SECRET` / `USER_ID`…）。前端 Settings 中的非空覆盖值优先；`APP_SECRET` 只保存在服务端，不会回传浏览器。

## 快速开始

前置：Python 3.11+（[uv](https://docs.astral.sh/uv/)）、Node 20+。

```bash
cd backend && uv sync --extra verify && uv run uvicorn app.main:app --port 8010
cd frontend && npm install && npm run dev   # http://127.0.0.1:5173，代理 /api → 8010
```

生产构建：

```bash
cd frontend && npm run build
```

## 安全说明

- 所有 SMP 请求在后端以 HMAC-SHA256 签名，密钥不暴露给浏览器。
- 每次 SMP 请求附带 nonce + timestamp 防重放。
- PDF 验签由服务端 pyhanko 本地完成。

## 贡献指南

1. Fork 并新建分支（`feat/...` 或 `fix/...`）
2. 提交前运行 `npm run build`（frontend）
3. 发起 Pull Request，说明改动内容与测试情况

## 许可证

[MIT](LICENSE)
