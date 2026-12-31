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

function readPublishableKey() {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys?.default === "string" && keys.default) return keys.default;
    } catch {
      console.error("attendance-ai: SUPABASE_PUBLISHABLE_KEYS is not valid JSON");
    }
  }
  return Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
}

const STATUSES = ["Ирсэн", "Чөлөөтэй", "Тасалсан", "Өвчтэй"];
const norm = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase("mn");

// Read every PostgREST page; stable ordering keeps page boundaries deterministic.
async function fetchAllRows(queryFactory: () => any, pageSize = 500) {
  const rows: any[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await queryFactory().range(offset, offset + pageSize - 1);
    if (error) return { data: null, error };
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) return { data: rows, error: null };
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceKnownNames(value: string, replacements: Array<[string, string]>) {
  let result = value;
  for (const [original, alias] of replacements) {
    if (!original.trim()) continue;
    result = result.replace(new RegExp(escapeRegExp(original), "giu"), alias);
  }
  return result;
}

function publicReply(value: unknown, aliasPairs: Array<[string, string]>) {
  let result = String(value ?? "");
  for (const [original, alias] of aliasPairs) {
    result = result.replace(new RegExp(escapeRegExp(alias), "giu"), original);
  }
  return result.slice(0, 4000);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const apiKey = readPublishableKey();
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!url || !apiKey) {
      console.error("attendance-ai config: missing Supabase URL or publishable/anon key");
      return json({ error: "AI үйлчилгээний Supabase тохиргоо дутуу байна." }, 503);
    }
    if (!geminiKey) {
      console.error("attendance-ai config: GEMINI_API_KEY is missing");
      return json({ error: "Gemini API түлхүүр Supabase Secrets-д тохируулагдаагүй байна." }, 503);
    }

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Authentication required." }, 401);

    const userClient = createClient(url, apiKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session." }, 401);

    const { data: profile, error: profileError } = await userClient
      .from("profiles").select("id,email,full_name,role,active").eq("id", authData.user.id).single();
    if (profileError || !profile?.active) return json({ error: "Account is not active." }, 403);
    if (!["admin", "teacher"].includes(profile.role)) {
      return json({ error: "Энэ үйлдлийг хийх эрхгүй байна." }, 403);
    }

    const body = await req.json();
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    const history = Array.isArray(body?.history)
      ? body.history.slice(-10).map((item: any) => ({
          q: String(item?.q ?? "").slice(0, 500),
          a: String(item?.a ?? "").slice(0, 1000),
        }))
      : [];
    if (!question || question.length > 1200) {
      return json({ error: "Асуулт 1–1200 тэмдэгт байх ёстой." }, 400);
    }

    // All reads use the caller's JWT; database RLS restricts teachers to assigned classes.
    const [classResult, studentResult, attendanceResult] = await Promise.all([
      fetchAllRows(() => userClient.from("classes").select("id,name").order("name").order("id")),
      fetchAllRows(() => userClient.from("students").select("id,class_id,full_name").order("id")),
      fetchAllRows(() => userClient.from("attendance")
        .select("class_id,student_id,attendance_date,period,status")
        .gte("attendance_date", new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10))
        .order("attendance_date", { ascending: false }).order("id")),
    ]);
    if (classResult.error || studentResult.error || attendanceResult.error) {
      console.error("attendance-ai paginated data read failed", {
        classes: !!classResult.error,
        students: !!studentResult.error,
        attendance: !!attendanceResult.error,
      });
      return json({ error: "Ирцийн мэдээллийг бүрэн уншиж чадсангүй. Эрхийн тохиргоог шалгана уу." }, 403);
    }

    const classes = classResult.data || [];
    const students = studentResult.data || [];
    const attendance = attendanceResult.data || [];
    const classById = new Map(classes.map((c: any, i: number) => [c.id, c]));
    const studentsByClass = new Map<string, any[]>();
    for (const student of students) {
      if (!classById.has(student.class_id)) continue;
      const bucket = studentsByClass.get(student.class_id) || [];
      bucket.push(student);
      studentsByClass.set(student.class_id, bucket);
    }

    // Replace all identifiable class/student names with temporary aliases before calling Gemini.
    const classAliases = new Map<string, string>();
    const studentAliases = new Map<string, string>();
    const aliasPairs: Array<[string, string]> = [];
    classes.forEach((c: any, i: number) => {
      const alias = `АНГИ_${String(i + 1).padStart(2, "0")}`;
      classAliases.set(c.id, alias);
      aliasPairs.push([String(c.name), alias]);
    });
    students.forEach((s: any, i: number) => {
      const alias = `СУРАГЧ_${String(i + 1).padStart(4, "0")}`;
      studentAliases.set(s.id, alias);
      aliasPairs.push([String(s.full_name), alias]);
    });
    aliasPairs.sort((a, b) => b[0].length - a[0].length);

    const classSummary = classes.map((c: any) => ({
      class: classAliases.get(c.id),
      students: (studentsByClass.get(c.id) || []).map((s: any) => studentAliases.get(s.id)),
    }));
    const daily = attendance.map((r: any) => ({
      class: classAliases.get(r.class_id) || "АНГИ_ТОДОРХОЙГҮЙ",
      date: r.attendance_date,
      period: r.period,
      student: studentAliases.get(r.student_id) || "СУРАГЧ_ТОДОРХОЙГҮЙ",
      status: r.status,
    }));

    const safeQuestion = replaceKnownNames(question, aliasPairs);
    const safeHistory = history.map((item: any) => ({
      q: replaceKnownNames(item.q, aliasPairs),
      a: replaceKnownNames(item.a, aliasPairs),
    }));

    // Store an audit record, but do not duplicate real student names in the question log.
    const { error: logError } = await userClient.from("ai_logs").insert({
      user_id: authData.user.id,
      email: profile.email || authData.user.email || "",
      full_name: profile.full_name || "",
      question: safeQuestion.slice(0, 500),
    });
    if (logError) console.warn("attendance-ai audit log could not be saved");

    const systemRules = [
      "Чи сургуулийн сурагчдын ирцийн системийн туслах.",
      "Үргэлж кирилл монгол хэлээр товч, тодорхой хариул.",
      "DATABASE_CONTEXT дахь СУРАГЧ_0001 болон АНГИ_01 зэрэг нь бодит нэр биш түр код. Кодыг яг хэвээр ашигла.",
      "Зөвхөн өгөгдсөн ирцийн мэдээллийг ашигла. Баримт, нэр, тоо зохиож болохгүй.",
      "Ирцийн тайлан асуувал хариул. Ирц бүртгэх хүсэлтэд зөвхөн санал гарга; өгөгдөлд огт бичихгүй.",
      "Бүртгэх саналын JSON: type='proposal', reply='саналын тайлбар', proposal={class:'АНГИ_01', date:'YYYY-MM-DD', period:1-6, entries:[{student:'СУРАГЧ_0001',status}], rest?}.",
      "Хэрэв анги, огноо, цаг, төлөв эсвэл сурагч тодорхойгүй бол type='reply' ашиглаж ганц тодруулах асуулт асуу.",
      "Бусад сурагчдад ижил төлөв өгөхийг хэрэглэгч тодорхой хүссэн үед л rest талбарыг хэрэглэ.",
      "Энгийн хариултын JSON: {type:'reply', reply:'...'}.",
      profile.role === "teacher"
        ? "Хэрэглэгч багш. Зөвхөн өгөгдсөн, өөрийн хариуцсан ангиудын мэдээлэлд хариул."
        : "Хэрэглэгч админ. Өгөгдсөн бүх ангийн мэдээллийг ашиглаж болно.",
      "Хариултаа хүчинтэй JSON объект хэлбэрээр буцаа. Markdown fence бүү ашигла.",
    ].join("\n");

    const summary = {
      today: new Date().toISOString().slice(0, 10),
      role: profile.role,
      classes: classSummary,
      recentAttendance: daily,
    };
    const prompt = [
      systemRules,
      "DATABASE_CONTEXT: " + JSON.stringify(summary),
      "RECENT_CHAT: " + JSON.stringify(safeHistory),
      "USER_QUESTION: " + safeQuestion,
    ].join("\n\n");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    let aiResponse: Response;
    try {
      aiResponse = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(geminiKey),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              maxOutputTokens: 1400,
              responseMimeType: "application/json",
            },
          }),
          signal: controller.signal,
        },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return json({ error: "Gemini хариу өгөх хугацаа хэтэрлээ. Дахин оролдоно уу." }, 504);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    if (!aiResponse.ok) {
      const providerStatus = aiResponse.status;
      let providerMessage = "";
      try {
        const providerBody = await aiResponse.json();
        providerMessage = String(providerBody?.error?.message || "").slice(0, 300);
      } catch {
        providerMessage = "";
      }
      console.error("Gemini provider request failed", {
        status: providerStatus,
        message: providerMessage,
      });
      if (providerStatus === 400 || providerStatus === 403) {
        return json({ error: "Gemini API түлхүүр эсвэл API-ийн эрхийг шалгана уу. (HTTP " + providerStatus + ")" }, 502);
      }
      if (providerStatus === 429) {
        return json({ error: "Gemini-ийн хүсэлтийн хязгаар эсвэл квот дууссан байна. Түр хүлээгээд дахин оролдоно уу." }, 429);
      }
      if (providerStatus === 404) {
        return json({ error: "Gemini загвар олдсонгүй. Загварын нэр болон API хувилбарыг шалгана уу." }, 502);
      }
      return json({ error: "Gemini үйлчилгээ түр алдаатай байна. (HTTP " + providerStatus + ")" }, 502);
    }

    const aiData = await aiResponse.json();
    const raw = aiData?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("") || "";
    let answer: any;
    try {
      answer = JSON.parse(raw);
    } catch {
      return json({ type: "reply", reply: "AI-ийн хариуг уншиж чадсангүй. Дахин оролдоно уу." });
    }

    if (answer?.type !== "proposal" || !answer?.proposal) {
      return json({
        type: "reply",
        reply: publicReply(answer?.reply || "Хариулт олдсонгүй.", aliasPairs),
      });
    }

    const proposal = answer.proposal;
    const classRow = classes.find((c: any) => classAliases.get(c.id) === String(proposal.class || ""));
    const date = String(proposal.date || "");
    const period = Number(proposal.period);
    const parsedDate = new Date(date + "T00:00:00.000Z");
    if (
      !classRow ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date ||
      ![1, 2, 3, 4, 5, 6].includes(period)
    ) {
      return json({ type: "reply", reply: "Саналын анги, огноо эсвэл хичээлийн цагийг баталгаажуулж чадсангүй. Дахин тодорхой бичнэ үү." });
    }

    const roster = studentsByClass.get(classRow.id) || [];
    const picked = new Map<string, string>();
    for (const entry of Array.isArray(proposal.entries) ? proposal.entries : []) {
      const student = roster.find((s: any) => studentAliases.get(s.id) === String(entry?.student || ""));
      if (!student || !STATUSES.includes(entry?.status)) {
        return json({ type: "reply", reply: "Санал дахь сурагчийн код эсвэл ирцийн төлөвийг баталгаажуулж чадсангүй. Гараар шалгана уу." });
      }
      picked.set(student.id, entry.status);
    }
    if (STATUSES.includes(proposal.rest)) {
      for (const student of roster) if (!picked.has(student.id)) picked.set(student.id, proposal.rest);
    }
    if (!picked.size) return json({ type: "reply", reply: "Бүртгэх сурагч тодорхойгүй байна." });

    const entries = [...picked.entries()].map(([student_id, status]) => ({ student_id, status }));
    return json({
      type: "proposal",
      reply: publicReply(answer.reply || "Ирцийн санал бэлэн боллоо. Шалгаж баталгаажуулна уу.", aliasPairs).slice(0, 1000),
      proposal: { class_id: classRow.id, date, period, entries },
    });
  } catch (error) {
    console.error("attendance-ai unexpected error:", error instanceof Error ? error.message : "unknown");
    return json({ error: "AI серверт гэнэтийн алдаа гарлаа. Дахин оролдоно уу." }, 500);
  }
});
