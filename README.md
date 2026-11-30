# Seal Workbench

Web e-signature workbench: upload a PDF → fetch seals → drag & drop placement → sign via the SMP API → verify signatures.

> 中文说明见 [README.zh_CN.md](README.zh_CN.md)

> **Desktop app**: the Tauri v2 desktop version lives on the [`refactor/tauri-desktop`](../../tree/refactor/tauri-desktop) branch — no web server required, SMP requests run locally in Rust.

## Features

- **Seal library** — fetch official seals and personal signatures from the SMP service, preview thumbnails included
- **Visual placement** — drag a seal onto the PDF page, drag to move, drag the corner handle to resize, arrow keys to nudge, `Delete` to remove
- **Coordinate conversion** — CSS px on screen → PDF points (lower-left origin) handled automatically
- **Message verification** — verify `plaintext + signature_value` pairs through the SMP verify API
- **PDF signature check** — pyhanko-based local verification
- **Guided tour** — driver.js onboarding covering the full workflow
- **Bilingual UI** — English / 简体中文, persisted per client

## Architecture

```
frontend/                  React 18 + Vite 6 (glassmorphism UI, Plus Jakarta Sans, Phosphor icons)
  src/api.js               Request layer: FastAPI proxy (/api)
  src/App.jsx              Workbench UI + driver.js tour
  src/components/          SealLibrary / SettingsDialog / VerifyPanel
backend/                   FastAPI + pyhanko
  app/smp_client.py        SMP client: HMAC-SHA256 request signing + form POST
  app/main.py              API: config / seals / sign / verify endpoints
design-system/             UI design-system documents
```

Configuration: copy `backend/.env.example` (if present) or create `backend/.env` with the SMP endpoint and credentials (`BASE_URL` / `APP_KEY` / `APP_SECRET` / `USER_ID` …). Non-empty overrides entered in the frontend Settings take precedence; `APP_SECRET` is stored server-side only and never returned to the UI.

## Getting started

Prerequisites: Python 3.11+ with [uv](https://docs.astral.sh/uv/), Node 20+.

```bash
cd backend && uv sync --extra verify && uv run uvicorn app.main:app --port 8010
cd frontend && npm install && npm run dev   # http://127.0.0.1:5173, proxies /api → 8010
```

Production build:

```bash
cd frontend && npm run build
```

## Security notes

- All SMP requests are signed with HMAC-SHA256 inside the backend; the secret is never exposed to the browser.
- Nonce + timestamp anti-replay is applied to every SMP request.
- PDF verification uses pyhanko locally on the server.

## Contributing

1. Fork and create a branch (`feat/...` or `fix/...`)
2. Run `npm run build` (frontend) before submitting
3. Open a Pull Request describing the change and testing done

## License

[MIT](LICENSE)
