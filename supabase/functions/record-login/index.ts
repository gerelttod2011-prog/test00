import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders });
}

function getClientIp(req: Request): string | null {
  // Prefer the address supplied by Supabase's trusted edge gateway.
  const candidates = [
    req.headers.get("cf-connecting-ip"),
    req.headers.get("x-real-ip"),
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const value = candidate.trim();
    if (value.length > 0 && value.length <= 64 && !/[\r\n,]/.test(value)) {
      return value;
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY")
    ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!supabaseUrl || !publishableKey) {
    console.error("Missing Supabase URL or publishable key environment variable.");
    return json(500, { error: "Server configuration error" });
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return json(401, { error: "Authentication required" });

  const supabase = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return json(401, { error: "Invalid session" });

  const { data: profile, error: profileError } = await supabase
    .from("profiles").select("active").eq("id", user.id).maybeSingle();
  if (profileError || profile?.active !== true) {
    return json(403, { error: "Active staff account required" });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json(400, { error: "Invalid request body" });
    }
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }

  const device = typeof body.device === "string" ? body.device.trim().slice(0, 160) : "Unknown device";
  const latitude = typeof body.latitude === "number" && Number.isFinite(body.latitude)
      && body.latitude >= -90 && body.latitude <= 90 ? body.latitude : null;
  const longitude = typeof body.longitude === "number" && Number.isFinite(body.longitude)
      && body.longitude >= -180 && body.longitude <= 180 ? body.longitude : null;
  const accuracy = typeof body.accuracy_m === "number" && Number.isFinite(body.accuracy_m)
      && body.accuracy_m >= 0 && body.accuracy_m <= 100000 ? Math.round(body.accuracy_m) : null;

  const { error: writeError } = await supabase.from("login_logs").upsert({
    user_id: user.id,
    email: user.email ?? "",
    device: device || "Unknown device",
    logged_in_at: new Date().toISOString(),
    latitude,
    longitude,
    accuracy_m: accuracy,
    ip_address: getClientIp(req),
  }, { onConflict: "user_id" });

  if (writeError) {
    console.error("Could not write login log:", writeError.message);
    return json(500, { error: "Could not save login log" });
  }
  return json(200, { success: true });
});
