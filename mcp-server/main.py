"""Read-only MCP endpoint for the attendance project.

Database access uses the caller's Supabase access token and existing RLS policies.
No service-role key is used, and student names are never returned by MCP tools.
"""
import json
import os
import threading
import time
from collections import Counter, defaultdict, deque
from datetime import date
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request as URLRequest, urlopen

from mcp.server.fastmcp import Context, FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

mcp = FastMCP("Attendance MCP")

# Best-effort per-process limit. Use an upstream/shared limiter for multi-instance
# deployments; this deliberately limits authenticated school data tools only.
_RATE_LIMIT_WINDOW_SECONDS = 60
_RATE_LIMIT_MAX_REQUESTS = 120
_rate_limit_lock = threading.Lock()
_user_request_times: dict[str, deque[float]] = {}


class SupabaseRequestError(Exception):
    def __init__(self, status: int, message: str):
        self.status = status
        self.message = message
        super().__init__(message)


def _enforce_user_rate_limit(user_id: str) -> None:
    now = time.monotonic()
    cutoff = now - _RATE_LIMIT_WINDOW_SECONDS
    with _rate_limit_lock:
        recent = _user_request_times.setdefault(user_id, deque())
        while recent and recent[0] <= cutoff:
            recent.popleft()
        if len(recent) >= _RATE_LIMIT_MAX_REQUESTS:
            raise SupabaseRequestError(429, "Хэт олон хүсэлт илгээлээ. Нэг минутын дараа дахин оролдоно уу.")
        recent.append(now)

        # Bound memory use if many different accounts are seen by this process.
        if len(_user_request_times) > 10000:
            expired = [key for key, values in _user_request_times.items() if not values or values[-1] <= cutoff]
            for key in expired:
                _user_request_times.pop(key, None)


def _supabase_settings() -> tuple[str, str]:
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not url or not key:
        raise SupabaseRequestError(503, "Supabase environment is not configured.")
    return url, key


def _request_json(path: str, access_token: str, params: dict | None = None):
    url, publishable_key = _supabase_settings()
    target = f"{url}/{path.lstrip('/')}"
    if params:
        target += "?" + urlencode(params)
    request = URLRequest(
        target,
        headers={
            "apikey": publishable_key,
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urlopen(request, timeout=15) as response:
            # Prevent unexpectedly large upstream responses from exhausting memory.
            raw = response.read(2 * 1024 * 1024 + 1)
            if len(raw) > 2 * 1024 * 1024:
                raise SupabaseRequestError(502, "Supabase response exceeded the allowed size.")
            return json.loads(raw.decode("utf-8")) if raw else None
    except HTTPError as error:
        # Do not include upstream response bodies, tokens, or row data in errors.
        if error.code in (401, 403):
            raise SupabaseRequestError(error.code, "Supabase rejected this user's access or row-level permissions.") from None
        raise SupabaseRequestError(502, f"Supabase request failed with HTTP {error.code}.") from None
    except (URLError, TimeoutError):
        raise SupabaseRequestError(502, "Supabase could not be reached. Try again later.") from None
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise SupabaseRequestError(502, "Supabase returned an invalid response.") from None


def _access_token(ctx: Context) -> str:
    request = getattr(ctx.request_context, "request", None)
    headers = getattr(request, "headers", {}) if request else {}
    authorization = headers.get("authorization", "") if headers else ""
    if not authorization.lower().startswith("bearer "):
        raise SupabaseRequestError(401, "Sign in to the school system and send its Supabase access token in the MCP Authorization header.")
    token = authorization.split(" ", 1)[1].strip()
    if not token or len(token) > 8192:
        raise SupabaseRequestError(401, "The Supabase access token is missing or invalid.")
    return token


def _authorized_profile(ctx: Context) -> tuple[str, dict]:
    token = _access_token(ctx)
    user = _request_json("auth/v1/user", token)
    user_id = user.get("id") if isinstance(user, dict) else None
    if not user_id:
        raise SupabaseRequestError(401, "Supabase sign-in is invalid or expired.")
    _enforce_user_rate_limit(str(user_id))
    profiles = _request_json(
        "rest/v1/profiles",
        token,
        {
            "select": "id,email,full_name,role,active",
            "id": f"eq.{user_id}",
            "limit": "1",
        },
    )
    if not isinstance(profiles, list) or len(profiles) != 1:
        raise SupabaseRequestError(403, "This account has no permitted school profile.")
    profile = profiles[0]
    if profile.get("active") is not True or profile.get("role") not in ("admin", "teacher"):
        raise SupabaseRequestError(403, "Only active admin or teacher accounts can use attendance tools.")
    return token, profile


def _class_rows(token: str) -> list[dict]:
    rows = _request_json(
        "rest/v1/classes",
        token,
        {"select": "id,name", "order": "name.asc", "limit": "200"},
    )
    if not isinstance(rows, list):
        raise SupabaseRequestError(502, "Supabase returned an unexpected class list.")
    return rows


@mcp.tool()
def server_status() -> dict:
    """Return service status without exposing school data."""
    return {
        "service": "attendance-mcp",
        "status": "online",
        "mode": "read-only",
        "supabase_configured": bool(
            os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_PUBLISHABLE_KEY")
        ),
        "student_names_exposed": False,
        "write_access": False,
    }


@mcp.tool()
def available_capabilities() -> list[str]:
    """List the read-only school data tools available on this server."""
    return [
        "service_status",
        "current_user_profile",
        "list_my_classes",
        "get_attendance_summary",
    ]


@mcp.tool()
def current_user_profile(ctx: Context) -> dict:
    """Return only the signed-in user's own school profile."""
    try:
        _, profile = _authorized_profile(ctx)
        return {
            "id": profile["id"],
            "email": profile.get("email"),
            "full_name": profile.get("full_name"),
            "role": profile.get("role"),
            "active": profile.get("active"),
        }
    except SupabaseRequestError as error:
        return {"error": error.message, "status": error.status}


@mcp.tool()
def list_my_classes(ctx: Context) -> dict:
    """List only classes visible to the signed-in user under Supabase RLS."""
    try:
        token, profile = _authorized_profile(ctx)
        classes = _class_rows(token)
        return {
            "role": profile["role"],
            "count": len(classes),
            "classes": [{"id": row["id"], "name": row["name"]} for row in classes],
        }
    except SupabaseRequestError as error:
        return {"error": error.message, "status": error.status}


@mcp.tool()
def get_attendance_summary(
    ctx: Context,
    start_date: str,
    end_date: str,
    class_id: str | None = None,
) -> dict:
    """Return aggregate attendance counts for visible classes; never returns student names or IDs."""
    try:
        token, profile = _authorized_profile(ctx)
        try:
            start = date.fromisoformat(start_date)
            end = date.fromisoformat(end_date)
        except (TypeError, ValueError):
            return {"error": "Dates must use YYYY-MM-DD format.", "status": 400}
        if start.isoformat() != start_date or end.isoformat() != end_date or end < start:
            return {"error": "The date range is invalid.", "status": 400}
        if (end - start).days > 90:
            return {"error": "A single report can cover at most 90 days.", "status": 400}

        classes = _class_rows(token)
        class_by_id = {row["id"]: row["name"] for row in classes}
        if class_id and class_id not in class_by_id:
            return {"error": "The selected class is not visible to this account.", "status": 403}

        # PostgREST's and= filter applies both bounds to the same date column.
        params = {
            "select": "class_id,attendance_date,period,status",
            "and": f"(attendance_date.gte.{start.isoformat()},attendance_date.lte.{end.isoformat()})",
            "order": "attendance_date.asc",
            "limit": "500",
        }
        if class_id:
            params["class_id"] = f"eq.{class_id}"

        records: list[dict] = []
        page_size = 500
        max_records = 5000
        for offset in range(0, max_records, page_size):
            page_params = dict(params)
            page_params["limit"] = str(page_size)
            target = f"rest/v1/attendance"
            page = _request_json(target, token, page_params | {"offset": str(offset)})
            if not isinstance(page, list):
                raise SupabaseRequestError(502, "Supabase returned an unexpected attendance response.")
            records.extend(page)
            if len(page) < page_size:
                break
        # Fetch one sentinel row so exactly 5,000 records are not falsely marked
        # truncated; the report is explicitly marked if more data exists.
        truncated = False
        if len(records) == max_records:
            sentinel_params = dict(params)
            sentinel_params["limit"] = "1"
            sentinel = _request_json(
                "rest/v1/attendance",
                token,
                sentinel_params | {"offset": str(max_records)},
            )
            if not isinstance(sentinel, list):
                raise SupabaseRequestError(502, "Supabase returned an unexpected attendance response.")
            truncated = bool(sentinel)

        by_class = defaultdict(Counter)
        by_day = defaultdict(Counter)
        totals = Counter()
        for row in records:
            status = str(row.get("status", "Тодорхойгүй"))
            class_name = class_by_id.get(row.get("class_id"), "Нэргүй анги")
            day = str(row.get("attendance_date", ""))
            by_class[class_name][status] += 1
            by_day[day][status] += 1
            totals[status] += 1

        return {
            "role": profile["role"],
            "date_range": {"from": start.isoformat(), "to": end.isoformat()},
            "record_count": len(records),
            "truncated": truncated,
            "totals_by_status": dict(totals),
            "by_class": [
                {"class_name": name, "total": sum(counts.values()), "statuses": dict(counts)}
                for name, counts in sorted(by_class.items())
            ],
            "by_day": [
                {"date": day, "total": sum(counts.values()), "statuses": dict(counts)}
                for day, counts in sorted(by_day.items())
            ],
            "privacy": "Aggregated only; no student names or student IDs are returned.",
        }
    except SupabaseRequestError as error:
        return {"error": error.message, "status": error.status}


@mcp.custom_route("/", methods=["GET"])
async def service_info(request: Request) -> JSONResponse:
    """Public service information; deliberately contains no private data."""
    configured = bool(
        os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_PUBLISHABLE_KEY")
    )
    return JSONResponse({
        "service": "attendance-mcp",
        "status": "online",
        "mcp_endpoint": "/mcp",
        "health_endpoint": "/health",
        "supabase_configured": configured,
        "data_access": "read-only; requires a valid Supabase user token and RLS",
    })


@mcp.custom_route("/health", methods=["GET"])
async def health_check(request: Request) -> JSONResponse:
    """Health endpoint used by Render."""
    configured = bool(
        os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_PUBLISHABLE_KEY")
    )
    return JSONResponse({
        "status": "healthy",
        "service": "attendance-mcp",
        "supabase_configured": configured,
    })




# Isolated staff face-template API. Only numeric descriptors are stored; no photos.
_FACE_ALLOWED_ORIGIN = "https://irts01.github.io"

def _face_response(payload: dict, status_code: int = 200) -> JSONResponse:
    return JSONResponse(
        payload,
        status_code=status_code,
        headers={
            "Access-Control-Allow-Origin": _FACE_ALLOWED_ORIGIN,
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type",
            "Vary": "Origin",
            "Cache-Control": "no-store",
        },
    )


@mcp.custom_route("/face/enroll", methods=["OPTIONS"])
async def face_enroll_options(request: Request) -> JSONResponse:
    return _face_response({"ok": True})


@mcp.custom_route("/face/verify", methods=["OPTIONS"])
async def face_verify_options(request: Request) -> JSONResponse:
    return _face_response({"ok": True})


_FACE_DESCRIPTOR_SIZE = 128
_FACE_DISTANCE_THRESHOLD = 0.48


def _face_descriptor(value) -> list[float]:
    if not isinstance(value, list) or len(value) != _FACE_DESCRIPTOR_SIZE:
        raise SupabaseRequestError(400, "Нүүрний дүрслэл 128 тоон утгатай байх ёстой.")
    try:
        descriptor = [float(item) for item in value]
    except (TypeError, ValueError):
        raise SupabaseRequestError(400, "Нүүрний дүрслэл зөвхөн тоон утга агуулна.") from None
    if any(not (-10.0 <= item <= 10.0) for item in descriptor):
        raise SupabaseRequestError(400, "Нүүрний дүрслэлийн утга зөвшөөрөгдөх хүрээнээс хэтэрсэн.")
    return descriptor


def _face_user(ctx: Context) -> tuple[str, str]:
    token = _access_token(ctx)
    user = _request_json("auth/v1/user", token)
    user_id = user.get("id") if isinstance(user, dict) else None
    if not user_id:
        raise SupabaseRequestError(401, "Supabase нэвтрэлт хүчингүй эсвэл хугацаа дууссан.")
    _enforce_user_rate_limit(str(user_id))
    profiles = _request_json(
        "rest/v1/profiles", token,
        {"select": "id,role,active", "id": f"eq.{user_id}", "limit": "1"},
    )
    if not isinstance(profiles, list) or len(profiles) != 1:
        raise SupabaseRequestError(403, "Энэ хэрэглэгчийн профайл олдсонгүй.")
    profile = profiles[0]
    if profile.get("active") is not True or profile.get("role") not in ("admin", "teacher"):
        raise SupabaseRequestError(403, "Зөвхөн идэвхтэй багш, админ ашиглана.")
    return token, str(user_id)


def _request_json_body(path: str, access_token: str, body: dict, method: str = "POST", params: dict | None = None):
    url, publishable_key = _supabase_settings()
    target = f"{url}/{path.lstrip('/')}"
    if params:
        target += "?" + urlencode(params)
    request = URLRequest(
        target,
        data=json.dumps(body, separators=(",", ":")).encode("utf-8"),
        headers={
            "apikey": publishable_key,
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        },
        method=method,
    )
    try:
        with urlopen(request, timeout=15) as response:
            raw = response.read(64 * 1024 + 1)
            if len(raw) > 64 * 1024:
                raise SupabaseRequestError(502, "Supabase response хэт том байна.")
            return json.loads(raw.decode("utf-8")) if raw else None
    except HTTPError as error:
        if error.code in (401, 403):
            raise SupabaseRequestError(error.code, "Supabase энэ үйлдлийг RLS бодлогоор зөвшөөрсөнгүй.") from None
        raise SupabaseRequestError(502, f"Supabase хүсэлт HTTP {error.code} алдаатай.") from None
    except (URLError, TimeoutError):
        raise SupabaseRequestError(502, "Supabase сервертэй холбогдож чадсангүй.") from None
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise SupabaseRequestError(502, "Supabase буруу хариу буцаалаа.") from None


@mcp.custom_route("/face/enroll", methods=["POST"])
async def face_enroll(request: Request) -> JSONResponse:
    """Save the signed-in staff member's numeric face descriptor, never an image."""
    try:
        authorization = request.headers.get("authorization", "")
        if not authorization.lower().startswith("bearer "):
            raise SupabaseRequestError(401, "Нэвтэрсэн Supabase session шаардлагатай.")
        class _RequestContext:
            pass
        ctx = _RequestContext()
        ctx.request_context = type("RequestContext", (), {"request": request})()
        token, user_id = _face_user(ctx)
        raw_body = await request.body()
        if len(raw_body) > 8192:
            raise SupabaseRequestError(413, "Нүүрний тоон өгөгдөл хэт том байна.")
        payload = json.loads(raw_body.decode("utf-8"))
        descriptor = _face_descriptor(payload.get("descriptor") if isinstance(payload, dict) else None)
        _request_json_body(
            "rest/v1/staff_face_templates?on_conflict=user_id",
            token,
            {"user_id": user_id, "descriptor": descriptor},
        )
        return _face_response({"ok": True, "stored": "numeric_descriptor_only"})
    except SupabaseRequestError as error:
        return _face_response({"ok": False, "error": error.message}, status_code=error.status)
    except Exception:
        return _face_response({"ok": False, "error": "Нүүрний бүртгэл хадгалахад алдаа гарлаа."}, status_code=400)


@mcp.custom_route("/face/verify", methods=["POST"])
async def face_verify(request: Request) -> JSONResponse:
    """Compare a probe descriptor against the signed-in user's stored descriptor."""
    try:
        if not request.headers.get("authorization", "").lower().startswith("bearer "):
            raise SupabaseRequestError(401, "Нэвтэрсэн Supabase session шаардлагатай.")
        class _RequestContext:
            pass
        ctx = _RequestContext()
        ctx.request_context = type("RequestContext", (), {"request": request})()
        token, user_id = _face_user(ctx)
        raw_body = await request.body()
        if len(raw_body) > 8192:
            raise SupabaseRequestError(413, "Нүүрний тоон өгөгдөл хэт том байна.")
        payload = json.loads(raw_body.decode("utf-8"))
        probe = _face_descriptor(payload.get("descriptor") if isinstance(payload, dict) else None)
        rows = _request_json(
            "rest/v1/staff_face_templates", token,
            {"select": "descriptor", "user_id": f"eq.{user_id}", "limit": "1"},
        )
        if not isinstance(rows, list) or len(rows) != 1:
            raise SupabaseRequestError(404, "Энэ хэрэглэгч нүүрний тоон бүртгэл үүсгээгүй байна.")
        stored = _face_descriptor(rows[0].get("descriptor"))
        distance = sum((a - b) ** 2 for a, b in zip(probe, stored)) ** 0.5
        matched = distance <= _FACE_DISTANCE_THRESHOLD
        return _face_response({
            "ok": True, "matched": matched,
            "distance": round(distance, 4),
            "threshold": _FACE_DISTANCE_THRESHOLD,
            "note": "Demo verification only; not a standalone login or liveness check.",
        })
    except SupabaseRequestError as error:
        return JSONResponse({"ok": False, "error": error.message}, status_code=error.status)
    except Exception:
        return _face_response({"ok": False, "error": "Нүүр тулгах үед алдаа гарлаа."}, status_code=400)
if __name__ == "__main__":
    mcp.settings.host = "0.0.0.0"
    mcp.settings.port = int(os.environ.get("PORT", "10000"))
    mcp.run(transport="streamable-http")
