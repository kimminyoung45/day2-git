/**
 * 제주 여행 불편 사항 설문 - 구글 폼 자동 생성 스크립트
 *
 * docs/설문지.md 의 10문항을 그대로 구글 폼으로 만듭니다.
 *
 * 사용 방법
 *   1. https://script.google.com 에서 [새 프로젝트]를 엽니다.
 *   2. 기본 코드(Code.gs)를 모두 지우고 이 파일 내용을 붙여 넣은 뒤 저장합니다.
 *   3. 위쪽 함수 선택 칸에서 createJejuSurveyForm 을 고르고 [실행]을 누릅니다.
 *   4. 처음 실행할 때 나오는 권한 요청을 승인합니다.
 *   5. [실행 로그]에 나온 수정 링크와 응답 링크로 폼을 확인합니다.
 *
 * 실행할 때마다 새 폼이 하나씩 만들어집니다. (기존 폼을 고치지 않습니다.)
 * 만들어진 폼은 바로 게시된 상태입니다. 응답 링크를 받은 사람은 누구나 응답할 수 있습니다.
 */

// ---------- 설정 ----------

const SETTINGS = {
  title: '제주 여행 불편 사항 설문',
  description: [
    '안녕하세요. 제주를 여행하는 분들께 도움이 되는 앱을 만들기 위해 설문을 진행하고 있습니다.',
    '여행하면서 겪은 불편을 알려 주시면 앱을 만드는 데 소중하게 쓰겠습니다.',
    '',
    '- 문항 수: 10문항 (기본 정보 2, 객관식 7, 주관식 1)',
    '- 걸리는 시간: 약 3분',
    '- 응답은 익명으로 모으며, 앱 기획 외의 용도로는 쓰지 않습니다.'
  ].join('\n'),
  confirmationMessage: '설문에 참여해 주셔서 감사합니다. 즐거운 제주 여행 되세요!',

  // true 로 바꾸면 "1부 / 2부 / 3부"를 각각 다른 페이지로 나눕니다.
  // false 면 한 페이지에 구분 제목만 넣습니다.
  splitPartsIntoPages: false
};

// ---------- 문항 ----------
// type: 'single'(하나 고르기) | 'multi'(여러 개 고르기) | 'paragraph'(주관식)
// other: true 면 '기타' 직접 입력 칸을 붙입니다.
// max: 여러 개 고르기에서 고를 수 있는 최대 개수

const PARTS = [
  {
    title: '1부. 기본 정보',
    questions: [
      {
        title: '1. 나이대를 골라 주세요.',
        type: 'single',
        required: true,
        choices: ['10대', '20대', '30대', '40대', '50대', '60대 이상']
      },
      {
        title: '2. 이번 제주 여행은 누구와 함께하셨나요?',
        type: 'single',
        required: true,
        choices: ['혼자', '친구', '연인 또는 부부', '가족 (아이 동반)', '가족 (아이 없이)', '단체 (회사, 모임 등)']
      }
    ]
  },
  {
    title: '2부. 여행 중 불편한 점',
    questions: [
      {
        title: '3. 제주에서 주로 어떻게 이동하셨나요? (하나만)',
        type: 'single',
        required: true,
        other: true,
        choices: ['렌터카', '버스', '택시', '관광 투어 버스', '자전거, 전동 킥보드, 도보']
      },
      {
        title: '4. 제주 여행에서 가장 불편했던 점은 무엇인가요? (최대 3개)',
        type: 'multi',
        required: true,
        other: true,
        max: 3,
        choices: [
          '버스 노선, 배차 간격 등 대중교통 정보를 찾기 어려움',
          '관광지, 식당의 주차 공간 부족',
          '식당 대기 시간이 길거나 영업시간, 휴무일을 알기 어려움',
          '갑작스러운 날씨 변화 (비, 바람, 안개 등)',
          '관광지, 오름의 개방 여부나 출입 통제 정보를 알기 어려움',
          '관광지 사이 동선과 이동 시간 계산이 어려움',
          '숙소 체크인 전후로 짐 맡길 곳이 없음',
          '화장실, 편의점 등 편의시설 찾기 어려움',
          '가격 정보를 미리 알기 어려움'
        ]
      },
      {
        title: '5. 날씨 때문에 여행 일정을 바꾼 적이 있나요?',
        type: 'single',
        required: true,
        choices: ['여러 번 바꿨다', '한두 번 바꿨다', '바꾸고 싶었지만 대신 갈 곳을 몰라 그대로 했다', '바꾼 적 없다']
      },
      {
        title: '6. 여행 중 정보를 주로 어디서 찾으셨나요? (모두 선택)',
        type: 'multi',
        required: true,
        other: true,
        choices: [
          '지도 앱 (네이버 지도, 카카오맵 등)',
          '블로그, 카페',
          '인스타그램 등 SNS',
          '유튜브',
          '제주 관광 공식 사이트, 앱',
          '숙소 직원이나 현지인'
        ]
      },
      {
        title: '7. 정보를 찾을 때 가장 아쉬웠던 점은 무엇인가요? (하나만)',
        type: 'single',
        required: true,
        choices: [
          '정보가 여러 앱과 사이트에 흩어져 있다',
          '정보가 오래되어 실제와 다르다',
          '광고성 글이 많아 믿기 어렵다',
          '지금 내 위치 근처 정보만 따로 보기 어렵다',
          '특별히 아쉬운 점이 없었다'
        ]
      },
      {
        title: '8. 제주 여행 앱에 꼭 있었으면 하는 기능은 무엇인가요? (최대 3개)',
        type: 'multi',
        required: true,
        other: true,
        max: 3,
        choices: [
          '실시간 버스 도착 정보와 환승 안내',
          '날씨에 따라 대신 갈 곳 추천 (비 오는 날 코스 등)',
          '식당 대기 현황과 원격 줄서기',
          '관광지, 오름의 개방 여부와 휴무 알림',
          '주차장 위치와 빈자리 정보',
          '이동 시간을 계산한 하루 일정 자동 짜기',
          '짐 보관소, 화장실 등 편의시설 지도',
          '병원, 약국 등 응급 정보'
        ]
      },
      {
        title: '9. 이런 기능을 갖춘 제주 여행 앱이 있다면 쓰시겠어요?',
        type: 'single',
        required: true,
        choices: [
          '무료라면 꼭 쓰겠다',
          '쓸 만하면 적은 돈(커피 한 잔 값)은 낼 수 있다',
          '지금 쓰는 앱으로 충분해서 잘 안 쓸 것 같다',
          '잘 모르겠다'
        ]
      }
    ]
  },
  {
    title: '3부. 자유 의견',
    questions: [
      {
        title: '10. 제주 여행 중 가장 불편했거나 아쉬웠던 경험을 자세히 들려주세요.',
        type: 'paragraph',
        required: false,
        helpText: '어떤 상황이었는지, 그때 무엇이 있었으면 좋았을지 함께 적어 주시면 큰 도움이 됩니다. (선택)'
      }
    ]
  }
];

// ---------- 실행 함수 ----------

function createJejuSurveyForm() {
  const form = FormApp.create(SETTINGS.title);
  form
    .setTitle(SETTINGS.title)
    .setDescription(SETTINGS.description)
    .setConfirmationMessage(SETTINGS.confirmationMessage)
    .setCollectEmail(false)
    .setAllowResponseEdits(false)
    .setShowLinkToRespondAgain(false);

  if (SETTINGS.splitPartsIntoPages) form.setProgressBar(true);

  PARTS.forEach((part, partIndex) => {
    if (SETTINGS.splitPartsIntoPages) {
      if (partIndex > 0) form.addPageBreakItem().setTitle(part.title);
      else form.addSectionHeaderItem().setTitle(part.title);
    } else {
      form.addSectionHeaderItem().setTitle(part.title);
    }
    part.questions.forEach(q => addQuestion_(form, q));
  });

  const count = PARTS.reduce((sum, part) => sum + part.questions.length, 0);
  Logger.log('완료: %s문항으로 폼을 만들었습니다.', count);
  Logger.log('수정 링크: %s', form.getEditUrl());
  Logger.log('응답 링크: %s', form.getPublishedUrl());
  Logger.log('스크립트로 만든 폼은 바로 게시된 상태라, 응답 링크를 받은 사람은 누구나 응답할 수 있습니다.');
  Logger.log('아직 응답을 받지 않으려면 수정 화면의 [응답] 탭에서 "응답 받기"를 꺼 주세요.');
  return form;
}

// ---------- 문항 만들기 ----------

function addQuestion_(form, q) {
  switch (q.type) {
    case 'single': {
      const item = form.addMultipleChoiceItem()
        .setTitle(q.title)
        .setChoiceValues(q.choices)
        .setRequired(Boolean(q.required));
      if (q.other) item.showOtherOption(true);
      if (q.helpText) item.setHelpText(q.helpText);
      return item;
    }

    case 'multi': {
      const item = form.addCheckboxItem()
        .setTitle(q.title)
        .setChoiceValues(q.choices)
        .setRequired(Boolean(q.required));
      if (q.other) item.showOtherOption(true);
      if (q.helpText) item.setHelpText(q.helpText);
      if (q.max) {
        const validation = FormApp.createCheckboxValidation()
          .setHelpText(`최대 ${q.max}개까지 골라 주세요.`)
          .requireSelectAtMost(q.max)
          .build();
        item.setValidation(validation);
      }
      return item;
    }

    case 'paragraph': {
      const item = form.addParagraphTextItem()
        .setTitle(q.title)
        .setRequired(Boolean(q.required));
      if (q.helpText) item.setHelpText(q.helpText);
      return item;
    }

    default:
      throw new Error('알 수 없는 문항 유형입니다: ' + q.type);
  }
}
