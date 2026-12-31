# 데이터 접근 규약

Supabase SDK가 서비스 계정의 세션으로 PostgreSQL Data API와 Storage를 호출합니다. UI는 `PlannerRepository`와 `AuthRepository`를 통해 접근합니다.

| 대상 | 접근 방식 |
|---|---|
| Supabase Auth | 비밀번호 로그인·가입, Google PKCE, 현재 계정 조회, 로그아웃 |
| `projects`, `subjects`, `materials`, `study_tasks`, `personal_events` | 인증된 본인 범위에서 CRUD. 프로젝트 삭제는 RPC 사용 |
| `planner_settings` | 본인 계정의 현재 프로젝트와 휴식일, 알림 선택 조회 및 부분 저장 |
| `study_sessions`, `plan_revisions` | 본인 기록 조회. 서버 RPC에서 작성 |
| `study-materials` | 비공개 Storage. 경로 `{user-id}/{material-id}`, PDF 및 지원 이미지 최대 10 MiB |

## Edge Function

`POST /functions/v1/resource-metadata`는 로그인 세션과 `{ "url": "https://www.youtube.com/watch?v=..." }`를 받습니다. 공개 영상의 제목과 정규화한 원본 URL을 반환합니다. 캐시는 사용자별로 분리되며 7일간 사용합니다. 지원하지 않는 링크는 400, 인증 실패는 401, 공개 제목이 없으면 404, 조회 한도에 도달하면 429를 응답합니다.

## PostgreSQL RPC

- `delete_project(project_id)`는 본인 프로젝트를 삭제합니다. 같은 계정의 삭제 요청을 순차 처리하며 마지막 프로젝트는 유지합니다.
- `add_study_time(task_id, seconds)`는 1~86,400초를 원자적으로 더합니다. 서버 타이머의 종료는 별도 RPC가 누계를 기록합니다.
- `control_study_timer(action, task)`는 `start` 또는 `pause`를 처리합니다. 같은 일정의 시작을 다시 요청해도 열린 세션은 하나입니다. 다른 일정에서 시작하려면 열린 세션을 먼저 정지해야 합니다.
- `import_study_plan(project_id, entries, daily_minutes)`는 활성 프로젝트에 새 일정과 가져오기 이력을 한 트랜잭션으로 추가합니다. 1~1,000개의 일정을 받습니다. 날짜는 `YYYY-MM-DD`, 시간은 `HH:mm`이며 항목 필드는 `subjectId`, 선택 입력인 `materialId`, `date`, `startTime`, `title`, `scope`, `plannedMinutes`입니다. 기존 일정과 일괄 입력 내 시간 중복, 프로젝트·시험 기간, 휴식일, 개인 일정, 해당 일의 총 계획 시간이 한도를 초과하는지 확인합니다.
- `replan_missed_tasks(project_id, today)`는 자동 재조정을 켠 프로젝트의 지난 미완료 일정을 이동합니다. `projects.availableMinutes`의 일요일부터 토요일까지의 한도, 휴식일, 개인 일정, 기존 계획, 시험일과 종료일을 적용하고 이동 및 미배정 건수를 반환합니다. 완료, 잠금, 타이머가 시작된 일정은 그대로 둡니다.
- `restore_replan(revision_id)`는 재조정 직후의 날짜와 시간으로 남아 있는 일정을 이전 날짜와 시간으로 복구하고 잠급니다. 완료되거나 공부 시간이 쌓였거나 날짜가 바뀐 일정이 있으면 일괄 복구를 거부합니다.

## 무결성

마이그레이션에서 본인 행만 접근하는 RLS와 소유자를 포함한 외래키를 확인할 수 있습니다. 계정 삭제는 소유 데이터 행을 연쇄 삭제하고, 프로젝트 삭제는 과목, 일정, 자료 메타데이터와 프로젝트 이력을 삭제합니다. 자료 삭제는 일정의 자료 연결을 비웁니다. 과목·일정 조회와 계정별 일정·이력 조회에 복합 인덱스를 사용합니다. 세션의 부분 고유 인덱스는 계정당 실행 중인 타이머를 하나로 제한합니다.
