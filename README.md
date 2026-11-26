# Seal Workbench · 电子签章工作台

桌面端（Tauri v2）+ Web 端双形态的电子签章工作台：上传 PDF → 获取印章 → 拖拽定位 → 调用 SMP 签章 → 验证签名。

## 分支说明

- `main`：Web 基线（FastAPI 后端 + Vite 前端）
- `refactor/tauri-desktop`：**本分支**。移除 Web Server 依赖，SMP 请求由 Rust command 本地直连，Tauri v2 打包为桌面应用。浏览器开发模式仍可回退 FastAPI 代理。

## 架构

```
frontend/                React 18 + Vite 6（毛玻璃 UI，Plus Jakarta Sans，Phosphor 图标）
  src/api.js             请求层：Tauri invoke ⇄ FastAPI fetch 双通道
  src/App.jsx            工作台主界面 + driver.js 指引
src-tauri/               Tauri v2 桌面壳（Rust 1.100）
  src/smp.rs             SMP 客户端：HMAC-SHA256 签名 + form 请求
  src/commands.rs        命令层：get_config / list_seals / sign_document / verify_message / verify_pdf / open_path
  src-tauri/.env.example 配置模板（BASE_URL / APP_KEY / APP_SECRET / USER_ID…）
backend/                 （仅浏览器回退模式使用）FastAPI + pyhanko
```

## 桌面端运行

```powershell
# 前置：Rust 1.85+（MSVC）、Node 20+
cd frontend
npm install

cd ../src-tauri
cargo tauri dev      # 或: npx tauri dev（在仓库根目录用 npm exec）
```

打包：

```powershell
cd src-tauri
cargo tauri build    # 产出 NSIS 安装包 target/release/bundle/nsis/
```

配置：把 `src-tauri/.env.example` 复制为 `.env`（开发时放 `src-tauri/`；发布后放安装目录，与 exe 同级），填写 SMP 地址与凭据。前端 Settings 中的非空覆盖值优先于 `.env`；`APP_SECRET` 只保存在本机，不会回传前端。

## 浏览器开发模式（回退）

```powershell
cd backend; uv sync --extra verify; uv run uvicorn app.main:app --port 8010
cd frontend; npm run dev   # http://127.0.0.1:5173，代理 /api → 8010
```

## 安全说明

- 桌面端所有 SMP 请求（含 HMAC 签名）在 Rust 进程内完成，`APP_SECRET` 不进入 WebView。
- PDF 验签当前为本地结构检查（定位 `/ByteRange` 签名对象并校验区间）；证书链信任校验计划引入 Rust PKI 库。

## 设计系统

`design-system/seal-workbench-aurora/MASTER.md`（当前生效）与 `design-system/seal-workbench/MASTER.md`（极简历史版）。
