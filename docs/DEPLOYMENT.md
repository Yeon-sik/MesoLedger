# 정적 배포와 도메인 이전

## 환경 변수

[Astro 설정](../astro.config.mjs)과 [산출물 검사](../scripts/verify.mjs)는 빌드 프로세스의 환경 변수를 읽습니다. [환경 변수 예시](../.env.example)는 값의 형식을 보여 줍니다. 셸이나 호스팅 설정에 직접 지정하세요. 사이트 URL에는 하위 경로와 마지막 슬래시를 넣지 않습니다.

| 용도        | SITE_URL                     | BASE_PATH      |
| ----------- | ---------------------------- | -------------- |
| 로컬 기본값 | `http://localhost:4321`      | `/`            |
| Pages 시험  | `https://yeon-sik.github.io` | `/MesoLedger/` |
| 독립 도메인 | 실제 HTTPS origin            | `/`            |

### 하위 경로 재현

```powershell
$env:SITE_URL = "https://yeon-sik.github.io"
$env:BASE_PATH = "/MesoLedger/"
$env:ASTRO_TELEMETRY_DISABLED = "1"
npm.cmd ci
npm.cmd run build
npm.cmd run test:e2e
npm.cmd run preview
```

정적 빌드는 12개 공개 주소와 8개 개인 화면을 생성합니다. 각 앱 주소는 `index.html`을 가지므로 별도 SPA 리라이트가 필요 없습니다. 검색용 사이트맵에는 공개 페이지만 포함합니다. 프로젝트 경로의 robots.txt는 호스트 루트의 크롤링 정책을 바꾸지 못합니다. 개인 페이지마다 noindex를 별도로 선언합니다.

## 넥슨 공개 조회

기본 대상은 `Yeon-sik/MesoLedger`와 `yeon-sik.github.io`다. GitHub Pages에는 중계 URL과 Turnstile의 **공개 사이트 키**만 전달한다. 넥슨 키와 Turnstile 비밀키는 [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)로 관리한다. `.env.local`의 개발 키는 로컬 전용이다. 키를 명령행 인수, 대화, 빌드 변수, Git에 넣지 않는다.

1. [넥슨 애플리케이션 등록](https://openapi.nexon.com/ko/my-application/create-app/)에서 메이플스토리 서비스 단계 키를 발급한다. [넥슨 안내](https://openapi.nexon.com/ko/guide/prepare-in-advance/)에 따라 개발 단계에서 서비스 단계로 바꾸려면 새 키가 필요하다.
2. Node 24, `npm ci`, GitHub CLI 로그인을 준비한다. `npx wrangler login --scopes account:read user:read workers:write workers_scripts:write challenge-widgets.write`로 Workers Free 계정에 로그인한다. 이 스크립트는 계정이 하나인 경우에 실행한다.
3. `npm run test:relay`로 로컬 통합 테스트를 실행한다. 이어서 `npm run relay:setup`으로 Worker, SQLite Durable Object, 관리형 Turnstile 위젯을 준비한다. 최초 실행 시 키가 없으면 `GET /equipment`가 503을 반환한다. 키가 있는 기존 서비스는 `npx wrangler deploy --keep-vars`로 Worker부터 배포한다. GitHub Actions는 Worker를 배포하지 않는다.
4. `npm run relay:setup -- --key`를 실행하고 Wrangler의 숨김 입력란에 **서비스 키**를 붙여 넣는다. 이미 Worker의 `NEXON_API_KEY` Secret을 등록했다면 `npm run relay:setup -- --activate`를 사용한다. 실시간 프로필 조회가 성공할 때만 GitHub Actions의 `PUBLIC_NEXON_RELAY_URL`과 `PUBLIC_TURNSTILE_SITE_KEY`를 설정한다.
5. main 병합 또는 `gh workflow run pages.yml --ref main`으로 사이트를 다시 빌드한다. 공개 빌드에서는 브라우저가 개인 PC로 연결을 시도하지 않는다. PC 연결 모드로 복구하려면 두 공개 변수를 모두 삭제하고 다시 빌드한다. 키 유출이 의심되면 넥슨에서 해당 키를 폐기한 뒤 새 키를 등록한다.

### 제한과 장애 대응

- [정적 파일 라우팅](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)으로 `/equipment`만 Worker에서 처리한다. 상태 확인도 이 주소에서 GET으로 한다. 나머지 경로는 `worker/static/404.html`을 사용하고 지원하지 않는 메서드는 405로 끝낸다. 배포할 때 이 디렉터리에 다른 파일을 추가하지 않는다.
- 공개 사이트는 [사전 요청이 필요 없는](https://developer.mozilla.org/en-US/docs/Glossary/CORS-safelisted_request_header) `text/plain` POST에 JSON을 담는다. 출처를 `https://yeon-sik.github.io`로 고정하고 브라우저의 탐색·no-cors 요청은 거부한다. 같은 호스트의 다른 프로젝트도 출처를 공유한다. CORS는 인증 수단이 아니므로 닉네임·날짜·조회 모드만 허용하고 조회 본문은 1 KiB, 별도 인증 토큰은 최대 2,048자로 제한한다. 이전 페이지의 JSON과 인증 헤더도 수용하며 사전 요청 캐시 시간은 최대 2시간이다.
- [위치별 호출 제한](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)을 먼저 적용한다. 단일 Durable Object에서 IP 해시별로 분당 20건, 시간당 120건까지 요청을 허용한다. 분당 6번째, 시간당 31번째 또는 전체 분당 100번째부터 [Turnstile 검증](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)을 요구한다. 보안 확인을 위한 재시도도 요청에 포함된다. IP 기록과 캐시는 메모리에만 있어 인스턴스가 재시작하면 초기화된다.
- 브라우저는 같은 조회를 합치고 화면당 1분에 20회까지 전송한다. 429·503 응답의 `Retry-After`를 따르고 대기 시간이 없으면 각각 60초·15초, 연결 실패 시 15초간 새 요청을 멈춘다. 유효한 결과는 메모리에 8건까지 유지한다. 중계가 `X-Lookup-TTL`로 알려 준 가장 짧은 잔여 시간을 적용한다. 식별자·기본 정보는 최대 10분, 현재 장비와 안드로이드 미착용은 3분, 중계의 날짜별 장비는 24시간이다. 선택 정보 누락이나 미집계 날짜는 완전한 결과로 저장하지 않는다. 장부 금액과 메모, OCR 이미지는 전송하지 않는다.
- SQLite에는 직전 1초의 요청 시각과 날짜별 집계만 한 행에 기록한다. 캐시를 제외한 실제 넥슨 호출을 직전 1초 20회, 한국 시간과 UTC 각각 하루 50,000회로 제한한다. 차단 시 429와 대기 시간을 전달한다. 저장소 오류나 비밀키 누락 시 임의로 넥슨에 직접 연결하지 않는다.
- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/)는 계정 합산 하루 100,000개 요청이고 한국 시간 오전 9시에 초기화된다. [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/)에도 별도 요청·실행 시간·SQLite 한도가 있다. [workers.dev의 기본 보호](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)를 통과해 `/equipment`에 도달하면 403·429 응답도 Worker 실행량을 쓴다. 초당 100건이 계속 실행되면 10만 건은 16분 40초 분량이다. 조회가 중단돼도 GitHub Pages의 장부와 OCR은 계속 쓸 수 있다.

### 요청 급증 시 중계만 중지하기

Wrangler에 로그인한 운영 PC에서 실행한다. 관리 토큰을 Worker나 GitHub에 복사하지 않는다. [Cloudflare 관리 API](https://developers.cloudflare.com/api/workers/legacy/scripts/subdomain/methods/create/)로 `mesoledger-nexon`의 공개 경로만 바꾼다. 미리보기 URL은 계속 비활성화한다.

| 명령 | 동작 |
| --- | --- |
| `npm run relay:status` | 공개 여부, 계정의 오늘 요청 수, 중계의 최근 5분 요청 수를 확인한다. |
| `npm run relay:guard` | 실행하는 동안 약 1분마다 확인한다. 계정 하루 80,000건 또는 중계 5분 5,000건 이상이면 중계 경로를 닫고 종료한다. |
| `npm run relay:pause` | 집계를 기다리지 않고 중계 경로를 닫는다. |
| `npm run relay:resume` | 트래픽과 잔여 한도를 확인한 뒤 중계 경로를 다시 연다. |

감시 기준은 다른 서비스의 여유분과 집계 지연을 고려해 정한 운영값이다. [통계는 추정치](https://developers.cloudflare.com/analytics/graphql-api/sampling/)일 수 있어 정확한 시점의 차단을 보장하지 않는다. 터미널 종료, PC 절전, 인증 만료 또는 관리 API 오류로 감시가 멈출 수 있다. 상태 확인과 감시는 공개 조회 주소를 호출하지 않는다. 일시 중지 후 자동 복구하지 않으며, `workers_dev: true`인 설정을 재배포하면 경로가 다시 열린다.

## GitHub Pages

1. 새 저장소를 만들거나 기존 원격을 확인합니다. 소유자와 저장소가 바뀌면 문의 페이지의 GitHub 이슈 링크도 변경하세요.
2. Settings → Pages → Build and deployment → Source에서 GitHub Actions를 선택합니다. Actions 실행과 github-pages 환경의 main 배포 권한을 확인하세요.
3. 기능 브랜치에서 작업하고 main으로 병합합니다. [워크플로](../.github/workflows/pages.yml)가 PR과 main에서 설치, 보안 검사, lint, 타입, 단위, 정적 빌드, Chromium E2E를 수행합니다. 배포 권한은 main의 deploy 작업에만 있습니다. 실패 시 Actions의 해당 단계와 test-results 아티팩트를 확인합니다.
4. 저장소 이름과 소유자로부터 경로가 자동 결정됩니다. 다른 주소로 제공한다면 Actions Variables에서 SITE_URL과 BASE_PATH를 함께 지정하세요. 사용자 루트 사이트의 BASE_PATH는 `/`입니다.
5. 배포 결과 URL에서 처음 진입, 강력 새로고침, 데모 대시보드, 정적 자산, JSON 복원과 canonical 주소를 확인합니다. 이전 버전으로 되돌릴 때는 정상 커밋을 기준으로 별도 브랜치에서 변경을 되돌리고 다시 검사합니다. 원격 이력을 강제로 덮어쓰지 마세요. 스키마가 바뀌었다면 구버전이 최신 장부를 읽을 수 있는지 먼저 검증하세요.

[Astro의 Pages 배포 안내](https://docs.astro.build/en/guides/deploy/github/)와 [GitHub 사용자 정의 워크플로 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)를 참고합니다. [Pages 이용 제한](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)에 따라 이번 Pages 배포 용도는 광고 없는 시험입니다.

## Cloudflare Pages와 독립 도메인

1. 소유자가 Cloudflare에서 Workers & Pages → Pages의 Git 연동을 시작하고 GitHub 앱에 해당 저장소 접근을 승인합니다. 프로덕션 브랜치는 main, 루트는 저장소 최상위입니다.
2. 정적 사이트로 빌드 명령 `npm run build`, 출력 `dist`, Node 24, `BASE_PATH=/`, `ADS_ENABLED=false`를 지정합니다. 프로덕션의 SITE_URL을 실제 배포 origin으로 설정합니다. 생략하면 CF_PAGES_URL이 제공된 경우 그 값을 사용합니다. 프리뷰에 운영 주소나 광고 설정을 복사하지 마세요.
3. 첫 배포 후 Pages의 Custom domains에서 소유한 도메인을 먼저 추가합니다. 루트 도메인은 Cloudflare 영역과 네임서버를 확인합니다. 외부 DNS의 하위 도메인은 대시보드가 안내한 CNAME을 사용합니다. DNS 전파와 HTTPS 인증서 활성화 후 HTTPS 강제 전환, canonical, 사이트맵과 앱 자산 요청을 확인합니다.
4. SITE_URL을 최종 주소로 변경하고 재빌드합니다. GitHub Actions 변수 `PAGES_DISABLED=true`는 이후 GitHub Pages 갱신만 중지합니다. 기존 사이트가 바로 닫히지는 않습니다. 전환 시 아래 백업 절차를 먼저 수행합니다.

[Cloudflare Pages](https://developers.cloudflare.com/pages/), [Astro 배포](https://developers.cloudflare.com/pages/framework-guides/deploy-an-astro-site/), [사용자 도메인 연결](https://developers.cloudflare.com/pages/configuration/custom-domains/)을 기준으로 운영 계정의 실제 설정을 확인하세요.

## 이용자 데이터 이전과 복구

- 기존 호스트를 즉시 리다이렉트하거나 닫지 않습니다. 이용자가 이전 출처의 데이터 관리에 접근할 수 있는 기간을 공지합니다.
- 진행 중인 타이머를 종료하고 기존 출처에서 JSON을 내려받습니다. 새 출처에 이미 자료가 있다면 별도 이름으로 백업합니다.
- 새 주소에서 JSON을 선택하고 생성 시각·개수를 확인한 뒤 전체 교체 또는 병합합니다. 병합은 동일 ID에 다른 내용이 있거나 기록이 충돌하면 전체 취소됩니다.
- 새로고침 뒤 장부 잔액, 최근 거래와 장비 원가, 시간 합계를 원본과 대조합니다. 복원이 실패하면 원본 사이트를 같은 브라우저 프로필로 열어 다시 내보냅니다. 원본과 파일이 모두 사라지면 서버에 복사본이 없습니다.
- 호스트, 포트, HTTP/HTTPS 변경은 새 출처입니다. 쿼리나 경로만 바꾸면 출처는 같습니다. 장부를 이중 입력하지 않도록 이전 완료 후 새 주소만 사용하세요.
