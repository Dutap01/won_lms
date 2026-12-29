import type { components } from '@/api/schema'

type S = components['schemas']

export type DiagnosisDetail = S['DiagnosisDetail']
export type DiagnosisStatus = DiagnosisDetail['status']
export type DiagnosisArea = S['DiagnosisArea']
export type DiagnosisRef = S['DiagnosisRef']
