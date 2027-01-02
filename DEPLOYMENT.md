# 배포 가이드

## 운영 상태

2027-01-01 확인 기록 기준으로 운영 주소는 https://plan-89s.pages.dev 이며, `202701010018_repeat_groups.sql`까지 적용됐습니다. 공개 스키마의 앱 테이블 16개에 RLS가 켜져 있었고 로그인하지 않은 요청에는 접근 권한이 없었습니다. 두 계정 사이의 교차 접근은 검증이 남아 있습니다. Storage의 `study-materials` 버킷은 비공개이며 파일당 한도는 50MB입니다.

- `resource-metadata` v8, `study-push` v4, 매분 실행되는 `planner-study-push`의 운영 확인 기록이 있습니다. YouTube 키와 푸시 시크릿은 등록됐고 `NLK_API_KEY`는 발급 대기입니다.
- Google 제공자만 켜져 있고 신규 가입은 막혀 있었습니다. Supabase Auth Site URL이 운영 주소인지 다시 확인하세요.
- 사용자 보고 기준으로 PC와 휴대전화에서 실제 푸시를 수신했습니다. 같은 PC에서 Chrome을 완전히 종료했을 때는 수신하지 못했습니다. 이 결과는 해당 기기의 관찰입니다.

## GitHub Actions와 Pages

`develop` 대상 PR과 `develop` push에서 CI가 실행됩니다. Node.js 22 최신 패치와 lockfile 기반 npm 캐시를 사용하고 `npm ci`, 타입 검사, 단위·내장 PostgreSQL 테스트, 빌드를 순서대로 실행합니다. 실패하면 Actions 실행 화면에서 해당 단계의 로그를 확인합니다. CI는 예시 모드이며 운영 Supabase 주소나 키를 주입하지 않습니다. 브라우저 검증은 Chrome이 있는 환경에서 `npm run test:browser`로 실행합니다.

Pages의 운영 브랜치는 `develop`입니다. GitHub 기본 브랜치가 `main`인 동안 PR을 만들 때 base를 `develop`으로 선택합니다. Pages 배포는 기존 GitHub 연결을 사용합니다. Supabase 마이그레이션과 Edge Function 배포는 별도 절차입니다.

GitHub 기본 브랜치를 `develop`으로 바꾸기 전에 기존 PR의 base, 브랜치 규칙과 자동화의 기본 브랜치 참조를 확인합니다. Pages 대시보드에서 운영 브랜치가 `develop`으로 명시된 것도 확인합니다. CI가 PR에서 성공한 뒤 `develop` 보호 규칙을 구성한다면 `Typecheck, test and build`를 필수 검사 후보로 선택하고 PR 병합과 Pages 배포를 확인합니다. 기본 브랜치 변경과 보호 규칙 적용은 관리자 결정이 필요합니다.

## Supabase

1. 무료 프로젝트를 만들고 PostgreSQL 마이그레이션을 이름 순서대로 모두 적용합니다. Supabase CLI를 사용한다면 이 폴더에서 `supabase init`으로 로컬 설정을 만들고 `supabase link --project-ref <ref>`, `supabase db push --remote`를 실행합니다. CLI 3.8 기준으로 `--remote`가 없으면 로컬 DB를 대상으로 합니다. 기존 데이터가 있는 프로젝트라면 먼저 별도 테스트 프로젝트에서 적용합니다. [마이그레이션 문서](https://supabase.com/docs/guides/deployment/database-migrations)
2. 로그인은 Google 계정만 씁니다. Supabase Auth에 Google OAuth 설정을 등록하고, 이메일 제공자와 신규 가입은 아래 [Google 전용 로그인](#google-전용-로그인)에 따라 끕니다. [Google 인증 문서](https://supabase.com/docs/guides/auth/social-login/auth-google)
3. Site URL을 배포 주소로 지정하고 개발·배포 오리진을 허용 리디렉션 목록에 등록합니다. 현재 앱은 오리진의 루트에서 콜백을 받습니다. PKCE 로그인은 요청한 브라우저에서 마무리합니다. [리디렉션 설정](https://supabase.com/docs/guides/auth/redirect-urls)
4. `supabase functions deploy resource-metadata`로 공개 영상 제목 조회 함수를 배포합니다. 로그인한 사용자 JWT를 확인합니다. 공개 영상 제목 조회에는 YouTube API 키가 필요하지 않습니다. [Edge Function 인증](https://supabase.com/docs/guides/functions/auth)
5. 재생목록·재생시간이 필요하면 Google Cloud에서 YouTube Data API v3 전용으로 제한된 키를 발급하고 Supabase Edge Function Secrets에 `YOUTUBE_DATA_API_KEY`를 추가합니다. 이 단계는 선택 사항입니다. Google Cloud에서 무료 할당량을 유지하고 한도 상향·유료 전환은 직접 승인합니다. [YouTube Data API 시작하기](https://developers.google.com/youtube/data/getting-started)

## Google 전용 로그인

앱에는 이메일 로그인 화면도 코드도 없습니다. 다만 공개 키를 아는 사람이 Auth API를 직접 부르는 것까지 막으려면 Supabase에서도 꺼야 합니다.

1. **먼저 확인합니다.** 이메일로만 가입한 계정은 끄고 나면 들어올 수 없습니다. SQL Editor에서 아래를 실행해 `email`만 있는 계정이 없는지 봅니다.

   ```sql
   select provider, count(*) from auth.identities group by provider;
   ```
2. Supabase 대시보드의 **Authentication → Sign In / Providers → Email**을 열고 **Enable Email provider**를 끈 다음 저장합니다. Google은 그대로 켜 둡니다.
3. 같은 화면의 **Allow new users to sign up**은 꺼 둡니다. 이미 있는 계정은 계속 로그인할 수 있고, 다른 Google 계정은 `signup_disabled`로 거절되며 앱이 이유를 안내합니다.
4. 결과를 확인합니다. `email`은 `false`, `google`과 `disable_signup`은 `true`여야 합니다.

   ```sh
   curl "https://<ref>.supabase.co/auth/v1/settings" -H "apikey: <공개 키>"
   ```

계정과 데이터는 사용자 ID에 연결돼 있어 이 설정으로 지워지지 않습니다. 다른 사람을 들이려면 가입을 잠시 켜고, 그 사람이 한 번 로그인한 뒤 다시 끕니다.

## 교재 조회와 파일 한도

1. 국내 교재를 찾으려면 [국립중앙도서관 Open API](https://www.nl.go.kr/NL/contents/N31101020000.do)에서 인증키를 신청합니다. 키는 저장소에 넣지 말고 Supabase Secrets에만 등록합니다. 키가 없어도 Open Library 조회는 동작합니다.

   ```sh
   npx supabase secrets set NLK_API_KEY=발급받은키
   ```
2. Supabase 대시보드의 Storage 설정에서 전체 파일 크기 한도가 50 MB인지 확인합니다. 버킷 한도는 이 값보다 클 수 없고, 무료 플랜의 최대값도 50 MB입니다. [파일 크기 한도](https://supabase.com/docs/guides/storage/uploads/file-limits)
3. 새 마이그레이션과 함수를 적용합니다. 두 명령 모두 기존 데이터를 지우지 않습니다.

   ```sh
   npx supabase db push --remote --dry-run   # 적용할 목록만 본다
   npx supabase db push --remote
   npx supabase functions deploy resource-metadata
   ```

화면을 먼저 배포해도 기존 기능은 동작합니다. 마이그레이션 `202612310012` 전에는 파일 한도가 10MB이고 서버 용량이 표시되지 않습니다. 함수를 다시 배포하기 전에는 재생목록이 50개까지만 조회되고 교재 제목 검색은 되지 않습니다. 운영 프로젝트에는 2026-12-31에 `202612310013`까지 적용하고 함수도 다시 배포했습니다. 2027-01-01에는 `202701010014`를 적용했습니다. 이 마이그레이션은 화면보다 먼저 적용해야 합니다. 없으면 리포트와 내보내기가 열리지 않습니다. 같은 날 `202701010015`(이어보기)도 적용했습니다. 이것이 없으면 화면은 열리지만 보던 곳이 그 기기에만 남습니다.

**`202701010016_archive.sql`은 화면보다 먼저 적용해야 합니다.** 새 화면은 `subjects.archivedAt`을 읽으므로 이 열이 없으면 과목을 불러오지 못합니다. 예전 화면은 적용한 뒤에도 그대로 동작합니다. 운영 프로젝트에는 2027-01-01에 적용했습니다.

**`202701010017_archive_periods.sql`도 화면보다 먼저 적용해야 합니다.** 운영 프로젝트에는 2027-01-01에 적용했습니다. 적용 전후로 기존 테이블 15개의 행 수와 내용 해시, 기존 권한·정책·함수·트리거가 같았습니다. 보관 중인 항목이 없어 만들어진 이력은 0줄입니다.

- 하는 일: 표 `archive_periods`와 `subjects`, `projects`의 트리거를 하나씩 더하고, 지금 보관 중인 과목과 프로젝트마다 이력을 한 줄 넣습니다. 기존 행과 열은 바꾸지 않습니다.
- 순서: 마이그레이션 적용 → `develop` 병합(Pages 자동 배포) → 리포트, 보관, 내보내기 확인. 예전 화면은 적용한 뒤에도 그대로 동작합니다.
- 화면을 먼저 배포하면 리포트와 내보내기가 열리지 않습니다. 나머지 화면은 동작합니다.
- 적용한 순간부터 이력이 쌓입니다. 적용하기 전에 재활성화한 기간은 나중에도 알 수 없습니다.
- 화면을 되돌려야 하면 이전 배포로 돌립니다. 표와 트리거는 남겨 두어도 예전 화면에 영향이 없습니다.

**`202701010018_repeat_groups.sql`은 화면보다 먼저 적용해야 합니다.** 새 화면은 `study_tasks.repeatId`를 읽으므로 이 열이 없으면 오늘, 캘린더, 리포트, 내보내기의 일정을 불러오지 못합니다. 운영 프로젝트에는 2027-01-01에 화면보다 먼저 적용했습니다. 적용 전후로 기존 테이블 16개의 행 수와 내용 해시, 기존 권한·정책·함수·트리거가 같았습니다. 묶인 기존 일정은 0개입니다.

- 하는 일: `study_tasks`에 비어 있는 열 `repeatId`와 부분 색인을 더하고, 함수 `create_repeated_tasks`, `change_repeated_tasks`, `change_repeated_events`를 만듭니다. 기존 행의 값, 정책, 트리거, 기존 함수는 바꾸지 않습니다. 이미 있는 일정은 묶지 않습니다.
- 잠금: 열을 더하고 색인을 만드는 동안 `study_tasks`의 읽기와 쓰기가 잠깐 멈춥니다. 기본값이 없어 표를 다시 쓰지 않습니다.
- 순서: 마이그레이션 적용 → `develop` 병합(Pages 자동 배포) → 반복 생성, 범위별 수정·삭제 확인. 예전 화면은 적용한 뒤에도 그대로 동작합니다.
- 화면을 되돌려야 하면 이전 배포로 돌립니다. 열과 함수는 남겨 두어도 예전 화면에 영향이 없습니다.

**`202701010019_problem_recommendation.sql`과 `202701010020_solved_account.sql`은 화면보다 먼저, 차례대로 적용해야 합니다. 운영에는 2027-01-01에 적용했습니다.** 새 화면은 `baekjoon_problems.level`과 새 표를 읽으므로, 없으면 코딩테스트 탭, 리포트의 코딩테스트, 내보내기가 열리지 않습니다.

- 019가 하는 일: `baekjoon_problems`에 추천에 쓰는 열과 다른 사이트의 이름·주소 열, 색인을 더하고, 표 `coding_settings`, `baekjoon_attempts`, `solved_requests`와 함수, 트리거 함수를 만듭니다. 번호에서 만들어지는 `url` 열은 지웠다가 같은 값이 나오게 다시 만듭니다. 기존 행의 번호, 제목, 난이도, 유형, 푼 날짜는 바꾸지 않습니다.
- 020이 하는 일: `baekjoon_problems`에 기본값이 거짓인 열 2개를 더하고, 표 `solved_settings`, `solved_accounts`, `solved_tokens`, `solved_states`, `solved_solves`와 함수 4개를 만듭니다. 기존 행은 바꾸지 않습니다.
- 잠금: 열과 색인을 더하고 `url`을 다시 만드는 동안 `baekjoon_problems`의 읽기와 쓰기가 잠깐 멈춥니다.
- 순서: 마이그레이션 적용 → 함수 배포 → `develop` 병합(Pages 자동 배포) → 시크릿 등록. 예전 화면은 적용한 뒤에도 그대로 동작합니다.
- 화면을 되돌려야 하면 이전 배포로 돌립니다. 열과 표는 남겨 두어도 예전 화면에 영향이 없습니다.

## solved.ac 조회와 계정 연결

1. 운영자가 solved.ac에 로그인해 [개발자 약관](https://solved.ac/developer-terms)을 읽고 [앱을 등록](https://backstage.solved.ac/developer/apps)해 Client ID와 Secret을 받습니다. 무료입니다. OAuth 리디렉션 주소에 `https://plan-89s.pages.dev/solved/callback`을 그대로 등록합니다. 로컬에서도 연결해 보려면 `http://localhost:5173/solved/callback`을 더합니다. 개인정보 처리방침 주소는 `https://plan-89s.pages.dev/privacy`입니다.
2. 두 값은 Supabase Secrets에만 둡니다. `VITE_`로 시작하는 환경변수나 저장소에 넣지 않습니다.

   ```sh
   npx supabase secrets set SOLVED_AC_CLIENT_ID=발급받은값 SOLVED_AC_CLIENT_SECRET=발급받은값
   npx supabase functions deploy solved-ac
   ```

   시크릿을 바꾸면 저장한 토큰을 읽을 수 없어 다시 연결해야 합니다.
3. Pages 빌드 환경에 `VITE_PRIVACY_FORM_URL`을 넣습니다. Google Forms의 **응답자 링크**(`https://docs.google.com/forms/d/e/.../viewform` 또는 `https://forms.gle/...`)만 받습니다. 이메일, 편집 화면 주소, 다른 사이트 주소는 표시하지 않고, 이때와 값이 없을 때는 문의 양식을 등록하지 않았다고 나옵니다. 빌드할 때 들어가므로 바꾸면 다시 배포합니다.
4. 코딩테스트 탭에서 추천을 받아 봅니다. 키가 없으면 "solved.ac 연결이 아직 설정되지 않았어요"라고 나오고, 문제 등록과 풀이 기록은 그대로 쓸 수 있습니다.
5. solved.ac를 연결해 동의 화면, 티어와 푼 문제 수, 연결하기 전의 풀이가 모두 오는지, 다시 동기화해도 늘지 않는지 봅니다. 한 시간 뒤 다시 동기화해 토큰 갱신을 확인하고, 연결을 끊은 뒤 `solved_accounts`, `solved_tokens`, `solved_solves`에 행이 없는지 봅니다.

API 명세는 [solved.ac 개발자 문서](https://backstage.solved.ac/developer/docs)에 있습니다. 검색 한 번은 3단위이고 앱마다 초당 2단위씩 회복됩니다.

## Workers AI 학습 계획

2027-01-01에 운영에 적용했습니다. 순서는 마이그레이션 `202701010021_ai_plan.sql` → 시크릿 등록 → `study-plan` 함수 배포 → `develop` 병합이었습니다. 새 화면은 `plan_revisions.source`를 읽으므로 마이그레이션이 없으면 AI 매니저가 열리지 않습니다. 예전 화면은 적용한 뒤에도 그대로 동작합니다.

- 021이 하는 일: 표 `ai_requests`와 함수 4개를 만들고 `plan_revisions`에 기본값이 `import`인 열 `source`를 더합니다. 기존 행의 다른 값, 정책, 함수는 바꾸지 않습니다.
- 되돌릴 때는 이전 화면으로 배포합니다. 표와 열은 남겨 두어도 됩니다. AI만 끄려면 시크릿 `CLOUDFLARE_AI_TOKEN`을 지웁니다.

1. Cloudflare 대시보드의 Workers & Pages에서 계정 요금제가 **Workers Free**인지 확인합니다. Free에서는 한도를 넘으면 오류로 끝나고 요금이 없습니다. Paid에서는 10,000 Neurons를 넘는 만큼 요금이 나옵니다. 앱은 하루 9,000에서 멈추지만 같은 계정의 다른 Workers AI 사용량은 셀 수 없습니다.
2. Workers AI 화면의 **Use REST API**에서 Workers AI 토큰을 만듭니다. 권한은 `Workers AI - Read`와 `Workers AI - Edit`만, 대상은 이 계정만 고릅니다.
3. (2027-01-01에 마쳤고 Gemma 4로 정했습니다. 모델을 바꿀 때만 다시 합니다.) 모델을 견줍니다. 네 모델을 한 번씩 부르며 가장 많이 써도 약 1,600 Neurons입니다.

   ```sh
   CLOUDFLARE_ACCOUNT_ID=계정ID CLOUDFLARE_AI_TOKEN=토큰 node --experimental-strip-types tests/ai/compare-models.mjs
   ```

   뒤에 `gemma,glm 3`을 붙이면 두 모델만 세 번씩 부릅니다(많아도 약 1,720 Neurons). `--replay 폴더`는 저장한 답을 모델 호출 없이 다시 배치합니다.
4. Supabase Secrets에 등록하고 함수를 배포합니다. `VITE_` 환경변수나 저장소에는 넣지 않습니다. 모델을 바꿀 때만 `WORKERS_AI_MODEL`을 등록합니다.

   ```sh
   npx supabase secrets set CLOUDFLARE_ACCOUNT_ID=계정ID CLOUDFLARE_AI_TOKEN=토큰
   npx supabase functions deploy study-plan
   ```
5. 계획을 만들어 미리 보고, 취소하면 일정이 그대로인지, 승인하면 더해지기만 하는지 봅니다. Supabase 무료 플랜의 함수는 150초에 끊기므로 앱은 전체 계획을 120초, 대화를 45초에서 멈춥니다.

AI Gateway는 쓰지 않습니다. 로그나 캐시를 켜면 보낸 글이 저장될 수 있습니다.

## 대화형 AI 매니저

2027-01-02에 운영에 적용했습니다. 다른 환경에도 반드시 이 순서로 적용합니다. 새 함수와 새 화면은 022의 열을 읽으므로, 먼저 배포하면 AI 계획과 프로젝트 조회가 실패합니다. 예전 함수와 화면은 022를 적용한 뒤에도 그대로 동작합니다.

1. `npx supabase db push --remote --dry-run`에 `202701010022_ai_chat.sql` 하나만 나오는지 보고 `npx supabase db push --remote`로 적용합니다.
2. `npx supabase functions deploy study-plan`. 새 시크릿은 없습니다.
3. PR을 `develop`에 병합합니다.
4. 대화로 변경안을 받아 취소하면 일정이 그대로인지, 승인하면 보여 준 것만 바뀌는지, 되돌리면 원래대로인지 봅니다.

- 022가 하는 일: 표 `ai_chats`, `ai_chat_messages`와 함수 9개를 만듭니다. `projects.dayLimits`(기본값 `{}`)와 `plan_revisions`의 `label`, `undo`, `messageId`(기본값 없음)를 더하고, `plan_revisions.kind`에 `chat`을 허용합니다. `replan_missed_tasks`는 날짜별 한도를 먼저 보도록 한 줄만 바뀌며, 한도를 정하지 않은 날은 전과 같습니다. 기존 행의 값, 정책, 다른 함수는 바꾸지 않습니다.
- 되돌릴 때는 이전 화면과 함수를 배포합니다. 표와 열은 남겨 두어도 됩니다.
- 실제 모델은 예시 데이터로 먼저 시험할 수 있습니다. 문장 20개와 6번에 이어서 하는 말까지 많아도 약 2,010 Neurons입니다. 번호를 붙이면 그것만, 뒤에 횟수를 붙이면 되풀이합니다(`chat-requests.mjs 6,14 3`, 많아도 약 920 Neurons). 21~24번은 15번과 비슷한 말이라 번호를 써야 시험합니다.

  ```sh
  CLOUDFLARE_ACCOUNT_ID=계정ID CLOUDFLARE_AI_TOKEN=토큰 node --experimental-strip-types tests/ai/chat-requests.mjs
  ```

## Cloudflare Pages

Pages에 GitHub 저장소를 연결하고 Node.js 22.19 이상, 빌드 명령 `npm run build`, 출력 폴더 `dist`를 설정합니다. 기본 `pages.dev` 도메인을 사용합니다. 빌드 환경에 `VITE_DATA_SOURCE=supabase`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`와 `VITE_PUSH_VAPID_PUBLIC_KEY`를 등록합니다. Vite 공개 환경변수에는 서비스 역할 키나 OAuth 시크릿을 넣지 않습니다. [Cloudflare Pages React 가이드](https://developers.cloudflare.com/pages/framework-guides/deploy-a-react-site/)

Supabase 대시보드에서 조직 플랜이 Free인지 확인한 뒤 프로젝트를 생성합니다. Supabase 가격표에는 무료 프로젝트당 데이터베이스 500 MB와 활성 프로젝트 두 개가 명시돼 있습니다. Cloudflare Pages Free는 월 500회 빌드를 지원합니다. 사용량 대시보드에서 Storage·egress·Edge Function 호출도 확인합니다. 한도 초과 시 데이터 정리 또는 호출량 감소로 대응합니다. [Supabase 가격표](https://supabase.com/pricing) · [Supabase 한도 초과 처리](https://supabase.com/docs/guides/platform/billing-faq) · [Cloudflare Pages 한도](https://developers.cloudflare.com/pages/platform/limits/)

## 운영자가 준비할 정보

- 두 플랫폼의 프로젝트 생성 권한, Pages 빌드에 사용할 GitHub 브랜치와 Supabase 프로젝트 참조 ID를 준비합니다. 로그인 후 CLI를 연결하고 마이그레이션과 Edge Function을 먼저 배포한 뒤 Pages를 배포합니다.
- 배포 후 `pages.dev` 주소를 Auth Site URL과 허용 리디렉션에 넣습니다. 테스트 계정 A·B로 계획 가져오기, 일정 완료와 자료 진도, 백준 중복 등록, 타이머 휴식·이력 수정 경로를 각각 실행한 후 교차 계정 조회를 확인합니다.
- 배포 판정에는 Pages URL, 테스트 브랜치 또는 커밋, 적용한 마이그레이션 버전, 두 계정 테스트의 성공·실패를 기록합니다. 서비스 시크릿은 플랫폼 대시보드나 CLI 비밀 저장소에만 등록합니다.

## 배포 확인

- 시크릿 창에서 보호 경로로 직접 접속해 로그인으로 이동하는지 확인합니다. Google 콜백, 로그아웃도 검사합니다.
- 계정 두 개로 프로젝트를 만든 뒤 서로의 데이터와 파일에 접근할 수 없는지 확인합니다.
- 같은 계정으로 두 기기를 사용해 계획 가져오기, 타이머 복구와 일정 변경의 재조회를 확인합니다.
- 휴대전화에서 HTTPS 설치와 오프라인 캐시, 완료 표시 재접속 동기화를 확인합니다.
- 휴대전화는 앱을 홈 화면에 설치한 상태에서 푸시를 켜고, 닫은 뒤 예약 알림이 오는지 봅니다. iOS와 iPadOS에는 홈 화면 설치 및 사용자 제스처 조건이 있습니다. [WebKit 지원 조건](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

## 무료 Web Push 배포

1. 로컬에서 `npx web-push generate-vapid-keys`로 프로젝트용 키를 한 번 생성합니다. 공개 키는 Pages 빌드의 `VITE_PUSH_VAPID_PUBLIC_KEY`와 Supabase의 `PUSH_VAPID_PUBLIC_KEY`에 같은 값으로 등록합니다. Supabase Edge Function Secrets에 `PUSH_VAPID_PRIVATE_KEY`, `PUSH_VAPID_CONTACT`(`mailto:` 운영자 주소), 충분히 긴 랜덤 값인 `PUSH_CRON_SECRET`을 등록합니다. 개인 키와 스케줄러 시크릿은 비밀 저장소에만 둡니다.
2. `supabase functions deploy study-push --no-verify-jwt`로 배포합니다. 이 함수는 Supabase 사용자 JWT 대신 전용 스케줄러 시크릿을 검증합니다. 호출 함수 안에서만 Supabase 서비스 역할 키를 사용합니다.
3. Supabase Cron에서 `pg_cron`과 `pg_net`을 사용하도록 하고, Vault에서 `planner_project_url`, `planner_push_cron_secret` 이름으로 프로젝트 URL과 같은 크론 시크릿을 설정합니다. 아래 SQL을 SQL Editor에 실행합니다. 매분 호출하면 31일 기준 최대 44,640회이며, 추가 Edge Function 사용량과 함께 무료 한도를 확인합니다. [Supabase Cron과 Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)

```sql
select cron.schedule(
  'planner-study-push', '* * * * *',
  $$ select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'planner_project_url') || '/functions/v1/study-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'planner_push_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  ); $$
);
```

4. 두 브라우저에서 푸시를 켜고 현재 시각에 가까운 학습 일정을 등록한 후 탭을 닫아 수신을 검사합니다. 같은 스케줄을 다시 호출해 중복 없이 발송되는지, 푸시를 끈 기기와 로그아웃한 기기에는 알림이 오지 않는지 확인합니다. 전송 요청은 중복 방지를 위해 먼저 기록되며, 이 빌드는 실패한 전달을 다시 보내지 않습니다.

## 오프라인 확인

1. Pages HTTPS에서 로그인한 뒤 설정의 오프라인 저장을 켜고 오늘·캘린더·자료를 한 번씩 엽니다. 캘린더, 리포트, 자료 뷰어 등 큰 화면 자산은 서비스 워커가 활성화된 뒤 처음 열 때 캐시합니다.
2. 네트워크를 끊고 앱을 다시 열어 최근 화면을 확인합니다. 오늘 일정 하나를 완료하고 앱을 닫았다가 다시 엽니다.
3. 온라인으로 돌아온 후 두 번째 기기에서 완료 상태를 다시 조회합니다. 같은 완료를 반복 동기화해도 기록이 하나인지 확인합니다.
4. 로그아웃 후 다른 계정으로 로그인해 이전 계정의 자료가 보이지 않는지 검사합니다. 오프라인 범위는 이미 열어 본 화면과 일정 완료 표시입니다. 파일 본문, 일정 편집, 타이머 제어, 백준 수정은 온라인 연결이 필요합니다.
