package com.example.webapp.dto.diagnosis;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.example.webapp.jooq.enums.DiagnosisStatus;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * 진단서 (운영자 화면·인쇄). status: 초안 draft · 승인 approved · 이전 버전 superseded.
 * 점수·취약 영역·권장 반은 룰이 계산한 값이고, narrative(설명 문구)만 사람이 고친다.
 */
public record DiagnosisDetail(
        UUID id,
        UUID attemptId,
        UUID studentId,
        String studentCode,
        String studentName,
        @Schema(types = {"string", "null"}) String school,
        @Schema(types = {"string", "null"}) String grade,
        String testTitle,
        @Schema(types = {"string", "null"}, format = "date-time") OffsetDateTime submittedAt,
        int version,
        DiagnosisStatus status,
        /** 계산에 쓴 룰 버전 (예: diagnosis-v1+placement-v1) */
        String ruleVersion,
        BigDecimal score,
        BigDecimal maxScore,
        int percent,
        List<DiagnosisArea> areas,
        /** 취약 영역 (낮은 순서) */
        List<String> weakAreas,
        @Schema(types = {"object", "null"}) RecommendedClass recommendedClass,
        @Schema(types = {"string", "null"}) String narrative,
        @Schema(types = {"string", "null"}) String approvedByName,
        @Schema(types = {"string", "null"}, format = "date-time") OffsetDateTime approvedAt,
        OffsetDateTime createdAt,
        /** 같은 응시의 모든 버전 (최신 먼저) */
        List<DiagnosisVersion> versions) {

    public record DiagnosisArea(String area, BigDecimal score, BigDecimal maxScore, int percent, boolean weak) {
    }

    public record RecommendedClass(UUID id, String name, String level, @Schema(types = {"string", "null"}) String teacherName) {
    }

    public record DiagnosisVersion(UUID id, int version, DiagnosisStatus status, OffsetDateTime createdAt) {
    }
}
