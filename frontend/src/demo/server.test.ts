// 시연 서버 동작 확인 (npm test). 실제 백엔드와 같은 규칙인지 주요 흐름만 본다
import { beforeEach, describe, expect, test } from 'vitest'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  }
}
Object.assign(globalThis, { window: { localStorage: memoryStorage() }, sessionStorage: memoryStorage() })

const { handle, DemoError } = await import('./server')
const { resetDb } = await import('./db')

const call = (method: string, path: string, body?: unknown) => handle({ method, path: '/api' + path, body }) as Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
const login = (loginId: string, password = '1234') => call('POST', '/auth/login', { loginId, password })
async function fails(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof DemoError) return e
  }
  throw new Error('실패해야 하는 요청이 성공했습니다')
}

beforeEach(() => {
  resetDb()
  sessionStorage.clear()
})

describe('로그인 · 권한', () => {
  test('샘플 계정으로 로그인하고, 역할에 맞지 않는 주소는 막는다', async () => {
    expect((await fails(call('GET', '/auth/me'))).status).toBe(401)
    expect((await fails(login('owner', 'x'))).body).toEqual({ message: '아이디 또는 비밀번호가 올바르지 않습니다.' })
    expect(await login('Teacher')).toMatchObject({ loginId: 'teacher', role: 'teacher' })
    expect((await fails(call('GET', '/admin/students'))).status).toBe(403)
    expect((await call('GET', '/t/timetable')).entries.length).toBeGreaterThan(0)
    await login('counselor')
    expect((await fails(call('POST', '/admin/classes', {}))).status).toBe(403)
  })
})

describe('상담 접수 → 학생 → 레벨테스트 → 진단서', () => {
  test('전체 흐름', async () => {
    const bad = await fails(call('POST', '/public/inquiries', { type: 'consult', privacyAgreed: false }))
    expect(bad.status).toBe(400)
    const { id } = await call('POST', '/public/inquiries', {
      type: 'level_test', applicantName: '보호자', applicantPhone: '01012345678', studentName: '새학생', grade: '중2',
      preferredSlots: [{ date: '2030-01-07', time: '17:00' }], privacyAgreed: true,
    })
    await login('counselor')
    const linked = await call('POST', `/admin/inquiries/${id}/student`, { existingStudentId: null })
    expect(linked.student.status).toBe('test_scheduled')
    const test = (await call('GET', '/admin/tests/level'))[0]
    const issued = await call('POST', '/admin/attempts', { studentId: linked.student.id, testId: test.id, inquiryId: id })
    expect(issued.loginId).toMatch(/^T\d{6}$/)
    const key = await call('GET', `/admin/attempts/${issued.attempt.id}`)

    await login(issued.loginId, issued.password)
    const started = await call('POST', `/s/attempts/${issued.attempt.id}/start`)
    for (const [i, q] of started.items.entries()) {
      const answer = key.items[i].correctAnswer as string
      if (q.type === 'choice') await call('PUT', `/s/attempts/${started.id}/answers`, { itemId: q.itemId, choice: '①②③④⑤'.indexOf(answer[0]) + 1 })
      else await call('PUT', `/s/attempts/${started.id}/answers`, { itemId: q.itemId, text: answer.split(' / ')[0] })
    }
    expect((await call('POST', `/s/attempts/${started.id}/submit`)).status).toBe('graded')

    await login('counselor')
    const detail = await call('GET', `/admin/attempts/${issued.attempt.id}`)
    expect(detail.summary.score).toBe(100)
    const dId = detail.diagnosis.id
    expect((await fails(call('POST', `/admin/diagnoses/${dId}/approve`))).status).toBe(403)
    await call('PUT', `/admin/diagnoses/${dId}/narrative`, { narrative: '고르게 잘함' })
    await login('owner')
    expect((await call('POST', `/admin/diagnoses/${dId}/approve`)).status).toBe('approved')
    const st = await call('GET', `/admin/students/${linked.student.id}`)
    expect(st.timeline.map((e: { kind: string }) => e.kind)).toContain('diagnosis')
  })
})

describe('상담 일정 · 문자', () => {
  test('일정을 잡으면 접수가 예약확정이 되고 문자가 기록된다', async () => {
    await login('counselor')
    const inq = (await call('GET', '/admin/inquiries?status=received&type=consult')).items[0]
    const start = new Date(Date.now() + 3 * 86_400_000)
    start.setUTCHours(13, 0, 0, 0)
    await call('POST', '/admin/appointments', {
      inquiryId: inq.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 1_800_000).toISOString(),
    })
    expect((await call('GET', `/admin/inquiries/${inq.id}`)).status).toBe('scheduled')
    const sent = await call('GET', '/admin/notifications?q=' + encodeURIComponent(inq.studentName))
    expect(sent.items[0]).toMatchObject({ templateCode: 'appointment_confirmed', status: 'succeeded' })
  })
})
