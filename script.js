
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
    classIds: []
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
let selectedAttPeriod = "1";
let selectedAttClass = "";
let statusMsg = "";

// ТУСЛАХ ФУНКЦ
function id() {
  return "x" + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 7);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function flash(msg) {
  statusMsg = msg;
  if (activeTab) showTab(activeTab);

  setTimeout(() => {
    statusMsg = "";
    document.getElementById("flashBox")?.remove();
  }, 3000);
}

function teacherClasses() {
  if (!current) return [];

  return db.classes.filter(c =>
    (c.teacherIds || []).includes(current.id) ||
    c.teacherId === current.id ||
    (current.classIds || []).includes(c.id) ||
    current.classId === c.id
  );
}

function className(cid) {
  return db.classes.find(c => c.id === cid)?.name || "Анги сонгоогүй";
}

function classOptions(selected = "") {
  return `
    <option value="">Анги сонгох</option>
    ${db.classes.map(c => `
      <option value="${esc(c.id)}"
        ${c.id === selected ? "selected" : ""}>
        ${esc(c.name)}
      </option>
    `).join("")}
  `;
}

function periodOptions(selected = "1") {
  return [1, 2, 3, 4, 5, 6].map(n => `
    <option value="${n}" ${String(n) === String(selected) ? "selected" : ""}>
      ${n}-р цаг
    </option>
  `).join("");
}

// ӨГӨГДӨЛ НОРМАЛЧЛАХ
function normalizeData(data) {
  const users = Array.isArray(data.users)
    ? data.users
    : Object.values(data.users || {});

  const classes = Array.isArray(data.classes)
    ? data.classes
    : Object.values(data.classes || {});

  const students = Array.isArray(data.students)
    ? data.students
    : Object.values(data.students || {});

  const attendance = Array.isArray(data.attendance)
    ? data.attendance
    : Object.values(data.attendance || {});

  classes.forEach(c => {
    if (!Array.isArray(c.teacherIds)) {
      c.teacherIds = c.teacherId ? [c.teacherId] : [];
    }
  });

  users.forEach(u => {
    if (!Array.isArray(u.classIds)) {
      u.classIds = u.classId ? [u.classId] : [];
    }
  });

  attendance.forEach(a => {
    if (!a.period) a.period = "1";
  });

  return { users, classes, students, attendance };
}

// FIREBASE ӨГӨГДӨЛ АЧААЛАХ
onValue(dataRef, async snap => {
  if (snap.exists()) {
    db = normalizeData(snap.val());
  } else {
    await set(dataRef, db);
  }

  ready = true;

  const st = document.getElementById("dbStatus");

  if (st) {
    st.textContent =
      "Админ эсвэл бүртгэлтэй багшийн эрхээр нэвтэрнэ.";
  }

  if (current) {
    const updated = db.users.find(u => u.id === current.id);

    if (!updated) {
      logout();
      return;
    }

    current = updated;

    if (activeTab) showTab(activeTab);
  }

}, err => {
  const st = document.getElementById("dbStatus");

  if (st) {
    st.textContent = "Firebase холболтын алдаа: " + err.message;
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

// НЭВТРЭХ
window.login = function() {
  if (!ready) {
    document.getElementById("loginError").textContent =
      "Өгөгдөл ачаалж байна. Түр хүлээнэ үү.";
    return;
  }

  const username =
    document.getElementById("loginUser").value.trim();

  const password =
    document.getElementById("loginPass").value;

  const found = db.users.find(u =>
    u.username === username &&
    u.password === password
  );

  if (!found) {
    document.getElementById("loginError").textContent =
      "Нэвтрэх нэр эсвэл нууц үг буруу байна.";
    return;
  }

  current = found;

  document.getElementById("loginError").textContent = "";
  document.getElementById("loginView").classList.add("hidden");
  document.getElementById("appView").classList.remove("hidden");

  document.getElementById("userInfo").innerHTML =
    `${esc(found.name)} · ${found.role === "admin" ? "Админ" : "Багш"}
    <button class="smallbtn secondary" onclick="logout()">Гарах</button>`;

  buildTabs();
};

// ГАРАХ
window.logout = function() {
  current = null;
  activeTab = "";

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
        ["myrecords", "Миний ангиудын ирц"]
      ];

  document.getElementById("tabs").innerHTML =
    names.map(([key, name]) => `
      <button class="secondary"
        onclick="showTab('${key}')">${name}</button>
    `).join("");

  showTab(names[0][0]);
}

// ЦЭС СОЛИХ
window.showTab = function(tab) {
  if (!current) return;

  const adminTabs = [
    "dashboard", "classes", "students", "teachers", "records"
  ];

  const teacherTabs = ["attendance", "myrecords"];

  if (
    (current.role === "admin" && !adminTabs.includes(tab)) ||
    (current.role === "teacher" && !teacherTabs.includes(tab))
  ) return;

  activeTab = tab;

  const banner = statusMsg
    ? `<div id="flashBox" class="panel">✅ ${esc(statusMsg)}</div>`
    : "";

  const content = document.getElementById("content");

  if (tab === "dashboard") content.innerHTML = banner + dashboard();
  if (tab === "classes") content.innerHTML = banner + classesPage();
  if (tab === "students") content.innerHTML = banner + studentsPage();
  if (tab === "teachers") content.innerHTML = banner + teachersPage();

  if (tab === "records" || tab === "myrecords") {
    content.innerHTML = banner + recordsPage(tab === "myrecords");
  }

  if (tab === "attendance") {
    content.innerHTML = banner + attendancePage();
  }
};

// ХЯНАХ САМБАР
function dashboard() {
  return `
    <div class="grid">
      <div class="card">
        <div class="muted">Нийт анги</div>
        <h2>${db.classes.length}</h2>
      </div>

      <div class="card">
        <div class="muted">Нийт сурагч</div>
        <h2>${db.students.length}</h2>
      </div>

      <div class="card">
        <div class="muted">Нийт багш</div>
        <h2>${db.users.filter(u => u.role === "teacher").length}</h2>
      </div>

      <div class="card">
        <div class="muted">Ирцийн бүртгэл</div>
        <h2>${db.attendance.length}</h2>
      </div>
    </div>

    <div class="panel">
      <h3>Системийн мэдээлэл</h3>
      <p>Firebase Realtime Database ашиглаж байна.</p>
    </div>
  `;
}

// АНГИ УДИРДАХ
function classesPage() {
  return `
    <div class="panel">
      <h2>Анги удирдах</h2>

      <input id="className" placeholder="Жишээ: 9А анги">

      <button onclick="addClass()">+ Анги нэмэх</button>

      <table>
        <tr>
          <th>Анги</th>
          <th>Сурагч</th>
          <th>Багш</th>
          <th>Үйлдэл</th>
        </tr>

        ${db.classes.map(c => `
          <tr>
            <td>${esc(c.name)}</td>
            <td>${db.students.filter(s => s.classId === c.id).length}</td>
            <td>
              ${esc((c.teacherIds || []).map(tid =>
                db.users.find(u => u.id === tid)?.name || ""
              ).filter(Boolean).join(", ") || "Томилоогүй")}
            </td>
            <td>
              <button class="danger smallbtn"
                onclick="deleteClass('${c.id}')">Устгах</button>
            </td>
          </tr>
        `).join("") || "<tr><td colspan='4'>Анги алга.</td></tr>"}
      </table>
    </div>
  `;
}

window.addClass = async function() {
  const name = document.getElementById("className").value.trim();

  if (!name) return alert("Ангийн нэр оруулна уу.");

  if (db.classes.some(c =>
    c.name.toLowerCase() === name.toLowerCase()
  )) {
    return alert("Ийм анги бүртгэлтэй байна.");
  }

  db.classes.push({
    id: id(),
    name,
    teacherIds: []
  });

  if (await save()) flash("Анги нэмэгдлээ.");
};

window.deleteClass = async function(cid) {
  if (!confirm("Анги болон холбогдох ирцийг устгах уу?")) return;

  db.classes = db.classes.filter(c => c.id !== cid);

  db.students.forEach(s => {
    if (s.classId === cid) s.classId = "";
  });

  db.users.forEach(u => {
    u.classIds = (u.classIds || []).filter(x => x !== cid);
    if (u.classId === cid) u.classId = "";
  });

  db.attendance = db.attendance.filter(a => a.classId !== cid);

  if (await save()) flash("Анги устгагдлаа.");
};

// СУРАГЧ УДИРДАХ
function studentsPage() {
  return `
    <div class="panel">
      <h2>Сурагч нэмэх</h2>

      <input id="studentName" placeholder="Овог нэр">
      <input id="studentCode" placeholder="Сурагчийн код">

      <select id="studentClass">
        ${classOptions()}
      </select>

      <button onclick="addStudent()">Сурагч бүртгэх</button>

      <h3>Сурагчдын жагсаалт</h3>

      <table>
        <tr>
          <th>Нэр</th>
          <th>Код</th>
          <th>Анги</th>
          <th>Үйлдэл</th>
        </tr>

        ${db.students.map(s => `
          <tr>
            <td>${esc(s.name)}</td>
            <td>${esc(s.code || "-")}</td>
            <td>${esc(className(s.classId))}</td>
            <td>
              <button class="danger smallbtn"
                onclick="deleteStudent('${s.id}')">Устгах</button>
            </td>
          </tr>
        `).join("") || "<tr><td colspan='4'>Сурагч алга.</td></tr>"}
      </table>
    </div>
  `;
}

window.addStudent = async function() {
  const name = document.getElementById("studentName").value.trim();
  const code = document.getElementById("studentCode").value.trim();
  const classId = document.getElementById("studentClass").value;

  if (!name || !classId) {
    return alert("Нэр болон ангиа сонгоно уу.");
  }

  db.students.push({
    id: id(),
    name,
    code,
    classId
  });

  if (await save()) flash("Сурагч бүртгэгдлээ.");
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
      <h2>Багш бүртгэх</h2>

      <input id="teacherName" placeholder="Багшийн овог нэр">
      <input id="teacherUser" placeholder="Нэвтрэх нэр">
      <input id="teacherPass" type="password" placeholder="Нууц үг">

      <label>Хариуцах ангиуд (олон анги сонгож болно)</label>

      <select id="teacherClasses" multiple size="5">
        ${db.classes.map(c => `
          <option value="${c.id}">${esc(c.name)}</option>
        `).join("")}
      </select>

      <button onclick="addTeacher()">Багш бүртгэх</button>

      <p class="muted">
        Олон анги сонгохдоо утас/компьютерийн сонголтын горимоо ашиглана.
      </p>

      <h3>Бүртгэлтэй багш нар</h3>

      <table>
        <tr>
          <th>Нэр</th>
          <th>Нэвтрэх нэр</th>
          <th>Хариуцах анги</th>
          <th>Үйлдэл</th>
        </tr>

        ${teachers.map(t => `
          <tr>
            <td>${esc(t.name)}</td>
            <td>${esc(t.username)}</td>
            <td>
              <select multiple size="3"
                onchange="assignTeacher('${t.id}', this)">
                ${db.classes.map(c => `
                  <option value="${c.id}"
                    ${(c.teacherIds || []).includes(t.id) ? "selected" : ""}>
                    ${esc(c.name)}
                  </option>
                `).join("")}
              </select>
            </td>
            <td>
              <button class="danger smallbtn"
                onclick="deleteTeacher('${t.id}')">Устгах</button>
            </td>
          </tr>
        `).join("") || "<tr><td colspan='4'>Багш алга.</td></tr>"}
      </table>
    </div>
  `;
}

window.addTeacher = async function() {
  const name = document.getElementById("teacherName").value.trim();
  const username = document.getElementById("teacherUser").value.trim();
  const password = document.getElementById("teacherPass").value;

  const selected = [
    ...document.getElementById("teacherClasses").selectedOptions
  ].map(o => o.value);

  if (!name || !username || !password || selected.length === 0) {
    return alert("Мэдээллээ бүрэн оруулж, дор хаяж нэг анги сонгоно уу.");
  }

  if (db.users.some(u =>
    u.username.toLowerCase() === username.toLowerCase()
  )) {
    return alert("Энэ нэвтрэх нэр ашиглагдсан байна.");
  }

  const teacher = {
    id: id(),
    name,
    username,
    password,
    role: "teacher",
    classIds: selected
  };

  db.users.push(teacher);

  selected.forEach(cid => {
    const cl = db.classes.find(c => c.id === cid);
    if (cl && !cl.teacherIds.includes(teacher.id)) {
      cl.teacherIds.push(teacher.id);
    }
  });

  if (await save()) flash("Багш бүртгэгдлээ.");
};

window.assignTeacher = async function(tid, select) {
  const selected = [...select.selectedOptions].map(o => o.value);

  db.classes.forEach(c => {
    c.teacherIds = (c.teacherIds || []).filter(x => x !== tid);
  });

  selected.forEach(cid => {
    const cl = db.classes.find(c => c.id === cid);
    if (cl) cl.teacherIds.push(tid);
  });

  const teacher = db.users.find(u => u.id === tid);
  if (teacher) teacher.classIds = selected;

  if (await save()) flash("Багшийн ангиуд шинэчлэгдлээ.");
};

window.deleteTeacher = async function(tid) {
  if (!confirm("Багшийн эрхийг устгах уу?")) return;

  db.users = db.users.filter(u => u.id !== tid);

  db.classes.forEach(c => {
    c.teacherIds = (c.teacherIds || []).filter(x => x !== tid);
  });

  if (await save()) flash("Багш устгагдлаа.");
};

// ИРЦИЙН АНГИ СОНГОХ
window.changeAttClass = function(value) {
  selectedAttClass = value;
  showTab("attendance");
};

window.changeAttDate = function(value) {
  if (!value) return;
  selectedAttDate = value;
  showTab("attendance");
};

window.changeAttPeriod = function(value) {
  selectedAttPeriod = value;
  showTab("attendance");
};

// ИРЦ БҮРТГЭХ
function attendancePage() {
  const classes = teacherClasses();

  if (!classes.length) {
    return `
      <div class="panel">
        <h2>Ирц бүртгэх</h2>
        <p>Танд анги оноогоогүй байна. Админтай холбогдоно уу.</p>
      </div>
    `;
  }

  if (!classes.some(c => c.id === selectedAttClass)) {
    selectedAttClass = classes[0].id;
  }

  const cl = classes.find(c => c.id === selectedAttClass);
  const students = db.students.filter(s => s.classId === cl.id);

  return `
    <div class="panel">
      <h2>Ирц бүртгэх</h2>

      <label>Анги сонгох</label>
      <select onchange="changeAttClass(this.value)">
        ${classes.map(c => `
          <option value="${c.id}"
            ${c.id === cl.id ? "selected" : ""}>
            ${esc(c.name)}
          </option>
        `).join("")}
      </select>

      <label>Огноо сонгох</label>
      <input type="date"
        value="${esc(selectedAttDate)}"
        onchange="changeAttDate(this.value)">

      <label>Хичээлийн цаг</label>
      <select onchange="changeAttPeriod(this.value)">
        ${periodOptions(selectedAttPeriod)}
      </select>

      <p class="muted">
        ${esc(cl.name)} · ${esc(selectedAttDate)} · ${selectedAttPeriod}-р цаг
      </p>

      <table>
        <tr>
          <th>№</th>
          <th>Сурагч</th>
          <th>Ирцийн төлөв</th>
        </tr>

        ${students.map((s, i) => {
          const a = db.attendance.find(x =>
            x.studentId === s.id &&
            x.classId === cl.id &&
            x.date === selectedAttDate &&
            String(x.period) === selectedAttPeriod
          );

          return `
            <tr>
              <td>${i + 1}</td>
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
        }).join("") || "<tr><td colspan='3'>Сурагч бүртгээгүй байна.</td></tr>"}
      </table>

      <button onclick="saveAttendance('${cl.id}')">
        Ирц хадгалах
      </button>
    </div>
  `;
}

// ИРЦ ХАДГАЛАХ
window.saveAttendance = async function(cid) {
  if (!current || current.role !== "teacher") return;

  if (!teacherClasses().some(c => c.id === cid)) {
    return alert("Та энэ ангид ирц бүртгэх эрхгүй байна.");
  }

  const date = selectedAttDate;
  const period = selectedAttPeriod;

  if (!date || !period) return alert("Огноо болон цагаа сонгоно уу.");

  const students = db.students.filter(s => s.classId === cid);

  students.forEach(s => {
    const status = document.getElementById("st_" + s.id)?.value;
    if (!status) return;

    const existing = db.attendance.find(a =>
      a.studentId === s.id &&
      a.classId === cid &&
      a.date === date &&
      String(a.period) === period
    );

    if (existing) {
      existing.status = status;
      existing.teacherId = current.id;
    } else {
      db.attendance.push({
        id: id(),
        studentId: s.id,
        classId: cid,
        date,
        period,
        status,
        teacherId: current.id
      });
    }
  });

  if (await save()) {
    flash(`${date} өдрийн ${period}-р цагийн ирц хадгалагдлаа.`);
  }
};

// ИРЦИЙН ТАЙЛАН
function recordsPage(teacherOnly) {
  const allowed = teacherOnly
    ? teacherClasses().map(c => c.id)
    : null;

  let list = teacherOnly
    ? db.attendance.filter(a => allowed.includes(a.classId))
    : db.attendance;

  return `
    <div class="panel">
      <h2>${teacherOnly ? "Миний ангиудын ирц" : "Бүх ангийн ирцийн тайлан"}</h2>

      <label>Огноо</label>
      <input type="date" id="filterDate">

      <label>Анги</label>
      <select id="filterClass">
        <option value="">Бүх анги</option>
        ${db.classes
          .filter(c => !teacherOnly || allowed.includes(c.id))
          .map(c => `
            <option value="${c.id}">${esc(c.name)}</option>
          `).join("")}
      </select>

      <label>Хичээлийн цаг</label>
      <select id="filterPeriod">
        <option value="">Бүх цаг</option>
        ${periodOptions()}
      </select>

      <button onclick="filterRecords(${teacherOnly})">Шүүх</button>

      <div id="recordTable">
        ${recordTable(list)}
      </div>
    </div>
  `;
}

function recordTable(list) {
  return `
    <table>
      <tr>
        <th>Огноо</th>
        <th>Цаг</th>
        <th>Анги</th>
        <th>Сурагч</th>
        <th>Ирц</th>
        <th>Багш</th>
      </tr>

      ${list.slice().sort((a, b) =>
        b.date.localeCompare(a.date) ||
        Number(a.period) - Number(b.period)
      ).map(a => {
        const student = db.students.find(s => s.id === a.studentId);
        const teacher = db.users.find(u => u.id === a.teacherId);

        return `
          <tr>
            <td>${esc(a.date)}</td>
            <td>${esc(a.period || "1")}-р цаг</td>
            <td>${esc(className(a.classId))}</td>
            <td>${esc(student?.name || "Устсан сурагч")}</td>
            <td>${esc(a.status)}</td>
            <td>${esc(teacher?.name || "-")}</td>
          </tr>
        `;
      }).join("") || "<tr><td colspan='6'>Бүртгэл олдсонгүй.</td></tr>"}
    </table>
  `;
}

window.filterRecords = function(teacherOnly) {
  const allowed = teacherOnly
    ? teacherClasses().map(c => c.id)
    : null;

  let list = teacherOnly
    ? db.attendance.filter(a => allowed.includes(a.classId))
    : db.attendance;

  const date = document.getElementById("filterDate").value;
  const classId = document.getElementById("filterClass").value;
  const period = document.getElementById("filterPeriod").value;

  if (date) list = list.filter(a => a.date === date);
  if (classId) list = list.filter(a => a.classId === classId);
  if (period) list = list.filter(a => String(a.period || "1") === period);

  document.getElementById("recordTable").innerHTML = recordTable(list);
};
