package com.example.webapp;

import static com.example.webapp.jooq.Tables.ATTEMPTS;
import static com.example.webapp.jooq.Tables.CLASSES;
import static com.example.webapp.jooq.Tables.DIAGNOSES;
import static com.example.webapp.jooq.Tables.ITEMS;
import static com.example.webapp.jooq.Tables.PROFILES;
import static com.example.webapp.jooq.Tables.STUDENTS;
import static com.example.webapp.jooq.Tables.TESTS;
import static com.example.webapp.jooq.Tables.TEST_ITEMS;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.util.UUID;

import org.jooq.DSLContext;
import org.jooq.JSONB;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.example.webapp.jooq.enums.DiagnosisStatus;
import com.example.webapp.jooq.enums.ItemType;
import com.example.webapp.jooq.enums.StudentStatus;
import com.example.webapp.jooq.enums.TestKind;
import com.example.webapp.jooq.enums.UserRole;
import com.example.webapp.security.AppUser;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 진단서: 채점 완료 → 초안 자동 생성, 재채점 → 새 버전, 문구 수정, 대표 승인, 다시 만들기 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class DiagnosisTests {

    @Autowired MockMvc mvc;
    @Autowired DSLContext dsl;
    @Autowired ObjectMapper mapper;

    private AppUser owner;
    private AppUser counselor;
    private UUID testId;
    private UUID studentId;
    private UUID choiceItem;
    private UUID shortItem;
    private UUID essayItem;
    private UUID m1Class;

    @BeforeEach
    void data() {
        owner = staff("dg-owner", UserRole.owner);
        counselor = staff("dg-counselor", UserRole.counselor);
        testId = dsl.insertInto(TESTS).set(TESTS.KIND, TestKind.level).set(TESTS.TITLE, "진단용 레벨테스트")
                .set(TESTS.TIME_LIMIT_MINUTES, 30).returning(TESTS.ID).fetchOne(TESTS.ID);
        choiceItem = item(1, "DG-1", ItemType.choice, "문법", "{\"stem\":\"She ___ to school.\",\"choices\":[\"go\",\"goes\"]}", "{\"choice\":2}");
        shortItem = item(2, "DG-2", ItemType.short_, "독해", "{\"stem\":\"past of go\"}", "{\"accepted\":[\"went\"]}");
        essayItem = item(3, "DG-3", ItemType.essay, "쓰기", "{\"stem\":\"Introduce yourself.\"}", "{\"rubric\":\"문장 3개 이상\"}");
        studentId = dsl.insertInto(STUDENTS).set(STUDENTS.NAME, "진단학생").set(STUDENTS.GRADE, "중1")
                .set(STUDENTS.SCHOOL, "테스트중").set(STUDENTS.STATUS, StudentStatus.consulting)
                .returning(STUDENTS.ID).fetchOne(STUDENTS.ID);
        m1Class = clazz("진단-중1A", "M1");
        clazz("진단-중2A", "M2");
    }

    private AppUser staff(String loginId, UserRole role) {
        UUID id = dsl.insertInto(PROFILES).set(PROFILES.LOGIN_ID, loginId).set(PROFILES.PASSWORD_HASH, "x")
                .set(PROFILES.ROLE, role).set(PROFILES.NAME, loginId).returning(PROFILES.ID).fetchOne(PROFILES.ID);
        return new AppUser(id, loginId, null, loginId, role, true);
    }

    private UUID item(int seq, String code, ItemType type, String area, String content, String answer) {
        UUID id = dsl.insertInto(ITEMS).set(ITEMS.ITEM_CODE, code).set(ITEMS.TYPE, type).set(ITEMS.AREA, area)
                .set(ITEMS.CONTENT, JSONB.valueOf(content)).set(ITEMS.ANSWER, JSONB.valueOf(answer))
                .set(ITEMS.POINTS, BigDecimal.valueOf(5)).returning(ITEMS.ID).fetchOne(ITEMS.ID);
        dsl.insertInto(TEST_ITEMS).set(TEST_ITEMS.TEST_ID, testId).set(TEST_ITEMS.SEQ, seq).set(TEST_ITEMS.ITEM_ID, id).execute();
        return id;
    }

    private UUID clazz(String name, String level) {
        return dsl.insertInto(CLASSES).set(CLASSES.NAME, name).set(CLASSES.LEVEL, level).set(CLASSES.CAPACITY, 10)
                .returning(CLASSES.ID).fetchOne(CLASSES.ID);
    }

    private MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder b, String body) {
        return b.contentType(MediaType.APPLICATION_JSON).content(body).with(csrf());
    }

    private JsonNode call(MockHttpServletRequestBuilder b) throws Exception {
        String body = mvc.perform(b).andReturn().getResponse().getContentAsString();
        return body.isEmpty() ? null : mapper.readTree(body);
    }

    /** 발급 → 응시 → 제출 (문법 정답, 독해 오답, 서술형 작성) → 응시 id */
    private String submitAttempt() throws Exception {
        JsonNode res = call(json(post("/api/admin/attempts"), "{\"studentId\":\"" + studentId + "\",\"testId\":\"" + testId + "\"}")
                .with(user(counselor)));
        String id = res.at("/attempt/id").asText();
        UUID takerId = dsl.select(ATTEMPTS.TAKER_ID).from(ATTEMPTS).where(ATTEMPTS.ID.eq(UUID.fromString(id))).fetchOne(ATTEMPTS.TAKER_ID);
        var p = dsl.selectFrom(PROFILES).where(PROFILES.ID.eq(takerId)).fetchOne();
        AppUser taker = new AppUser(p.getId(), p.getLoginId(), null, p.getName(), p.getRole(), true);
        mvc.perform(post("/api/s/attempts/" + id + "/start").with(csrf()).with(user(taker))).andExpect(status().isOk());
        answer(id, taker, choiceItem, "\"choice\":2");
        answer(id, taker, shortItem, "\"text\":\"goed\"");
        answer(id, taker, essayItem, "\"text\":\"I am a student.\"");
        mvc.perform(post("/api/s/attempts/" + id + "/submit").with(csrf()).with(user(taker)))
                .andExpect(jsonPath("$.status").value("submitted"));
        return id;
    }

    private void answer(String id, AppUser taker, UUID itemId, String extra) throws Exception {
        mvc.perform(json(put("/api/s/attempts/" + id + "/answers"), "{\"itemId\":\"" + itemId + "\"," + extra + "}").with(user(taker)))
                .andExpect(status().isNoContent());
    }

    private void scoreEssay(String attemptId, int score) throws Exception {
        mvc.perform(json(put("/api/admin/attempts/" + attemptId + "/items/" + essayItem + "/score"), "{\"score\":" + score + "}")
                .with(user(counselor))).andExpect(status().isOk());
    }

    private String latestDiagnosisId(String attemptId) throws Exception {
        return call(get("/api/admin/attempts/" + attemptId).with(user(counselor))).at("/diagnosis/id").asText();
    }

    @Test
    void draftCreatedWhenGradedAndNewVersionOnRegrade() throws Exception {
        String attemptId = submitAttempt();

        // 서술형 채점 전(submitted)에는 진단서가 없다
        mvc.perform(get("/api/admin/attempts/" + attemptId).with(user(counselor)))
                .andExpect(jsonPath("$.diagnosis").isEmpty());

        // 채점 완료 → 초안 v1: 10/15 = 67%, 독해 0% 취약, 중1 + 50~84% → M1 반
        scoreEssay(attemptId, 5);
        String v1 = latestDiagnosisId(attemptId);
        mvc.perform(get("/api/admin/diagnoses/" + v1).with(user(counselor)))
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.ruleVersion").value("diagnosis-v1+placement-v1"))
                .andExpect(jsonPath("$.studentName").value("진단학생"))
                .andExpect(jsonPath("$.score").value(10))
                .andExpect(jsonPath("$.maxScore").value(15))
                .andExpect(jsonPath("$.percent").value(67))
                .andExpect(jsonPath("$.areas[0].area").value("문법"))
                .andExpect(jsonPath("$.areas[0].percent").value(100))
                .andExpect(jsonPath("$.areas[1].weak").value(true))
                .andExpect(jsonPath("$.weakAreas.length()").value(1))
                .andExpect(jsonPath("$.weakAreas[0]").value("독해"))
                .andExpect(jsonPath("$.recommendedClass.id").value(m1Class.toString()))
                .andExpect(jsonPath("$.narrative").isEmpty());

        // 목록에도 진단서 상태가 보인다
        mvc.perform(get("/api/admin/attempts").with(user(counselor)))
                .andExpect(jsonPath("$.items[0].diagnosisId").value(v1))
                .andExpect(jsonPath("$.items[0].diagnosisStatus").value("draft"));

        // 같은 점수로 다시 채점하면 새 버전을 만들지 않는다
        scoreEssay(attemptId, 5);
        assertThat(latestDiagnosisId(attemptId)).isEqualTo(v1);

        // 점수가 바뀌면 v2 초안, v1 은 superseded. 문구는 이어받는다
        mvc.perform(json(put("/api/admin/diagnoses/" + v1 + "/narrative"), "{\"narrative\":\"  독해 보완이 필요합니다.  \"}")
                .with(user(counselor))).andExpect(jsonPath("$.narrative").value("독해 보완이 필요합니다."));
        scoreEssay(attemptId, 2);
        String v2 = latestDiagnosisId(attemptId);
        assertThat(v2).isNotEqualTo(v1);
        mvc.perform(get("/api/admin/diagnoses/" + v2).with(user(counselor)))
                .andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.percent").value(47))
                .andExpect(jsonPath("$.weakAreas[0]").value("독해"))
                .andExpect(jsonPath("$.weakAreas[1]").value("쓰기"))
                .andExpect(jsonPath("$.narrative").value("독해 보완이 필요합니다."))
                .andExpect(jsonPath("$.versions.length()").value(2))
                .andExpect(jsonPath("$.versions[1].status").value("superseded"));
        assertThat(dsl.select(DIAGNOSES.STATUS).from(DIAGNOSES).where(DIAGNOSES.ID.eq(UUID.fromString(v1))).fetchOne(DIAGNOSES.STATUS))
                .isEqualTo(DiagnosisStatus.superseded);

        // 이전 버전은 고칠 수 없다
        mvc.perform(json(put("/api/admin/diagnoses/" + v1 + "/narrative"), "{\"narrative\":\"x\"}").with(user(counselor)))
                .andExpect(status().isConflict());

        // 학생 타임라인에 진단서가 남는다
        mvc.perform(get("/api/admin/students/" + studentId).with(user(counselor)))
                .andExpect(jsonPath("$.timeline[?(@.kind == 'diagnosis')]").isNotEmpty());
    }

    @Test
    void ownerApprovesAndRegenerateMakesNewDraft() throws Exception {
        String attemptId = submitAttempt();
        scoreEssay(attemptId, 5);
        String id = latestDiagnosisId(attemptId);

        // 관리자는 승인할 수 없다
        mvc.perform(post("/api/admin/diagnoses/" + id + "/approve").with(csrf()).with(user(counselor)))
                .andExpect(status().isForbidden());
        // 설명 문구 없이는 승인 불가
        mvc.perform(post("/api/admin/diagnoses/" + id + "/approve").with(csrf()).with(user(owner)))
                .andExpect(status().isConflict());

        mvc.perform(json(put("/api/admin/diagnoses/" + id + "/narrative"), "{\"narrative\":\"문법은 탄탄하고 독해 연습이 필요합니다.\"}")
                .with(user(counselor))).andExpect(status().isOk());
        mvc.perform(post("/api/admin/diagnoses/" + id + "/approve").with(csrf()).with(user(owner)))
                .andExpect(jsonPath("$.status").value("approved"))
                .andExpect(jsonPath("$.approvedByName").value("dg-owner"))
                .andExpect(jsonPath("$.approvedAt").isNotEmpty());

        // 승인 후에는 고칠 수 없고, 다시 승인도 안 된다
        mvc.perform(json(put("/api/admin/diagnoses/" + id + "/narrative"), "{\"narrative\":\"x\"}").with(user(counselor)))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/admin/diagnoses/" + id + "/approve").with(csrf()).with(user(owner)))
                .andExpect(status().isConflict());

        // 다시 만들기 → v2 초안 (문구 이어받음), 승인본은 superseded
        mvc.perform(post("/api/admin/attempts/" + attemptId + "/diagnoses").with(csrf()).with(user(counselor)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.narrative").value("문법은 탄탄하고 독해 연습이 필요합니다."))
                .andExpect(jsonPath("$.versions[1].status").value("superseded"));
    }

    @Test
    void cannotDiagnoseUnfinishedAttempt() throws Exception {
        String attemptId = submitAttempt(); // 서술형 채점 대기
        mvc.perform(post("/api/admin/attempts/" + attemptId + "/diagnoses").with(csrf()).with(user(counselor)))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/admin/diagnoses/" + UUID.randomUUID()).with(user(counselor)))
                .andExpect(status().isNotFound());
    }
}
