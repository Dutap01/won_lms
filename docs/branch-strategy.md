# 브랜치 전략

| 브랜치 | 용도 | 직접 push |
|---|---|---|
| `main` | 배포 브랜치 (기본 브랜치). push 되면 GitHub Actions 가 프론트엔드(시연 모드)를 Vercel 에 배포 | PR 로 합치는 것을 권장 |
| `feature/<작업명>` (선택) | 큰 작업을 나눌 때 `main` 에서 분기 → `main` 으로 Pull Request | 허용 |

## 작업 흐름

```bash
git switch -c feature/작업명
# ... 작업 ...
git add -A
git commit            # 커밋 메시지 규칙은 아래 참고
git push origin feature/작업명   # → GitHub 에서 Pull Request
```

1. 합치기 전에 개발 컨테이너에서 `mvn test`, `npm run build` 로 확인한다.
2. `main` 에 합쳐지면 Actions 의 `deploy` 워크플로가 빌드·배포한다. 빌드가 실패하면 기존 배포가 그대로 남는다.
3. 배포 결과는 GitHub **Actions** 탭과 저장소의 **Environments > production** 에서 확인한다. 설정 방법: [deployment.md](deployment.md)

## 커밋 메시지 규칙

제목 한 줄 + 본문에 파일/폴더별 설명을 적는다.

```
제목 (무엇을 했는지 한 줄)

[추가 파일]
- 경로 : 역할 설명
[수정 파일]
- 경로 : 무엇을 바꿨는지
[삭제 파일]
- 경로 : 삭제 이유
[관련 폴더]
- 경로 : 폴더 역할
```
