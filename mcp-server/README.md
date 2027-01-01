# Attendance MCP server

This directory contains a separate Python MCP service for the attendance website.
It does not change the existing HTML, CSS, JavaScript, Supabase migrations, or
Supabase Edge Functions.

## Current scope

The first deployment is deliberately read-only and exposes only:
- `server_status`: service status, without private data
- `available_capabilities`: currently enabled capability names
- `GET /`: public service information and endpoint list (no private data)
- `GET /health`: Render health check

No student, teacher, login, GPS, or attendance data is exposed. No secrets are
required for this bootstrap deployment.

## Deploy on Render

Create a **Web Service** connected to this repository and set:

- **Root Directory:** `mcp-server`
- **Runtime:** Python 3
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `python main.py`
- **Health Check Path:** `/health`
- **Instance Type:** Free (if available on the account)

Render supplies the `PORT` environment variable. The service binds to
`0.0.0.0` and serves Streamable HTTP MCP at `/mcp`.

## Important security note

Do not add a Supabase service-role key, OpenAI API key, Gemini key, student
records, or other secrets to GitHub. Before adding any data-reading or
write-capable MCP tools, implement authentication and server-side authorization
that verifies the caller's identity and role. Keep school data access disabled
until that protection is tested.

## Local run

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python main.py
```

The local MCP endpoint is `http://127.0.0.1:10000/mcp` and the health check is
`http://127.0.0.1:10000/health`.
