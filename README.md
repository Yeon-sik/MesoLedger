# 메소장부 · Meso Ledger

메이플스토리 캐릭터의 메소 흐름, 장비 원가, 플레이 시간과 현금 지출을 브라우저에 기록하는 비공식 정적 웹 앱입니다. 기본 장부에는 넥슨 로그인과 API 키가 필요 없습니다. [개인 키로 캐릭터 등록 및 장비 조회하기](docs/NEXON.md)를 참고하세요.

## 처음 쓰는 순서

1. 장부 시작하기에서 **API로 캐릭터 등록**을 눌러 메이플 계정별로 원하는 캐릭터를 선택하거나, 게임 계정 **별칭**과 캐릭터를 직접 등록합니다. 비밀번호는 적지 마세요.
2. 거래 추가 또는 `N` 키로 캐릭터의 시작 잔액을 입력합니다. `1억 5000만`, `150,000,000` 등 정수 입력을 지원합니다.
3. 장비 자산에서 실제 구매 일시와 금액을 입력해 장비를 등록합니다. 저장 직후나 장비 목록에서 [이 장비 강화 내역 대조](docs/NEXON.md#장비별-비용-대조)를 열어 보유 기간에 쓴 재화를 확인합니다. [스타포스와 잠재능력 예상 비용](docs/NEXON.md#강화-예상-비용)은 수정한 뒤 선택한 건만 원가에 반영할 수 있습니다. 금액을 비우면 사용 기록만 남습니다.
4. 시간·PC방에서 타이머를 사용하거나 지난 활동을 입력합니다. 수익성 분석에서 계정별·캐릭터별 손익을 확인하고 시뮬레이터에서 두 투자안을 비교합니다.
5. 데이터 관리에서 **JSON 백업**을 받습니다. 장부는 같은 브라우저 프로필과 출처 안에만 있습니다. 별도 데모 장부에 먼저 연습할 수도 있습니다.

메뉴 찾기는 `Ctrl+K` 또는 `⌘K`로 엽니다. 장비 자산에서 `장비 변동 비교 → 예시 장비 비교`를 누르면 넥슨 키 없이 날짜와 프리셋별 차이를 확인할 수 있습니다. 장비 목록·거래·메뉴에서는 한글 초성으로도 찾을 수 있습니다. 화면별 설계와 참고한 서비스는 [UI 조사 기록](docs/UX_RESEARCH.md)에 정리했습니다.

## 로컬 실행

Node.js 24 LTS와 npm 권장. Windows PowerShell에서 실행 정책으로 npm 스크립트가 막히면 `npm.cmd`를 사용합니다. 전역 Node 버전이 낮은 개발 환경을 위해 프로젝트의 개발 의존성에도 Node 24가 있습니다.

```sh
npm ci
npm run dev
```

[로컬 홈페이지](http://localhost:4321/)에서 시작합니다. 정적 결과는 `npm run build`로 만든 후 `npm run preview`로 확인합니다. `dist`를 파일 탐색기로 열면 모듈과 브라우저 저장소가 정상 동작하지 않을 수 있습니다.

## 검증

```sh
npm ci
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
npm audit
```

Playwright는 Windows에서 설치된 Chrome을 사용합니다. Linux와 macOS는 먼저 `npx playwright install --with-deps chromium`을 실행합니다. E2E는 기존 브라우저 프로필을 공유하지 않고, `127.0.0.1:4396`에서 빌드 결과를 직접 제공합니다. 포트를 바꾸려면 `TEST_SERVER_PORT`를 설정하세요. 빌드와 E2E의 `BASE_PATH` 값은 같아야 합니다. `npm run format`은 Prettier로 소스·테스트·문서를 정리합니다.

## 기술과 배포

- Astro 정적 HTML, React, TypeScript strict, Tailwind CSS, Pretendard, Lucide, Recharts
- Dexie와 IndexedDB, Zod, date-fns, 정수 연산용 BigInt
- Vitest, fake-indexeddb, Playwright, ESLint, Prettier, GitHub Actions
- GitHub Pages 시험 배포는 Settings → Pages → GitHub Actions를 선택하고 검증된 변경을 main에 반영합니다. 워크플로가 프로젝트 경로를 설정합니다.
- 선택 기능인 [넥슨 조회](docs/NEXON.md)는 개인 키를 연결한 탭에서 넥슨으로 직접 요청합니다. 사이드 메뉴의 **넥슨 API 연결** 또는 **데이터 관리 → 개인 키 연결**에서 본인이 발급한 기존 메이플스토리 키를 사용할 수 있습니다. 배포 설정과 장부에 키를 저장하지 않습니다.

## 데이터와 한계

- JSON v2는 계정, 캐릭터, 지갑, 장비, 거래, 시간, 평가, 시나리오와 설정을 담습니다. v1은 가져올 때 이전합니다. 32 MiB까지 지원합니다. 전체 교체 또는 충돌 없는 병합을 선택합니다. CSV는 스프레드시트 열람용입니다.
- 열린 장부의 입력과 계산은 네트워크 없이 동작합니다. 새로고침이나 첫 방문의 오프라인 실행, 기기 간 자동 동기화, 사용자 인증과 서버 복구 기능은 없습니다.
- 기록과 내보낸 파일은 암호화되지 않습니다. 공용 PC와 시크릿 모드 사용에 주의하세요. 삭제 전과 기기·주소 이전 전 반드시 백업하세요.
- 데이터는 출처 단위로 격리됩니다. 같은 `github.io` 호스트 아래 다른 프로젝트와 경로만 다르면 동일 출처입니다. 실사용 운영에는 전용 출처를 권장합니다.
- 광고 스크립트, 추적 분석, 자동 시세 조회가 비활성입니다. 운영 허가, 심사 또는 도메인 구매를 대신하지 않습니다.

[구조](docs/ARCHITECTURE.md) · [계산 규칙](docs/ACCOUNTING_RULES.md) · [배포와 이전](docs/DEPLOYMENT.md) · [상용화 체크리스트](docs/COMMERCIAL_LAUNCH.md) · [화면 기준](DESIGN.md)

Pretendard는 [SIL Open Font License](public/pretendard-license.txt)에 따라 자체 호스팅합니다.
