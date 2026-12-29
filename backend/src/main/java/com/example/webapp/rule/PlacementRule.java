package com.example.webapp.rule;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 권장 반 룰: 학년과 레벨테스트 총점 백분율로 레벨을 정하고, 그 레벨의 운영 중인 반 하나를 고른다.
 * 결과는 "권장"일 뿐이고 반 배정은 대표가 확정한다.
 *
 * <p><b>임시 기준 (placement-v1)</b> — 발주처 반 배정 기준 문서를 받기 전까지 쓴다.
 * <ol>
 *   <li>레벨 목록: 운영 중인 반의 레벨을 이름순으로 (예: M1, M2, M3)</li>
 *   <li>기준 레벨: 중1 → 첫 번째, 중2 → 두 번째 … / 고등 → 마지막 / 그 밖(초등·미입력) → 첫 번째</li>
 *   <li>총점 {@link #UP_FROM_PERCENT}% 이상이면 한 단계 위, {@link #DOWN_BELOW_PERCENT}% 미만이면 한 단계 아래 (목록 범위 안에서)</li>
 *   <li>그 레벨의 반 중 정원이 남은 반 → 현재 인원이 적은 반 → 반 이름순</li>
 * </ol>
 */
public final class PlacementRule {

    public static final String VERSION = "placement-v1";
    public static final int UP_FROM_PERCENT = 85;
    public static final int DOWN_BELOW_PERCENT = 50;

    private static final Pattern MIDDLE = Pattern.compile("^중\\s*(\\d)");

    /** 고를 수 있는 반. capacity 가 null 이면 정원 제한 없음 */
    public record ClassOption(UUID id, String name, String level, Integer capacity, int enrolled) {
        boolean hasSeat() {
            return capacity == null || enrolled < capacity;
        }
    }

    private PlacementRule() {
    }

    public static Optional<ClassOption> recommend(String grade, int totalPercent, List<ClassOption> classes) {
        List<String> levels = classes.stream().map(ClassOption::level).distinct().sorted().toList();
        if (levels.isEmpty()) return Optional.empty();

        int index = baseIndex(grade, levels.size());
        if (totalPercent >= UP_FROM_PERCENT) index++;
        else if (totalPercent < DOWN_BELOW_PERCENT) index--;
        String level = levels.get(Math.clamp(index, 0, levels.size() - 1));

        return classes.stream()
                .filter(c -> c.level().equals(level))
                .min(Comparator.comparing((ClassOption c) -> !c.hasSeat())
                        .thenComparingInt(ClassOption::enrolled)
                        .thenComparing(ClassOption::name));
    }

    static int baseIndex(String grade, int levelCount) {
        if (grade == null || grade.isBlank()) return 0;
        String g = grade.trim();
        Matcher m = MIDDLE.matcher(g);
        if (m.find()) return Integer.parseInt(m.group(1)) - 1;
        if (g.startsWith("고")) return levelCount - 1;
        return 0;
    }
}
