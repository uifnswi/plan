# 인수인계

- 운영은 [Cloudflare Pages](https://plan-89s.pages.dev)와 Supabase를 사용한다. `develop`에 반영하면 Pages가 자동 배포한다. GitHub 기본 브랜치는 `main`이다.
- 2027-01-01 운영 기록상 마이그레이션은 001~016까지 적용됐다. 014는 일정 삭제 후 공부 기록 보존, 015는 PDF·YouTube 이어보기, 016은 과목·프로젝트 보관이다.
- PC와 휴대전화에서 실제 푸시를 받았다는 사용자 확인이 있다. 같은 PC에서 Chrome을 완전히 종료했을 때는 받지 못했다.
- Google 로그인과 RLS 설정은 확인 기록이 있다. 운영의 두 계정 간 데이터 격리와 두 기기 간 동기화는 검증이 남아 있다.

## 남은 작업

- 운영 계정으로 삭제 후 기록 보존, 내보내기, 보관·다시 활성화를 확인하는 작업이 남아 있다. 내장 DB와 브라우저 테스트는 예시 데이터나 대체 응답으로 검증한다.
- 실제 YouTube 이어보기는 시작 위치까지 확인했다. 실제 재생 중 위치 저장과 광고, 기기 간 이어보기는 확인이 남아 있다.
- 휴대전화 설치·오프라인 동기화, 운영에서 6MB 초과 업로드 중단 후 재개, Firefox·화면 낭독기 검증이 남아 있다.
- Supabase Auth Site URL이 운영 주소인지 다시 확인한다. 국립중앙도서관 조회는 `NLK_API_KEY` 등록과 실제 ISBN 검증이 남아 있다. 앱 안에서 AI 계획을 만들거나 수정하는 기능은 OpenAI 승인 대기 상태다.
- **지난 기간 리포트와 보관 이력([#17](https://github.com/uifnswi/plan/issues/17))**은 구현했고 운영 DB에는 아직 적용하지 않았다. 마이그레이션 017을 먼저 적용한 다음 화면을 배포한다. 순서와 영향은 [DEPLOYMENT.md](DEPLOYMENT.md), 집계 규칙과 한계는 [ARCHITECTURE.md](ARCHITECTURE.md)의 "지난 기간 리포트"에 있다.

## 작업 시작

- [AGENTS.md](AGENTS.md)의 이슈·브랜치·커밋 절차와 [DESIGN.md](DESIGN.md)를 따른다.
- 기능 현황은 [README.md](README.md), 구현 규칙은 [ARCHITECTURE.md](ARCHITECTURE.md), 운영 설정과 검증은 [DEPLOYMENT.md](DEPLOYMENT.md)에 있다.
- Node.js 22.19 이상에서 `npm ci`, `npm run typecheck`, `npm test`, `npm run build`를 실행한다. 운영 데이터 변경이나 초기화 없이 작업한다.
