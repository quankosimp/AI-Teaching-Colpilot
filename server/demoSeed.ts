import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "./context.js";
import { storage } from "./routes/materials.js";

function buildFallbackPdfBuffer(title: string, lines: string[]): Buffer {
  const safeText = (str: string) =>
    str
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .replace(/[()\\]/g, "");

  const contentLines = [
    "BT",
    "/F1 16 Tf",
    "50 760 Td",
    `(${safeText(title).slice(0, 75)}) Tj`,
    "/F1 11 Tf",
    ...lines.flatMap((line) => [
      "0 -24 Td",
      `(${safeText(line).slice(0, 90)}) Tj`,
    ]),
    "ET",
  ].join("\n");

  const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const obj3 =
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n";
  const obj4 = `4 0 obj\n<< /Length ${Buffer.byteLength(contentLines, "ascii")} >>\nstream\n${contentLines}\nendstream\nendobj\n`;
  const obj5 =
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

  const header = "%PDF-1.4\n";
  const body = obj1 + obj2 + obj3 + obj4 + obj5;
  const trailer = `xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000400 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${Buffer.byteLength(header + body, "ascii")}\n%%EOF\n`;

  return Buffer.from(header + body + trailer, "ascii");
}

// Stable fixture IDs keep demo writes separate from user records with identical labels.
function demoId(teacherId: string, kind: string, key: string) {
  const hex = createHash("sha256").update(JSON.stringify(["copilot-demo", teacherId, kind, key])).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

export async function seedDemoMaterials(teacherId: string) {
  const { client, bucket } = storage();
  if (!(await client.bucketExists(bucket))) {
    await client.makeBucket(bucket);
  }

  // 2. Seed rich Grade 9 Materials with real PDF files in MinIO + MaterialVersion
  const repoRoot = process.cwd();
  const seedMaterials = [
    {
      title: "Đề kiểm tra giữa HKI Toán 9 năm học 2025-2026 (THCS Ái Mộ)",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Đề thi giữa kì I · Căn thức & Hệ phương trình",
      level: "TrungBinh" as const,
      kind: "PDF" as const,
      description:
        "Đề thi thực tế bám sát cấu trúc mới GDPT 2018: Trắc nghiệm khách quan, rút gọn biểu thức chứa căn bậc hai, giải bài toán bằng cách lập hệ phương trình và hệ thức lượng trong tam giác vuông.",
      source: "THCS Ái Mộ - Hà Nội",
      localPath: "tai_lieu_lop_9/Toan/De_giua_HK1_Toan_9_THCS_Ai_Mo_2025_2026.pdf",
      pages: [
        "Trang 1: Phần I. Trắc nghiệm khách quan (3,0 điểm) — Điều kiện xác định của căn thức và nghiệm hệ phương trình bậc nhất hai ẩn.",
        "Trang 2: Phần II. Tự luận — Bài 1: Rút gọn biểu thức P = (√x / (√x - 2) + 4 / (x - 2√x)) · (√x - 2).",
        "Trang 3: Bài 2: Giải bài toán bằng cách lập phương trình/hệ phương trình (bài toán năng suất và chuyển động).",
        "Trang 4: Bài 3: Hình học tam giác vuông & Đường tròn — Chứng minh 4 điểm cùng thuộc một đường tròn.",
      ],
    },
    {
      title: "Đề cương ôn tập giữa HKII Toán 9 — Hàm số y = ax² & Hệ thức Vi-ét (THCS Phú Thị)",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Hàm số bậc hai & Hệ thức Vi-ét",
      level: "NangCao" as const,
      kind: "PDF" as const,
      description:
        "Chuyên đề trọng tâm ôn thi vào lớp 10: Khảo sát sự tương giao giữa Parabol (P) và đường thẳng (d), tìm điều kiện tham số m để phương trình có 2 nghiệm phân biệt thỏa mãn biểu thức đối xứng.",
      source: "THCS Phú Thị - Gia Lâm",
      localPath: "tai_lieu_lop_9/Toan/De_cuong_giua_HK2_Toan_9_THCS_Phu_Thi_2024_2025.pdf",
      pages: [
        "Trang 1: Tóm tắt lý thuyết Hàm số y = ax² (a ≠ 0) và công thức nghiệm thu gọn Δ' của phương trình bậc hai.",
        "Trang 2: Dạng 1 — Tìm điều kiện của m để phương trình ax² + bx + c = 0 có hai nghiệm phân biệt cùng dấu, trái dấu.",
        "Trang 3: Dạng 2 — Biến đổi biểu thức đối xứng x₁² + x₂² = (x₁ + x₂)² - 2x₁x₂ và ứng dụng Hệ thức Vi-ét.",
        "Trang 4: Bài tập tự luyện trích từ đề thi tuyển sinh vào lớp 10 THPT tại Hà Nội & TP.HCM.",
      ],
    },
    {
      title: "Chuyên đề Toán 9 Tập 2 — Góc với Đường tròn & Tứ giác nội tiếp",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Hình học Đường tròn & Tứ giác nội tiếp",
      level: "NangCao" as const,
      kind: "PDF" as const,
      description:
        "Tài liệu chuyên sâu Hình học 9 học kỳ II: Góc ở tâm, góc nội tiếp, góc tạo bởi tia tiếp tuyến và dây cung, 4 dấu hiệu nhận biết tứ giác nội tiếp và bài toán chứng minh đẳng thức hình học.",
      source: "Tài liệu Chuyên đề Toán 9 Tập 2",
      localPath: "tai_lieu_lop_9/Toan/O2_Tai_lieu_Toan_9_Tap_2.pdf",
      pages: [
        "Trang 1: Hệ thống định lý góc nội tiếp, góc tạo bởi tiếp tuyến và dây cung trong đường tròn (O; R).",
        "Trang 2: 4 phương pháp chứng minh tứ giác nội tiếp đường tròn và cách trình bày chuẩn chấm thi.",
        "Trang 3: Bài toán mẫu: Cho đường tròn (O) và điểm M nằm ngoài đường tròn, kẻ hai tiếp tuyến MA, MB và cát tuyến MCD.",
      ],
    },
    {
      title: "Đề cương ôn tập Toán 9 — Căn bậc hai & Hệ phương trình (THCS Việt Hưng)",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Căn bậc hai & Hệ phương trình",
      level: "CoBan" as const,
      kind: "PDF" as const,
      description:
        "Hệ thống bài tập cơ bản và trung bình rèn kỹ năng tìm điều kiện xác định, trục căn thức ở mẫu, giải hệ phương trình bằng phương pháp thế và cộng đại số.",
      source: "THCS Việt Hưng - Long Biên",
      localPath: "tai_lieu_lop_9/Toan/THCS_Viet_Hung_de-cuong-gki-toan-9-ban-sua.pdf",
      pages: [
        "Trang 1: Ôn tập các phép biến đổi căn thức bậc hai: Đưa thừa số ra ngoài dấu căn, khử mẫu của biểu thức lấy căn.",
        "Trang 2: Phiếu bài tập rút gọn tổng hợp và tính giá trị biểu thức khi biết giá trị của x.",
      ],
    },
    {
      title: "Đề thi & Hướng dẫn chấm cuối HKII Toán 9 (Sở GD&ĐT Bình Dương)",
      subject: "Toán",
      grade: "Lớp 9",
      topic: "Đề thi tổng hợp ôn vào 10",
      level: "NangCao" as const,
      kind: "PDF" as const,
      description:
        "Đề thi chính thức kèm biểu điểm chi tiết từng bước (0,25đ) giúp học sinh rèn kỹ năng trình bày không bị trừ điểm các bước điều kiện xác định và kết luận.",
      source: "Sở GD&ĐT Bình Dương",
      localPath: "tai_lieu_lop_9/Toan/De_cuoi_HK2_Toan_9_SGD_Binh_Duong_2024_2025.pdf",
      pages: [
        "Trang 1: Đề thi chính thức môn Toán lớp 9 học kỳ II (Thời gian làm bài: 90 phút).",
        "Trang 2: Đáp án và thang điểm chấm chi tiết cho từng ý Đại số và Hình học.",
      ],
    },
    {
      title: "Kế hoạch bài dạy & Đọc hiểu Ngữ văn 9 (Kết Nối Tri Thức) — Nghị luận xã hội",
      subject: "Ngữ văn",
      grade: "Lớp 9",
      topic: "Đọc hiểu & Viết đoạn văn nghị luận 200 chữ",
      level: "TrungBinh" as const,
      kind: "PDF" as const,
      description:
        "Ngữ liệu đọc hiểu ngoài sách giáo khoa, ma trận đặc tả đề kiểm tra và dàn ý chuẩn cho bài viết đoạn văn nghị luận xã hội và phân tích tác phẩm văn học lớp 9.",
      source: "SGK Ngữ văn 9 KNTT & THCS Đông Thạnh",
      localPath: "tai_lieu_lop_9/Ngu_van/THCS_Dong_Thanh_ngu-van-9-ma-tran-dac-ta-de-kiem-tra-cuoi-ki-ii.pdf",
      pages: [
        "Trang 1: Ma trận và bản đặc tả kỹ năng Đọc hiểu văn bản nghị luận & văn bản thông tin Lớp 9.",
        "Trang 2: Cấu trúc đoạn văn nghị luận xã hội 200 chữ: Mở đoạn, Thân đoạn (Giải thích - Phân tích - Dẫn chứng - Phản đề), Kết đoạn.",
      ],
    },
    {
      title: "Đề cương Tiếng Anh 9 Global Success — Unit 1–3 & Phrasal Verbs (THCS Việt Hưng)",
      subject: "Tiếng Anh",
      grade: "Lớp 9",
      topic: "Local Community, City Life & Phrasal Verbs",
      level: "TrungBinh" as const,
      kind: "PDF" as const,
      description:
        "Tổng hợp từ vựng, ngữ pháp trọng tâm Tiếng Anh 9 Global Success (Question words before to-infinitives, Double comparatives, Phrasal verbs) kèm 100 câu bài tập vận dụng.",
      source: "THCS Việt Hưng - Global Success 9",
      localPath: "tai_lieu_lop_9/Tieng_Anh/THCS_Viet_Hung_anh-9-on-ktra-giua-ky-1-24-25.pdf",
      pages: [
        "Trang 1: Vocabulary & Grammar Review: Unit 1 (Local Community), Unit 2 (City Life), Unit 3 (Healthy Living for Teens).",
        "Trang 2: Practice Test — Phonetics, Multiple Choice, Reading Comprehension & Sentence Transformation.",
      ],
    },
    {
      title: "Chuyên đề & Đặc tả KHTN 9 — Khúc xạ ánh sáng, Thấu kính & Điện từ",
      subject: "KHTN",
      grade: "Lớp 9",
      topic: "Vật lí Quang học & Điện từ học",
      level: "TrungBinh" as const,
      kind: "PDF" as const,
      description:
        "Tài liệu ôn tập Khoa học tự nhiên 9 (phân môn Vật lí & Hóa học): Hiện tượng khúc xạ ánh sáng, phản xạ toàn phần, cách dựng ảnh tạo bởi thấu kính hội tụ/phân kì và định luật Ôm.",
      source: "THCS Đông Thạnh - KHTN 9",
      localPath: "tai_lieu_lop_9/KHTN/THCS_Dong_Thanh_khtn9-ma-tran-dac-ta-ktck225-26.pdf",
      pages: [
        "Trang 1: Công thức định luật khúc xạ ánh sáng (n₁·sin i = n₂·sin r) và bài toán tính tiêu cự thấu kính.",
        "Trang 2: Bài tập vận dụng công suất điện P = U·I = I²·R và bảo toàn năng lượng.",
      ],
    },
  ];

  const materialMap = new Map<string, { id: string; title: string }>();
  for (const mat of seedMaterials) {
    const id = demoId(teacherId, "material", mat.title);
    const material = await db.material.upsert({
      where: { id },
      update: {},
      create: {
        id, teacherId, title: mat.title, subject: mat.subject, grade: mat.grade,
        topic: mat.topic, level: mat.level, kind: mat.kind,
        description: mat.description, source: mat.source, currentVersion: 1,
      },
    });

    // Ensure MaterialVersion v1 exists and has a valid PDF in MinIO
    const existingVer = await db.materialVersion.findUnique({
      where: {
        materialId_version: { materialId: material.id, version: 1 },
      },
    });
    if (!existingVer || existingVer.uploadStatus !== "ready" || !existingVer.storageKey) {
      const absPath = path.join(repoRoot, mat.localPath);
      const pdfBytes =
        fs.existsSync(absPath) && fs.statSync(absPath).size <= 8 * 1024 * 1024
          ? fs.readFileSync(absPath)
          : buildFallbackPdfBuffer(mat.title, mat.pages);
      const storageKey = `${teacherId}/seed-${material.id}-v1.pdf`;
      const sha256 = createHash("sha256").update(pdfBytes).digest("hex");

      await client.putObject(bucket, storageKey, pdfBytes, pdfBytes.length, {
        "Content-Type": "application/pdf",
      });

      if (!existingVer) {
        await db.materialVersion.create({
          data: {
            materialId: material.id,
            version: 1,
            storageKey,
            mimeType: "application/pdf",
            sizeBytes: pdfBytes.length,
            sha256,
            pages: mat.pages,
            uploadStatus: "ready",
          },
        });
      } else {
        await db.materialVersion.update({
          where: { id: existingVer.id },
          data: {
            storageKey,
            mimeType: "application/pdf",
            sizeBytes: pdfBytes.length,
            sha256,
            pages: mat.pages,
            uploadStatus: "ready",
          },
        });
      }
    }
    materialMap.set(mat.title, material);
  }

  return materialMap;
}

export async function seedRichTeacherWorkspace(teacherId: string, isPrimaryDemo = true) {
  const demoStudents = isPrimaryDemo
    ? [
        {
          name: "Nguyễn Bảo Minh",
          grade: "Lớp 9",
          subject: "Toán",
          goal: "Đạt 8.5+ môn Toán kỳ thi tuyển sinh vào lớp 10 THPT công lập (chuyên đề Hàm số & Hình học đường tròn)",
          status: "active" as const,
          strengths: [
            "Biến đổi hệ thức Vi-ét chính xác, không nhầm dấu",
            "Trình bày lời giải phương trình quy về bậc hai rõ ràng",
            "Tự giác hoàn thành phiếu bài tập trước giờ học",
          ],
          gaps: [
            "Hay quên đối chiếu điều kiện Δ ≥ 0 sau khi tìm tham số m",
            "Còn lúng túng khi chứng minh 4 điểm cùng thuộc một đường tròn",
          ],
          notes:
            "Tư duy đại số nhạy bén nhưng cần rèn thói quen kiểm tra lại điều kiện xác định ở bước kết luận cuối bài.",
          initials: "BM",
          color: "violet",
          aiConsent: true,
        },
        {
          name: "Trần Hà My",
          grade: "Lớp 9",
          subject: "Toán",
          goal: "Nắm chắc 8.0 điểm phần Đại số (Rút gọn căn thức & Giải bài toán bằng cách lập hệ phương trình)",
          status: "active" as const,
          strengths: [
            "Rút gọn biểu thức chứa căn bậc hai cẩn thận",
            "Biến đổi tương đương hệ phương trình bậc nhất hai ẩn tốt",
          ],
          gaps: [
            "Đặt điều kiện ẩn phụ trong bài toán năng suất - chuyển động chưa chặt chẽ",
            "Vẽ hình câu c Hình học đường tròn còn chậm",
          ],
          notes:
            "Em ghi chép rất sạch sẽ, phù hợp với phương pháp gợi mở từng bước qua câu hỏi ngắn.",
          initials: "HM",
          color: "blue",
          aiConsent: true,
        },
        {
          name: "Lê Quốc Khánh",
          grade: "Lớp 9",
          subject: "Toán",
          goal: "Chinh phục câu điểm 9–10 Hình học đường tròn và Bất đẳng thức kỳ thi vào 10",
          status: "active" as const,
          strengths: [
            "Nhận diện góc nội tiếp và tiếp tuyến rất nhạy",
            "Tư duy biến đổi đại số nâng cao tốt",
            "Phản xạ nhanh với câu hỏi kiểm tra độc lập đầu giờ",
          ],
          gaps: [
            "Đôi khi làm tắt bước lập luận trung gian trong bài hình học làm mất điểm trình bày",
          ],
          notes:
            "Có tố chất thi chuyên Toán, cần rèn kỹ năng trình bày chặt chẽ không bỏ bước.",
          initials: "QK",
          color: "green",
          aiConsent: true,
        },
        {
          name: "Phạm Ngọc Ánh",
          grade: "Lớp 9",
          subject: "Tiếng Anh",
          goal: "Đạt 8.5+ Tiếng Anh thi vào 10 (Reading Comprehension & Phrasal Verbs)",
          status: "active" as const,
          strengths: [
            "Vốn từ vựng chủ đề Local Community & Environment phong phú",
            "Nắm vững cấu trúc câu điều kiện và mệnh đề quan hệ",
          ],
          gaps: [
            "Hay nhầm các cụm động từ (Phrasal verbs) đi với giới từ up/out",
          ],
          notes:
            "Học sinh tích cực phát biểu, thích làm bài kiểm tra nhanh đầu giờ.",
          initials: "NA",
          color: "amber",
          aiConsent: true,
        },
        {
          name: "Đặng Minh Quân",
          grade: "Lớp 9",
          subject: "KHTN",
          goal: "Nắm vững chuyên đề Quang học (Khúc xạ ánh sáng, Thấu kính) và Điện học KHTN 9",
          status: "active" as const,
          strengths: [
            "Vận dụng công thức định luật khúc xạ và tiêu cự thấu kính hội tụ tốt",
            "Vẽ đường truyền của ba tia sáng đặc biệt chính xác",
          ],
          gaps: [
            "Đổi đơn vị điện trở và công suất định mức đôi khi còn nhầm lẫn",
          ],
          notes:
            "Thích học qua hình vẽ trực quan và mô phỏng đường truyền tia sáng.",
          initials: "MQ",
          color: "rose",
          aiConsent: true,
        },
        {
          name: "Vũ Gia Hân",
          grade: "Lớp 9",
          subject: "Ngữ văn",
          goal: "Hoàn thành khóa luyện viết đoạn văn nghị luận xã hội 200 chữ (Đã hoàn thành mục tiêu học kỳ I)",
          status: "archived" as const,
          strengths: [
            "Xây dựng hệ thống luận điểm rõ ràng",
            "Dẫn chứng thực tế thuyết phục, giàu cảm xúc",
          ],
          gaps: [],
          notes:
            "Đã hoàn thành khóa học ngắn hạn HKI, lưu trữ hồ sơ để bảo toàn lịch sử nhận định.",
          initials: "GH",
          color: "violet",
          aiConsent: false,
        },
      ]
    : [
        {
          name: "Trần Thu Hà",
          grade: "Lớp 9",
          subject: "Toán",
          goal: "Ôn tập toàn diện Đại số 9 và luyện đề thi tuyển sinh vào lớp 10",
          status: "active" as const,
          strengths: ["Giải hệ phương trình bậc nhất hai ẩn thành thạo"],
          gaps: ["Cần rèn thêm bài toán thực tế lập phương trình"],
          notes: "Chăm chỉ, luôn vào phòng học đúng giờ.",
          initials: "TH",
          color: "blue",
          aiConsent: true,
        },
      ];

  const studentMap = new Map<string, { id: string; name: string }>();
  for (const stu of demoStudents) {
    const id = demoId(teacherId, "student", stu.name);
    const { aiConsent, ...fields } = stu;
    const student = await db.student.upsert({
      where: { id },
      update: {},
      create: {
        ...fields,
        id,
        teacherId,
        aiConsentAt: aiConsent ? new Date() : null,
        archivedAt: stu.status === "archived" ? new Date() : null,
      },
    });
    studentMap.set(stu.name, student);
  }

  const materialMap = await seedDemoMaterials(teacherId);

  if (!isPrimaryDemo) return;

  // 3. Seed 4 realistic Classes (StudentGroup) with members & pinned materials
  const classDefs = [
    {
      name: "Toán 9 · Ôn thi vào 10",
      grade: "Lớp 9",
      subject: "Toán",
      scheduleDays: [2, 4, 6],
      scheduleTime: "19:30",
      members: ["Nguyễn Bảo Minh", "Trần Hà My", "Lê Quốc Khánh"],
      pinnedMaterials: [
        "Đề cương ôn tập giữa HKII Toán 9 — Hàm số y = ax² & Hệ thức Vi-ét (THCS Phú Thị)",
        "Đề kiểm tra giữa HKI Toán 9 năm học 2025-2026 (THCS Ái Mộ)",
      ],
    },
    {
      name: "Toán 9 · Bồi dưỡng Hình học Đường tròn (1–1)",
      grade: "Lớp 9",
      subject: "Toán",
      scheduleDays: [3, 0],
      scheduleTime: "20:00",
      members: ["Lê Quốc Khánh"],
      pinnedMaterials: [
        "Chuyên đề Toán 9 Tập 2 — Góc với Đường tròn & Tứ giác nội tiếp",
        "Đề thi & Hướng dẫn chấm cuối HKII Toán 9 (Sở GD&ĐT Bình Dương)",
      ],
    },
    {
      name: "Tiếng Anh 9 · Luyện đề Global Success vào 10",
      grade: "Lớp 9",
      subject: "Tiếng Anh",
      scheduleDays: [1, 5],
      scheduleTime: "18:30",
      members: ["Phạm Ngọc Ánh", "Trần Hà My"],
      pinnedMaterials: [
        "Đề cương Tiếng Anh 9 Global Success — Unit 1–3 & Phrasal Verbs (THCS Việt Hưng)",
      ],
    },
    {
      name: "KHTN 9 · Chuyên đề Vật lí Quang học & Điện từ",
      grade: "Lớp 9",
      subject: "KHTN",
      scheduleDays: [6, 0],
      scheduleTime: "15:00",
      members: ["Đặng Minh Quân", "Nguyễn Bảo Minh"],
      pinnedMaterials: [
        "Chuyên đề & Đặc tả KHTN 9 — Khúc xạ ánh sáng, Thấu kính & Điện từ",
      ],
    },
  ];

  const groupMap = new Map<string, { id: string; name: string }>();
  for (const cDef of classDefs) {
    const id = demoId(teacherId, "group", cDef.name);
    const group = await db.studentGroup.upsert({
      where: { id },
      update: {},
      create: {
        id, teacherId, name: cDef.name, grade: cDef.grade, subject: cDef.subject,
        scheduleDays: cDef.scheduleDays, scheduleTime: cDef.scheduleTime,
      },
    });
    groupMap.set(cDef.name, group);

    for (const memberName of cDef.members) {
      const stu = studentMap.get(memberName);
      if (!stu) continue;
      await db.studentGroupMember.upsert({
        where: {
          groupId_studentId: { groupId: group.id, studentId: stu.id },
        },
        update: {},
        create: { groupId: group.id, studentId: stu.id },
      });
    }

    for (const [idx, matTitle] of cDef.pinnedMaterials.entries()) {
      const mat = materialMap.get(matTitle);
      if (!mat) continue;
      await db.groupMaterial.upsert({
        where: {
          groupId_materialId: { groupId: group.id, materialId: mat.id },
        },
        update: { pinned: true },
        create: {
          groupId: group.id,
          materialId: mat.id,
          pinned: true,
          lastPage: idx === 0 ? 2 : 0,
          lastUsedAt: new Date(),
        },
      });
    }
  }

  // 4. Enrich Sessions, Lesson Activities, Evidences, Submissions, and Approved/Pending Claims
  const mainGroup = groupMap.get("Toán 9 · Ôn thi vào 10");
  const baoMinh = studentMap.get("Nguyễn Bảo Minh");
  const haMy = studentMap.get("Trần Hà My");
  const quocKhanh = studentMap.get("Lê Quốc Khánh");
  const matViet = materialMap.get(
    "Đề cương ôn tập giữa HKII Toán 9 — Hàm số y = ax² & Hệ thức Vi-ét (THCS Phú Thị)"
  );
  const matAiMo = materialMap.get(
    "Đề kiểm tra giữa HKI Toán 9 năm học 2025-2026 (THCS Ái Mộ)"
  );

  if (mainGroup && baoMinh && haMy && quocKhanh && matViet && matAiMo) {
    // Ensure Session 1 is a rich REVIEWED session with Approved Claims
    const s1Id = demoId(teacherId, "session", "1");
    let s1 = await db.session.findUnique({ where: { id: s1Id } });
    if (!s1) {
      s1 = await db.session.create({
        data: {
          id: s1Id,
          teacherId,
          primaryStudentId: baoMinh.id,
          groupId: mainGroup.id,
          groupName: mainGroup.name,
          title: "Buổi 1 · Rút gọn căn thức & Hệ phương trình bậc nhất hai ẩn",
          goal: "Nắm chắc điều kiện xác định của biểu thức chứa căn và giải bài toán lập hệ phương trình.",
          sharedGoal: "Rút gọn đúng biểu thức chứa căn và trình bày chặt chẽ bài toán thực tế.",
          date: "2026-11-03",
          time: "19:30",
          duration: 90,
          status: "reviewed",
          startedAt: new Date("2026-11-03T12:30:00Z"),
          endedAt: new Date("2026-11-03T14:00:00Z"),
          reviewedAt: new Date("2026-11-03T14:15:00Z"),
          attendanceConfirmedAt: new Date("2026-11-03T14:10:00Z"),
          tools: { board: true, material: true, quickCheck: true },
          completedActivityIds: [],
          dismissedSuggestionIds: [],
        },
      });
    }

    // Ensure RoomMembers for s1
    for (const stu of [baoMinh, haMy, quocKhanh]) {
      await db.roomMember.upsert({
        where: { sessionId_studentId: { sessionId: s1.id, studentId: stu.id } },
        update: {},
        create: {
          sessionId: s1.id,
          studentId: stu.id,
          displayName: stu.name,
          state: "left",
          consent: true,
          consentAt: new Date("2026-11-03T12:31:00Z"),
          joinedAt: new Date("2026-11-03T12:31:00Z"),
          leftAt: new Date("2026-11-03T14:00:00Z"),
          attendance: "present",
        },
      });
    }

    // Ensure Activities for s1
    if ((await db.activity.count({ where: { sessionId: s1.id } })) === 0) {
      await db.activity.createMany({
        data: [
          {
            sessionId: s1.id,
            order: 1,
            title: "Khởi động · Kiểm tra nhanh điều kiện xác định căn thức",
            duration: 15,
            description: "Làm 3 câu trắc nghiệm nhanh về điều kiện có nghĩa của √A và phân thức chứa căn.",
            teacherNotes: "Chú ý nhắc Bảo Minh điều kiện mẫu khác 0.",
            type: "KhoiDong",
            materialId: matAiMo.id,
            materialVersion: 1,
            materialStartPage: 0,
            sourceEvidenceIds: [],
            sourceClaimRefs: [],
          },
          {
            sessionId: s1.id,
            order: 2,
            title: "Trọng tâm · Rút gọn biểu thức P và tìm giá trị nguyên của x",
            duration: 40,
            description: "Quy đồng mẫu thức chứa căn bậc hai, phân tích thành nhân tử và tìm x để P nhận giá trị nguyên.",
            teacherNotes: "Cho Hà My và Bảo Minh trình bày song song trên bảng nháp.",
            type: "LuyenTap",
            materialId: matAiMo.id,
            materialVersion: 1,
            materialStartPage: 1,
            sourceEvidenceIds: [],
            sourceClaimRefs: [],
          },
          {
            sessionId: s1.id,
            order: 3,
            title: "Vận dụng · Giải bài toán bằng cách lập hệ phương trình",
            duration: 35,
            description: "Phân tích bảng đại lượng Năng suất - Thời gian - Khối lượng công việc.",
            teacherNotes: "Kiểm tra kỹ bước đặt điều kiện ẩn x, y của Hà My.",
            type: "KiemTra",
            materialId: matAiMo.id,
            materialVersion: 1,
            materialStartPage: 2,
            sourceEvidenceIds: [],
            sourceClaimRefs: [],
          },
        ],
      });
    }

    // Ensure Evidences & Approved Claims for s1
    const s1ClaimsCount = await db.claim.count({ where: { sessionId: s1.id } });
    if (s1ClaimsCount === 0) {
      const ev1 = await db.evidence.create({
        data: {
          sessionId: s1.id,
          studentId: baoMinh.id,
          kind: "TrangNhap",
          title: "Bảng nháp rút gọn biểu thức chứa căn (Bài 1b)",
          detail:
            "Bảo Minh quy đồng mẫu thức (√x - 2)(√x + 2) và rút gọn chính xác biểu thức P = √x / (√x + 2) trong 6 phút.",
          support: "DocLap",
          sourceType: "note",
          sourceVersion: 1,
          isObservation: true,
          status: "active",
          createdBy: teacherId,
        },
      });
      const ev2 = await db.evidence.create({
        data: {
          sessionId: s1.id,
          studentId: haMy.id,
          kind: "GhiChu",
          title: "Quan sát lập hệ phương trình bài toán năng suất",
          detail:
            "Hà My lập đúng hệ phương trình 1/x + 1/y = 1/12 nhưng quên ghi điều kiện x > 12, y > 12 ở dòng đầu.",
          support: "CoGoiY",
          sourceType: "note",
          sourceVersion: 1,
          isObservation: true,
          status: "active",
          createdBy: teacherId,
        },
      });
      const ev3 = await db.evidence.create({
        data: {
          sessionId: s1.id,
          studentId: quocKhanh.id,
          kind: "KiemTraDocLap",
          title: "Hoàn thành câu tìm x nguyên để biểu thức P nguyên",
          detail:
            "Quốc Khánh tách phần nguyên và lập luận ước của 4 rất nhanh, hoàn thành đúng 100%.",
          support: "DocLap",
          sourceType: "note",
          sourceVersion: 1,
          isObservation: true,
          status: "active",
          createdBy: teacherId,
        },
      });

      await db.claim.createMany({
        data: [
          {
            sessionId: s1.id,
            studentId: baoMinh.id,
            text: "Thực hiện thành thạo quy đồng và rút gọn biểu thức chứa căn bậc hai không sai dấu.",
            evidenceIds: [ev1.id],
            status: "approved",
            kind: "good",
            reviewedBy: teacherId,
            reviewedAt: new Date("2026-11-03T14:15:00Z"),
          },
          {
            sessionId: s1.id,
            studentId: haMy.id,
            text: "Cần chú ý ghi đầy đủ điều kiện xác định của ẩn phụ trong bài toán năng suất trước khi giải hệ.",
            evidenceIds: [ev2.id],
            status: "approved",
            kind: "review",
            reviewedBy: teacherId,
            reviewedAt: new Date("2026-11-03T14:15:00Z"),
          },
          {
            sessionId: s1.id,
            studentId: quocKhanh.id,
            text: "Nắm rất vững kỹ thuật tách phần nguyên để tìm giá trị nguyên của biểu thức đại số.",
            evidenceIds: [ev3.id],
            status: "approved",
            kind: "good",
            reviewedBy: teacherId,
            reviewedAt: new Date("2026-11-03T14:15:00Z"),
          },
        ],
      });
    }

    // Ensure Session 2 is an ENDED session ready for AfterClass review (with pending claims & submission)
    const s2Id = demoId(teacherId, "session", "2");
    let s2 = await db.session.findUnique({ where: { id: s2Id } });
    if (!s2) {
      s2 = await db.session.create({
        data: {
          id: s2Id,
          teacherId,
          primaryStudentId: baoMinh.id,
          groupId: mainGroup.id,
          groupName: mainGroup.name,
          title: "Buổi 2 · Hàm số y = ax² và Hệ thức Vi-ét có tham số m",
          goal: "Vận dụng hệ thức Vi-ét xử lý biểu thức đối xứng nghiệm và kiểm tra điều kiện Δ ≥ 0.",
          sharedGoal: "Biểu diễn được tổng và tích hai nghiệm theo m, không quên đối chiếu điều kiện Δ.",
          date: "2026-11-06",
          time: "19:30",
          duration: 90,
          status: "ended",
          startedAt: new Date("2026-11-06T12:30:00Z"),
          endedAt: new Date("2026-11-06T14:00:00Z"),
          tools: { board: true, material: true, quickCheck: true },
          completedActivityIds: [],
          dismissedSuggestionIds: [],
        },
      });
    }

    for (const stu of [baoMinh, haMy, quocKhanh]) {
      await db.roomMember.upsert({
        where: { sessionId_studentId: { sessionId: s2.id, studentId: stu.id } },
        update: {},
        create: {
          sessionId: s2.id,
          studentId: stu.id,
          displayName: stu.name,
          state: "left",
          consent: true,
          consentAt: new Date("2026-11-06T12:32:00Z"),
          joinedAt: new Date("2026-11-06T12:32:00Z"),
          leftAt: new Date("2026-11-06T14:00:00Z"),
          attendance: "present",
        },
      });
    }

    if ((await db.claim.count({ where: { sessionId: s2.id } })) === 0) {
      const evS2_1 = await db.evidence.create({
        data: {
          sessionId: s2.id,
          studentId: baoMinh.id,
          kind: "BaiLam",
          title: "Biến đổi hệ thức Vi-ét x₁² + x₂² = 10 trên bảng nháp",
          detail:
            "Bảo Minh biến đổi đúng (x₁ + x₂)² - 2x₁x₂ = 4(m - 1)² - 2(m² - 3) = 10 tìm ra m = 2 hoặc m = 0, nhưng quên đối chiếu điều kiện Δ' ≥ 0 (m ≤ 2).",
          support: "CoGoiY",
          sourceType: "note",
          sourceVersion: 1,
          isObservation: true,
          status: "active",
          createdBy: teacherId,
        },
      });
      const evS2_2 = await db.evidence.create({
        data: {
          sessionId: s2.id,
          studentId: haMy.id,
          kind: "GhiChu",
          title: "Xác định tọa độ giao điểm của Parabol (P) và đường thẳng (d)",
          detail:
            "Hà My lập phương trình hoành độ giao điểm x² - 2mx + m - 1 = 0 và chứng minh luôn cắt tại 2 điểm phân biệt vì Δ > 0 với mọi m.",
          support: "DocLap",
          sourceType: "note",
          sourceVersion: 1,
          isObservation: true,
          status: "active",
          createdBy: teacherId,
        },
      });

      await db.claim.createMany({
        data: [
          {
            sessionId: s2.id,
            studentId: baoMinh.id,
            text: "Biến đổi thành thạo biểu thức đối xứng Vi-ét nhưng cần lưu ý bước đối chiếu điều kiện Δ ≥ 0 ở cuối bài.",
            evidenceIds: [evS2_1.id],
            status: "pending",
            kind: "review",
          },
          {
            sessionId: s2.id,
            studentId: haMy.id,
            text: "Lập phương trình hoành độ giao điểm (P) và (d) chính xác, biện luận Δ chặt chẽ.",
            evidenceIds: [evS2_2.id],
            status: "pending",
            kind: "good",
          },
        ],
      });

      // Add a student submission for grading demo
      await db.submission.create({
        data: {
          sessionId: s2.id,
          studentId: baoMinh.id,
          title: "Ảnh chụp vở giải Câu 4b — Tìm m để |x₁ - x₂| = 4",
          answer:
            "Em bình phương hai vế được (x₁ + x₂)² - 4x₁x₂ = 16, thay hệ thức Vi-ét của phương trình vào tìm được m = -1 (thỏa mãn Δ ≥ 0).",
          status: "new",
          support: "DocLap",
          suggestedFeedback:
            "Cách bình phương hai vế đưa về tổng và tích Vi-ét rất sáng tạo và chính xác! Em nhớ ghi rõ điều kiện hai vế không âm trước khi bình phương nhé.",
        },
      });
    }

  }

  return {
    studentsCount: studentMap.size,
    materialsCount: materialMap.size,
    groupsCount: groupMap.size,
  };
}
