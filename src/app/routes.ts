export interface RouteInfo {
  path: string
  label: string
}

/** 전체 화면 목록. 라우터와 내비게이션이 모두 이 표를 읽는다. */
export const routes = {
  today: { path: '/', label: '오늘' },
  calendar: { path: '/calendar', label: '캘린더' },
  goals: { path: '/goals', label: '목표' },
  library: { path: '/library', label: '자료' },
  reader: { path: '/library/:materialId', label: '자료 보기' },
  report: { path: '/report', label: '리포트' },
  projects: { path: '/projects', label: '프로젝트' },
  manager: { path: '/manager', label: 'AI 매니저' },
  settings: { path: '/settings', label: '설정' },
  focus: { path: '/focus', label: '타이머' },
  login: { path: '/login', label: '로그인' },
  privacy: { path: '/privacy', label: '개인정보 처리방침' },
} satisfies Record<string, RouteInfo>

/** solved.ac에서 돌아오는 주소. 앱 등록 화면에 적은 값, Edge Function의 CALLBACK과 같아야 한다. */
export const SOLVED_CALLBACK = '/solved/callback'
export const readerPath = (materialId: string) => `/library/${encodeURIComponent(materialId)}`
