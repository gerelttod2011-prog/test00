import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import { getDatabase, ref, onValue, update, push, set, remove } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js";
import {
  getAuth, initializeAuth, inMemoryPersistence, setPersistence,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-ai.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app-check.js";

// FIREBASE ТОХИРГОО
const firebaseConfig = {
  apiKey: "AIzaSyAM-B_4NpIXmyjTDCW7j9kYRmafBAbGlKc",
  authDomain: "hongor-8d4c7.firebaseapp.com",
  databaseURL: "https://hongor-8d4c7-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "hongor-8d4c7",
  storageBucket: "hongor-8d4c7.firebasestorage.app",
  messagingSenderId: "441995676489",
  appId: "1:441995676489:web:b548c82e2681e8fcdb6898"
};
// Console > App Check хэсгээс авах reCAPTCHA Enterprise site key (AI-д шаардлагатай)
const RECAPTCHA_SITE_KEY = "6Lewo1EuAAAAAMURc4NYkMhvQJz8c0snKRvSHB9H";

const ADMIN_UID = "AZIkwRvCX5gPjftq4teI6mvHIsV2";

const app = initializeApp(firebaseConfig);
if (RECAPTCHA_SITE_KEY) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),
    isTokenAutoRefreshEnabled: true
  });
}
const auth = getAuth(app);
const rtdb = getDatabase(app);
const helperAuth = initializeAuth(initializeApp(firebaseConfig, "helper"), { persistence: inMemoryPersistence });

// GEMINI AI
const ai = getAI(app, { backend: new GoogleAIBackend() });

const STATUSES = [["Ирсэн", "🟢"], ["Чөлөөтэй", "🔵"], ["Тасалсан", "🔴"], ["Өвчтэй", "🟡"]];
const emptyDb = () => ({ users: {}, classes: {}, students: {}, attendance: {}, aiLogs: {}, loginLogs: {}, requests: {} });

let db = emptyDb();
let current = null;
let activeTab = "";
let selectedAttDate = new Date().toLocaleDateString("en-CA");
let selectedAttPeriod = "1";
let selectedAttClass = "";
let statusMsg = "";
let mainSubs = [];
let classSubs = [];
let pendingLoginError = "";

const $ = x => document.getElementById(x);

// Нэвтрэх талбарыг email болгох
$("loginUser").type = "email";
$("loginUser").placeholder = "Email хаягаа оруулна уу";
const userLabel = document.querySelector('label[for="loginUser"]');
if (userLabel) userLabel.textContent = "Email";

// ТУСЛАХ ФУНКЦ
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

const list = obj => Object.entries(obj || {}).map(([id, v]) => ({ id, ...v }));
const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const classList = () => list(db.classes).sort(byName);
const studentsOf = cid => list(db.students[cid]).sort(byName);
const teachers = () => list(db.users);
const className = cid => db.classes[cid]?.name || "Анги сонгоогүй";
const myClasses = () => classList().filter(c => current?.classIds?.[c.id]);

function allRecords() {
  const out = [];
  Object.entries(db.attendance).forEach(([classId, slots]) => {
    Object.entries(slots || {}).forEach(([slot, records]) => {
      const [date, period] = slot.split("_");
      Object.entries(records).forEach(([studentId, r]) => out.push({ classId, date, period, studentId, ...r }));
    });
  });
  return out;
}

const options = (items, selected) => items.map(c =>
  `<option value="${esc(c.id)}" ${c.id === selected ? "selected" : ""}>${esc(c.name)}</option>`
).join("");

const periodOptions = selected => [1, 2, 3, 4, 5, 6].map(n =>
  `<option value="${n}" ${String(n) === String(selected) ? "selected" : ""}>${n}-р цаг</option>`
).join("");

function flash(msg) {
  statusMsg = msg;
  render();
  setTimeout(() => { statusMsg = ""; $("flashBox")?.remove(); }, 3000);
}

async function run(action, message) {
  try {
    await action();
    flash(message);
  } catch (e) {
    alert("Алдаа гарлаа: " + e.message);
  }
}

// ӨГӨГДӨЛ СОНСОХ
function listen(path, apply, bucket = mainSubs) {
  bucket.push(onValue(ref(rtdb, "school/" + path), snap => {
    apply(snap.val());
    render();
  }, err => console.error(path, err)));
}

function stopListening() {
  [...mainSubs, ...classSubs].forEach(off => off());
  mainSubs = [];
  classSubs = [];
}

function listenAsAdmin() {
  ["users", "classes", "students", "attendance", "aiLogs", "loginLogs", "requests"].forEach(key =>
    listen(key, v => { db[key] = v || {}; })
  );
}

function listenAsTeacher(uid) {
  listen("classes", v => { db.classes = v || {}; });

  mainSubs.push(onValue(ref(rtdb, "school/users/" + uid), snap => {
    if (!snap.exists()) {
      pendingLoginError = "Танд системд нэвтрэх эрх алга. Админтай холбогдоно уу.";
      signOut(auth);
      return;
    }

    current = { ...current, ...snap.val(), classIds: snap.val().classIds || {} };
    $("userInfo").querySelector("span").textContent = `${current.name} · Багш`;

    classSubs.forEach(off => off());
    classSubs = [];
    db.students = {};
    db.attendance = {};

    Object.keys(current.classIds).forEach(cid => {
      listen("students/" + cid, v => { db.students[cid] = v || {}; }, classSubs);
      listen("attendance/" + cid, v => { db.attendance[cid] = v || {}; }, classSubs);
    });

    render();
  }, err => console.error(err)));
}

// НЭВТРЭХ / ГАРАХ
window.login = async function() {
  const btn = document.querySelector("#loginView button");
  btn.disabled = true;
  $("loginError").textContent = "GPS тогтоож байна (5 сек)...";
  let position;
  try {
    position = await getPosition();
  } catch (e) {
    if (e.code === 1) {
      $("loginError").textContent = "Байршлаа зөвшөөрөхгүй бол нэвтрэх боломжгүй.";
      btn.disabled = false;
      return;
    }
    position = null; // олдоогүй: нэвтрүүлээд ард нь үргэлжлүүлэн хайна
  }
  try {
    $("loginError").textContent = "";
    await setPersistence(auth, inMemoryPersistence);
    const { user } = await signInWithEmailAndPassword(auth, $("loginUser").value.trim(), $("loginPass").value);
    startTracking(user, position);
  } catch (e) {
    console.error(e);
    $("loginError").textContent = "Email эсвэл нууц үг буруу байна.";
  }
  btn.disabled = false;
};

window.logout = () => signOut(auth);

// БҮРТГЭЛ ҮҮСГЭХ ХҮСЭЛТ
// emailjs.com дээр бүртгүүлж эдгээрийг бөглөвөл хүсэлт бүр Gmail-д мэдэгдэнэ
const EMAILJS = { service_id: "", template_id: "", user_id: "" };
let registering = false;

window.register = async function() {
  const name = $("regName").value.trim();
  const email = $("regEmail").value.trim();
  const password = $("regPass").value;
  const msg = $("regMsg");
  if (!name || !email || password.length < 6) return (msg.textContent = "Нэр, email, 6-аас дээш тэмдэгттэй нууц үг оруулна уу.");
  $("regBtn").disabled = true;
  msg.textContent = "Илгээж байна...";
  registering = true;
  try {
    await setPersistence(auth, inMemoryPersistence);
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, email, password);
    } catch (e) {
      if (e.code !== "auth/email-already-in-use") throw e;
      cred = await signInWithEmailAndPassword(auth, email, password);
    }
    await set(ref(rtdb, "school/requests/" + cred.user.uid), { name, email, time: Date.now() });
    msg.textContent = "Хүсэлт илгээгдлээ. Админ зөвшөөрсний дараа нэвтэрнэ үү.";
    notifyAdmin(name, email);
  } catch (e) {
    console.error(e);
    msg.textContent = "Хүсэлт илгээж чадсангүй. Мэдээллээ шалгаад дахин оролдоно уу.";
  } finally {
    await signOut(auth);
    registering = false;
    $("regBtn").disabled = false;
  }
};

async function notifyAdmin(name, email) {
  if (!EMAILJS.service_id) return;
  try {
    await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...EMAILJS, template_params: { name, email } })
    });
  } catch (e) {
    console.warn("Email:", e.message);
  }
}

function requestsPage() {
  const rows = list(db.requests).sort((a, b) => b.time - a.time).map(r => `
    <tr>
      <td>${esc(r.name)}</td>
      <td>${esc(r.email)}</td>
      <td><select multiple id="req_${esc(r.id)}">${options(classList())}</select></td>
      <td><button class="smallbtn" onclick="approveRequest('${esc(r.id)}')">Зөвшөөрөх</button>
          <button class="danger smallbtn" onclick="rejectRequest('${esc(r.id)}')">Татгалзах</button></td>
    </tr>`).join("");
  return `<div class="panel"><h2>Бүртгэлийн хүсэлт</h2><table>
    <tr><th>Нэр</th><th>Email</th><th>Анги оноох</th><th>Шийдвэр</th></tr>
    ${rows || "<tr><td colspan='4'>Хүсэлт алга.</td></tr>"}
  </table></div>`;
}

window.approveRequest = function(uid) {
  const r = db.requests[uid];
  const classIds = selectedIds($("req_" + uid));
  if (!r || !Object.keys(classIds).length) return alert("Дор хаяж нэг анги сонгоно уу.");
  run(() => update(ref(rtdb, "school"), {
    [`users/${uid}`]: { name: r.name, email: r.email, classIds },
    [`requests/${uid}`]: null
  }), "Багш зөвшөөрөгдлөө.");
};

window.rejectRequest = function(uid) {
  if (!confirm("Хүсэлтээс татгалзах уу?")) return;
  run(() => remove(ref(rtdb, "school/requests/" + uid)), "Татгалзлаа.");
};

// БАЙРШИЛ БА ТӨХӨӨРӨМЖ
// Нэвтрэх үед GPS-ийг ~5 секунд тогтворжуулж, хамгийн нарийн (accuracy хамгийн бага) байршлыг авна
function getPosition() {
  return new Promise((resolve, reject) => {
    let best = null, done = false, watchId = null;
    const finish = err => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(watchId);
      clearTimeout(settleTimer);
      clearTimeout(maxTimer);
      if (err) reject(err);
      else if (best) resolve(best);
      else reject({ code: 2 });
    };
    watchId = navigator.geolocation.watchPosition(
      p => { if (!best || p.coords.accuracy < best.coords.accuracy) best = p; },
      e => { if (e.code === 1) finish(e); }, // зөвшөөрөөгүй
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
    const settleTimer = setTimeout(() => { if (best) finish(); }, 5000); // 5 сек тогтворжуулна
    const maxTimer = setTimeout(() => finish(), 15000);                   // хамгийн ихдээ 15 сек
  });
}

async function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad"
    : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac/.test(ua) ? "Mac" : "Бусад";
  const browser = /Edg/.test(ua) ? "Edge" : /OPR/.test(ua) ? "Opera"
    : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome"
    : /Safari/.test(ua) ? "Safari" : "Бусад";
  let model = "";
  try {
    model = (await navigator.userAgentData?.getHighEntropyValues(["model"]))?.model || "";
  } catch (e) {}
  return [os, model, browser].filter(Boolean).join(" · ");
}

// Нэг хэрэглэгч + нэг төхөөрөмж = нэг мөр. Сайт нээлттэй үед байршлыг шинэчилнэ.
let trackId = null;

function stopTracking() {
  if (trackId !== null) navigator.geolocation.clearWatch(trackId);
  trackId = null;
}

function deviceId() {
  let id = "";
  try {
    id = localStorage.getItem("deviceId") || "";
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("deviceId", id);
    }
  } catch (e) {}
  return id || "unknown";
}

// IP хаяг: нэг сервис бүтэлгүйтвэл дараагийнхыг оролдоно
async function getIp() {
  const services = [
    ["https://api.ipify.org?format=json", j => j.ip],
    ["https://api64.ipify.org?format=json", j => j.ip],
    ["https://ipwho.is/", j => j.ip],
    ["https://api.my-ip.io/v2/ip.json", j => j.ip],
    ["https://ipapi.co/json/", j => j.ip]
  ];
  for (const [url, pick] of services) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      const ip = pick(await res.json());
      if (ip) return ip;
    } catch (e) {
      console.warn("IP:", url, e.message);
    }
  }
  return "";
}

async function startTracking(user, firstPosition) {
  stopTracking();
  const device = await deviceName();
  const path = ref(rtdb, `school/loginLogs/${user.uid}_${deviceId()}`);
  const loginTime = Date.now();
  let ip = await getIp();
  let lastSaved = 0, lastAccuracy = Infinity, lastPlace = null, address = {};

  const save = async ({ coords }) => {
    if (auth.currentUser?.uid !== user.uid) return;
    const age = Date.now() - lastSaved;
    // Зөвхөн илүү нарийн болсон үед (20%+ сайжирсан) шууд хадгална
    const improved = coords.accuracy < lastAccuracy * 0.8;
    // Бусад үед 30 секунд тутам, гэхдээ нарийвчлал нь муудаагүй бол л хадгална
    const refresh = age >= 30000 && coords.accuracy <= Math.max(lastAccuracy * 1.5, 50);
    if (!improved && !refresh) return;
    // Нарийн байршлыг бүдүүн утгаар (100м+) хэзээ ч дарахгүй
    if (coords.accuracy > 100 && coords.accuracy > lastAccuracy) return;
    lastSaved = Date.now();
    lastAccuracy = coords.accuracy;
    const { latitude: lat, longitude: lon, accuracy } = coords;
    // Мэдэгдэхүйц (≈50м) шилжсэн үед л хаягийг дахин асууна
    if (!lastPlace || Math.abs(lat - lastPlace.lat) > 0.0005 || Math.abs(lon - lastPlace.lon) > 0.0007) {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=mn&lat=${lat}&lon=${lon}`);
        const a = (await res.json()).address || {};
        address = {
          city: a.city || a.state || "",
          district: a.city_district || a.county || a.district || "",
          khoroo: a.quarter || a.suburb || a.neighbourhood || ""
        };
        lastPlace = { lat, lon };
      } catch (e) {
        console.warn("Хаяг:", e.message);
      }
    }
    if (!ip) ip = await getIp();
    if (auth.currentUser?.uid !== user.uid) return;
    try {
      await set(path, {
        uid: user.uid, email: user.email, device, ip, loginTime, time: Date.now(),
        lat, lon, accuracy: Math.round(accuracy), ...address
      });
    } catch (e) {
      console.error(e);
    }
  };

  if (firstPosition) {
    await save(firstPosition);
  } else {
    try {
      await set(path, { uid: user.uid, email: user.email, device, ip, loginTime, time: Date.now() });
    } catch (e) {
      console.error(e);
    }
  }
  lastSaved = 0; // эхний нарийвчилсан байршлыг шууд хадгална
  if (auth.currentUser?.uid !== user.uid) return;
  stopTracking();
  trackId = navigator.geolocation.watchPosition(save, e => console.warn("Байршил:", e.message),
    { enableHighAccuracy: true, maximumAge: 0 });
}

onAuthStateChanged(auth, user => {
  if (registering) return;
  stopListening();
  db = emptyDb();
  current = null;
  activeTab = "";
  selectedAttClass = "";
  statusMsg = "";

  document.querySelector("#loginView form")?.reset();
  $("tabs").innerHTML = "";
  $("content").innerHTML = "";
  $("appView").classList.toggle("hidden", !user);
  $("loginView").classList.toggle("hidden", !!user);
  document.querySelector(".information")?.classList.toggle("hidden", !!user);
  if ($("dbStatus")) $("dbStatus").textContent = "Админ эсвэл бүртгэлтэй багшийн эрхээр нэвтэрнэ.";

  if (!user) {
    stopTracking();
    $("userInfo").textContent = "";
    $("loginError").textContent = pendingLoginError;
    pendingLoginError = "";
    return;
  }

  const isAdmin = user.uid === ADMIN_UID;
  current = { uid: user.uid, role: isAdmin ? "admin" : "teacher", name: isAdmin ? "Администратор" : "", classIds: {} };

  $("userInfo").innerHTML =
    `<span>${isAdmin ? "Администратор · Админ" : "Багш"}</span>
     <small class="muted">📍 Байршил шинэчлэгдэж байна · v3</small>
     <button class="smallbtn secondary" onclick="logout()">Гарах</button>`;

  loadAiHistory(user.uid);
  buildTabs();
  if (isAdmin) listenAsAdmin();
  else listenAsTeacher(user.uid);
});

// ЦЭС
const TABS = {
  admin: [["dashboard", "Хянах самбар"], ["classes", "Анги"], ["students", "Сурагч"], ["teachers", "Багш"], ["records", "Ирцийн тайлан"], ["logins", "Нэвтрэлт"], ["requests", "Хүсэлт"], ["ailogs", "AI лог"]],
  teacher: [["attendance", "Ирц бүртгэх"], ["myrecords", "Миний ангиудын ирц"]]
};

function buildTabs() {
  $("tabs").innerHTML = TABS[current.role].map(([key, name]) =>
    `<button class="secondary" onclick="showTab('${key}')">${name}</button>`
  ).join("");
  showTab(TABS[current.role][0][0]);
}

window.showTab = function(tab) {
  if (!current || !TABS[current.role].some(t => t[0] === tab)) return;
  activeTab = tab;
  render();
};

function render() {
  if (!current || !activeTab) return;
  const pages = {
    dashboard, classes: classesPage, students: studentsPage, teachers: teachersPage,
    records: recordsPage, myrecords: recordsPage, attendance: attendancePage,
    ailogs: aiLogsPage, logins: loginsPage, requests: requestsPage
  };
  const banner = statusMsg ? `<div id="flashBox" class="toast">✅ ${esc(statusMsg)}</div>` : "";
  $("content").innerHTML = banner + pages[activeTab]();
}

// ХЯНАХ САМБАР
function dashboard() {
  const totalStudents = Object.keys(db.students).reduce((n, cid) => n + studentsOf(cid).length, 0);
  const cards = [["Нийт анги", classList().length], ["Нийт сурагч", totalStudents], ["Нийт багш", teachers().length], ["Ирцийн бүртгэл", allRecords().length]];
  return `<div class="grid">${cards.map(([name, n]) =>
    `<div class="card"><div class="muted">${name}</div><h2>${n}</h2></div>`).join("")}</div>`;
}

// АНГИ
function classesPage() {
  const rows = classList().map(c => `
    <tr>
      <td>${esc(c.name)}</td>
      <td>${studentsOf(c.id).length}</td>
      <td>${esc(teachers().filter(t => t.classIds?.[c.id]).map(t => t.name).join(", ") || "Томилоогүй")}</td>
      <td><button class="danger smallbtn" onclick="deleteClass('${c.id}')">Устгах</button></td>
    </tr>`).join("");
  return `<div class="panel">
    <h2>Анги удирдах</h2>
    <input id="className" placeholder="Жишээ: 9А анги">
    <button onclick="addClass()">+ Анги нэмэх</button>
    <table>
      <tr><th>Анги</th><th>Сурагч</th><th>Багш</th><th>Үйлдэл</th></tr>
      ${rows || "<tr><td colspan='4'>Анги алга.</td></tr>"}
    </table>
  </div>`;
}

window.addClass = function() {
  const name = $("className").value.trim();
  if (!name) return alert("Ангийн нэр оруулна уу.");
  if (classList().some(c => c.name.toLowerCase() === name.toLowerCase())) return alert("Ийм анги бүртгэлтэй байна.");
  run(() => set(push(ref(rtdb, "school/classes")), { name }), "Анги нэмэгдлээ.");
};

window.deleteClass = function(cid) {
  if (!confirm("Анги, түүний сурагчид болон ирцийг устгах уу?")) return;
  const changes = { [`classes/${cid}`]: null, [`students/${cid}`]: null, [`attendance/${cid}`]: null };
  teachers().forEach(t => { changes[`users/${t.id}/classIds/${cid}`] = null; });
  run(() => update(ref(rtdb, "school"), changes), "Анги устгагдлаа.");
};

// СУРАГЧ
function studentsPage() {
  const rows = classList().flatMap(c => studentsOf(c.id).map(s => `
    <tr>
      <td>${esc(s.name)}</td>
      <td>${esc(s.code || "-")}</td>
      <td>${esc(c.name)}</td>
      <td><button class="danger smallbtn" onclick="deleteStudent('${c.id}','${s.id}')">Устгах</button></td>
    </tr>`)).join("");
  return `<div class="panel">
    <h2>Сурагч нэмэх</h2>
    <input id="studentName" placeholder="Овог нэр">
    <input id="studentCode" placeholder="Сурагчийн код">
    <select id="studentClass"><option value="">Анги сонгох</option>${options(classList())}</select>
    <button onclick="addStudent()">Сурагч бүртгэх</button>
    <h3>Сурагчдын жагсаалт</h3>
    <table>
      <tr><th>Нэр</th><th>Код</th><th>Анги</th><th>Үйлдэл</th></tr>
      ${rows || "<tr><td colspan='4'>Сурагч алга.</td></tr>"}
    </table>
  </div>`;
}

window.addStudent = function() {
  const name = $("studentName").value.trim();
  const code = $("studentCode").value.trim();
  const cid = $("studentClass").value;
  if (!name || !cid) return alert("Нэр болон ангиа сонгоно уу.");
  run(() => set(push(ref(rtdb, "school/students/" + cid)), { name, code }), "Сурагч бүртгэгдлээ.");
};

window.deleteStudent = function(cid, sid) {
  if (!confirm("Сурагчийг устгах уу?")) return;
  const changes = { [`students/${cid}/${sid}`]: null };
  Object.keys(db.attendance[cid] || {}).forEach(slot => { changes[`attendance/${cid}/${slot}/${sid}`] = null; });
  run(() => update(ref(rtdb, "school"), changes), "Сурагч устгагдлаа.");
};

// БАГШ
function teachersPage() {
  const rows = teachers().map(t => `
    <tr>
      <td>${esc(t.name)}</td>
      <td>${esc(t.email)}</td>
      <td><select multiple onchange="assignTeacher('${t.id}', this)">
        ${classList().map(c => `<option value="${c.id}" ${t.classIds?.[c.id] ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
      </select></td>
      <td><button class="danger smallbtn" onclick="deleteTeacher('${t.id}')">Устгах</button></td>
    </tr>`).join("");
  return `<div class="panel">
    <h2>Багш бүртгэх</h2>
    <input id="teacherName" placeholder="Нэр">
    <input id="teacherEmail" type="email" placeholder="Email">
    <input id="teacherPass" type="password" placeholder="Нууц үг (6+)">
    <label for="teacherClasses">Хариуцах ангиуд</label>
    <select id="teacherClasses" multiple>${options(classList())}</select>
    <button onclick="addTeacher()">Багш бүртгэх</button>
    <h3>Бүртгэлтэй багш нар</h3>
    <table>
      <tr><th>Нэр</th><th>Email</th><th>Хариуцах анги</th><th>Үйлдэл</th></tr>
      ${rows || "<tr><td colspan='4'>Багш алга.</td></tr>"}
    </table>
  </div>`;
}

const selectedIds = select => Object.fromEntries([...select.selectedOptions].map(o => [o.value, true]));

window.addTeacher = function() {
  const name = $("teacherName").value.trim();
  const email = $("teacherEmail").value.trim();
  const password = $("teacherPass").value;
  const classIds = selectedIds($("teacherClasses"));
  if (!name || !email || password.length < 6 || !Object.keys(classIds).length) {
    return alert("Нэр, email, 6-аас дээш тэмдэгттэй нууц үг, дор хаяж нэг анги оруулна уу.");
  }
  run(async () => {
    const { user } = await createUserWithEmailAndPassword(helperAuth, email, password);
    await set(ref(rtdb, "school/users/" + user.uid), { name, email, classIds });
    await signOut(helperAuth);
  }, "Багш бүртгэгдлээ.");
};

window.assignTeacher = function(uid, select) {
  run(() => set(ref(rtdb, `school/users/${uid}/classIds`), selectedIds(select)), "Багшийн ангиуд шинэчлэгдлээ.");
};

window.deleteTeacher = function(uid) {
  if (!confirm("Багшийн эрхийг устгах уу?")) return;
  run(() => remove(ref(rtdb, "school/users/" + uid)), "Багшийн эрх устгагдлаа.");
};

// НЭВТРЭЛТИЙН БҮРТГЭЛ (зөвхөн админ харна)
function loginsPage() {
  const rows = list(db.loginLogs).sort((a, b) => b.time - a.time).map(l => `
    <tr>
      <td>${esc(new Date(l.time).toLocaleString("sv-SE"))}</td>
      <td>${esc(db.users[l.uid]?.name || l.email)}</td>
      <td>${esc(l.device || "-")}</td>
      <td>${esc(l.ip || "-")}</td>
      <td>${esc(l.city || "-")}</td>
      <td>${esc(l.district || "-")}</td>
      <td>${esc(l.khoroo || "-")}</td>
      <td>${l.lat ? `<a href="https://maps.google.com/?q=${Number(l.lat)},${Number(l.lon)}" target="_blank">${Number(l.lat).toFixed(5)}, ${Number(l.lon).toFixed(5)}</a> (±${Number(l.accuracy)}м)` : "Байршил олдоогүй, хайж байна"}</td>
    </tr>`).join("");
  return `<div class="panel"><h2>Нэвтрэлтийн бүртгэл</h2><table>
    <tr><th>Сүүлд шинэчилсэн</th><th>Хэрэглэгч</th><th>Төхөөрөмж</th><th>IP хаяг</th><th>Аймаг/хот</th><th>Дүүрэг</th><th>Хороо</th><th>GPS</th></tr>
    ${rows || "<tr><td colspan='8'>Бүртгэл алга.</td></tr>"}
  </table><small>Хаягийн мэдээлэл © OpenStreetMap</small></div>`;
}

// AI ЛОГ: хориотой асуулт (зөвхөн админ харна)
function aiLogsPage() {
  const rows = list(db.aiLogs).sort((a, b) => b.time - a.time).map(l => `
    <tr>
      <td>${esc(new Date(l.time).toLocaleString("sv-SE"))}</td>
      <td>${esc(l.name || "-")}</td>
      <td>${esc(l.email)}</td>
      <td>${esc(l.text)}</td>
    </tr>`).join("");
  return `<div class="panel">
    <h2>AI-д бичсэн хориотой асуултууд</h2>
    <table>
      <tr><th>Цаг</th><th>Нэр</th><th>Email</th><th>Бичсэн зүйл</th></tr>
      ${rows || "<tr><td colspan='4'>Бүртгэл алга.</td></tr>"}
    </table>
  </div>`;
}

// ИРЦ
window.changeAttClass = v => { selectedAttClass = v; render(); };
window.changeAttDate = v => { if (v) { selectedAttDate = v; render(); } };
window.changeAttPeriod = v => { selectedAttPeriod = v; render(); };

function attendancePage() {
  const classes = myClasses();
  if (!classes.length) {
    return `<div class="panel"><h2>Ирц бүртгэх</h2><p>Танд анги оноогоогүй байна. Админтай холбогдоно уу.</p></div>`;
  }
  if (!classes.some(c => c.id === selectedAttClass)) selectedAttClass = classes[0].id;
  const cid = selectedAttClass;
  const students = studentsOf(cid);
  const saved = db.attendance[cid]?.[`${selectedAttDate}_${selectedAttPeriod}`] || {};
  const rows = students.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(s.name)}</td>
      <td><select id="st_${s.id}">
        <option value="">Сонгох</option>
        ${STATUSES.map(([v, icon]) => `<option value="${v}" ${saved[s.id]?.status === v ? "selected" : ""}>${icon} ${v}</option>`).join("")}
      </select></td>
    </tr>`).join("");
  return `<div class="panel">
    <h2>Ирц бүртгэх</h2>
    <label>Анги сонгох</label>
    <select onchange="changeAttClass(this.value)">${options(classes, cid)}</select>
    <label>Огноо сонгох</label>
    <input type="date" value="${selectedAttDate}" onchange="changeAttDate(this.value)">
    <label>Хичээлийн цаг</label>
    <select onchange="changeAttPeriod(this.value)">${periodOptions(selectedAttPeriod)}</select>
    <table>
      <tr><th>№</th><th>Сурагч</th><th>Ирцийн төлөв</th></tr>
      ${rows || "<tr><td colspan='3'>Сурагч бүртгээгүй байна.</td></tr>"}
    </table>
    <button onclick="saveAttendance('${cid}')" ${students.length ? "" : "disabled"}>Ирц хадгалах</button>
  </div>`;
}

window.saveAttendance = function(cid) {
  const date = selectedAttDate;
  const period = selectedAttPeriod;
  const changes = {};
  studentsOf(cid).forEach(s => {
    const status = $("st_" + s.id)?.value;
    if (status) changes[s.id] = { status, teacherId: current.uid, teacherName: current.name };
  });
  if (!Object.keys(changes).length) return alert("Ирцийн төлөв сонгоно уу.");
  run(() => update(ref(rtdb, `school/attendance/${cid}/${date}_${period}`), changes),
    `${date} өдрийн ${period}-р цагийн ирц хадгалагдлаа.`);
};

// ТАЙЛАН
function recordsPage() {
  const classes = current.role === "admin" ? classList() : myClasses();
  return `<div class="panel">
    <h2>${current.role === "admin" ? "Бүх ангийн ирцийн тайлан" : "Миний ангиудын ирц"}</h2>
    <label>Огноо</label><input type="date" id="filterDate">
    <label>Анги</label><select id="filterClass"><option value="">Бүх анги</option>${options(classes)}</select>
    <label>Хичээлийн цаг</label><select id="filterPeriod"><option value="">Бүх цаг</option>${periodOptions("")}</select>
    <button onclick="filterRecords()">Шүүх</button>
    <div id="recordTable">${recordTable(allRecords())}</div>
  </div>`;
}

function recordTable(records) {
  const rows = records.sort((a, b) => b.date.localeCompare(a.date) || a.period - b.period).map(a => `
    <tr>
      <td>${esc(a.date)}</td>
      <td>${esc(a.period)}-р цаг</td>
      <td>${esc(className(a.classId))}</td>
      <td>${esc(db.students[a.classId]?.[a.studentId]?.name || "Устсан сурагч")}</td>
      <td>${esc(a.status)}</td>
      <td>${esc(a.teacherName || "-")}</td>
    </tr>`).join("");
  return `<table>
    <tr><th>Огноо</th><th>Цаг</th><th>Анги</th><th>Сурагч</th><th>Ирц</th><th>Багш</th></tr>
    ${rows || "<tr><td colspan='6'>Бүртгэл олдсонгүй.</td></tr>"}
  </table>`;
}

window.filterRecords = function() {
  const date = $("filterDate").value;
  const cid = $("filterClass").value;
  const period = $("filterPeriod").value;
  $("recordTable").innerHTML = recordTable(allRecords().filter(a =>
    (!date || a.date === date) && (!cid || a.classId === cid) && (!period || a.period === period)
  ));
};

// AI ТУСЛАХ (ШИНЭЧИЛСЭН)
// ---------- Санах ой: тухайн өдрийн сүүлийн 10 асуулт, хариулт ----------
let aiHistory = [];
const aiGreeting = $("aiChatBox").innerHTML;
const aiKey = uid => "aiHistory_" + uid;
const aiToday = () => new Date().toLocaleDateString("en-CA");

const aiQuestionHtml = q => `<div style="margin-top:8px;text-align:right"><strong>Та:</strong> ${esc(q)}</div>`;
const aiAnswerHtml = a => `<strong>✨ AI:</strong> ${esc(a).replace(/\n/g, "<br>")}`;

function loadAiHistory(uid) {
  aiHistory = [];
  try {
    const saved = JSON.parse(localStorage.getItem(aiKey(uid)));
    if (saved?.date === aiToday()) aiHistory = saved.items;
  } catch (e) {
    console.error(e);
  }
  $("aiChatBox").innerHTML = aiGreeting + aiHistory.map(h =>
    aiQuestionHtml(h.q) + `<div style="margin-top:8px">${aiAnswerHtml(h.a)}</div>`
  ).join("");
}

function saveAiHistory(uid, q, a) {
  aiHistory = [...aiHistory, { q, a }].slice(-10);
  try {
    localStorage.setItem(aiKey(uid), JSON.stringify({ date: aiToday(), items: aiHistory }));
  } catch (e) {
    console.error(e);
  }
}

window.clearAiHistory = function() {
  if (!current || $("aiSendBtn").disabled) return;
  if (!confirm("AI-тай хийсэн яриаг устгах уу?")) return;
  try {
    localStorage.removeItem(aiKey(current.uid));
  } catch (e) {
    console.error(e);
  }
  aiHistory = [];
  $("aiChatBox").innerHTML = aiGreeting;
};

// ---------- Хориотой асуултын лог ----------
const AI_BLOCKED_WORDS = /\b(code|script|javascript|html|css|hack|password)\b|эх код|код өг|кодыг өг|нууц үг|хакер/i;

async function logBlocked(question) {
  try {
    await set(push(ref(rtdb, "school/aiLogs")), {
      uid: current.uid,
      email: auth.currentUser.email,
      name: current.name || "-",
      text: question.slice(0, 500),
      time: Date.now()
    });
  } catch (e) {
    console.error("AI log:", e);
  }
}

// ---------- Gemini: заавал JSON хэлбэрээр хариулуулах (structured output) ----------
const AI_STATUS_LIST = STATUSES.map(([v]) => v);

const aiSchema = Schema.object({
  properties: {
    type: Schema.enumString({ enum: ["reply", "action", "blocked"] }),
    reply: Schema.string(),
    action: Schema.object({
      properties: {
        class: Schema.string(),
        date: Schema.string(),
        period: Schema.integer(),
        entries: Schema.array({
          items: Schema.object({
            properties: {
              student: Schema.string(),
              status: Schema.enumString({ enum: AI_STATUS_LIST })
            }
          })
        }),
        rest: Schema.enumString({ enum: AI_STATUS_LIST })
      },
      optionalProperties: ["rest"]
    })
  },
  optionalProperties: ["reply", "action"]
});

const AI_BASE_RULES = `Чи бол "Сурагчдын ирцийн систем"-ийн ухаалаг туслах. Үргэлж Кирилл монгол хэлээр, товч, тодорхой хариулна.

ХЭЛ: Хэрэглэгч монгол хэлээр латин үсгээр бичиж болно (жишээ: "Ajv-25 buh odriin irts" = "АЖВ-25 бүх өдрийн ирц", "tasalsan" = "тасалсан", "ugui" = "үгүй"). Ийм бичлэгийг чөлөөтэй ойлго. Ангийн нэр, сурагчийн нэрийг латин, кирилл аль нь ч байсан roster-ийн нэртэй тааруул.

ЗАН ЧАНАР:
- Сайн уу гэж мэндлэх шаардлагагүй. Яриа үргэлжилж байгаа бол мэндлэхгүй, шууд хариул.
- Асуултын утгыг эхлээд зөв ол. "ирц", "ирцийг үзүүл", "бүх өдрийн ирц", "хэн тасалсан", "хувь" гэх мэт нь ХАРАХ/ТАЙЛАН асуулт. Энэ үед type="reply" болгож, өгөгдсөн data-аас шууд хариул. Ингэхдээ бүртгэх гэж бүү ойлго, "ямар төлөвөөр бүртгэх вэ" гэж бүү асуу.
- Ирц БҮРТГЭХ хүсэлт гэдэг нь хэрэглэгч тодорхой төлөв хэлсэн үед (жишээ: "Болд тасалсан", "бүгдийг ирсэн болго", "Дорж өвчтэй") л болно.
- Нэг л зүйл тодорхойгүй бол ганцхан богино асуулт асуу. Таах боломжтой зүйлийг (өнөөдөр, сүүлийн цаг, нэг л анги байгаа г.м) асуулгүй өөрөө шийд.
- Багшид нэг л анги байвал ангийг нь асуухгүй.

ӨГӨГДӨЛ:
- roster: анги бүрийн сурагчид.
- stats: сурагч болон ангийн нийт ирцийн хувь, төлөв бүрийн тоо, сүүлийн 7 хоногийн тасалалт.
- daily: анги бүрийн өдөр, цаг бүрийн төлөвийн тоо, тасалсан болон өвчтэй сурагчдын нэр (сүүлийн 30 өдөр).
- Тоо, нэрийг зөвхөн энэ өгөгдлөөс ав. Өгөгдөлд байхгүй бол "бүртгэл олдсонгүй" гэж хэл, бүү зохио.
- "Бүх өдрийн ирц" гэвэл daily-аас өдөр бүрээр нь жагсааж, төгсгөлд нь нийт ирцийн хувийг хэл. Жагсаалтыг мөр мөрөөр, \n-ээр тусгаарла.

БҮРТГЭХ САНАЛ: Чи зөвхөн санал бэлддэг. "Хадгалах" товчийг хэрэглэгч дарж байж хадгалагдах тул хэзээ ч "хадгаллаа" гэж хэлэхгүй. Өгөгдлийг устгах, нэмэх боломжгүй.

ХАРИУЛТЫН ХЭЛБЭР (JSON):
- Ердийн хариулт: type="reply", reply="текст".
- Бүртгэх санал: type="action", action={class, date (YYYY-MM-DD), period (1-6), entries:[{student, status}], rest}.
  status нь зөвхөн: Ирсэн, Чөлөөтэй, Тасалсан, Өвчтэй.
  class, student-ийг roster-т байгаагаар нь яг бич.
  Огноо хэлээгүй бол today. Цаг хэлээгүй бол period=1 гэж таамаглахгүй, цагийг асуу.
  "Бусад нь ..." эсвэл "бүгд ..." гэвэл тэр төлөвийг rest-д бич, үгүй бол rest-ийг оруулахгүй.`;

const AI_TEACHER_RULES = `Хэрэглэгч багш. Зөвхөн өгөгдсөн мэдээлэлд үндэслэн ирцийн асуултад хариулна. Системийн код чамд байхгүй. Код, нууц үг, хакердах, системийн дотоод бүтцийн талаар асуувал type="blocked" гэж хариул. Ирцээс өөр сэдвээр асуувал type="reply" гээд чадахгүй гэдгээ товч хэл.`;

const AI_ADMIN_RULES = `Хэрэглэгч админ. Ямар ч сэдвээр асууж болно: ерөнхий мэдлэг, зөвлөгөө, текст бичих, код гэх мэт. Ирцийн асуултад өгөгдсөн мэдээлэлд үндэслэн хариул. Эцэг эхэд илгээх мэдэгдлийн ноорог гуйвал эелдэг, товч бичиж өг.`;

const aiModels = {};
function aiModelFor(isAdmin) {
  const key = isAdmin ? "admin" : "teacher";
  if (!aiModels[key]) {
    aiModels[key] = getGenerativeModel(ai, {
      model: "gemini-3.5-flash-lite",
      systemInstruction: AI_BASE_RULES + "\n" + (isAdmin ? AI_ADMIN_RULES : AI_TEACHER_RULES),
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: aiSchema,
        temperature: 0.2
      }
    });
  }
  return aiModels[key];
}

// ---------- Урьдчилан тооцсон статистик ----------
const aiClasses = () => current.role === "admin" ? classList() : myClasses();

function buildStats() {
  const classIds = new Set(aiClasses().map(c => c.id));
  const weekAgo = new Date(Date.now() - 7 * 86400000).toLocaleDateString("en-CA");
  const perStudent = {};

  allRecords().filter(r => classIds.has(r.classId)).forEach(r => {
    const key = r.classId + "|" + r.studentId;
    const s = perStudent[key] ||= {
      class: className(r.classId),
      student: db.students[r.classId]?.[r.studentId]?.name || "Устсан сурагч",
      total: 0, "Ирсэн": 0, "Чөлөөтэй": 0, "Тасалсан": 0, "Өвчтэй": 0, absentLast7Days: 0
    };
    s.total++;
    if (s[r.status] !== undefined) s[r.status]++;
    if (r.status === "Тасалсан" && r.date >= weekAgo) s.absentLast7Days++;
  });

  const students = Object.values(perStudent).map(s => ({
    ...s,
    attendancePercent: s.total ? Math.round(s["Ирсэн"] / s.total * 100) : null
  }));

  const byClass = {};
  students.forEach(s => {
    const c = byClass[s.class] ||= { total: 0, present: 0 };
    c.total += s.total;
    c.present += s["Ирсэн"];
  });
  const classStats = Object.entries(byClass).map(([name, c]) => ({
    class: name,
    attendancePercent: c.total ? Math.round(c.present / c.total * 100) : null
  }));

  return { students, classStats };
}

// Анги, өдөр, цаг тус бүрийн товч дүн (сүүлийн 30 өдөр)
function buildDaily() {
  const since = new Date(Date.now() - 30 * 86400000).toLocaleDateString("en-CA");
  const slots = {};
  allRecords().filter(r => r.date >= since && aiClasses().some(c => c.id === r.classId)).forEach(r => {
    const key = `${r.classId}|${r.date}|${r.period}`;
    const s = slots[key] ||= {
      class: className(r.classId), date: r.date, period: Number(r.period),
      "Ирсэн": 0, "Чөлөөтэй": 0, "Тасалсан": 0, "Өвчтэй": 0, absent: [], sick: []
    };
    if (s[r.status] !== undefined) s[r.status]++;
    const name = db.students[r.classId]?.[r.studentId]?.name || "Устсан сурагч";
    if (r.status === "Тасалсан") s.absent.push(name);
    if (r.status === "Өвчтэй") s.sick.push(name);
  });
  return Object.values(slots)
    .sort((a, b) => b.date.localeCompare(a.date) || a.period - b.period)
    .slice(0, 150);
}

function buildSummary() {
  return {
    today: aiToday(),
    userRole: current.role,
    roster: aiClasses().map(c => ({ class: c.name, students: studentsOf(c.id).map(x => x.name) })),
    stats: buildStats(),
    daily: buildDaily(),
    recentRecords: allRecords()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 50)
      .map(r => ({
        date: r.date,
        period: r.period,
        class: className(r.classId),
        student: db.students[r.classId]?.[r.studentId]?.name || "Тодорхойгүй",
        status: r.status
      }))
  };
}

// ---------- AI-ААР ИРЦ БҮРТГЭХ: AI санал болгоно, хэрэглэгч баталгаажуулж байж хадгална ----------
// Латин, кирилл аль ч хэлбэрээр бичсэн нэрийг тааруулах (Ajv-25 = АЖВ-25)
const CYR_TO_LAT = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "u", ө: "u", п: "p", р: "r", с: "s", т: "t", у: "u",
  ү: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e",
  ю: "yu", я: "ya"
};
function skeleton(s) {
  return String(s ?? "").toLowerCase()
    .replace(/анги|angi/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/[а-яёөү]/g, ch => CYR_TO_LAT[ch] ?? ch)
    .replace(/zh/g, "j").replace(/kh/g, "h").replace(/x/g, "h").replace(/o/g, "u")
    .replace(/(.)\1+/g, "$1");
}

function parseAiAction(data) {
  if (!data || typeof data !== "object") return { error: "Ойлгосонгүй. Дахин тодорхой бичнэ үү." };
  const same = (a, b) => skeleton(a) === skeleton(b);
  const valid = status => STATUSES.some(([v]) => v === status);
  const cls = aiClasses().find(c => same(c.name, data.class));
  if (!cls) return { error: "Анги олдсонгүй эсвэл танд эрх алга." };
  const date = String(data.date);
  const period = Number(data.period);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![1, 2, 3, 4, 5, 6].includes(period)) {
    return { error: "Огноо эсвэл хичээлийн цаг буруу байна." };
  }
  const students = studentsOf(cls.id);
  const picked = {};
  for (const e of Array.isArray(data.entries) ? data.entries : []) {
    const found = students.filter(x => same(x.name, e.student));
    if (found.length !== 1) {
      return { error: `"${e.student}" нэртэй сурагч ${found.length ? "хэд хэд байна. Гараар бүртгэнэ үү." : "олдсонгүй."}` };
    }
    if (!valid(e.status)) return { error: "Ирцийн төлөв буруу байна." };
    picked[found[0].id] = e.status;
  }
  if (valid(data.rest)) students.forEach(x => { picked[x.id] ||= data.rest; });
  if (!Object.keys(picked).length) return { error: "Бүртгэх сурагч алга." };
  return { cid: cls.id, className: cls.name, date, period, students, picked };
}

function showAiAction(box, data, uid, question) {
  const a = parseAiAction(data);
  if (a.error) {
    box.textContent = a.error;
    return;
  }
  const saved = db.attendance[a.cid]?.[`${a.date}_${a.period}`] || {};
  const lines = a.students.filter(x => a.picked[x.id]).map(x => {
    const old = saved[x.id]?.status;
    return `<div>${esc(x.name)}: <strong>${esc(a.picked[x.id])}</strong>${old && old !== a.picked[x.id] ? ` (өмнө: ${esc(old)})` : ""}</div>`;
  }).join("");
  box.innerHTML = `<strong>✨ ${esc(a.className)} · ${esc(a.date)} · ${a.period}-р цаг</strong>${lines}
    <button type="button" class="smallbtn">Хадгалах</button>
    <button type="button" class="smallbtn secondary">Болих</button>`;
  const [ok, cancel] = box.querySelectorAll("button");
  cancel.onclick = () => { box.textContent = "Цуцаллаа."; };
  ok.onclick = async () => {
    if (current?.uid !== uid) return;
    ok.disabled = cancel.disabled = true;
    const changes = {};
    Object.entries(a.picked).forEach(([sid, status]) => {
      changes[sid] = { status, teacherId: current.uid, teacherName: current.name };
    });
    try {
      await update(ref(rtdb, `school/attendance/${a.cid}/${a.date}_${a.period}`), changes);
      const done = `${a.className}, ${a.date}, ${a.period}-р цагийн ирц хадгалагдлаа (${Object.keys(changes).length} сурагч).`;
      box.textContent = "✅ " + done;
      saveAiHistory(uid, question, done);
    } catch (e) {
      alert("Алдаа гарлаа: " + e.message);
      ok.disabled = cancel.disabled = false;
    }
  };
}

// ---------- AI-гүйгээр шууд хариулах: "<анги> бүх өдрийн ирц" төрлийн асуулт ----------
// Ангийн нэр байгаа, ирц бүртгэх үг (тасалсан, ирсэн...) байхгүй бол өгөгдлөөс шууд харуулна.
const AI_RECORD_WORDS = /tasals|irsen|chulut|uvcht|burtg|bulg|tavi|zas|hadgal/;

function localReport(question) {
  const q = skeleton(question);
  if (AI_RECORD_WORDS.test(q)) return null;
  if (!/irts|ирц/.test(question.toLowerCase()) && !/irts/.test(q)) return null;
  const classes = aiClasses().filter(c => skeleton(c.name) && q.includes(skeleton(c.name)));
  if (!classes.length) return null;

  const daily = buildDaily();
  return classes.map(c => {
    const slots = daily.filter(d => d.class === c.name);
    if (!slots.length) return `<strong>${esc(c.name)}</strong>: ирцийн бүртгэл олдсонгүй.`;
    let present = 0, total = 0;
    const lines = slots.map(d => {
      const n = d["Ирсэн"] + d["Чөлөөтэй"] + d["Тасалсан"] + d["Өвчтэй"];
      present += d["Ирсэн"];
      total += n;
      const who = [
        d.absent.length ? `Тасалсан: ${d.absent.join(", ")}` : "",
        d.sick.length ? `Өвчтэй: ${d.sick.join(", ")}` : ""
      ].filter(Boolean).join(" · ");
      return `<div style="margin-top:6px">${esc(d.date)} · ${d.period}-р цаг: 🟢 ${d["Ирсэн"]} 🔵 ${d["Чөлөөтэй"]} 🔴 ${d["Тасалсан"]} 🟡 ${d["Өвчтэй"]}${who ? `<br><small>${esc(who)}</small>` : ""}</div>`;
    }).join("");
    const pct = total ? Math.round(present / total * 100) : 0;
    return `<strong>✨ ${esc(c.name)} · сүүлийн 30 өдрийн ирц</strong>${lines}<div style="margin-top:8px"><strong>Нийт ирцийн хувь: ${pct}%</strong></div>`;
  }).join("<hr>");
}

// ---------- Мессеж илгээх ----------
window.sendAiMessage = async function() {
  const input = $("aiInput");
  const btn = $("aiSendBtn");
  const chatBox = $("aiChatBox");
  const question = input.value.trim();
  if (!question || !current) return;

  const uid = current.uid;
  const isAdmin = current.role === "admin";
  chatBox.insertAdjacentHTML("beforeend", aiQuestionHtml(question));
  input.value = "";
  input.disabled = btn.disabled = true;

  const answer = document.createElement("div");
  answer.style.marginTop = "8px";
  answer.textContent = "AI бодож байна...";
  chatBox.appendChild(answer);

  const blocked = async () => {
    answer.textContent = "Уучлаарай, энэ боломжгүй.";
    await logBlocked(question);
  };

  try {
    if (!isAdmin && AI_BLOCKED_WORDS.test(question)) {
      await blocked();
      return;
    }

    const local = localReport(question);
    if (local) {
      answer.innerHTML = local;
      return;
    }

    const prompt = `Системийн мэдээлэл (JSON): ${JSON.stringify(buildSummary())}
Өнөөдрийн өмнөх яриа (JSON): ${JSON.stringify(aiHistory)}
Асуулт: ${question}`;

    const result = await aiModelFor(isAdmin).generateContent(prompt);
    if (current?.uid !== uid) return;

    let data;
    try {
      data = JSON.parse(result.response.text());
    } catch (e) {
      answer.textContent = "AI-н хариуг ойлгосонгүй. Дахин оролдоно уу.";
      return;
    }

    if (data.type === "blocked" && !isAdmin) {
      await blocked();
      return;
    }
    if (data.type === "action" && data.action) {
      showAiAction(answer, data.action, uid, question);
      return;
    }
    const text = data.reply || "Хариулт олдсонгүй.";
    answer.innerHTML = aiAnswerHtml(text);
    saveAiHistory(uid, question, text);
  } catch (err) {
    console.error("AI Error:", err);
    answer.textContent = "Алдаа гарлаа: " + err.message;
    answer.style.color = "red";
  } finally {
    input.disabled = btn.disabled = false;
    input.focus();
    chatBox.scrollTop = chatBox.scrollHeight;
  }
};


// ДУУГААР БИЧИХ: яриаг текст болгоно, хэрэглэгч шалгаад "Илгээх" дарна
(function setupVoice() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return; // хөтөч дэмжихгүй бол товч гаргахгүй
  const input = $("aiInput");
  const send = $("aiSendBtn");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "secondary";
  btn.style.margin = "0";
  const idle = "🎤 Дуугаар хэлэх";
  btn.textContent = idle;
  send.before(btn);

  let rec = null;
  btn.onclick = () => {
    if (rec) return rec.stop();
    if (input.disabled) return;
    rec = new Speech();
    rec.lang = "mn-MN";
    rec.interimResults = true;
    const before = input.value ? input.value + " " : "";
    rec.onresult = e => {
      input.value = before + [...e.results].map(r => r[0].transcript).join(" ");
    };
    rec.onerror = e => {
      const messages = {
        "not-allowed": "Микрофоны зөвшөөрөл өгнө үү.",
        "language-not-supported": "Энэ төхөөрөмж монгол яриа танихгүй байна.",
        "no-speech": "Яриа сонсогдсонгүй. Дахин оролдоно уу.",
        network: "Интернэт холболтоо шалгана уу."
      };
      if (messages[e.error]) alert(messages[e.error]);
    };
    rec.onend = () => { rec = null; btn.textContent = idle; };
    btn.textContent = "⏹ Сонсож байна... (дарж зогсооно)";
    rec.start();
  };
  // Илгээх эсвэл гарах үед бичлэгийг зогсооно
  send.addEventListener("click", () => rec?.abort());
  onAuthStateChanged(auth, user => { if (!user) rec?.abort(); });
})();
