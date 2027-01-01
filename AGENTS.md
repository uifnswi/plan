# 저장소 작업 규칙

- 기능을 추가하거나 수정하기 전에 GitHub 이슈를 만든다.
- `develop`에서 이슈 번호를 포함한 작업 브랜치를 만든다. 예를 들어 이슈 12의 알림 수정은 `fix/12-notification-settings`를 사용한다.
- 변경 사항을 테스트하고 해당 작업 브랜치에 커밋한다. 커밋 본문에 `Refs #12`처럼 이슈 번호를 기록한다.
- 기능 변경은 `main`에 직접 커밋하지 않는다.

## 테스트와 운영

- 화면을 다룰 때 [DESIGN.md](DESIGN.md)를 따른다. 작업 상태는 [HANDOFF.md](HANDOFF.md)에서 확인한다.
- Node.js 22.19 이상에서 `npm ci`, `npm run typecheck`, `npm test`, `npm run build`를 실행한다. 테스트에는 예시 데이터와 내장 테스트 DB를 사용한다.
- PR의 base는 `develop`으로 지정한다. 해당 브랜치에 반영하면 Cloudflare Pages 운영 배포가 시작된다. Actions와 Pages 결과를 확인한다.
- 이슈에는 관련 커밋, 테스트 및 배포 결과를 기록한다. 남은 운영 검증이나 외부 설정이 있으면 이슈를 열어 둔다.
- 시크릿은 플랫폼의 비밀 저장소에 등록한다. `.env.example`에는 이름과 예시 값만 둔다. 운영 데이터는 테스트에 사용하지 않는다.
