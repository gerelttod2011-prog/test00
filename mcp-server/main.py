"""Read-only MCP endpoint for the attendance project.

This first stage intentionally exposes no student, teacher, or attendance data.
"""
import os

from mcp.server.fastmcp import FastMCP
from starlette.requests import Request
from starlette.responses import JSONResponse

mcp = FastMCP("Attendance MCP")


@mcp.tool()
def server_status() -> dict:
    """Return basic service status. Does not access private school data."""
    return {
        "service": "attendance-mcp",
        "status": "online",
        "mode": "read-only-bootstrap",
        "data_access": False,
    }


@mcp.tool()
def available_capabilities() -> list[str]:
    """List the capabilities currently enabled on this server."""
    return [
        "service_status",
        "health_check",
    ]


@mcp.custom_route("/", methods=["GET"])
async def service_info(request: Request) -> JSONResponse:
    """Public service information; deliberately contains no private data."""
    return JSONResponse({
        "service": "attendance-mcp",
        "status": "online",
        "mcp_endpoint": "/mcp",
        "health_endpoint": "/health",
        "data_access": False,
    })


@mcp.custom_route("/health", methods=["GET"])
async def health_check(request: Request) -> JSONResponse:
    """Health endpoint used by Render."""
    return JSONResponse(
        {
            "status": "healthy",
            "service": "attendance-mcp",
            "mcp_endpoint": "/mcp",
        }
    )


if __name__ == "__main__":
    # Render provides PORT. Bind to all interfaces so its proxy can reach us.
    mcp.settings.host = "0.0.0.0"
    mcp.settings.port = int(os.environ.get("PORT", "10000"))
    mcp.run(transport="streamable-http")
