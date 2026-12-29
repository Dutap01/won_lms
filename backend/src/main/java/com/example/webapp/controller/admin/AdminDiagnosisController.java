package com.example.webapp.controller.admin;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.example.webapp.dto.diagnosis.DiagnosisDetail;
import com.example.webapp.dto.diagnosis.NarrativeRequest;
import com.example.webapp.security.AppUser;
import com.example.webapp.service.DiagnosisService;

import jakarta.validation.Valid;

/** 진단서: 조회·설명 문구 수정·다시 만들기는 대표·관리자, 승인은 대표만 (SecurityConfig) */
@RestController
public class AdminDiagnosisController {

    private final DiagnosisService diagnosisService;

    public AdminDiagnosisController(DiagnosisService diagnosisService) {
        this.diagnosisService = diagnosisService;
    }

    @GetMapping("/api/admin/diagnoses/{id}")
    public DiagnosisDetail detail(@PathVariable UUID id) {
        return diagnosisService.detail(id);
    }

    /** 설명 문구 수정 (초안만) */
    @PutMapping("/api/admin/diagnoses/{id}/narrative")
    public DiagnosisDetail updateNarrative(@PathVariable UUID id, @Valid @RequestBody NarrativeRequest req,
            @AuthenticationPrincipal AppUser user) {
        return diagnosisService.updateNarrative(id, req.narrative(), user.id());
    }

    /** 승인 (대표만) */
    @PostMapping("/api/admin/diagnoses/{id}/approve")
    public DiagnosisDetail approve(@PathVariable UUID id, @AuthenticationPrincipal AppUser user) {
        return diagnosisService.approve(id, user.id());
    }

    /** 진단서 새 초안 버전 만들기 (채점 완료된 응시). 이전 버전은 superseded */
    @PostMapping("/api/admin/attempts/{attemptId}/diagnoses")
    @ResponseStatus(HttpStatus.CREATED)
    public DiagnosisDetail regenerate(@PathVariable UUID attemptId, @AuthenticationPrincipal AppUser user) {
        return diagnosisService.regenerate(attemptId, user.id());
    }
}
