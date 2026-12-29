package com.example.webapp.dto.diagnosis;

import java.util.UUID;

import com.example.webapp.jooq.enums.DiagnosisStatus;

/** 응시 결과 화면에서 최신 진단서로 이동할 때 쓰는 요약 */
public record DiagnosisRef(UUID id, int version, DiagnosisStatus status) {
}
