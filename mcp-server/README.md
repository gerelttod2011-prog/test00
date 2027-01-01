# Attendance MCP server

This directory contains the read-only Python MCP service for the attendance website.
It uses the existing Supabase project and does not modify the frontend, database
schema, migrations, or Edge Functions.

## Read-only tools

- `server_status`: service and configuration status only
- `available_capabilities`: enabled MCP tools
- `current_user_profile`: the signed-in user's own profile
- `list_my_classes`: classes visible to the signed-in user under Supabase RLS
- `get_attendance_summary`: aggregate attendance counts for a date range (maximum 90 days)

The attendance summary returns class/date/status totals only. It does not return
student names, student IDs, biometric data, or individual attendance rows.
There are no insert, update, or delete tools.

## Authentication and data protection

Every data tool reads a Supabase user access token from the MCP HTTP
`Authorization: Bearer <supabase-user-access-token>` header. The server validates
that token with Supabase Auth, checks that the user's profile is active and has
the `admin` or `teacher` role, then makes Data API requests using that same
user token. Existing Supabase Row Level Security policies remain in force, so
teachers see only assigned classes and admins see only what their RLS policies
allow.

The token is used only for the current request and is not stored or logged.
The server uses the public publishable key, never a service-role key. Keep the
user token in the MCP client's secure credential store; do not paste it into
chat, source code, GitHub, or a shared document. If the MCP client cannot send
the Supabase bearer token as an HTTP header, data tools will return 401 until
an OAuth-compatible sign-in flow is configured.

## Render environment variables

Set these on the Render service (not in GitHub):

- `SUPABASE_URL`: the project's API URL
- `SUPABASE_PUBLISHABLE_KEY`: the project's publishable API key

These are public client configuration values. Do not add service-role keys,
Gemini keys, passwords, student records, or access tokens to this service.

## Deploy on Render

- **Root Directory:** `mcp-server`
- **Runtime:** Python 3
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `python main.py`
- **Health Check Path:** `/health`
- **Instance Type:** Free (if available)

Render supplies `PORT`. The service binds to `0.0.0.0` and serves Streamable
HTTP MCP at `/mcp`.

## Local run

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Add the Supabase URL and publishable key to your local environment.
python main.py
```

The local MCP endpoint is `http://127.0.0.1:10000/mcp` and the health check is
`http://127.0.0.1:10000/health`.
