# 인수인계

- 운영은 [Cloudflare Pages](https://plan-89s.pages.dev)와 Supabase를 사용한다. `develop`에 반영하면 Pages가 자동 배포한다. GitHub 기본 브랜치는 `main`이다.
- 2027-01-01 운영 기록상 마이그레이션은 001~017까지 적용됐다. 014는 일정 삭제 후 공부 기록 보존, 015는 PDF·YouTube 이어보기, 016은 과목·프로젝트 보관, 017은 보관 이력이다.
- PC와 휴대전화에서 실제 푸시를 받았다는 사용자 확인이 있다. 같은 PC에서 Chrome을 완전히 종료했을 때는 받지 못했다.
- Google 로그인과 RLS 설정은 확인 기록이 있다. 운영의 두 계정 간 데이터 격리와 두 기기 간 동기화는 검증이 남아 있다.

## 남은 작업

- 반복 일정의 일괄 수정·삭제([#30](https://github.com/uifnswi/plan/issues/30))는 구현과 예시·내장 DB 검증을 마쳤고 **운영에는 반영하지 않았다.** `202701010018_repeat_groups.sql`을 승인받아 먼저 적용한 다음 `develop`에 병합한다. 순서를 바꾸면 일정을 불러오지 못한다. 절차는 [DEPLOYMENT.md](DEPLOYMENT.md)에 있다.
- 운영 계정으로 삭제 후 기록 보존, 내보내기, 보관·다시 활성화를 확인하는 작업이 남아 있다. 내장 DB와 브라우저 테스트는 예시 데이터나 대체 응답으로 검증한다.
- 실제 YouTube 이어보기는 시작 위치까지 확인했다. 실제 재생 중 위치 저장과 광고, 기기 간 이어보기는 확인이 남아 있다.
- 휴대전화 설치·오프라인 동기화, 운영에서 6MB 초과 업로드 중단 후 재개, Firefox·화면 낭독기 검증이 남아 있다.
- Supabase Auth Site URL이 운영 주소인지 다시 확인한다. 국립중앙도서관 조회는 `NLK_API_KEY` 등록과 실제 ISBN 검증이 남아 있다. 앱 안에서 AI 계획을 만들거나 수정하는 기능은 OpenAI 승인 대기 상태다.
- 과목별 최소 학습 빈도([#21](https://github.com/uifnswi/plan/issues/21))와 지난 기간 리포트·보관 이력([#17](https://github.com/uifnswi/plan/issues/17))은 2027-01-01에 배포했다. 운영 번들을 대체 응답으로 열어 확인했고, 로그인한 운영 계정에서는 확인이 남아 있다. 과목이나 프로젝트를 보관하고 다시 활성화했을 때 `archive_periods`에 이력이 남는지도 이때 본다. 집계 규칙과 한계는 [ARCHITECTURE.md](ARCHITECTURE.md)의 "지난 기간 리포트"에 있다.
- 후속 작업: 직접 옮긴 일정의 지난 달성률([#24](https://github.com/uifnswi/plan/issues/24)), 지난 목표·쉬는 날·자료 진도의 이력([#25](https://github.com/uifnswi/plan/issues/25)), 동시에 돌릴 때 가끔 실패하는 강의 재생 테스트([#26](https://github.com/uifnswi/plan/issues/26))

## 작업 시작

- [AGENTS.md](AGENTS.md)의 이슈·브랜치·커밋 절차와 [DESIGN.md](DESIGN.md)를 따른다.
- 기능 현황은 [README.md](README.md), 구현 규칙은 [ARCHITECTURE.md](ARCHITECTURE.md), 운영 설정과 검증은 [DEPLOYMENT.md](DEPLOYMENT.md)에 있다.
- Node.js 22.19 이상에서 `npm ci`, `npm run typecheck`, `npm test`, `npm run build`를 실행한다. 운영 데이터 변경이나 초기화 없이 작업한다.
