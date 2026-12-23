import { RoleplayScenario, VocabWord } from '../types';

export function createSeedWords(): VocabWord[] {
  const now = Date.now();
  const baseSrs = {
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: now - 1000,
  };
  const baseStats = {
    reflexAttempts: 0,
    reflexCorrect: 0,
    avgResponseTimeMs: 0,
    usedInRoleplayCount: 0,
  };

  const seeds: Array<
    Pick<VocabWord, 'id' | 'term' | 'collocation' | 'meaningVi' | 'exampleEn' | 'memoryTip' | 'topic'>
  > = [
    {
      id: 'seed-figure-out',
      term: 'figure out',
      collocation: 'figure out a solution',
      meaningVi: 'tìm ra cách giải quyết, hiểu ra vấn đề',
      exampleEn: "Don't worry, we'll figure out a solution before the deadline.",
      memoryTip: 'Hình dung việc vẽ "figure" (hình khối) ra giấy để tìm lời giải.',
      topic: 'Work',
    },
    {
      id: 'seed-catch-up',
      term: 'catch up',
      collocation: 'catch up with an old friend',
      meaningVi: 'trò chuyện cập nhật tin tức, bắt kịp tiến độ',
      exampleEn: "Let's grab coffee this weekend and catch up!",
      memoryTip: '"Catch" (bắt) lại những câu chuyện đã bỏ lỡ từ lần gặp trước.',
      topic: 'Social',
    },
    {
      id: 'seed-make-sense',
      term: 'make sense',
      collocation: 'that makes total sense',
      meaningVi: 'hợp lý, có lý, dễ hiểu',
      exampleEn: 'Your explanation makes total sense to me now.',
      memoryTip: 'Mọi giác quan (sense) đều gật gù đồng ý -> quá hợp lý.',
      topic: 'Daily',
    },
    {
      id: 'seed-end-up',
      term: 'end up',
      collocation: 'end up staying late',
      meaningVi: 'cuối cùng lại, kết cục là (ngoài dự tính)',
      exampleEn: 'We planned to leave early, but we ended up staying until midnight.',
      memoryTip: 'Đi vòng vèo rồi "end" (dừng chân) ở một kết quả bất ngờ.',
      topic: 'Daily',
    },
    {
      id: 'seed-no-big-deal',
      term: 'no big deal',
      collocation: "it's no big deal",
      meaningVi: 'không có gì to tát, chuyện nhỏ thôi',
      exampleEn: "Thanks for apologizing, but honestly, it's no big deal.",
      memoryTip: 'Không phải một "deal" (thương vụ) lớn -> xí xóa nhẹ nhàng.',
      topic: 'Social',
    },
    {
      id: 'seed-keep-in-mind',
      term: 'keep in mind',
      collocation: 'keep in mind that...',
      meaningVi: 'ghi nhớ, lưu ý trong đầu',
      exampleEn: 'Keep in mind that traffic gets really heavy around 5 PM.',
      memoryTip: 'Cất gọn thông tin quan trọng vào trong "mind" (tâm trí).',
      topic: 'Work',
    },
    {
      id: 'seed-look-forward-to',
      term: 'look forward to',
      collocation: 'look forward to hearing from you',
      meaningVi: 'mong chờ, háo hức đón đợi',
      exampleEn: "I'm really looking forward to our trip next month.",
      memoryTip: 'Nhìn thẳng về phía trước (forward) đầy háo hức. Lưu ý: sau "to" là V-ing/Noun.',
      topic: 'Travel',
    },
    {
      id: 'seed-point-out',
      term: 'point out',
      collocation: 'point out a mistake',
      meaningVi: 'chỉ ra, nêu bật một chi tiết',
      exampleEn: 'Thanks for pointing out that typo before I sent the email.',
      memoryTip: 'Giơ ngón tay "point" thẳng ra chi tiết cần chú ý.',
      topic: 'Work',
    },
  ];

  return seeds.map((item) => ({
    ...item,
    status: 'new',
    srs: { ...baseSrs },
    stats: { ...baseStats },
    createdAt: now,
    updatedAt: now,
  }));
}

export const ROLEPLAY_SCENARIOS: RoleplayScenario[] = [
  {
    id: 'coffee-shop',
    title: 'Coffee Shop Order & Small Talk',
    titleVi: 'Gọi đồ uống & trò chuyện tại quán cà phê',
    category: 'Daily',
    difficulty: 'Beginner',
    estimatedMinutes: 3,
    roleAi: 'Friendly Barista (Maya)',
    roleUser: 'Customer',
    setting: 'A cozy neighborhood café during a lively morning rush',
    goal: 'Order a customized drink and briefly chat with the barista.',
    openingLine:
      "Hey! Welcome to Morning Brew. Sorry our espresso machine is a little slow today — what can I get started for you, and are you having a busy morning?",
    suggestedChunks: [
      { term: 'go with', meaningVi: 'chọn lấy (món gì đó)' },
      { term: 'no big deal', meaningVi: 'không có gì to tát, chuyện nhỏ thôi' },
      { term: 'grab a quick bite', meaningVi: 'ăn nhẹ nhanh gọn' },
    ],
  },
  {
    id: 'casual-friend',
    title: 'Catching Up with an Old Friend',
    titleVi: 'Gặp lại bạn cũ cuối tuần',
    category: 'Social',
    difficulty: 'Beginner',
    estimatedMinutes: 3,
    roleAi: 'Old Friend (Alex)',
    roleUser: 'Yourself',
    setting: 'Bumping into a close friend from university at a weekend market',
    goal: "Share what you've been up to recently and suggest meeting again.",
    openingLine:
      "Whoa, hey!! It's been ages! I didn't expect to run into you here today — how have work and life been treating you lately?",
    suggestedChunks: [
      { term: 'catch up', meaningVi: 'trò chuyện cập nhật tin tức' },
      { term: 'end up', meaningVi: 'cuối cùng lại (ngoài dự tính)' },
      { term: 'look forward to', meaningVi: 'mong chờ, háo hức đón đợi' },
    ],
  },
  {
    id: 'tech-problem',
    title: 'Tech/Work Problem Solving',
    titleVi: 'Xử lý sự cố & đề xuất giải pháp với đồng nghiệp',
    category: 'Work',
    difficulty: 'Intermediate',
    estimatedMinutes: 4,
    roleAi: 'Engineering Teammate (Liam)',
    roleUser: 'Teammate',
    setting: 'A quick 5-minute Slack huddle right before a product release',
    goal: 'Explain a delay or bug to a teammate and propose a clear fix.',
    openingLine:
      "Hey, thanks for hopping on quickly. QA just flagged an issue on the checkout flow and the release is in two hours. What are we seeing on your side?",
    suggestedChunks: [
      { term: 'figure out', meaningVi: 'tìm ra cách giải quyết' },
      { term: 'point out', meaningVi: 'chỉ ra một chi tiết / lỗi' },
      { term: 'make sense', meaningVi: 'hợp lý, dễ hiểu' },
    ],
  },
  {
    id: 'job-interview',
    title: 'Job Interview: Strength & Challenge',
    titleVi: 'Phỏng vấn: Chia sẻ điểm mạnh & vượt qua thử thách',
    category: 'Work',
    difficulty: 'Confident',
    estimatedMinutes: 4,
    roleAi: 'Hiring Manager (Sarah)',
    roleUser: 'Candidate',
    setting: 'A friendly final-round video interview for a role you want',
    goal: 'Describe how you handled a tough deadline or team disagreement.',
    openingLine:
      "I really enjoyed hearing about your recent project! Tell me about a time your team faced a tight deadline or disagreement — how did you handle it?",
    suggestedChunks: [
      { term: 'keep in mind', meaningVi: 'ghi nhớ, lưu ý trong đầu' },
      { term: 'step up', meaningVi: 'chủ động đứng ra gánh vác' },
      { term: 'turn out', meaningVi: 'hóa ra, kết quả lại là' },
    ],
  },
  {
    id: 'hotel-checkin',
    title: 'Hotel Check-in Issue',
    titleVi: 'Báo lỗi điều hòa & nhờ lễ tân khách sạn hỗ trợ',
    category: 'Travel',
    difficulty: 'Beginner',
    estimatedMinutes: 3,
    roleAi: 'Front Desk Receptionist (Elena)',
    roleUser: 'Hotel Guest',
    setting: 'Boutique hotel front desk after checking into room 408',
    goal: "Politely report that the room AC isn't working and ask for a solution.",
    openingLine:
      "Good evening! Welcome back to the front desk — is everything comfortable in room 408 so far?",
    suggestedChunks: [
      { term: 'sort out', meaningVi: 'giải quyết ổn thỏa vấn đề' },
      { term: 'by any chance', meaningVi: 'liệu có thể / tình cờ có...' },
      { term: 'appreciate it', meaningVi: 'rất cảm kích, trân trọng sự giúp đỡ' },
    ],
  },
  {
    id: 'airport-delay',
    title: 'Airport Delay & Rebooking',
    titleVi: 'Chuyến bay bị trễ & yêu cầu đổi chuyến tại sân bay',
    category: 'Travel',
    difficulty: 'Intermediate',
    estimatedMinutes: 4,
    roleAi: 'Airline Gate Agent (Marcus)',
    roleUser: 'Traveler',
    setting: 'International airport transfer desk after a 4-hour flight delay',
    goal: 'Ask airline staff for the earliest alternative flight and meal voucher.',
    openingLine:
      "Next in line, please! I'm really sorry about the delay on flight 302. Let me scan your boarding pass — are you connecting onward today?",
    suggestedChunks: [
      { term: 'miss out on', meaningVi: 'bỏ lỡ cơ hội / sự kiện' },
      { term: 'work something out', meaningVi: 'thu xếp, tìm phương án ổn thỏa' },
      { term: 'as soon as possible', meaningVi: 'càng sớm càng tốt' },
    ],
  },
  {
    id: 'remote-debate',
    title: 'Casual Debate: Remote Work vs. Office',
    titleVi: 'Tranh luận nhẹ nhàng: Làm việc từ xa hay lên văn phòng',
    category: 'Social',
    difficulty: 'Confident',
    estimatedMinutes: 4,
    roleAi: 'Coworker (Jordan)',
    roleUser: 'Colleague',
    setting: 'Casual lunch chat after the company announced a hybrid policy',
    goal: 'Exchange opinions politely and respond to a counter-argument.',
    openingLine:
      "Honestly, I kind of miss having everyone in the office five days a week — it feels way easier to bond and brainstorm. What do you think about full remote work?",
    suggestedChunks: [
      { term: 'on the other hand', meaningVi: 'mặt khác thì...' },
      { term: 'fair enough', meaningVi: 'cũng hợp lý, công nhận vậy' },
      { term: 'in the long run', meaningVi: 'về lâu dài' },
    ],
  },
  {
    id: 'pharmacy-visit',
    title: 'Doctor / Pharmacy Visit',
    titleVi: 'Mô tả triệu chứng cảm nhẹ & hỏi liều dùng thuốc',
    category: 'Daily',
    difficulty: 'Intermediate',
    estimatedMinutes: 3,
    roleAi: 'Helpful Pharmacist (Dr. Patel)',
    roleUser: 'Patient',
    setting: 'Neighborhood pharmacy counter on a chilly weekday afternoon',
    goal: 'Describe mild cold symptoms and ask about dosage or side effects.',
    openingLine:
      "Hi there! How can I help you today? You sound a tiny bit congested — what symptoms have you been noticing?",
    suggestedChunks: [
      { term: 'come down with', meaningVi: 'bị nhiễm bệnh / bắt đầu ốm' },
      { term: 'get rid of', meaningVi: 'loại bỏ, làm hết (triệu chứng)' },
      { term: 'take it easy', meaningVi: 'nghỉ ngơi thư giãn, đừng làm quá sức' },
    ],
  },
];

export const TOPICS = ['Daily', 'Work', 'Social', 'Travel', 'Tech', 'Education', 'Environment', 'General'];
