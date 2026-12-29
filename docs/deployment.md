# 배포 가이드

## 구조

```
GitHub (main push) → GitHub Actions (.github/workflows/deploy.yml)
   └─ frontend: VITE_DEMO=1 npm run build → dist → Vercel CLI 로 프로덕션 배포

https://lms-tap.vercel.app   (Vercel 프로젝트 이름: lms-tap)
```

- 배포되는 것은 **프론트엔드(시연 모드)뿐**이다. 백엔드(Spring Boot · PostgreSQL)는 코드로만 올려 둔다.
- 시연 모드(`VITE_DEMO=1`)에서는 `src/api/client.ts` 가 `/api` 를 부르지 않고 `src/demo/server.ts`(백엔드 서비스 로직을 TS 로 옮긴 것)가 브라우저 안에서 답한다.
  - 예시 데이터: `src/demo/seed.json` — 개발 시드(계정 · 반 6개 · 학생 150명 · 접수 · 상담 일정 · 임시 레벨테스트)에 레벨테스트 응시 몇 건을 더해 실제 백엔드에서 뽑은 것. 시각은 연 시각 기준으로 옮겨진다.
  - 계정: owner(대표) · counselor(관리자) · teacher · teacher2 · teacher3(강사) · S-0001(학생), 비밀번호 모두 `1234`. 발급한 레벨테스트 계정(T123456)도 화면에 나온 비밀번호로 들어가진다.
  - 고친 내용은 그 브라우저의 localStorage 에만 저장된다. 로그인은 탭(sessionStorage) 단위.
  - 문자 발송은 가짜 발송기처럼 바로 "발송 완료"로 기록한다 (번호 끝 0000 은 실패).
  - 백엔드 규칙(채점 · 진단 · 반 배정 · 상태 흐름 등)을 바꾸면 `src/demo/server.ts` 도 같이 맞춘다. `src/demo/server.test.ts` 가 주요 주소를 확인한다.
- `frontend/vercel.json`: 없는 경로는 모두 `index.html` 로 돌려 SPA 라우팅.

## 필요한 GitHub Secrets

| 이름 | 값 |
|---|---|
| `VERCEL_API` | Vercel 토큰 (Account Settings → Tokens) |
| `VERCEL_ID` | Vercel 팀 ID (Team Settings → General → Team ID) |

Vercel 프로젝트는 첫 배포 때 없으면 만들어진다 (Git 연결 없이 CLI 배포만 사용).

## 시연 데이터 다시 뽑기

백엔드 시드(`DevDataSeeder`)를 바꿨다면 개발 컨테이너에서 `pg_local reset` 후 백엔드를 띄워 시드가 들어간 뒤 `setting-script/export_demo_seed.sh` 를 실행해 `seed.json` 을 다시 만든다.

## 실제 운영으로 옮길 때 (백엔드 포함)

- `application-prod.yml` 의 환경변수(SPRING_DATASOURCE_* · OWNER_LOGIN_ID · OWNER_PASSWORD · ACADEMY_NAME · ACADEMY_PHONE · NOTIFICATION_SENDER)를 채워 jar 를 실행한다.
- 첫 대표 계정은 `OWNER_LOGIN_ID` / `OWNER_PASSWORD`(8자 이상)로 만들어진다 (`OwnerBootstrap`).
- HTTPS 뒤에서는 `SESSION_COOKIE_SECURE=true`. DB 백업(pg_dump)과 외부 보관은 운영 서버가 정해지면 붙인다.
