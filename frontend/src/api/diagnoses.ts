import type { DiagnosisDetail } from '@/types/diagnosis'
import { api } from './client'

// 진단서 (대표·관리자). 승인은 대표만
export const getDiagnosis = (id: string) => api.get<DiagnosisDetail>(`/admin/diagnoses/${id}`)

/** 설명 문구 수정 (초안만). 빈 문자열이면 비운다 */
export const updateDiagnosisNarrative = (id: string, narrative: string) =>
  api.put<DiagnosisDetail>(`/admin/diagnoses/${id}/narrative`, { narrative })

export const approveDiagnosis = (id: string) => api.post<DiagnosisDetail>(`/admin/diagnoses/${id}/approve`)

/** 새 초안 버전 만들기 (채점 완료된 응시). 이전 버전은 superseded */
export const regenerateDiagnosis = (attemptId: string) => api.post<DiagnosisDetail>(`/admin/attempts/${attemptId}/diagnoses`)
