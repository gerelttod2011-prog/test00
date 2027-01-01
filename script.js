import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";

const SUPABASE_URL = "https://bmhieuuohlleemgnqrdn.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_N5OgUuMquFUU9BriUPwonA_dvfMnU6n";
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, experimental: { passkey: true } }
});

const STATUSES = [["Ирсэн", "🟢"], ["Чөлөөтэй", "🔵"], ["Тасалсан", "🔴"], ["Өвчтэй", "🟡"]];
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const list = obj => Object.entries(obj || {}).map(([id, value]) => ({ id, ...value }));
const selectedIds = select => [...select.selectedOptions].map(option => option.value);
const dateToday = () => new Date().toLocaleDateString("en-CA");
const periodOptions = selected => [1,2,3,4,5,6].map(n =>
  '<option value="' + n + '"' + (String(n) === String(selected) ? " selected" : "") + '>' + n + '-р цаг</option>'
).join("");
const options = (items, selected) => items.map(item =>
  '<option value="' + esc(item.id) + '"' + (item.id === selected ? " selected" : "") + '>' + esc(item.name) + '</option>'
).join("");

let current = null;
let db = { classes:{}, students:{}, attendance:{}, profiles:{}, classTeachers:[], requests:[], loginLogs:[], aiLogs:[] };
let activeTab = "";
let selectedAttDate = dateToday();
let selectedAttPeriod = "1";
let selectedAttClass = "";
let statusMsg = "";
let aiHistory = [];
let realtimeChannel = null;
let loading = false;
let pendingAuthMessage = "";
let hasStaffPasskey = false;
let staffPasskeyCount = 0;
let passkeyVerifiedUserId = "";


const TABS = {
  admin: [["dashboard","Хянах самбар"],["face","Нүүр танилт"],["classes","Анги"],["students","Сурагч"],["teachers","Багш"],["records","Ирцийн тайлан"],["logins","Нэвтрэлт"],["requests","Хүсэлт"],["ailogs","AI лог"]],
  teacher: [["attendance","Ирц бүртгэх"],["myrecords","Миний ангиудын ирц"],["face","Нүүр танилт"]]
};

function flash(message) {
  statusMsg = message;
  render();
  setTimeout(() => { statusMsg = ""; $("flashBox")?.remove(); }, 3000);
}
async function run(action, message) {
  try {
    const result = await action();
    if (result?.error) throw result.error;
    await loadData();
    flash(message);
  } catch (error) {
    console.error(error);
    alert("Алдаа гарлаа: " + (error.message || "Дахин оролдоно уу."));
  }
}
function classList() { return list(db.classes).sort((a,b) => a.name.localeCompare(b.name, "mn")); }
function studentsOf(classId) { return list(db.students[classId]).sort((a,b) => a.name.localeCompare(b.name, "mn")); }
function teachers() { return list(db.profiles).filter(p => p.role === "teacher"); }
function myClasses() {
  if (current?.role === "admin") return classList();
  const assigned = new Set(db.classTeachers.filter(x => x.teacher_id === current?.id).map(x => x.class_id));
  return classList().filter(c => assigned.has(c.id));
}
function className(id) { return db.classes[id]?.name || "Тодорхойгүй анги"; }
function allRecords() {
  const out = [];
  Object.entries(db.attendance).forEach(([classId, slots]) =>
    Object.entries(slots || {}).forEach(([slot, entries]) =>
      Object.entries(entries || {}).forEach(([studentId, record]) => out.push({
        classId, studentId, date: record.date, period: record.period,
        status: record.status, teacherName: record.teacherName || "-"
      }))
    )
  );
  return out;
}

// PostgREST returns a limited page by default. Read every page with a stable order.
async function fetchAllRows(makeQuery, pageSize = 500) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await makeQuery().range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function loadData() {
  if (!current) return;
  const isAdmin = current.role === "admin";
  const [classes, students, assignments, attendance, profiles, requests, logins, aiLogs] = await Promise.all([
    fetchAllRows(() => supabase.from("classes").select("id,name,created_at").order("name").order("id")),
    fetchAllRows(() => supabase.from("students").select("id,class_id,full_name,student_code").order("full_name").order("id")),
    fetchAllRows(() => supabase.from("class_teachers").select("class_id,teacher_id").order("class_id").order("teacher_id")),
    fetchAllRows(() => supabase.from("attendance").select("id,class_id,student_id,attendance_date,period,status,teacher_id,teacher_name").order("attendance_date",{ascending:false}).order("id")),
    fetchAllRows(() => supabase.from("profiles").select("id,email,full_name,role,active").order("full_name").order("id")),
    fetchAllRows(() => supabase.from("registration_requests").select("id,user_id,full_name,email,status,created_at").order("created_at",{ascending:false}).order("id")),
    // Админы зөвхөн сүүлийн 200 нэвтрэлтийн лог харна.
    isAdmin ? fetchAllRows(() => supabase.from("login_logs").select("id,user_id,email,device,logged_in_at,latitude,longitude,accuracy_m,ip_address").order("logged_in_at",{ascending:false}).order("id")) : Promise.resolve([]),
    // Админы AI лог мөн сүүлийн 200 мөрөөр хязгаартай.
    isAdmin ? fetchAllRows(() => supabase.from("ai_logs").select("id,user_id,email,full_name,question,created_at").order("created_at",{ascending:false}).order("id").limit(200)) : Promise.resolve([])
  ]);
  db.classes = Object.fromEntries(classes.map(x => [x.id, { id:x.id, name:x.name }]));
  db.students = {};
  students.forEach(x => {
    (db.students[x.class_id] ||= {})[x.id] = { id:x.id, name:x.full_name, code:x.student_code || "" };
  });
  db.classTeachers = assignments;
  db.attendance = {};
  attendance.forEach(x => {
    const slot = x.attendance_date + "_" + x.period;
    if (!db.attendance[x.class_id]) db.attendance[x.class_id] = {};
    if (!db.attendance[x.class_id][slot]) db.attendance[x.class_id][slot] = {};
    db.attendance[x.class_id][slot][x.student_id] = {
      status:x.status, teacherId:x.teacher_id, teacherName:x.teacher_name,
      date:x.attendance_date, period:x.period
    };
  });
  db.profiles = Object.fromEntries(profiles.map(x => [x.id, {
    id:x.id, email:x.email, name:x.full_name, role:x.role, active:x.active
  }]));
  db.requests = requests;
  db.loginLogs = logins;
  db.aiLogs = aiLogs;
}
function subscribeRealtime() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase.channel("school-data")
    .on("postgres_changes", { event:"*", schema:"public" }, () => {
      if (!loading && current) loadData().then(render).catch(console.error);
    }).subscribe();
}
function stopRealtime() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = null;
}

function getRequiredLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Энэ төхөөрөмж GPS дэмжихгүй тул нэвтэрч болохгүй."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_m: Math.max(1, Math.round(position.coords.accuracy))
      }),
      error => {
        const messages = {
          1: "GPS байршлын зөвшөөрөл өгөөгүй тул нэвтэрч болохгүй. Хөтчийн тохиргоогоор байршлыг зөвшөөрөөд дахин оролдоно уу.",
          2: "GPS байршил тодорхойлогдсонгүй. GPS-ээ асааж дахин оролдоно уу.",
          3: "GPS байршил 5 секундэд тодорхойлогдсонгүй. GPS-ээ асаасан эсэхээ шалгаад дахин оролдоно уу."
        };
        reject(new Error(messages[error.code] || "GPS байршил авч чадсангүй."));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 }
    );
  });
}

let gpsWatchId = null;
let gpsFailures = 0;
let gpsPermission = null;
function stopGpsWatch() {
  if (gpsWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatchId);
  gpsWatchId = null;
  gpsFailures = 0;
  if (gpsPermission) gpsPermission.onchange = null;
  gpsPermission = null;
}
async function gpsLostLogout(message) {
  if (!current) return;
  pendingAuthMessage = message;
  stopGpsWatch();
  await supabase.auth.signOut();
}
// Зөвхөн GPS асаалттай эсэхийг шалгана: координат хадгалахгүй, серверт илгээхгүй.
function startGpsWatch() {
  stopGpsWatch();
  if (!navigator.geolocation) return;
  gpsWatchId = navigator.geolocation.watchPosition(
    () => { gpsFailures = 0; },
    error => {
      if (error.code === 1) {
        gpsLostLogout("GPS байршлын зөвшөөрөл хасагдсан тул системээс гарлаа. Дахин нэвтэрнэ үү.");
        return;
      }
      gpsFailures += 1;
      if (gpsFailures >= 3) {
        gpsLostLogout("GPS унтарсан эсвэл тодорхойлогдохоо больсон тул системээс гарлаа. GPS-ээ асааж дахин нэвтэрнэ үү.");
      }
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 }
  );
  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: "geolocation" }).then(status => {
      gpsPermission = status;
      status.onchange = () => {
        if (status.state === "denied") gpsLostLogout("GPS байршлын зөвшөөрөл хасагдсан тул системээс гарлаа. Дахин нэвтэрнэ үү.");
      };
    }).catch(() => {});
  }
}

async function captureLogin(user, location = {}) {
  const ua = navigator.userAgent;
  const device = (/Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Бусад")
    + " · " + (/SamsungBrowser/.test(ua) ? "Samsung Internet" : /Edg/.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Бусад");
  // IP хаягийг серверийн Edge Function header-ээс авна; browser өөрөө өгөхгүй.
  const { error } = await invokeAuthenticatedFunction("record-login", {
    body: { device, ...location }
  });
  if (error) console.warn("Нэвтрэлтийн лог хадгалсангүй:", error.message);
}

async function invokeAuthenticatedFunction(name, options) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.");
  return supabase.functions.invoke(name, {
    ...options,
    headers: { ...(options?.headers || {}), Authorization: "Bearer " + accessToken }
  });
}


async function staffPasskeyRequest(action, extra = {}) {
  const { data, error } = await invokeAuthenticatedFunction("staff-passkeys", {
    body: { action, ...extra }
  });
  if (error) {
    let message = error.message || "Төхөөрөмжийн баталгаажуулалтын алдаа.";
    try {
      const response = error.context;
      if (response && typeof response.clone === "function") {
        const payload = await response.clone().json();
        message = payload?.error || message;
      }
    } catch {}
    throw new Error(message);
  }
  return data;
}

async function webAuthnBrowser() {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    throw new Error("Энэ төхөөрөмж WebAuthn хамгаалалт дэмжихгүй байна.");
  }
  return import("https://cdn.jsdelivr.net/npm/@simplewebauthn/browser@14.2.0/+esm");
}

function renderUserInfo() {
  if (!current) return;
  const passkeyControl = hasStaffPasskey
    ? '<button class="smallbtn secondary" onclick="removeStaffPasskey()">🔐 Биометр салгах (' + staffPasskeyCount + ')</button>'
    : '<button class="smallbtn secondary" onclick="setupStaffPasskey()">🔐 Биометр тохируулах</button>';
  $("userInfo").innerHTML =
    '<span>' + esc(current.name || current.email) + ' · ' + (current.role === "admin" ? "Админ" : "Багш") + '</span>' +
    passkeyControl +
    '<button class="smallbtn secondary" onclick="logout()">Гарах</button>';
}

async function loadStaffPasskeyStatus() {
  try {
    const { data, error } = await supabase.auth.passkey.list();
    if (error) throw error;
    const passkeys = Array.isArray(data) ? data : (data?.passkeys || []);
    staffPasskeyCount = passkeys.length;
    hasStaffPasskey = staffPasskeyCount > 0;
  } catch (error) {
    // Passkey тохиргоо Dashboard дээр идэвхжээгүй байсан ч нууц үгийн нэвтрэлтийг хаахгүй.
    console.warn("Passkey тохиргоо одоогоор боломжгүй:", error?.message || error);
    staffPasskeyCount = 0;
    hasStaffPasskey = false;
  }
}

// Passkey-г зөвхөн идэвхтэй багш, админ бүртгүүлж/ашиглана.
async function getActiveStaffProfile(userId) {
  const { data, error } = await supabase.from("profiles")
    .select("id,email,full_name,role,active")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.active !== true || !["admin", "teacher"].includes(data.role)) {
    throw new Error("Энэ нэвтрэх эрх Face ID / Passkey ашиглах зөвшөөрөлгүй байна. Багш эсвэл админтай холбогдоно уу.");
  }
  return data;
}

window.setupStaffPasskey = async function() {
  if (!current || !["admin", "teacher"].includes(current.role)) {
    alert("Биометрийн бүртгэлийг зөвхөн идэвхтэй багш, админ хийж болно.");
    return;
  }
  if (staffPasskeyCount >= 10) {
    alert("Нэг хэрэглэгч 10 хүртэлх Passkey бүртгүүлэх боломжтой.");
    return;
  }
  if (!window.PublicKeyCredential || !navigator.credentials) {
    alert("Энэ хөтөч passkey дэмжихгүй байна. Chrome/Samsung Internet-ээ шинэчилж HTTPS ашиглана уу.");
    return;
  }
  if (!confirm("Энэ төхөөрөмжид биометр / Passkey бүртгэх үү? Төхөөрөмж Face ID, хурууны хээ эсвэл PIN-ээр баталгаажуулж болно. Нүүрний зураг, хурууны хээ серверт илгээгдэхгүй. Зөвхөн өөрийн хамгаалалттай төхөөрөмж дээр бүртгүүлнэ үү.")) return;
  try {
    const { data, error } = await supabase.auth.registerPasskey();
    if (error) throw error;
    if (!data?.id) throw new Error("Сервер Passkey бүртгэлийг баталгаажуулсангүй.");
    await loadStaffPasskeyStatus();
    renderUserInfo();
    alert("Төхөөрөмжийн Passkey амжилттай бүртгэгдлээ. Нэвтрэх үед төхөөрөмжийн биометр эсвэл PIN баталгаажуулалт гарна.");
  } catch (error) {
    console.error("Passkey registration:", error);
    alert("Passkey бүртгэж чадсангүй: " + (error.message || "Дахин оролдоно уу."));
  }
};

window.removeStaffPasskey = async function() {
  if (!current || !hasStaffPasskey) return;
  if (!confirm("Энэ хэрэглэгчийн бүртгэсэн бүх passkey-г устгах уу? Дараагийн удаа нууц үгээр нэвтэрч болно.")) return;
  try {
    const { data, error } = await supabase.auth.passkey.list();
    if (error) throw error;
    const passkeys = Array.isArray(data) ? data : (data?.passkeys || []);
    for (const passkey of passkeys) {
      const removed = await supabase.auth.passkey.delete({ passkeyId: passkey.id });
      if (removed?.error) throw removed.error;
    }
    await loadStaffPasskeyStatus();
    renderUserInfo();
    alert("Passkey бүртгэлүүд устгагдлаа.");
  } catch (error) {
    alert("Passkey устгаж чадсангүй: " + (error.message || "Дахин оролдоно уу."));
  }
};

window.loginWithPasskey = async function() {
  const button = $("passkeyLoginBtn");
  if (button) button.disabled = true;
  $("loginError").textContent = "🔐 Төхөөрөмжийн Face ID / биометрийн баталгаажуулалтыг эхлүүлж байна...";
  try {
    if (!window.isSecureContext) {
      throw new Error("Passkey зөвхөн HTTPS хамгаалалттай сайт дээр ажиллана.");
    }
    if (!window.PublicKeyCredential || !navigator.credentials) {
      throw new Error("Энэ хөтөч Passkey дэмжихгүй байна. Chrome эсвэл Samsung Internet-ээ шинэчилнэ үү.");
    }
    const location = await getRequiredLocation();
    const { data, error } = await supabase.auth.signInWithPasskey();
    if (error) throw error;
    if (!data?.user || !data?.session) throw new Error("Supabase Auth session үүсгэсэнгүй.");

    // Нэвтэрсэн хэрэглэгчийг серверийн профайлаас шалгана; сурагчийн эрхийг Passkey-р нэвтрүүлэхгүй.
    try {
      await getActiveStaffProfile(data.user.id);
    } catch (profileError) {
      await supabase.auth.signOut();
      throw profileError;
    }

    await captureLogin(data.user, location);
    $("loginError").textContent = "Баталгаажлаа. Багш/админы эрхийг шалгаж байна...";
  } catch (error) {
    console.error("Passkey sign-in:", error);
    $("loginError").textContent = "Биометр / Passkey нэвтрэлт амжилтгүй: " + (error.message || "Дахин оролдоно уу.");
  } finally {
    if (button) button.disabled = false;
  }
};

async function loadCurrentUser(session) {
  if (session?.user) window.stopLoginCamera?.();
  if (!session?.user) {
    stopFaceDemoCamera();
    window.stopLoginCamera?.();
    current = null;
    db = { classes:{}, students:{}, attendance:{}, profiles:{}, classTeachers:[], requests:[], loginLogs:[], aiLogs:[] };
    stopRealtime();
    stopGpsWatch();
    hasStaffPasskey = false;
    staffPasskeyCount = 0;
    passkeyVerifiedUserId = "";
    $("appView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    document.querySelector(".information")?.classList.remove("hidden");
    $("userInfo").textContent = "";
    $("tabs").innerHTML = "";
    $("content").innerHTML = "";
    $("loginError").textContent = pendingAuthMessage;
    pendingAuthMessage = "";
    $("dbStatus").textContent = "Supabase өгөгдлийн сантай холбогдоход бэлэн.";
    return;
  }
  loading = true;
  try {
    const { data: profile, error } = await supabase.from("profiles")
      .select("id,email,full_name,role,active").eq("id",session.user.id).single();
    if (error || !profile) throw error || new Error("Профайл олдсонгүй.");
    if (!profile.active) {
      pendingAuthMessage = "Бүртгэл баталгаажаагүй байна. Админ зөвшөөрсний дараа нэвтэрнэ.";
      await supabase.auth.signOut();
      return;
    }
    if (!["admin", "teacher"].includes(profile.role)) {
      pendingAuthMessage = "Энэ системд зөвхөн идэвхтэй багш, админ нэвтрэх эрхтэй.";
      await supabase.auth.signOut();
      return;
    }
    // Supabase Auth-ийн native passkey бүртгэл (camera face template биш).
    await loadStaffPasskeyStatus();
    current = { id:profile.id, email:profile.email, name:profile.full_name, role:profile.role };
    await loadData();
    $("appView").classList.remove("hidden");
    $("loginView").classList.add("hidden");
    document.querySelector(".information")?.classList.add("hidden");
    renderUserInfo();
    aiHistory = [];
    try { localStorage.removeItem("aiHistory_" + current.id); } catch {}
    renderAiHistory();
    buildTabs();
    subscribeRealtime();
    startGpsWatch();
  } catch (error) {
    console.error(error);
    pendingAuthMessage = error?.message || "Нэвтрэлт эсвэл төхөөрөмжийн баталгаажуулалт амжилтгүй. Дахин оролдоно уу.";
    $("loginError").textContent = error?.message || "Хэрэглэгчийн мэдээллийг уншиж чадсангүй. Админтай холбогдоно уу.";
    await supabase.auth.signOut();
  } finally {
    loading = false;
  }
}

window.chooseLoginMethod = function(method) {
  const face = method === "face";
  const facePanel = $("faceLoginPanel");
  const passwordPanel = $("passwordLoginPanel");
  const faceButton = $("faceMethodBtn");
  const passwordButton = $("passwordMethodBtn");
  if (!facePanel || !passwordPanel || !faceButton || !passwordButton) return;

  facePanel.hidden = !face;
  passwordPanel.hidden = face;
  faceButton.setAttribute("aria-pressed", String(face));
  passwordButton.setAttribute("aria-pressed", String(!face));
  faceButton.classList.toggle("secondary", !face);
  passwordButton.classList.toggle("secondary", face);
  $("loginError").textContent = "";
  if (!face) $("loginUser")?.focus();
};

window.login = async function() {
  const button = document.querySelector("#loginView button[type=submit]");
  button.disabled = true;
  $("loginError").textContent = "Нэвтэрч байна...";
  try {
    $("loginError").textContent = "GPS байршил шалгаж байна...";
    let location;
    try {
      location = await getRequiredLocation();
    } catch (gpsError) {
      $("loginError").textContent = gpsError.message;
      return;
    }
    $("loginError").textContent = "Нэвтэрч байна...";
    const { data, error } = await supabase.auth.signInWithPassword({
      email:$("loginUser").value.trim(), password:$("loginPass").value
    });
    if (error) throw error;
    if (data.user) await captureLogin(data.user, location);
  } catch (error) {
    $("loginError").textContent = "Email эсвэл нууц үг буруу байна.";
  } finally {
    button.disabled = false;
  }
};
window.logout = async () => { stopRealtime(); if (current?.id) { try { localStorage.removeItem("aiHistory_" + current.id); } catch {} } await supabase.auth.signOut(); };
window.register = async function() {
  const name = $("regName").value.trim();
  const email = $("regEmail").value.trim();
  const password = $("regPass").value;
  if (!name || !email || password.length < 8) {
    $("regMsg").textContent = "Нэр, email, 8-аас дээш тэмдэгттэй нууц үг оруулна уу.";
    return;
  }
  $("regBtn").disabled = true;
  $("regMsg").textContent = "Бүртгэж байна...";
  try {
    const { error } = await supabase.auth.signUp({
      email, password,
      options: { data:{ full_name:name }, emailRedirectTo:location.href.split("#")[0] }
    });
    if (error) throw error;
    $("regMsg").textContent = "Бүртгэлийн хүсэлт үүслээ. Email-ээ баталгаажуулаад админы зөвшөөрлийг хүлээнэ үү.";
    $("regName").value = $("regEmail").value = $("regPass").value = "";
  } catch (error) {
    const detail = String(error?.message || "").toLowerCase();
    let message = "Бүртгэл үүссэнгүй. " + (error?.message || "Дахин оролдоно уу.");
    if (detail.includes("rate limit") || detail.includes("email_send_rate")) {
      message = "Баталгаажуулах имэйл илгээх хязгаарт хүрсэн байна. Түр хүлээгээд дахин оролдоно уу. Олон дахин дарах хэрэггүй.";
    } else if (detail.includes("already registered") || detail.includes("user already exists")) {
      message = "Энэ email хаягаар бүртгэл аль хэдийн үүссэн байна. Нэвтрэх хэсгээр оролдоно уу.";
    } else if (detail.includes("password") && (detail.includes("weak") || detail.includes("length"))) {
      message = "Нууц үг шаардлага хангахгүй байна. Илүү найдвартай нууц үг оруулна уу.";
    } else if (detail.includes("invalid") && detail.includes("email")) {
      message = "Email хаягийн бичвэр буруу байна. Шалгаад дахин оролдоно уу.";
    }
    $("regMsg").textContent = message;
    console.error("Багшийн бүртгэлийн алдаа:", error);
  } finally {
    $("regBtn").disabled = false;
  }
};

const TABS_UNUSED = null;
function buildTabs() {
  $("tabs").innerHTML = TABS[current.role].map(([key,name]) =>
    '<button class="secondary" onclick="showTab(\'' + key + '\')">' + name + '</button>'
  ).join("");
  showTab(TABS[current.role][0][0]);
}
window.showTab = tab => {
  if (!current || !TABS[current.role].some(x => x[0] === tab)) return;
  // Face tab-аас гарахдаа camera track-уудыг заавал суллана.
  if (activeTab === "face" && tab !== "face") stopFaceDemoCamera();
  activeTab = tab;
  render();
};
function render() {
  if (!current || !activeTab) return;
  const pages = {
    dashboard, classes:classesPage, students:studentsPage, teachers:teachersPage,
    records:recordsPage, myrecords:recordsPage, attendance:attendancePage,
    ailogs:aiLogsPage, logins:loginsPage, requests:requestsPage, face:faceDemoPage
  };
  const banner = statusMsg ? '<div id="flashBox" class="toast">✅ ' + esc(statusMsg) + '</div>' : "";
  $("content").innerHTML = banner + (pages[activeTab] ? pages[activeTab]() : "");
}

const FACE_API_BASE = "https://attendance-mcp.onrender.com";
const FACE_MODEL_URL = "https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@master/weights";
let faceDemoStream = null;
let faceModelsReady = false;

function faceDemoPage() {
  return '<div class="panel" style="margin-top:16px;">' +
    '<h2>📸 Серверийн нүүр танилтын туршилт</h2>' +
    '<p>Зөвхөн өөрийн нүүрийг бүртгүүл. Камерын зураг сервер рүү илгээгдэхгүй; 128 хэмжээст тоон дүрслэл хадгалагдана. Энэ нь нэвтэрсэн аккаунтын demo шалгалт болохоос нууц үггүй нэвтрэх арга биш.</p>' +
    '<video id="faceDemoVideo" autoplay muted playsinline style="display:block;width:100%;max-width:420px;min-height:200px;max-height:320px;object-fit:cover;background:#111827;border-radius:12px;margin:10px auto;"></video>' +
    '<p id="faceDemoStatus" class="muted" role="status">Камер асаагаагүй байна.</p>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
    '<button id="faceCameraStartBtn" type="button" onclick="startFaceDemoCamera()">📷 Камер асаах</button>' +
    '<button id="faceEnrollBtn" type="button" class="secondary" onclick="enrollCameraFace()">Нүүр бүртгэх</button>' +
    '<button id="faceVerifyBtn" type="button" onclick="verifyCameraFace()">Нүүр тулгах</button>' +
    '<button type="button" class="secondary" onclick="stopFaceDemoCamera()">Камер унтраах</button>' +
    '</div></div>';
}

async function ensureFaceModels() {
  if (faceModelsReady) return;
  if (!window.faceapi) throw new Error("Нүүр таних сан ачаалагдсангүй. Интернэт холболтоо шалгана уу.");
  const status = $("faceDemoStatus");
  if (status) status.textContent = "Нүүр таних загваруудыг татаж байна...";
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL_URL),
    faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_URL)
  ]);
  faceModelsReady = true;
}
async function startFaceDemoCamera() {
  const video = $("faceDemoVideo");
  const status = $("faceDemoStatus");
  const button = $("faceCameraStartBtn");
  if (!video) throw new Error("Камерын хэсэг олдсонгүй. Хуудсаа дахин ачаална уу.");
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("HTTPS дэмждэг камер шаардлагатай.");
  stopFaceDemoCamera();
  if (button) button.disabled = true;
  if (status) status.textContent = "Камер нээж байна...";
  try {
    try {
      faceDemoStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "user" }, width: { ideal: 640 }, height: { ideal: 480 } }
      });
    } catch (firstError) {
      if (firstError.name === "NotReadableError" || firstError.name === "OverconstrainedError") {
        faceDemoStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } else {
        throw firstError;
      }
    }
    video.srcObject = faceDemoStream;
    await video.play();
    if (status) status.textContent = "Камер асаалттай. Нүүрээ хүрээний төвд байрлуул.";
  } catch (error) {
    stopFaceDemoCamera();
    const messages = {
      NotAllowedError: "Камерын зөвшөөрөл хаалттай байна. Хөтчийн тохиргооноос Camera-г Allow болго.",
      NotFoundError: "Камер олдсонгүй.",
      NotReadableError: "Камер өөр апп эсвэл хөтөчид ашиглагдаж байна. Бусад аппыг хаагаад дахин оролдоно уу.",
      OverconstrainedError: "Камерын тохиргоо дэмжигдэхгүй байна."
    };
    if (status) status.textContent = "Камер нээж чадсангүй: " + (messages[error.name] || error.message || "Төхөөрөмжөө шалгана уу.");
    throw error;
  } finally {
    if (button) button.disabled = false;
  }
}
function stopFaceDemoCamera() {
  if (faceDemoStream) {
    faceDemoStream.getTracks().forEach(track => {
      try { track.stop(); } catch {}
    });
  }
  faceDemoStream = null;
  const video = $("faceDemoVideo");
  if (video) {
    video.pause();
    video.srcObject = null;
  }
}
async function captureFaceDescriptor() {
  await ensureFaceModels();
  const video = $("faceDemoVideo");
  if (!video || !faceDemoStream || video.readyState < 2) {
    throw new Error("Эхлээд камерыг асааж, дүрс гарсныг хүлээнэ үү.");
  }
  const result = await faceapi
    .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.55 }))
    .withFaceLandmarks()
    .withFaceDescriptor();
  if (!result) throw new Error("Нүүр илэрсэнгүй. Гэрэл сайтай газар нүүрээ камер луу харуул.");
  return Array.from(result.descriptor);
}
async function sendFaceDescriptor(path, descriptor) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session?.access_token) throw new Error("Эхлээд нууц үгээр өөрийн аккаунтад нэвтэрнэ үү.");
  const response = await fetch(FACE_API_BASE + path, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + session.access_token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ descriptor })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) {
    throw new Error(result.error || "Нүүрний серверийн хүсэлт амжилтгүй.");
  }
  return result;
}
window.enrollCameraFace = async function() {
  const status = $("faceDemoStatus");
  const enroll = $("faceEnrollBtn");
  try {
    if (!current || !["admin","teacher"].includes(current.role)) {
      throw new Error("Зөвхөн нэвтэрсэн багш, админ нүүрээ бүртгүүлнэ.");
    }
    enroll.disabled = true;
    status.textContent = "Нүүрний дүрслэл үүсгэж байна...";
    const descriptor = await captureFaceDescriptor();
    await sendFaceDescriptor("/face/enroll", descriptor);
    status.textContent = "✅ Таны нүүрний тоон дүрслэл серверт хадгалагдлаа. Зураг хадгалаагүй.";
  } catch (error) {
    status.textContent = error.message || "Нүүр бүртгэхэд алдаа гарлаа.";
  } finally {
    if (enroll) enroll.disabled = false;
  }
};
window.verifyCameraFace = async function() {
  const status = $("faceDemoStatus");
  const verify = $("faceVerifyBtn");
  try {
    if (!current) throw new Error("Эхлээд аккаунтаараа нэвтэрнэ үү.");
    verify.disabled = true;
    status.textContent = "Сервертэй нүүрний дүрслэл тулгаж байна...";
    const descriptor = await captureFaceDescriptor();
    const result = await sendFaceDescriptor("/face/verify", descriptor);
    status.textContent = result.matched
      ? "✅ Нүүрний дүрслэл таарлаа. Зай: " + result.distance
      : "❌ Нүүрний дүрслэл таарсангүй. Зай: " + result.distance;
  } catch (error) {
    status.textContent = error.message || "Нүүр шалгахад алдаа гарлаа.";
  } finally {
    if (verify) verify.disabled = false;
  }
};
window.startFaceDemoCamera = async function() {
  const button = $("faceCameraStartBtn");
  const status = $("faceDemoStatus");
  try {
    if (button) button.disabled = true;
    await startFaceDemoCamera();
    await ensureFaceModels();
    if (status) status.textContent = "Камер бэлэн. Өөрийн нүүрийг төвд байрлуул.";
  } catch (error) {
    if (status) status.textContent = error.message || "Камер асаахад алдаа гарлаа.";
  } finally {
    if (button) button.disabled = false;
  }
};

function dashboard() {
  const totalStudents = Object.values(db.students).reduce((n, group) => n + Object.keys(group).length, 0);
  const cards = [["Нийт анги",classList().length],["Нийт сурагч",totalStudents],["Нийт багш",teachers().length],["Ирцийн бүртгэл",allRecords().length]];
  const passkeyPanel = '<div class="panel" style="margin-top:16px;border-left:4px solid #2563eb;">' +
    '<h2>📸 Серверийн нүүр танилтын туршилт</h2>' +
    '<p>Зөвхөн өөрийн нүүрийг бүртгүүл. Камерын зураг сервер рүү илгээгдэхгүй; 128 хэмжээст тоон дүрслэл хадгалагдана. Нэвтрэх эрхийг дангаар олгохгүй, энэ нь нэвтэрсэн аккаунтын demo шалгалт юм.</p>' +
    '<video id="faceDemoVideo" autoplay muted playsinline style="display:block;width:100%;max-width:420px;min-height:200px;max-height:320px;object-fit:cover;background:#111827;border-radius:12px;margin:10px auto;"></video>' +
    '<p id="faceDemoStatus" class="muted" role="status">Камер асаагаагүй байна.</p>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
    '<button id="faceCameraStartBtn" type="button" onclick="startFaceDemoCamera()">📷 Камер асаах</button>' +
    '<button id="faceEnrollBtn" type="button" class="secondary" onclick="enrollCameraFace()">Нүүр бүртгэх</button>' +
    '<button id="faceVerifyBtn" type="button" onclick="verifyCameraFace()">Нүүр тулгах</button>' +
    '<button type="button" class="secondary" onclick="stopFaceDemoCamera()">Камер унтраах</button>' +
    '</div><hr>' +
    '<h3>🔐 Төхөөрөмжийн Passkey</h3>' +
    '<p>Бүртгэсэн Passkey: ' + staffPasskeyCount + '</p>' +
    (hasStaffPasskey
      ? '<p style="color:#15803d;">✅ Passkey бүртгэлтэй байна.</p><button type="button" class="secondary" onclick="removeStaffPasskey()">Passkey салгах</button>'
      : '<button type="button" onclick="setupStaffPasskey()">Passkey бүртгүүлэх</button>') +
    '<p class="muted">Нүүр танилтын demo нь passkey-г орлохгүй.</p>' +
    '</div>';
  return '<div class="grid">' + cards.map(([name,n]) =>
    '<div class="card"><div class="muted">' + name + '</div><h2>' + n + '</h2></div>'
  ).join("") + '</div>' + passkeyPanel;
}
function classesPage() {
  const rows = classList().map(c => {
    const assigned = db.classTeachers.filter(x => x.class_id === c.id).map(x => db.profiles[x.teacher_id]?.name || "Багш").join(", ");
    return '<tr><td>' + esc(c.name) + '</td><td>' + studentsOf(c.id).length + '</td><td>' + esc(assigned || "Томилоогүй") +
      '</td><td><button class="danger smallbtn" onclick="deleteClass(\'' + c.id + '\')">Устгах</button></td></tr>';
  }).join("");
  return '<div class="panel"><h2>Анги удирдах</h2><input id="className" placeholder="Жишээ: 9А анги">' +
    '<button onclick="addClass()">+ Анги нэмэх</button><table><tr><th>Анги</th><th>Сурагч</th><th>Багш</th><th>Үйлдэл</th></tr>' +
    (rows || '<tr><td colspan="4">Анги алга.</td></tr>') + '</table></div>';
}
window.addClass = () => {
  const name = $("className").value.trim();
  if (!name) return alert("Ангийн нэр оруулна уу.");
  run(() => supabase.from("classes").insert({name}), "Анги нэмэгдлээ.");
};
window.deleteClass = id => {
  if (!confirm("Анги, түүний сурагчид болон ирцийг устгах уу?")) return;
  run(() => supabase.from("classes").delete().eq("id",id), "Анги устгагдлаа.");
};
function studentsPage() {
  const rows = classList().flatMap(c => studentsOf(c.id).map(s =>
    '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.code || "-") + '</td><td>' + esc(c.name) +
    '</td><td><button class="danger smallbtn" onclick="deleteStudent(\'' + c.id + '\',\'' + s.id + '\')">Устгах</button></td></tr>'
  )).join("");
  return '<div class="panel"><h2>Сурагч нэмэх</h2><input id="studentName" placeholder="Овог нэр">' +
    '<input id="studentCode" placeholder="Сурагчийн код"><select id="studentClass"><option value="">Анги сонгох</option>' +
    options(classList()) + '</select><button onclick="addStudent()">Сурагч бүртгэх</button><h3>Сурагчдын жагсаалт</h3>' +
    '<table><tr><th>Нэр</th><th>Код</th><th>Анги</th><th>Үйлдэл</th></tr>' +
    (rows || '<tr><td colspan="4">Сурагч алга.</td></tr>') + '</table></div>';
}
window.addStudent = () => {
  const name = $("studentName").value.trim(), class_id = $("studentClass").value;
  const student_code = $("studentCode").value.trim() || null;
  if (!name || !class_id) return alert("Нэр болон ангиа сонгоно уу.");
  run(() => supabase.from("students").insert({full_name:name,class_id,student_code}), "Сурагч бүртгэгдлээ.");
};
window.deleteStudent = (classId,studentId) => {
  if (!confirm("Сурагчийг устгах уу? Ирцийн бичлэгүүд мөн устна.")) return;
  run(() => supabase.from("students").delete().eq("id",studentId).eq("class_id",classId), "Сурагч устгагдлаа.");
};
function teachersPage() {
  const rows = teachers().map(t => {
    const assigned = db.classTeachers.filter(x => x.teacher_id === t.id).map(x => x.class_id);
    return '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.email) + '</td><td><select multiple>' +
      classList().map(c => '<option value="' + c.id + '"' + (assigned.includes(c.id) ? " selected" : "") + '>' + esc(c.name) + '</option>').join("") +
      '</select><button class="smallbtn" onclick="assignTeacher(\'' + t.id + '\',this.previousElementSibling)">Хадгалах</button></td><td><button class="danger smallbtn" onclick="deactivateTeacher(\'' + t.id + '\')">Эрх хаах</button> <button class="danger smallbtn" onclick="deleteTeacher(\'' + t.id + '\')">Бүр мөсөн устгах</button> </td></tr>';
  }).join("");
  return '<div class="panel"><h2>➕ Админаас багш бүртгэх</h2>' +
    '<p class="muted">Админ багшийн email, түр нууц үгийг оруулж бүртгэлийг шууд үүсгэнэ. Баталгаажуулах имэйл илгээхгүй. Анги сонгох нь сонголттой.</p>' +
    '<form onsubmit="event.preventDefault(); createTeacher();">' +
    '<label for="newTeacherName">Багшийн овог нэр</label><input id="newTeacherName" maxlength="80" placeholder="Овог нэр" required>' +
    '<label for="newTeacherEmail">Email</label><input id="newTeacherEmail" type="email" maxlength="254" placeholder="teacher@example.com" required>' +
    '<label for="newTeacherPassword">Түр нууц үг (8-аас доошгүй тэмдэгт)</label><input id="newTeacherPassword" type="password" minlength="8" maxlength="72" autocomplete="new-password" required>' +
    '<label for="newTeacherClasses">Хариуцах анги (олон сонгож болно)</label><select id="newTeacherClasses" multiple size="4">' +
    classList().map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join("") +
    '</select><button id="createTeacherBtn" type="submit">Багшийн бүртгэл үүсгэх</button><p id="createTeacherMsg" role="status"></p></form></div>' +
    '<div class="panel"><h2>Багшийн эрх</h2><p class="muted">“Эрх хаах” нь бүртгэлийг хадгална. “Бүр мөсөн устгах” нь багшийн нэвтрэх бүртгэл, ангийн оноолт болон хэрэглэгчийн логийг устгах боловч өмнөх ирцийн түүх, багшийн нэрийг хадгална.</p>' +
    '<table><tr><th>Нэр</th><th>Email</th><th>Хариуцах анги</th><th>Эрх</th></tr>' +
    (rows || '<tr><td colspan="4">Багш алга.</td></tr>') + '</table></div>';
}
window.createTeacher = async () => {
  if (current?.role !== "admin") return alert("Зөвхөн админ багш бүртгэнэ.");
  const name = $("newTeacherName")?.value.trim() || "";
  const email = $("newTeacherEmail")?.value.trim() || "";
  const password = $("newTeacherPassword")?.value || "";
  const classIds = $("newTeacherClasses") ? selectedIds($("newTeacherClasses")) : [];
  const msg = $("createTeacherMsg"), button = $("createTeacherBtn");
  if (name.length < 2 || !email || password.length < 8) {
    if (msg) msg.textContent = "Нэр, зөв email, 8-аас доошгүй тэмдэгттэй түр нууц үг оруулна уу.";
    return;
  }
  button.disabled = true;
  msg.textContent = "Багшийн бүртгэл үүсгэж байна...";
  try {
    const { data, error } = await invokeAuthenticatedFunction("create-teacher", {
      body: { full_name:name, email, password, class_ids:classIds }
    });
    if (error) {
      let detail = error.message || "Хүсэлт амжилтгүй.";
      try {
        const response = error.context;
        if (response && typeof response.clone === "function") {
          const payload = await response.clone().json();
          detail = payload?.error || payload?.message || detail;
        }
      } catch {}
      throw new Error(detail);
    }
    if (!data?.success) throw new Error(data?.error || "Бүртгэл үүссэн нь баталгаажаагүй.");
    $("newTeacherName").value = "";
    $("newTeacherEmail").value = "";
    $("newTeacherPassword").value = "";
    await loadData();
    flash("Багшийн бүртгэл үүслээ. Нэвтрэх мэдээллийг багшид аюулгүй дамжуулна уу.");
  } catch (error) {
    msg.textContent = "Бүртгэл үүссэнгүй: " + (error.message || "Дахин оролдоно уу.");
  } finally {
    if (button) button.disabled = false;
  }
};
window.assignTeacher = async (teacherId,select) => {
  const ids = selectedIds(select);
  try {
    const del = await supabase.from("class_teachers").delete().eq("teacher_id",teacherId);
    if (del.error) throw del.error;
    if (ids.length) {
      const ins = await supabase.from("class_teachers").insert(ids.map(class_id => ({class_id,teacher_id:teacherId})));
      if (ins.error) throw ins.error;
    }
    await loadData(); flash("Багшийн ангиуд шинэчлэгдлээ.");
  } catch (error) { alert("Алдаа: " + error.message); }
};
window.deactivateTeacher = id => {
  if (!confirm("Энэ багшийн нэвтрэх эрхийг хаах уу?")) return;
  run(async () => {
    const a = await supabase.from("class_teachers").delete().eq("teacher_id",id);
    if (a.error) throw a.error;
    return supabase.from("profiles").update({active:false}).eq("id",id);
  }, "Багшийн эрх хаагдлаа.");
};

window.deleteTeacher = async id => {
  if (current?.role !== "admin") return alert("Зөвхөн админ энэ үйлдлийг хийнэ.");
  const teacher = db.profiles[id];
  if (!teacher || teacher.role !== "teacher") return alert("Багшийн бүртгэл олдсонгүй.");
  if (!confirm("АНХААР: " + (teacher.name || teacher.email) +
    " багшийн бүртгэлийг бүр мөсөн устгах уу? Нэвтрэх эрх, ангийн оноолт, хэрэглэгчийн лог устна. " +
    "Өмнөх ирцийн бүртгэл болон багшийн нэр хадгалагдана. Энэ үйлдлийг буцаах боломжгүй.")) return;
  try {
    const { data, error } = await invokeAuthenticatedFunction("delete-teacher", { body: { user_id: id } });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || "Устгал баталгаажаагүй.");
    await loadData();
    flash("Багшийн бүртгэл устаж, өмнөх ирцийн түүх хадгалагдлаа.");
  } catch (error) {
    alert("Багшийн бүртгэл устсангүй: " + (error.message || "Дахин оролдоно уу."));
  }
};

function requestsPage() {
  const pending = db.requests.filter(x => x.status === "pending");
  const rows = pending.map(r => '<tr><td>' + esc(r.full_name) + '</td><td>' + esc(r.email) + '</td><td>' +
    '<select multiple id="req_' + r.user_id + '">' + options(classList()) + '</select></td><td>' +
    '<button class="smallbtn" onclick="approveRequest(\'' + r.user_id + '\')">Зөвшөөрөх</button> ' +
    '<button class="danger smallbtn" onclick="rejectRequest(\'' + r.user_id + '\')">Татгалзах</button></td></tr>').join("");
  return '<div class="panel"><h2>Бүртгэлийн хүсэлт</h2><table><tr><th>Нэр</th><th>Email</th><th>Анги оноох</th><th>Шийдвэр</th></tr>' +
    (rows || '<tr><td colspan="4">Хүлээгдэж буй хүсэлт алга.</td></tr>') + '</table></div>';
}
window.approveRequest = async userId => {
  const select = $("req_" + userId), classIds = select ? selectedIds(select) : [];
  if (!classIds.length) return alert("Дор хаяж нэг анги сонгоно уу.");
  try {
    const profile = await supabase.from("profiles").update({active:true,role:"teacher"}).eq("id",userId);
    if (profile.error) throw profile.error;
    const assign = await supabase.from("class_teachers").insert(classIds.map(class_id => ({class_id,teacher_id:userId})));
    if (assign.error) throw assign.error;
    const req = await supabase.from("registration_requests").update({status:"approved"}).eq("user_id",userId);
    if (req.error) throw req.error;
    await loadData(); flash("Багшийн бүртгэл зөвшөөрөгдлөө.");
  } catch (error) { alert("Алдаа: " + error.message); }
};
window.rejectRequest = id => {
  if (!confirm("Хүсэлтээс татгалзах уу?")) return;
  run(() => supabase.from("registration_requests").update({status:"rejected"}).eq("user_id",id), "Хүсэлтээс татгалзлаа.");
};
function loginsPage() {
  const rows = db.loginLogs.map(l => {
    const gps = l.latitude != null && l.longitude != null
      ? '<a href="https://maps.google.com/?q=' + Number(l.latitude) + ',' + Number(l.longitude) + '" target="_blank" rel="noopener noreferrer">' +
        Number(l.latitude).toFixed(5) + ', ' + Number(l.longitude).toFixed(5) + '</a> (±' + esc(l.accuracy_m || "?") + 'м)'
      : "Байршил зөвшөөрөөгүй";
    return '<tr><td>' + esc(new Date(l.logged_in_at).toLocaleString("sv-SE")) + '</td><td>' +
      esc(db.profiles[l.user_id]?.name || l.email) + '</td><td>' + esc(l.device || "-") + '</td><td>' + esc(l.ip_address || "-") + '</td><td>' + gps + '</td></tr>';
  }).join("");
  return '<div class="panel"><h2>Нэвтрэлтийн бүртгэл</h2><p class="muted">Нэвтрэх бүрд GPS зөвшөөрөл шаардаж, нэвтрэх үеийн нэг удаагийн GPS тэмдэглэл болон IP хаягийг (серверээс) хадгална. Тасралтгүй байршил цуглуулахгүй.</p>' +
    '<table><tr><th>Цаг</th><th>Хэрэглэгч</th><th>Төхөөрөмж</th><th>IP хаяг</th><th>GPS</th></tr>' +
    (rows || '<tr><td colspan="5">Бүртгэл алга.</td></tr>') + '</table></div>';
}
function aiLogsPage() {
  const rows = db.aiLogs.map(l => '<tr><td>' + esc(new Date(l.created_at).toLocaleString("sv-SE")) +
    '</td><td>' + esc(l.full_name || "-") + '</td><td>' + esc(l.email) + '</td><td>' + esc(l.question) + '</td></tr>').join("");
  return '<div class="panel"><h2>AI асуултын лог</h2><table><tr><th>Цаг</th><th>Нэр</th><th>Email</th><th>Асуулт</th></tr>' +
    (rows || '<tr><td colspan="4">Лог алга.</td></tr>') + '</table></div>';
}
window.changeAttClass = value => { selectedAttClass=value; render(); };
window.changeAttDate = value => { if(value){selectedAttDate=value;render();} };
window.changeAttPeriod = value => { selectedAttPeriod=value; render(); };
function attendancePage() {
  const classes = myClasses();
  if (!classes.length) return '<div class="panel"><h2>Ирц бүртгэх</h2><p>Танд анги оноогоогүй байна. Админтай холбогдоно уу.</p></div>';
  if (!classes.some(c => c.id === selectedAttClass)) selectedAttClass = classes[0].id;
  const cid = selectedAttClass, students = studentsOf(cid);
  const saved = db.attendance[cid]?.[selectedAttDate + "_" + selectedAttPeriod] || {};
  const rows = students.map((s,i) => '<tr><td>' + (i+1) + '</td><td>' + esc(s.name) + '</td><td><select id="st_' + s.id + '">' +
    '<option value="">Сонгох</option>' + STATUSES.map(([v,icon]) =>
      '<option value="' + v + '"' + (saved[s.id]?.status === v ? " selected" : "") + '>' + icon + ' ' + v + '</option>'
    ).join("") + '</select></td></tr>').join("");
  return '<div class="panel"><h2>Ирц бүртгэх</h2><label>Анги</label><select onchange="changeAttClass(this.value)">' + options(classes,cid) +
    '</select><label>Огноо</label><input type="date" value="' + selectedAttDate + '" onchange="changeAttDate(this.value)">' +
    '<label>Хичээлийн цаг</label><select onchange="changeAttPeriod(this.value)">' + periodOptions(selectedAttPeriod) + '</select>' +
    '<table><tr><th>№</th><th>Сурагч</th><th>Ирцийн төлөв</th></tr>' + (rows || '<tr><td colspan="3">Сурагч алга.</td></tr>') +
    '</table><button onclick="saveAttendance(\'' + cid + '\')"' + (!students.length ? " disabled" : "") + '>Ирц хадгалах</button></div>';
}
window.saveAttendance = classId => {
  const payload = studentsOf(classId).map(s => {
    const status = $("st_" + s.id)?.value;
    return status ? {class_id:classId,student_id:s.id,attendance_date:selectedAttDate,period:Number(selectedAttPeriod),status,teacher_id:current.id,teacher_name:current.name || current.email} : null;
  }).filter(Boolean);
  if (!payload.length) return alert("Ирцийн төлөв сонгоно уу.");
  run(() => supabase.from("attendance").upsert(payload,{onConflict:"student_id,attendance_date,period"}), "Ирц хадгалагдлаа.");
};
function recordsPage() {
  const classes = myClasses();
  return '<div class="panel"><h2>' + (current.role === "admin" ? "Бүх ангийн ирцийн тайлан" : "Миний ангиудын ирц") +
    '</h2><label>Огноо</label><input type="date" id="filterDate"><label>Анги</label><select id="filterClass"><option value="">Бүх анги</option>' +
    options(classes) + '</select><label>Хичээлийн цаг</label><select id="filterPeriod"><option value="">Бүх цаг</option>' +
    periodOptions("") + '</select><button onclick="filterRecords()">Шүүх</button><div id="recordTable">' + recordTable(allRecords()) + '</div></div>';
}
function recordTable(records) {
  const rows = [...records].sort((a,b) => b.date.localeCompare(a.date) || a.period-b.period).map(r =>
    '<tr><td>' + esc(r.date) + '</td><td>' + esc(r.period) + '-р цаг</td><td>' + esc(className(r.classId)) +
    '</td><td>' + esc(db.students[r.classId]?.[r.studentId]?.name || "Устсан сурагч") + '</td><td>' +
    esc(r.status) + '</td><td>' + esc(r.teacherName || "-") + '</td></tr>').join("");
  return '<table><tr><th>Огноо</th><th>Цаг</th><th>Анги</th><th>Сурагч</th><th>Ирц</th><th>Багш</th></tr>' +
    (rows || '<tr><td colspan="6">Бүртгэл олдсонгүй.</td></tr>') + '</table>';
}
window.filterRecords = () => {
  const date = $("filterDate").value, classId = $("filterClass").value, period = $("filterPeriod").value;
  $("recordTable").innerHTML = recordTable(allRecords().filter(r =>
    (!date || r.date === date) && (!classId || r.classId === classId) && (!period || String(r.period) === period)
  ));
};

const aiGreeting = '<div style="color:#64748b">Сайн байна уу! Би ирцийн өгөгдөлд тулгуурлан асуултад хариулж, ирц бүртгэх санал гаргана.</div>';
const aiQuestionHtml = q => '<div style="margin-top:8px;text-align:right"><strong>Та:</strong> ' + esc(q) + '</div>';
const aiAnswerHtml = a => '<strong>✨ AI:</strong> ' + esc(a).replace(/\n/g,"<br>");
function renderAiHistory() {
  $("aiChatBox").innerHTML = aiGreeting + aiHistory.map(x => aiQuestionHtml(x.q) + '<div style="margin-top:8px">' + aiAnswerHtml(x.a) + '</div>').join("");
}
function saveAiHistory(q,a) {
  aiHistory = [...aiHistory,{q,a}].slice(-10);
  // AI яриаг браузерт хадгалахгүй: зөвхөн одоогийн нэвтрэлтийн үед санана.
}
window.clearAiHistory = () => {
  if (!current || $("aiSendBtn").disabled) return;
  if (!confirm("AI-тай хийсэн яриаг устгах уу?")) return;
  aiHistory=[]; try { localStorage.removeItem("aiHistory_" + current.id); } catch {} renderAiHistory();
};
function showAiProposal(box,proposal,uid,question) {
  const cls = classList().find(c => c.id === proposal.class_id);
  if (!cls || !myClasses().some(c => c.id === cls.id)) { box.textContent="Санал болгосон анги таны эрхэд байхгүй."; return; }
  const students = studentsOf(cls.id);
  const picked = (proposal.entries || []).filter(x => students.some(s => s.id === x.student_id) &&
    STATUSES.some(([status]) => status === x.status));
  if (!picked.length || picked.length !== (proposal.entries || []).length) { box.textContent="AI-ийн саналын сурагч эсвэл төлөв баталгаажаагүй байна."; return; }
  const lines = picked.map(x => {
    const s = students.find(y => y.id === x.student_id);
    return '<div>' + esc(s.name) + ': <strong>' + esc(x.status) + '</strong></div>';
  }).join("");
  box.innerHTML = '<strong>✨ ' + esc(cls.name) + ' · ' + esc(proposal.date) + ' · ' + esc(proposal.period) + '-р цаг</strong>' +
    lines + '<p class="muted">Энэ бол AI-ийн санал. Багш шалгаж байж хадгална.</p>' +
    '<button type="button" class="smallbtn">Баталгаажуулж хадгалах</button> <button type="button" class="smallbtn secondary">Болих</button>';
  const [save,cancel] = box.querySelectorAll("button");
  cancel.onclick = () => { box.textContent="Саналыг цуцаллаа."; };
  save.onclick = async () => {
    if (current?.id !== uid) return;
    save.disabled=cancel.disabled=true;
    const payload = picked.map(x => ({
      class_id:cls.id, student_id:x.student_id, attendance_date:proposal.date,
      period:Number(proposal.period), status:x.status, teacher_id:current.id, teacher_name:current.name || current.email
    }));
    try {
      const {error} = await supabase.from("attendance").upsert(payload,{onConflict:"student_id,attendance_date,period"});
      if (error) throw error;
      await loadData();
      const message = cls.name + " · " + proposal.date + " · " + proposal.period + "-р цагийн " + payload.length + " ирц хадгалагдлаа.";
      box.textContent = "✅ " + message;
      saveAiHistory(question,message);
    } catch(error) {
      alert("Хадгалж чадсангүй: " + error.message);
      save.disabled=cancel.disabled=false;
    }
  };
}
window.sendAiMessage = async () => {
  const input=$("aiInput"), button=$("aiSendBtn"), box=$("aiChatBox"), question=input.value.trim();
  if (!question || !current) return;
  const uid=current.id;
  box.insertAdjacentHTML("beforeend",aiQuestionHtml(question));
  input.value=""; input.disabled=button.disabled=true;
  const answer=document.createElement("div");
  answer.style.marginTop="8px"; answer.textContent="AI бодож байна...";
  box.appendChild(answer);
  try {
    const {data,error}=await invokeAuthenticatedFunction("attendance-ai",{body:{question,history:aiHistory}});
    if(error) throw error;
    if(current?.id!==uid) return;
    if(data?.type==="proposal" && data.proposal) {
      showAiProposal(answer,data.proposal,uid,question);
    } else {
      const reply=data?.reply || "Хариулт олдсонгүй.";
      answer.innerHTML=aiAnswerHtml(reply);
      saveAiHistory(question,reply);
    }
  } catch(error) {
    let detail = error?.message || "Тодорхойгүй алдаа";
    try {
      const response = error?.context;
      if (response && typeof response.clone === "function") {
        const payload = await response.clone().json();
        detail = payload?.error || payload?.message || detail;
      }
    } catch {}
    answer.textContent = "AI алдаа: " + detail;
    console.error("AI:", error);
  } finally {
    input.disabled=button.disabled=false; input.focus(); box.scrollTop=box.scrollHeight;
  }
};

(function setupVoice() {
  const Speech=window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!Speech) return;
  const input=$("aiInput"), send=$("aiSendBtn"), button=document.createElement("button");
  button.type="button"; button.className="secondary"; button.style.margin="0";
  const idle="🎤 Дуугаар хэлэх"; button.textContent=idle; send.before(button);
  let recognition=null;
  button.onclick=()=>{
    if(recognition){recognition.stop();return;}
    if(input.disabled)return;
    recognition=new Speech(); recognition.lang="mn-MN"; recognition.interimResults=true;
    const before=input.value ? input.value+" " : "";
    recognition.onresult=e=>{input.value=before+[...e.results].map(x=>x[0].transcript).join(" ");};
    recognition.onerror=e=>{if(e.error==="not-allowed")alert("Микрофоны зөвшөөрөл өгнө үү.");};
    recognition.onend=()=>{recognition=null;button.textContent=idle;};
    button.textContent="⏹ Сонсож байна..."; recognition.start();
  };
  send.addEventListener("click",()=>recognition?.abort());
})();

supabase.auth.onAuthStateChange((_event,session) => {
  queueMicrotask(() => loadCurrentUser(session));
});
(async function init() {
  const {data:{session}}=await supabase.auth.getSession();
  await loadCurrentUser(session);
})();
