export type Student = {
  id: string;
  name: string;
  grade: string;
  subject: string;
  goal: string;
  status: "active" | "archived";
  strengths: string[];
  gaps: string[];
  notes: string;
  initials: string;
  color: string;
};

export type Material = {
  id: string;
  title: string;
  subject: string;
  grade: string;
  topic: string;
  level: "Cơ bản" | "Trung bình" | "Nâng cao";
  kind: "PDF" | "Ảnh" | "Bài tập" | "Ghi chú";
  description: string;
  source: string;
  fileData?: string;
  createdAt: string;
  pages?: string[];
};

export type Activity = {
  id: string;
  title: string;
  duration: number;
  description: string;
  materialId?: string;
  type: "Khởi động" | "Lý thuyết" | "Luyện tập" | "Kiểm tra";
  sourceEvidenceIds?: string[];
};

export type Session = {
  id: string;
  studentId: string;
  title: string;
  goal: string;
  date: string;
  time: string;
  duration: number;
  meetingUrl: string;
  status: "draft" | "scheduled" | "live" | "ended" | "reviewed";
  activities: Activity[];
  currentActivityId?: string;
  createdAt: string;
  studentIds?: string[];
  groupName?: string;
  tools?: { board: boolean; upload: boolean; check: boolean; chat: boolean };
  startedAt?: string;
  endedAt?: string;
  sharedView?: "document" | "board" | "check";
  sharedBoardOwnerId?: string;
  materialPage?: number;
  dismissedSuggestionIds?: string[];
  completedActivityIds?: string[];
};

export type Submission = {
  id: string;
  studentId: string;
  sessionId: string;
  activityId?: string;
  title: string;
  answer: string;
  fileName?: string;
  fileData?: string;
  status: "new" | "draft" | "reviewed";
  suggestedFeedback?: string;
  finalFeedback?: string;
  score?: string;
  createdAt: string;
};

export type Evidence = {
  id: string;
  studentId: string;
  sessionId: string;
  activityId?: string;
  kind:
    | "Ghi chú"
    | "Bài làm"
    | "Mức hỗ trợ"
    | "Gợi ý giảng dạy"
    | "Trang nháp"
    | "Kiểm tra độc lập"
    | "Chú thích đề";
  title: string;
  detail: string;
  support?: "Độc lập" | "Có gợi ý" | "Được hướng dẫn" | "Chưa rõ";
  submissionId?: string;
  sourceId?: string;
  updatedAt?: string;
  createdAt: string;
};

export type Claim = {
  id: string;
  studentId: string;
  sessionId: string;
  text: string;
  evidenceIds: string[];
  status: "pending" | "approved" | "rejected";
  createdAt: string;
};

export type RoomReaction = {
  id: string;
  sessionId: string;
  studentId: string;
  emoji: string;
  label: string;
  createdAt: string;
};

export type AppData = {
  students: Student[];
  materials: Material[];
  sessions: Session[];
  submissions: Submission[];
  evidence: Evidence[];
  claims: Claim[];
  members: RoomMember[];
  invites: Invite[];
  boards: Board[];
  attempts: BoardAttempt[];
  annotations: Annotation[];
  checks: QuickCheck[];
  responses: CheckResponse[];
  messages: RoomMessage[];
  events: SessionEvent[];
  recordings: Recording[];
  aiRequests: AIRequest[];
  reactions?: RoomReaction[];
  version: number;
};

export type RoomMember = {
  id: string;
  sessionId: string;
  studentId: string;
  state: "invited" | "waiting" | "joined" | "disconnected" | "left";
  canWrite: boolean;
  handRaised: boolean;
  consent: boolean;
};
export type Invite = {
  id: string;
  token: string;
  sessionId: string;
  studentId: string;
  expiresAt: string;
  revoked: boolean;
};
export type Stroke = {
  id: string;
  authorId: string;
  color: string;
  points: { x: number; y: number }[];
  width?: number;
  kind?: "pen" | "line" | "rect" | "circle" | "axes";
};
export type Board = {
  id: string;
  sessionId: string;
  activityId: string;
  ownerId: string;
  shared: boolean;
  strokes: Stroke[];
  text: string;
  notes?: { authorId: string; text: string }[];
  updatedAt: string;
};
export type BoardAttempt = {
  id: string;
  boardId: string;
  studentId: string;
  sessionId: string;
  activityId: string;
  strokes: Stroke[];
  text: string;
  createdAt: string;
};
export type Annotation = {
  id: string;
  sessionId: string;
  activityId: string;
  materialId: string;
  page: number;
  x: number;
  y: number;
  text: string;
  createdAt: string;
};
export type QuickCheck = {
  id: string;
  sessionId: string;
  activityId: string;
  question: string;
  status: "open" | "closed";
  createdAt: string;
};
export type CheckResponse = {
  id: string;
  checkId: string;
  studentId: string;
  answer: string;
  support: Evidence["support"];
  feedback?: string;
  createdAt: string;
};
export type RoomMessage = {
  id: string;
  sessionId: string;
  authorId: string;
  text: string;
  createdAt: string;
};
export type SessionEvent = {
  id: string;
  sessionId: string;
  kind:
    | "activity"
    | "board"
    | "annotation"
    | "submission"
    | "check"
    | "recording"
    | "member";
  label: string;
  createdAt: string;
  activityId?: string;
  board?: { strokes: Stroke[]; text: string };
  materialId?: string;
  page?: number;
  sourceId?: string;
  shared?: boolean;
};
export type Recording = {
  id: string;
  sessionId: string;
  status: "recording" | "processing" | "ready" | "error";
  startedAt: string;
  endedAt?: string;
  readyAt?: string;
  error?: string;
};
export type AIRequest = {
  id: string;
  sessionId: string;
  activityId?: string;
  studentId: string;
  prompt: string;
  text: string;
  status: "ready" | "used" | "ignored" | "reported";
  createdAt: string;
};

const day = (offset: number) => {
  const value = new Date();
  value.setDate(value.getDate() + offset);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
};

const now = new Date().toISOString();

export const baselineSeed: Pick<
  AppData,
  "students" | "materials" | "sessions" | "submissions" | "evidence" | "claims"
> = {
  students: [
    {
      id: "stu-minh",
      name: "Nguyễn Bảo Minh",
      grade: "Lớp 9",
      subject: "Toán",
      goal: "Nắm vững hệ thức Viète và bài toán cực trị",
      status: "active",
      strengths: [
        "Biến đổi biểu thức đối xứng",
        "Chủ động thử nhiều cách giải",
      ],
      gaps: [
        "Điều kiện có nghiệm Δ ≥ 0",
        "Chọn điểm rơi trong bài toán cực trị",
      ],
      notes: "Cho Minh tự nháp 2–3 phút trước khi gợi ý.",
      initials: "BM",
      color: "violet",
    },
    {
      id: "stu-ha",
      name: "Trần Thu Hà",
      grade: "Lớp 8",
      subject: "Toán",
      goal: "Củng cố phân tích đa thức và giải phương trình",
      status: "active",
      strengths: ["Trình bày bài rõ ràng"],
      gaps: ["Phân tích đa thức thành nhân tử"],
      notes: "Ưu tiên bài tập ngắn rồi tăng độ khó.",
      initials: "TH",
      color: "peach",
    },
    {
      id: "stu-huy",
      name: "Lê Gia Huy",
      grade: "Lớp 9",
      subject: "Toán",
      goal: "Ôn luyện đề thi tuyển sinh lớp 10",
      status: "active",
      strengths: ["Hình học phẳng"],
      gaps: ["Bài toán thực tế lập phương trình"],
      notes: "",
      initials: "GH",
      color: "blue",
    },
    {
      id: "stu-anh",
      name: "Phạm Ngọc Anh",
      grade: "Lớp 8",
      subject: "Toán",
      goal: "Tăng độ chính xác khi giải bài nhiều bước",
      status: "active",
      strengths: ["Tiếp thu nhanh ví dụ trực quan"],
      gaps: ["Sai dấu khi biến đổi"],
      notes: "",
      initials: "NA",
      color: "mint",
    },
  ],
  materials: [
    {
      id: "mat-viete",
      title: "Hệ thức Viète và ứng dụng",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Phương trình bậc hai",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Tóm tắt kiến thức và 8 bài tập tăng dần độ khó.",
      source: "Kho học liệu mẫu",
      createdAt: now,
    },
    {
      id: "mat-delta",
      title: "Điều kiện nghiệm và biệt thức Δ",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Điều kiện có nghiệm",
      level: "Cơ bản",
      kind: "Ghi chú",
      description:
        "Phiếu kiểm tra nhanh các điều kiện trước khi áp dụng Viète.",
      source: "Kho học liệu mẫu",
      createdAt: now,
    },
    {
      id: "mat-cuctri",
      title: "Cực trị biểu thức đối xứng",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Cực trị đại số",
      level: "Nâng cao",
      kind: "Bài tập",
      description: "Bài toán tìm giá trị nhỏ nhất với ba mức gợi ý.",
      source: "Kho học liệu mẫu",
      createdAt: now,
    },
    {
      id: "mat-dathuc",
      title: "Phân tích đa thức thành nhân tử",
      subject: "Toán",
      grade: "Lớp 8",
      topic: "Đa thức",
      level: "Trung bình",
      kind: "Bài tập",
      description:
        "Bộ bài tập nhóm hạng tử, đặt nhân tử chung và hằng đẳng thức.",
      source: "Kho học liệu mẫu",
      createdAt: now,
    },
    {
      id: "mat-thucte",
      title: "Bài toán thực tế lập phương trình",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Phương trình",
      level: "Nâng cao",
      kind: "Bài tập",
      description: "Bài toán năng suất và chuyển động có hướng dẫn lập bảng.",
      source: "Kho học liệu mẫu",
      createdAt: now,
    },
    {
      id: "mat-toan9-ctst-pt",
      title: "SGK Toán 9 (Chân Trời Sáng Tạo) - Phương trình & Giải bài toán thực tế",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Phương trình và Hệ phương trình",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Trích xuất từ SGK Toán 9 Chân trời sáng tạo Tập 1: Phương pháp quy về phương trình tích, phương trình chứa ẩn ở mẫu và giải bài toán chuyển động, năng suất bằng cách lập phương trình.",
      source: "SGK Toán 9 CTST Tập 1",
      createdAt: now,
      pages: [
        "CHƯƠNG I: PHƯƠNG TRÌNH VÀ HỆ PHƯƠNG TRÌNH (TOÁN 9 CTST)\nBÀI HỌC: GIẢI BÀI TOÁN BẰNG CÁCH LẬP PHƯƠNG TRÌNH / HỆ PHƯƠNG TRÌNH\n\n1. TÓM TẮT CÁC BƯỚC GIẢI:\n- Bước 1: Lập phương trình / hệ phương trình:\n  + Chọn ẩn số và đặt điều kiện thích hợp cho ẩn (kèm đơn vị).\n  + Biểu diễn các đại lượng chưa biết theo ẩn và các đại lượng đã biết.\n  + Lập phương trình / hệ phương trình biểu thị mối quan hệ giữa các đại lượng.\n- Bước 2: Giải phương trình hoặc hệ phương trình vừa lập.\n- Bước 3: Đối chiếu nghiệm tìm được với điều kiện ban đầu và kết luận bài toán.\n\n2. CÔNG THỨC TRỌNG TÂM CẦN NHỚ:\n- Chuyển động: s = v × t (Quãng đường = Vận tốc × Thời gian).\n- Chuyển động dòng nước: v_xuôi = v_thực + v_dòng; v_ngược = v_thực − v_dòng.\n- Năng suất: Khối lượng công việc = Năng suất (trong 1 đơn vị thời gian) × Thời gian.",
        "PHIẾU BÀI TẬP LUYỆN TẬP TẠI LỚP\n\nBài 1 (Toán chuyển động):\nMột người đi xe máy từ địa điểm A đến địa điểm B với vận tốc dự định là 40 km/h. Sau khi đi được 1 giờ với vận tốc dự định, người đó tăng vận tốc thêm 5 km/h trên quãng đường còn lại nên đã đến B sớm hơn dự định 15 phút. Tính quãng đường AB.\n\nBài 2 (Toán năng suất - làm chung làm riêng):\nHai tổ công nhân cùng làm chung một công việc thì hoàn thành trong 12 giờ. Nếu tổ I làm riêng trong 4 giờ rồi nghỉ, sau đó tổ II làm tiếp trong 10 giờ thì cả hai tổ hoàn thành được 50% khối lượng công việc. Hỏi nếu làm riêng thì mỗi tổ phải mất bao nhiêu thời gian để hoàn thành toàn bộ công việc?\n\nGợi ý tự kiểm tra:\n- Đổi 15 phút = 1/4 giờ.\n- Với bài toán làm chung: Gọi thời gian tổ I làm một mình xong việc là x (giờ, x > 12).",
      ],
    },
    {
      id: "mat-toan9-de-gk1-aimo",
      title: "Đề kiểm tra giữa HKI Toán 9 năm học 2025-2026 (THCS Ái Mộ)",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Đề thi giữa kì I",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Đề thi thực tế bám sát cấu trúc mới: Trắc nghiệm khách quan, rút gọn biểu thức chứa căn bậc hai, hàm số bậc nhất và hệ thức lượng trong tam giác vuông.",
      source: "THCS Ái Mộ - Hà Nội",
      createdAt: now,
      pages: [
        "ĐỀ KIỂM TRA GIỮA HỌC KÌ I - MÔN TOÁN LỚP 9 (NĂM HỌC 2025-2026)\nTrường THCS Ái Mộ · Thời gian làm bài: 90 phút\n\nPHẦN I: TRẮC NGHIỆM KHÁCH QUAN (3,0 điểm)\nCâu 1: Biểu thức √(2x − 6) xác định khi và chỉ khi:\n  A. x ≥ 3        B. x ≤ 3        C. x > 3        D. x < 3\nCâu 2: Giá trị của biểu thức √( (3 − √5)² ) bằng:\n  A. 3 − √5       B. √5 − 3       C. 9 − 5        D. 14\nCâu 3: Cho tam giác ABC vuông tại A có đường cao AH. Hệ thức nào sau đây SAI?\n  A. AB² = BH.BC                  B. AH² = BH.CH\n  C. AB.AC = AH.BC                D. AH² = AB.AC\nCâu 4: Cho tam giác vuông có cạnh đối diện góc nhọn α bằng 4 cm, cạnh kề bằng 3 cm. Khi đó tan α bằng:\n  A. 3/4          B. 4/3          C. 4/5          D. 3/5",
        "PHẦN II: TỰ LUẬN (7,0 điểm)\n\nBài 1 (2,0 điểm): Cho hai biểu thức:\n  A = (√x + 2) / (√x − 1)  và  B = [ √x/(√x + 1) + 1/(√x − 1) ] : (x − 1)/(√x − 1)\n  (với x ≥ 0, x ≠ 1).\n  a) Tính giá trị của biểu thức A khi x = 9.\n  b) Rút gọn biểu thức B.\n  c) Đặt P = A : B. Tìm các giá trị nguyên của x để P nhận giá trị nguyên.\n\nBài 2 (1,5 điểm): Giải các phương trình sau:\n  a) √(4x − 20) + √(x − 5) − 1/3 √(9x − 45) = 4.\n  b) √(x² − 6x + 9) = 5.\n\nBài 3 (3,0 điểm): Cho tam giác ABC vuông tại A (AB < AC), đường cao AH (H ∈ BC).\n  a) Cho HB = 4 cm, HC = 9 cm. Tính độ dài AH, AB, AC và số đo góc B (làm tròn đến độ).\n  b) Kẻ HD ⊥ AB tại D, HE ⊥ AC tại E. Chứng minh: AD.AB = AE.AC = AH².\n  c) Chứng minh: DE³ = BD.CE.BC.\n\nBài 4 (0,5 điểm): Tìm giá trị nhỏ nhất của biểu thức:\n  M = x − 4√x + 2026 (với x ≥ 0).",
      ],
    },
    {
      id: "mat-van9-kntt-nghiluan",
      title: "SGK Ngữ văn 9 (Kết Nối Tri Thức) - Đọc hiểu văn bản nghị luận xã hội",
      subject: "Ngữ văn",
      grade: "Lớp 9",
      topic: "Văn bản nghị luận",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Ngữ liệu đọc hiểu và phiếu rèn luyện kĩ năng phân tích luận đề, luận điểm, lí lẽ, dẫn chứng và viết đoạn văn nghị luận 200 chữ.",
      source: "SGK Ngữ văn 9 KNTT Tập 1",
      createdAt: now,
      pages: [
        "BÀI HỌC: ĐỌC HIỂU VĂN BẢN NGHỊ LUẬN XÃ HỘI (NGỮ VĂN 9)\nChủ đề: Khát vọng cống hiến và tinh thần trách nhiệm của người trẻ\n\nĐỌC ĐOẠN TRÍCH SAU VÀ THỰC HIỆN YÊU CẦU:\n\"Cuộc đời mỗi con người giống như một dòng sông luôn hướng về biển lớn. Có những dòng sông êm đềm chảy qua đồng bằng, nhưng cũng có những dòng sông phải cuộn mình qua ghềnh thác hiểm trở. Giá trị của một con người không được đo bằng độ dài năm tháng họ tồn tại trên mặt đất, mà bằng chiều sâu những cống hiến họ để lại cho đời. Sống cống hiến không đòi hỏi bạn phải làm nên những điều phi thường ngay lập tức; cống hiến bắt đầu từ chính việc bạn nỗ lực mỗi ngày trong học tập, biết sẻ chia với những mảnh đời gian khó quanh mình, và có lòng can đảm bảo vệ lẽ phải...\"\n(Trích 'Thao thức trước bình minh' - NXB Giáo dục Việt Nam)",
        "HỆ THỐNG CÂU HỎI ĐỌC HIỂU (6,0 điểm)\n\n1. (Nhận biết): Xác định phương thức biểu đạt chính và luận đề của đoạn trích trên.\n2. (Thông hiểu): Theo tác giả, giá trị của một con người được đo bằng thước đo nào?\n3. (Thông hiểu): Em hiểu như thế nào về hình ảnh ẩn dụ \"dòng sông phải cuộn mình qua ghềnh thác hiểm trở\"?\n4. (Vận dụng): Phân tích tác dụng của biện pháp tu từ so sánh được sử dụng trong câu mở đầu đoạn trích.\n5. (Vận dụng cao): Em có đồng tình với quan điểm: \"Sống cống hiến bắt đầu từ chính việc nỗ lực mỗi ngày trong học tập\"? Vì sao? Trình bày ngắn gọn từ 3 đến 5 câu.",
        "LUYỆN VIẾT ĐOẠN VĂN NGHỊ LUẬN (4,0 điểm)\n\nĐề bài: Từ ngữ liệu đọc hiểu trên, em hãy viết một đoạn văn (khoảng 200 chữ) trình bày suy nghĩ về ý nghĩa của lối sống có trách nhiệm đối với học sinh lớp 9 trước ngưỡng cửa tương lai.\n\nTiêu chí đánh giá đoạn văn (Rubrics):\n- Hình thức (0,5 đ): Đảm bảo đúng dung lượng (15-20 dòng), không xuống dòng giữa chừng, diễn đạt mạch lạc, không sai chính tả.\n- Luận điểm (1,0 đ): Nêu rõ khái niệm và biểu hiện của lối sống có trách nhiệm ở lứa tuổi học sinh.\n- Lí lẽ & Dẫn chứng (1,5 đ): Nêu được dẫn chứng thực tế thuyết phục (học tập, gia đình, xã hội); lí giải vì sao trách nhiệm tạo nên bản lĩnh.\n- Bài học nhận thức & hành động (1,0 đ): Rút ra liên hệ thiết thực cho bản thân trong kì thi chuyển cấp.",
      ],
    },
    {
      id: "mat-van9-de-ck1-donghoa",
      title: "Đề & Bản đặc tả kiểm tra cuối HKI Ngữ văn 9 năm 2025-2026 (THCS Đông Hòa)",
      subject: "Ngữ văn",
      grade: "Lớp 9",
      topic: "Kiểm tra cuối học kì I",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Đề kiểm tra cấu trúc mới: Đọc hiểu văn bản văn học ngoài SGK và Viết đoạn văn / bài văn nghị luận theo chuẩn chương trình GDPT 2018.",
      source: "THCS Đông Hòa - TP.HCM",
      createdAt: now,
      pages: [
        "ĐỀ KIỂM TRA CUỐI HỌC KÌ I - MÔN NGỮ VĂN LỚP 9 (NĂM HỌC 2025-2026)\nTrường THCS Đông Hòa · Thời gian làm bài: 90 phút\n\nI. ĐỌC HIỂU (6,0 điểm): Đọc truyện ngắn về tình mẫu tử và trả lời 8 câu hỏi trắc nghiệm cùng tự luận ngắn.\n1. Nhận biết ngôi kể và nhân vật chính.\n2. Phân tích chi tiết tiêu biểu thể hiện sự hi sinh thầm lặng của người mẹ.\n3. Chỉ ra thành phần biệt lập trong câu văn và nêu tác dụng.\n4. Thông điệp sâu sắc nhất mà em rút ra được từ tác phẩm.\n\nII. VIẾT (4,0 điểm):\nViết bài văn nghị luận phân tích nét đặc sắc về chủ đề và nghệ thuật xây dựng nhân vật người mẹ trong tác phẩm ở phần Đọc hiểu.",
      ],
    },
    {
      id: "mat-eng9-gs-unit1",
      title: "Tiếng Anh 9 Global Success - Unit 1: Local Community (Vocabulary & Grammar)",
      subject: "Tiếng Anh",
      grade: "Lớp 9",
      topic: "Local Community & Phrasal Verbs",
      level: "Cơ bản",
      kind: "Bài tập",
      description: "Tài liệu học tập chuẩn bộ sách Tiếng Anh 9 Global Success: Từ vựng làng nghề thủ công, cấu trúc Question Words + To-Infinitive và cụm động từ thường gặp.",
      source: "SGK Tiếng Anh 9 Global Success",
      createdAt: now,
      pages: [
        "UNIT 1: LOCAL COMMUNITY · GRADE 9 GLOBAL SUCCESS\nLANGUAGE FOCUS: VOCABULARY & GRAMMAR\n\n1. KEY VOCABULARY:\n- artisan (n): nghệ nhân, thợ thủ công lành nghề\n- craft village (n): làng nghề thủ công truyền thống\n- pottery (n): đồ gốm sứ (e.g. Bat Trang pottery)\n- lacquerware (n): đồ sơn mài\n- preserve (v) / preservation (n): bảo tồn, gìn giữ di sản\n- community helper (n): người hỗ trợ cộng đồng\n\n2. GRAMMAR 1: QUESTION WORDS + TO-INFINITIVE\n- She didn't know WHERE TO GO for help.\n- Can you tell me HOW TO MAKE a conical hat?\n*(Note: 'why' is NOT used before a to-infinitive).\n\n3. GRAMMAR 2: PHRASAL VERBS\n- pass down: truyền lại từ thế hệ này sang thế hệ khác\n- look around: nhìn quanh, tham quan\n- find out: tìm hiểu thông tin\n- cut down on: cắt giảm\n- get on with: hòa thuận với ai",
        "PRACTICE EXERCISES\n\nTask 1: Rewrite each sentence using a question word with a to-infinitive:\n1. I don't know who I should consult about this career choice.\n   → I don't know __________________________________________________.\n2. They couldn't decide where they should visit during their field trip.\n   → They couldn't decide ___________________________________________.\n3. Could you explain how we can preserve traditional pottery techniques?\n   → Could you explain ____________________________________________?\n\nTask 2: Complete the sentences with suitable phrasal verbs:\n(pass down, look around, find out, get on with)\n1. The skills of making lacquerware have been ____________ from generation to generation.\n2. We decided to ____________ the historic craft village before buying souvenirs.\n3. She wants to ____________ more information about local artisan workshops.\n4. I ____________ all my neighbors because we always support each other.",
      ],
    },
    {
      id: "mat-khtn9-sgk-quang",
      title: "SGK KHTN 9 - Hiện tượng khúc xạ ánh sáng & Phản xạ toàn phần (Vật lí)",
      subject: "KHTN",
      grade: "Lớp 9",
      topic: "Vật lí - Ánh sáng & Quang học",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Trích xuất từ SGK KHTN 9 và Tài liệu bồi dưỡng GV KHTN: Định luật khúc xạ ánh sáng, chiết suất, góc khúc xạ và điều kiện xảy ra phản xạ toàn phần.",
      source: "SGK KHTN 9 & Tài liệu Bồi dưỡng GV",
      createdAt: now,
      pages: [
        "KHOA HỌC TỰ NHIÊN LỚP 9 · CHỦ ĐỀ: NĂNG LƯỢNG ÁNH SÁNG\nBÀI HỌC: HIỆN TƯỢNG KHÚC XẠ ÁNH SÁNG VÀ PHẢN XẠ TOÀN PHẦN\n\n1. HIỆN TƯỢNG KHÚC XẠ ÁNH SÁNG:\n- Khái niệm: Khúc xạ ánh sáng là hiện tượng tia sáng bị gãy khúc tại mặt phân cách giữa hai môi trường trong suốt khác nhau.\n- Định luật khúc xạ ánh sáng:\n  + Tia khúc xạ nằm trong mặt phẳng tới và ở phía bên kia pháp tuyến so với tia tới.\n  + Tỉ số giữa sin góc tới (sin i) và sin góc khúc xạ (sin r) là hằng số: sin i / sin r = n₂ / n₁.\n\n2. HIỆN TƯỢNG PHẢN XẠ TOÀN PHẦN:\n- Khái niệm: Là hiện tượng toàn bộ tia sáng tới bị phản xạ ngược trở lại môi trường ban đầu.\n- Điều kiện xảy ra phản xạ toàn phần:\n  1. Ánh sáng truyền từ môi trường chiết quang hơn sang môi trường kém chiết quang hơn (n₁ > n₂).\n  2. Góc tới i ≥ i_gh (với sin i_gh = n₂ / n₁).",
        "CÂU HỎI TRẮC NGHIỆM VÀ BÀI TẬP VẬN DỤNG\n\nCâu 1: Một tia sáng truyền từ không khí (n₁ = 1) vào nước (n₂ = 4/3) dưới góc tới i = 45°.\n  a) Tính góc khúc xạ r của tia sáng trong nước.\n  b) Nhận xét về độ lớn của góc khúc xạ so với góc tới khi ánh sáng truyền từ không khí vào nước.\n\nCâu 2: Chiếu một chùm tia sáng hẹp từ thủy tinh (chiết suất n = 1,5) ra ngoài không khí (n = 1).\n  a) Tính góc tới giới hạn phản xạ toàn phần i_gh.\n  b) Nếu chiếu tia sáng với góc tới i = 30°, có xảy ra phản xạ toàn phần không?\n  c) Nếu chiếu tia sáng với góc tới i = 50°, mô tả đường truyền của tia sáng.\n\nCâu 3 (Ứng dụng thực tế):\nGiải thích nguyên lí truyền tín hiệu trong cáp quang internet dựa trên hiện tượng phản xạ toàn phần.",
      ],
    },
    {
      id: "mat-lsdl9-de-gk2-quangphuc",
      title: "Đề kiểm tra giữa HKII Lịch sử và Địa lí 9 (THCS Quang Phục)",
      subject: "Lịch sử và Địa lí",
      grade: "Lớp 9",
      topic: "Lịch sử VN 1918-1945 & Địa lí kinh tế",
      level: "Trung bình",
      kind: "Bài tập",
      description: "Đề kiểm tra tích hợp liên môn Lịch sử và Địa lí 9 bám sát chương trình Giáo dục phổ thông 2018 của Trường THCS Quang Phục.",
      source: "THCS Quang Phục - Hải Phòng",
      createdAt: now,
      pages: [
        "ĐỀ KIỂM TRA GIỮA HỌC KÌ II · MÔN LỊCH SỬ VÀ ĐỊA LÍ LỚP 9\nTrường THCS Quang Phục · Thời gian làm bài: 60 phút\n\nPHẦN 1: PHÂN MÔN LỊCH SỬ (5,0 ĐIỂM)\nCâu 1 (3,0 điểm):\nTrình bày hoạt động yêu nước của Nguyễn Ái Quốc từ năm 1919 đến năm 1925. Nêu ý nghĩa của những hoạt động đó đối với việc chuẩn bị về tư tưởng, chính trị và tổ chức cho sự thành lập Đảng Cộng sản Việt Nam?\n\nCâu 2 (2,0 điểm):\nĐảng Cộng sản Việt Nam ra đời vào ngày 03/02/1930 có ý nghĩa lịch sử như thế nào đối với phong traqf cách mạng Việt Nam thế kỉ XX?",
        "PHẦN 2: PHÂN MÔN ĐỊA LÍ (5,0 ĐIỂM)\nCâu 3 (3,0 điểm):\nDựa vào kiến thức địa lí đã học về Vùng Đông Nam Bộ:\n  a) Phân tích những thuận lợi và khó khăn về vị trí địa lí và điều kiện tự nhiên đối với sự phát triển kinh tế của vùng.\n  b) Vì sao Đông Nam Bộ lại là vùng thu hút vốn đầu tư trực tiếp nước ngoài (FDI) lớn nhất cả nước?\n\nCâu 4 (2,0 điểm - Vận dụng liên môn):\nDựa vào kiến thức Lịch sử và Địa lí, hãy giải thích tại sao TP. Hồ Chí Minh luôn giữ vai trò là trung tâm kinh tế, văn hóa và là đầu mối giao thông huyết mạch của khu vực phía Nam suốt chiều dài phát triển của đất nước?",
      ],
    },
  ],
  sessions: [
    {
      id: "ses-minh-next",
      studentId: "stu-minh",
      title: "Hệ thức Viète và cực trị đại số",
      goal: "Kiểm tra điều kiện nghiệm trước khi giải bài cực trị",
      date: day(0),
      time: "19:30",
      duration: 90,
      meetingUrl: "",
      status: "scheduled",
      createdAt: now,
      activities: [
        {
          id: "act-1",
          title: "Khởi động: kiểm tra điều kiện nghiệm",
          duration: 15,
          description: "Hai câu ngắn để Minh tự xác định Δ ≥ 0.",
          materialId: "mat-delta",
          type: "Khởi động",
        },
        {
          id: "act-2",
          title: "Ôn hệ thức Viète",
          duration: 20,
          description: "Biểu diễn tổng và tích nghiệm.",
          materialId: "mat-viete",
          type: "Lý thuyết",
        },
        {
          id: "act-3",
          title: "Luyện bài cực trị có hướng dẫn",
          duration: 40,
          description: "Giải hai bài có mức hỗ trợ tăng dần.",
          materialId: "mat-cuctri",
          type: "Luyện tập",
        },
        {
          id: "act-4",
          title: "Kiểm tra độc lập",
          duration: 15,
          description: "Một câu mới không dùng gợi ý.",
          type: "Kiểm tra",
        },
      ],
    },
    {
      id: "ses-ha-next",
      studentId: "stu-ha",
      title: "Phân tích đa thức thành nhân tử",
      goal: "Nhận biết cách nhóm hạng tử phù hợp",
      date: day(1),
      time: "18:00",
      duration: 60,
      meetingUrl: "",
      status: "scheduled",
      createdAt: now,
      activities: [
        {
          id: "act-ha-1",
          title: "Luyện phân tích đa thức",
          duration: 60,
          description: "Đi từ ví dụ mẫu đến bài tự làm.",
          materialId: "mat-dathuc",
          type: "Luyện tập",
        },
      ],
    },
    {
      id: "ses-minh-prev",
      studentId: "stu-minh",
      title: "Phương trình bậc hai",
      goal: "Vận dụng công thức nghiệm và Viète",
      date: day(-3),
      time: "19:30",
      duration: 90,
      meetingUrl: "",
      status: "ended",
      createdAt: now,
      activities: [
        {
          id: "act-prev-1",
          title: "Giải bài và chữa lỗi",
          duration: 90,
          description: "Chữa bài theo bước.",
          materialId: "mat-viete",
          type: "Luyện tập",
        },
      ],
    },
  ],
  submissions: [
    {
      id: "sub-minh-1",
      studentId: "stu-minh",
      sessionId: "ses-minh-prev",
      activityId: "act-prev-1",
      title: "Bài tìm tham số m",
      answer:
        "Em biến đổi theo S = x₁ + x₂, P = x₁x₂ nhưng chưa kiểm tra điều kiện Δ ≥ 0.",
      status: "new",
      createdAt: now,
    },
    {
      id: "sub-ha-1",
      studentId: "stu-ha",
      sessionId: "ses-ha-next",
      activityId: "act-ha-1",
      title: "Bài phân tích đa thức",
      answer: "x² + 5x + 6 = (x + 2)(x + 3)",
      status: "new",
      createdAt: now,
    },
  ],
  evidence: [
    {
      id: "ev-prev-1",
      studentId: "stu-minh",
      sessionId: "ses-minh-prev",
      activityId: "act-prev-1",
      kind: "Ghi chú",
      title: "Quan sát khi chữa bài",
      detail:
        "Minh dùng Viète đúng nhưng bỏ qua điều kiện có nghiệm ở bước đầu.",
      support: "Có gợi ý",
      createdAt: now,
    },
  ],
  claims: [
    {
      id: "claim-prev-1",
      studentId: "stu-minh",
      sessionId: "ses-minh-prev",
      text: "Minh vận dụng được hệ thức Viète nhưng cần kiểm tra điều kiện có nghiệm trước khi kết luận.",
      evidenceIds: ["ev-prev-1"],
      status: "pending",
      createdAt: now,
    },
  ],
};

export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const formatDate = (value: string) => {
  if (!value) return "Chưa đặt lịch";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
};

export const formatTime = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

export const pickMaterials = (
  student: Student,
  materials: Material[],
  claims: Claim[] = [],
) => {
  const approved = claims.filter(
    (c) => c.studentId === student.id && c.status === "approved",
  );
  const manual = [...student.gaps, ...student.strengths, student.goal];
  const matches = (text: string, topic: string, title: string) => {
    const lower = text.toLowerCase();
    return (
      (!!topic && lower.includes(topic)) ||
      lower.split(/\s+/).some((word) => word.length > 4 && title.includes(word))
    );
  };
  return materials
    .filter((material) => material.subject === student.subject)
    .map((material) => {
      const topic = material.topic.toLowerCase();
      const title = material.title.toLowerCase();
      const sources = approved.filter((c) => matches(c.text, topic, title));
      const manualText = manual.join(" ").toLowerCase();
      const claimText = approved
        .map((c) => c.text)
        .join(" ")
        .toLowerCase();
      const score =
        (material.grade === student.grade ? 3 : 0) +
        (topic && manualText.includes(topic) ? 4 : 0) +
        (manual.some((text) => matches(text, "", title)) ? 2 : 0) +
        (topic && claimText.includes(topic) ? 4 : 0) +
        (approved.some((c) => matches(c.text, "", title)) ? 2 : 0);
      return { material, score, sources };
    })
    .sort((a, b) => b.score - a.score);
};

export const sessionStudentIds = (session: Session) =>
  session.studentIds?.length ? session.studentIds : [session.studentId];
export const defaultTools = {
  board: true,
  upload: true,
  check: true,
  chat: true,
};
export const boardKey = (
  sessionId: string,
  activityId: string,
  ownerId: string,
) => `${sessionId}:${activityId}:${ownerId}`;

// G0 contract aliases coexist with the legacy local demo model until migration.
export type { StudentRoomViewModel as OnlineStudentRoomViewModel, TeacherWorkspaceViewModel as OnlineTeacherWorkspaceViewModel } from "../../contracts/ui";
