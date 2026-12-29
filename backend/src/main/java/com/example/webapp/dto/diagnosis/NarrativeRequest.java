package com.example.webapp.dto.diagnosis;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 진단서 설명 문구 수정 (초안일 때만). 빈 문자열이면 문구를 비운다 */
public record NarrativeRequest(
        @NotNull(message = "설명 문구를 입력하세요.") @Size(max = 5000, message = "5000자 이하로 입력하세요.") String narrative) {
}
