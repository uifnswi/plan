# 구현 현황과 인수인계

2027-01-01 기준이다. 코드와 운영 설정을 직접 조회해 고쳤다.

- 무엇을 만들어야 하는가: [REQUIREMENTS.md](REQUIREMENTS.md) ("이후 결정"이 우선)
- 어떻게 보여야 하는가: [DESIGN.md](DESIGN.md)
- 배포와 설정 절차: [DEPLOYMENT.md](DEPLOYMENT.md), 호출 규약: [API.md](API.md), 설계와 위험: [ARCHITECTURE.md](ARCHITECTURE.md)

## 먼저 알아야 할 것

- **실제로 쓰고 있는 서비스다.** 운영 DB를 초기화하거나 기존 기록을 지우지 않는다. 유료 서비스는 연결하지 않는다.
- `develop`에 push하면 Cloudflare Pages가 https://plan-89s.pages.dev 에 자동으로 배포한다.
- GitHub 기본 브랜치인 `main`에는 첫 프로토타입 커밋만 있다. 저장소를 새로 받으면 `git switch develop`부터 한다.
- 이 컴퓨터에는 `.env.local`이 없다. 그래서 `npm run dev`는 예시 데이터로 열린다. 운영 화면과 다르다.
- Supabase CLI는 `db` 명령에 `--remote`를 붙여야 운영 DB를 본다. 조회만 할 때는 `db query --remote --read-only`를 쓴다.
- `supabase/config.toml`이 없다. `study-push`는 배포할 때마다 `--no-verify-jwt`를 붙여야 한다. 빼면 예약 호출이 거절돼 알림이 멈춘다.

## 기술과 구조

React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, TanStack Query 5, FullCalendar 7, Recharts 3, PDF.js, tus-js-client, Supabase(Auth, PostgreSQL, Storage, Edge Functions), vite-plugin-pwa. Node.js 22.19 이상.

| 위치 | 내용 |
|---|---|
| `src/app` | 라우트(`routes.ts`), 공통 틀, 로그인 확인, 오류 화면, 오프라인 처리 |
| `src/pages` | 화면 하나에 파일 하나 |
| `src/features` | 오늘, 캘린더, 자료, 타이머, 매니저, 알림, 리포트, 목표의 기능 |
| `src/components` | 공통 UI |
| `src/data` | 데이터 접근, 진도·쪽수·파일 규칙, 오프라인 저장 |
| `src/lib` | 날짜, 색, 도형, 알림 문장 |
| `supabase/migrations` | DB 구조와 RPC, 001~014 |
| `supabase/functions` | `resource-metadata`(교재·유튜브 조회), `study-push`(알림 발송) |
| `tests` | 단위·DB 테스트. `tests/browser`는 Chrome 테스트 |

```
화면 → src/data/hooks.ts → repository.ts의 인터페이스 ─ supabaseRepository.ts   운영
                                                     ├ mock/mockRepository.ts  예시(기본값)
                                                     └ httpRepository.ts       제안만 있고 서버와 맞춰 본 적 없음
```

`VITE_DATA_SOURCE`가 `supabase`, `mock`, `http` 중 하나를 고른다. 타이머, 계획 가져오기, 재조정, 백준, 푸시는 `supabaseRepository.ts`의 함수를 직접 부르며 계정 모드에서만 동작한다.

## 기능 현황

### 구현 완료

| 화면 | 기능 |
|---|---|
| 로그인 `/login` | Google 전용 로그인, 허용되지 않은 계정 안내, 로그아웃, 접근 제한 |
| 오늘 `/` | 일정 완료, 과목별 타임라인과 시험 D-day, 다른 날 일정 완료, 공부 시간 직접 입력 |
| 집중 모드 `/focus` | 시작·일시정지·재개·종료, 휴식 분리, 새로고침 후 복구 |
| 캘린더 `/calendar` | 일·주·월, 끌어서 이동, 과목 필터, 매일·매주 반복 생성, 고정 일정, 쉬는 날, 잠금, 잰 시간 고치기, 확인 후 삭제(공부 기록은 남김) |
| 프로젝트·목표 `/projects` `/goals` | 추가·수정·삭제, 전환, 끝내기와 다시 시작 |
| 자료 `/library` | PDF·이미지·링크, 최대 50MB, 이어 올리기, 기기에만 저장, 용량 표시, PDF 쪽수 자동 반영, 목차 진도, 백준 문제 관리, 원본 내려받기 |
| 자료 보기 `/library/:materialId` | PDF 보기와 진도 저장, 유튜브 강의 재생과 완료 연동 |
| AI 매니저 `/manager` | 프롬프트 복사, JSON 가져오기와 검증, 승인, 변경 기록, 재조정 되돌리기 |
| 리포트 `/report` | 일·주·월, 과목별 시간, 달성률, 연속 일수, 자료 진도 |
| 설정 `/settings` | 쉬는 요일과 날짜, 공부 가능 시간, 자동 재조정, 푸시 알림, 오프라인 저장, 백업 및 내보내기(JSON, CSV, 원본 파일) |

### 부분 구현

| 기능 | 되는 것 | 남은 것 |
|---|---|---|
| 국내 교재 조회 | 코드 배포됨, Open Library 조회 | `NLK_API_KEY`가 없어 국립중앙도서관은 조회하지 않음 |
| AI 계획 | ChatGPT에서 만든 JSON을 붙여 넣기 | 앱 안에서 바로 생성, 자유 입력. OpenAI 승인 필요([절차](CHATGPT-INTEGRATION.md)) |
| 최소 학습 빈도 | 저장, 표시, 프롬프트에 포함 | 지켰는지 확인 |
| 반복 일정 | 한 번에 생성 | 묶음 정보를 저장하지 않아 한꺼번에 수정·삭제할 수 없음 |
| 오프라인 | 연 화면 다시 보기, 일정 완료 저장과 동기화 | 일정 편집, 타이머, 파일 올리기 |
| 푸시 | 종류별 예약 발송 | 실패한 알림 다시 보내기 |

### 미구현

- 내보낸 파일로 데이터 복원
- 지난주, 지난달 리포트를 골라 보기
- 백준 문제 자동 배정, 언어와 목표 난이도 설정
- PDF 글자 검색과 필기, 암호 걸린 PDF
- 영상에서 보던 위치 저장, 유료 강의 사이트 자동 분석
- 기간 교체로 바꾼 일정 되돌리기, 교재 표지 저장

## 운영 상태

"확인"은 2026-12-31에 직접 조회한 것이다. 날짜를 따로 적은 것은 그날 다시 확인했다.

| 항목 | 상태 | 근거 |
|---|---|---|
| Cloudflare Pages | 내보내기와 공부 기록 보존(`0850f44`)까지 배포됨 | 2027-01-01 확인: Pages 배포 성공, 배포 파일에 새 코드가 있음 |
| 마이그레이션 | 001~014 모두 적용 | 2027-01-01 확인 |
| DB 접근 제한 | public 표 14개 모두 RLS 켜짐, 로그인하지 않으면 권한 없음 | 2027-01-01 확인: 설정만. 계정 두 개로 교차 조회는 안 해 봄 |
| Storage | `study-materials` 비공개, 파일당 50MB | 확인 |
| `resource-metadata` | v8 동작 중, 로그인하지 않은 요청은 401 | 확인 |
| `study-push` | v4 동작 중, 시크릿 없는 요청은 401 | 확인 |
| 예약 작업 | `planner-study-push` 매분 실행 중 | 확인 |
| 로그인 | Google만 켜짐, 신규 가입 막힘 | 확인 |

### 외부 서비스 설정

값은 적지 않는다. 이름과 등록 여부만 적는다.

| 어디 | 이름 | 상태 |
|---|---|---|
| Supabase Secrets | `YOUTUBE_DATA_API_KEY` | 등록됨 |
| Supabase Secrets | `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, `PUSH_VAPID_CONTACT`, `PUSH_CRON_SECRET` | 등록됨 |
| Supabase Secrets | `NLK_API_KEY` | **없음.** 사용자가 발급을 기다리는 중 |
| Supabase Vault | `planner_project_url`, `planner_push_cron_secret` | 직접 조회하지 않음. 예약 알림이 발송됐으므로 설정된 것으로 봄 |
| Cloudflare Pages | `VITE_DATA_SOURCE`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_PUSH_VAPID_PUBLIC_KEY` | 대시보드는 보지 않음. 운영 동작으로 미루어 등록됨 |
| Supabase Auth | Site URL | 앞서 `http://localhost:3000`이었음. 바꾸라고 안내했고 이후 확인하지 않음 |
| OpenAI | ChatGPT 연결 | 승인 기록 없음 |

## 확인한 것과 확인하지 않은 것

### 테스트 결과 (2027-01-01, `441d094`. 병합한 `0850f44`와 내용이 같음)

| 검사 | 결과 |
|---|---|
| `npm test` | 44개 통과 |
| `npm run build` | 통과. 큰 묶음 파일 경고만 있음 |
| `tests/browser/smoke.mjs` | 통과 |
| `tests/browser/library.mjs` | 15개 항목 통과 |
| `tests/browser/layout.mjs` | 12개 화면 크기 통과(320~2560px). Safari 엔진은 390, 1440px만 |

브라우저 테스트는 실제 서버 대신 테스트용 응답을 쓴다.

### 운영에서 확인한 것

- 약 34MB, 136쪽 PDF가 서버에 저장됐다.
- 51개 강의 재생목록을 모두 불러왔다.
- 일정 시작 알림 1건을 서버가 정상 발송했다. 기기에 실제로 떴는지는 모른다.
- 마이그레이션 012, 013, 014 적용 전후로 모든 표의 행 수와 내용이 같았다. 014는 접근 정책과 제약도 비교했다.
- 014의 트리거 함수는 테스트한 파일과 같은 내용으로 설치됐다.

### 확인하지 않은 것

- 실제 휴대전화에서의 화면, 홈 화면 설치, 푸시 수신
- 운영에서 일정을 실제로 지웠을 때 기록이 남는지, 운영 계정으로 내보낸 파일의 내용
- 두 기기 사이의 동기화, 두 계정 사이의 접근 차단
- 운영 환경에서 6MB가 넘는 파일의 올리기가 끊겼을 때 이어지는지
- 국립중앙도서관 실제 응답
- Firefox, 화면 낭독기

## 해결한 주요 오류

| 문제 | 원인 | 해결 | 이슈 |
|---|---|---|---|
| PDF가 열리지 않음 | 배포 뒤 옛 화면이 사라진 파일을 요청하면 Pages가 404 대신 HTML을 줌. 교체한 파일은 같은 경로라 옛 파일이 캐시에서 나옴 | 한 번 새로고침해 다시 열기, 교체할 때마다 새 경로 사용, 오류를 단계별로 안내 | #1 |
| 재생목록이 50개에서 끊김 | 첫 페이지만 요청함 | `nextPageToken`으로 5,000개까지 조회 | #3 |
| 31쪽 PDF에 200쪽 입력 가능 | 실제 쪽수를 읽지 않음 | PDF.js로 읽어 전체 분량으로 고정, 넘는 진도는 사용자가 확인 | #5 |
| `db push`가 로컬 DB로 연결됨 | 현재 CLI의 기본 대상이 로컬 | 문서의 명령에 `--remote` 추가 | #8 |
| 시험일이 멀면 오늘 화면이 옆으로 늘어남 | 위치 비율에 상한이 없어 100%를 넘음 | `paceOf`가 0~1로 제한, 기간 뒤 시험은 끝에 따로 표시 | #10 |
| 좁은 화면에서 버튼·글자 잘림 | 줄지 않는 칸과 줄바꿈 없는 묶음 | `minmax(0,1fr)`, `min-w-0`, 줄바꿈 | #10 |
| 일정을 지우면 공부 기록도 사라짐 | `study_sessions`가 일정과 함께 지워짐. 확인도 묻지 않음 | 지우기 직전에 트리거가 기록을 `deleted_task_records`로 옮김, 삭제 전 확인 | #13 |

## 남은 작업

우선순위는 제안이며 사용자가 정한 것이 아니다.

1. **사용자 결정: 요일별 공부 가능 시간.** 사용자는 빼기로 했는데(REQUIREMENTS.md) 설정에 다시 들어가 있다. 자동 재조정과 계획 가져오기가 이 값을 쓴다. 빼려면 하루 분량을 정할 다른 기준이 필요하다. 답을 받기 전에 지우지 않는다.
2. **사용자 작업:** Auth Site URL을 `https://plan-89s.pages.dev`로 바꾸기, 휴대전화 설치와 푸시 수신 확인.
3. **국내 교재 조회 켜기:** 키를 받으면 `npx supabase secrets set NLK_API_KEY=...`로 등록하고 실제 ISBN으로 확인한다.
4. 최소 학습 빈도를 지켰는지 보여 주기.
5. 반복 일정 한꺼번에 수정. 묶음을 저장할 마이그레이션이 필요하다.
6. 지난 기간 리포트.
7. 나머지 미구현 기능. 내보낸 JSON으로 복원하기도 여기에 든다.

GitHub 이슈 #1~#13은 `develop`에 반영했지만 모두 열려 있다. 닫을지는 사용자가 정한다.

## 개발 규칙

- [AGENTS.md](AGENTS.md): 이슈 → `develop`에서 `종류/번호-이름` 브랜치 → 테스트 → 커밋 본문에 `Refs #번호`. `main`에 직접 커밋하지 않는다.
- 커밋 제목은 `종류(범위): 한국어 설명`. 지금까지 쓴 종류는 `add`, `update`, `fix`, `docs`다. `develop`에는 `--no-ff`로 병합했다.
- 화면에서 데이터를 직접 가져오지 않고 `hooks.ts`를 거친다. 기능을 더하면 `repository.ts`와 구현 세 개를 함께 고친다.
- DB 변경은 새 마이그레이션으로만 한다. 이미 적용한 파일은 고치지 않는다.
- 비밀 값은 Supabase Secrets에만 둔다. `VITE_`로 시작하는 값은 브라우저에 공개된다.
- 디자인은 DESIGN.md를 따른다. 색은 과목과 진행에만 쓰고, 그림자와 이모지는 쓰지 않는다. 날짜·시각·목록은 `DatePicker`, `TimePicker`, `Select`로 고른다.
- 화면을 바꾸면 `layout.mjs`로 넘침을 검사한다. `PLANNER_PORT`를 다르게 주면 크기를 나눠 동시에 돌릴 수 있다.

```sh
PLANNER_PORT=4191 node tests/browser/layout.mjs 320x568,768x1024
PLANNER_PORT=4192 node tests/browser/layout.mjs 390x844,1440x900
```

## 동작 규칙과 한계

### 완료와 공부한 날

- 일정이 잡힌 날(`date`)과 끝낸 날(`doneOn`)은 다를 수 있다. 계획 시간과 달성률은 `date`로 센다.
- 계정 모드의 타이머 시간은 `study_sessions`의 실제 시각으로 센다. 일정을 옮겨도 공부한 날은 바뀌지 않는다. 직접 적은 시간(`loggedSeconds`)은 `doneOn`의 공부다.
- 예시 모드의 타이머는 메모리에만 있어 새로고침하면 재던 구간이 사라진다.
- 과목의 `progress`는 일정 완료율이다. 쪽으로 세는 자료의 `completed`와는 연결돼 있지 않다.
- "며칠 밀림"은 `진도율 × 전체 일수 − 지난 일수`이며 쉬는 날을 고려하지 않는다. 시험이 끝나면 더 늘지 않는다(`src/lib/date.ts`의 `paceOf`).

### 삭제와 설정

- 일정을 지우면 DB 트리거 `keep_study_records`가 공부 시간과 타이머 구간을 `deleted_task_records`에 남긴다. 재던 중이면 지운 순간까지 센다. 기록이 없는 일정은 남기지 않는다. 마이그레이션 014 전에 지운 일정의 기록은 없다.
- 남은 기록은 `listKeptRecords`로 읽어 리포트와 오늘 공부 시간에 더한다. 계획 시간, 일정 개수, 달성률에는 넣지 않는다. 남은 기록을 고치거나 지우는 화면은 없다.
- 완료한 일정을 지우면 그 일정으로 완료한 단원은 미완료로 돌아간다. 확인 창에서 알린다.
- 과목을 지우면 일정과 자료도, 프로젝트를 지우면 과목까지 지운다. 자료를 지우면 일정은 남기고 연결만 끊는다. 과목이나 프로젝트를 지우면 `deleted_task_records`의 기록도 지운다. 마지막 프로젝트는 지울 수 없다.
- 쉬는 날은 모든 프로젝트에 함께 적용된다. 공부 가능 시간과 자동 재조정은 프로젝트마다 다르다.
- 자동 재조정은 앱에 접속할 때만 실행된다. 완료, 잠금, 타이머 기록이 있는 일정은 옮기지 않는다.

### 내보내기

- 규칙은 `src/data/exportData.ts`, 화면은 `src/features/settings/DataExport.tsx`와 `src/features/library/OriginalFile.tsx`에 있다. 모든 프로젝트를 읽고, 하나라도 읽지 못하면 파일을 만들지 않는다.
- 넣을 항목을 하나씩 적는 방식이다. 표에 열을 더하면 내보내기에도 더할지 정한다.
- 계정 정보, 푸시 구독, 서버 파일 경로는 넣지 않고 주소의 인증 값은 뺀다. 직접 적은 글은 검사하지 않는다.
- 변경 기록(`plan_revisions`)은 넣지 않는다. 기기에만 둔 파일은 그 기기에서만 받을 수 있다.

### 자료 파일

- `content`는 파일 정보, 링크, `null` 중 하나다. 파일은 `path`(서버 경로)나 `local`(한 기기에만 둔 파일의 식별자)을 가진다. 둘 다 없으면 경로를 저장하기 전에 올린 파일이다.
- `src/data/materialFiles.ts`가 올리기, 받기, 정리를, `localFiles.ts`가 IndexedDB를, `fileRules.ts`가 한도와 오류 문장을 맡는다. mock에서는 파일이 메모리에만 있다.
- 파일을 바꿀 때는 새 경로에 올리고, 자료에 연결한 다음 이전 파일을 지운다. 같은 경로에 덮어쓰면 브라우저 캐시가 옛 파일을 보여 줄 수 있다.
- 6MB가 넘으면 `tus-js-client`로 6MB씩 올린다. 이어 올리기 주소는 24시간 동안 유효하고 로그아웃하면 기록을 지운다.
- PDF 글꼴 정보와 해독기는 `vite.config.ts`에서 `/pdfjs/{버전}/`으로 복사한다. PDF Worker는 PWA에 미리 저장한다.
- 새로 배포하면 열려 있던 화면이 찾는 옛 파일이 사라지고 Cloudflare Pages는 HTML을 돌려준다. `ErrorView`가 이 경우 한 번 새로고침한다.
- 한계: 다른 기기에서 자료를 지워도 이 기기에만 둔 파일은 남는다. 로그아웃할 때 지울 수 있다. 표지 이미지는 조회 화면에서만 보여 주고 저장하지 않는다.

### PDF 쪽수

- 쪽수는 `content.pages`에 저장한다. DB 열을 더하지 않아 마이그레이션이 필요 없다. 규칙은 `src/data/pages.ts`, PDF.js 호출은 `src/features/library/pdf.ts`에 있다.
- 파일을 고르는 순간 쪽수를 읽는다. 암호가 걸렸거나 손상된 PDF는 앱에서 열 수 없으므로 받지 않는다.
- 쪽수를 저장하기 전에 올린 파일은 자료 상세나 편집, 일정 편집에서 처음 볼 때 한 번 받아 센다(`usePdfPages`). `recordPdfPages`는 쪽수만 적고 전체 분량과 진도는 건드리지 않는다. 다르면 `PageFix`가 사용자에게 묻는다.
- 일정의 범위는 "10~12쪽", "p.10", 숫자만 적은 범위를 쪽으로 읽는다. "3강", "1~40번"은 검사하지 않는다. 서버에서는 검사하지 않는다.

### 재생목록 강의

- 규칙은 `src/data/progress.ts`, 재생은 `LessonView.tsx`와 `youtubePlayer.ts`(YouTube IFrame Player API), 상태는 `useLessons.ts`에 있다.
- 강의는 `sections`의 `videoId`와 `url`을 가진다. `videoId`가 없는 예전 강의는 `url`에서 읽고, 완료를 표시할 때 함께 저장한다. 둘 다 없으면 자료 보기 화면에서 목록을 다시 불러와 연결한다.
- 단위가 "강"인 재생목록은 완료 표시의 개수가 진도다. `completed`에는 직접 표시한 개수만 저장하고, 일정으로 끝낸 강의는 보여 줄 때 더한다(`progressOf`). 숫자로만 적은 예전 진도가 더 크면 줄이지 않고 `OldProgress`가 묻는다.
- 완료 표시는 `setSectionsDone`이 저장된 최신 목차를 읽어 해당 항목만 바꾼다. 두 기기에서 정확히 동시에 누르면 하나가 사라질 수 있다.
- 강의를 완료해도 연결된 일정은 완료되지 않는다. 반대로 일정을 끝내면 강의는 완료로 보인다.
- API를 받지 못하면 일반 iframe으로 재생한다. 이때는 자동 재생 차단과 영상 종료를 알 수 없다.
- 한계: 영상 안에서 보던 위치는 저장하지 않는다.

### 고르는 창

`Select`, `DatePicker`, `TimePicker`는 브라우저의 Popover API로 띄운다(`src/components/Picker.tsx`). Chrome 114, Safari 17, Firefox 125보다 오래된 브라우저에서는 열리지 않는다. `name`을 주면 일반 입력처럼 `FormData`에 담긴다. 값은 `2027-01-21`, `19:00` 형식이다. `TimePicker`는 5분 단위로만 고를 수 있지만 이미 저장된 다른 분은 그대로 보여 준다.

### 화면

- 같은 시간에 일정이 여러 개 겹치면 휴대전화의 주간 보기에서 칸이 좁아 글자가 거의 보이지 않는다. 누르면 전체가 열린다.

## 예시 데이터

- `VITE_DATA_SOURCE=mock`에서만 쓴다. 오늘은 2027-01-21로 고정돼 있고(`fixtures.ts`의 `TODAY`), 새로고침하면 처음 상태로 돌아간다.
- 요청서에 있던 값: 프로젝트 이름과 기간, 과목별 목표, 토익 495점, 한능검 2월 13일, 백준 실버 3.
- **임의로 만든 값**: 모든 일정과 공부 기록, 진도율, 자료, 우선순위, 코딩테스트 외 최소 빈도, 한능검·컴활·NCS의 현재 실력, 아르바이트와 시험 시각, 쉬는 날, 끝난 프로젝트.
- 요청서에 없던 시험일은 `null`이다.
