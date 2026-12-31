# AI 맞춤형 학습 플래너

React, Vite, FullCalendar, Recharts로 만든 학습 플래너입니다. 예시 모드와 Supabase 계정 모드를 제공합니다.

## 실행과 테스트

Node.js 22.19 이상에서 실행합니다.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

`npm test`는 JSON 입력 검사와 내장 PostgreSQL 마이그레이션 검증을 실행합니다. 현재 4개 테스트가 통과했습니다. PWA 매니페스트와 서비스 워커는 빌드 결과에서 확인할 수 있습니다.

## Supabase 계정 모드

[.env.example](.env.example)을 `.env.local`로 복사하고 `VITE_DATA_SOURCE=supabase`, 프로젝트 URL과 공개 키를 설정합니다. 마이그레이션, 로그인 설정과 Cloudflare Pages 배포는 [DEPLOYMENT.md](DEPLOYMENT.md)를 참고하세요. 호출 규약은 [API.md](API.md), 설계는 [ARCHITECTURE.md](ARCHITECTURE.md)에 있습니다.

## 기능 상태

| 기능 | 현재 상태 |
|---|---|
| 이메일·Google 로그인, 회원가입, 로그아웃 | SDK와 UI 연결. 호스팅 환경의 콜백·이메일 전달 검증 필요 |
| 프로젝트·과목 목표·자료·일정·고정 일정·설정 | Supabase 저장 연결. 교재 파일은 비공개 버킷, 최대 10 MiB |
| 전체 계획 | 프롬프트 복사, JSON 미리보기, 승인 시 일괄 추가, 가져오기 이력 |
| 통계와 진도 | 저장된 일정 기반 일·주·월 리포트와 과목별 완료율. 자료 진도는 수동 입력 |
| 타이머 | 서버 시각으로 시작과 정지, 새로고침 복구, 계정당 하나 실행. 수동 시간은 기존 완료 기록에서 입력 |
| PWA | 매니페스트와 앱 셸 캐시 빌드. 계정 데이터 오프라인 조회·쓰기 큐 및 실기기 설치 검증은 미완료 |
| 공식 AI·자료 분석 | 구독 사용 권한 확인 대기. 자동 목차·재생목록 분석, 자연어 수정안, AI 호출·사용량 처리는 미구현 |
| 일정·학습 관리 | 요일별 가용 시간, 잠금, 학습 일정 반복, 날짜별 재생성, 자동 재조정·복구, 자료 단위 진도 연결과 전용 코딩테스트 기능은 미구현 |
| 기록과 알림 | 휴식 세션, 과거 타이머 수정, 세션 시각 기준 통계, 사용자 지정 알림과 푸시는 미구현 |
| 운영 | 실제 Supabase 프로젝트, Cloudflare 배포, 브라우저 및 기기 간 통합 테스트는 미검증 |

현재 데이터 작업은 Supabase SDK, RLS, PostgreSQL RPC를 사용합니다. Supabase Edge Functions는 아직 구현되지 않았습니다. 자료 파일 교체와 삭제에서 남을 수 있는 저장소 객체의 자동 정리도 남아 있습니다.
