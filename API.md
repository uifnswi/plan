# 데이터 접근 규약

Supabase SDK가 서비스 계정의 세션으로 PostgreSQL Data API와 Storage를 호출합니다. UI는 `PlannerRepository`와 `AuthRepository`를 통해 접근합니다.

| 대상 | 접근 방식 |
|---|---|
| Supabase Auth | 비밀번호 로그인·가입, Google PKCE, 현재 계정 조회, 로그아웃 |
| `projects`, `subjects`, `materials`, `study_tasks`, `personal_events` | 인증된 본인 범위에서 CRUD. 프로젝트 삭제는 RPC 사용 |
| `planner_settings` | 본인 계정의 현재 프로젝트와 휴식일, 알림 선택 조회 및 부분 저장 |
| `study_sessions`, `plan_revisions` | 본인 기록 조회. 서버 RPC에서 작성 |
| `baekjoon_problems` | 본인 프로젝트의 번호별 CRUD. 공식 링크는 번호에서 생성 |
| `push_subscriptions` | 본인 브라우저 구독과 현지 시간대, 지정 시간, 주간 안내 설정 |
| `study-materials` | 비공개 Storage. 경로 `{user-id}/{material-id}`, PDF 및 지원 이미지 최대 10 MiB |

## Edge Function

`POST /functions/v1/resource-metadata`는 로그인 세션과 `{ "url": "https://www.youtube.com/watch?v=..." }` 또는 `url` 값의 ISBN을 받습니다. `title`, `source`에 더해 제공자가 확인한 목차·길이·분량을 반환할 수 있습니다. 풍부한 YouTube 데이터에는 선택 설정인 서버 전용 키가 필요합니다. 캐시는 사용자별로 분리되며 7일간 사용합니다. 401은 인증 실패, 404는 공개 자료 없음, 429는 할당량 초과, 501은 재생목록 제공자 설정 부재입니다.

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
- `claim_push_notifications`는 서비스 역할만 실행할 수 있습니다. 사용자 시간대의 알림 창을 계산하고, 구독별·이벤트별 중복 발송을 억제합니다.

## 무결성

마이그레이션에서 본인 행만 접근하는 RLS와 소유자를 포함한 외래키를 확인할 수 있습니다. 계정 삭제는 소유 데이터 행을 연쇄 삭제하고, 프로젝트 삭제는 과목, 일정, 자료 메타데이터와 프로젝트 이력을 삭제합니다. 자료 삭제는 일정의 자료 연결을 비웁니다. 과목·일정 조회와 계정별 일정·이력 조회에 복합 인덱스를 사용합니다. 세션의 부분 고유 인덱스는 계정당 실행 중인 타이머를 하나로 제한합니다.
