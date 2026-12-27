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
3. `npm run test:relay`로 로컬 통합 테스트를 실행한다. 이어서 `npm run relay:setup`으로 Worker, SQLite Durable Object, 관리형 Turnstile 위젯을 준비한다. 최초 실행 시 키가 없으면 `/health`가 503을 반환한다. 코드 변경 후 재배포에도 같은 명령을 사용한다. GitHub Actions는 Worker를 배포하지 않는다.
4. `npm run relay:setup -- --key`를 실행하고 Wrangler의 숨김 입력란에 **서비스 키**를 붙여 넣는다. 이미 Worker의 `NEXON_API_KEY` Secret을 등록했다면 `npm run relay:setup -- --activate`를 사용한다. 실시간 프로필 조회가 성공할 때만 GitHub Actions의 `PUBLIC_NEXON_RELAY_URL`과 `PUBLIC_TURNSTILE_SITE_KEY`를 설정한다.
5. main 병합 또는 `gh workflow run pages.yml --ref main`으로 사이트를 다시 빌드한다. 공개 빌드에서는 브라우저가 개인 PC로 연결을 시도하지 않는다. PC 연결 모드로 복구하려면 두 공개 변수를 모두 삭제하고 다시 빌드한다. 키 유출이 의심되면 넥슨에서 해당 키를 폐기한 뒤 새 키를 등록한다.

### 제한과 장애 대응

- 출처는 `https://yeon-sik.github.io`로 고정한다. 같은 호스트의 다른 프로젝트도 출처를 공유한다. CORS는 인증 수단이 아니므로 POST 본문을 1 KiB 이내로 제한하고 지정한 이름·날짜·조회 모드만 받는다. 요청자가 넥슨 URL이나 헤더를 선택할 수 없다.
- [위치별 호출 제한](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)을 먼저 적용한다. 단일 Durable Object에서 IP 해시별로 분당 20건, 시간당 120건까지 요청을 허용한다. 분당 6번째, 시간당 31번째 또는 전체 분당 100번째부터 [Turnstile 검증](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)을 요구한다. 보안 확인을 위한 재시도도 요청에 포함된다. IP 기록과 캐시는 메모리에만 있어 인스턴스가 재시작하면 초기화된다.
- 브라우저는 같은 조회 결과를 60초간 재사용한다. 중계는 동시 호출을 합치고 식별자·기본 정보 10분, 현재 장비 3분, 날짜별 장비 24시간까지 재사용한다. 장부 금액과 메모, OCR 이미지는 전송하지 않는다.
- SQLite에는 직전 1초의 요청 시각과 날짜별 집계만 한 행에 기록한다. 캐시를 제외한 실제 넥슨 호출을 직전 1초 20회, 한국 시간과 UTC 각각 하루 50,000회로 제한한다. 차단 시 429와 대기 시간을 전달한다. 저장소 오류나 비밀키 누락 시 임의로 넥슨에 직접 연결하지 않는다.
- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/)는 계정 합산 하루 100,000개 요청이고, [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/)에도 별도 요청·실행 시간·SQLite 한도가 있다. 사전 요청과 차단된 요청도 Worker 실행량을 사용한다. 여러 IP를 동원한 공격이나 다른 서비스 사용으로 무료 한도가 먼저 소진될 수 있다. 이때 장부는 그대로 유지하고 조회만 중단한다.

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
