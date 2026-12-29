package com.example.webapp.repository;

import static com.example.webapp.jooq.Tables.ATTEMPTS;
import static com.example.webapp.jooq.Tables.CLASSES;
import static com.example.webapp.jooq.Tables.DIAGNOSES;
import static com.example.webapp.jooq.Tables.ENROLLMENTS;
import static com.example.webapp.jooq.Tables.PROFILES;
import static com.example.webapp.jooq.Tables.STUDENTS;
import static com.example.webapp.jooq.Tables.TESTS;
import static org.jooq.impl.DSL.selectCount;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.jooq.DSLContext;
import org.jooq.Record;
import org.springframework.stereotype.Repository;

import com.example.webapp.dto.diagnosis.DiagnosisRef;
import com.example.webapp.dto.diagnosis.DiagnosisDetail.DiagnosisVersion;
import com.example.webapp.jooq.tables.Profiles;
import com.example.webapp.jooq.tables.records.DiagnosesRecord;
import com.example.webapp.rule.PlacementRule;

@Repository
public class DiagnosisRepository {

    /** 권장 반 담당 강사 / 승인한 사람 (같은 PROFILES 를 두 번 조인) */
    public static final Profiles TEACHER = PROFILES.as("rec_teacher");
    public static final Profiles APPROVER = PROFILES.as("approver");

    private final DSLContext dsl;

    public DiagnosisRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    public Optional<DiagnosesRecord> lockById(UUID id) {
        return dsl.selectFrom(DIAGNOSES).where(DIAGNOSES.ID.eq(id)).forUpdate().fetchOptional();
    }

    /** 응시의 최신 버전 */
    public Optional<DiagnosesRecord> latest(UUID attemptId) {
        return dsl.selectFrom(DIAGNOSES).where(DIAGNOSES.ATTEMPT_ID.eq(attemptId))
                .orderBy(DIAGNOSES.VERSION.desc()).limit(1).fetchOptional();
    }

    public Optional<DiagnosisRef> latestRef(UUID attemptId) {
        return latest(attemptId).map(d -> new DiagnosisRef(d.getId(), d.getVersion(), d.getStatus()));
    }

    public List<DiagnosisVersion> versions(UUID attemptId) {
        return dsl.select(DIAGNOSES.ID, DIAGNOSES.VERSION, DIAGNOSES.STATUS, DIAGNOSES.CREATED_AT)
                .from(DIAGNOSES).where(DIAGNOSES.ATTEMPT_ID.eq(attemptId))
                .orderBy(DIAGNOSES.VERSION.desc())
                .fetch(r -> new DiagnosisVersion(r.value1(), r.value2(), r.value3(), r.value4()));
    }

    /** 진단서 + 학생·테스트·권장 반·승인자 */
    public Optional<Record> detail(UUID id) {
        return dsl.select(DIAGNOSES.asterisk(), STUDENTS.STUDENT_CODE, STUDENTS.NAME, STUDENTS.SCHOOL, STUDENTS.GRADE,
                        TESTS.TITLE, ATTEMPTS.SUBMITTED_AT, CLASSES.NAME, CLASSES.LEVEL, TEACHER.NAME, APPROVER.NAME)
                .from(DIAGNOSES)
                .join(STUDENTS).on(STUDENTS.ID.eq(DIAGNOSES.STUDENT_ID))
                .join(ATTEMPTS).on(ATTEMPTS.ID.eq(DIAGNOSES.ATTEMPT_ID))
                .join(TESTS).on(TESTS.ID.eq(ATTEMPTS.TEST_ID))
                .leftJoin(CLASSES).on(CLASSES.ID.eq(DIAGNOSES.RECOMMENDED_CLASS_ID))
                .leftJoin(TEACHER).on(TEACHER.ID.eq(CLASSES.TEACHER_ID))
                .leftJoin(APPROVER).on(APPROVER.ID.eq(DIAGNOSES.APPROVED_BY))
                .where(DIAGNOSES.ID.eq(id))
                .fetchOptional();
    }

    /** 권장 반 후보: 운영 중인 반 + 지금 소속 학생 수 */
    public List<PlacementRule.ClassOption> classOptions() {
        var enrolled = selectCount().from(ENROLLMENTS)
                .where(ENROLLMENTS.CLASS_ID.eq(CLASSES.ID).and(ENROLLMENTS.END_DATE.isNull()))
                .<Integer>asField("enrolled");
        return dsl.select(CLASSES.ID, CLASSES.NAME, CLASSES.LEVEL, CLASSES.CAPACITY, enrolled)
                .from(CLASSES).where(CLASSES.ACTIVE.isTrue())
                .fetch(r -> new PlacementRule.ClassOption(r.value1(), r.value2(), r.value3(), r.value4(), r.value5()));
    }
}
