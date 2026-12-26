import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  onValue
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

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

const app = initializeApp(firebaseConfig);
const rtdb = getDatabase(app);
const dataRef = ref(rtdb, "school_system");

const initial = {
  users: [{
    id: "u_admin",
    username: "admin",
    password: "admin123",
    name: "Администратор",
    role: "admin",
    classId: ""
  }],
  classes: [],
  students: [],
  attendance: []
};

let db = structuredClone(initial);
let current = null;
let activeTab = "";
let ready = false;
let selectedAttDate = new Date().toLocaleDateString("en-CA");
let statusMsg = "";

// ӨГӨГДӨЛ АЧААЛАХ
onValue(dataRef, async (snap) => {
  if (snap.exists()) {
    const data = snap.val();
    db = {
      users: Array.isArray(data.users) ? data.users : Object.values(data.users || initial.users),
      classes: Array.isArray(data.classes) ? data.classes : Object.values(data.classes || []),
      students: Array.isArray(data.students) ? data.students : Object.values(data.students || []),
      attendance: Array.isArray(data.attendance) ? data.attendance : Object.values(data.attendance || [])
    };
  } else {
    await set(dataRef, db);
  }

  ready = true;
  const st = document.getElementById("dbStatus");
  if (st) {
    st.textContent = "Админ эсвэл бүртгэлтэй багшийн эрхээр нэвтэрнэ.";
  }

  if (current) {
    const updatedUser = db.users.find(u => u.id === current.id);
    if (updatedUser) current = updatedUser;
    if (activeTab) showTab(activeTab);
  }
}, (err) => {
  const st = document.getElementById("dbStatus");
  if (st) {
    st.textContent = "Холболтын алдаа: Firebase Database Rules шалгана уу.";
  }
  console.error(err);
});

// ӨГӨГДӨЛ ХАДГАЛАХ
async function save() {
  try {
    await set(dataRef, db);
    return true;
  } catch (e) {
    alert("Хадгалахад алдаа гарлаа: " + e.message);
    return false;
  }
}

// ТУСЛАХ ФУНКЦҮҮД (АЛДАА 1 ЗАСАГДСАН: ' -> &#39;)
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function id() {
  return "x" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function flash(msg) {
  statusMsg = msg;
  if (activeTab) showTab(activeTab);
  setTimeout(() => {
    statusMsg = "";
    const el = document.getElementById("flashBox");
    if (el) el.remove();
  }, 3000);
}

// НЭВТРЭХ
window.login = function() {
  if (!ready) {
    document.getElementById("loginError").textContent = "Түр хүлээнэ үү, өгөгдлийн сан ачаалж байна...";
    return;
  }

  const u = document.getElementById("loginUser").value.trim();
  const p = document.getElementById("loginPass").value;
  const found = db.users.find(x => x.username === u && x.password === p);

  if (!found) {
    document.getElementById("loginError").textContent = "Нэвтрэх нэр эсвэл нууц үг буруу байна.";
    return;
  }

  document.getElementById("loginError").textContent = "";
  current = found;

  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");

  document.getElementById("userInfo").innerHTML =
    esc(found.name) + " · " +
    (found.role === "admin" ? "Админ" : "Багш") +
    " <button class='smallbtn secondary' onclick='logout()'>Гарах</button>";

  buildTabs();
};

// ГАРАХ
window.logout = function() {
  current = null;
  statusMsg = "";
  document.getElementById("appView").classList.add("hidden");
  document.getElementById("loginView").classList.remove("hidden");
  document.getElementById("userInfo").textContent = "";
};

// ЦЭС ҮҮСГЭХ
function buildTabs() {
  const names = current.role === "admin"
    ? [
        ["dashboard", "Хянах самбар"],
        ["classes", "Анги"],
        ["students", "Сурагч"],
        ["teachers", "Багш"],
        ["records", "Ирцийн тайлан"]
      ]
    : [
        ["attendance", "Ирц бүртгэх"],
        ["myrecords", "Миний ангийн ирц"]
      ];

  document.getElementById("tabs").innerHTML =
    names.map(([k, n]) =>
      `<button class="secondary" onclick="showTab('${k}')">${n}</button>`
    ).join("");

  showTab(names[0][0]);
}

// ЦЭС СОЛИХ
window.showTab = function(tab) {
  activeTab = tab;
  const c = document.getElementById("content");
  const banner = statusMsg ? `<div id="flashBox" class="toast">✅ ${esc(statusMsg)}</div>` : "";

  if (tab === "dashboard") c.innerHTML = banner + dashboard();
  if (tab === "classes") c.innerHTML = banner + classesPage();
  if (tab === "students") c.innerHTML = banner + studentsPage();
  if (tab === "teachers") c.innerHTML = banner + teachersPage();
  if (tab === "records" || tab === "myrecords") c.innerHTML = banner + recordsPage(tab === "myrecords");
  if (tab === "attendance") c.innerHTML = banner + attendancePage();
};

// ХЯНАХ САМБАР
function dashboard() {
  return `
    <div class="grid">
      <div class="card"><div class="muted">Нийт анги</div><h2>${db.classes.length}</h2></div>
      <div class="card"><div class="muted">Нийт сурагч</div><h2>${db.students.length}</h2></div>
      <div class="card"><div class="muted">Бүртгэлтэй багш</div><h2>${db.users.filter(u => u.role === "teacher").length}</h2></div>
      <div class="card"><div class="muted">Ирцийн бүртгэл</div><h2>${db.attendance.length}</h2></div>
    </div>
    <div class="panel">
      <h3>Системийн мэдээлэл</h3>
      <p>Бүх мэдээлэл Firebase Realtime Database-д шууд хадгалагдана.</p>
    </div>
  `;
}

// АНГИ УДИРДАХ
function classesPage() {
  return `
    <div class="panel">
      <h2>Анги удирдах</h2>
      <div class="grid">
        <input id="className" placeholder="Жишээ: 9А анги">
        <button id="btnAddClass" onclick="addClass()">+ Анги нэмэх</button>
      </div>
      <table>
        <tr>
          <th>Ангийн нэр</th>
          <th>Сурагч</th>
          <th>Хариуцсан багш</th>
          <th>Үйлдэл</th>
        </tr>
        ${db.classes.map(cl => `
          <tr>
            <td>${esc(cl.name)}</td>
            <td>${db.students.filter(s => s.classId === cl.id).length}</td>
            <td>${esc((db.users.find(u => u.id === cl.teacherId) || {}).name || "Томилоогүй")}</td>
            <td><button class="danger smallbtn" onclick="deleteClass('${cl.id}')">Устгах</button></td>
          </tr>
        `).join("") || "<tr><td colspan='4'>Анги бүртгээгүй байна.</td></tr>"}
      </table>
    </div>
  `;
}

window.addClass = async function() {
  const btn = document.getElementById("btnAddClass");
  let n = document.getElementById("className").value.trim();
  if (!n) return alert("Ангийн нэр оруулна уу.");
  if (db.classes.some(c => c.name.toLowerCase() === n.toLowerCase())) {
    return alert("Ийм анги бүртгэлтэй байна.");
  }
  if (btn) btn.disabled = true;
  db.classes.push({ id: id(), name: n, teacherId: "" });
  if (await save()) flash("Анги амжилттай нэмэгдлээ.");
};

// АЛДАА 5 ЗАСАГДСАН: Анги устгахад холбогдох ирцийг цэвэрлэх
window.deleteClass = async function(cid) {
  if (!confirm("Энэ ангийг устгах уу? Тухайн ангийн ирцийн бүртгэлүүд мөн устгагдана.")) return;
  db.classes = db.classes.filter(c => c.id !== cid);
  db.students.forEach(s => { if (s.classId === cid) s.classId = ""; });
  db.users.forEach(u => { if (u.classId === cid) u.classId = ""; });
  db.attendance = db.attendance.filter(a => a.classId !== cid);
  if (await save()) flash("Анги устгагдлаа.");
};

// СУРАГЧ УДИРДАХ
function studentsPage() {
  return `
    <div class="panel">
      <h2>Сурагч нэмэх</h2>
      <div class="grid">
        <input id="studentName" placeholder="Овог нэр">
        <input id="studentCode" placeholder="Сурагчийн код (заавал биш)">
        <select id="studentClass">${classOptions()}</select>
        <button id="btnAddStudent" onclick="addStudent()">Сурагч бүртгэх</button>
      </div>
      <h3>Сурагчдын жагсаалт</h3>
      <table>
        <tr>
          <th>Нэр</th>
          <th>Код</th>
          <th>Анги</th>
          <th></th>
        </tr>
        ${db.students.map(s => `
          <tr>
            <td>${esc(s.name)}</td>
            <td>${esc(s.code || "-")}</td>
            <td>${esc(className(s.classId))}</td>
            <td><button class="danger smallbtn" onclick="deleteStudent('${s.id}')">Устгах</button></td>
          </tr>
        `).join("") || "<tr><td colspan='4'>Сурагч алга.</td></tr>"}
      </table>
    </div>
  `;
}

function classOptions() {
  return `<option value="">Анги сонгох</option>` +
    db.classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
}

window.addStudent = async function() {
  const btn = document.getElementById("btnAddStudent");
  let n = document.getElementById("studentName").value.trim();
  let cl = document.getElementById("studentClass").value;
  if (!n || !cl) return alert("Нэр болон ангиа сонгоно уу.");
  if (btn) btn.disabled = true;
  db.students.push({
    id: id(),
    name: n,
    code: document.getElementById("studentCode").value.trim(),
    classId: cl
  });
  if (await save()) flash("Сурагч амжилттай бүртгэгдлээ.");
};

window.deleteStudent = async function(sid) {
  if (!confirm("Сурагчийг устгах уу?")) return;
  db.students = db.students.filter(s => s.id !== sid);
  db.attendance = db.attendance.filter(a => a.studentId !== sid);
  if (await save()) flash("Сурагч устгагдлаа.");
};

// БАГШ УДИРДАХ
function teachersPage() {
  const teachers = db.users.filter(u => u.role === "teacher");
  return `
    <div class="panel">
      <h2>Багшийн бүртгэл</h2>
      <div class="grid">
        <input id="teacherName" placeholder="Багшийн овог нэр">
        <input id="teacherUser" placeholder="Нэвтрэх нэр">
        <input id="teacherPass" type="password" placeholder="Түр нууц үг">
        <select id="teacherClass">${classOptions()}</select>
        <button id="btnAddTeacher" onclick="addTeacher()">Багш бүртгэх</button>
      </div>
      <p class="muted">Нэг багшийг нэг үндсэн ангид онооно.</p>
      <table>
        <tr>
          <th>Багш</th>
          <th>Нэвтрэх нэр</th>
          <th>Хариуцсан анги</th>
          <th></th>
        </tr>
        ${teachers.map(t => `
          <tr>
            <td>${esc(t.name)}</td>
            <td>${esc(t.username)}</td>
            <td>
              <select onchange="assignTeacher('${t.id}',this.value)">
                <option value="">Томилоогүй</option>
                ${db.classes.map(cl => `
                  <option value="${cl.id}" ${cl.teacherId === t.id ? "selected" : ""}>
                    ${esc(cl.name)}
                  </option>
                `).join("")}
              </select>
            </td>
            <td><button class="danger smallbtn" onclick="deleteTeacher('${t.id}')">Устгах</button></td>
          </tr>
        `).join("") || "<tr><td colspan='4'>Багш бүртгээгүй байна.</td></tr>"}
      </table>
    </div>
  `;
}

window.addTeacher = async function() {
  const btn = document.getElementById("btnAddTeacher");
  let n = document.getElementById("teacherName").value.trim();
  let u = document.getElementById("teacherUser").value.trim();
  let p = document.getElementById("teacherPass").value;
  let cl = document.getElementById("teacherClass").value;

  if (!n || !u || !p || !cl) return alert("Бүх талбарыг бөглөнө үү.");
  if (db.users.some(x => x.username === u)) return alert("Энэ нэвтрэх нэр ашиглагдсан байна.");

  if (btn) btn.disabled = true;
  let t = { id: id(), name: n, username: u, password: p, role: "teacher", classId: cl };
  db.users.push(t);
  let old = db.classes.find(c => c.id === cl);
  if (old) old.teacherId = t.id;
  if (await save()) flash("Багш амжилттай бүртгэгдлээ.");
};

window.assignTeacher = async function(tid, cid) {
  db.classes.forEach(c => { if (c.teacherId === tid) c.teacherId = ""; });
  let t = db.users.find(u => u.id === tid);
  if (t) t.classId = cid;
  if (cid) {
    let cl = db.classes.find(c => c.id === cid);
    if (cl) {
      if (cl.teacherId && cl.teacherId !== tid) {
        let prev = db.users.find(u => u.id === cl.teacherId);
        if (prev) prev.classId = "";
      }
      cl.teacherId = tid;
    }
  }
  if (await save()) flash("Анги оноолт шинэчлэгдлээ.");
};

window.deleteTeacher = async function(tid) {
  if (!confirm("Багшийн эрхийг устгах уу?")) return;
  db.users = db.users.filter(u => u.id !== tid);
  db.classes.forEach(c => { if (c.teacherId === tid) c.teacherId = ""; });
  if (await save()) flash("Багш устгагдлаа.");
};

// АНГИЙН МЭДЭЭЛЭЛ
function className(cid) {
  return db.classes.find(c => c.id === cid)?.name || "Анги сонгоогүй";
}

function myClass() {
  return db.classes.find(c => c.teacherId === current.id) ||
    db.classes.find(c => c.id === current.classId);
}

// ИРЦ БҮРТГЭХ (АЛДАА 2 ЗАСАГДСАН: Огноо солиход тухайн өдрийн ирц дуудагдана)
window.changeAttDate = function(val) {
  if (val) {
    selectedAttDate = val;
    showTab("attendance");
  }
};

function attendancePage() {
  const cl = myClass();
  if (!cl) {
    return `
      <div class="panel">
        <h2>Ирц бүртгэх</h2>
        <p>Танд анги оноогоогүй байна. Админтай холбогдоно уу.</p>
      </div>
    `;
  }

  const date = selectedAttDate;
  const ss = db.students.filter(s => s.classId === cl.id);

  return `
    <div class="panel">
      <h2>${esc(cl.name)} · Ирц бүртгэх</h2>
      <label>Огноо</label>
      <input type="date" id="attDate" value="${esc(date)}" onchange="changeAttDate(this.value)">
      <table>
        <tr>
          <th>Сурагч</th>
          <th>Төлөв</th>
        </tr>
        ${ss.map(s => {
          let a = db.attendance.find(a => a.studentId === s.id && a.date === date);
          return `
            <tr>
              <td>${esc(s.name)}</td>
              <td>
                <select id="st_${s.id}">
                  <option value="Ирсэн" ${a?.status === "Ирсэн" ? "selected" : ""}>🟢 Ирсэн</option>
                  <option value="Чөлөөтэй" ${a?.status === "Чөлөөтэй" ? "selected" : ""}>🔵 Чөлөөтэй</option>
                  <option value="Тасалсан" ${a?.status === "Тасалсан" ? "selected" : ""}>🔴 Тасалсан</option>
                  <option value="Өвчтэй" ${a?.status === "Өвчтэй" ? "selected" : ""}>🟡 Өвчтэй</option>
                </select>
              </td>
            </tr>
          `;
        }).join("") || "<tr><td colspan='2'>Энэ ангид сурагч бүртгээгүй байна.</td></tr>"}
      </table>
      <button id="btnSaveAtt" onclick="saveAttendance('${cl.id}')">Ирц хадгалах</button>
    </div>
  `;
}

// АЛДАА 3 БА 4 ЗАСАГДСАН: Товч түгжих болон alert-ийн оронд toast мэдэгдэл
window.saveAttendance = async function(cid) {
  let date = document.getElementById("attDate").value;
  if (!date) return alert("Огноо сонгоно уу.");
  const btn = document.getElementById("btnSaveAtt");
  if (btn) btn.disabled = true;

  db.students.filter(s => s.classId === cid).forEach(s => {
    let status = document.getElementById("st_" + s.id)?.value;
    if (!status) return;
    let a = db.attendance.find(x => x.studentId === s.id && x.date === date);
    if (a) {
      a.status = status;
      a.teacherId = current.id;
    } else {
      db.attendance.push({
        id: id(),
        studentId: s.id,
        classId: cid,
        date,
        status,
        teacherId: current.id
      });
    }
  });

  if (await save()) {
    flash(`${date} өдрийн ирц амжилттай хадгалагдлаа.`);
  } else if (btn) {
    btn.disabled = false;
  }
};

// ИРЦИЙН ТАЙЛАН
function recordsPage(teacherOnly) {
  let list = teacherOnly
    ? db.attendance.filter(a => a.classId === myClass()?.id)
    : db.attendance;

  return `
    <div class="panel">
      <h2>${teacherOnly ? "Миний ангийн ирц" : "Бүх ангийн ирцийн тайлан"}</h2>
      <div class="grid">
        <input type="date" id="filterDate">
        ${teacherOnly ? "" : `
          <select id="filterClass">
            <option value="">Бүх анги</option>
            ${db.classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}
          </select>
        `}
        <button onclick="filterRecords(${teacherOnly})">Шүүх</button>
      </div>
      <div id="recordTable">${recordTable(list)}</div>
    </div>
  `;
}

function recordTable(list) {
  return `
    <table>
      <tr>
        <th>Огноо</th>
        <th>Анги</th>
        <th>Сурагч</th>
        <th>Ирц</th>
        <th>Бүртгэсэн багш</th>
      </tr>
      ${list.slice().sort((a, b) => b.date.localeCompare(a.date)).map(a => {
        let s = db.students.find(x => x.id === a.studentId);
        let t = db.users.find(x => x.id === a.teacherId);
        return `
          <tr>
            <td>${esc(a.date)}</td>
            <td>${esc(className(a.classId))}</td>
            <td>${esc(s?.name || "Устсан сурагч")}</td>
            <td class="status ${
              a.status === "Ирсэн" ? "present" :
              a.status === "Тасалсан" ? "absent" : "late"
            }">${esc(a.status)}</td>
            <td>${esc(t?.name || "-")}</td>
          </tr>
        `;
      }).join("") || "<tr><td colspan='5'>Бүртгэл олдсонгүй.</td></tr>"}
    </table>
  `;
}

window.filterRecords = function(teacherOnly) {
  let list = teacherOnly
    ? db.attendance.filter(a => a.classId === myClass()?.id)
    : db.attendance;

  let d = document.getElementById("filterDate")?.value;
  let c = document.getElementById("filterClass")?.value;

  if (d) list = list.filter(a => a.date === d);
  if (c) list = list.filter(a => a.classId === c);

  document.getElementById("recordTable").innerHTML = recordTable(list);
};