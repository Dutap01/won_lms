package com.example.webapp.rule;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * 진단 룰: 영역별 점수로 백분율과 취약 영역을 계산한다 (판단은 코드, docs/v1-plan.md "1인 개발 원칙 2").
 * 같은 점수면 항상 같은 결과. 기준이 바뀌면 VERSION 을 올린다 (diagnoses.rule_version 에 남는다).
 *
 * <ul>
 *   <li>백분율: 점수 / 만점 × 100, 반올림</li>
 *   <li>취약 영역: 백분율이 {@link #WEAK_BELOW_PERCENT} 미만인 영역, 낮은 순서 (같으면 시험지 순서)</li>
 * </ul>
 * 발주처 진단 기준 문서를 받으면 기준값을 바꾸고 VERSION 을 올린다.
 */
public final class DiagnosisRule {

    public static final String VERSION = "diagnosis-v1";
    public static final int WEAK_BELOW_PERCENT = 60;

    /** 영역 하나의 점수 (시험지 순서대로 넘긴다) */
    public record AreaInput(String area, BigDecimal score, BigDecimal max) {
    }

    public record AreaResult(String area, BigDecimal score, BigDecimal max, int percent, boolean weak) {
    }

    public record Result(BigDecimal score, BigDecimal max, int percent, List<AreaResult> areas, List<String> weakAreas) {
    }

    private DiagnosisRule() {
    }

    public static Result diagnose(List<AreaInput> inputs) {
        BigDecimal score = BigDecimal.ZERO;
        BigDecimal max = BigDecimal.ZERO;
        List<AreaResult> areas = new ArrayList<>();
        for (AreaInput in : inputs) {
            int pct = percent(in.score(), in.max());
            boolean weak = in.max().signum() > 0 && pct < WEAK_BELOW_PERCENT;
            areas.add(new AreaResult(in.area(), in.score(), in.max(), pct, weak));
            score = score.add(in.score());
            max = max.add(in.max());
        }
        // 정렬은 안정 정렬이라 같은 백분율이면 시험지 순서가 유지된다
        List<String> weakAreas = areas.stream().filter(AreaResult::weak)
                .sorted(Comparator.comparingInt(AreaResult::percent))
                .map(AreaResult::area).toList();
        return new Result(score, max, percent(score, max), List.copyOf(areas), weakAreas);
    }

    public static int percent(BigDecimal score, BigDecimal max) {
        if (max.signum() <= 0) return 0;
        return score.multiply(BigDecimal.valueOf(100)).divide(max, 0, RoundingMode.HALF_UP).intValueExact();
    }
}
