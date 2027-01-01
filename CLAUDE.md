# AI 맞춤형 학습 플래너

실제로 쓰고 있는 서비스다. Supabase와 Google 로그인이 연결돼 있고, `develop`에 push하면 운영 주소에 배포된다. ChatGPT 직접 연결은 승인 전이라 동작하지 않는다. 운영 데이터를 지우거나 초기화하지 않는다.

이 대화가 압축되거나 새로 시작돼도 아래 문서를 기준으로 작업을 이어 간다.

- @REQUIREMENTS.md: 무엇을 만들어야 하는가. 사용자가 나중에 바꾼 결정도 여기에 있다.
- @DESIGN.md: 어떻게 보여야 하는가.
- [HANDOFF.md](HANDOFF.md): 무엇이 되고 무엇이 안 되는가. 운영 상태와 남은 작업도 있다. 작업을 시작하기 전에 읽는다.
- [AGENTS.md](AGENTS.md): 이슈, 브랜치, 커밋 규칙. 고치기 전에 따른다.

## 지킬 것

- 사용자에게는 한국어로 답한다.
- 디자인 방향은 확정됐다. 화면을 고칠 때 DESIGN.md의 규칙 안에서 고친다.
- 연결되지 않은 기능을 연결된 것처럼 보여 주지 않는다. 특히 ChatGPT 연결과 AI의 답.
- 화면에서 데이터를 직접 가져오지 않고 `src/data/hooks.ts`를 거친다. 기능을 더하면 `repository.ts`, supabase, mock, http를 함께 고친다.
- 날짜, 시각, 목록을 고르는 곳에는 `DatePicker`, `TimePicker`, `Select`를 쓴다. `<select>`와 `type="date"`, `type="time"`은 쓰지 않는다.
- 새 라이브러리는 무료로 쓸 수 있는 오픈소스인지 라이선스를 확인하고 넣는다.
- 예시 데이터에 새 값을 지어냈다면 ARCHITECTURE.md의 "예시 데이터"에 적는다.

## 명령

```
npm run dev
npm run typecheck
npm run build     # 타입 검사 포함
npm run preview   # PWA는 여기에서만 동작한다
npm test          # 규칙, 조회, 데이터베이스
npm run test:browser
node tests/browser/layout.mjs   # 모든 화면의 넘침, 잘림, 겹침
```

화면을 바꾸면 1440, 820, 390px 폭에서 브라우저로 직접 확인한다.

## 문서 갱신

- 사용자가 요구를 바꾸거나 결정을 내리면 REQUIREMENTS.md의 "이후 결정"에 추가한다.
- 디자인 규칙이나 공통 컴포넌트가 바뀌면 DESIGN.md를 고친다.
- 기능과 운영의 핵심 변경은 HANDOFF.md에, 데이터 구조와 동작 규칙은 ARCHITECTURE.md에 적는다.
