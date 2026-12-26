export type ListeningSegment =
  | { type: 'text'; text: string }
  | { type: 'blank'; qNum: number; placeholder?: string };

export interface ListeningFormRow {
  label?: string;
  segments?: ListeningSegment[];
  cells?: ListeningSegment[][];
  isHeader?: boolean;
  isExample?: boolean;
  multiChoice?: {
    qNum: number;
    prompt: string;
    options: Array<{ value: string; label: string }>;
    maxSelect: number;
  };
}

export interface ListeningPart1Section {
  heading: string;
  instructions: string;
  tableHeaders?: string[];
  rows: ListeningFormRow[];
}

export interface ListeningAnswerSpec {
  qNum: number;
  accepted: string[];
  displayAnswer: string;
  isMultiSelect?: boolean;
  saveableTerm?: string;
  explanation?: string;
  commonTrap?: string;
  audioStart?: number;
  audioEnd?: number;
}

export interface ListeningPart1Test {
  id: string;
  testNumber: number;
  title: string;
  titleVi: string;
  topicTag: string;
  audioUrl: string;
  sourceUrl: string;
  questionCount: number;
  sections: ListeningPart1Section[];
  answers: ListeningAnswerSpec[];
  book?: number;
  camTest?: number;
  sourceLabel?: string;
}

export const IELTS_LISTENING_PART1_TESTS: ListeningPart1Test[] = [
  {
    id: 'ielts-p1-t6',
    testNumber: 1,
    title: 'Sydney Tour & Ticket Types',
    titleVi: 'Đặt tour tham quan Sydney & các loại vé',
    topicTag: 'Travel',
    audioUrl: 'https://ielts-up.com/listening/l1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-6.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–5 · Tour Information',
        instructions: 'Complete the information below. Write NO MORE THAN TWO WORDS OR A NUMBER for each answer.',
        rows: [
          {
            label: 'Destination',
            segments: [{ type: 'text', text: 'Sydney' }],
          },
          {
            label: 'Tour type',
            segments: [{ type: 'blank', qNum: 1 }],
          },
          {
            label: 'Tourist attractions',
            segments: [
              { type: 'text', text: 'The Harbour Bridge · The Opera House · The Queen Victoria ' },
              { type: 'blank', qNum: 2 },
            ],
          },
          {
            label: 'Timetable',
            segments: [
              { type: 'text', text: 'From 7 am to ' },
              { type: 'blank', qNum: 3 },
              { type: 'text', text: ' pm' },
            ],
          },
          {
            label: 'Closest stop',
            segments: [
              { type: 'blank', qNum: 4 },
              { type: 'text', text: ' metres out from here, at the front of the ' },
              { type: 'blank', qNum: 5 },
            ],
          },
        ],
      },
      {
        heading: 'Questions 6–10 · Ticket Types',
        instructions: 'Complete the booklet of ticket types below. Write ONE WORD OR A NUMBER for each answer.',
        tableHeaders: ['Type', 'Price', 'Details'],
        rows: [
          {
            cells: [
              [{ type: 'text', text: 'Minimal' }],
              [{ type: 'blank', qNum: 6 }, { type: 'text', text: ' $' }],
              [{ type: 'text', text: 'Valid during ' }, { type: 'blank', qNum: 7 }, { type: 'text', text: ' hours' }],
            ],
          },
          {
            cells: [
              [{ type: 'blank', qNum: 8 }],
              [{ type: 'text', text: '30 $' }],
              [{ type: 'text', text: 'Lasts all day' }],
            ],
          },
          {
            cells: [
              [{ type: 'text', text: 'Premium' }],
              [{ type: 'blank', qNum: 9 }, { type: 'text', text: ' $' }],
              [{ type: 'text', text: 'Lasts all day, free drinks and snacks, ' }, { type: 'blank', qNum: 10 }],
            ],
          },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['bus tour'], displayAnswer: 'bus tour', saveableTerm: 'bus tour' },
      { qNum: 2, accepted: ['building'], displayAnswer: 'building', saveableTerm: 'building' },
      { qNum: 3, accepted: ['9', 'nine'], displayAnswer: '9 / nine' },
      { qNum: 4, accepted: ['20', 'twenty'], displayAnswer: '20 / twenty' },
      { qNum: 5, accepted: ['hotel'], displayAnswer: 'hotel', saveableTerm: 'hotel' },
      { qNum: 6, accepted: ['15', 'fifteen'], displayAnswer: '15 / fifteen' },
      { qNum: 7, accepted: ['2', 'two'], displayAnswer: '2 / two' },
      { qNum: 8, accepted: ['standard'], displayAnswer: 'standard', saveableTerm: 'standard' },
      { qNum: 9, accepted: ['55', 'fifty-five', 'fifty five'], displayAnswer: '55 / fifty-five' },
      { qNum: 10, accepted: ['audioguide', 'audio-guide', 'audio guide'], displayAnswer: 'audioguide / audio-guide', saveableTerm: 'audio guide' },
    ],
  },
  {
    id: 'ielts-p1-t7',
    testNumber: 2,
    title: 'Notes on Social Programme & Weekend Trips',
    titleVi: 'Lịch hoạt động ngoại khóa & chuyến đi cuối tuần',
    topicTag: 'Social',
    audioUrl: 'https://ielts-up.com/listening/7.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-7.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–4 · Notes on Social Programme',
        instructions: 'Complete the notes below. Write NO MORE THAN THREE WORDS AND/OR A NUMBER for each answer.',
        rows: [
          {
            isExample: true,
            label: 'Example · Number of trips per month',
            segments: [{ type: 'text', text: '5' }],
          },
          {
            label: 'Visit places which have',
            segments: [
              { type: 'text', text: '• historical interest  • good ' },
              { type: 'blank', qNum: 1 },
              { type: 'text', text: '  • ' },
              { type: 'blank', qNum: 2 },
            ],
          },
          {
            label: 'Cost & Group note',
            segments: [
              { type: 'text', text: 'Between £5.00 and £15.00 per person. Special trips organised for groups of ' },
              { type: 'blank', qNum: 3 },
              { type: 'text', text: ' people.' },
            ],
          },
          {
            label: 'Time',
            segments: [{ type: 'text', text: 'Departure: 8.30 a.m. · Return: 6.00 p.m.' }],
          },
          {
            label: 'To reserve a seat',
            segments: [
              { type: 'text', text: 'Sign name on the ' },
              { type: 'blank', qNum: 4 },
              { type: 'text', text: ' 3 days in advance' },
            ],
          },
        ],
      },
      {
        heading: 'Questions 5–10 · Weekend Trips',
        instructions: 'Complete the table below. Write NO MORE THAN THREE WORDS AND/OR A NUMBER for each answer.',
        tableHeaders: ['Place', 'Date', 'Seats', 'Optional extra'],
        rows: [
          {
            cells: [
              [{ type: 'text', text: 'St Ives' }],
              [{ type: 'blank', qNum: 5 }],
              [{ type: 'text', text: '16' }],
              [{ type: 'text', text: 'Hepworth Museum' }],
            ],
          },
          {
            cells: [
              [{ type: 'text', text: 'London' }],
              [{ type: 'text', text: '16th February' }],
              [{ type: 'text', text: '45' }],
              [{ type: 'blank', qNum: 6 }],
            ],
          },
          {
            cells: [
              [{ type: 'blank', qNum: 7 }],
              [{ type: 'text', text: '3rd March' }],
              [{ type: 'text', text: '18' }],
              [{ type: 'text', text: 'S.S. Great Britain' }],
            ],
          },
          {
            cells: [
              [{ type: 'text', text: 'Salisbury' }],
              [{ type: 'text', text: '18th March' }],
              [{ type: 'text', text: '50' }],
              [{ type: 'text', text: 'Stonehenge' }],
            ],
          },
          {
            cells: [
              [{ type: 'text', text: 'Bath' }],
              [{ type: 'text', text: '23rd March' }],
              [{ type: 'text', text: '16' }],
              [{ type: 'blank', qNum: 8 }],
            ],
          },
          {
            label: 'For further information',
            segments: [
              { type: 'text', text: 'Read the ' },
              { type: 'blank', qNum: 9 },
              { type: 'text', text: ' or see Social Assistant: Jane ' },
              { type: 'blank', qNum: 10 },
            ],
          },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['shopping'], displayAnswer: 'shopping', saveableTerm: 'shopping' },
      { qNum: 2, accepted: ['guided tours'], displayAnswer: 'guided tours', saveableTerm: 'guided tours' },
      { qNum: 3, accepted: ['more than 12', 'more than twelve', 'over 12'], displayAnswer: 'more than 12' },
      { qNum: 4, accepted: ['notice board', 'noticeboard'], displayAnswer: 'notice board', saveableTerm: 'notice board' },
      { qNum: 5, accepted: ['13th february', '13 february', 'february 13', 'february 13th'], displayAnswer: '13th February' },
      { qNum: 6, accepted: ['tower of london'], displayAnswer: 'Tower of London' },
      { qNum: 7, accepted: ['bristol'], displayAnswer: 'Bristol' },
      { qNum: 8, accepted: ['american museum'], displayAnswer: 'American museum' },
      { qNum: 9, accepted: ['student newspaper'], displayAnswer: 'student newspaper', saveableTerm: 'student newspaper' },
      { qNum: 10, accepted: ['yentob'], displayAnswer: 'Yentob' },
    ],
  },
  {
    id: 'ielts-p1-t8',
    testNumber: 3,
    title: 'Homestay Family Application',
    titleVi: 'Đăng ký ở cùng gia đình bản xứ (Homestay)',
    topicTag: 'Daily',
    audioUrl: 'https://ielts-up.com/listening/8.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-8.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–5 · Personal Details',
        instructions: 'Complete the form below with NO MORE THAN THREE WORDS AND/OR A NUMBER for each answer.',
        rows: [
          { label: 'First name', segments: [{ type: 'blank', qNum: 1 }] },
          { label: 'Family name', segments: [{ type: 'text', text: 'Yuichini' }] },
          { label: 'Gender / Age', segments: [{ type: 'text', text: 'Female · 28' }] },
          { label: 'Passport number', segments: [{ type: 'blank', qNum: 2 }] },
          { label: 'Nationality', segments: [{ type: 'text', text: 'Japanese' }] },
          { label: 'Course enrolled', segments: [{ type: 'blank', qNum: 3 }] },
          { label: 'Length of the course', segments: [{ type: 'blank', qNum: 4 }] },
          { label: 'Homestay time', segments: [{ type: 'blank', qNum: 5 }] },
        ],
      },
      {
        heading: 'Question 6 · Family Preference',
        instructions: 'Choose TWO letters (A–D) that represent the correct answer.',
        rows: [
          {
            multiChoice: {
              qNum: 6,
              prompt: 'Which kind of family does the girl prefer?',
              maxSelect: 2,
              options: [
                { value: 'A', label: 'A big family with many young children' },
                { value: 'B', label: 'A family without smokers or drinkers' },
                { value: 'C', label: 'A family without any pets' },
                { value: 'D', label: 'A family with many animals or pets' },
              ],
            },
          },
        ],
      },
      {
        heading: 'Questions 7–10 · Lifestyle Notes',
        instructions: 'Fill in the blanks with NO MORE THAN THREE WORDS for each answer.',
        rows: [
          {
            segments: [
              { type: 'text', text: '7. Although the girl is not a vegetarian, she does not eat a lot of meat. Her favourite food is ' },
              { type: 'blank', qNum: 7 },
              { type: 'text', text: '.' },
            ],
          },
          {
            segments: [
              { type: 'text', text: '8. The girl has given up playing handball. Now, she just plays ' },
              { type: 'blank', qNum: 8 },
              { type: 'text', text: ' with her friends at weekends.' },
            ],
          },
          {
            segments: [
              { type: 'text', text: '9. The girl does not like buses because they are always late. She would rather ' },
              { type: 'blank', qNum: 9 },
              { type: 'text', text: '.' },
            ],
          },
          {
            segments: [
              { type: 'text', text: '10. The girl can get the information about the homestay family ' },
              { type: 'blank', qNum: 10 },
              { type: 'text', text: '.' },
            ],
          },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['keiko'], displayAnswer: 'Keiko' },
      { qNum: 2, accepted: ['jo6337'], displayAnswer: 'JO6337' },
      { qNum: 3, accepted: ['advanced english studies'], displayAnswer: 'Advanced English studies' },
      { qNum: 4, accepted: ['5 months', 'five months'], displayAnswer: '5 months' },
      { qNum: 5, accepted: ['about 4 months', 'about four months', '4 months'], displayAnswer: 'About 4 months' },
      { qNum: 6, accepted: ['B,D', 'B, D', 'BD'], displayAnswer: 'B, D', isMultiSelect: true },
      { qNum: 7, accepted: ['seafood'], displayAnswer: 'seafood', saveableTerm: 'seafood' },
      { qNum: 8, accepted: ['tennis'], displayAnswer: 'tennis', saveableTerm: 'tennis' },
      { qNum: 9, accepted: ['take the train'], displayAnswer: 'take the train', saveableTerm: 'take the train' },
      { qNum: 10, accepted: ['this afternoon'], displayAnswer: 'this afternoon' },
    ],
  },
  {
    id: 'ielts-p1-t9',
    testNumber: 4,
    title: 'Melbourne Travel Survey',
    titleVi: 'Khảo sát chuyến du lịch Melbourne',
    topicTag: 'Travel',
    audioUrl: 'https://ielts-up.com/listening/9.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-9.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–10 · Survey Form',
        instructions: 'Complete the form below. Write NO MORE THAN TWO WORDS for each answer.',
        rows: [
          { isExample: true, label: 'Example · Name', segments: [{ type: 'text', text: 'Robert Goddard' }] },
          { label: 'Destination', segments: [{ type: 'text', text: 'Melbourne' }] },
          { label: 'Total number of visits', segments: [{ type: 'blank', qNum: 1 }] },
          { label: 'Best thing about the city', segments: [{ type: 'blank', qNum: 2 }] },
          { label: 'Favourite attraction', segments: [{ type: 'blank', qNum: 3 }] },
          { label: 'Best thing about dining options', segments: [{ type: 'blank', qNum: 4 }] },
          { label: 'Method of transport', segments: [{ type: 'text', text: 'by ' }, { type: 'blank', qNum: 5 }] },
          { label: 'Age group', segments: [{ type: 'blank', qNum: 6 }] },
          { label: 'Income level', segments: [{ type: 'blank', qNum: 7 }] },
          { label: 'Purpose of visit', segments: [{ type: 'text', text: 'on business · ' }, { type: 'blank', qNum: 8 }] },
          { label: 'Occupation', segments: [{ type: 'blank', qNum: 9 }, { type: 'text', text: ' · writer for a travel magazine' }] },
          { label: 'Opinion of accommodation cost', segments: [{ type: 'blank', qNum: 10 }] },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['three times', 'three', '3 times', '3'], displayAnswer: 'three times / three' },
      { qNum: 2, accepted: ['amazing weather'], displayAnswer: 'amazing weather', saveableTerm: 'amazing weather' },
      { qNum: 3, accepted: ['town hall'], displayAnswer: 'Town Hall', saveableTerm: 'town hall' },
      { qNum: 4, accepted: ['variety'], displayAnswer: 'variety', saveableTerm: 'variety' },
      { qNum: 5, accepted: ['plane'], displayAnswer: 'plane', saveableTerm: 'plane' },
      { qNum: 6, accepted: ['over forty', 'over 40'], displayAnswer: 'over forty / over 40' },
      { qNum: 7, accepted: ['mid-range', 'mid range'], displayAnswer: 'mid-range', saveableTerm: 'mid-range' },
      { qNum: 8, accepted: ['tourism'], displayAnswer: 'tourism', saveableTerm: 'tourism' },
      { qNum: 9, accepted: ['computer programmer'], displayAnswer: 'computer programmer', saveableTerm: 'computer programmer' },
      { qNum: 10, accepted: ['good value'], displayAnswer: 'good value', saveableTerm: 'good value' },
    ],
  },
  {
    id: 'ielts-p1-t10',
    testNumber: 5,
    title: 'Phone Interview — Lifeguard Job',
    titleVi: 'Phỏng vấn qua điện thoại (Cứu hộ bể bơi)',
    topicTag: 'Work',
    audioUrl: 'https://ielts-up.com/listening/10.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-10.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–10 · Phone Interview',
        instructions: 'Complete the form below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
        rows: [
          { label: 'Name', segments: [{ type: 'text', text: 'John Murphy' }] },
          { isExample: true, label: 'Example · Position applying for', segments: [{ type: 'text', text: 'Lifeguard' }] },
          { label: 'Street address', segments: [{ type: 'text', text: '45 ' }, { type: 'blank', qNum: 1 }, { type: 'text', text: ' Court' }] },
          { label: 'Contact phone number', segments: [{ type: 'blank', qNum: 2 }] },
          { label: 'Current part-time job', segments: [{ type: 'blank', qNum: 3 }] },
          { label: 'Previous job at Ridgemont High School', segments: [{ type: 'blank', qNum: 4 }] },
          { label: 'Additional relevant work experience', segments: [{ type: 'blank', qNum: 5 }] },
          { label: 'Relevant skills / qualifications', segments: [{ type: 'text', text: 'CPR certification & ' }, { type: 'blank', qNum: 6 }] },
          { label: 'CPR certification expiration date', segments: [{ type: 'blank', qNum: 7 }] },
          { label: 'Preferred weekly shift', segments: [{ type: 'blank', qNum: 8 }] },
          { label: 'Time available to start work', segments: [{ type: 'blank', qNum: 9 }] },
          { label: 'Advertisement source', segments: [{ type: 'blank', qNum: 10 }] },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['elsinore'], displayAnswer: 'Elsinore' },
      { qNum: 2, accepted: ['077896245'], displayAnswer: '077896245' },
      { qNum: 3, accepted: ['waiter'], displayAnswer: 'waiter', saveableTerm: 'waiter' },
      { qNum: 4, accepted: ['baseball coach'], displayAnswer: 'baseball coach', saveableTerm: 'baseball coach' },
      { qNum: 5, accepted: ['rescue diver'], displayAnswer: 'rescue diver', saveableTerm: 'rescue diver' },
      { qNum: 6, accepted: ['diving experience'], displayAnswer: 'diving experience', saveableTerm: 'diving experience' },
      { qNum: 7, accepted: ['october'], displayAnswer: 'October' },
      { qNum: 8, accepted: ['saturday mornings'], displayAnswer: 'Saturday mornings' },
      { qNum: 9, accepted: ['6', "6 o'clock", 'six', "six o'clock"], displayAnswer: "6 (o'clock)" },
      { qNum: 10, accepted: ['radio'], displayAnswer: 'radio', saveableTerm: 'radio' },
    ],
  },
  {
    id: 'ielts-p1-t11',
    testNumber: 6,
    title: 'Crime Report Registration Form',
    titleVi: 'Phiếu trình báo mất cắp tài sản',
    topicTag: 'Daily',
    audioUrl: 'https://ielts-up.com/listening/11.1new.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-11.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–10 · Registration Form',
        instructions: 'Complete the form below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
        rows: [
          { isExample: true, label: 'Example · Type of crime report', segments: [{ type: 'text', text: 'Robbery' }] },
          { label: 'Name', segments: [{ type: 'text', text: 'Anna ' }, { type: 'blank', qNum: 1 }] },
          { label: 'Date of birth', segments: [{ type: 'blank', qNum: 2 }] },
          { label: 'Address', segments: [{ type: 'text', text: '4 ' }, { type: 'blank', qNum: 3 }, { type: 'text', text: ' St.' }] },
          { label: 'Post code', segments: [{ type: 'blank', qNum: 4 }] },
          { label: 'Nationality', segments: [{ type: 'text', text: 'Grenadian' }] },
          { label: 'Number of previous burglaries', segments: [{ type: 'blank', qNum: 5 }] },
          { label: 'Time of apartment tenancy', segments: [{ type: 'blank', qNum: 6 }] },
          { label: 'Number of occupants', segments: [{ type: 'blank', qNum: 7 }] },
          { label: 'Entry point of burglar', segments: [{ type: 'blank', qNum: 8 }] },
          { label: 'Serial number of lost computer', segments: [{ type: 'blank', qNum: 9 }] },
          { label: 'Material of stolen purse', segments: [{ type: 'blank', qNum: 10 }] },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['grieg'], displayAnswer: 'Grieg' },
      { qNum: 2, accepted: ['march 15th', 'march 15', '15th march', '15 march'], displayAnswer: 'March 15th' },
      { qNum: 3, accepted: ['ellendale'], displayAnswer: 'Ellendale' },
      { qNum: 4, accepted: ['w5 2at', 'w52at'], displayAnswer: 'W5 2AT' },
      { qNum: 5, accepted: ['0', 'zero'], displayAnswer: '0 / zero' },
      { qNum: 6, accepted: ['8 months', 'eight months'], displayAnswer: '8 months' },
      { qNum: 7, accepted: ['1', 'one'], displayAnswer: '1 / one' },
      { qNum: 8, accepted: ['back door'], displayAnswer: 'back door', saveableTerm: 'back door' },
      { qNum: 9, accepted: ['g4168770'], displayAnswer: 'G4168770' },
      { qNum: 10, accepted: ['silver-colored cloth', 'silver-coloured cloth', 'silver colored cloth', 'silver coloured cloth'], displayAnswer: 'silver-colored cloth', saveableTerm: 'silver-coloured cloth' },
    ],
  },
  {
    id: 'ielts-p1-t12',
    testNumber: 7,
    title: 'Plan for Sharing Accommodation',
    titleVi: 'Kế hoạch thuê chung nhà ở',
    topicTag: 'Daily',
    audioUrl: 'https://ielts-up.com/listening/12.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-12.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–10 · Sharing Accommodation Notes',
        instructions: 'Complete the notes below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
        rows: [
          { isExample: true, label: 'Example · Discussion topic', segments: [{ type: 'text', text: 'lease for next year' }] },
          { label: 'Total rent', segments: [{ type: 'text', text: 'Peter £110 & Jim £ ' }, { type: 'blank', qNum: 1 }] },
          { label: 'Car parking', segments: [{ type: 'text', text: 'in the ' }, { type: 'blank', qNum: 2 }] },
          { label: 'Place to buy things', segments: [{ type: 'blank', qNum: 3 }, { type: 'text', text: ', because Jim works there' }] },
          { label: 'Fees they should share', segments: [{ type: 'blank', qNum: 4 }, { type: 'text', text: ' fees' }] },
          {
            label: 'Appliances needed',
            segments: [
              { type: 'text', text: 'Landlord provides microwave. The ' },
              { type: 'blank', qNum: 5 },
              { type: 'text', text: ' is needed in the kitchen. Jim will buy a ' },
              { type: 'blank', qNum: 6 },
              { type: 'text', text: ' at the store.' },
            ],
          },
          { label: 'Location of telephone', segments: [{ type: 'text', text: 'in the ' }, { type: 'blank', qNum: 7 }] },
          { label: 'Move-in date', segments: [{ type: 'blank', qNum: 8 }] },
          { label: 'Watching the game together', segments: [{ type: 'blank', qNum: 9 }] },
          { label: 'Before the move-in, Jim needs to', segments: [{ type: 'text', text: 'take ' }, { type: 'blank', qNum: 10 }, { type: 'text', text: ' in the morning' }] },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['80', 'eighty'], displayAnswer: '80' },
      { qNum: 2, accepted: ['garage'], displayAnswer: 'garage', saveableTerm: 'garage' },
      { qNum: 3, accepted: ['supermarket'], displayAnswer: 'supermarket', saveableTerm: 'supermarket' },
      { qNum: 4, accepted: ['petrol'], displayAnswer: 'petrol', saveableTerm: 'petrol' },
      { qNum: 5, accepted: ['heater'], displayAnswer: 'heater', saveableTerm: 'heater' },
      { qNum: 6, accepted: ['toaster'], displayAnswer: 'toaster', saveableTerm: 'toaster' },
      { qNum: 7, accepted: ['kitchen'], displayAnswer: 'kitchen', saveableTerm: 'kitchen' },
      { qNum: 8, accepted: ['1 june', 'june 1', '1st june', 'june 1st'], displayAnswer: '1 June / June 1' },
      { qNum: 9, accepted: ['friday evening', 'friday night'], displayAnswer: 'Friday evening / night' },
      { qNum: 10, accepted: ['exam', 'an exam'], displayAnswer: 'exam', saveableTerm: 'exam' },
    ],
  },
  {
    id: 'ielts-p1-t13',
    testNumber: 8,
    title: 'Notes on Island Hotel',
    titleVi: 'Đặt phòng & hoạt động tại khách sạn đảo',
    topicTag: 'Travel',
    audioUrl: 'https://ielts-up.com/listening/13.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-13.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–4 · Notes on Island Hotel',
        instructions: 'Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
        rows: [
          { isExample: true, label: 'Example · Type of room required', segments: [{ type: 'text', text: 'Double room' }] },
          { label: 'Time', segments: [{ type: 'text', text: 'Stay: approx. 2 weeks · Start: 25th April' }] },
          { label: 'Temperature', segments: [{ type: 'text', text: 'Up to ' }, { type: 'blank', qNum: 1 }, { type: 'text', text: ' °C (erratic weather)' }] },
          { label: 'Transport', segments: [{ type: 'text', text: 'Transfer to the airport takes about ' }, { type: 'blank', qNum: 2 }, { type: 'text', text: '.' }] },
          {
            label: 'Facilities',
            segments: [
              { type: 'text', text: 'En-suite & a ' },
              { type: 'blank', qNum: 3 },
              { type: 'text', text: ' · gym & spa · outdoor pool · three standard ' },
              { type: 'blank', qNum: 4 },
              { type: 'text', text: '.' },
            ],
          },
        ],
      },
      {
        heading: 'Questions 5–10 · Weekly Entertainment',
        instructions: 'Complete the table below. Write NO MORE THAN TWO WORDS for each answer.',
        tableHeaders: ['Days', 'Entertainment activities', 'Transportation'],
        rows: [
          {
            cells: [
              [{ type: 'text', text: 'Tuesdays' }],
              [
                { type: 'text', text: 'Making ' },
                { type: 'blank', qNum: 5 },
                { type: 'text', text: ' · having a ' },
                { type: 'blank', qNum: 6 },
                { type: 'text', text: ' concert' },
              ],
              [{ type: 'text', text: 'mini bus' }],
            ],
          },
          {
            cells: [
              [{ type: 'text', text: 'Wednesdays' }],
              [
                { type: 'text', text: 'Mountain view · exploring a tropical ' },
                { type: 'blank', qNum: 8 },
              ],
              [
                { type: 'blank', qNum: 7 },
                { type: 'text', text: ' · shuttle bus' },
              ],
            ],
          },
          {
            cells: [
              [{ type: 'text', text: 'Thursdays' }],
              [
                { type: 'text', text: 'Fancy dinner · spectacular display of ' },
                { type: 'blank', qNum: 9 },
              ],
              [{ type: 'blank', qNum: 10 }],
            ],
          },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['19', 'nineteen'], displayAnswer: '19' },
      { qNum: 2, accepted: ['40 minutes', 'forty minutes'], displayAnswer: '40 minutes' },
      { qNum: 3, accepted: ['balcony'], displayAnswer: 'balcony', saveableTerm: 'balcony' },
      { qNum: 4, accepted: ['tennis courts'], displayAnswer: 'tennis courts', saveableTerm: 'tennis courts' },
      { qNum: 5, accepted: ['fish dishes'], displayAnswer: 'fish dishes', saveableTerm: 'fish dishes' },
      { qNum: 6, accepted: ['piano'], displayAnswer: 'piano', saveableTerm: 'piano' },
      { qNum: 7, accepted: ['helicopter'], displayAnswer: 'helicopter', saveableTerm: 'helicopter' },
      { qNum: 8, accepted: ['cretan garden'], displayAnswer: 'Cretan garden', saveableTerm: 'Cretan garden' },
      { qNum: 9, accepted: ['fireworks'], displayAnswer: 'fireworks', saveableTerm: 'fireworks' },
      { qNum: 10, accepted: ['cable car'], displayAnswer: 'cable car', saveableTerm: 'cable car' },
    ],
  },
  {
    id: 'ielts-p1-t14',
    testNumber: 9,
    title: 'Birmingham Car Exhibition',
    titleVi: 'Triển lãm ô tô tại Birmingham',
    topicTag: 'Social',
    audioUrl: 'https://ielts-up.com/listening/14.1.mp3',
    sourceUrl: 'https://ielts-up.com/listening/ielts-listening-sample-14.1.html',
    questionCount: 10,
    sections: [
      {
        heading: 'Questions 1–10 · Birmingham Exhibition',
        instructions: 'Complete the notes below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
        rows: [
          { label: 'Open in', segments: [{ type: 'blank', qNum: 1 }] },
          { label: 'Length of exhibition', segments: [{ type: 'blank', qNum: 2 }] },
          { label: 'Activities', segments: [{ type: 'text', text: 'Some cars are to observe and others are for ' }, { type: 'blank', qNum: 3 }, { type: 'text', text: '.' }] },
          { label: 'Prohibited item', segments: [{ type: 'text', text: 'The ' }, { type: 'blank', qNum: 4 }, { type: 'text', text: ' is prohibited inside the museum.' }] },
          { label: 'Ticket price', segments: [{ type: 'text', text: 'Includes one free photo · £' }, { type: 'blank', qNum: 5 }, { type: 'text', text: ' (in advance).' }] },
          { label: 'Box Office Manager', segments: [{ type: 'text', text: 'Transfer to Mark ' }, { type: 'blank', qNum: 6 }] },
          { label: 'Venue', segments: [{ type: 'text', text: 'Held in the ' }, { type: 'blank', qNum: 7 }, { type: 'text', text: ' Palace, not far from ' }, { type: 'blank', qNum: 8 }, { type: 'text', text: '.' }] },
          { label: 'Website', segments: [{ type: 'text', text: 'www.' }, { type: 'blank', qNum: 9 }, { type: 'text', text: '.com' }] },
          { label: 'Best way to contact', segments: [{ type: 'blank', qNum: 10 }] },
        ],
      },
    ],
    answers: [
      { qNum: 1, accepted: ['july'], displayAnswer: 'July' },
      { qNum: 2, accepted: ['three days', '3 days'], displayAnswer: 'three days / 3 days' },
      { qNum: 3, accepted: ['test driving'], displayAnswer: 'test driving', saveableTerm: 'test driving' },
      { qNum: 4, accepted: ['camera'], displayAnswer: 'camera', saveableTerm: 'camera' },
      { qNum: 5, accepted: ['110'], displayAnswer: '110' },
      { qNum: 6, accepted: ['edgeworth'], displayAnswer: 'Edgeworth' },
      { qNum: 7, accepted: ['summer'], displayAnswer: 'Summer' },
      { qNum: 8, accepted: ['city centre', 'city center'], displayAnswer: 'city centre', saveableTerm: 'city centre' },
      { qNum: 9, accepted: ['directions'], displayAnswer: 'directions', saveableTerm: 'directions' },
      { qNum: 10, accepted: ['enquiring online', 'inquiring online'], displayAnswer: 'enquiring online', saveableTerm: 'enquire online' },
    ],
  },
];
