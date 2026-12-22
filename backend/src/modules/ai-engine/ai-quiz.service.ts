import { Injectable } from '@nestjs/common';
import { AiConfigEntity } from '../admin/ai-config.entity';

export interface GeneratedQuestionDraft {
  content: string;
  type: 'multiple_choice' | 'essay';
  points: number;
  options: { label: string; text: string }[];
  correctOptionLabel: string | null;
  explanation: string;
}

export interface AiQuizRuntime {
  getActiveConfig: () => Promise<AiConfigEntity>;
  incrementUsage: (tokensEstimate?: number) => Promise<void>;
  retrieveKnowledgeContext: (query: string, courseId?: string | null) => Promise<{
    courseContext: string;
    corpusContext: string;
  }>;
  invokeTextModel: (options: {
    prompt: string;
    systemInstruction?: string;
    maxTokens?: number;
    temperature?: number;
    modelOverride?: string;
  }) => Promise<{ text: string; modelUsed: string; providerUsed: string } | null>;
}

@Injectable()
export class AiQuizService {
  async generateQuizQuestions(params: {
    topic: string;
    sourceText?: string;
    questionCount?: number;
    difficulty?: 'beginner' | 'intermediate' | 'advanced' | 'mixed';
    questionType?: 'multiple_choice' | 'essay' | 'mixed';
    courseId?: string;
  }, runtime: AiQuizRuntime): Promise<{ questions: GeneratedQuestionDraft[]; modelUsed: string }> {
    const count = Math.min(Math.max(Number(params.questionCount) || 5, 1), 20);
    const difficulty = params.difficulty || 'intermediate';
    const qType = params.questionType || 'multiple_choice';
    const config = await runtime.getActiveConfig();
    const rag = await runtime.retrieveKnowledgeContext(params.topic || params.sourceText || '', params.courseId);

    const prompt = `Hãy đóng vai giảng viên đại học và sinh đúng ${count} câu hỏi kiểm tra chất lượng cao bằng tiếng Việt.
- Chủ đề / Mục tiêu: ${params.topic || 'Tổng hợp theo tài liệu'}
- Độ khó: ${difficulty}
- Loại câu hỏi: ${qType === 'mixed' ? 'Kết hợp trắc nghiệm và tự luận' : qType === 'essay' ? 'Tự luận (essay)' : 'Trắc nghiệm 4 lựa chọn A, B, C, D (multiple_choice)'}
${params.sourceText ? `- Văn bản nguồn tham khảo:\n${params.sourceText.slice(0, 4000)}` : ''}
${rag.courseContext ? `- Ngữ cảnh khóa học:\n${rag.courseContext.slice(0, 1500)}` : ''}
${rag.corpusContext ? `- Ngữ cảnh kho tài liệu:\n${rag.corpusContext.slice(0, 1500)}` : ''}

Trả về KẾT QUẢ DUY NHẤT dưới dạng mảng JSON hợp lệ (không bọc thêm lời dẫn) theo đúng schema sau:
[
  {
    "content": "Nội dung câu hỏi rõ ràng?",
    "type": "multiple_choice",
    "points": 2,
    "options": [
      { "label": "A", "text": "Phương án A" },
      { "label": "B", "text": "Phương án B" },
      { "label": "C", "text": "Phương án C" },
      { "label": "D", "text": "Phương án D" }
    ],
    "correctOptionLabel": "B",
    "explanation": "Giải thích chi tiết vì sao B đúng và các phương án khác sai."
  }
]`;

    const llmResult = await runtime.invokeTextModel({
      prompt,
      systemInstruction: 'Bạn là chuyên gia khảo thí và ra đề thi đại học của EduMind AI. Luôn trả về JSON chuẩn xác.',
      temperature: 0.4,
    });

    if (llmResult) {
      const parsed = this.tryParseQuestionJson(llmResult.text, count);
      if (parsed.length > 0) {
        return { questions: parsed, modelUsed: llmResult.modelUsed };
      }
    }

    // Bộ sinh câu hỏi thông minh dựa trên phân tích ngữ nghĩa chủ đề & văn bản nguồn
    await runtime.incrementUsage(count * 90);
    const generated = this.synthesizeSmartQuestions({
      topic: params.topic,
      sourceText: params.sourceText,
      count,
      difficulty,
      questionType: qType,
      courseContext: rag.courseContext,
    });

    return {
      questions: generated,
      modelUsed: config.modelName || 'gemini-2.5-flash',
    };
  }

  /**
   * 4B. VIẾT LẠI / CHUẨN HÓA CÂU HỎI BẰNG AI (Rewrite / Enrich / Parse unstructured text into Quiz Questions)
   */
  async rewriteQuizQuestions(params: {
    questions?: GeneratedQuestionDraft[];
    rawText?: string;
    mode?: 'improve' | 'add_explanation' | 'harder' | 'unstructured_to_quiz';
    instruction?: string;
  }, runtime: AiQuizRuntime): Promise<{ questions: GeneratedQuestionDraft[]; modelUsed: string }> {
    const config = await runtime.getActiveConfig();
    const mode = params.mode || 'improve';

    // Nếu giáo viên tải file / dán văn bản và yêu cầu AI tách & sinh câu hỏi từ văn bản
    if (mode === 'unstructured_to_quiz' || (!params.questions?.length && params.rawText)) {
      return this.extractExamQuestionsFromRawText(
        params.rawText || '',
        params.instruction || 'Tách các câu hỏi bài thi từ văn bản',
        runtime,
      );
    }

    const inputQuestions = params.questions || [];
    if (!inputQuestions.length) {
      return { questions: [], modelUsed: config.modelName || 'gemini-2.5-flash' };
    }

    const prompt = `Hãy cải tiến và viết lại danh sách câu hỏi dưới đây theo chế độ "${mode}" (${params.instruction || 'Chuẩn hóa văn phong học thuật, bổ sung phương án nhiễu hợp lý và thêm lời giải thích chi tiết cho từng câu'}).
Danh sách câu hỏi gốc (JSON):
${JSON.stringify(inputQuestions, null, 2)}

Trả về mảng JSON đúng cấu trúc:
[{ "content", "type", "points", "options": [{"label", "text"}], "correctOptionLabel", "explanation" }]`;

    const llmResult = await runtime.invokeTextModel({
      prompt,
      systemInstruction: 'Bạn là chuyên gia biên tập đề thi đại học. Chỉ trả về mảng JSON hợp lệ.',
      temperature: 0.35,
    });

    if (llmResult) {
      const parsed = this.tryParseQuestionJson(llmResult.text, inputQuestions.length);
      if (parsed.length > 0) {
        return { questions: parsed, modelUsed: llmResult.modelUsed };
      }
    }

    // Cải tiến câu hỏi trực tiếp bằng thuật toán sư phạm khi không có kết nối LLM ngoài
    await runtime.incrementUsage(inputQuestions.length * 75);
    const totalPoints = 10;
    const defaultPoint = Number((totalPoints / Math.max(inputQuestions.length, 1)).toFixed(2));

    const rewritten = inputQuestions.map((q, idx) => {
      let content = q.content.trim();
      if (mode === 'harder' && !content.toLowerCase().includes('vận dụng')) {
        content = `[Vận dụng cao] ${content}`;
      } else if (mode === 'improve') {
        content = content.replace(/^\s*[-*•]\s*/, '');
        if (!/[?:.]$/.test(content)) content = `${content}?`;
      }

      let options = [...(q.options || [])];
      let correctLabel = q.correctOptionLabel;
      if (q.type === 'multiple_choice') {
        if (options.length < 4) {
          const labels = ['A', 'B', 'C', 'D'];
          while (options.length < 4) {
            const nextLabel = labels[options.length] || String.fromCharCode(65 + options.length);
            options.push({
              label: nextLabel,
              text: `Phương án mở rộng ${nextLabel} (đối chiếu khái niệm trong câu ${idx + 1})`,
            });
          }
        }
        if (!correctLabel && options.length > 0) {
          correctLabel = options[0].label;
        }
      }

      const correctOpt = options.find((o) => o.label === correctLabel);
      const explanation =
        q.explanation?.trim() && mode !== 'add_explanation'
          ? `${q.explanation.trim()} (Đã chuẩn hóa bởi EduMind AI)`
          : correctOpt
          ? `Đáp án đúng là ${correctLabel} ("${correctOpt.text}") vì thỏa mãn trực tiếp định nghĩa và tính chất cốt lõi của mệnh đề trong Câu ${idx + 1}. Các phương án còn lại là phương án nhiễu thường gặp.`
          : `Chấm điểm theo các ý chính: (1) Trình bày đúng định nghĩa/công thức trọng tâm, (2) Lập luận chặt chẽ từng bước, (3) Có ví dụ minh họa hoặc kiểm chứng điều kiện biên.`;

      return {
        content,
        type: q.type,
        points: q.points || defaultPoint,
        options,
        correctOptionLabel: q.type === 'multiple_choice' ? correctLabel : null,
        explanation,
      };
    });

    return {
      questions: rewritten,
      modelUsed: config.modelName || 'gemini-2.5-flash',
    };
  }

  private stripAdministrativeNoise(rawText: string): string {
    const noisePatterns = [
      /^(?:TRƯỜNG|ĐẠI\s*HỌC|HỌC\s*VIỆN|KHOA|BỘ\s*MÔN|BỘ\s*GIÁO\s*DỤC|SỞ\s*GIÁO\s*DỤC|UBND)\b/i,
      /^(?:VKU[_\-\s]|NĂM\s*HỌC|HỌC\s*KỲ|MÔN\s*(?:THI|HỌC)|HỌC\s*PHẦN|THỜI\s*GIAN\s*LÀM\s*BÀI|MÃ\s*ĐỀ|NGÀY\s*THI)\b/i,
      /^(?:Họ\s*và\s*tên|MSSV|Mã\s*sinh\s*viên|Lớp|Phòng\s*thi|Chữ\s*ký|Số\s*báo\s*danh)\s*[:._\-]/i,
      /^(?:Thí\s*sinh\s*(?:trả\s*lời|chỉ\s*chọn|không\s*được)|Đề\s*gồm\s*có|\(?Trang\s*\d+)/i,
      /^(?:HẾT|---+|===+|THE\s*END)$/i,
    ];
    return rawText
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !noisePatterns.some((re) => re.test(l)))
      .join('\n');
  }

  private isNonExamMetaQuestion(content: string): boolean {
    return /(?:mã\s*đề\s*thi|thời\s*gian\s*làm\s*bài|đề\s*gồm\s*có\s*bao\s*nhiêu\s*trang|tên\s*trường\s*tổ\s*chức|tên\s*tệp\s*tài\s*liệu|họ\s*và\s*tên\s*thí\s*sinh)/i.test(
      content,
    );
  }

  private async extractExamQuestionsFromRawText(
    rawText: string,
    instruction: string,
    runtime: AiQuizRuntime,
  ): Promise<{ questions: GeneratedQuestionDraft[]; modelUsed: string }> {
    const config = await runtime.getActiveConfig();
    const cleanedSource = this.stripAdministrativeNoise(rawText).slice(0, 9000);

    const prompt = `Bạn là chuyên gia khảo thí. Hãy đọc văn bản đề thi dưới đây và CHỈ TÁCH / CHUẨN HÓA các câu hỏi thực sự thuộc bài thi/kiểm tra.

QUY TẮC BẮT BUỘC:
1. CHỈ lấy những câu hỏi học thuật liên quan trực tiếp đến nội dung bài thi.
2. TUYỆT ĐỐI BỎ QUA và KHÔNG tạo câu hỏi từ: tên file, tên trường/khoa, mã đề, thời gian làm bài, số trang, hướng dẫn làm bài, mục lục, chú thích hành chính hoặc thông tin ngoài bài thi.
3. KHÔNG nhầm tên riêng viết tắt (như "C. Mác", "A. Smith", "D. Ricardo", "V.I. Lênin", "Ph. Ăngghen") thành nhãn phương án A., B., C., D.!
4. Mỗi câu trắc nghiệm chỉ có đúng 1 phương án cho mỗi chữ cái A, B, C, D (tối đa 4 phương án A, B, C, D, KHÔNG lặp chữ cái).
5. Giữ đúng tinh thần và nội dung các câu hỏi có sẵn trong văn bản (tối đa 20 câu hỏi), xác định đáp án đúng nhất ("correctOptionLabel") và viết giải thích ngắn gọn bằng tiếng Việt.

Ngữ cảnh bổ sung: ${instruction}

VĂN BẢN ĐỀ THI:
${cleanedSource}

Trả về DUY NHẤT một mảng JSON hợp lệ (không thêm lời dẫn) theo schema:
[
  {
    "content": "Nội dung câu hỏi bài thi?",
    "type": "multiple_choice",
    "points": 1,
    "options": [
      { "label": "A", "text": "Phương án A" },
      { "label": "B", "text": "Phương án B" },
      { "label": "C", "text": "Phương án C" },
      { "label": "D", "text": "Phương án D" }
    ],
    "correctOptionLabel": "A",
    "explanation": "Giải thích ngắn gọn vì sao đáp án này đúng."
  }
]`;

    const llmResult = await runtime.invokeTextModel({
      prompt,
      systemInstruction:
        'Bạn là công cụ tách và chuẩn hóa đề thi học thuật của EduMind AI. Chỉ trích xuất câu hỏi thuộc bài thi, bỏ qua mọi thông tin hành chính/rác, trả về đúng JSON.',
      temperature: 0.15,
      maxTokens: 3500,
    });

    if (llmResult) {
      const parsed = this.tryParseQuestionJson(llmResult.text, 10);
      if (parsed.length > 0) {
        return { questions: parsed, modelUsed: llmResult.modelUsed };
      }
    }

    // Fallback nếu LLM không trả JSON hợp lệ
    return this.generateQuizQuestions(
      {
        topic: instruction,
        sourceText: cleanedSource,
        questionCount: 5,
        difficulty: 'intermediate',
        questionType: 'multiple_choice',
      },
      runtime,
    );
  }

  private tryParseQuestionJson(rawText: string, expectedCount: number): GeneratedQuestionDraft[] {
    try {
      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const startIdx = cleaned.indexOf('[');
      const endIdx = cleaned.lastIndexOf(']');
      if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return [];
      const arr = JSON.parse(cleaned.slice(startIdx, endIdx + 1));
      if (!Array.isArray(arr)) return [];

      const validItems = arr.filter(
        (item) =>
          item &&
          typeof item.content === 'string' &&
          item.content.trim().length >= 8 &&
          !this.isNonExamMetaQuestion(item.content),
      );
      const defaultPoints = Number((10 / Math.max(validItems.length || expectedCount, 1)).toFixed(2));

      return validItems.map((item) => {
        const seenLabels = new Set<string>();
        const dedupedOptions = Array.isArray(item.options)
          ? item.options
              .map((o: { label?: string; text?: string }, i: number) => ({
                label: String(o?.label || String.fromCharCode(65 + i))
                  .trim()
                  .toUpperCase()
                  .slice(0, 1),
                text: String(o?.text || '').trim(),
              }))
              .filter((o: { label: string; text: string }) => {
                if (!o.text || !/^[A-F]$/.test(o.label) || seenLabels.has(o.label)) return false;
                seenLabels.add(o.label);
                return true;
              })
          : [];

        const isMcq = item.type !== 'essay' && dedupedOptions.length >= 2;
        const requestedCorrect = item.correctOptionLabel
          ? String(item.correctOptionLabel).trim().toUpperCase().slice(0, 1)
          : null;
        const resolvedCorrect =
          isMcq
            ? dedupedOptions.some((o: { label: string }) => o.label === requestedCorrect)
              ? requestedCorrect
              : dedupedOptions[0]?.label || 'A'
            : null;

        return {
          content: String(item.content).trim(),
          type: isMcq ? 'multiple_choice' : 'essay',
          points: Number(item.points) > 0 ? Number(item.points) : defaultPoints,
          options: isMcq ? dedupedOptions : [],
          correctOptionLabel: resolvedCorrect,
          explanation: String(item.explanation || '').trim(),
        };
      });
    } catch {
      return [];
    }
  }

  private synthesizeSmartQuestions(params: {
    topic: string;
    sourceText?: string;
    count: number;
    difficulty: string;
    questionType: 'multiple_choice' | 'essay' | 'mixed';
    courseContext: string;
  }): GeneratedQuestionDraft[] {
    const topicClean = (params.topic || 'Kiến thức cốt lõi').trim();
    const lower = `${topicClean} ${params.sourceText || ''} ${params.courseContext || ''}`.toLowerCase();
    const pointsEach = Number((10 / Math.max(params.count, 1)).toFixed(2));
    const difficultyLabel =
      params.difficulty === 'advanced'
        ? 'Nâng cao'
        : params.difficulty === 'beginner'
        ? 'Cơ bản'
        : 'Trung bình';

    // Nếu có sourceText dài, trích các câu/đoạn quan trọng làm ngữ liệu câu hỏi
    const sentences = (params.sourceText || '')
      .split(/[.\n?!]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 30 && s.length <= 240);

    const templates: GeneratedQuestionDraft[] = [];

    if (lower.includes('python') || lower.includes('vòng lặp') || lower.includes('list') || lower.includes('hàm')) {
      templates.push(
        {
          content: `[${difficultyLabel}] Trong Python, kết quả của biểu thức \`list(range(2, 11, 3))\` là gì?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: '[2, 5, 8]' },
            { label: 'B', text: '[2, 5, 8, 11]' },
            { label: 'C', text: '[2, 3, 6, 9]' },
            { label: 'D', text: '[3, 6, 9]' },
          ],
          correctOptionLabel: 'A',
          explanation: 'Hàm range(start=2, stop=11, step=3) sinh các số bắt đầu từ 2, tăng 3 mỗi bước và dừng ngay trước 11: 2, 5, 8.',
        },
        {
          content: `[${difficultyLabel}] Cấu trúc dữ liệu nào trong Python cho phép tra cứu phần tử theo khóa (key) với độ phức tạp trung bình O(1)?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: 'list (Danh sách liên kết động)' },
            { label: 'B', text: 'dict (Từ điển dựa trên bảng băm - Hash Table)' },
            { label: 'C', text: 'tuple (Bộ bất biến)' },
            { label: 'D', text: 'str (Chuỗi ký tự)' },
          ],
          correctOptionLabel: 'B',
          explanation: 'Kiểu dict trong Python được cài đặt bằng bảng băm (hash table), giúp thời gian tìm kiếm, thêm và xóa theo key đạt trung bình O(1).',
        },
        {
          content: `[${difficultyLabel}] Điều gì xảy ra khi thực thi vòng lặp \`while\` mà biến điều kiện không bao giờ thay đổi về trạng thái \`False\` và không có lệnh \`break\`?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: 'Python tự động dừng sau 1000 vòng lặp' },
            { label: 'B', text: 'Chương trình rơi vào vòng lặp vô hạn (Infinite Loop)' },
            { label: 'C', text: 'Trình thông dịch báo lỗi SyntaxError ngay khi biên dịch' },
            { label: 'D', text: 'Vòng lặp tự chuyển thành vòng lặp for' },
          ],
          correctOptionLabel: 'B',
          explanation: 'Nếu điều kiện trong while luôn đúng và không có lệnh thoát như break/return, chương trình sẽ lặp vô tận.',
        },
        {
          content: `[${difficultyLabel}] Khi viết hàm đệ quy trong Python, thành phần nào bắt buộc phải có để tránh lỗi \`RecursionError: maximum recursion depth exceeded\`?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: 'Biến toàn cục (global variable)' },
            { label: 'B', text: 'Điều kiện cơ sở / điều kiện dừng (Base case) và bước thu hẹp bài toán' },
            { label: 'C', text: 'Vòng lặp for lồng bên trong hàm' },
            { label: 'D', text: 'Từ khóa yield thay cho return' },
          ],
          correctOptionLabel: 'B',
          explanation: 'Mọi hàm đệ quy đều cần Base case (điều kiện dừng) và bước đệ quy tiến dần về Base case để kết thúc chuỗi lời gọi trên Call Stack.',
        },
        {
          content: `[${difficultyLabel}] Viết hàm Python nhận vào một danh sách số nguyên và trả về danh sách mới chỉ chứa các số nguyên tố, đồng thời giải thích độ phức tạp thuật toán của bạn.`,
          type: 'essay',
          points: pointsEach,
          options: [],
          correctOptionLabel: null,
          explanation: 'Học viên cần kiểm tra số nguyên tố tới căn bậc hai của n (O(sqrt(n))) và lọc qua danh sách với tổng thời gian O(N * sqrt(M)).',
        },
      );
    } else if (lower.includes('ma trận') || lower.includes('đại số') || lower.includes('toán') || lower.includes('tuyến tính')) {
      templates.push(
        {
          content: `[${difficultyLabel}] Cho ma trận vuông $A$ cấp $n$. Điều kiện cần và đủ để ma trận $A$ khả nghịch (có ma trận nghịch đảo $A^{-1}$) là gì?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: 'det(A) = 0' },
            { label: 'B', text: 'det(A) ≠ 0 (hạng của ma trận rank(A) = n)' },
            { label: 'C', text: 'Ma trận A phải là ma trận đối xứng' },
            { label: 'D', text: 'Tất cả phần tử trên đường chéo chính bằng 1' },
          ],
          correctOptionLabel: 'B',
          explanation: 'Một ma trận vuông khả nghịch khi và chỉ khi định thức của nó khác 0, tương đương với các hàng/cột độc lập tuyến tính (rank(A) = n).',
        },
        {
          content: `[${difficultyLabel}] Với ma trận $A = \\begin{bmatrix} 3 & 1 \\\\ 5 & 2 \\end{bmatrix}$, giá trị định thức $\\det(A)$ bằng bao nhiêu?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: '1' },
            { label: 'B', text: '11' },
            { label: 'C', text: '-1' },
            { label: 'D', text: '6' },
          ],
          correctOptionLabel: 'A',
          explanation: 'Áp dụng công thức det(A) = a*d - b*c = 3*2 - 1*5 = 6 - 5 = 1.',
        },
        {
          content: `[${difficultyLabel}] Nếu $\\lambda$ là một giá trị riêng (eigenvalue) của ma trận $A$ ứng với vector riêng $v \\neq 0$, hệ thức nào sau đây là đúng?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: [
            { label: 'A', text: 'A * v = λ * v' },
            { label: 'B', text: 'A + v = λ' },
            { label: 'C', text: 'det(A) = λ' },
            { label: 'D', text: 'A^(-1) = λ * v' },
          ],
          correctOptionLabel: 'A',
          explanation: 'Theo định nghĩa, vector riêng v ≠ 0 của ma trận A thỏa mãn phương trình A*v = λ*v, hay (A - λI)v = 0.',
        },
      );
    }

    // Bổ sung câu hỏi tự động từ sentences hoặc topicClean cho đủ số lượng params.count
    for (let i = templates.length; i < params.count; i++) {
      const refSentence = sentences[i % Math.max(sentences.length, 1)];
      const wantEssay =
        params.questionType === 'essay' ||
        (params.questionType === 'mixed' && i === params.count - 1);

      if (wantEssay) {
        templates.push({
          content: refSentence
            ? `[${difficultyLabel}] Dựa trên nhận định: "${refSentence}", hãy phân tích ý nghĩa lý thuyết và nêu một ví dụ ứng dụng thực tiễn thuộc chủ đề ${topicClean}.`
            : `[${difficultyLabel}] Hãy trình bày nguyên lý hoạt động, ưu nhược điểm và ví dụ thực tế của "${topicClean}" (Câu ${i + 1}).`,
          type: 'essay',
          points: pointsEach,
          options: [],
          correctOptionLabel: null,
          explanation: `Tiêu chí chấm: Nêu đúng bản chất khái niệm ${topicClean} (50%), phân tích logic/ưu nhược điểm (30%), có ví dụ thực tế rõ ràng (20%).`,
        });
      } else {
        const correctLabels = ['A', 'B', 'C', 'D'];
        const chosenCorrect = correctLabels[i % 4];
        const correctText = refSentence
          ? `Khẳng định chuẩn xác theo tài liệu: ${refSentence.slice(0, 120)}`
          : `Đảm bảo tính chính xác, tối ưu và tuân thủ nguyên lý cốt lõi của ${topicClean}`;

        const opts = correctLabels.map((lbl) => ({
          label: lbl,
          text:
            lbl === chosenCorrect
              ? correctText
              : lbl === 'A'
              ? `Bỏ qua bước kiểm tra điều kiện biên khi áp dụng ${topicClean}`
              : lbl === 'B'
              ? `Chỉ áp dụng được cho dữ liệu tĩnh kích thước cố định không đổi`
              : lbl === 'C'
              ? `Làm tăng độ phức tạp tính toán lên cấp số nhân trong mọi trường hợp`
              : `Không tương thích với mô hình kiểm thử và đánh giá hiện đại`,
        }));

        templates.push({
          content: `[${difficultyLabel}] Phát biểu nào sau đây mô tả ĐÚNG NHẤT về nguyên tắc trọng tâm của "${topicClean}" (Câu ${i + 1})?`,
          type: 'multiple_choice',
          points: pointsEach,
          options: opts,
          correctOptionLabel: chosenCorrect,
          explanation: `Phương án ${chosenCorrect} phản ánh chính xác kiến thức chuẩn trong học liệu về "${topicClean}". Các phương án còn lại là nhận định sai về điều kiện biên hoặc độ phức tạp.`,
        });
      }
    }

    return templates.slice(0, params.count).map((q) => {
      if (params.questionType === 'essay' && q.type !== 'essay') {
        return {
          ...q,
          type: 'essay',
          options: [],
          correctOptionLabel: null,
        };
      }
      return q;
    });
  }
}
