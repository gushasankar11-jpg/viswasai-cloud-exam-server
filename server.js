const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'viswasai_db.json');

app.use(cors());
app.use(express.json({ limit: '50mb' }));

function loadDB() {
  try { if (fs.existsSync(DATA_FILE)) return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
  return {
    config: { globalStudentPassword: process.env.STUDENT_PASS || 'vses#246', adminPassword: process.env.ADMIN_PASS || 'VSES@Admin2026' },
    students: [{ studentId: '2260251', name: 'Viswasai Demo Student', campus: 'ANC1 Nellore', batch: 'V-JOI MPC', phone: '8886770462', email: '2260251@viswasai.com' }],
    exams: [], results: [], practiceAttempts: [], liveSessions: {}, liveCommands: {}
  };
}
let db = loadDB();
function saveDB() { try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); } catch (e) {} }

function gradeAnswersForExam(exam, setName, answersMap) {
  const sn = setName || 'A';
  const qs = (exam && exam.sets && Array.isArray(exam.sets[sn]) && exam.sets[sn].length) ? exam.sets[sn] : ((exam && Array.isArray(exam.questions)) ? exam.questions : []);
  const kmap = (exam && exam.keyBundle && exam.keyBundle[sn]) || {};
  const ans = answersMap || {};
  let total = 0, maxMarks = 0, right = 0, wrong = 0, unattempted = 0, bonusMarks = 0;
  const details = [];
  for (const q of qs) {
    const qid = q.id, k = kmap[qid] || {};
    const rule = (k.rule || q.rule || 'normal').toLowerCase();
    const pos = Number(k.pos !== undefined ? k.pos : (q.pos !== undefined ? q.pos : 4));
    const neg = Number(k.neg !== undefined ? k.neg : (q.neg !== undefined ? q.neg : (q.type === 'Numerical' || q.type === 'NUM' ? 0 : 1)));
    const rawKey = String(k.answer !== undefined && k.answer !== '' ? k.answer : (q.answer || '')).trim().toUpperCase();
    const validKeys = rawKey ? rawKey.split(/[,/|]+/).map(x => x.trim()).filter(Boolean) : [];
    const chosen = ans[qid] !== undefined && ans[qid] !== null ? String(ans[qid]).trim().toUpperCase() : '';
    const attempted = chosen !== '';
    if (rule === 'drop') { details.push({ qid, chosen, key: rawKey, rule, status: 'Dropped', marks: 0 }); continue; }
    maxMarks += pos;
    if (rule === 'add_mark_all') { total += pos; bonusMarks += pos; right++; details.push({ qid, chosen, key: rawKey, rule, status: 'Bonus', marks: pos }); continue; }
    if (rule === 'add_mark_attempted') {
      if (attempted) { total += pos; bonusMarks += pos; right++; details.push({ qid, chosen, key: rawKey, rule, status: 'Bonus', marks: pos }); }
      else { unattempted++; details.push({ qid, chosen: '', key: rawKey, rule, status: 'Unattempted', marks: 0 }); }
      continue;
    }
    if (!attempted) { unattempted++; details.push({ qid, chosen: '', key: rawKey, rule, status: 'Unattempted', marks: 0 }); }
    else if (validKeys.length && validKeys.includes(chosen)) { total += pos; right++; details.push({ qid, chosen, key: rawKey, rule, status: 'Right', marks: pos }); }
    else { total -= neg; wrong++; details.push({ qid, chosen, key: rawKey, rule, status: 'Wrong', marks: -neg }); }
  }
  return { total, maxMarks, right, wrong, unattempted, attemptedCount: right + wrong, bonusMarks, details };
}

app.get('/', (req, res) => res.json({ ok: true, service: 'Viswasai Cloud Exam Server' }));
app.get('/api/health', (req, res) => {
  const now = Date.now();
  const onlineNow = Object.values(db.liveSessions).filter(s => now - (s.lastSeen || 0) < 25000).length;
  res.json({ ok: true, service: 'Viswasai Cloud Exam Server', students: db.students.length, exams: db.exams.length, onlineNow, results: db.results.length });
});
app.get('/api/config/student-password', (req, res) => res.json({ globalStudentPassword: db.config.globalStudentPassword }));
app.post('/api/config/student-password', (req, res) => {
  const pw = String(req.body.password || '').trim();
  if (!pw) return res.status(400).json({ error: 'Password required' });
  db.config.globalStudentPassword = pw; saveDB();
  res.json({ ok: true, globalStudentPassword: pw });
});
app.get('/api/students', (req, res) => res.json({ students: db.students, globalStudentPassword: db.config.globalStudentPassword }));
app.post('/api/students', (req, res) => {
  const s = req.body; if (!s.studentId) return res.status(400).json({ error: 'studentId required' });
  const idx = db.students.findIndex(x => String(x.studentId) === String(s.studentId));
  if (idx >= 0) db.students[idx] = Object.assign({}, db.students[idx], s); else db.students.push(s);
  saveDB(); res.json({ ok: true, count: db.students.length });
});
app.post('/api/students/bulk', (req, res) => {
  const list = Array.isArray(req.body.students) ? req.body.students : [];
  let added = 0, updated = 0;
  list.forEach(s => {
    if (!s.studentId) return;
    const idx = db.students.findIndex(x => String(x.studentId) === String(s.studentId));
    if (idx >= 0) { db.students[idx] = Object.assign({}, db.students[idx], s); updated++; } else { db.students.push(s); added++; }
  });
  saveDB(); res.json({ ok: true, added, updated, total: db.students.length });
});
function handleLogin(req, res) {
  const id = String((req.body && (req.body.studentId || req.body.id)) || '').trim();
  const password = String((req.body && req.body.password) || '');
  if (id.toLowerCase() === 'admin' && password === db.config.adminPassword) {
    const u = { studentId: 'admin', name: 'Viswasai Admin', roleType: 'institute' };
    return res.json({ ok: true, user: u, student: u });
  }
  const stu = db.students.find(x => String(x.studentId).toLowerCase() === id.toLowerCase());
  if (!stu) return res.status(404).json({ ok: false, error: 'Student ID not found' });
  if (!(password === db.config.globalStudentPassword || (stu.pass && password === stu.pass))) return res.status(401).json({ ok: false, error: 'Invalid password' });
  const payload = Object.assign({ roleType: 'student' }, stu);
  res.json({ ok: true, user: payload, student: payload });
}
app.post('/api/login', handleLogin);
app.post('/api/auth/login', handleLogin);

app.get('/api/exams', (req, res) => res.json({ exams: db.exams }));
app.get('/api/exams/:code', (req, res) => {
  const ex = db.exams.find(x => String(x.code).toUpperCase() === String(req.params.code).toUpperCase());
  if (!ex) return res.status(404).json({ error: 'Exam not found' });
  res.json({ exam: ex });
});
app.post('/api/exams', (req, res) => {
  const ex = req.body; if (!ex || !ex.code) return res.status(400).json({ error: 'Exam code required' });
  const idx = db.exams.findIndex(x => String(x.code).toUpperCase() === String(ex.code).toUpperCase());
  ex.updatedAt = new Date().toISOString();
  ex.keyVersion = (idx >= 0 ? (db.exams[idx].keyVersion || 1) + 1 : 1);
  if (idx >= 0) db.exams[idx] = ex; else db.exams.unshift(ex);
  saveDB(); res.json({ ok: true, exam: ex, keyVersion: ex.keyVersion });
});

function handleHeartbeat(req, res) {
  const b = req.body || {};
  const code = String(b.code || b.examCode || 'EXAM').toUpperCase();
  const studentId = String(b.studentId || b.studentName || b.name || 'UNKNOWN');
  const sessionKey = `${code}::${studentId}`;
  const prev = db.liveSessions[sessionKey] || {};
  const answers = (b.answers && typeof b.answers === 'object') ? b.answers : (prev.answers || {});
  const session = {
    sessionKey, code, examCode: code, title: b.title || prev.title || code, studentId,
    studentName: b.studentName || b.name || prev.studentName || studentId, name: b.studentName || b.name || prev.name || studentId,
    setName: b.setName || prev.setName || 'A', currentQ: b.currentQ || prev.currentQ || 1, answers,
    currentMarks: b.currentMarks !== undefined ? Number(b.currentMarks) : (prev.currentMarks || 0),
    maxMarks: b.maxMarks !== undefined ? Number(b.maxMarks) : (prev.maxMarks || 0),
    answeredCount: b.answeredCount !== undefined ? Number(b.answeredCount) : Object.keys(answers).filter(k => answers[k] !== '' && answers[k] != null).length,
    rem: b.rem !== undefined ? Number(b.rem) : (b.remainingSec !== undefined ? Number(b.remainingSec) : (prev.rem || 0)),
    status: b.status || 'Online', forceClosed: Boolean(prev.forceClosed), allowResume: Boolean(prev.allowResume), lastSeen: Date.now()
  };
  db.liveSessions[sessionKey] = session;
  const cmd = db.liveCommands[sessionKey] || db.liveCommands[studentId] || db.liveCommands['__ALL__'] || null;
  let pendingDeltaSec = 0, forceClosed = session.forceClosed, allowResume = false;
  if (cmd) {
    if (cmd.action === 'ADJUST_TIME' || cmd.action === 'extend' || cmd.action === 'decrease') pendingDeltaSec = Number(cmd.deltaSec || 0);
    else if (cmd.action === 'SHUT_OFF' || cmd.action === 'close') { forceClosed = true; session.forceClosed = true; session.status = 'Closed'; }
    else if (cmd.action === 'resume') { forceClosed = false; allowResume = true; session.forceClosed = false; session.status = 'Online'; }
    if (db.liveCommands[sessionKey]) delete db.liveCommands[sessionKey];
    if (db.liveCommands[studentId]) delete db.liveCommands[studentId];
  }
  const ex = db.exams.find(x => String(x.code).toUpperCase() === code);
  res.json({ ok: true, pendingDeltaSec, forceClosed, allowResume, command: cmd, examKeyVersion: ex ? (ex.keyVersion || 1) : 1 });
}
app.post('/api/heartbeat', handleHeartbeat);
app.post('/api/live/heartbeat', handleHeartbeat);

function handleGetSessions(req, res) {
  const now = Date.now();
  const list = Object.values(db.liveSessions).map(s => Object.assign({}, s, {
    isOnline: (now - (s.lastSeen || 0)) < 25000 && !s.forceClosed && s.status !== 'Completed'
  })).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  res.json({ sessions: list });
}
app.get('/api/admin/sessions', handleGetSessions);
app.get('/api/live/sessions', handleGetSessions);

function handleControl(req, res) {
  const b = req.body || {};
  const key = b.sessionKey || b.targetId || (b.code && b.studentName ? `${String(b.code).toUpperCase()}::${b.studentName}` : '__ALL__');
  const action = b.action || b.act || 'ADJUST_TIME';
  const deltaSec = Number(b.deltaSec || b.delta || 0);
  db.liveCommands[key] = { action, deltaSec, issuedAt: Date.now() };
  if (db.liveSessions[key]) {
    if (action === 'close' || action === 'SHUT_OFF') { db.liveSessions[key].forceClosed = true; db.liveSessions[key].status = 'Closed'; }
    else if (action === 'resume') { db.liveSessions[key].forceClosed = false; db.liveSessions[key].status = 'Online'; }
  }
  res.json({ ok: true, queued: db.liveCommands[key], target: key });
}
app.post('/api/admin/control', handleControl);
app.post('/api/live/control', handleControl);

app.post('/api/exams/:code/calculate', (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  const examOverride = req.body && req.body.exam;
  if (examOverride && examOverride.code) {
    const idx = db.exams.findIndex(x => String(x.code).toUpperCase() === code);
    examOverride.updatedAt = new Date().toISOString();
    examOverride.keyVersion = (idx >= 0 ? (db.exams[idx].keyVersion || 1) + 1 : 1);
    if (idx >= 0) db.exams[idx] = examOverride; else db.exams.unshift(examOverride);
  }
  const exam = db.exams.find(x => String(x.code).toUpperCase() === code);
  if (!exam) return res.status(404).json({ ok: false, error: 'Exam not found on server' });
  const now = Date.now(), report = [], seenKeys = new Set();
  db.results.forEach(r => {
    if (String(r.code || '').toUpperCase() !== code) return;
    const sid = String(r.studentId || r.studentName || 'UNKNOWN');
    seenKeys.add(sid.toLowerCase());
    const amap = r.answers || {};
    if (!Object.keys(amap).length && Array.isArray(r.details)) r.details.forEach(d => { if ((d.qid || d.id) && d.chosen !== undefined && d.chosen !== '') amap[d.qid || d.id] = d.chosen; });
    const prev = Number(r.total !== undefined ? r.total : 0);
    const g = gradeAnswersForExam(exam, r.setName || 'A', amap);
    const delta = g.total - prev;
    r.previousTotal = prev; r.total = g.total; r.max = g.maxMarks; r.right = g.right; r.wrong = g.wrong; r.bonusMarks = g.bonusMarks; r.recalculatedAt = new Date().toISOString();
    report.push({ studentId: sid, studentName: r.studentName || sid, setName: r.setName || 'A', connection: 'COMPLETED', isOnline: false, attempted: g.attemptedCount, right: g.right, wrong: g.wrong, bonusMarks: g.bonusMarks, previousMarks: prev, newMarks: g.total, maxMarks: g.maxMarks, delta, note: delta !== 0 ? `Updated (${delta > 0 ? '+' : ''}${delta})` : 'No change' });
  });
  Object.values(db.liveSessions).forEach(s => {
    if (String(s.code || '').toUpperCase() !== code) return;
    const sid = String(s.studentId || s.studentName || 'UNKNOWN');
    if (seenKeys.has(sid.toLowerCase())) return;
    const isOnline = (now - (s.lastSeen || 0)) < 25000 && !s.forceClosed;
    const prev = Number(s.currentMarks || 0);
    if (!isOnline) {
      report.push({ studentId: sid, studentName: s.studentName || sid, setName: s.setName || 'A', connection: 'OFFLINE', isOnline: false, attempted: s.answeredCount || 0, right: null, wrong: null, bonusMarks: 0, previousMarks: prev, newMarks: prev, maxMarks: s.maxMarks || 0, delta: 0, note: 'Offline — cannot pull new answers' });
      return;
    }
    const g = gradeAnswersForExam(exam, s.setName || 'A', s.answers || {});
    const delta = g.total - prev;
    s.previousMarks = prev; s.currentMarks = g.total; s.maxMarks = g.maxMarks; s.answeredCount = g.attemptedCount;
    report.push({ studentId: sid, studentName: s.studentName || sid, setName: s.setName || 'A', connection: 'ONLINE', isOnline: true, attempted: g.attemptedCount, right: g.right, wrong: g.wrong, bonusMarks: g.bonusMarks, previousMarks: prev, newMarks: g.total, maxMarks: g.maxMarks, delta, rem: s.rem || 0, note: delta !== 0 ? `Live updated (${delta > 0 ? '+' : ''}${delta})` : 'Live score verified' });
  });
  saveDB();
  report.sort((a, b) => (b.newMarks || 0) - (a.newMarks || 0));
  res.json({ ok: true, code, title: exam.title || code, keyVersion: exam.keyVersion || 1, calculatedAt: new Date().toISOString(), onlineCount: report.filter(x => x.connection === 'ONLINE').length, completedCount: report.filter(x => x.connection === 'COMPLETED').length, offlineCount: report.filter(x => x.connection === 'OFFLINE').length, students: report });
});

app.get('/api/results', (req, res) => res.json({ results: db.results }));
app.post('/api/results', (req, res) => {
  const r = req.body; r.syncedAt = new Date().toISOString();
  const idx = db.results.findIndex(x => String(x.code || '').toUpperCase() === String(r.code || '').toUpperCase() && String(x.studentId || x.studentName || '').toLowerCase() === String(r.studentId || r.studentName || '').toLowerCase());
  if (idx >= 0) db.results[idx] = r; else db.results.unshift(r);
  saveDB(); res.json({ ok: true, total: db.results.length });
});
app.get('/api/practice/attempts', (req, res) => res.json({ attempts: db.practiceAttempts }));
app.post('/api/practice/attempts', (req, res) => {
  db.practiceAttempts.push(req.body);
  if (db.practiceAttempts.length > 50000) db.practiceAttempts = db.practiceAttempts.slice(-50000);
  saveDB(); res.json({ ok: true, total: db.practiceAttempts.length });
});

app.listen(PORT, () => console.log(`Viswasai Cloud Exam Server running on port ${PORT}`));
