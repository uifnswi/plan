# 데이터 접근 규약

Supabase SDK가 서비스 계정의 세션으로 PostgreSQL Data API와 Storage를 호출합니다. UI는 `PlannerRepository`와 `AuthRepository`를 통해 접근합니다.

| 대상 | 접근 방식 |
|---|---|
| Supabase Auth | Google PKCE 로그인(이메일 로그인 없음), 현재 계정 조회, 로그아웃 |
| `projects`, `subjects`, `materials`, `study_tasks`, `personal_events` | 인증된 본인 범위에서 CRUD. 프로젝트 삭제는 RPC 사용 |
| `planner_settings` | 본인 계정의 현재 프로젝트와 휴식일, 알림 선택 조회 및 부분 저장 |
| `study_sessions`, `plan_revisions` | 본인 기록 조회. 서버 RPC에서 작성 |
| `deleted_task_records` | 본인 기록 조회. 공부 시간이나 타이머 기록이 있는 `study_tasks`를 지우면 DB 트리거가 작성. 과목이나 프로젝트를 지우면 함께 삭제 |
| `archive_periods` | 과목이나 프로젝트를 보관했던 기간. 본인 기록 조회만 가능하고 DB 트리거가 작성. `startedAt`이 null이면 시작을 모르고 `recordedAt`에 보관 중이었다는 것만 안다. `endedAt`이 null이면 아직 보관 중. 과목이나 프로젝트를 지우면 함께 삭제 |
| `viewing_places` | 마지막으로 보던 곳. 본인 기록 조회만 가능하고 RPC `save_viewing_place(material_id, viewed_item, viewed_place, age_ms)`로 저장. `item`은 `pdf`(쪽) 또는 `video:{영상 ID}`(초). `age_ms`는 본 지 지난 시간이며 서버 시각으로 바꿔 비교하고, 저장된 것보다 오래된 기록은 무시. 자료를 지우면 함께 삭제 |
| `baekjoon_problems` | 본인 프로젝트의 번호별 CRUD. 공식 링크는 번호에서 생성. 추천한 문제는 `level`(1~30), `tags`, `kind`(`review`·`fit`·`stretch`), `assignedFor`, `taskId`를 가진다 |
| `coding_settings` | 프로젝트마다 하나인 학습 설정. 본인 범위에서 조회와 저장. `currentLevel`이 null이면 모름. `levelSetAt`은 현재 실력이 바뀔 때만 서버가 정함 |
| `baekjoon_attempts` | 풀이 결과. 본인 기록 조회만 가능하고 RPC로 작성. 문제나 프로젝트를 지우면 함께 삭제 |
| `push_subscriptions` | 본인 브라우저 구독과 현지 시간대, 지정 시간, 주간 안내 설정 |
| `study-materials` | 비공개 Storage. 경로 `{user-id}/{material-id}/{uuid}`, PDF 및 지원 이미지 최대 50 MiB. 파일을 바꾸면 새 경로를 쓴다. `path`가 없는 이전 자료는 `{user-id}/{material-id}`에 있다 |

`materials.content.pages`는 PDF의 실제 쪽수이고, `materials.sections[]`는 `id`, `title`, `range`, `done`과 선택 값 `durationSeconds`, `url`, `videoId`(유튜브 영상 ID)를 가집니다. 둘 다 JSON이라 스키마 변경이 없습니다.

과목의 보관 시각은 `subjects.archivedAt`(보관하지 않으면 null)이고 서버가 정합니다. 프로젝트는 `projects.status = 'completed'`가 보관입니다. 둘 중 하나라도 보관 상태면 `study_tasks`에 새 행을 넣거나 그 과목으로 옮길 수 없고, 보관하는 순간 그 안에서 재던 타이머는 멈춥니다. `import_study_plan`, `apply_study_plan`, `replan_missed_tasks`, `claim_push_notifications`는 보관한 과목과 프로젝트를 대상에서 뺍니다.

## 내보내기

`getExportSource()`는 모든 프로젝트의 과목, 일정, 고정 일정, 자료 정보, 백준 문제, 타이머 기록, 보관 이력과 설정을 본인 권한으로 읽습니다. 하나라도 읽지 못하면 파일을 만들지 않습니다. `src/data/exportData.ts`가 JSON(`format: study-planner-export`, `version: 1`)과 CSV를 만듭니다. 계정 정보, 푸시 구독, 서버 파일 경로는 넣지 않고 주소의 인증 값은 뺍니다. 직접 적은 글은 검사하지 않습니다. 원본 파일은 `getMaterialFile`로 하나씩 받습니다. 복원 기능은 없습니다.

## Edge Function

`POST /functions/v1/resource-metadata`는 로그인 세션이 필요합니다. 제공자가 주지 않은 값은 응답에서 빠집니다.

| 본문 | 결과 |
|---|---|
| `{ "url": "<ISBN>" }` | `title`, `isbn`, `author`, `publisher`, `total`(쪽수), `cover`, `sections`, `providers`, `korean` |
| `{ "title": "<책 제목>" }` | `results`(최대 25권), `korean` |
| `{ "url": "<YouTube 영상>" }` | `title`, 재생시간 |
| `{ "url": "<YouTube 재생목록>" }` | `title`, 전체 `sections`(제목, 영상 주소, 재생시간), `total`, `unavailable`(비공개·삭제 영상 수), `partial`(5,000개 초과) |

`korean`은 국립중앙도서관 조회 상태로 `ready`, `unconfigured`(키 없음), `unavailable`(오류) 중 하나입니다. 재생목록 요청에 `"stream": true`를 더하면 `text/event-stream`으로 `{ loaded, total }`을 보내고 마지막에 `{ entry }` 또는 `{ code }`를 보냅니다. 캐시된 결과는 일반 JSON으로 답합니다. 캐시는 사용자별로 분리되며 재생목록과 제목 검색은 1일, 나머지는 7일간 사용합니다.

오류 코드: `unauthenticated`(401), `invalid_isbn`·`unsupported_url`(400), `no_public_data`·`playlist_private`(404), `quota`·`busy`(429), `youtube_key_required`·`youtube_key_invalid`(501), `provider_unavailable`(502). 재생목록 n개를 읽으면 YouTube 할당량을 약 `n / 25 + 1` 씁니다.

`POST /functions/v1/solved-ac`도 로그인 세션이 필요합니다. 본문의 `action`으로 일을 고릅니다. 끝내지 못하면 `reason`에 이유를 씁니다.

| `action`과 입력 | 결과 |
|---|---|
| `search`, `queries: [{ tag, low, high, page }]` 최대 12개 | `{ pools, reason }`. 각 항목은 질문에 `problems`(`number`, `solvedId`, `label`, `link`, `title`, `level`, `tags`), `stale`, `savedAt`을 더한 것입니다. 조회하지 못하면 저장한 문제를 `stale: true`로 줍니다. `tag`가 `any`면 난이도만으로 찾습니다. 조회한 항목에는 받은 수 `received`와 이미 푼 수 `solved`가 있습니다 |
| `links`, `ids` 최대 20개(solved.ac 문제 번호) | `links: [{ solvedId, label, link }]`. 원본 주소를 아는 것만 줍니다 |
| `start`, `redirectUri`, `autoSync` | 동의 화면 주소 `url`. `redirectUri`는 `<오리진>/solved/callback`만 받습니다 |
| `finish`, `code`, `state` | 연결을 저장합니다 |
| `sync` | `{ more, completed, events, listed }`. `more`가 참이면 다시 불러 이어서 읽습니다. `completed`는 새로 끝낸 일정 수, `events`는 날짜가 있는 풀이 기록 수, `listed`는 날짜 없이 받은 푼 문제 목록의 수입니다. 목록을 읽지 못했으면 `listed`가 `null`입니다 |
| `disconnect` | `{ revoked }`. 받은 것을 지웁니다. `revoked`가 거짓이면 solved.ac에는 알리지 못한 것입니다 |

`reason`은 `key_required`(키 없음), `key_invalid`, `busy`(요청 한도), `unavailable`, `rejected`(검색 조건을 알아듣지 못함), `not_connected`, `ended`(연결 만료·해제), `scope`(권한 없음), `invalid_state`(연결 요청 만료) 중 하나이거나 `null`입니다. `sync`가 `ended`나 `scope`를 주면 받은 기록과 토큰은 이미 지워졌습니다.

`solved_accounts`, `solved_solves`는 본인 행을 읽기만 할 수 있고, `solved_settings`는 `autoSync`만 고칠 수 있습니다. `solved_tokens`와 `solved_states`는 서비스 역할만 읽습니다.

`POST /functions/v1/study-push`는 운영자가 설정한 스케줄러 시크릿을 확인하고 발송 후보를 조회합니다. 브라우저 푸시 서비스 응답이 404 또는 410이면 해당 구독을 정리합니다.

## PostgreSQL RPC

- `delete_project(project_id)`는 본인 프로젝트를 삭제합니다. 같은 계정의 삭제 요청을 순차 처리하며 마지막 프로젝트는 유지합니다.
- `add_study_time(task_id, seconds)`는 1~86,400초를 원자적으로 더합니다. 서버 타이머의 종료는 별도 RPC가 누계를 기록합니다.
- `control_study_timer(action, task)`는 `start` 또는 `pause`를 처리합니다. 같은 일정의 시작을 다시 요청해도 열린 세션은 하나입니다. 다른 일정에서 시작하려면 열린 세션을 먼저 정지해야 합니다.
- `import_study_plan(project_id, entries, daily_minutes)`는 활성 프로젝트에 새 일정과 가져오기 이력을 한 트랜잭션으로 추가합니다. 1~1,000개의 일정을 받습니다. 날짜는 `YYYY-MM-DD`, 시간은 `HH:mm`이며 항목 필드는 `subjectId`, 선택 입력인 `materialId`, `date`, `startTime`, `title`, `scope`, `plannedMinutes`입니다. 기존 일정과 일괄 입력 내 시간 중복, 프로젝트·시험 기간, 휴식일, 개인 일정, 해당 일의 총 계획 시간이 한도를 초과하는지 확인합니다.
- `replan_missed_tasks(project_id, today)`는 자동 재조정을 켠 프로젝트의 지난 미완료 일정을 이동합니다. `projects.availableMinutes`의 일요일부터 토요일까지의 한도, 휴식일, 개인 일정, 기존 계획, 시험일과 종료일을 적용하고 이동 및 미배정 건수를 반환합니다. 완료, 잠금, 타이머가 시작된 일정은 그대로 둡니다.
- `restore_replan(revision_id)`는 재조정 직후의 날짜와 시간으로 남아 있는 일정을 이전 날짜와 시간으로 복구하고 잠급니다. 완료되거나 공부 시간이 쌓였거나 날짜가 바뀐 일정이 있으면 일괄 복구를 거부합니다.
- `apply_study_plan(project_id, entries, daily_minutes, from_date, to_date, replace_ids)`는 선택 기간의 반복·가져오기·교체에 사용합니다. 선택 필드 `sectionId`를 검증합니다. 교체는 명시한 ID만 대상으로 하며 완료·잠금·학습 세션 존재 시 실패합니다.
- `control_study_timer`의 `break` 액션은 진행 중인 공부 시간을 닫고 휴식 세션을 시작합니다. `correct_study_session`은 완료된 공부 세션의 인정 초를 수정하며 호출자가 본 인정 초가 이미 바뀐 경우 실패합니다.
- `create_repeated_tasks(project_id, entries)`는 `apply_study_plan`과 같은 검사를 거쳐 일정을 만들고 같은 `repeatId`를 넣습니다. 하나라도 넣을 수 없으면 만들지 않습니다.
- `change_repeated_tasks(project_id, targets, change, today)`는 한 묶음의 미완료 일정을 함께 바꿉니다. `targets`는 `id`와 미리 본 `date`, `startTime`, `plannedMinutes`입니다. `change`는 `dayShift`(일), `startTime`, `plannedMinutes`, `title`, `scope`, `locked`와 함께 보내야 하는 `subjectId`·`materialId`·`sectionId`이고, `null`이면 삭제합니다. 미리 본 값과 다르거나 보호 대상이면 `preview again`, 새로 겹치거나 기간·휴식일·시험일·가용 시간을 벗어나면 `conflicts` 오류로 모두 되돌립니다.
- `change_repeated_events(targets, change)`는 고정 일정의 묶음을 같은 방식으로 바꾸거나 지웁니다. `targets`에는 `endTime`을 쓰고, `change`는 `dayShift`, `title`과 함께 보내는 `startTime`·`endTime`입니다. 겹침은 검사하지 않습니다.
- `assign_problems(project_id, entries)`는 확인한 문제 1~30개를 일정과 함께 저장합니다. 일정은 `apply_study_plan`과 같은 검사를 거치고, 이미 등록한 번호가 있거나 하나라도 넣을 수 없으면 모두 되돌립니다.
- `record_problem_result(project_id, problem_number, outcome, tried_on, logged_seconds)`는 풀이 결과(`alone`·`hint`·`solution`·`failed`)를 남기고 연결된 미완료 일정을 끝냅니다. 이미 있는 푼 날짜는 바꾸지 않습니다.
- `remove_problem_result(attempt_id)`는 결과 하나를 지우고 그 결과가 정한 푼 날짜만 되돌립니다. 일정과 공부 시간은 바꾸지 않습니다.
- `take_solved_requests(amount)`는 solved.ac 요청 한도에서 `amount`만큼 쓰고, 넘으면 `false`를 반환합니다.
- `connect_solved_account`, `apply_solved_events`, `forget_solved_account`는 서비스 역할만 실행할 수 있습니다. 차례로 연결을 저장하고, 풀이를 문제와 일정에 반영하고, 연결과 받은 기록을 지웁니다. `apply_solved_events`는 같은 기록을 다시 보내도 결과가 같습니다.
- `storage_usage()`는 전체 사용량, 본인 사용량, 무료 용량, 파일당 한도를 바이트로 반환합니다. 다른 계정의 파일 정보는 반환하지 않습니다.
- `unused_material_files()`는 어느 자료에도 연결되지 않고 한 시간이 지난 본인 파일의 경로를 반환합니다. 삭제는 앱이 Storage API로 합니다. SQL로 행만 지우면 파일이 남습니다.
- `claim_push_notifications`는 서비스 역할만 실행할 수 있습니다. 사용자 시간대의 알림 창을 계산하고, 구독별·이벤트별 중복 발송을 억제합니다.

## 무결성

마이그레이션에서 본인 행만 접근하는 RLS와 소유자를 포함한 외래키를 확인할 수 있습니다. 계정 삭제는 소유 데이터 행을 연쇄 삭제하고, 프로젝트 삭제는 과목, 일정, 자료 메타데이터와 프로젝트 이력을 삭제합니다. 자료 삭제는 일정의 자료 연결을 비웁니다. 과목·일정 조회와 계정별 일정·이력 조회에 복합 인덱스를 사용합니다. 세션의 부분 고유 인덱스는 계정당 실행 중인 타이머를 하나로 제한합니다.

## AI 학습 계획

Edge Function `study-plan`은 로그인한 사용자의 `POST`만 받습니다. 인증하지 않으면 401, 형식이 틀리면 400이고, 그 밖의 실패는 200과 `reason`으로 답합니다.

| `action` | 보내는 값 | 받는 값 |
|---|---|---|
| `status` | 없음 | `reason`, `used`(오늘 쓴 비율 0~1) |
| `create` | `projectId`, `today`, `from`, `dailyMinutes`, `startTime` | `reason`, `used`, `plan`(미리보기) |
| `save` | `create`와 같은 값, `entries` | `reason` |
| `chat` | `projectId`, `text`(500자), `chatId`(새 대화면 `null`) | `reason`, `used`, `chatId` |
| `recalculate` | `messageId`, 비중의 비율을 바꿀 때만 `index`(변경안 `ops`의 순서)와 `percent`(5~200, 줄이기는 90까지) | `reason` |

`chat`과 `recalculate`의 오늘은 서버가 한국 시간으로 정합니다.

`create`와 `chat`은 일정을 바꾸지 않습니다. `chat`의 답과 변경안은 `ai_chat_messages`에서 읽습니다. `recalculate`는 승인 전의 변경안을 지금 일정으로 다시 계산하며 AI를 부르지 않습니다. `save`는 모두 더하거나 하나도 더하지 않습니다. `reason`의 종류는 `src/data/types.ts`의 `AiPlanReason`에 있습니다.

변경안은 RPC로 처리합니다. 모두 본인의 것만 다룹니다.

- `apply_plan_change(message_id, today)`는 변경안을 한 트랜잭션으로 적용하고 기록 ID를 반환합니다. 미리 본 뒤에 무엇이든 바뀌었거나 날짜가 다르면 `preview again`, 보호 대상이면 `Protected`, 기간·휴식일·충돌·한도에 어긋나면 `conflicts` 오류로 모두 되돌립니다.
- `undo_plan_change(revision_id)`는 승인한 변경을 되돌립니다. 그 뒤에 공부했거나 고친 것이 있으면 `changed after approval` 오류입니다.
- `dismiss_plan_change(message_id)`는 변경안을 취소합니다.
- `save_chat_turn`, `replace_chat_change`는 서비스 역할만 실행할 수 있습니다. 사용자는 `ai_chats`를 읽고 지울 수 있고 `ai_chat_messages`는 읽기만 합니다.
