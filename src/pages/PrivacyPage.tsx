import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { ButtonLink } from '@/components/Button'
import { contactForm } from '@/lib/contact'

/** 처리방침을 바꾸면 이 날짜와 지난 내용을 함께 고친다. */
const EFFECTIVE = '2027년 1월 1일'
const form = contactForm(import.meta.env.VITE_PRIVACY_FORM_URL)

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-12">
    <h2 className="border-b border-ink pb-3 text-item font-semibold">{title}</h2>
    <div className="space-y-3 pt-4">{children}</div>
  </section>
)
const Rows = ({ rows }: { rows: [name: string, text: string][] }) => (
  <dl>
    {rows.map(([name, text]) => (
      <div key={name} className="grid gap-x-8 gap-y-1 border-b border-line py-3 sm:grid-cols-[11rem_minmax(0,1fr)]"><dt className="font-semibold">{name}</dt><dd>{text}</dd></div>
    ))}
  </dl>
)

/** 로그인하지 않아도 읽을 수 있는 개인정보 처리방침. 실제로 저장하는 것이 바뀌면 함께 고친다. */
export function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 md:px-10 md:py-16">
      <h1 className="text-title leading-tight font-semibold">개인정보 처리방침</h1>
      <p className="mt-6">학습 플래너는 등록된 계정만 쓰는 개인용 학습 관리 서비스예요. 공부 계획을 세우고 기록하는 데 필요한 정보만 다루고, 광고나 판매에 쓰지 않아요.</p>
      <p className="mt-2 text-muted">{EFFECTIVE}부터 적용해요.</p>

      <Part title="모으는 정보와 쓰는 곳">
        <Rows rows={[
          ['로그인', 'Google 계정의 이름, 이메일 주소, 계정 식별자. 로그인하고 내 데이터를 구분하는 데 써요.'],
          ['학습 데이터', '직접 적은 프로젝트, 과목, 목표, 일정, 공부 시간, 타이머 기록, 쉬는 날, 자료 정보와 진도, 코딩테스트 문제와 풀이 결과. 계획과 리포트를 보여 주는 데 써요.'],
          ['올린 파일', '직접 올린 PDF와 이미지. 앱 안에서 자료를 여는 데 써요.'],
          ['알림', '푸시를 켠 기기의 알림 수신 주소와 암호화 키. 공부 알림을 보내는 데 써요.'],
          ['solved.ac', '계정을 연결했을 때만 모아요. 아래에 따로 적었어요.'],
          ...(form ? [['문의', '문의 양식에 직접 적은 내용. 문의를 확인하고 답하는 데만 써요.'] as [string, string]] : []),
        ]} />
      </Part>

      <Part title="solved.ac 계정을 연결하면">
        <p>solved.ac의 동의 화면에서 허락한 범위 안에서 공식 API로만 불러와요. 비밀번호는 받지 않고, solved.ac에 글을 쓰거나 값을 바꾸지 않아요.</p>
        <Rows rows={[
          ['불러오는 정보', '계정 번호와 사용자 ID, 티어, 레이팅, 해결한 문제 수, 유형별로 푼 문제 수, 푼 문제와 날짜'],
          ['쓰는 곳', '추천 난이도 맞추기, 이미 푼 문제를 추천에서 빼기, 오늘 목표와 연결된 일정의 완료에 반영하기, 풀이 기록 보여 주기'],
          ['불러오는 때', '연결한 직후와 동기화를 누를 때. 자동 동기화를 직접 켜면 코딩테스트 화면을 열 때도 불러와요. 자동 동기화는 언제든 끌 수 있어요.'],
          ['접근 토큰', '서버에 암호화해 두고 화면과 내보내기 파일에는 넣지 않아요.'],
          ['보관 기간', '연결을 끊을 때까지. 연결이 만료됐거나 solved.ac에서 끊은 것을 동기화하면서 알게 되면 그때 바로 지워요.'],
        ]} />
        <p>코딩테스트 화면의 <b className="font-semibold">연결 관리</b>에서 연결을 끊으면 불러온 계정 정보, 풀이 기록, 추천 후보와 토큰을 바로 지우고 solved.ac에도 연결 해제를 요청해요. 직접 만든 일정과 그 완료 표시, 직접 적은 풀이 결과, 공부 시간은 남아요.</p>
        <p>solved.ac 설정에서 먼저 연결을 끊었다면 이 서비스에서도 연결을 끊어 주세요. 그래야 불러온 기록이 바로 지워져요.</p>
      </Part>

      <Part title="AI 매니저를 쓰면">
        <p>AI 매니저에서 <b className="font-semibold">보내기</b>나 <b className="font-semibold">AI로 계획 만들기</b>를 누를 때만 Cloudflare Workers AI에 보내요. 누르지 않으면 보내지 않아요.</p>
        <Rows rows={[
          ['보내는 정보', '과목 이름, 목표, 현재 실력, 시험일, 우선순위, 최소 학습 빈도, 추가 요구사항, 자료 제목과 종류, 남은 분량, 최근 28일의 일정 수와 공부 시간 합계, 주마다 비어 있는 시간의 합계'],
          ['대화할 때 더 보내는 정보', '적은 말, 같은 대화의 최근 말 6개와 기억하는 내용, 프로젝트 기간, 앞으로 3주의 날짜별 계획 시간과 쉬는 날, 밀린 일정과 2주 안의 일정의 날짜·시각·시간·범위'],
          ['보내지 않는 정보', '이름과 이메일, 계정 번호, 자료 파일과 주소, 일정 제목, 고정 일정의 제목과 시각'],
          ['Cloudflare의 처리', '답을 만드는 동안에만 처리하고, 보낸 글과 답을 저장하거나 AI 학습에 쓰지 않는다고 밝히고 있어요. 법을 지키거나 안전을 위해 필요한 때는 예외예요.'],
          ['여기에 남는 것', '요청한 시각과 쓴 모델, 사용량만 60일 동안 남겨요. 전체 계획을 만들 때 보낸 글과 AI의 답은 남기지 않고, 승인한 일정만 저장해요. 대화는 이어서 말할 수 있도록 적은 말, 답, 변경안을 이 서비스의 데이터베이스에 저장하고, 대화를 지우거나 프로젝트를 영구 삭제하면 지워요.'],
        ]} />
        <p>목표나 추가 요구사항에 이름이나 연락처 같은 개인정보를 적었다면 미리 지워 주세요. 이메일, 전화번호, 주민등록번호, 카드 번호, 접근 키처럼 보이는 글은 저장하고 보내기 전에 가리지만 모두 찾아내지는 못해요.</p>
      </Part>

      <Part title="보관과 삭제">
        <p>학습 데이터와 파일은 직접 지울 때까지 보관해요. 과목과 프로젝트의 영구 삭제로 그 안의 기록을 함께 지울 수 있어요.</p>
        <p>계정과 모든 데이터를 지우고 싶으면 아래 문의 방법으로 요청해 주세요. 확인한 뒤 되돌릴 수 없게 지워요.</p>
      </Part>

      <Part title="정보를 처리하는 회사">
        <p>서비스를 운영하려고 아래 회사의 서버를 써요. 두 회사 모두 미국 회사라 정보가 국외에서 처리될 수 있어요.</p>
        <Rows rows={[
          ['Supabase', '로그인, 데이터베이스, 파일 저장, 서버 기능'],
          ['Cloudflare', '웹 화면 전송과 AI 매니저의 답과 계획 만들기. 접속할 때 IP 주소 같은 접속 정보가 처리돼요.'],
        ]} />
        <p>그 밖의 곳에는 개인정보를 팔거나 넘기지 않아요. 기능을 쓸 때 필요한 곳과 직접 통신하는 경우는 있어요.</p>
        <Rows rows={[
          ['Google', `로그인, 유튜브 영상 재생과 영상 정보 조회${form ? ', 문의 양식(Google Forms)의 내용 접수와 보관' : ''}`],
          ['교재 조회', '국립중앙도서관과 Open Library에 찾는 책의 제목이나 ISBN을 보내요.'],
          ['푸시 알림', '브라우저를 만든 회사의 알림 서버를 거쳐 전달돼요.'],
          ['solved.ac', '계정을 연결하거나 문제를 추천받을 때 조회를 요청해요.'],
        ]} />
      </Part>

      <Part title="이 기기에 저장하는 것">
        <p>로그인 상태, 보던 위치를 브라우저에 저장해요. 오프라인 보기나 기기 저장을 켜면 열어 본 학습 정보와 파일도 저장해요. 설정에서 끄거나 브라우저의 사이트 데이터를 지우면 사라져요. 광고용 쿠키나 방문 분석 도구는 쓰지 않아요.</p>
      </Part>

      <Part title="안전하게 지키는 방법">
        <p>모든 통신을 암호화하고, 데이터베이스가 계정마다 자기 데이터만 읽고 쓰게 막아요. 서비스의 비밀 키와 solved.ac 토큰은 브라우저에서 읽을 수 없어요.</p>
      </Part>

      <Part title="내 권리">
        <p>내 정보를 보고, 고치고, 지우고, 처리를 멈춰 달라고 할 수 있어요. 학습 데이터는 설정의 백업 및 내보내기에서 언제든 받을 수 있어요.</p>
      </Part>

      <Part title="문의">
        {form ? (
          <>
            <p>개인정보와 관련한 문의와 요청은 Google Forms 문의 양식으로 보내 주세요. 비밀번호 같은 민감한 정보는 적지 마세요.</p>
            <ButtonLink to={form} variant="outline" target="_blank" rel="noopener noreferrer">문의 양식 열기</ButtonLink>
          </>
        ) : <p>문의 양식을 아직 등록하지 않았어요.</p>}
        <p>내용이 바뀌면 적용하는 날짜와 함께 이 화면에 알려요.</p>
      </Part>

      <p className="mt-14"><Link to={routes.today.path} className="inline-block py-2 underline underline-offset-4">학습 플래너로 가기</Link></p>
    </main>
  )
}
