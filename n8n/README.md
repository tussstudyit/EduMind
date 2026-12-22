# n8n for EduMind AI

The Compose stack runs n8n at [http://localhost:5678](http://localhost:5678) and keeps its workflows and credentials in the `edumind-n8n` volume.

## One-time setup

1. Start the project with `docker compose up --build` from the repository root.
2. Open n8n and create its owner account on first launch.
3. The current project instance already contains the workflow **EduMind - Send password reset email**. On a fresh n8n data volume, import `n8n/workflows/password-reset-email.json` from the Workflows screen.
4. Create an **SMTP** credential in n8n and attach it to **Send recovery email**. For the project's Gmail sender, use `smtp.gmail.com`, port `465`, SSL, and `edumind1905@gmail.com` as the username. Enter a Google App Password directly in n8n; never put it in source files or chat. Google requires 2-Step Verification for App Passwords and recommends revoking any App Password that has been shared. See [Google's App Password help](https://support.google.com/accounts/answer/185833) and [Gmail SMTP settings](https://support.google.com/mail/answer/7104828).
5. Create a **Header Auth** credential with header name `X-EduMind-Webhook-Secret` and the value stored in the root `.env` as `N8N_WEBHOOK_SECRET`. Attach it to **Password reset webhook**.
6. Save and activate the workflow. Its production webhook path is `edumind-password-reset`.

After setup, a student submits a request from the login form. The active Admin accounts receive an in-app notification and can review the request in **Quản lý tài khoản**. When an Admin selects **Gửi link qua n8n**, EduMind creates a single-use reset link valid for 30 minutes and asks this workflow to email it.

The destination is the active user's registered email supplied by the backend. The workflow does not accept an arbitrary recipient address from the browser. An address must belong to an EduMind account before that account can receive a reset link.

The application does not email or expose a generated password. SMTP credentials remain stored encrypted by n8n. Keep the root `.env` private; it holds the webhook shared secret and n8n encryption key. If you change the webhook secret, update the n8n Header Auth credential to the same value and recreate the backend container.

## Teacher study progress reminders

Progress reminders are delivered as in-app notifications. A teacher uses **Nhắc tiến độ** in the course roster, and the backend verifies the course owner and active student enrollment before adding a notification to the student's EduMind inbox. This flow does not use email or n8n. The former email workflow is inactive; `workflows/progress-reminder-in-app.json` is a no-email retirement export for the existing workflow ID.

`N8N_SECURE_COOKIE=false` is set for local HTTP development on `localhost`. Use HTTPS and secure cookies before exposing n8n on a public network.

## Text LLM inference

The active workflow **EduMind - LLM Inference** routes text generation through an authenticated webhook and n8n's **Basic LLM Chain** with the **Ollama Chat Model**. In Docker, the Ollama credential uses `http://ollama:11434`; the repository export defaults to `qwen2.5:7b`. Both `qwen2.5:3b` and `qwen2.5:7b` are installed in this local setup, and the backend can pass the selected model in each request.

- Webhook: `POST /webhook/edumind-llm-inference`
- Header Auth header: `X-EduMind-LLM-Secret`; value must match `N8N_LLM_WEBHOOK_SECRET` in the repository root `.env`.
- Backend URL: `http://n8n:5678/webhook/edumind-llm-inference` (internal Docker network).
- Request fields: `prompt`, `systemInstruction`, `model`, `maxTokens`, and `temperature`.
- Response fields: `text` and `model`.

When the Admin AI provider is set to `ollama`, shared text generation (AI Tutor and question/exam generation or editing) goes through this n8n workflow. If n8n is unavailable or rejects the request, the backend reports the LLM call as failed instead of bypassing n8n and calling Ollama directly. Image-specific OCR processing remains on its configured OCR path.

For a fresh n8n data volume, import `n8n/workflows/llm-inference.json`, create a Header Auth credential using `X-EduMind-LLM-Secret` and the matching `.env` value, create an Ollama credential with base URL `http://ollama:11434`, and attach them to the Webhook and Ollama Chat Model nodes. The JSON export intentionally omits credential references and values.
