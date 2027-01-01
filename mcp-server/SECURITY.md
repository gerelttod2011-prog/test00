# MCP server security notes

## Implemented safeguards

- All school-data tools require a valid Supabase user access token.
- The token is checked with Supabase Auth; the linked profile must be active and have the `admin` or `teacher` role.
- Supabase requests use the caller's token and existing RLS policies; the service does not use a service-role key.
- Attendance output is aggregate-only and excludes student names and IDs.
- Upstream HTTP requests have a 15-second timeout and a 2 MiB response-body cap.
- Authenticated school-data tools have a best-effort in-process limit of 120 calls per user per 60 seconds.
- Attendance summaries cover at most 90 days and at most 5,000 records; a sentinel query detects whether the result is truncated.

## Important limitations

- The in-process rate limiter resets on restart and is not shared across Render instances. It is not a substitute for a gateway/WAF or shared Redis-backed limiter.
- The public health and service-information routes intentionally reveal only operational status, not school data.
- The MCP transport itself is internet-reachable on the Render service. Tool-level user authentication is enforced, but infrastructure-level abuse protection and request-level rate limiting still require a shared edge control.
- Render free instances may sleep and have cold starts; this service is not a high-availability production guarantee.
- Do not add a service-role key to this read-only MCP service or return student-level personal data through its tools.

## Deployment gate

This change is proposed in a separate pull request. It is not active on Render until reviewed, merged, and deployed. After deployment, verify `/health`, authenticated profile access, unauthorized rejection, rate limiting, and RLS behavior.
