package com.example.webapp.service;

import static com.example.webapp.jooq.Tables.ATTEMPTS;
import static com.example.webapp.jooq.Tables.CLASSES;
import static com.example.webapp.jooq.Tables.DIAGNOSES;
import static com.example.webapp.jooq.Tables.STUDENTS;
import static com.example.webapp.jooq.Tables.TESTS;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.jooq.DSLContext;
import org.jooq.JSONB;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.webapp.dto.diagnosis.DiagnosisDetail;
import com.example.webapp.jooq.enums.AttemptStatus;
import com.example.webapp.jooq.enums.DiagnosisStatus;
import com.example.webapp.jooq.tables.records.AttemptsRecord;
import com.example.webapp.jooq.tables.records.DiagnosesRecord;
import com.example.webapp.repository.AttemptRepository;
import com.example.webapp.repository.DiagnosisRepository;
import com.example.webapp.rule.DiagnosisRule;
import com.example.webapp.rule.PlacementRule;
import com.fasterxml.jackson.databind.JsonNode;

/**
 * 진단서: 채점이 끝난 응시(graded)로 영역별 점수·취약 영역·권장 반을 룰로 계산해 초안(draft)을 만든다.
 *
 * <ul>
 *   <li>채점 결과가 바뀌면(서술형 재채점 등) 덮어쓰지 않고 version+1 새 초안을 만들고, 이전 버전은 superseded</li>
 *   <li>설명 문구(narrative)는 초안일 때만 고친다. 새 버전은 이전 버전의 문구를 이어받는다 (다시 검토해야 하므로 초안)</li>
 *   <li>승인은 대표만 (SecurityConfig), 설명 문구가 있어야 승인할 수 있다</li>
 * </ul>
 * 설명 문구 초안을 AI(파이프라인)로 만드는 것은 ai_jobs 워커 단계에서 붙인다.
 */
@Service
public class DiagnosisService {

    static final String RULE_VERSION = DiagnosisRule.VERSION + "+" + PlacementRule.VERSION;

    private final DSLContext dsl;
    private final AttemptRepository attempts;
    private final DiagnosisRepository diagnoses;
    private final AuditService audit;

    public DiagnosisService(DSLContext dsl, AttemptRepository attempts, DiagnosisRepository diagnoses, AuditService audit) {
        this.dsl = dsl;
        this.attempts = attempts;
        this.diagnoses = diagnoses;
        this.audit = audit;
    }

    /**
     * 채점이 끝난 응시의 진단서를 맞춘다. a 는 잠근 행이어야 한다 (AttemptGrader 가 채점 직후 부른다).
     * 아직 채점 중이면 아무것도 하지 않는다. 최신 버전과 점수·룰 버전이 같으면 그대로 둔다.
     */
    public void refresh(AttemptsRecord a, UUID actorId) {
        if (a.getStatus() != AttemptStatus.graded) return;
        var result = DiagnosisRule.diagnose(areaInputs(a));
        var latest = diagnoses.latest(a.getId()).orElse(null);
        if (latest != null && RULE_VERSION.equals(latest.getRuleVersion()) && sameAreas(latest, result)) return;
        create(a, result, latest, actorId, "generate");
    }

    /** 다시 만들기: 결과가 같아도 새 초안 버전을 만든다 (룰 기준이 바뀌었거나 문구를 처음부터 다시 쓸 때) */
    @Transactional
    public DiagnosisDetail regenerate(UUID attemptId, UUID actorId) {
        var a = attempts.lockById(attemptId).orElseThrow(() -> new NotFoundException("응시를 찾을 수 없습니다."));
        if (a.getStatus() != AttemptStatus.graded) {
            throw new ConflictException("채점이 끝난 응시만 진단서를 만들 수 있습니다.");
        }
        var latest = diagnoses.latest(attemptId).orElse(null);
        UUID id = create(a, DiagnosisRule.diagnose(areaInputs(a)), latest, actorId, latest == null ? "generate" : "regenerate");
        return detail(id);
    }

    @Transactional(readOnly = true)
    public DiagnosisDetail detail(UUID id) {
        var r = diagnoses.detail(id).orElseThrow(DiagnosisService::notFound);
        var d = r.into(DIAGNOSES);
        JsonNode scores = attempts.json(d.getScores());
        List<DiagnosisDetail.DiagnosisArea> areas = new ArrayList<>();
        for (JsonNode n : scores.path("areas")) {
            areas.add(new DiagnosisDetail.DiagnosisArea(n.path("area").asText(), n.path("score").decimalValue(),
                    n.path("max").decimalValue(), n.path("percent").asInt(), n.path("weak").asBoolean()));
        }
        List<String> weak = new ArrayList<>();
        attempts.json(d.getWeakAreas()).forEach(n -> weak.add(n.asText()));
        var recommended = d.getRecommendedClassId() == null ? null
                : new DiagnosisDetail.RecommendedClass(d.getRecommendedClassId(), r.get(CLASSES.NAME), r.get(CLASSES.LEVEL),
                        r.get(DiagnosisRepository.TEACHER.NAME));
        return new DiagnosisDetail(d.getId(), d.getAttemptId(), d.getStudentId(), r.get(STUDENTS.STUDENT_CODE), r.get(STUDENTS.NAME),
                r.get(STUDENTS.SCHOOL), r.get(STUDENTS.GRADE), r.get(TESTS.TITLE),
                r.get(ATTEMPTS.SUBMITTED_AT), d.getVersion(), d.getStatus(), d.getRuleVersion(),
                scores.path("score").decimalValue(), scores.path("max").decimalValue(), scores.path("percent").asInt(),
                areas, weak, recommended, d.getNarrative(), r.get(DiagnosisRepository.APPROVER.NAME), d.getApprovedAt(),
                d.getCreatedAt(), diagnoses.versions(d.getAttemptId()));
    }

    @Transactional
    public DiagnosisDetail updateNarrative(UUID id, String narrative, UUID actorId) {
        var d = diagnoses.lockById(id).orElseThrow(DiagnosisService::notFound);
        requireDraft(d, "고칠");
        String before = d.getNarrative();
        String after = narrative.strip().isEmpty() ? null : narrative.strip();
        if (!Objects.equals(before, after)) {
            d.setNarrative(after);
            d.setUpdatedAt(OffsetDateTime.now());
            d.store();
            audit.record(actorId, "update", "diagnoses", id, mapOf("narrative", before), mapOf("narrative", after));
        }
        return detail(id);
    }

    @Transactional
    public DiagnosisDetail approve(UUID id, UUID actorId) {
        var d = diagnoses.lockById(id).orElseThrow(DiagnosisService::notFound);
        requireDraft(d, "승인할");
        if (d.getNarrative() == null || d.getNarrative().isBlank()) {
            throw new ConflictException("설명 문구를 입력한 뒤 승인하세요.");
        }
        OffsetDateTime now = OffsetDateTime.now();
        d.setStatus(DiagnosisStatus.approved);
        d.setApprovedBy(actorId);
        d.setApprovedAt(now);
        d.setUpdatedAt(now);
        d.store();
        audit.record(actorId, "approve", "diagnoses", id, Map.of("status", DiagnosisStatus.draft), Map.of("status", DiagnosisStatus.approved));
        return detail(id);
    }

    private static void requireDraft(DiagnosesRecord d, String verb) {
        if (d.getStatus() == DiagnosisStatus.superseded) {
            throw new ConflictException("이전 버전입니다. 최신 버전에서 " + verb + " 수 있습니다.");
        }
        if (d.getStatus() != DiagnosisStatus.draft) {
            throw new ConflictException("이미 승인된 진단서입니다. 바꾸려면 다시 만들기로 새 초안을 만드세요.");
        }
    }

    /** 새 버전 초안을 넣고 이전 최신 버전은 superseded 로 바꾼다 */
    private UUID create(AttemptsRecord a, DiagnosisRule.Result result, DiagnosesRecord previous, UUID actorId, String action) {
        String grade = dsl.select(STUDENTS.GRADE).from(STUDENTS).where(STUDENTS.ID.eq(a.getStudentId())).fetchOne(STUDENTS.GRADE);
        UUID recommended = PlacementRule.recommend(grade, result.percent(), diagnoses.classOptions())
                .map(PlacementRule.ClassOption::id).orElse(null);
        int version = previous == null ? 1 : previous.getVersion() + 1;
        OffsetDateTime now = OffsetDateTime.now();
        if (previous != null && previous.getStatus() != DiagnosisStatus.superseded) {
            var before = previous.getStatus();
            previous.setStatus(DiagnosisStatus.superseded);
            previous.setUpdatedAt(now);
            previous.store();
            audit.record(actorId, "supersede", "diagnoses", previous.getId(), Map.of("status", before),
                    Map.of("status", DiagnosisStatus.superseded));
        }
        UUID id = dsl.insertInto(DIAGNOSES)
                .set(DIAGNOSES.STUDENT_ID, a.getStudentId())
                .set(DIAGNOSES.ATTEMPT_ID, a.getId())
                .set(DIAGNOSES.VERSION, version)
                .set(DIAGNOSES.RULE_VERSION, RULE_VERSION)
                .set(DIAGNOSES.SCORES, scoresJson(result))
                .set(DIAGNOSES.WEAK_AREAS, attempts.jsonb(result.weakAreas()))
                .set(DIAGNOSES.RECOMMENDED_CLASS_ID, recommended)
                .set(DIAGNOSES.NARRATIVE, previous == null ? null : previous.getNarrative())
                .returning(DIAGNOSES.ID).fetchOne(DIAGNOSES.ID);
        audit.record(actorId, action, "diagnoses", id, null,
                mapOf("attemptId", a.getId(), "version", version, "percent", result.percent(), "recommendedClassId", recommended));
        return id;
    }

    /** 영역별 점수 (시험지 순서). graded 라 모든 응답에 점수가 있다 */
    private List<DiagnosisRule.AreaInput> areaInputs(AttemptsRecord a) {
        var responses = attempts.responses(a.getId());
        Map<String, BigDecimal[]> acc = new LinkedHashMap<>();
        for (var ti : attempts.testItems(a.getTestId())) {
            var item = ti.item();
            var sum = acc.computeIfAbsent(item.getArea(), k -> new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO});
            var r = responses.get(item.getId());
            if (r != null && r.getScore() != null) sum[0] = sum[0].add(r.getScore());
            sum[1] = sum[1].add(item.getPoints());
        }
        return acc.entrySet().stream().map(e -> new DiagnosisRule.AreaInput(e.getKey(), e.getValue()[0], e.getValue()[1])).toList();
    }

    private JSONB scoresJson(DiagnosisRule.Result result) {
        var areas = result.areas().stream().map(x -> mapOf("area", x.area(), "score", x.score(), "max", x.max(),
                "percent", x.percent(), "weak", x.weak())).toList();
        return attempts.jsonb(mapOf("score", result.score(), "max", result.max(), "percent", result.percent(), "areas", areas));
    }

    /** 저장된 영역별 점수가 새로 계산한 것과 같은지 (숫자는 5 와 5.00 을 같게 본다) */
    private boolean sameAreas(DiagnosesRecord d, DiagnosisRule.Result result) {
        JsonNode stored = attempts.json(d.getScores()).path("areas");
        if (stored.size() != result.areas().size()) return false;
        for (int i = 0; i < stored.size(); i++) {
            JsonNode n = stored.get(i);
            var x = result.areas().get(i);
            if (!n.path("area").asText().equals(x.area())
                    || n.path("score").decimalValue().compareTo(x.score()) != 0
                    || n.path("max").decimalValue().compareTo(x.max()) != 0) {
                return false;
            }
        }
        return true;
    }

    /** null 값을 넣을 수 있는 Map (Map.of 는 null 불가) */
    private static Map<String, Object> mapOf(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    private static NotFoundException notFound() {
        return new NotFoundException("진단서를 찾을 수 없습니다.");
    }
}
