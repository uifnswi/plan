# 배포 가이드

## Supabase

1. 무료 프로젝트를 만들고 PostgreSQL 마이그레이션을 이름 순서대로 모두 적용합니다. Supabase CLI를 사용한다면 이 폴더에서 `supabase init`으로 로컬 설정을 만들고 `supabase link --project-ref <ref>`, `supabase db push`를 실행합니다. 기존 데이터가 있는 프로젝트라면 먼저 별도 테스트 프로젝트에서 적용합니다. [마이그레이션 문서](https://supabase.com/docs/guides/deployment/database-migrations)
2. Auth에서 이메일 제공자를 확인합니다. Google을 사용할 경우 Supabase Auth에 Google OAuth 설정을 등록합니다. [Google 인증 문서](https://supabase.com/docs/guides/auth/social-login/auth-google)
3. Site URL을 배포 주소로 지정하고 개발·배포 오리진을 허용 리디렉션 목록에 등록합니다. 현재 앱은 오리진의 루트에서 콜백을 받습니다. PKCE 로그인과 이메일 확인은 요청한 브라우저에서 마무리합니다. [리디렉션 설정](https://supabase.com/docs/guides/auth/redirect-urls)
4. `supabase functions deploy resource-metadata`로 공개 영상 제목 조회 함수를 배포합니다. 서비스 계정 JWT를 사용하며 YouTube API 키는 필요하지 않습니다. [Edge Function 인증](https://supabase.com/docs/guides/functions/auth)

## Cloudflare Pages

Pages에 GitHub 저장소를 연결하고 Node.js 22, 빌드 명령 `npm run build`, 출력 폴더 `dist`를 설정합니다. 기본 `pages.dev` 도메인을 사용합니다. 빌드 환경에 `VITE_DATA_SOURCE=supabase`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`를 등록합니다. Vite 공개 환경변수에는 서비스 역할 키나 OAuth 시크릿을 넣지 않습니다. [Cloudflare Pages React 가이드](https://developers.cloudflare.com/pages/framework-guides/deploy-a-react-site/)

## 배포 확인

- 시크릿 창에서 보호 경로로 직접 접속해 로그인으로 이동하는지 확인합니다. 확인 이메일, Google 콜백, 로그아웃도 검사합니다.
- 계정 두 개로 프로젝트를 만든 뒤 서로의 데이터와 파일에 접근할 수 없는지 확인합니다.
- 같은 계정으로 두 기기를 사용해 계획 가져오기, 타이머 복구와 일정 변경의 재조회를 확인합니다.
- 휴대전화에서 HTTPS 설치와 오프라인 앱 셸 진입을 확인합니다. 실제 계정 데이터의 오프라인 이용과 쓰기 동기화는 향후 범위입니다.
- 브라우저 푸시는 HTTPS, 서비스 워커, 사용자 권한, 구독 저장과 서버 발송 작업이 필요합니다. 현재 빌드에는 설정 저장만 포함됩니다. 발송량과 무료 할당량은 대상 프로젝트에서 확인해야 합니다. [Push API 문서](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
