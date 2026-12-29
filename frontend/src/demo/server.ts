/**
 * 시연 모드(VITE_DEMO=1) 전용 — 백엔드 없이 /api 를 브라우저 안에서 답한다.
 * 계산 · 규칙은 backend 서비스(StudentService · InquiryService · AppointmentService · AttemptService · DiagnosisService …)와
 * 룰(ScoringRule · DiagnosisRule · PlacementRule)을 그대로 옮긴 것이다. 백엔드 규칙을 바꾸면 이 파일도 같이 맞춘다.
 */
import {
  DEMO_PASSWORD, getDb, saveDb,
  type Appointment, type AppointmentStatus, type Attempt, type AttemptStatus, type DB, type Diagnosis, type DiagnosisStatus,
  type Enrollment, type Inquiry, type InquiryStatus, type InquiryType, type Item, type Klass, type NotificationStatus,
  type Profile, type Role, type Schedule, type Slot, type Student, type StudentStatus,
} from './db'

// ---------------------------------------------------------------- 공통

export class DemoError extends Error {
  status: number
  body: unknown
  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.status = status
    this.body = body ?? { message, fieldErrors: {} }
  }
}
const conflict = (m: string) => new DemoError(409, m)
const notFound = (m: string) => new DemoError(404, m)
const badRequest = () => new DemoError(400, '요청 형식이 올바르지 않습니다.')
const invalid = (fields: Record<string, string>) =>
  new DemoError(400, '입력값을 확인하세요.', { message: '입력값을 확인하세요.', fieldErrors: fields })

export interface DemoRequest {
  method: string
  path: string // /api/... (쿼리 포함)
  body?: unknown
}

const SESSION_KEY = 'won-lms-demo-session'
const EXPIRED_MESSAGE = '레벨테스트 계정 사용 시간이 끝났습니다. 선생님께 다시 발급받으세요.'
const ACADEMY_NAME = '한빛영어'
const ACADEMY_PHONE = '02-000-0000'
const MAX_PAGE_SIZE = 100
const MINUTE = 60_000
const DAY = 86_400_000
const KST = 9 * 3_600_000
const WEEKDAY = ['', '월', '화', '수', '목', '금', '토', '일']

const uuid = () => crypto.randomUUID()
const nowIso = () => new Date().toISOString()
const ms = (iso: string) => Date.parse(iso)
const blankToNull = (s: unknown) => (typeof s === 'string' && s.trim() !== '' ? s.trim() : null)
const isBlank = (s: unknown) => typeof s !== 'string' || s.trim() === ''
const digitsOf = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const containsCi = (field: string | null | undefined, term: string) => field != null && field.toLowerCase().includes(term.toLowerCase())
/** PostgreSQL(C 정렬) · Java String 비교와 같은 문자 코드 순 */
const cmp = (a: string | null | undefined, b: string | null | undefined) => {
  const x = a ?? ''
  const y = b ?? ''
  return x < y ? -1 : x > y ? 1 : 0
}
const clampSize = (size: number) => Math.min(Math.max(size, 1), MAX_PAGE_SIZE)

/** 한국 시각 ISO (백엔드 응답과 같은 +09:00 형식) */
function kst(iso: string | null | undefined): string | null {
  if (iso == null) return null
  const t = ms(iso)
  const d = new Date(t + KST)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const frac = d.getUTCMilliseconds() ? '.' + p(d.getUTCMilliseconds(), 3) : ''
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${frac}+09:00`
}
/** 그 시각의 한국 날짜 YYYY-MM-DD */
const seoulDate = (t: number) => new Date(t + KST).toISOString().slice(0, 10)
const todaySeoul = () => seoulDate(Date.now())
/** YYYY-MM-DD 의 한국 자정 (ms) */
const seoulMidnight = (date: string) => Date.parse(date + 'T00:00:00Z') - KST
const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)
/** ISO 요일 (1=월 … 7=일) */
const isoWeekday = (date: string) => ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1
const mondayOf = (date: string) => addDays(date, 1 - isoWeekday(date))
/** HH:mm(:ss) → HH:mm:ss */
function localTime(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = v.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?$/)
  return m ? `${m[1]}:${m[2]}:${m[3] ?? '00'}` : null
}
const shortTime = (t: string) => (t.endsWith(':00') ? t.slice(0, 5) : t)
function parseUuid(v: string | null | undefined): string {
  if (v == null || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw badRequest()
  return v.toLowerCase()
}
function optUuid(v: unknown): string | null {
  if (v == null || v === '') return null
  if (typeof v !== 'string') throw badRequest()
  return parseUuid(v)
}
function parseInstant(v: unknown): string | null {
  if (v == null) return null
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/.test(v) || Number.isNaN(Date.parse(v))) throw badRequest()
  return new Date(Date.parse(v)).toISOString()
}
function parseDate(v: unknown): string | null {
  if (v == null || v === '') return null
  if (typeof v !== 'string' || !ISO_DATE.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) throw badRequest()
  return v
}
const ISO_DATE = /^\d{4}-\d\d-\d\d$/
function parseEnum<T extends string>(v: unknown, values: readonly T[]): T | null {
  if (v == null || v === '') return null
  if (typeof v !== 'string' || !values.includes(v as T)) throw badRequest()
  return v as T
}
const STUDENT_STATUSES = ['consulting', 'test_scheduled', 'enrolled', 'paused', 'withdrawn'] as const
const INQUIRY_TYPES = ['consult', 'level_test'] as const
const INQUIRY_STATUSES = ['received', 'contacted', 'scheduled', 'completed', 'canceled'] as const
const APPOINTMENT_STATUSES = ['scheduled', 'done', 'canceled', 'no_show'] as const
const ATTEMPT_STATUSES = ['issued', 'in_progress', 'submitted', 'graded'] as const
const NOTIFICATION_STATUSES = ['queued', 'sending', 'succeeded', 'failed'] as const
const ROLE_ORDER: Role[] = ['owner', 'counselor', 'teacher', 'student', 'test_taker']

function sixDigits(): string {
  const b = new Uint32Array(1)
  crypto.getRandomValues(b)
  return String(b[0] % 1_000_000).padStart(6, '0')
}

const profileById = (db: DB, id: string | null | undefined) => (id == null ? undefined : db.profiles.find((p) => p.id === id))
const nameOf = (db: DB, id: string | null | undefined) => profileById(db, id)?.name ?? null
const studentById = (db: DB, id: string | null | undefined) => (id == null ? undefined : db.students.find((s) => s.id === id))
const classById = (db: DB, id: string | null | undefined) => (id == null ? undefined : db.classes.find((c) => c.id === id))

function audit(db: DB, actorId: string | null, action: string, table: string, recordId: string | null,
  before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  const id = db.audit_logs.reduce((m, a) => Math.max(m, a.id), 0) + 1
  db.audit_logs.push({ id, actor_id: actorId, action, table_name: table, record_id: recordId, before, after, created_at: nowIso() })
}

/** 01012345678 / 010-1234-5678 → 010-1234-5678 */
function normalizePhone(phone: string): string {
  const d = digitsOf(phone)
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
}
const PHONE = /^01[016789]-?\d{3,4}-?\d{4}$/
const PHONE_MSG = '휴대폰 번호 형식이 올바르지 않습니다. (예: 010-1234-5678)'

// ---------------------------------------------------------------- 로그인 (SecurityConfig · ProfileUserDetailsService · TestAccountExpiryFilter)

interface Session { profileId: string }
const session = (): Session | null => {
  try {
    const v = sessionStorage.getItem(SESSION_KEY)
    return v ? (JSON.parse(v) as Session) : null
  } catch {
    return null
  }
}
const setSession = (s: Session | null) => (s ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)) : sessionStorage.removeItem(SESSION_KEY))
const me = (p: Profile) => ({ id: p.id, loginId: p.login_id, name: p.name, role: p.role })

function login(db: DB, body: unknown) {
  const form = (body ?? {}) as Record<string, string>
  const loginId = (form.loginId ?? '').trim().toLowerCase()
  const fail = (message: string) => new DemoError(401, message, { message })
  const p = db.profiles.find((x) => x.login_id.toLowerCase() === loginId)
  if (!p) throw fail('아이디 또는 비밀번호가 올바르지 않습니다.')
  if (!p.active) throw fail('사용이 중지된 계정입니다.')
  if (p.expires_at != null && Date.now() >= ms(p.expires_at)) throw fail(EXPIRED_MESSAGE)
  if ((db.demo.passwords[p.id] ?? DEMO_PASSWORD) !== form.password) throw fail('아이디 또는 비밀번호가 올바르지 않습니다.')
  p.last_login_at = nowIso()
  setSession({ profileId: p.id })
  return me(p)
}

/** 로그인한 사용자. 레벨테스트 계정은 매 요청 기한 확인 */
function currentUser(db: DB): Profile | null {
  const s = session()
  if (!s) return null
  const p = profileById(db, s.profileId)
  if (!p) {
    setSession(null)
    return null
  }
  if (p.role === 'test_taker' && p.expires_at != null && Date.now() >= ms(p.expires_at)) {
    setSession(null)
    throw new DemoError(401, EXPIRED_MESSAGE, { message: EXPIRED_MESSAGE })
  }
  return p
}

/** 경로별 역할 (SecurityConfig 와 같은 순서) */
function authorize(method: string, p: string, user: Profile | null) {
  if (p === '/api/health' || p.startsWith('/api/public/') || p === '/api/public' || p.startsWith('/api/r/')) return
  if (p === '/api/auth/login') return
  const need = (roles: Role[]) => {
    if (!user) throw new DemoError(401, '로그인이 필요합니다.', null)
    if (!roles.includes(user.role)) throw new DemoError(403, '권한이 없습니다.', { message: '이 화면을 쓸 권한이 없습니다.' })
  }
  const ownerOnly =
    (method === 'POST' && (/^\/api\/admin\/classes(\/.*)?$/.test(p) || /^\/api\/admin\/students\/[^/]+\/enrollments(\/.*)?$/.test(p)))
    || (method === 'PUT' && (/^\/api\/admin\/classes\/.+$/.test(p) || /^\/api\/admin\/students\/[^/]+\/enrollments\/.+$/.test(p)))
    || (method === 'POST' && /^\/api\/admin\/diagnoses\/[^/]+\/approve$/.test(p))
  if (ownerOnly) return need(['owner'])
  if (p.startsWith('/api/admin/')) return need(['owner', 'counselor'])
  if (p.startsWith('/api/t/')) return need(['teacher', 'owner'])
  if (p === '/api/s/attempts' || p.startsWith('/api/s/attempts/')) return need(['student', 'test_taker'])
  if (p.startsWith('/api/s/')) return need(['student'])
  if (!user) throw new DemoError(401, '로그인이 필요합니다.', null)
}

// ---------------------------------------------------------------- 반 (ClassRepository · ClassService)

interface SlotView { weekday: number; startTime: string; endTime: string }
function schedulesOf(db: DB, classId: string): SlotView[] {
  return db.class_schedules.filter((s) => s.class_id === classId)
    .sort((a, b) => a.weekday - b.weekday || cmp(a.start_time, b.start_time))
    .map((s) => ({ weekday: s.weekday, startTime: s.start_time, endTime: s.end_time }))
}
const currentEnrollments = (db: DB, classId: string) => db.enrollments.filter((e) => e.class_id === classId && e.end_date == null)

function classSummary(db: DB, c: Klass) {
  return {
    id: c.id, name: c.name, level: c.level, teacherId: c.teacher_id, teacherName: nameOf(db, c.teacher_id),
    capacity: c.capacity, active: c.active, schedules: schedulesOf(db, c.id), studentCount: currentEnrollments(db, c.id).length,
  }
}
function classList(db: DB, all: boolean) {
  return db.classes.filter((c) => all || c.active)
    .sort((a, b) => Number(b.active) - Number(a.active) || cmp(a.level, b.level) || cmp(a.name, b.name))
    .map((c) => classSummary(db, c))
}
function classDetail(db: DB, id: string) {
  const c = classById(db, id)
  if (!c) throw notFound('반을 찾을 수 없습니다.')
  const students = currentEnrollments(db, id).map((e) => ({ e, s: studentById(db, e.student_id)! }))
    .sort((a, b) => cmp(a.s.name, b.s.name) || cmp(a.s.student_code, b.s.student_code))
    .map(({ e, s }) => ({ enrollmentId: e.id, studentId: s.id, studentCode: s.student_code, name: s.name, school: s.school,
      grade: s.grade, status: s.status, startDate: e.start_date }))
  return { info: classSummary(db, c), students }
}
const staffOption = (p: Profile) => ({ id: p.id, name: p.name, role: p.role })
const teachers = (db: DB) => db.profiles.filter((p) => p.role === 'teacher' && p.active).sort((a, b) => cmp(a.name, b.name)).map(staffOption)
const levels = (db: DB) => [...new Set(db.classes.map((c) => c.level))].sort(cmp)

const describeSlot = (s: SlotView) => `${WEEKDAY[s.weekday]} ${shortTime(s.startTime)}~${shortTime(s.endTime)}`
const overlaps = (a: SlotView, b: SlotView) => a.weekday === b.weekday && a.startTime < b.endTime && b.startTime < a.endTime

interface ClassReq { name: string; level: string; teacherId: string | null; capacity: number | null; active: boolean; schedules: SlotView[] }
function readClassReq(body: unknown): ClassReq {
  const b = (body ?? {}) as Record<string, unknown>
  const f: Record<string, string> = {}
  if (isBlank(b.name)) f.name = '반 이름을 입력하세요.'
  else if ((b.name as string).length > 30) f.name = '30자 이내로 입력하세요.'
  if (isBlank(b.level)) f.level = '레벨을 입력하세요.'
  else if ((b.level as string).length > 10) f.level = '10자 이내로 입력하세요.'
  if (b.capacity != null) {
    if (typeof b.capacity !== 'number' || !Number.isInteger(b.capacity)) throw badRequest()
    if (b.capacity < 1) f.capacity = '정원은 1명 이상입니다.'
    else if (b.capacity > 200) f.capacity = '정원은 200명 이하입니다.'
  }
  const raw = b.schedules
  if (raw == null) f.schedules = '수업 시간을 입력하세요.'
  else if (!Array.isArray(raw)) throw badRequest()
  else if (raw.length > 14) f.schedules = '수업 시간은 14개까지 넣을 수 있습니다.'
  const schedules: SlotView[] = []
  ;(Array.isArray(raw) ? raw : []).forEach((s: Record<string, unknown>, i) => {
    const wd = s?.weekday
    if (typeof wd !== 'number' || !Number.isInteger(wd)) throw badRequest()
    if (wd < 1 || wd > 7) f[`schedules[${i}].weekday`] = '요일이 올바르지 않습니다.'
    const st = s.startTime == null ? null : localTime(s.startTime)
    const et = s.endTime == null ? null : localTime(s.endTime)
    if (s.startTime != null && st == null) throw badRequest()
    if (s.endTime != null && et == null) throw badRequest()
    if (st == null) f[`schedules[${i}].startTime`] = '시작 시각을 입력하세요.'
    if (et == null) f[`schedules[${i}].endTime`] = '끝 시각을 입력하세요.'
    schedules.push({ weekday: wd, startTime: st ?? '', endTime: et ?? '' })
  })
  if (Object.keys(f).length) throw invalid(f)
  return { name: b.name as string, level: b.level as string, teacherId: optUuid(b.teacherId), capacity: (b.capacity as number) ?? null,
    active: b.active === true, schedules }
}

function validateClass(db: DB, req: ClassReq, exceptId: string | null): SlotView[] {
  const name = req.name.trim()
  if (db.classes.some((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== exceptId)) {
    throw conflict(`'${name}' 반이 이미 있습니다. 다른 이름을 쓰세요.`)
  }
  if (req.teacherId != null && !db.profiles.some((p) => p.id === req.teacherId && p.role === 'teacher' && p.active)) {
    throw conflict('담당 강사로 고를 수 없는 계정입니다.')
  }
  const slots = [...req.schedules].sort((a, b) => a.weekday - b.weekday || cmp(a.startTime, b.startTime))
  slots.forEach((s, i) => {
    if (!(s.endTime > s.startTime)) throw conflict(describeSlot(s) + ': 끝 시각이 시작 시각보다 늦어야 합니다.')
    if (i > 0 && overlaps(slots[i - 1], s)) throw conflict(`${describeSlot(slots[i - 1])}과 ${describeSlot(s)} 수업 시간이 겹칩니다.`)
  })
  if (req.teacherId != null && req.active) {
    for (const other of db.classes.filter((c) => c.teacher_id === req.teacherId && c.active && c.id !== exceptId)) {
      for (const o of db.class_schedules.filter((x) => x.class_id === other.id)) {
        const ov = { weekday: o.weekday, startTime: o.start_time, endTime: o.end_time }
        for (const s of slots) {
          if (overlaps(ov, s)) throw conflict(`담당 강사가 같은 시간에 '${other.name}' 반 수업이 있습니다 (${describeSlot(ov)}).`)
        }
      }
    }
  }
  return slots
}
function replaceSchedules(db: DB, classId: string, slots: SlotView[]) {
  db.class_schedules = db.class_schedules.filter((s) => s.class_id !== classId)
  for (const s of slots) db.class_schedules.push({ id: uuid(), class_id: classId, weekday: s.weekday, start_time: s.startTime, end_time: s.endTime })
}
function createClass(db: DB, req: ClassReq, actor: string) {
  const name = req.name.trim()
  const slots = validateClass(db, req, null)
  if (!req.active) throw conflict('새 반은 운영 중으로 만들어야 합니다.')
  const id = uuid()
  const now = nowIso()
  db.classes.push({ id, name, level: req.level.trim().toUpperCase(), teacher_id: req.teacherId, capacity: req.capacity, active: true,
    created_at: now, updated_at: now })
  replaceSchedules(db, id, slots)
  audit(db, actor, 'create', 'classes', id, null, { name })
  return classDetail(db, id)
}
function updateClass(db: DB, id: string, req: ClassReq, actor: string) {
  const c = classById(db, id)
  if (!c) throw notFound('반을 찾을 수 없습니다.')
  const slots = validateClass(db, req, id)
  const current = currentEnrollments(db, id).length
  if (!req.active && current > 0) throw conflict(`수강 중인 학생 ${current}명이 있어 운영 종료할 수 없습니다. 학생 반 소속을 먼저 종료하세요.`)
  if (req.capacity != null && req.capacity < current) throw conflict(`지금 학생이 ${current}명이라 정원을 ${req.capacity}명으로 줄일 수 없습니다.`)
  const before = { name: c.name, level: c.level, active: c.active, teacherId: String(c.teacher_id), capacity: String(c.capacity) }
  Object.assign(c, { name: req.name.trim(), level: req.level.trim().toUpperCase(), teacher_id: req.teacherId, capacity: req.capacity,
    active: req.active, updated_at: nowIso() })
  replaceSchedules(db, id, slots)
  audit(db, actor, 'update', 'classes', id, before, { name: c.name, level: c.level, active: c.active, teacherId: String(c.teacher_id),
    capacity: String(c.capacity), schedules: slots.map(describeSlot) })
  return classDetail(db, id)
}

// ---------------------------------------------------------------- 공개 강의 소개 (CourseRepository)

function courses(db: DB) {
  const classes = db.classes.filter((c) => c.active).sort((a, b) => cmp(a.level, b.level) || cmp(a.name, b.name))
  const curriculum = [...db.curriculum_items].sort((a, b) => cmp(a.level, b.level) || a.seq - b.seq)
  const codes = [...new Set([...classes.map((c) => c.level), ...curriculum.map((c) => c.level)])].sort(cmp)
  return codes.map((level) => ({
    level,
    classes: classes.filter((c) => c.level === level).map((c) => ({ name: c.name, capacity: c.capacity, schedules: schedulesOf(db, c.id) })),
    curriculum: curriculum.filter((i) => i.level === level).map((i) => ({ seq: i.seq, title: i.title, description: i.description })),
  }))
}

// ---------------------------------------------------------------- 학생 (StudentRepository · StudentService · StudentAccountService)

const STATUS_LABEL: Record<string, string> = { consulting: '상담중', test_scheduled: '테스트예정', enrolled: '재원', paused: '휴원', withdrawn: '퇴원' }
const statusLabel = (s: unknown) => (s == null ? '-' : STATUS_LABEL[s as string] ?? String(s))
const APPOINTMENT_LABEL: Record<AppointmentStatus, string> = { scheduled: '예약', done: '완료', canceled: '취소', no_show: '불참' }

function studentMatches(s: Student, q: string | null, status: StudentStatus | null) {
  if (status != null && s.status !== status) return false
  if (q != null && q.trim() !== '') {
    const term = q.trim()
    let hit = containsCi(s.name, term) || containsCi(s.student_code, term) || containsCi(s.school, term)
    const digits = digitsOf(term)
    if (digits.length >= 4) hit ||= s.parent_phone != null && digitsOf(s.parent_phone).includes(digits)
    if (!hit) return false
  }
  return true
}
function currentClassNames(db: DB, studentId: string) {
  return db.enrollments.filter((e) => e.student_id === studentId && e.end_date == null).map((e) => classById(db, e.class_id)!.name).sort(cmp)
}
function searchStudents(db: DB, q: string | null, status: StudentStatus | null, page: number, size: number) {
  const s2 = clampSize(size)
  const p2 = Math.max(page, 0)
  const rows = db.students.filter((s) => studentMatches(s, q, status)).sort((a, b) => cmp(a.name, b.name) || cmp(a.student_code, b.student_code))
  return {
    items: rows.slice(p2 * s2, p2 * s2 + s2).map((s) => ({
      id: s.id, studentCode: s.student_code, name: s.name, school: s.school, grade: s.grade, status: s.status,
      parentPhone: s.parent_phone, classes: currentClassNames(db, s.id),
    })),
    total: rows.length, page: p2, size: s2,
  }
}

const TIMELINE_KINDS = ['created', 'inquiry', 'note', 'appointment', 'level_test', 'enrollment_start', 'enrollment_end', 'status_change', 'diagnosis']
interface Event { kind: string; at: string; title: string; detail: string | null; actorName: string | null; refId: string | null }
const plain = (n: number) => String(Number(n.toFixed(2)))

function timeline(db: DB, s: Student): Event[] {
  const id = s.id
  const ev: Event[] = [{ kind: 'created', at: s.created_at, title: '학생 등록', detail: null, actorName: null, refId: null }]
  const myInquiries = db.inquiries.filter((q) => q.student_id === id)
  for (const q of myInquiries) {
    ev.push({ kind: 'inquiry', at: q.created_at, title: `${q.type === 'level_test' ? '레벨테스트' : '상담'} 신청 (${q.applicant_name})`,
      detail: q.message, actorName: null, refId: q.id })
  }
  for (const n of db.consult_notes.filter((x) => x.student_id === id)) {
    if (!profileById(db, n.author_id)) continue
    ev.push({ kind: 'note', at: n.created_at, title: '상담 기록', detail: n.content, actorName: nameOf(db, n.author_id), refId: n.inquiry_id })
  }
  const inqIds = new Set(myInquiries.map((q) => q.id))
  for (const a of db.consult_appointments.filter((x) => x.student_id === id || (x.inquiry_id != null && inqIds.has(x.inquiry_id)))) {
    ev.push({ kind: 'appointment', at: a.starts_at, title: `${a.title} · ${APPOINTMENT_LABEL[a.status]}`, detail: a.memo,
      actorName: nameOf(db, a.counselor_id), refId: a.id })
  }
  for (const a of db.attempts.filter((x) => x.student_id === id)) {
    const title = db.tests.find((t) => t.id === a.test_id)!.title
    ev.push({ kind: 'level_test', at: a.created_at, title: title + ' 발급', detail: null, actorName: nameOf(db, a.issued_by), refId: a.id })
    if (a.submitted_at != null) {
      const result = a.status === 'graded' ? `${plain(a.score!)} / ${plain(a.max_score!)}점` : '서술형 채점 대기'
      ev.push({ kind: 'level_test', at: a.submitted_at, title: `${title} 제출 · ${result}`, detail: null, actorName: null, refId: a.id })
    }
  }
  for (const d of db.diagnoses.filter((x) => x.student_id === id)) {
    const a = db.attempts.find((x) => x.id === d.attempt_id)
    if (!a) continue
    const name = db.tests.find((t) => t.id === a.test_id)!.title + ' 진단서' + (d.version > 1 ? ' v' + d.version : '')
    ev.push({ kind: 'diagnosis', at: d.created_at, title: name + ' 초안', detail: null, actorName: null, refId: d.id })
    if (d.approved_at != null) ev.push({ kind: 'diagnosis', at: d.approved_at, title: name + ' 승인', detail: null, actorName: nameOf(db, d.approved_by), refId: d.id })
  }
  for (const e of db.enrollments.filter((x) => x.student_id === id)) {
    const c = classById(db, e.class_id)!
    const startAt = seoulDate(ms(e.created_at)) === e.start_date ? e.created_at : new Date(seoulMidnight(e.start_date)).toISOString()
    ev.push({ kind: 'enrollment_start', at: startAt, title: c.name + ' 반 수업 시작', detail: null, actorName: null, refId: null })
    if (e.end_date != null) {
      ev.push({ kind: 'enrollment_end', at: new Date(seoulMidnight(e.end_date)).toISOString(), title: c.name + ' 반 소속 종료',
        detail: null, actorName: null, refId: null })
    }
  }
  for (const l of db.audit_logs.filter((x) => x.table_name === 'students' && x.record_id === id && x.action === 'status_change')) {
    ev.push({ kind: 'status_change', at: l.created_at, title: `상태 변경: ${statusLabel(l.before?.status)} → ${statusLabel(l.after?.status)}`,
      detail: null, actorName: nameOf(db, l.actor_id), refId: null })
  }
  ev.sort((a, b) => ms(b.at) - ms(a.at) || TIMELINE_KINDS.indexOf(b.kind) - TIMELINE_KINDS.indexOf(a.kind))
  return ev.map((e) => ({ ...e, at: kst(e.at)! }))
}

function studentEnrollments(db: DB, studentId: string) {
  const rows = db.enrollments.filter((e) => e.student_id === studentId).map((e) => ({ e, c: classById(db, e.class_id)! }))
  rows.sort((a, b) => {
    const an = a.e.end_date == null ? 1 : 0
    const bn = b.e.end_date == null ? 1 : 0
    if (an !== bn) return bn - an
    if (a.e.end_date !== b.e.end_date) return cmp(b.e.end_date, a.e.end_date)
    return cmp(a.e.start_date, b.e.start_date) || cmp(a.c.name, b.c.name)
  })
  return rows.map(({ e, c }) => ({ id: e.id, classId: c.id, className: c.name, level: c.level, teacherName: nameOf(db, c.teacher_id),
    schedules: schedulesOf(db, c.id), startDate: e.start_date, endDate: e.end_date }))
}

function studentDetail(db: DB, id: string) {
  const s = studentById(db, id)
  if (!s) throw notFound('학생을 찾을 수 없습니다.')
  return {
    id: s.id, studentCode: s.student_code, name: s.name, school: s.school, grade: s.grade, parentName: s.parent_name,
    parentPhone: s.parent_phone, status: s.status, memo: s.memo, loginId: profileById(db, s.profile_id)?.login_id ?? null,
    createdAt: kst(s.created_at), updatedAt: kst(s.updated_at), enrollments: studentEnrollments(db, id), timeline: timeline(db, s),
  }
}

interface StudentReq { name: string; school: string | null; grade: string | null; parentName: string | null; parentPhone: string | null;
  status: StudentStatus | null; memo: string | null }
function readStudentReq(body: unknown): StudentReq {
  const b = (body ?? {}) as Record<string, unknown>
  const f: Record<string, string> = {}
  const max = (k: string, n: number) => {
    if (b[k] != null && typeof b[k] !== 'string') throw badRequest()
    if (typeof b[k] === 'string' && (b[k] as string).length > n) f[k] = `${n}자 이내로 입력하세요.`
  }
  if (isBlank(b.name)) f.name = '학생 이름을 입력하세요.'
  max('name', 30); max('school', 40); max('grade', 10); max('parentName', 30); max('memo', 2000)
  if (b.parentPhone != null) {
    if (typeof b.parentPhone !== 'string') throw badRequest()
    if (b.parentPhone !== '' && !PHONE.test(b.parentPhone)) f.parentPhone = PHONE_MSG
  }
  const status = parseEnum(b.status, STUDENT_STATUSES)
  if (Object.keys(f).length) throw invalid(f)
  return { name: b.name as string, school: (b.school as string) ?? null, grade: (b.grade as string) ?? null,
    parentName: (b.parentName as string) ?? null, parentPhone: (b.parentPhone as string) ?? null, status, memo: (b.memo as string) ?? null }
}
const phoneOrNull = (p: string | null) => (p == null || p.trim() === '' ? null : normalizePhone(p))

function nextStudentCode(db: DB) {
  db.demo.studentSeq += 1
  return 'S-' + String(db.demo.studentSeq).padStart(4, '0')
}
function insertStudent(db: DB, v: Partial<Student> & { name: string; status: StudentStatus }): Student {
  const now = nowIso()
  const s: Student = { id: uuid(), student_code: nextStudentCode(db), school: null, grade: null, parent_name: null, parent_phone: null,
    profile_id: null, memo: null, created_at: now, updated_at: now, ...v }
  db.students.push(s)
  return s
}

function createStudent(db: DB, req: StudentReq, actor: string) {
  const status = req.status ?? 'consulting'
  if (status === 'enrolled' || status === 'paused') throw conflict('재원·휴원 상태는 반에 넣으면서 정합니다. 상담중·테스트예정으로 등록하세요.')
  const s = insertStudent(db, { name: req.name.trim(), school: blankToNull(req.school), grade: blankToNull(req.grade),
    parent_name: blankToNull(req.parentName), parent_phone: phoneOrNull(req.parentPhone), status, memo: blankToNull(req.memo) })
  audit(db, actor, 'create', 'students', s.id, null, { name: req.name.trim(), status })
  return studentDetail(db, s.id)
}

const hasCurrentClass = (db: DB, studentId: string) => db.enrollments.some((e) => e.student_id === studentId && e.end_date == null)
function changeStudentStatus(db: DB, s: Student, from: StudentStatus, to: StudentStatus, actor: string) {
  if (to === 'enrolled' && !hasCurrentClass(db, s.id)) throw conflict("재원은 반에 넣으면 자동으로 바뀝니다. '반에 넣기'를 쓰세요.")
  if (to === 'withdrawn') {
    const today = todaySeoul()
    let ended = 0
    for (const e of db.enrollments.filter((x) => x.student_id === s.id && x.end_date == null)) {
      e.end_date = today > e.start_date ? today : e.start_date
      ended++
    }
    if (ended > 0) audit(db, actor, 'end_with_withdraw', 'enrollments', s.id, null, { count: ended })
  }
  s.status = to
  s.updated_at = nowIso()
  audit(db, actor, 'status_change', 'students', s.id, { status: from }, { status: to })
}

function updateStudent(db: DB, id: string, req: StudentReq, actor: string) {
  const s = studentById(db, id)
  if (!s) throw notFound('학생을 찾을 수 없습니다.')
  const from = s.status
  const to = req.status ?? from
  const before = { name: s.name, school: s.school, grade: s.grade, parentName: s.parent_name, parentPhone: s.parent_phone }
  Object.assign(s, { name: req.name.trim(), school: blankToNull(req.school), grade: blankToNull(req.grade), parent_name: blankToNull(req.parentName),
    parent_phone: phoneOrNull(req.parentPhone), memo: blankToNull(req.memo), updated_at: nowIso() })
  audit(db, actor, 'update', 'students', id, before, { name: s.name })
  if (to !== from) changeStudentStatus(db, s, from, to, actor)
  return studentDetail(db, id)
}

function readNote(body: unknown): string {
  const c = ((body ?? {}) as Record<string, unknown>).content
  if (c != null && typeof c !== 'string') throw badRequest()
  if (isBlank(c)) throw invalid({ content: '내용을 입력하세요.' })
  if ((c as string).length > 2000) throw invalid({ content: '2000자 이내로 입력하세요.' })
  return (c as string).trim()
}
function addStudentNote(db: DB, id: string, content: string, actor: string) {
  if (!studentById(db, id)) throw notFound('학생을 찾을 수 없습니다.')
  db.consult_notes.push({ id: uuid(), inquiry_id: null, student_id: id, author_id: actor, content, created_at: nowIso() })
  return studentDetail(db, id)
}

function enroll(db: DB, id: string, classId: string, startDate: string | null, actor: string) {
  const s = studentById(db, id)
  if (!s) throw notFound('학생을 찾을 수 없습니다.')
  const c = classById(db, classId)
  if (!c) throw notFound('반을 찾을 수 없습니다.')
  if (!c.active) throw conflict('운영 종료한 반에는 넣을 수 없습니다.')
  if (db.enrollments.some((e) => e.student_id === id && e.class_id === classId && e.end_date == null)) throw conflict(`이미 '${c.name}' 반 학생입니다.`)
  const current = currentEnrollments(db, classId).length
  if (c.capacity != null && current >= c.capacity) throw conflict(`'${c.name}' 반 정원(${c.capacity}명)이 찼습니다.`)
  const start = startDate ?? todaySeoul()
  const e: Enrollment = { id: uuid(), student_id: id, class_id: classId, start_date: start, end_date: null, created_by: actor, created_at: nowIso() }
  db.enrollments.push(e)
  audit(db, actor, 'create', 'enrollments', e.id, null, { studentId: id, classId, startDate: start })
  if (s.status !== 'enrolled') changeStudentStatus(db, s, s.status, 'enrolled', actor)
  return studentDetail(db, id)
}

function endEnrollment(db: DB, id: string, enrollmentId: string, endDate: string | null, actor: string) {
  if (!studentById(db, id)) throw notFound('학생을 찾을 수 없습니다.')
  const e = db.enrollments.find((x) => x.id === enrollmentId && x.student_id === id)
  if (!e) throw notFound('반 소속을 찾을 수 없습니다.')
  if (e.end_date != null) throw conflict('이미 종료된 반 소속입니다.')
  const end = endDate ?? todaySeoul()
  if (end < e.start_date) throw conflict(`종료일은 시작일(${e.start_date}) 이후여야 합니다.`)
  e.end_date = end
  audit(db, actor, 'end', 'enrollments', enrollmentId, null, { endDate: end })
  return studentDetail(db, id)
}

function resetStudentPassword(db: DB, id: string, actor: string) {
  const s = studentById(db, id)
  if (!s) throw notFound('학생을 찾을 수 없습니다.')
  const password = sixDigits()
  if (s.profile_id == null) {
    const now = nowIso()
    const p: Profile = { id: uuid(), login_id: s.student_code, role: 'student', name: s.name, phone: null, active: true,
      last_login_at: null, created_at: now, updated_at: now, expires_at: null }
    db.profiles.push(p)
    db.demo.passwords[p.id] = password
    s.profile_id = p.id
    audit(db, actor, 'create_student_account', 'profiles', p.id, null, { studentId: s.id })
    return { loginId: s.student_code, initialPassword: password }
  }
  const p = profileById(db, s.profile_id)!
  db.demo.passwords[p.id] = password
  p.active = true
  p.updated_at = nowIso()
  audit(db, actor, 'reset_password', 'profiles', p.id, null, { studentId: s.id })
  return { loginId: p.login_id, initialPassword: password }
}

// ---------------------------------------------------------------- 접수 (InquiryRepository · InquiryService)

const TRANSITIONS: Record<InquiryStatus, InquiryStatus[]> = {
  received: ['contacted', 'scheduled', 'canceled'],
  contacted: ['scheduled', 'canceled'],
  scheduled: ['completed', 'contacted', 'canceled'],
  completed: [],
  canceled: ['received'],
}
const INQUIRY_LABEL: Record<InquiryStatus, string> = { received: '접수', contacted: '연락완료', scheduled: '예약확정', completed: '완료', canceled: '취소' }

function inquiryMatches(q: Inquiry, term: string | null, status: InquiryStatus | null, type: InquiryType | null) {
  if (status != null && q.status !== status) return false
  if (type != null && q.type !== type) return false
  if (term != null && term.trim() !== '') {
    const t = term.trim()
    let hit = containsCi(q.student_name, t) || containsCi(q.applicant_name, t) || containsCi(q.school, t)
    const d = digitsOf(t)
    if (d.length >= 4) hit ||= digitsOf(q.applicant_phone).includes(d)
    if (!hit) return false
  }
  return true
}
const slotsOf = (q: Inquiry) => q.preferred_slots.map((s) => ({ date: s.date, time: s.time }))
function inquirySummary(q: Inquiry) {
  return { id: q.id, type: q.type, status: q.status, applicantName: q.applicant_name, applicantPhone: q.applicant_phone,
    studentName: q.student_name, school: q.school, grade: q.grade, preferredSlots: slotsOf(q), studentId: q.student_id, createdAt: kst(q.created_at) }
}
function searchInquiries(db: DB, term: string | null, status: InquiryStatus | null, type: InquiryType | null, page: number, size: number) {
  const s2 = clampSize(size)
  const p2 = Math.max(page, 0)
  const rows = db.inquiries.filter((q) => inquiryMatches(q, term, status, type)).sort((a, b) => ms(b.created_at) - ms(a.created_at) || cmp(a.id, b.id))
  return { items: rows.slice(p2 * s2, p2 * s2 + s2).map(inquirySummary), total: rows.length, page: p2, size: s2 }
}
function inquiryCounts(db: DB, term: string | null, type: InquiryType | null) {
  const rows = db.inquiries.filter((q) => inquiryMatches(q, term, null, type))
  const n = (s: InquiryStatus) => rows.filter((q) => q.status === s).length
  return { received: n('received'), contacted: n('contacted'), scheduled: n('scheduled'), completed: n('completed'), canceled: n('canceled') }
}
function linkedStudent(db: DB, s: Student) {
  return { id: s.id, studentCode: s.student_code, name: s.name, school: s.school, grade: s.grade, status: s.status,
    loginId: profileById(db, s.profile_id)?.login_id ?? null }
}
function similarStudents(db: DB, q: Inquiry) {
  const digits = digitsOf(q.applicant_phone)
  return db.students
    .filter((s) => (s.parent_phone != null && digitsOf(s.parent_phone) === digits) || (s.name === q.student_name && (q.school == null || s.school === q.school)))
    .sort((a, b) => Number(b.name === q.student_name) - Number(a.name === q.student_name) || cmp(a.student_code, b.student_code))
    .slice(0, 5).map((s) => linkedStudent(db, s))
}
function inquiryDetail(db: DB, id: string) {
  const q = db.inquiries.find((x) => x.id === id)
  if (!q) throw notFound('접수를 찾을 수 없습니다.')
  const st = studentById(db, q.student_id)
  return {
    id: q.id, type: q.type, status: q.status, applicantName: q.applicant_name, applicantPhone: q.applicant_phone, studentName: q.student_name,
    school: q.school, grade: q.grade, preferredSlots: slotsOf(q), message: q.message, createdAt: kst(q.created_at), updatedAt: kst(q.updated_at),
    nextStatuses: TRANSITIONS[q.status], student: st ? linkedStudent(db, st) : null, similarStudents: st ? [] : similarStudents(db, q),
    notes: db.consult_notes.filter((n) => n.inquiry_id === id && profileById(db, n.author_id))
      .sort((a, b) => ms(b.created_at) - ms(a.created_at))
      .map((n) => ({ id: n.id, content: n.content, authorName: nameOf(db, n.author_id), createdAt: kst(n.created_at) })),
    appointments: appointmentsWhere(db, (a) => a.inquiry_id === id),
    levelTests: attemptSummaries(db, (a) => a.inquiry_id === id).sort((a, b) => ms(b.created_at) - ms(a.created_at)).map((x) => x.view),
  }
}

function createInquiry(db: DB, body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>
  const f: Record<string, string> = {}
  const str = (k: string) => {
    if (b[k] != null && typeof b[k] !== 'string') throw badRequest()
    return b[k] as string | undefined
  }
  const type = parseEnum(b.type, INQUIRY_TYPES)
  if (type == null) f.type = '신청 종류를 선택하세요.'
  const an = str('applicantName'), ap = str('applicantPhone'), sn = str('studentName'), sc = str('school'), gr = str('grade'), msg = str('message')
  if (isBlank(an)) f.applicantName = '신청자 이름을 입력하세요.'
  else if (an!.length > 30) f.applicantName = '30자 이내로 입력하세요.'
  if (isBlank(ap)) f.applicantPhone = '연락처를 입력하세요.'
  else if (!PHONE.test(ap!)) f.applicantPhone = PHONE_MSG
  if (isBlank(sn)) f.studentName = '학생 이름을 입력하세요.'
  else if (sn!.length > 30) f.studentName = '30자 이내로 입력하세요.'
  if (sc != null && sc.length > 40) f.school = '40자 이내로 입력하세요.'
  if (gr != null && gr.length > 10) f.grade = '크기가 0에서 10 사이여야 합니다'
  if (msg != null && msg.length > 1000) f.message = '1000자 이내로 입력하세요.'
  const raw = b.preferredSlots
  if (raw != null && !Array.isArray(raw)) throw badRequest()
  const slots: Slot[] = []
  if (raw == null || raw.length < 1 || raw.length > 3) f.preferredSlots = '희망 일정을 1~3개 선택하세요.'
  ;((raw as Record<string, unknown>[]) ?? []).forEach((s, i) => {
    const date = parseDate(s?.date)
    if (date == null) f[`preferredSlots[${i}].date`] = '날짜를 선택하세요.'
    if (s?.time == null) f[`preferredSlots[${i}].time`] = '시간을 선택하세요.'
    else if (typeof s.time !== 'string') throw badRequest()
    else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) f[`preferredSlots[${i}].time`] = '시간 형식이 올바르지 않습니다.'
    slots.push({ date: date ?? '', time: (s?.time as string) ?? '' })
  })
  if (b.privacyAgreed != null && typeof b.privacyAgreed !== 'boolean') throw badRequest()
  if (b.privacyAgreed !== true) f.privacyAgreed = '개인정보 수집·이용에 동의해야 신청할 수 있습니다.'
  if (Object.keys(f).length) throw invalid(f)
  const now = nowIso()
  const id = uuid()
  db.inquiries.push({ id, type: type!, status: 'received', applicant_name: an!.trim(), applicant_phone: normalizePhone(ap!), student_name: sn!.trim(),
    school: blankToNull(sc), grade: blankToNull(gr), preferred_slots: slots, message: blankToNull(msg), privacy_agreed: true,
    student_id: null, assigned_to: null, created_at: now, updated_at: now })
  return { id }
}

function changeInquiryStatus(db: DB, id: string, to: InquiryStatus, actor: string) {
  const q = db.inquiries.find((x) => x.id === id)
  if (!q) throw notFound('접수를 찾을 수 없습니다.')
  const from = q.status
  if (from === to) return inquiryDetail(db, id)
  if (!TRANSITIONS[from].includes(to)) throw conflict(`'${INQUIRY_LABEL[from]}' 상태에서 '${INQUIRY_LABEL[to]}'(으)로 바꿀 수 없습니다.`)
  const scheduled = db.consult_appointments.filter((a) => a.inquiry_id === id && a.status === 'scheduled')
  if (to === 'scheduled' && !scheduled.length) throw conflict("예약확정은 일정을 잡으면 자동으로 바뀝니다. '일정 잡기'로 상담 달력에 일정을 넣으세요.")
  if ((to === 'contacted' || to === 'completed') && scheduled.length) {
    throw conflict(to === 'completed' ? '예약된 일정이 있습니다. 일정을 완료 처리하면 접수도 완료됩니다.' : '예약된 일정이 있습니다. 일정을 취소하면 연락완료로 돌아갑니다.')
  }
  if (to === 'canceled' && scheduled.length) {
    const now = nowIso()
    scheduled.forEach((a) => Object.assign(a, { status: 'canceled', updated_at: now }))
    audit(db, actor, 'cancel_with_inquiry', 'consult_appointments', id, null, { count: scheduled.length })
    scheduled.forEach((a) => enqueueForAppointment(db, a.id, 'appointment_canceled', now))
  }
  q.status = to
  q.updated_at = nowIso()
  audit(db, actor, 'status_change', 'inquiries', id, { status: from }, { status: to })
  return inquiryDetail(db, id)
}

function addInquiryNote(db: DB, id: string, content: string, actor: string) {
  const q = db.inquiries.find((x) => x.id === id)
  if (!q) throw notFound('접수를 찾을 수 없습니다.')
  db.consult_notes.push({ id: uuid(), inquiry_id: id, student_id: q.student_id, author_id: actor, content, created_at: nowIso() })
  return inquiryDetail(db, id)
}

function linkInquiryStudent(db: DB, id: string, existing: string | null, actor: string) {
  const q = db.inquiries.find((x) => x.id === id)
  if (!q) throw notFound('접수를 찾을 수 없습니다.')
  if (q.student_id != null) throw conflict('이미 학생이 연결된 접수입니다.')
  let studentId: string
  if (existing != null) {
    const s = studentById(db, existing)
    if (!s) throw notFound('학생을 찾을 수 없습니다.')
    studentId = s.id
    if (q.type === 'level_test' && (s.status === 'consulting' || s.status === 'test_scheduled')) {
      s.status = 'test_scheduled'
      s.updated_at = nowIso()
    }
  } else {
    const s = insertStudent(db, { name: q.student_name, school: q.school, grade: q.grade, parent_name: q.applicant_name,
      parent_phone: q.applicant_phone, status: q.type === 'level_test' ? 'test_scheduled' : 'consulting' })
    studentId = s.id
    audit(db, actor, 'create_from_inquiry', 'students', studentId, null, { inquiryId: id })
  }
  q.student_id = studentId
  q.updated_at = nowIso()
  db.consult_notes.filter((n) => n.inquiry_id === id && n.student_id == null).forEach((n) => (n.student_id = studentId))
  audit(db, actor, 'link_student', 'inquiries', id, null, { studentId })
  return inquiryDetail(db, id)
}

// ---------------------------------------------------------------- 상담 일정 (AppointmentRepository · AppointmentService)

function appointmentView(db: DB, a: Appointment) {
  const s = studentById(db, a.student_id)
  return { id: a.id, kind: a.kind, status: a.status, title: a.title, startsAt: kst(a.starts_at), endsAt: kst(a.ends_at), memo: a.memo,
    counselorId: a.counselor_id, counselorName: nameOf(db, a.counselor_id), inquiryId: a.inquiry_id, studentId: a.student_id,
    studentName: s?.name ?? null, studentCode: s?.student_code ?? null }
}
function appointmentsWhere(db: DB, pred: (a: Appointment) => boolean) {
  return db.consult_appointments.filter(pred).sort((a, b) => ms(a.starts_at) - ms(b.starts_at) || cmp(a.id, b.id)).map((a) => appointmentView(db, a))
}
const counselors = (db: DB) => db.profiles.filter((p) => (p.role === 'owner' || p.role === 'counselor') && p.active)
  .sort((a, b) => ROLE_ORDER.indexOf(b.role) - ROLE_ORDER.indexOf(a.role) || cmp(a.name, b.name)).map(staffOption)
const isCounselor = (db: DB, id: string | null) => db.profiles.some((p) => p.id === id && (p.role === 'owner' || p.role === 'counselor') && p.active)

function hm(iso: string) {
  const d = new Date(ms(iso) + KST)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}
function hhmm(iso: string) {
  const d = new Date(ms(iso) + KST)
  const t = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  return d.getUTCSeconds() ? t + ':' + String(d.getUTCSeconds()).padStart(2, '0') : t
}
function checkTimes(start: string, end: string) {
  if (!(ms(end) > ms(start))) throw conflict('끝 시각은 시작 시각보다 뒤여야 합니다.')
  if (ms(end) - ms(start) > 4 * 3_600_000) throw conflict('일정은 4시간을 넘을 수 없습니다.')
}
function checkOverlap(db: DB, counselorId: string | null, start: string, end: string, exceptId: string | null) {
  if (counselorId == null) return
  const o = appointmentsWhere(db, (a) => a.counselor_id === counselorId && a.status === 'scheduled' && ms(a.starts_at) < ms(end)
    && ms(a.ends_at) > ms(start) && a.id !== exceptId)[0]
  if (o) {
    const raw = db.consult_appointments.find((a) => a.id === o.id)!
    throw conflict(`같은 담당자의 다른 일정과 시간이 겹칩니다: ${o.title} (${hm(raw.starts_at)}~${hhmm(raw.ends_at)})`)
  }
}
function moveInquiry(db: DB, inquiryId: string, to: InquiryStatus, actor: string) {
  const q = db.inquiries.find((x) => x.id === inquiryId)
  if (q && q.status !== to && TRANSITIONS[q.status].includes(to)) changeInquiryStatus(db, inquiryId, to, actor)
}

function readAppointmentReq(body: unknown, update: boolean) {
  const b = (body ?? {}) as Record<string, unknown>
  const f: Record<string, string> = {}
  if (b.title != null && typeof b.title !== 'string') throw badRequest()
  if (b.memo != null && typeof b.memo !== 'string') throw badRequest()
  if (update && isBlank(b.title)) f.title = '제목을 입력하세요.'
  if (typeof b.title === 'string' && b.title.length > 60) f.title ??= '60자 이내로 입력하세요.'
  const startsAt = parseInstant(b.startsAt)
  const endsAt = parseInstant(b.endsAt)
  if (startsAt == null) f.startsAt = '시작 시각을 입력하세요.'
  if (endsAt == null) f.endsAt = '끝 시각을 입력하세요.'
  if (typeof b.memo === 'string' && b.memo.length > 1000) f.memo = '1000자 이내로 입력하세요.'
  const kind = update ? null : parseEnum(b.kind, INQUIRY_TYPES)
  const ids = { inquiryId: update ? null : optUuid(b.inquiryId), studentId: update ? null : optUuid(b.studentId), counselorId: optUuid(b.counselorId) }
  if (Object.keys(f).length) throw invalid(f)
  return { ...ids, kind, title: (b.title as string) ?? null, startsAt: startsAt!, endsAt: endsAt!, memo: (b.memo as string) ?? null }
}

function createAppointment(db: DB, body: unknown, actor: string) {
  const req = readAppointmentReq(body, false)
  checkTimes(req.startsAt, req.endsAt)
  const counselorId = req.counselorId ?? actor
  if (!isCounselor(db, counselorId)) throw conflict('담당자는 대표 또는 관리자이어야 합니다.')
  checkOverlap(db, counselorId, req.startsAt, req.endsAt, null)
  let kind = req.kind
  let studentId = req.studentId
  let title = blankToNull(req.title)
  if (req.inquiryId != null) {
    const q = db.inquiries.find((x) => x.id === req.inquiryId)
    if (!q) throw notFound('접수를 찾을 수 없습니다.')
    if (q.status === 'completed' || q.status === 'canceled') throw conflict('완료되었거나 취소된 접수에는 일정을 잡을 수 없습니다.')
    kind ??= q.type
    studentId ??= q.student_id
    title ??= q.student_name + (kind === 'level_test' ? ' 레벨테스트' : ' 상담')
  }
  if (kind == null) throw conflict('일정 종류를 선택하세요.')
  if (title == null && studentId != null) {
    const s = studentById(db, studentId)
    if (!s) throw notFound('학생을 찾을 수 없습니다.')
    title = s.name + (kind === 'level_test' ? ' 레벨테스트' : ' 상담')
  }
  if (title == null) throw conflict('제목을 입력하세요.')
  const now = nowIso()
  const a: Appointment = { id: uuid(), kind, inquiry_id: req.inquiryId, student_id: studentId, counselor_id: counselorId, title,
    starts_at: req.startsAt, ends_at: req.endsAt, status: 'scheduled', memo: blankToNull(req.memo), created_by: actor, created_at: now, updated_at: now }
  db.consult_appointments.push(a)
  audit(db, actor, 'create', 'consult_appointments', a.id, null, { startsAt: kst(req.startsAt), title })
  if (req.inquiryId != null) moveInquiry(db, req.inquiryId, 'scheduled', actor)
  enqueueForAppointment(db, a.id, 'appointment_confirmed', req.startsAt)
  return appointmentView(db, a)
}

function updateAppointment(db: DB, id: string, body: unknown, actor: string) {
  const req = readAppointmentReq(body, true)
  const a = db.consult_appointments.find((x) => x.id === id)
  if (!a) throw notFound('일정을 찾을 수 없습니다.')
  if (a.status !== 'scheduled') throw conflict('예약 상태인 일정만 변경할 수 있습니다.')
  checkTimes(req.startsAt, req.endsAt)
  const counselorId = req.counselorId ?? a.counselor_id
  if (!isCounselor(db, counselorId)) throw conflict('담당자는 대표 또는 관리자이어야 합니다.')
  checkOverlap(db, counselorId, req.startsAt, req.endsAt, id)
  const before = { startsAt: kst(a.starts_at), endsAt: kst(a.ends_at) }
  const timeChanged = ms(a.starts_at) !== ms(req.startsAt)
  Object.assign(a, { title: req.title!.trim(), starts_at: req.startsAt, ends_at: req.endsAt, counselor_id: counselorId, memo: blankToNull(req.memo),
    updated_at: nowIso() })
  audit(db, actor, 'update', 'consult_appointments', id, before, { startsAt: kst(req.startsAt), endsAt: kst(req.endsAt) })
  if (timeChanged) enqueueForAppointment(db, id, 'appointment_changed', req.startsAt)
  return appointmentView(db, a)
}

function changeAppointmentStatus(db: DB, id: string, body: unknown, actor: string) {
  const raw = ((body ?? {}) as Record<string, unknown>).status
  const to = parseEnum(raw, APPOINTMENT_STATUSES)
  if (to == null) throw invalid({ status: '상태를 선택하세요.' })
  const a = db.consult_appointments.find((x) => x.id === id)
  if (!a) throw notFound('일정을 찾을 수 없습니다.')
  const from = a.status
  if (from === to) return appointmentView(db, a)
  if (to === 'scheduled') checkOverlap(db, a.counselor_id, a.starts_at, a.ends_at, id)
  else if (from !== 'scheduled') throw conflict('예약 상태인 일정만 완료·취소·불참으로 바꿀 수 있습니다.')
  a.status = to
  a.updated_at = nowIso()
  audit(db, actor, 'status_change', 'consult_appointments', id, { status: from }, { status: to })
  if (to === 'canceled') enqueueForAppointment(db, id, 'appointment_canceled', a.updated_at)
  else if (to === 'scheduled') enqueueForAppointment(db, id, 'appointment_confirmed', 'restored:' + a.updated_at)
  if (a.inquiry_id != null) {
    const others = db.consult_appointments.some((x) => x.inquiry_id === a.inquiry_id && x.status === 'scheduled' && x.id !== id)
    if (to === 'done' && !others) moveInquiry(db, a.inquiry_id, 'completed', actor)
    if (to === 'scheduled') moveInquiry(db, a.inquiry_id, 'scheduled', actor)
    if ((to === 'canceled' || to === 'no_show') && !others) moveInquiry(db, a.inquiry_id, 'contacted', actor)
  }
  return appointmentView(db, a)
}

// ---------------------------------------------------------------- 알림 (NotificationService · NotificationAdminService · 가짜 발송기)

const TEMPLATE_LABEL: Record<string, string> = { appointment_confirmed: '예약 확정', appointment_changed: '일정 변경', appointment_canceled: '일정 취소' }
function render(code: string, who: string, what: string, when: string) {
  switch (code) {
    case 'appointment_confirmed': return `[${ACADEMY_NAME}] ${who} ${what} 일정이 ${when}으로 예약되었습니다. 변경·문의 ${ACADEMY_PHONE}`
    case 'appointment_changed': return `[${ACADEMY_NAME}] ${who} ${what} 일정이 ${when}으로 변경되었습니다. 문의 ${ACADEMY_PHONE}`
    default: return `[${ACADEMY_NAME}] ${who} ${what} 일정(${when})이 취소되었습니다. 다시 예약하시려면 ${ACADEMY_PHONE}로 연락 주세요.`
  }
}
function whenText(iso: string) {
  const d = new Date(ms(iso) + KST)
  const wd = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()]
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${wd}) ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}
/** 문자 안내를 쌓고, 시연에서는 가짜 발송기처럼 바로 보낸다 (번호 끝 0000 은 3번 실패) */
function enqueueForAppointment(db: DB, appointmentId: string, code: string, dedupeSuffix: string) {
  const a = db.consult_appointments.find((x) => x.id === appointmentId)
  if (!a) return
  const q = db.inquiries.find((x) => x.id === a.inquiry_id)
  const s = studentById(db, a.student_id)
  const phone = q?.applicant_phone ?? s?.parent_phone ?? null
  if (phone == null || phone.trim() === '') return
  const name = q?.student_name ?? s?.name ?? null
  const body = render(code, name == null ? '' : name + ' 학생', a.kind === 'level_test' ? '레벨테스트' : '상담', whenText(a.starts_at)).replaceAll('  ', ' ')
  const dedupe = `appt:${appointmentId}:${code}:${new Date(Date.parse(dedupeSuffix.replace(/^restored:/, '')) || 0).toISOString()}${dedupeSuffix.startsWith('restored:') ? ':r' : ''}`
  if (db.notifications.some((n) => n.dedupe_key === dedupe)) return
  const now = nowIso()
  db.notifications.push(send(db, { id: uuid(), report_id: null, template_code: code, to_phone: phone, payload: { appointmentId }, status: 'queued',
    provider_msg_id: null, error: null, attempts: 0, next_attempt_at: now, sent_at: null, created_at: now, updated_at: now,
    appointment_id: appointmentId, dedupe_key: dedupe, body }))
}
function send(_db: DB, n: DB['notifications'][number]) {
  const now = nowIso()
  if (digitsOf(n.to_phone).endsWith('0000')) {
    return { ...n, status: 'failed' as NotificationStatus, attempts: 3, error: '가짜 발송 실패 (끝자리 0000 테스트 번호)', updated_at: now }
  }
  return { ...n, status: 'succeeded' as NotificationStatus, attempts: n.attempts + 1, provider_msg_id: 'mock-' + uuid().slice(0, 8), error: null,
    sent_at: now, updated_at: now }
}
function notificationMatches(n: DB['notifications'][number], q: string | null) {
  if (q == null || q.trim() === '') return true
  const t = q.trim()
  const d = digitsOf(t)
  return containsCi(n.body, t) || (d.length >= 4 && digitsOf(n.to_phone).includes(d))
}
function searchNotifications(db: DB, q: string | null, status: NotificationStatus | null, page: number, size: number) {
  const s2 = clampSize(size)
  const p2 = Math.max(page, 0)
  const rows = db.notifications.filter((n) => notificationMatches(n, q) && (status == null || n.status === status))
    .sort((a, b) => ms(b.created_at) - ms(a.created_at) || cmp(a.id, b.id))
  return {
    items: rows.slice(p2 * s2, p2 * s2 + s2).map((n) => ({
      id: n.id, templateCode: n.template_code, templateLabel: TEMPLATE_LABEL[n.template_code] ?? n.template_code, toPhone: n.to_phone, body: n.body,
      status: n.status, attempts: n.attempts, error: n.error, providerMessageId: n.provider_msg_id, sentAt: kst(n.sent_at),
      nextAttemptAt: kst(n.next_attempt_at), createdAt: kst(n.created_at), appointmentId: n.appointment_id,
      inquiryId: db.consult_appointments.find((a) => a.id === n.appointment_id)?.inquiry_id ?? null,
    })),
    total: rows.length, page: p2, size: s2,
  }
}
function notificationCounts(db: DB, q: string | null) {
  const rows = db.notifications.filter((n) => notificationMatches(n, q))
  const c = (s: NotificationStatus) => rows.filter((n) => n.status === s).length
  return { queued: c('queued'), sending: c('sending'), succeeded: c('succeeded'), failed: c('failed'), sender: 'mock' }
}
function resendNotification(db: DB, id: string, actor: string) {
  const i = db.notifications.findIndex((x) => x.id === id)
  if (i < 0) throw notFound('발송 이력을 찾을 수 없습니다.')
  const n = db.notifications[i]
  const now = nowIso()
  if (n.status === 'failed') db.notifications[i] = send(db, { ...n, status: 'queued', attempts: 0, next_attempt_at: now, updated_at: now })
  else if (n.status === 'succeeded') {
    db.notifications.push(send(db, { ...n, id: uuid(), status: 'queued', attempts: 0, error: null, provider_msg_id: null, sent_at: null,
      next_attempt_at: now, created_at: now, updated_at: now, dedupe_key: null }))
  } else throw conflict('발송 대기·발송 중인 알림은 재발송할 수 없습니다.')
  audit(db, actor, 'resend', 'notifications', id, { status: n.status }, null)
}

// ---------------------------------------------------------------- 레벨테스트 (AttemptRepository · AttemptService · TestAccountService)

const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧']
const testItems = (db: DB, testId: string) => db.test_items.filter((t) => t.test_id === testId).sort((a, b) => a.seq - b.seq)
  .map((t) => ({ seq: t.seq, item: db.items.find((i) => i.id === t.item_id)! }))
const responsesOf = (db: DB, attemptId: string) => new Map(db.responses.filter((r) => r.attempt_id === attemptId).map((r) => [r.item_id, r]))
const latestDiagnosis = (db: DB, attemptId: string) => db.diagnoses.filter((d) => d.attempt_id === attemptId).sort((a, b) => b.version - a.version)[0]

function levelTests(db: DB) {
  return db.tests.filter((t) => t.kind === 'level' && t.active)
    .sort((a, b) => (a.level == null ? -1 : b.level == null ? 1 : cmp(a.level, b.level)) || cmp(a.title, b.title))
    .map((t) => ({ id: t.id, title: t.title, level: t.level, timeLimitMinutes: t.time_limit_minutes, itemCount: db.test_items.filter((x) => x.test_id === t.id).length }))
    .filter((t) => t.itemCount > 0)
}

function attemptView(db: DB, a: Attempt) {
  const s = studentById(db, a.student_id)!
  const taker = profileById(db, a.taker_id)
  const d = latestDiagnosis(db, a.id)
  return {
    id: a.id, studentId: a.student_id, studentCode: s.student_code, studentName: s.name, takerLoginId: taker?.login_id ?? null,
    takerExpiresAt: kst(taker?.expires_at), grade: s.grade, testId: a.test_id, testTitle: db.tests.find((t) => t.id === a.test_id)!.title,
    status: a.status, score: a.score, maxScore: a.max_score, inquiryId: a.inquiry_id, issuedByName: nameOf(db, a.issued_by),
    issuedAt: kst(a.created_at), startedAt: kst(a.started_at), submittedAt: kst(a.submitted_at), diagnosisId: d?.id ?? null, diagnosisStatus: d?.status ?? null,
  }
}
function attemptSummaries(db: DB, pred: (a: Attempt) => boolean) {
  return db.attempts.filter(pred).map((a) => ({ created_at: a.created_at, id: a.id, view: attemptView(db, a) }))
}
function attemptMatches(db: DB, a: Attempt, q: string | null, status: AttemptStatus | null) {
  if (status != null && a.status !== status) return false
  if (q != null && q.trim() !== '') {
    const s = studentById(db, a.student_id)!
    if (!containsCi(s.name, q.trim()) && !containsCi(s.student_code, q.trim())) return false
  }
  return true
}
function searchAttempts(db: DB, q: string | null, status: AttemptStatus | null, page: number, size: number) {
  const s2 = clampSize(size)
  const p2 = Math.max(page, 0)
  const rows = attemptSummaries(db, (a) => attemptMatches(db, a, q, status)).sort((a, b) => ms(b.created_at) - ms(a.created_at) || cmp(a.id, b.id))
  return { items: rows.slice(p2 * s2, p2 * s2 + s2).map((x) => x.view), total: rows.length, page: p2, size: s2 }
}
function attemptCounts(db: DB, q: string | null) {
  const rows = db.attempts.filter((a) => attemptMatches(db, a, q, null))
  const c = (s: AttemptStatus) => rows.filter((a) => a.status === s).length
  return { issued: c('issued'), inProgress: c('in_progress'), submitted: c('submitted'), graded: c('graded') }
}

function settingMinutes(db: DB) {
  const v = db.app_settings.find((s) => s.key === 'level_test_account_minutes')?.value
  const n = v == null ? NaN : Number(v)
  return Number.isInteger(n) ? n : 30
}
function createTestAccount(db: DB, studentName: string, actor: string) {
  let loginId = ''
  for (let i = 0; i < 20; i++) {
    const id = 'T' + sixDigits()
    if (!db.profiles.some((p) => p.login_id.toLowerCase() === id.toLowerCase())) {
      loginId = id
      break
    }
  }
  if (!loginId) throw new DemoError(500, '레벨테스트 계정 아이디를 만들지 못했습니다.')
  const password = sixDigits()
  const now = nowIso()
  const expiresAt = new Date(Date.now() + settingMinutes(db) * MINUTE).toISOString()
  const p: Profile = { id: uuid(), login_id: loginId, role: 'test_taker', name: studentName, phone: null, active: true, last_login_at: null,
    created_at: now, updated_at: now, expires_at: expiresAt }
  db.profiles.push(p)
  db.demo.passwords[p.id] = password
  audit(db, actor, 'create_test_account', 'profiles', p.id, null, { loginId })
  return { profileId: p.id, loginId, password, expiresAt }
}

function issueAttempt(db: DB, body: unknown, actor: string) {
  const b = (body ?? {}) as Record<string, unknown>
  const f: Record<string, string> = {}
  const studentId = optUuid(b.studentId)
  const testId = optUuid(b.testId)
  const inquiryId = optUuid(b.inquiryId)
  if (studentId == null) f.studentId = '학생을 선택하세요.'
  if (testId == null) f.testId = '테스트를 선택하세요.'
  if (Object.keys(f).length) throw invalid(f)
  const s = studentById(db, studentId)
  if (!s) throw notFound('학생을 찾을 수 없습니다.')
  if (s.status === 'withdrawn') throw conflict('퇴원한 학생에게는 발급할 수 없습니다.')
  const test = db.tests.find((t) => t.id === testId)
  if (!test) throw notFound('테스트를 찾을 수 없습니다.')
  if (test.kind !== 'level' || !test.active) throw conflict('발급할 수 없는 테스트입니다.')
  if (!testItems(db, test.id).length) throw conflict('문항이 없는 테스트입니다.')
  if (db.attempts.some((a) => a.student_id === s.id && a.test_id === test.id && (a.status === 'issued' || a.status === 'in_progress'))) {
    throw conflict('이 학생에게 아직 끝나지 않은 같은 테스트가 있습니다.')
  }
  if (inquiryId != null) {
    const q = db.inquiries.find((x) => x.id === inquiryId)
    if (!q) throw notFound('접수를 찾을 수 없습니다.')
    if (q.type !== 'level_test' || q.student_id !== s.id) throw conflict('이 학생의 레벨테스트 접수가 아닙니다.')
  }
  const account = createTestAccount(db, s.name, actor)
  const a: Attempt = { id: uuid(), test_id: test.id, student_id: s.id, inquiry_id: inquiryId, status: 'issued', issued_by: actor, started_at: null,
    submitted_at: null, graded_at: null, score: null, max_score: null, rule_version: null, created_at: nowIso(), taker_id: account.profileId }
  db.attempts.push(a)
  if (s.status === 'consulting') {
    audit(db, actor, 'status_change', 'students', s.id, { status: s.status }, { status: 'test_scheduled' })
    s.status = 'test_scheduled'
  }
  s.updated_at = nowIso()
  audit(db, actor, 'issue', 'attempts', a.id, null, { studentId: s.id, testId: test.id })
  return { attempt: attemptView(db, a), loginId: account.loginId, password: account.password, expiresAt: kst(account.expiresAt) }
}

const attemptById = (db: DB, id: string) => {
  const a = db.attempts.find((x) => x.id === id)
  if (!a) throw notFound('응시를 찾을 수 없습니다.')
  return a
}
function expireNow(db: DB, profileId: string) {
  const p = profileById(db, profileId)
  if (p && p.expires_at != null && ms(p.expires_at) > Date.now()) p.expires_at = nowIso()
}
function cancelAttempt(db: DB, id: string, actor: string) {
  const a = attemptById(db, id)
  if (a.status !== 'issued') throw conflict('이미 시작한 응시는 취소할 수 없습니다.')
  db.attempts = db.attempts.filter((x) => x.id !== id)
  db.responses = db.responses.filter((r) => r.attempt_id !== id)
  if (a.taker_id != null) expireNow(db, a.taker_id)
  audit(db, actor, 'delete', 'attempts', id, { studentId: a.student_id }, null)
}
function reissueAccount(db: DB, id: string, actor: string) {
  const a = attemptById(db, id)
  if (a.status === 'submitted' || a.status === 'graded') throw conflict('이미 제출한 테스트입니다.')
  let account: { loginId: string; password: string; expiresAt: string }
  if (a.taker_id == null) {
    const c = createTestAccount(db, studentById(db, a.student_id)!.name, actor)
    a.taker_id = c.profileId
    account = c
  } else {
    const p = profileById(db, a.taker_id)!
    const password = sixDigits()
    db.demo.passwords[p.id] = password
    p.expires_at = new Date(Date.now() + settingMinutes(db) * MINUTE).toISOString()
    p.active = true
    p.updated_at = nowIso()
    audit(db, actor, 'reissue_test_account', 'profiles', p.id, null, { expiresAt: kst(p.expires_at) })
    account = { loginId: p.login_id, password, expiresAt: p.expires_at }
  }
  return { attempt: attemptView(db, a), loginId: account.loginId, password: account.password, expiresAt: kst(account.expiresAt) }
}

function describeChoice(n: number, choices: string[]) {
  const mark = n >= 1 && n <= CIRCLED.length ? CIRCLED[n - 1] : n + '번'
  return n >= 1 && n <= choices.length ? mark + ' ' + choices[n - 1] : mark
}
function describeKey(item: Item, choices: string[]) {
  if (item.type === 'choice') return describeChoice(item.answer.choice ?? 0, choices)
  if (item.type === 'short') return (item.answer.accepted ?? []).join(' / ')
  return item.answer.rubric ?? '서술형 (직접 채점)'
}
function describeAnswer(item: Item, answer: { choice?: number; text?: string } | null | undefined, choices: string[]) {
  if (answer == null) return null
  if (item.type === 'choice') return Number.isInteger(answer.choice) ? describeChoice(answer.choice!, choices) : null
  const text = answer.text ?? ''
  return text.trim() === '' ? null : text
}

function attemptDetail(db: DB, id: string) {
  const a = attemptById(db, id)
  const test = db.tests.find((t) => t.id === a.test_id)!
  const responses = responsesOf(db, id)
  const finished = a.status === 'submitted' || a.status === 'graded'
  const areas = new Map<string, { score: number; max: number; correct: number; total: number; pending: number }>()
  const items = testItems(db, a.test_id).map(({ seq, item }) => {
    const choices = item.content.choices ?? []
    const r = responses.get(item.id)
    const correct = finished && r ? r.is_correct : null
    const score = finished && r ? r.score : null
    const acc = areas.get(item.area) ?? { score: 0, max: 0, correct: 0, total: 0, pending: 0 }
    acc.max += item.points
    acc.total++
    if (score != null) acc.score += score
    if (correct === true) acc.correct++
    if (finished && score == null) acc.pending++
    areas.set(item.area, acc)
    return { seq, itemId: item.id, itemCode: item.item_code, type: item.type, area: item.area, stem: item.content.stem ?? '',
      passage: isBlank(item.content.passage) ? null : item.content.passage!, choices, correctAnswer: describeKey(item, choices),
      studentAnswer: describeAnswer(item, r?.answer, choices), isCorrect: correct, score, points: item.points }
  })
  const d = latestDiagnosis(db, id)
  return {
    summary: attemptView(db, a), timeLimitMinutes: test.time_limit_minutes, ruleVersion: a.rule_version,
    areas: [...areas].map(([area, x]) => ({ area, score: x.score, maxScore: x.max, correct: x.correct, total: x.total, pending: x.pending })),
    items, diagnosis: d ? { id: d.id, version: d.version, status: d.status } : null,
  }
}

// ---- 채점 (ScoringRule · AttemptGrader)

function normalizeAnswer(s: string) {
  return s.normalize('NFKC').replaceAll('’', "'").replaceAll('‘', "'").replaceAll('“', '"').replaceAll('”', '"')
    .trim().replace(/[.!?]+$/, '').replace(/[ \t\n\x0B\f\r]+/g, ' ').toLowerCase().trim()
}
function grade(item: Item, answer: { choice?: number; text?: string } | null | undefined): { correct: boolean | null; score: number | null } {
  const blank = answer == null || (item.type === 'choice' ? !Number.isInteger(answer.choice) : (answer.text ?? '').trim() === '')
  if (item.type === 'essay') return blank ? { correct: false, score: 0 } : { correct: null, score: null }
  if (blank) return { correct: false, score: 0 }
  const ok = item.type === 'choice'
    ? (item.answer.choice ?? -1) === answer!.choice
    : (item.answer.accepted ?? []).some((x) => normalizeAnswer(x) === normalizeAnswer(answer!.text ?? ''))
  return { correct: ok, score: ok ? item.points : 0 }
}
function submitAttempt(db: DB, a: Attempt, actor: string, reason: string) {
  const saved = responsesOf(db, a.id)
  for (const { item } of testItems(db, a.test_id)) {
    const r = saved.get(item.id)
    const g = grade(item, r?.answer)
    if (!r) db.responses.push({ id: uuid(), attempt_id: a.id, item_id: item.id, answer: null, is_correct: g.correct, score: g.score, answered_at: nowIso() })
    else Object.assign(r, { is_correct: g.correct, score: g.score })
  }
  const now = nowIso()
  a.submitted_at = now
  a.rule_version = 'scoring-v1'
  recompute(db, a, now, actor)
  audit(db, actor, 'submit', 'attempts', a.id, null, { reason, status: a.status, score: String(a.score) })
}
function recompute(db: DB, a: Attempt, now: string, actor: string) {
  const responses = responsesOf(db, a.id)
  let score = 0
  let max = 0
  let pending = false
  for (const { item } of testItems(db, a.test_id)) {
    max += item.points
    const r = responses.get(item.id)
    if (!r || r.score == null) pending = true
    else score += r.score
  }
  Object.assign(a, { score, max_score: max, status: pending ? 'submitted' : 'graded', graded_at: pending ? null : now })
  refreshDiagnosis(db, a, actor)
}
function forceSubmit(db: DB, id: string, actor: string) {
  const a = attemptById(db, id)
  if (a.status !== 'in_progress') throw conflict('응시 중인 테스트만 제출할 수 있습니다.')
  submitAttempt(db, a, actor, 'staff')
  return attemptDetail(db, id)
}
function manualScore(db: DB, id: string, itemId: string, body: unknown, actor: string) {
  const raw = ((body ?? {}) as Record<string, unknown>).score
  if (raw != null && typeof raw !== 'number') throw badRequest()
  if (raw == null) throw invalid({ score: '점수를 입력하세요.' })
  if ((raw as number) < 0) throw invalid({ score: '0점 이상이어야 합니다.' })
  const score = raw as number
  const a = attemptById(db, id)
  if (a.status !== 'submitted' && a.status !== 'graded') throw conflict('제출된 응시만 채점할 수 있습니다.')
  const ti = testItems(db, a.test_id).find((t) => t.item.id === itemId)
  if (!ti) throw notFound('이 테스트의 문항이 아닙니다.')
  if (ti.item.type !== 'essay') throw conflict('서술형만 직접 채점합니다. 객관식·단답형은 자동채점됩니다.')
  if (score > ti.item.points) throw conflict(`배점(${plain(ti.item.points)}점)보다 클 수 없습니다.`)
  const r = responsesOf(db, id).get(itemId)
  if (!r) throw notFound('응답을 찾을 수 없습니다.')
  const before = r.score
  r.score = score
  r.is_correct = score === ti.item.points
  recompute(db, a, nowIso(), actor)
  audit(db, actor, 'manual_score', 'responses', r.id, { score: String(before) }, { score: String(score) })
  return attemptDetail(db, id)
}

// ---- 학생 응시 (StudentAttemptService)

const GRACE = MINUTE
function deadline(db: DB, a: Attempt): number | null {
  const limit = db.tests.find((t) => t.id === a.test_id)!.time_limit_minutes
  return limit == null || a.started_at == null ? null : ms(a.started_at) + limit * MINUTE
}
const mine = (db: DB, a: Attempt, profileId: string) =>
  a.taker_id === profileId || db.students.some((s) => s.id === a.student_id && s.profile_id === profileId)
function expireIfNeeded(db: DB, a: Attempt, profileId: string) {
  const dl = deadline(db, a)
  if (a.status === 'in_progress' && dl != null && Date.now() > dl + GRACE) submitAttempt(db, a, profileId, 'time_over')
  return a
}
function studentView(db: DB, a: Attempt, withItems: boolean) {
  const test = db.tests.find((t) => t.id === a.test_id)!
  const items = testItems(db, a.test_id)
  const saved = responsesOf(db, a.id)
  const dl = deadline(db, a)
  return {
    id: a.id, testTitle: test.title, status: a.status, timeLimitMinutes: test.time_limit_minutes, itemCount: items.length,
    startedAt: kst(a.started_at), deadline: dl == null ? null : kst(new Date(dl).toISOString()), submittedAt: kst(a.submitted_at),
    items: withItems ? items.map(({ seq, item }) => {
      const ans = saved.get(item.id)?.answer ?? null
      return { seq, itemId: item.id, type: item.type, area: item.area, stem: item.content.stem ?? '',
        passage: isBlank(item.content.passage) ? null : item.content.passage!, choices: item.content.choices ?? [],
        savedChoice: ans != null && Number.isInteger(ans.choice) ? ans.choice! : null, savedText: ans?.text ?? null }
    }) : [],
  }
}
function own(db: DB, id: string, profileId: string) {
  const a = db.attempts.find((x) => x.id === id)
  if (!a || !mine(db, a, profileId)) throw notFound('테스트를 찾을 수 없습니다.')
  return a
}
function myAttempts(db: DB, profileId: string) {
  return db.attempts.filter((a) => mine(db, a, profileId)).sort((a, b) => ms(b.created_at) - ms(a.created_at))
    .map((a) => studentView(db, expireIfNeeded(db, a, profileId), false))
}
function myAttempt(db: DB, id: string, profileId: string) {
  const a = expireIfNeeded(db, own(db, id, profileId), profileId)
  return studentView(db, a, a.status === 'in_progress')
}
function startAttempt(db: DB, id: string, profileId: string) {
  const a = own(db, id, profileId)
  if (a.status === 'issued') {
    a.status = 'in_progress'
    a.started_at = nowIso()
    const dl = deadline(db, a)
    if (a.taker_id != null) {
      const until = (dl ?? Date.now() + 3 * 3_600_000) + GRACE
      const p = profileById(db, a.taker_id)
      if (p && (p.expires_at == null || ms(p.expires_at) < until)) p.expires_at = new Date(until).toISOString()
    }
  } else if (a.status !== 'in_progress') throw conflict('이미 제출한 테스트입니다.')
  return myAttempt(db, id, profileId)
}
function saveAnswer(db: DB, id: string, body: unknown, profileId: string) {
  const b = (body ?? {}) as Record<string, unknown>
  if (b.choice != null && (typeof b.choice !== 'number' || !Number.isInteger(b.choice))) throw badRequest()
  if (b.text != null && typeof b.text !== 'string') throw badRequest()
  const f: Record<string, string> = {}
  const itemId = optUuid(b.itemId)
  if (itemId == null) f.itemId = '널이어서는 안됩니다'
  if (typeof b.text === 'string' && b.text.length > 2000) f.text = '2000자 이내로 입력하세요.'
  if (Object.keys(f).length) throw invalid(f)
  const a = own(db, id, profileId)
  if (a.status !== 'in_progress') throw conflict(a.status === 'issued' ? '먼저 테스트를 시작하세요.' : '이미 제출한 테스트입니다.')
  const dl = deadline(db, a)
  if (dl != null && Date.now() > dl + GRACE) throw conflict('시험 시간이 끝났습니다. 저장된 답으로 제출됩니다.')
  const ti = testItems(db, a.test_id).find((t) => t.item.id === itemId)
  if (!ti) throw notFound('이 테스트의 문항이 아닙니다.')
  let value: { choice?: number; text?: string } | null
  if (ti.item.type === 'choice') {
    const count = ti.item.content.choices?.length ?? 0
    const c = b.choice as number | null | undefined
    if (c != null && (c < 1 || c > count)) throw conflict('보기 번호가 올바르지 않습니다.')
    value = c == null ? null : { choice: c }
  } else {
    const t = b.text as string | null | undefined
    value = t == null || t.trim() === '' ? null : { text: t }
  }
  const r = db.responses.find((x) => x.attempt_id === id && x.item_id === itemId)
  if (r) Object.assign(r, { answer: value, answered_at: nowIso() })
  else db.responses.push({ id: uuid(), attempt_id: id, item_id: itemId!, answer: value, is_correct: null, score: null, answered_at: nowIso() })
}
function submitMine(db: DB, id: string, profileId: string) {
  const a = own(db, id, profileId)
  if (a.status !== 'in_progress') throw conflict(a.status === 'issued' ? '먼저 테스트를 시작하세요.' : '이미 제출한 테스트입니다.')
  submitAttempt(db, a, profileId, 'student')
  return studentView(db, a, false)
}

// ---------------------------------------------------------------- 진단서 (DiagnosisRule · PlacementRule · DiagnosisService)

const RULE_VERSION = 'diagnosis-v1+placement-v1'
const percent = (score: number, max: number) => (max <= 0 ? 0 : Math.floor((score * 100) / max + 0.5 + 1e-9))
function diagnose(db: DB, a: Attempt) {
  const responses = responsesOf(db, a.id)
  const acc = new Map<string, [number, number]>()
  for (const { item } of testItems(db, a.test_id)) {
    const sum = acc.get(item.area) ?? [0, 0]
    const r = responses.get(item.id)
    if (r && r.score != null) sum[0] += r.score
    sum[1] += item.points
    acc.set(item.area, sum)
  }
  let score = 0
  let max = 0
  const areas = [...acc].map(([area, [s, m]]) => {
    score += s
    max += m
    const pct = percent(s, m)
    return { area, score: s, max: m, percent: pct, weak: m > 0 && pct < 60 }
  })
  const weak = areas.filter((x) => x.weak).map((x, i) => ({ x, i })).sort((p, q) => p.x.percent - q.x.percent || p.i - q.i).map((p) => p.x.area)
  return { score, max, percent: percent(score, max), areas, weak }
}
function recommendClass(db: DB, grade: string | null, totalPercent: number): string | null {
  const options = db.classes.filter((c) => c.active).map((c) => ({ c, enrolled: currentEnrollments(db, c.id).length }))
  const lv = [...new Set(options.map((o) => o.c.level))].sort(cmp)
  if (!lv.length) return null
  let index = 0
  const g = grade?.trim() ?? ''
  const m = g.match(/^중\s*(\d)/)
  if (m) index = Number(m[1]) - 1
  else if (g.startsWith('고')) index = lv.length - 1
  if (totalPercent >= 85) index++
  else if (totalPercent < 50) index--
  const level = lv[Math.min(Math.max(index, 0), lv.length - 1)]
  const hasSeat = (o: { c: Klass; enrolled: number }) => o.c.capacity == null || o.enrolled < o.c.capacity
  const pick = options.filter((o) => o.c.level === level)
    .sort((a, b) => Number(!hasSeat(a)) - Number(!hasSeat(b)) || a.enrolled - b.enrolled || cmp(a.c.name, b.c.name))[0]
  return pick?.c.id ?? null
}
function createDiagnosis(db: DB, a: Attempt, result: ReturnType<typeof diagnose>, previous: Diagnosis | undefined, actor: string, action: string) {
  const recommended = recommendClass(db, studentById(db, a.student_id)!.grade, result.percent)
  const version = previous ? previous.version + 1 : 1
  const now = nowIso()
  if (previous && previous.status !== 'superseded') {
    const before = previous.status
    previous.status = 'superseded'
    previous.updated_at = now
    audit(db, actor, 'supersede', 'diagnoses', previous.id, { status: before }, { status: 'superseded' })
  }
  const d: Diagnosis = { id: uuid(), student_id: a.student_id, attempt_id: a.id, version, rule_version: RULE_VERSION,
    scores: { score: result.score, max: result.max, percent: result.percent, areas: result.areas }, weak_areas: result.weak,
    recommended_class_id: recommended, narrative: previous?.narrative ?? null, status: 'draft', approved_by: null, approved_at: null,
    created_at: now, updated_at: now }
  db.diagnoses.push(d)
  audit(db, actor, action, 'diagnoses', d.id, null, { attemptId: a.id, version, percent: result.percent, recommendedClassId: recommended })
  return d.id
}
function refreshDiagnosis(db: DB, a: Attempt, actor: string) {
  if (a.status !== 'graded') return
  const result = diagnose(db, a)
  const latest = latestDiagnosis(db, a.id)
  if (latest && latest.rule_version === RULE_VERSION && latest.scores.areas.length === result.areas.length
    && latest.scores.areas.every((x, i) => x.area === result.areas[i].area && x.score === result.areas[i].score && x.max === result.areas[i].max)) return
  createDiagnosis(db, a, result, latest, actor, 'generate')
}
function regenerate(db: DB, attemptId: string, actor: string) {
  const a = attemptById(db, attemptId)
  if (a.status !== 'graded') throw conflict('채점이 끝난 응시만 진단서를 만들 수 있습니다.')
  const latest = latestDiagnosis(db, attemptId)
  return diagnosisDetail(db, createDiagnosis(db, a, diagnose(db, a), latest, actor, latest ? 'regenerate' : 'generate'))
}
function diagnosisDetail(db: DB, id: string) {
  const d = db.diagnoses.find((x) => x.id === id)
  if (!d) throw notFound('진단서를 찾을 수 없습니다.')
  const s = studentById(db, d.student_id)!
  const a = db.attempts.find((x) => x.id === d.attempt_id)!
  const c = classById(db, d.recommended_class_id)
  return {
    id: d.id, attemptId: d.attempt_id, studentId: d.student_id, studentCode: s.student_code, studentName: s.name, school: s.school, grade: s.grade,
    testTitle: db.tests.find((t) => t.id === a.test_id)!.title, submittedAt: kst(a.submitted_at), version: d.version, status: d.status,
    ruleVersion: d.rule_version, score: d.scores.score, maxScore: d.scores.max, percent: d.scores.percent,
    areas: d.scores.areas.map((x) => ({ area: x.area, score: x.score, maxScore: x.max, percent: x.percent, weak: x.weak })),
    weakAreas: d.weak_areas,
    recommendedClass: d.recommended_class_id == null ? null
      : { id: d.recommended_class_id, name: c?.name ?? null, level: c?.level ?? null, teacherName: nameOf(db, c?.teacher_id) },
    narrative: d.narrative, approvedByName: nameOf(db, d.approved_by), approvedAt: kst(d.approved_at), createdAt: kst(d.created_at),
    versions: db.diagnoses.filter((x) => x.attempt_id === d.attempt_id).sort((p, q) => q.version - p.version)
      .map((x) => ({ id: x.id, version: x.version, status: x.status, createdAt: kst(x.created_at) })),
  }
}
function requireDraft(d: Diagnosis, verb: string) {
  if (d.status === 'superseded') throw conflict(`이전 버전입니다. 최신 버전에서 ${verb} 수 있습니다.`)
  if (d.status !== 'draft') throw conflict('이미 승인된 진단서입니다. 바꾸려면 다시 만들기로 새 초안을 만드세요.')
}
function updateNarrative(db: DB, id: string, body: unknown, actor: string) {
  const n = ((body ?? {}) as Record<string, unknown>).narrative
  if (n != null && typeof n !== 'string') throw badRequest()
  if (n == null) throw invalid({ narrative: '설명 문구를 입력하세요.' })
  if ((n as string).length > 5000) throw invalid({ narrative: '5000자 이하로 입력하세요.' })
  const d = db.diagnoses.find((x) => x.id === id)
  if (!d) throw notFound('진단서를 찾을 수 없습니다.')
  requireDraft(d, '고칠')
  const after = (n as string).trim() === '' ? null : (n as string).trim()
  if (d.narrative !== after) {
    const before = d.narrative
    d.narrative = after
    d.updated_at = nowIso()
    audit(db, actor, 'update', 'diagnoses', id, { narrative: before }, { narrative: after })
  }
  return diagnosisDetail(db, id)
}
function approveDiagnosis(db: DB, id: string, actor: string) {
  const d = db.diagnoses.find((x) => x.id === id)
  if (!d) throw notFound('진단서를 찾을 수 없습니다.')
  requireDraft(d, '승인할')
  if (d.narrative == null || d.narrative.trim() === '') throw conflict('설명 문구를 입력한 뒤 승인하세요.')
  const now = nowIso()
  Object.assign(d, { status: 'approved' as DiagnosisStatus, approved_by: actor, approved_at: now, updated_at: now })
  audit(db, actor, 'approve', 'diagnoses', id, { status: 'draft' }, { status: 'approved' })
  return diagnosisDetail(db, id)
}

// ---------------------------------------------------------------- 시간표 (TimetableService)

function weekStart(week: string | null) {
  return mondayOf(week ?? todaySeoul())
}
function sortEntries<T extends { weekday: number; startTime: string; className: string }>(e: T[]) {
  return e.sort((a, b) => a.weekday - b.weekday || cmp(a.startTime, b.startTime) || cmp(a.className, b.className))
}
function studentTimetable(db: DB, s: Student, monday: string) {
  const sunday = addDays(monday, 6)
  const entries: Record<string, unknown>[] = []
  for (const e of db.enrollments.filter((x) => x.student_id === s.id && x.start_date <= sunday && (x.end_date == null || x.end_date >= monday))) {
    const c = classById(db, e.class_id)!
    for (const sc of db.class_schedules.filter((x) => x.class_id === c.id)) {
      const date = addDays(monday, sc.weekday - 1)
      if (date >= e.start_date && (e.end_date == null || date <= e.end_date)) {
        entries.push({ classId: c.id, className: c.name, level: c.level, date, weekday: sc.weekday, startTime: sc.start_time, endTime: sc.end_time,
          teacherName: nameOf(db, c.teacher_id), studentCount: null })
      }
    }
  }
  const detail = [s.student_code, s.school, s.grade].filter((v) => v != null && v.trim() !== '').join(' · ')
  return { owner: { kind: 'student', id: s.id, name: s.name, detail }, weekStart: monday,
    entries: sortEntries(entries as { weekday: number; startTime: string; className: string }[]) }
}
function teacherTimetable(db: DB, teacherId: string, name: string, monday: string) {
  const entries = db.classes.filter((c) => c.teacher_id === teacherId && c.active).flatMap((c) =>
    db.class_schedules.filter((s: Schedule) => s.class_id === c.id).map((s) => ({
      classId: c.id, className: c.name, level: c.level, date: addDays(monday, s.weekday - 1), weekday: s.weekday, startTime: s.start_time,
      endTime: s.end_time, teacherName: null, studentCount: currentEnrollments(db, c.id).length })))
  return { owner: { kind: 'teacher', id: teacherId, name, detail: null }, weekStart: monday, entries: sortEntries(entries) }
}

// ---------------------------------------------------------------- 라우터

const num = (v: string | null, d: number) => {
  if (v == null || v === '') return d
  if (!/^-?\d+$/.test(v)) throw badRequest()
  return Number(v)
}
const qp = (sp: URLSearchParams, k: string) => sp.get(k)

export async function handle(req: DemoRequest): Promise<unknown> {
  const db = getDb()
  const url = new URL(req.path, 'http://demo')
  const p = url.pathname.replace(/\/+$/, '')
  const sp = url.searchParams
  const m = req.method.toUpperCase()
  const seg = p.split('/').slice(2) // ['admin', 'students', '{id}', ...]
  const write = <T>(v: T): T => {
    saveDb()
    return v
  }

  if (m === 'GET' && p === '/api/health') return { status: 'UP' }
  if (m === 'POST' && p === '/api/auth/login') return write(login(db, req.body))

  const user = currentUser(db)
  authorize(m, p, user)
  const actor = user?.id ?? ''

  if (m === 'POST' && p === '/api/auth/logout') {
    setSession(null)
    return undefined
  }
  if (m === 'GET' && p === '/api/auth/me') return me(user!)

  // ---- 공개
  if (m === 'GET' && p === '/api/public/courses') return courses(db)
  if (m === 'POST' && p === '/api/public/inquiries') return write(createInquiry(db, req.body))

  // ---- 학생 · 레벨테스트 계정
  if (seg[0] === 's') {
    if (seg[1] === 'timetable' && m === 'GET') {
      const s = db.students.find((x) => x.profile_id === actor)
      if (!s) throw notFound('계정에 연결된 학생 정보가 없습니다. 학원에 문의하세요.')
      return studentTimetable(db, s, weekStart(parseDate(qp(sp, 'week'))))
    }
    if (seg[1] === 'attempts') {
      if (m === 'GET' && seg.length === 2) return write(myAttempts(db, actor))
      const id = parseUuid(seg[2])
      if (m === 'GET' && seg.length === 3) return write(myAttempt(db, id, actor))
      if (m === 'POST' && seg[3] === 'start') return write(startAttempt(db, id, actor))
      if (m === 'PUT' && seg[3] === 'answers') {
        saveAnswer(db, id, req.body, actor)
        return write(undefined)
      }
      if (m === 'POST' && seg[3] === 'submit') return write(submitMine(db, id, actor))
    }
  }
  // ---- 강사
  if (m === 'GET' && p === '/api/t/timetable') return teacherTimetable(db, actor, user!.name, weekStart(parseDate(qp(sp, 'week'))))

  // ---- 대표 · 관리자
  if (seg[0] === 'admin') {
    const a = seg.slice(1)
    const page = () => num(qp(sp, 'page'), 0)
    const size = () => num(qp(sp, 'size'), 20)
    switch (a[0]) {
      case 'students': {
        if (a.length === 1 && m === 'GET') return searchStudents(db, qp(sp, 'q'), parseEnum(qp(sp, 'status'), STUDENT_STATUSES), page(), size())
        if (a.length === 1 && m === 'POST') return write(createStudent(db, readStudentReq(req.body), actor))
        const id = parseUuid(a[1])
        if (a.length === 2 && m === 'GET') return studentDetail(db, id)
        if (a.length === 2 && m === 'PUT') return write(updateStudent(db, id, readStudentReq(req.body), actor))
        if (a[2] === 'notes' && m === 'POST') return write(addStudentNote(db, id, readNote(req.body), actor))
        if (a[2] === 'reset-password' && m === 'POST') return write(resetStudentPassword(db, id, actor))
        if (a[2] === 'attempts' && m === 'GET') {
          return attemptSummaries(db, (x) => x.student_id === id).sort((x, y) => ms(y.created_at) - ms(x.created_at)).map((x) => x.view)
        }
        if (a[2] === 'enrollments' && a.length === 3 && m === 'POST') {
          const b = (req.body ?? {}) as Record<string, unknown>
          const classId = optUuid(b.classId)
          if (classId == null) throw invalid({ classId: '반을 선택하세요.' })
          return write(enroll(db, id, classId, parseDate(b.startDate), actor))
        }
        if (a[2] === 'enrollments' && a[4] === 'end' && m === 'PUT') {
          const b = (req.body ?? {}) as Record<string, unknown>
          return write(endEnrollment(db, id, parseUuid(a[3]), parseDate(b.endDate), actor))
        }
        break
      }
      case 'classes': {
        if (a.length === 1 && m === 'GET') return classList(db, qp(sp, 'all') === 'true')
        if (a.length === 1 && m === 'POST') return write(createClass(db, readClassReq(req.body), actor))
        if (a[1] === 'teachers' && m === 'GET') return teachers(db)
        if (a[1] === 'levels' && m === 'GET') return levels(db)
        const id = parseUuid(a[1])
        if (m === 'GET') return classDetail(db, id)
        if (m === 'PUT') return write(updateClass(db, id, readClassReq(req.body), actor))
        break
      }
      case 'inquiries': {
        if (a.length === 1 && m === 'GET') {
          return searchInquiries(db, qp(sp, 'q'), parseEnum(qp(sp, 'status'), INQUIRY_STATUSES), parseEnum(qp(sp, 'type'), INQUIRY_TYPES), page(), size())
        }
        if (a[1] === 'counts' && m === 'GET') return inquiryCounts(db, qp(sp, 'q'), parseEnum(qp(sp, 'type'), INQUIRY_TYPES))
        const id = parseUuid(a[1])
        if (a.length === 2 && m === 'GET') return inquiryDetail(db, id)
        if (a[2] === 'status' && m === 'PUT') {
          const to = parseEnum(((req.body ?? {}) as Record<string, unknown>).status, INQUIRY_STATUSES)
          if (to == null) throw invalid({ status: '상태를 선택하세요.' })
          return write(changeInquiryStatus(db, id, to, actor))
        }
        if (a[2] === 'notes' && m === 'POST') return write(addInquiryNote(db, id, readNote(req.body), actor))
        if (a[2] === 'student' && m === 'POST') {
          return write(linkInquiryStudent(db, id, optUuid(((req.body ?? {}) as Record<string, unknown>).existingStudentId), actor))
        }
        break
      }
      case 'appointments': {
        if (a.length === 1 && m === 'GET') {
          const from = parseInstant(qp(sp, 'from'))
          const to = parseInstant(qp(sp, 'to'))
          if (from == null || to == null) throw badRequest()
          const counselorId = optUuid(qp(sp, 'counselorId'))
          if (!(ms(to) > ms(from))) throw conflict('조회 기간이 올바르지 않습니다.')
          if (ms(to) - ms(from) > 62 * DAY) throw conflict('한 번에 62일까지 조회할 수 있습니다.')
          return appointmentsWhere(db, (x) => ms(x.starts_at) < ms(to) && ms(x.ends_at) > ms(from) && (counselorId == null || x.counselor_id === counselorId))
        }
        if (a[1] === 'counselors' && m === 'GET') return counselors(db)
        if (a.length === 1 && m === 'POST') return write(createAppointment(db, req.body, actor))
        const id = parseUuid(a[1])
        if (a.length === 2 && m === 'PUT') return write(updateAppointment(db, id, req.body, actor))
        if (a[2] === 'status' && m === 'PUT') return write(changeAppointmentStatus(db, id, req.body, actor))
        break
      }
      case 'tests':
        if (a[1] === 'level' && m === 'GET') return levelTests(db)
        break
      case 'attempts': {
        if (a.length === 1 && m === 'GET') return searchAttempts(db, qp(sp, 'q'), parseEnum(qp(sp, 'status'), ATTEMPT_STATUSES), page(), size())
        if (a.length === 1 && m === 'POST') return write(issueAttempt(db, req.body, actor))
        if (a[1] === 'counts' && m === 'GET') return attemptCounts(db, qp(sp, 'q'))
        const id = parseUuid(a[1])
        if (a.length === 2 && m === 'GET') return attemptDetail(db, id)
        if (a.length === 2 && m === 'DELETE') {
          cancelAttempt(db, id, actor)
          return write(undefined)
        }
        if (a[2] === 'account' && m === 'POST') return write(reissueAccount(db, id, actor))
        if (a[2] === 'submit' && m === 'POST') return write(forceSubmit(db, id, actor))
        if (a[2] === 'items' && a[4] === 'score' && m === 'PUT') return write(manualScore(db, id, parseUuid(a[3]), req.body, actor))
        if (a[2] === 'diagnoses' && m === 'POST') return write(regenerate(db, id, actor))
        break
      }
      case 'diagnoses': {
        const id = parseUuid(a[1])
        if (a.length === 2 && m === 'GET') return diagnosisDetail(db, id)
        if (a[2] === 'narrative' && m === 'PUT') return write(updateNarrative(db, id, req.body, actor))
        if (a[2] === 'approve' && m === 'POST') return write(approveDiagnosis(db, id, actor))
        break
      }
      case 'notifications': {
        if (a.length === 1 && m === 'GET') {
          return searchNotifications(db, qp(sp, 'q'), parseEnum(qp(sp, 'status'), NOTIFICATION_STATUSES), page(), size())
        }
        if (a[1] === 'counts' && m === 'GET') return notificationCounts(db, qp(sp, 'q'))
        if (a[2] === 'resend' && m === 'POST') {
          resendNotification(db, parseUuid(a[1]), actor)
          return write(undefined)
        }
        break
      }
      case 'settings': {
        if (a[1] !== 'level-test') break
        if (a.length === 2 && m === 'GET') return { accountMinutes: settingMinutes(db) }
        if (a.length === 2 && m === 'PUT') {
          const v = ((req.body ?? {}) as Record<string, unknown>).accountMinutes
          if (typeof v !== 'number' || !Number.isInteger(v)) throw badRequest()
          if (v < 10) throw invalid({ accountMinutes: '10분 이상으로 정하세요.' })
          if (v > 1440) throw invalid({ accountMinutes: '24시간(1440분) 이하로 정하세요.' })
          const before = settingMinutes(db)
          const row = db.app_settings.find((s) => s.key === 'level_test_account_minutes')
          if (row) row.value = String(v)
          else db.app_settings.push({ key: 'level_test_account_minutes', value: String(v) })
          audit(db, actor, 'update', 'app_settings', null, { level_test_account_minutes: before }, { level_test_account_minutes: v })
          return write({ accountMinutes: v })
        }
        if (a[2] === 'accounts' && m === 'GET') {
          return db.attempts.map((x) => ({ x, p: profileById(db, x.taker_id), s: studentById(db, x.student_id)! }))
            .filter(({ p }) => p?.expires_at != null && ms(p.expires_at) > Date.now())
            .sort((u, v) => ms(v.p!.expires_at!) - ms(u.p!.expires_at!))
            .map(({ x, p, s }) => ({ attemptId: x.id, loginId: p!.login_id, studentId: s.id, studentName: s.name, studentCode: s.student_code,
              status: x.status, createdAt: kst(p!.created_at), expiresAt: kst(p!.expires_at) }))
        }
        break
      }
      case 'timetables': {
        if (a[1] === 'teachers' && a.length === 2 && m === 'GET') return teachers(db)
        if (a[1] === 'teachers' && m === 'GET') {
          const t = db.profiles.find((x) => x.id === parseUuid(a[2]) && x.role === 'teacher')
          if (!t) throw notFound('강사를 찾을 수 없습니다.')
          return teacherTimetable(db, t.id, t.name, weekStart(parseDate(qp(sp, 'week'))))
        }
        if (a[1] === 'students' && m === 'GET') {
          const s = studentById(db, parseUuid(a[2]))
          if (!s) throw notFound('학생을 찾을 수 없습니다.')
          return studentTimetable(db, s, weekStart(parseDate(qp(sp, 'week'))))
        }
        break
      }
    }
  }
  throw new DemoError(404, '없는 주소입니다.')
}

