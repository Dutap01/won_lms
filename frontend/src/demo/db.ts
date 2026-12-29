/**
 * 시연 모드(VITE_DEMO=1) 전용 — 브라우저 안의 가짜 DB.
 * seed.json = 개발 백엔드(샘플 계정 · 반 · 학생 150명 · 접수 · 상담 일정 · 임시 레벨테스트 + 응시 몇 건)를 띄워 테이블을 그대로 뽑은 것
 * (setting-script/export_demo_seed.sh). 날짜 · 시각은 열 때마다 "뽑은 날 기준 몇 주 전" 만큼 옮겨 요일을 유지한 채 최근 데이터로 보인다.
 * 고친 내용은 이 브라우저의 localStorage 에만 남는다 (다른 사람에게 보이지 않음).
 */
import seed from './seed.json'

export type Role = 'owner' | 'counselor' | 'teacher' | 'student' | 'test_taker'
export type StudentStatus = 'consulting' | 'test_scheduled' | 'enrolled' | 'paused' | 'withdrawn'
export type InquiryType = 'consult' | 'level_test'
export type InquiryStatus = 'received' | 'contacted' | 'scheduled' | 'completed' | 'canceled'
export type AppointmentStatus = 'scheduled' | 'done' | 'canceled' | 'no_show'
export type AttemptStatus = 'issued' | 'in_progress' | 'submitted' | 'graded'
export type DiagnosisStatus = 'draft' | 'approved' | 'superseded'
export type NotificationStatus = 'queued' | 'sending' | 'succeeded' | 'failed'
export type ItemType = 'choice' | 'short' | 'essay'

export interface Profile {
  id: string; login_id: string; role: Role; name: string; phone: string | null; active: boolean
  last_login_at: string | null; created_at: string; updated_at: string; expires_at: string | null
}
export interface Student {
  id: string; student_code: string; name: string; school: string | null; grade: string | null
  parent_name: string | null; parent_phone: string | null; status: StudentStatus; profile_id: string | null
  memo: string | null; created_at: string; updated_at: string
}
export interface Klass {
  id: string; name: string; level: string; teacher_id: string | null; capacity: number | null; active: boolean
  created_at: string; updated_at: string
}
export interface Schedule { id: string; class_id: string; weekday: number; start_time: string; end_time: string }
export interface Enrollment {
  id: string; student_id: string; class_id: string; start_date: string; end_date: string | null
  created_by: string | null; created_at: string
}
export interface Slot { date: string; time: string }
export interface Inquiry {
  id: string; type: InquiryType; status: InquiryStatus; applicant_name: string; applicant_phone: string
  student_name: string; school: string | null; grade: string | null; preferred_slots: Slot[]; message: string | null
  privacy_agreed: boolean; student_id: string | null; assigned_to: string | null; created_at: string; updated_at: string
}
export interface Note {
  id: string; inquiry_id: string | null; student_id: string | null; author_id: string; content: string; created_at: string
}
export interface Appointment {
  id: string; kind: InquiryType; inquiry_id: string | null; student_id: string | null; counselor_id: string | null
  title: string; starts_at: string; ends_at: string; status: AppointmentStatus; memo: string | null
  created_by: string | null; created_at: string; updated_at: string
}
export interface Curriculum { id: string; level: string; seq: number; title: string; description: string | null }
export interface Item {
  id: string; item_code: string; version: number; type: ItemType; area: string; tags: string[]
  content: { stem?: string; passage?: string; choices?: string[] }
  answer: { choice?: number; accepted?: string[]; rubric?: string }
  points: number; active: boolean; created_at: string
}
export interface Test {
  id: string; kind: 'level' | 'daily'; title: string; level: string | null; time_limit_minutes: number | null
  active: boolean; created_at: string
}
export interface TestItem { test_id: string; seq: number; item_id: string }
export interface Attempt {
  id: string; test_id: string; student_id: string; inquiry_id: string | null; status: AttemptStatus
  issued_by: string | null; started_at: string | null; submitted_at: string | null; graded_at: string | null
  score: number | null; max_score: number | null; rule_version: string | null; created_at: string; taker_id: string | null
}
export interface Response {
  id: string; attempt_id: string; item_id: string; answer: { choice?: number; text?: string } | null
  is_correct: boolean | null; score: number | null; answered_at: string
}
export interface AreaJson { area: string; score: number; max: number; percent: number; weak: boolean }
export interface Diagnosis {
  id: string; student_id: string; attempt_id: string; version: number; rule_version: string
  scores: { score: number; max: number; percent: number; areas: AreaJson[] }
  weak_areas: string[]; recommended_class_id: string | null; narrative: string | null; status: DiagnosisStatus
  approved_by: string | null; approved_at: string | null; created_at: string; updated_at: string
}
export interface Notification {
  id: string; report_id: string | null; template_code: string; to_phone: string; payload: unknown
  status: NotificationStatus; provider_msg_id: string | null; error: string | null; attempts: number
  next_attempt_at: string; sent_at: string | null; created_at: string; updated_at: string
  appointment_id: string | null; dedupe_key: string | null; body: string
}
export interface Setting { key: string; value: string }
export interface Audit {
  id: number; actor_id: string | null; action: string; table_name: string; record_id: string | null
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string
}

export interface DB {
  profiles: Profile[]
  students: Student[]
  classes: Klass[]
  class_schedules: Schedule[]
  enrollments: Enrollment[]
  inquiries: Inquiry[]
  consult_notes: Note[]
  consult_appointments: Appointment[]
  curriculum_items: Curriculum[]
  items: Item[]
  tests: Test[]
  test_items: TestItem[]
  attempts: Attempt[]
  responses: Response[]
  diagnoses: Diagnosis[]
  notifications: Notification[]
  app_settings: Setting[]
  audit_logs: Audit[]
  /** 시연 전용: 로그인 비밀번호 (실제로는 해시만 저장). 없으면 시드 계정 비밀번호 1234 */
  demo: { passwords: Record<string, string>; studentSeq: number }
}

const KEY = 'won-lms-demo-db-v1'
const DAY = 86_400_000
export const DEMO_PASSWORD = '1234'

const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/
const ISO_DATE = /^\d{4}-\d\d-\d\d$/

/** 뽑은 날 → 지금까지 지난 주 수만큼 (요일이 그대로 남도록 7일 단위, 미래로 넘어가지 않게 내림) */
function shiftAll(value: unknown, days: number): unknown {
  if (Array.isArray(value)) return value.map((v) => shiftAll(v, days))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftAll(v, days)]))
  }
  if (typeof value === 'string') {
    if (ISO_TIME.test(value)) return new Date(Date.parse(value) + days * DAY).toISOString()
    if (ISO_DATE.test(value)) return new Date(Date.parse(value + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10)
  }
  return value
}

function fromSeed(): DB {
  const { exportedAt, ...tables } = seed as unknown as Omit<DB, 'demo'> & { exportedAt: string }
  const weeks = Math.max(0, Math.floor((Date.now() - Date.parse(exportedAt)) / (7 * DAY)))
  const db = shiftAll(tables, weeks * 7) as Omit<DB, 'demo'>
  const seq = Math.max(0, ...db.students.map((s) => Number(s.student_code.replace(/\D/g, '')) || 0))
  return { ...db, demo: { passwords: {}, studentSeq: seq } }
}

let db: DB | null = null

export function getDb(): DB {
  if (db) return db
  try {
    const saved = window.localStorage.getItem(KEY)
    if (saved) db = JSON.parse(saved) as DB
  } catch {
    /* 저장소를 못 쓰면 메모리로만 */
  }
  db ??= fromSeed()
  return db
}

export function saveDb(): void {
  if (!db) return
  try {
    window.localStorage.setItem(KEY, JSON.stringify(db))
  } catch {
    /* 용량 초과 등 — 새로고침하면 마지막 저장 상태로 */
  }
}

/** 시연 데이터를 처음 상태로 */
export function resetDb(): void {
  db = fromSeed()
  saveDb()
}
