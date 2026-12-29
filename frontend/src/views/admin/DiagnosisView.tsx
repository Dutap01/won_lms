// 진단서 (대표·관리자): 룰이 계산한 영역별 점수·취약 영역·권장 반 + 설명 문구. 초안은 문구 수정, 대표가 승인, 인쇄.
// 이전 버전(superseded)은 읽기만. 버전은 주소의 id 로 고른다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2, LoaderCircle, Printer, RefreshCw, TriangleAlert } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { approveDiagnosis, getDiagnosis, regenerateDiagnosis, updateDiagnosisNarrative } from '@/api/diagnoses'
import { errorMessage } from '@/api/errors'
import { DiagnosisStatusBadge } from '@/components/diagnosis/DiagnosisStatusBadge'
import { Topbar } from '@/components/layout/Topbar'
import { formatScore } from '@/components/test/AttemptStatusBadge'
import { Card } from '@/components/ui/Card'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { useAuthStore } from '@/stores/authStore'
import type { DiagnosisDetail } from '@/types/diagnosis'
import { cn } from '@/utils/cn'
import { formatDateTime } from '@/utils/format'

export function DiagnosisView() {
  const { id = '' } = useParams()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['diagnosis', id], queryFn: () => getDiagnosis(id) })
  const onUpdated = (d: DiagnosisDetail) => {
    queryClient.setQueryData(['diagnosis', d.id], d)
    queryClient.invalidateQueries({ queryKey: ['attempt', d.attemptId] })
    queryClient.invalidateQueries({ queryKey: ['attempts'] })
    queryClient.invalidateQueries({ queryKey: ['student', d.studentId] })
  }

  if (query.isError) {
    return (
      <Card hoverLift={false}><p role="alert" className="text-sm text-alert">{errorMessage(query.error, '진단서를 불러오지 못했습니다.')}</p></Card>
    )
  }
  const d = query.data
  if (!d) return <div className="h-96 animate-pulse rounded-card bg-white" aria-label="불러오는 중" />
  const latestId = d.versions[0]?.id

  return (
    <>
      <div className="print:hidden">
        <Link to={`/admin/level-tests/${d.attemptId}`} className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-3.5" aria-hidden /> 응시 결과
        </Link>
        <Topbar title={`${d.studentName} 진단서`} subtitle={<span><span className="font-mono">{d.studentCode}</span> · {d.testTitle}</span>} />
        <ActionBar d={d} latestId={latestId} onUpdated={onUpdated} />
      </div>
      <DiagnosisSheet d={d} onUpdated={onUpdated} />
    </>
  )
}

/** 상태, 버전, 인쇄·다시 만들기·승인 */
function ActionBar({ d, latestId, onUpdated }: { d: DiagnosisDetail; latestId: string | undefined; onUpdated: (d: DiagnosisDetail) => void }) {
  const isOwner = useAuthStore((s) => s.user?.role === 'owner')
  const navigate = useNavigate()
  const approve = useMutation({ mutationFn: () => approveDiagnosis(d.id), onSuccess: onUpdated })
  const regenerate = useMutation({
    mutationFn: () => regenerateDiagnosis(d.attemptId),
    onSuccess: (n) => { onUpdated(n); navigate(`/admin/diagnoses/${n.id}`, { replace: true }) },
  })
  const error = approve.error ?? regenerate.error
  const isLatest = d.id === latestId
  const noNarrative = !d.narrative?.trim()

  return (
    <Card hoverLift={false} className="mb-4 flex flex-wrap items-center gap-3 p-4">
      <DiagnosisStatusBadge status={d.status} />
      <label className="flex items-center gap-1.5 text-xs text-muted">
        버전
        <select value={d.id} onChange={(e) => navigate(`/admin/diagnoses/${e.target.value}`)}
          className="h-8 rounded-lg border border-line bg-white px-2 text-xs font-semibold text-ink outline-none focus:border-brand">
          {d.versions.map((v) => (
            <option key={v.id} value={v.id}>v{v.version} · {formatDateTime(v.createdAt)}{v.status === 'approved' ? ' · 승인' : v.status === 'draft' ? ' · 초안' : ''}</option>
          ))}
        </select>
      </label>
      <div className="ml-auto flex flex-wrap gap-2">
        <button type="button" onClick={() => window.print()}
          className="flex h-9 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-bold text-ink ring-1 ring-line hover:bg-panel">
          <Printer className="size-3.5" aria-hidden /> 인쇄
        </button>
        {isLatest && (
          <button type="button" disabled={regenerate.isPending}
            onClick={() => window.confirm('현재 채점 결과로 새 초안 버전을 만들까요? 지금 버전은 이전 버전이 되고, 새 버전은 다시 승인해야 합니다.') && regenerate.mutate()}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-bold text-ink ring-1 ring-line hover:bg-panel disabled:opacity-50">
            <RefreshCw className={cn('size-3.5', regenerate.isPending && 'animate-spin')} aria-hidden /> 다시 만들기
          </button>
        )}
        {isOwner && d.status === 'draft' && (
          <button type="button" disabled={approve.isPending || noNarrative}
            title={noNarrative ? '설명 문구를 입력한 뒤 승인할 수 있습니다.' : undefined}
            onClick={() => window.confirm('이 진단서를 승인할까요? 승인 후에는 문구를 고칠 수 없습니다.') && approve.mutate()}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-brand px-3.5 text-xs font-bold text-white hover:bg-brand-600 disabled:opacity-40">
            <CheckCircle2 className="size-3.5" aria-hidden /> 승인
          </button>
        )}
      </div>
      {d.status === 'superseded' && latestId && (
        <p className="flex basis-full items-center gap-1.5 text-xs text-[#a16207]">
          <TriangleAlert className="size-3.5" aria-hidden /> 이전 버전입니다.
          <Link to={`/admin/diagnoses/${latestId}`} className="font-semibold underline">최신 버전 보기</Link>
        </p>
      )}
      {d.status === 'draft' && !isOwner && (
        <p className="basis-full text-xs text-muted">설명 문구를 다듬어 두면 대표가 확인 후 승인합니다.</p>
      )}
      {error && <p role="alert" className="basis-full text-xs text-alert">{errorMessage(error)}</p>}
    </Card>
  )
}

/** 진단서 본문 (화면·인쇄 공용) */
function DiagnosisSheet({ d, onUpdated }: { d: DiagnosisDetail; onUpdated: (d: DiagnosisDetail) => void }) {
  return (
    <Card hoverLift={false} index={1} className="mx-auto max-w-[820px] p-6 md:p-9 print:max-w-none print:p-0 print:shadow-none">
      <header className="mb-6 flex items-end justify-between gap-3 border-b-2 border-navy pb-3">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-muted">LEVEL TEST REPORT</p>
          <h2 className="text-2xl font-extrabold tracking-tight text-navy">레벨테스트 진단서</h2>
        </div>
        <p className="text-right text-[11px] text-muted tabular-nums">
          v{d.version}{d.status === 'draft' && ' (초안)'}<br />
          작성 {formatDateTime(d.createdAt)}
        </p>
      </header>

      <dl className="mb-6 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3">
        <Info label="이름" value={d.studentName} />
        <Info label="학년" value={d.grade ?? '-'} />
        <Info label="학교" value={d.school ?? '-'} />
        <Info label="학생 코드" value={<span className="font-mono">{d.studentCode}</span>} />
        <Info label="테스트" value={d.testTitle} />
        <Info label="응시일" value={d.submittedAt ? formatDateTime(d.submittedAt) : '-'} />
      </dl>

      <section className="mb-6 grid gap-5 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <div className="rounded-2xl bg-panel px-4 py-5 text-center print:border print:border-line">
          <p className="text-xs font-semibold text-muted">총점</p>
          <p className="mt-1 text-4xl font-extrabold text-ink tabular-nums">{d.percent}<span className="text-lg">%</span></p>
          <p className="mt-1 text-xs text-muted tabular-nums">{formatScore(d.score, d.maxScore)}</p>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-bold text-ink">영역별 성취도</h3>
          <ul className="space-y-3">
            {d.areas.map((a) => (
              <li key={a.area}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold text-ink">
                    {a.area}
                    {a.weak && <span className="ml-1.5 rounded-full bg-alert/10 px-1.5 py-0.5 text-[10px] font-bold text-alert">보완 필요</span>}
                  </span>
                  <span className="text-xs text-muted tabular-nums">{formatScore(a.score, a.maxScore)} · <b className="text-ink">{a.percent}%</b></span>
                </div>
                <ProgressBar value={a.percent} label={`${a.area} ${a.percent}%`} className="h-2"
                  barClassName={a.percent >= 80 ? 'bg-brand' : a.weak ? 'bg-alert' : 'bg-wait'} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-line px-4 py-3">
          <h3 className="mb-1.5 text-xs font-bold text-muted">보완이 필요한 영역</h3>
          <p className="text-sm font-semibold text-ink">{d.weakAreas.length ? d.weakAreas.join(', ') : '없음 (모든 영역 기준 이상)'}</p>
        </div>
        <div className="rounded-2xl border border-line px-4 py-3">
          <h3 className="mb-1.5 text-xs font-bold text-muted">권장 반</h3>
          {d.recommendedClass ? (
            <p className="text-sm font-semibold text-ink">
              {d.recommendedClass.name} <span className="font-normal text-muted">· {d.recommendedClass.level}{d.recommendedClass.teacherName && ` · ${d.recommendedClass.teacherName} 선생님`}</span>
            </p>
          ) : <p className="text-sm text-muted">운영 중인 반이 없어 권장 반을 정하지 못했습니다.</p>}
          <p className="mt-1 text-[11px] text-muted print:hidden">참고용입니다. 반 배정은 대표가 확정합니다.</p>
        </div>
      </section>

      <section className="mb-6">
        <h3 className="mb-2 text-sm font-bold text-ink">종합 의견</h3>
        {d.status === 'draft'
          ? <NarrativeEditor d={d} onUpdated={onUpdated} />
          : <NarrativeText text={d.narrative} />}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11px] text-muted">
        <span>{d.approvedAt ? `승인 ${formatDateTime(d.approvedAt)}${d.approvedByName ? ` · ${d.approvedByName}` : ''}` : '승인 전'}</span>
        <span className="font-mono">{d.ruleVersion}</span>
      </footer>
    </Card>
  )
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-16 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 font-semibold text-ink">{value}</dd>
    </div>
  )
}

function NarrativeText({ text }: { text: string | null }) {
  return text?.trim()
    ? <p className="rounded-2xl bg-panel px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-ink print:bg-transparent print:px-0">{text}</p>
    : <p className="text-sm text-muted">작성된 의견이 없습니다.</p>
}

/** 초안 문구 수정. 인쇄할 때는 입력창 대신 글만 */
function NarrativeEditor({ d, onUpdated }: { d: DiagnosisDetail; onUpdated: (d: DiagnosisDetail) => void }) {
  const [value, setValue] = useState(d.narrative ?? '')
  useEffect(() => setValue(d.narrative ?? ''), [d.id, d.narrative])
  const mutation = useMutation({ mutationFn: (text: string) => updateDiagnosisNarrative(d.id, text), onSuccess: onUpdated })
  const dirty = value.trim() !== (d.narrative ?? '').trim()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    mutation.mutate(value)
  }

  return (
    <>
      <form onSubmit={onSubmit} className="print:hidden">
        <label htmlFor="narrative" className="sr-only">종합 의견</label>
        <textarea id="narrative" rows={6} maxLength={5000} value={value} onChange={(e) => setValue(e.target.value)}
          placeholder="학생의 강점과 보완할 점, 권장 학습 방향을 적으세요. (AI 초안 문구 연동은 다음 단계에서 추가됩니다)"
          className="w-full rounded-xl border border-line bg-white px-3.5 py-3 text-sm leading-relaxed text-ink outline-none placeholder:text-muted/70 focus:border-brand focus:ring-2 focus:ring-brand/20" />
        <div className="mt-2 flex items-center justify-between gap-2">
          {mutation.isError
            ? <p role="alert" className="text-xs text-alert">{errorMessage(mutation.error)}</p>
            : <span className="text-[11px] text-muted">{dirty ? '저장하지 않은 변경이 있습니다.' : mutation.isSuccess ? '저장했습니다.' : ''}</span>}
          <button type="submit" disabled={!dirty || mutation.isPending}
            className="flex h-9 items-center rounded-xl bg-navy px-4 text-xs font-bold text-white hover:opacity-90 disabled:opacity-40">
            {mutation.isPending ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : '문구 저장'}
          </button>
        </div>
      </form>
      <div className="hidden print:block"><NarrativeText text={d.narrative} /></div>
    </>
  )
}
