---
name: 메소장부
description: 캐릭터별 자산과 기록을 정리하는 개인 장부
colors:
  primary: '#ffcd65'
  background: '#10111e'
  surface: '#1a1c2e'
  raised: '#26293e'
  accent: '#b9a5ff'
  positive: '#56dbbc'
  negative: '#ff8e9e'
  text: '#f7f7fc'
  muted: '#b5b7ce'
---

## Overview

늦은 시간 게임을 마친 뒤 짧게 입력하고, 다음 투자 전에 금액을 대조하는 화면이다. 첫 방문 화면은 밤하늘과 보물 상자, 장부는 숫자와 한국어 항목 이름이 중심이다.

## Colors

핵심 동작과 잔액에 금색, 이동 링크에 보라색을 쓴다. 손익은 부호와 색을 함께 표기한다. 밝은 테마에서는 강조 글자를 어둡게 바꾸고 금색 버튼에는 항상 짙은 글자를 쓴다.

## Typography

로컬 Pretendard Variable과 시스템 한글 서체를 쓴다. 표의 금액은 오른쪽에 맞추고 숫자는 고정 폭으로 표시한다. 금액이 길면 줄바꿈하고 원장에서는 자릿수를 생략하지 않는다.

## Layout

공개 페이지 본문은 최대 1152px, 글은 750px이다. 장부 사이드바는 226px이고 1000px 이하에서 메뉴 버튼으로 전환한다. 거래 행은 작은 화면에서 세로형으로 바뀐다.

## Components

주요 버튼과 링크에 구체적인 행동을 적는다. 장비별 상태, 미평가, 현금과 메소를 구분한다. 모달은 기본 dialog의 초점 제한과 Escape를 사용한다. 새 기록은 N 키로 연다.

## Do's and Don'ts

포커스 외곽선을 유지한다. 첫 화면 그림은 이 프로젝트용으로 생성한 원본 픽셀 일러스트인 `src/assets/treasure.png`다. Astro가 화면 폭에 맞게 WebP로 변환한다. 공식 게임 자산과 오해할 로고·캐릭터를 추가하지 않는다.
