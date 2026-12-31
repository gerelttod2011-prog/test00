import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

function readKey(variable: string, legacy: string) {
  const raw = Deno.env.get(variable);
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys?.default === "string" && keys.default) return keys.default;
    } catch {
      console.error(variable + " is not valid JSON");
    }
  }
  return Deno.env.get(legacy) || "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = readKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceKey = readKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !anonKey || !serviceKey) {
      console.error("delete-teacher: required Supabase environment is missing");
      return json({ error: "Серверийн тохиргоо дутуу байна." }, 503);
    }

    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Authentication required." }, 401);

    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await caller.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Нэвтрэлт хүчингүй байна." }, 401);

    const { data: adminProfile, error: adminError } = await caller
      .from("profiles").select("id,role,active")
      .eq("id", authData.user.id).single();
    if (adminError || adminProfile?.role !== "admin" || adminProfile?.active !== true) {
      return json({ error: "Зөвхөн идэвхтэй админ багшийн бүртгэл устгах эрхтэй." }, 403);
    }

    const body = await req.json().catch(() => null);
    const targetId = typeof body?.user_id === "string" ? body.user_id.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)) {
      return json({ error: "Багшийн бүртгэлийн ID буруу байна." }, 400);
    }
    if (targetId === authData.user.id) {
      return json({ error: "Өөрийн админ бүртгэлийг энэ хэсгээс устгах боломжгүй." }, 400);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: target, error: targetError } = await admin
      .from("profiles").select("id,email,full_name,role")
      .eq("id", targetId).maybeSingle();
    if (targetError) {
      console.error("delete-teacher target lookup failed", targetError.message);
      return json({ error: "Багшийн бүртгэлийг шалгаж чадсангүй." }, 500);
    }
    if (!target) return json({ error: "Багшийн бүртгэл олдсонгүй." }, 404);
    if (target.role !== "teacher") {
      return json({ error: "Зөвхөн teacher эрхтэй бүртгэлийг устгаж болно." }, 403);
    }

    // Deleting the Auth user cascades its profile, class assignments and account logs.
    // Attendance rows are retained; their teacher_id is set NULL and teacher_name remains.
    const { error: deleteError } = await admin.auth.admin.deleteUser(targetId);
    if (deleteError) {
      console.error("delete-teacher auth deletion failed", deleteError.message);
      return json({ error: "Багшийн бүртгэлийг устгаж чадсангүй." }, 500);
    }

    return json({
      success: true,
      deleted_user_id: targetId,
      message: "Багшийн нэвтрэх бүртгэл устгагдаж, өмнөх ирцийн түүх хадгалагдлаа.",
    });
  } catch (error) {
    console.error("delete-teacher unexpected error:", error instanceof Error ? error.message : "unknown");
    return json({ error: "Серверт алдаа гарлаа." }, 500);
  }
});
