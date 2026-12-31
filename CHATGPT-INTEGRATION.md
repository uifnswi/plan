# Sign in with ChatGPT 신청 및 적용

공개 웹사이트의 **계정 확인**과 **ChatGPT 구독 사용 권한**은 별개다. 현재 학습 플래너의 권한 발급 또는 심사 승인 기록은 확인되지 않았다. 원격 호스팅 앱은 유료로 운영하는지와 관계없이 공식 관심 등록 양식을 이용한다. 로컬·오픈소스용 동적 등록 문서는 `pages.dev` 공개 서비스의 승인 근거로 삼을 수 없다. [웹사이트 가이드](https://developers.openai.com/siwc/website) · [구독 권한 적용 범위](https://developers.openai.com/siwc/token-sharing-open-source)

## 운영자가 직접 할 일

1. 배포 가이드에 따라 서비스 시연용 HTTPS 주소를 준비한다. 실제 조직의 업무 이메일, 성명, 회사명, 웹사이트 주소, 직함과 제품 설명을 준비한다. 조직 없이 운영하는 개인이라면 신청 양식에서 회사명이 필수라는 점을 확인하고, 개인 프로젝트도 공개 호스팅 심사 대상이 될 수 있는지 OpenAI에 문의한다.
2. 공식 신청 양식에서 **Sign in and ChatGPT plan use for AI requests**를 선택한다. 제품 설명에는 사용자 본인이 선택한 목표와 자료 목록으로 계획을 생성한다는 점, 로그인은 Supabase에서 관리한다는 점, 자료 원본을 모델에 보내지 않는 현재 흐름, 사용량 한도 시 수동 JSON으로 전환한다는 점을 적는다. [공식 신청서](https://openai.com/form/sign-in-with-chatgpt-interest/)
3. 답변을 받으면 **공개 웹 배포의 구독 사용 범위**, 허용 모델·엔드포인트, 앱 운영자 비용, 사용자 크레딧 차감 여부, 크레딧 사용을 차단할 수 있는지 서면으로 확인한다. 공개 문서에서 승인 기준 전체, 심사 기간, 신청·파트너 비용을 확인할 수 없다.
4. OpenAI Platform에서 대상 조직을 선택하고 OAuth apps 메뉴를 확인한다. 조직 소유자 또는 OAuth apps 관리 권한이 필요하다. 환경별 정확한 HTTPS 콜백 URL을 등록하고 심사를 제출한다. 내부 테스트는 해당 Platform 조직의 멤버로 진행한다. 수정 요청을 반영한 뒤 운영 클라이언트가 게시 가능 상태가 되면 직접 Publish한다. [클라이언트 등록 절차](https://developers.openai.com/siwc/request-client-id)

## 비용과 연결 조건

- 공식 문서는 적격 Plus·Pro 이용자가 허용된 AI 요청에 자신의 구독 한도 또는 보유 크레딧을 사용할 수 있다고 설명한다. Plus 사용량은 앱별 별도 할당이 아니다. 구독 사용 승인이 운영 비용 0원이나 무제한 호출을 보장하지 않는다. [공식 Quickstart](https://developers.openai.com/siwc/quickstart) · [사용량 안내](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)
- 앱 운영자가 부담할 계약 비용과 크레딧 제어 수단을 확인할 때까지 실제 AI 호출은 비활성화한다. 승인 이후에는 별도 Supabase 계정에 승인된 ChatGPT 연결을 붙이고, 서버에서 콜백과 토큰을 관리한다. 신원 토큰 확인 후에도 구독 사용 동의와 실제 부여 범위를 별도로 검증한다.
- 연결 해제, 사용량 조회 안내, 동의 거부·만료·한도 초과를 시험한 뒤 공개한다. 서비스 계정과 `AiConnection` 인터페이스, 기존 수동 JSON 흐름은 현재 그대로 사용한다. [연동 UI 요구사항](https://developers.openai.com/siwc/ui-ux-guidelines)
