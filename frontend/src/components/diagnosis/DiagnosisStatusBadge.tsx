import type { DiagnosisStatus } from '@/types/diagnosis'
import { cn } from '@/utils/cn'

export const DIAGNOSIS_STATUS_LABEL: Record<DiagnosisStatus, string> = {
  draft: '승인 대기',
  approved: '승인',
  superseded: '이전 버전',
}

const TONE: Record<DiagnosisStatus, string> = {
  draft: 'bg-wait/15 text-[#a16207]',
  approved: 'bg-brand-50 text-brand-800',
  superseded: 'bg-track text-muted',
}

export function DiagnosisStatusBadge({ status, className }: { status: DiagnosisStatus; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap', TONE[status], className)}>
      {DIAGNOSIS_STATUS_LABEL[status]}
    </span>
  )
}
