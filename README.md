# Seal Workbench

Desktop (Tauri v2) + Web dual-mode e-signature workbench: upload a PDF → fetch seals → drag & drop placement → sign via the SMP API → verify signatures.

> 中文说明见 [README.zh_CN.md](README.zh_CN.md)

## Features

- **Seal library** — fetch official seals and personal signatures from the SMP service, preview thumbnails included
- **Visual placement** — drag a seal onto the PDF page, drag to move, drag the corner handle to resize, arrow keys to nudge, `Delete` to remove
- **Coordinate conversion** — CSS px on screen → PDF points (lower-left origin) handled automatically
- **Message verification** — verify `plaintext + signature_value` pairs through the SMP verify API
- **PDF signature check** — local `/ByteRange` inspection (certificate-chain trust validation planned)
- **Guided tour** — driver.js onboarding covering the full workflow
- **Bilingual UI** — English / 简体中文, persisted per client

## Architecture

```
frontend/                  React 18 + Vite 6 (glassmorphism UI, Plus Jakarta Sans, Phosphor icons)
  src/api.js               Request layer: Tauri invoke ⇄ FastAPI fetch dual channel
  src/App.jsx              Workbench UI + driver.js tour
  src/components/          SealLibrary / SettingsDialog / VerifyPanel
src-tauri/                 Tauri v2 desktop shell (Rust)
  src/smp.rs               SMP client: HMAC-SHA256 request signing + form POST
  src/commands.rs          Commands: get_config / list_seals / sign_document / verify_message / verify_pdf / open_path
  .env.example             Config template (BASE_URL / APP_KEY / APP_SECRET / USER_ID …)
backend/                   FastAPI + pyhanko (browser fallback mode only)
design-system/             UI design-system documents
```

**Dual channel**: inside the Tauri app all SMP requests (including HMAC signing) run in the Rust process — `APP_SECRET` never enters the WebView. In browser dev mode the frontend falls back to the FastAPI proxy.

## Getting started (Desktop)

Prerequisites: Rust 1.85+ (MSVC), Node 20+.

```bash
cd frontend
npm install

# from the repository root
npx --prefix frontend tauri dev
```

Build a release bundle (NSIS installer + standalone exe):

```bash
npx --prefix frontend tauri build
# output: src-tauri/target/release/bundle/nsis/
```

Configuration: copy `src-tauri/.env.example` to `.env` (in `src-tauri/` during development; next to the installed exe in production) and fill in the SMP endpoint and credentials. Non-empty overrides entered in the frontend Settings take precedence over `.env`; `APP_SECRET` is stored locally only and never returned to the UI.

## Getting started (Browser fallback)

```bash
cd backend && uv sync --extra verify && uv run uvicorn app.main:app --port 8010
cd frontend && npm run dev   # http://127.0.0.1:5173, proxies /api → 8010
```

## Security notes

- All SMP requests are signed with HMAC-SHA256 inside the Rust process; the secret is never exposed to the frontend.
- PDF verification currently performs structural checks (locates `/ByteRange` signature objects and validates ranges); full PKI chain validation is planned.
- Nonce + timestamp anti-replay is applied to every SMP request.

## Contributing

1. Fork and create a branch (`feat/...` or `fix/...`)
2. Keep the dual-channel request layer in sync: a new API must exist in both `frontend/src/api.js` paths
3. Run `npm run build` (frontend) and `cargo check` (src-tauri) before submitting
4. Open a Pull Request describing the change and testing done

## License

[MIT](LICENSE)
