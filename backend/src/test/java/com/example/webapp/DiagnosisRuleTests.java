package com.example.webapp;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.example.webapp.rule.DiagnosisRule;
import com.example.webapp.rule.DiagnosisRule.AreaInput;
import com.example.webapp.rule.PlacementRule;
import com.example.webapp.rule.PlacementRule.ClassOption;

/** 진단·권장 반 룰: 같은 점수면 항상 같은 결과 */
class DiagnosisRuleTests {

    private static AreaInput area(String name, int score, int max) {
        return new AreaInput(name, BigDecimal.valueOf(score), BigDecimal.valueOf(max));
    }

    @Test
    void percentAndWeakAreas() {
        var r = DiagnosisRule.diagnose(List.of(area("어휘", 30, 30), area("문법", 17, 30), area("독해", 10, 30), area("쓰기", 6, 10)));
        assertThat(r.score()).isEqualByComparingTo("63");
        assertThat(r.max()).isEqualByComparingTo("100");
        assertThat(r.percent()).isEqualTo(63);
        assertThat(r.areas()).extracting(DiagnosisRule.AreaResult::percent).containsExactly(100, 57, 33, 60);
        // 60% 미만이 취약 (60 은 아님), 낮은 순서
        assertThat(r.weakAreas()).containsExactly("독해", "문법");
    }

    @Test
    void sameScoreKeepsTestOrderAndRounding() {
        var r = DiagnosisRule.diagnose(List.of(area("문법", 1, 3), area("독해", 1, 3)));
        assertThat(r.weakAreas()).containsExactly("문법", "독해");
        assertThat(DiagnosisRule.percent(BigDecimal.valueOf(2), BigDecimal.valueOf(3))).isEqualTo(67); // 66.67 → 67
        assertThat(DiagnosisRule.percent(BigDecimal.ONE, BigDecimal.ZERO)).isZero();
        // 같은 입력이면 같은 결과
        assertThat(DiagnosisRule.diagnose(List.of(area("문법", 1, 3), area("독해", 1, 3)))).isEqualTo(r);
    }

    private static final ClassOption M1A = new ClassOption(UUID.randomUUID(), "중1A", "M1", 2, 2);
    private static final ClassOption M1B = new ClassOption(UUID.randomUUID(), "중1B", "M1", 30, 10);
    private static final ClassOption M2A = new ClassOption(UUID.randomUUID(), "중2A", "M2", null, 5);
    private static final ClassOption M3A = new ClassOption(UUID.randomUUID(), "중3A", "M3", 30, 0);
    private static final List<ClassOption> ALL = List.of(M1A, M1B, M2A, M3A);

    @Test
    void placementByGradeAndScore() {
        assertThat(PlacementRule.recommend("중2", 70, ALL)).contains(M2A);
        assertThat(PlacementRule.recommend("중2", 85, ALL)).contains(M3A);   // 85% 이상 한 단계 위
        assertThat(PlacementRule.recommend("중2", 49, ALL)).contains(M1B);   // 50% 미만 한 단계 아래
        assertThat(PlacementRule.recommend("중3", 95, ALL)).contains(M3A);   // 맨 위에서 더 올라가지 않음
        assertThat(PlacementRule.recommend("고1", 60, ALL)).contains(M3A);   // 고등은 가장 높은 레벨
        assertThat(PlacementRule.recommend(null, 60, ALL)).contains(M1B);    // 학년 없으면 첫 레벨
        assertThat(PlacementRule.recommend("초6", 10, ALL)).contains(M1B);   // 맨 아래에서 더 내려가지 않음
    }

    @Test
    void placementPrefersClassWithSeats() {
        // 중1A 는 정원 2명이 다 찼고 인원도 적지만, 자리가 남은 중1B 를 고른다
        assertThat(PlacementRule.recommend("중1", 70, ALL)).contains(M1B);
        var m1c = new ClassOption(UUID.randomUUID(), "중1C", "M1", 1, 1);
        assertThat(PlacementRule.recommend("중1", 70, List.of(M1A, m1c))).contains(m1c); // 모두 찼으면 인원이 적은 반
        assertThat(PlacementRule.recommend("중1", 70, List.of())).isEmpty();
    }
}
