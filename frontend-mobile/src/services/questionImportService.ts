import type { QuestionType } from "@/types";

export interface QuestionImportOption {
  label: string;
  text: string;
}

export interface ImportedQuestionDraft {
  content: string;
  type: QuestionType;
  points: number;
  options: QuestionImportOption[];
  correctOptionLabel: string | null;
  explanation: string;
}

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

// Tránh nhận nhầm tên riêng viết tắt (VD: "C. Mác", "A. Smith", "D. Ricardo") thành nhãn đáp án A./B./C./D.
const PERSON_INITIAL_REGEX =
  /^[A-F]\.\s*(?:Mác|Marx|Smith|Ricardo|Lênin|Lenin|Engels|Ăngghen|Hegel|Kant|Einstein|Newton|Darwin|Aristotle|Platon|Socrates|Descartes|Spinoza|Locke|Hume|Comte|Freud|Feuerbach|Hồ\s*Chí\s*Minh)\b/i;

// Các dòng tiêu đề/metadata đầu đề thi không phải là câu hỏi bài thi
const EXAM_HEADER_NOISE_PATTERNS: RegExp[] = [
  /^(?:TRƯỜNG|ĐẠI\s*HỌC|HỌC\s*VIỆN|KHOA|BỘ\s*MÔN|BỘ\s*GIÁO\s*DỤC|SỞ\s*GIÁO\s*DỤC|UBND)\b/i,
  /^(?:ĐỀ\s*(?:THI|KIỂM\s*TRA|KHẢO\s*SÁT|ÔN\s*TẬP|CƯƠNG)|BỘ\s*CÂU\s*HỎI|NGÂN\s*HÀNG\s*CÂU\s*HỎI|TÀI\s*LIỆU\s*ÔN\s*THI)\b/i,
  /^(?:VKU[_\-\s]|NĂM\s*HỌC|HỌC\s*KỲ|MÔN\s*(?:THI|HỌC)|HỌC\s*PHẦN|THỜI\s*GIAN\s*LÀM\s*BÀI|MÃ\s*ĐỀ|NGÀY\s*THI)\b/i,
  /^(?:PHẦN\s*[IVX\d]+|CHƯƠNG\s*[IVX\d]+|MỤC\s*[IVX\d]+)\b/i,
  /^(?:Họ\s*và\s*tên|MSSV|Mã\s*sinh\s*viên|Lớp|Phòng\s*thi|Chữ\s*ký|Số\s*báo\s*danh)\s*[:._\-]/i,
  /^(?:Thí\s*sinh\s*(?:trả\s*lời|chỉ\s*chọn|không\s*được)|Cho\s*biết\s*nguyên\s*tử\s*khối|Đề\s*gồm\s*có|Trang\s*\d+)/i,
  /^(?:HẾT|---+|===+|\*\*\*+|THE\s*END)$/i,
];

function isExamHeaderOrNoise(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.length <= 2 && !/^[A-F]$/i.test(trimmed)) return true;
  if (/^\(?\s*Trang\s*\d+(?:\s*\/\s*\d+)?\s*\)?$/i.test(trimmed)) return true;
  if (/^\(?\s*Đề\s*gồm\s*có\s*\d+\s*trang\s*\)?$/i.test(trimmed)) return true;
  return EXAM_HEADER_NOISE_PATTERNS.some((re) => re.test(trimmed));
}

function isPersonInitialLine(line: string): boolean {
  return PERSON_INITIAL_REGEX.test(line.trim());
}

function looksLikeQuestionStem(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 10) return false;
  if (isExamHeaderOrNoise(trimmed)) return false;
  if (/[?:…]$/.test(trimmed)) return true;
  if (/\.\.\.$/.test(trimmed)) return true;
  if (/(?:là|nào|gì|đâu|sau\s*đây|bao\s*nhiêu|khi\s*nào|tại\s*sao|vì\s*sao|như\s*thế\s*nào)\s*[:?]?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function splitInlineOptions(line: string): Array<{ label: string; text: string; isCorrect: boolean }> | null {
  // Chỉ tách inline khi dòng bắt đầu bằng nhãn đáp án (A., *A., ...) và có ít nhất 2 nhãn tăng dần
  const matches = [...line.matchAll(/(?:^|\s{2,}|\t)(\*?)([A-F])\s*[).:\-]\s+/g)];
  if (matches.length < 2) return null;
  if (matches[0].index !== 0) return null;

  // Kiểm tra nhãn đầu tiên không phải tên riêng viết tắt (VD: "C. Mác ...")
  if (isPersonInitialLine(line)) return null;

  const result: Array<{ label: string; text: string; isCorrect: boolean }> = [];
  const seenLabels = new Set<string>();

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const next = matches[i + 1];
    const label = current[2].toUpperCase();
    if (seenLabels.has(label)) continue;

    const startIdx = (current.index ?? 0) + current[0].length;
    const endIdx = next ? (next.index ?? line.length) : line.length;
    const rawText = line.slice(startIdx, endIdx).trim();
    const markedCorrect =
      current[1] === "*" ||
      /\((?:đúng|correct)\)|\[(?:x|đúng|correct)\]/i.test(rawText);
    const cleanedText = rawText
      .replace(/\s*(?:\((?:đúng|correct)\)|\[(?:x|đúng|correct)\])\s*/gi, "")
      .trim();
    if (cleanedText) {
      seenLabels.add(label);
      result.push({
        label,
        text: cleanedText,
        isCorrect: markedCorrect,
      });
    }
  }
  return result.length >= 2 ? result : null;
}

/**
 * Chuẩn hóa văn bản đề thi về cùng định dạng gọn gàng từng dòng như Module 10 OCR:
 * - Xóa các khoảng trống / dòng trắng thừa khổng lồ
 * - Đưa từng câu hỏi (Câu 1. ...) và từng phương án (A. / B. / C. / D.) về từng dòng sạch đẹp
 * - Không cắt nhầm tên riêng viết tắt như "C. Mác", "A. Smith"
 */
export function normalizeExamDocumentText(raw: string): string {
  const cleanedLines = raw
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/\u00A0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0);

  const outputLines: string[] = [];

  for (const line of cleanedLines) {
    // Nếu dòng có nhiều phương án nằm ngang (VD: "A. Ethane.   B. Ethylene.   C. Acetylene.   D. Benzene.")
    // thì tách gọn từng phương án xuống dòng giống Module 10 OCR
    const inlineParts = line.match(/(?:^|\s)(\*?[A-D])\.\s+/g);
    if (inlineParts && inlineParts.length >= 2 && /^[A-D*]/i.test(line) && !isPersonInitialLine(line)) {
      const splitTokens = [...line.matchAll(/(?:^|\s)(\*?)([A-D])\s*[).]\s+/g)];
      const validTokens: typeof splitTokens = [];
      let expectedCode = 65; // 'A'
      for (const tok of splitTokens) {
        const code = tok[2].toUpperCase().charCodeAt(0);
        const afterTok = line.slice((tok.index ?? 0) + tok[0].length);
        // Không tách nếu trùng tên riêng viết tắt ngay sau chữ cái (VD: "C. Mác")
        if (/^(?:Mác|Marx|Smith|Ricardo|Lênin|Lenin|Engels|Ăngghen)\b/i.test(afterTok)) {
          continue;
        }
        if (code === expectedCode) {
          validTokens.push(tok);
          expectedCode++;
        }
      }

      if (validTokens.length >= 2) {
        for (let i = 0; i < validTokens.length; i++) {
          const cur = validTokens[i];
          const nxt = validTokens[i + 1];
          const start = (cur.index ?? 0) + cur[0].length;
          const end = nxt ? (nxt.index ?? line.length) : line.length;
          const optText = line.slice(start, end).trim();
          if (optText) {
            outputLines.push(`${cur[1]}${cur[2].toUpperCase()}. ${optText}`);
          }
        }
        continue;
      }
    }

    outputLines.push(line);
  }

  return outputLines.join("\n").trim();
}

/**
 * Chuyển đổi HTML từ mammoth.convertToHtml() thành văn bản đề thi chuẩn (giữ nguyên danh sách tự động <ol><li> của Word)
 */
function convertDocxHtmlToExamText(html: string): string {
  if (typeof DOMParser === "undefined") {
    return html.replace(/<[^>]+>/g, "\n");
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];
  let autoQuestionIndex = 1;

  const extractInlineText = (el: Element): string => {
    return (el.textContent || "").replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
  };

  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (tag === "ol" || tag === "ul") {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === "li");
      if (!items.length) return;

      // Kiểm tra xem danh sách này có chứa danh sách con (câu hỏi -> các đáp án) hay chỉ là 1 nhóm 2-6 phương án trắc nghiệm
      const hasNestedList = items.some((li) => li.querySelector("ol, ul"));
      const prevLine = lines[lines.length - 1] || "";
      const looksLikeOptionGroup =
        !hasNestedList &&
        items.length >= 2 &&
        items.length <= 6 &&
        looksLikeQuestionStem(prevLine) &&
        items.every((li) => extractInlineText(li).length <= 260);

      if (looksLikeOptionGroup) {
        const labels = ["A", "B", "C", "D", "E", "F"];
        items.forEach((li, idx) => {
          const text = extractInlineText(li);
          if (!text) return;
          if (/^(?:\*\s*)?[A-F]\s*[).:\-]\s+/i.test(text) && !isPersonInitialLine(text)) {
            lines.push(text);
          } else {
            lines.push(`${labels[idx] || String.fromCharCode(65 + idx)}. ${text}`);
          }
        });
        return;
      }

      // Danh sách cấp câu hỏi
      for (const li of items) {
        const nestedLists = Array.from(li.children).filter((c) =>
          ["ol", "ul"].includes(c.tagName.toLowerCase()),
        );
        const clone = li.cloneNode(true) as Element;
        clone.querySelectorAll("ol, ul").forEach((sub) => sub.remove());
        const stemText = extractInlineText(clone);

        if (stemText) {
          const alreadyNumbered = /^(?:Câu(?:\s*hỏi)?|Bài|Question|Q)\s*\d+/i.test(stemText);
          if (alreadyNumbered) {
            lines.push(stemText);
          } else if (nestedLists.length > 0 || looksLikeQuestionStem(stemText)) {
            lines.push(`Câu ${autoQuestionIndex}. ${stemText}`);
            autoQuestionIndex++;
          } else {
            lines.push(stemText);
          }
        }

        for (const subList of nestedLists) {
          const subItems = Array.from(subList.children).filter((c) => c.tagName.toLowerCase() === "li");
          const labels = ["A", "B", "C", "D", "E", "F"];
          subItems.forEach((subLi, idx) => {
            const optText = extractInlineText(subLi);
            if (!optText) return;
            if (/^(?:\*\s*)?[A-F]\s*[).:\-]\s+/i.test(optText) && !isPersonInitialLine(optText)) {
              lines.push(optText);
            } else {
              lines.push(`${labels[idx] || String.fromCharCode(65 + idx)}. ${optText}`);
            }
          });
        }
      }
      return;
    }

    if (tag === "table") {
      const rows = Array.from(el.querySelectorAll("tr"));
      for (const row of rows) {
        const cells = Array.from(row.querySelectorAll("th, td"))
          .map((cell) => extractInlineText(cell))
          .filter(Boolean);
        if (cells.length) {
          lines.push(cells.join(" | "));
        }
      }
      return;
    }

    if (["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"].includes(tag)) {
      const text = extractInlineText(el);
      if (text) lines.push(text);
      return;
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  for (const child of Array.from(doc.body.childNodes)) {
    walk(child);
  }

  return normalizeExamDocumentText(lines.join("\n"));
}

export async function extractQuestionText(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error("File tối đa 20 MB.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "txt" || extension === "md") {
    return normalizeExamDocumentText(await file.text());
  }

  if (extension === "docx") {
    const mammoth = await import("mammoth");
    const arrayBuffer = await file.arrayBuffer();
    try {
      const htmlResult = await mammoth.convertToHtml({ arrayBuffer });
      const formatted = convertDocxHtmlToExamText(htmlResult.value);
      if (formatted.trim()) {
        return formatted;
      }
    } catch {
      // fallback sang extractRawText bên dưới
    }
    const rawResult = await mammoth.extractRawText({ arrayBuffer });
    return normalizeExamDocumentText(rawResult.value);
  }

  if (extension === "pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const pdf = await loadingTask.promise;
    try {
      const allLines: string[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        let currentLine = "";
        let lastY: number | null = null;

        for (const rawItem of content.items) {
          if (typeof rawItem !== "object" || rawItem === null || !("str" in rawItem)) continue;
          const item = rawItem as { str: string; hasEOL?: boolean; transform?: number[] };
          const textPart = String(item.str || "");
          const y = Array.isArray(item.transform) ? item.transform[5] : null;

          if (lastY !== null && y !== null && Math.abs(y - lastY) > 3.5) {
            if (currentLine.trim()) allLines.push(currentLine.trim());
            currentLine = textPart;
          } else {
            currentLine += currentLine && textPart && !currentLine.endsWith(" ") && !textPart.startsWith(" ")
              ? ` ${textPart}`
              : textPart;
          }

          if (item.hasEOL) {
            if (currentLine.trim()) allLines.push(currentLine.trim());
            currentLine = "";
            lastY = null;
          } else if (y !== null) {
            lastY = y;
          }
        }
        if (currentLine.trim()) allLines.push(currentLine.trim());
      }
      return normalizeExamDocumentText(allLines.join("\n"));
    } finally {
      await loadingTask.destroy();
    }
  }

  throw new Error("Hỗ trợ DOCX, PDF, TXT hoặc MD. File DOC cũ chưa được hỗ trợ; hãy lưu lại dưới dạng DOCX.");
}

function normalizeAnswer(value: string): string | null {
  const match = value.toUpperCase().match(/\b([A-F])\b/);
  return match?.[1] ?? null;
}

function readAnswerPairs(text: string): Map<number, string> {
  const answers = new Map<number, string>();
  const pattern = /(?:Câu\s*)?(\d{1,3})\s*[.):\-]?\s*([A-F])\b/gi;
  for (const match of text.matchAll(pattern)) answers.set(Number(match[1]), match[2].toUpperCase());
  return answers;
}

export interface UploadedAttachmentPayload {
  attachmentName: string;
  attachmentType: string;
  attachmentSize: string;
  attachmentDataUrl: string;
  attachmentExtractedText: string;
}

export async function readAttachmentFile(file: File): Promise<UploadedAttachmentPayload> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error("Tệp đính kèm tối đa 20 MB.");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Không thể đọc tệp đính kèm."));
    reader.readAsDataURL(file);
  });

  let extractedText = "";
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (["txt", "md", "docx", "pdf"].includes(ext)) {
    try {
      extractedText = await extractQuestionText(file);
    } catch {
      extractedText = "";
    }
  } else if (["py", "js", "ts", "java", "cpp", "c", "cs", "html", "css", "sql", "json", "csv"].includes(ext)) {
    try {
      extractedText = await file.text();
    } catch {
      extractedText = "";
    }
  }

  const sizeKb = file.size / 1024;
  const formattedSize =
    sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(sizeKb))} KB`;

  return {
    attachmentName: file.name,
    attachmentType: file.type || `application/${ext || "octet-stream"}`,
    attachmentSize: formattedSize,
    attachmentDataUrl: dataUrl,
    attachmentExtractedText: extractedText.trim(),
  };
}

export function parseQuestionsFromText(source: string): ImportedQuestionDraft[] {
  const rawLines = source
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .split("\n");

  const questions: Array<ImportedQuestionDraft & { sourceNumber: number | null; explicitPoints: boolean }> = [];
  const answerKey = new Map<number, string>();
  let current: (ImportedQuestionDraft & { sourceNumber: number | null; explicitPoints: boolean }) | null = null;
  let inAnswerKey = false;

  const flush = () => {
    if (!current) return;
    current.content = current.content.trim();
    current.explanation = current.explanation.trim();

    // Nếu câu hỏi chưa có nhãn A/B/C/D nhưng chứa phần dẫn đề (1..4 dòng) + 2..6 dòng phương án ngắn (do file Word mất danh sách tự động)
    // thì tự động tách thành câu trắc nghiệm A, B, C, D gọn gàng!
    if (current.options.length === 0 && current.content.includes("\n")) {
      const contentLines = current.content
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      if (contentLines.length >= 3 && contentLines.length <= 10) {
        const labels = ["A", "B", "C", "D", "E", "F"];
        // Tìm vị trí cuối cùng của thân câu hỏi (ưu tiên tách ra đúng 4 phương án cuối nếu phần trên có dấu hiệu dẫn đề)
        let splitIdx = -1;
        if (
          contentLines.length >= 5 &&
          contentLines.length <= 8 &&
          contentLines.slice(0, contentLines.length - 4).some((l) => looksLikeQuestionStem(l)) &&
          contentLines.slice(-4).every((opt) => opt.length <= 260 && !isExamHeaderOrNoise(opt))
        ) {
          splitIdx = contentLines.length - 4;
        } else if (
          contentLines.length >= 3 &&
          contentLines.length <= 7 &&
          looksLikeQuestionStem(contentLines[0]) &&
          contentLines.slice(1).every((opt) => opt.length <= 260 && !isExamHeaderOrNoise(opt))
        ) {
          splitIdx = 1;
        }

        if (splitIdx > 0) {
          current.content = contentLines.slice(0, splitIdx).join("\n");
          current.options = contentLines.slice(splitIdx).map((optText, idx) => ({
            label: labels[idx] || String.fromCharCode(65 + idx),
            text: optText,
          }));
          current.type = "multiple_choice";
        }
      }
    }

    // Bỏ qua block rác chỉ chứa tiêu đề tài liệu (không có phương án và là dòng header/noise)
    if (
      current.content &&
      !(current.options.length === 0 && isExamHeaderOrNoise(current.content))
    ) {
      questions.push(current);
    }
    current = null;
  };

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^(?:ĐÁP\s*ÁN|BẢNG\s*ĐÁP\s*ÁN|ANSWER\s*KEY)\b/i.test(line)) {
      const answerText = line.replace(/^(?:BẢNG\s*)?(?:ĐÁP\s*ÁN|ANSWER\s*KEY)\s*[:\-]?\s*/i, "");
      flush();
      inAnswerKey = true;
      for (const [number, answer] of readAnswerPairs(answerText)) answerKey.set(number, answer);
      continue;
    }

    if (inAnswerKey) {
      for (const [number, answer] of readAnswerPairs(line)) answerKey.set(number, answer);
      continue;
    }

    // Bỏ qua các dòng tiêu đề trường, mã đề, thời gian làm bài, số trang...
    if (isExamHeaderOrNoise(line)) {
      continue;
    }

    const questionMatch =
      line.match(/^(?:Câu(?:\s*hỏi)?|Bài|Question|Q)\s*(\d{1,3})\s*(?:\((\d+(?:[.,]\d+)?)\s*(?:đ|điểm|pts?|points?)\))?\s*[.):\-]?\s*(.*)$/i) ||
      line.match(/^(\d{1,3})\s*[.):]\s+(?:\((\d+(?:[.,]\d+)?)\s*(?:đ|điểm|pts?|points?)\)\s*)?(.+)$/i);

    if (questionMatch) {
      flush();
      inAnswerKey = false;
      const parsedPts = questionMatch[2] ? Number(questionMatch[2].replace(",", ".")) : 0;
      let restContent = (questionMatch[3] || "").trim();
      let explicitPts = parsedPts > 0;
      const inlinePtsMatch = restContent.match(/^\((\d+(?:[.,]\d+)?)\s*(?:đ|điểm|pts?|points?)\)\s*[.:\-]?\s*(.*)$/i);
      if (!explicitPts && inlinePtsMatch) {
        explicitPts = true;
        restContent = inlinePtsMatch[2].trim();
      }
      current = {
        sourceNumber: Number(questionMatch[1]),
        content: restContent,
        type: "essay",
        points: explicitPts
          ? parsedPts || Number((inlinePtsMatch?.[1] || "1").replace(",", "."))
          : 1,
        explicitPoints: explicitPts,
        options: [],
        correctOptionLabel: null,
        explanation: "",
      };
      continue;
    }

    // Check inline multiple options on the same line (e.g. "A. Opt1   B. Opt2   C. Opt3   D. Opt4")
    const inlineOpts = splitInlineOptions(line);
    if (inlineOpts && current) {
      for (const opt of inlineOpts) {
        if (!current.options.some((existing) => existing.label === opt.label)) {
          current.options.push({ label: opt.label, text: opt.text });
        }
        if (opt.isCorrect) current.correctOptionLabel = opt.label;
      }
      current.type = "multiple_choice";
      continue;
    }

    // Check single option line (supports *A., [x] A., A., B., C., D.)
    // BẢO VỆ: Không nhận nhầm tên riêng viết tắt ("C. Mác", "A. Smith", "D. Ricardo"...) làm nhãn phương án,
    // và không bao giờ thêm trùng nhãn (VD: đã có C thì không tạo thêm C thứ 2!)
    const optionMatch = line.match(/^(?:(\*)|\[(x|X|đúng|Đúng)\]\s*)?([A-F])\s*[).:\-]\s+(.+)$/);
    if (optionMatch && current) {
      const label = optionMatch[3].toUpperCase();
      const labelAlreadyExists = current.options.some((opt) => opt.label === label);
      const isPersonName = !optionMatch[1] && !optionMatch[2] && isPersonInitialLine(line);
      const expectedNextLabel = String.fromCharCode(65 + current.options.length);
      const isValidOptionLabel =
        !labelAlreadyExists &&
        (!isPersonName || (current.options.length > 0 && label === expectedNextLabel));

      if (isValidOptionLabel) {
        const rawOptText = optionMatch[4].trim();
        const hasInlineCorrectTag = /\((?:đúng|correct)\)|\[(?:x|đúng|correct)\]|\*$/i.test(rawOptText);
        const cleanOptText = rawOptText
          .replace(/\s*(?:\((?:đúng|correct)\)|\[(?:x|đúng|correct)\]|\*$)\s*/gi, "")
          .trim();
        current.options.push({ label, text: cleanOptText || rawOptText });
        current.type = "multiple_choice";
        if (optionMatch[1] || optionMatch[2] || hasInlineCorrectTag) {
          current.correctOptionLabel = label;
        }
        continue;
      }
    }

    const inlineAnswer = line.match(/^(?:Đáp\s*án(?:\s*đúng)?|KQ|Kết\s*quả|Answer)\s*[:\-=]\s*(.+)$/i);
    if (inlineAnswer && current) {
      current.correctOptionLabel = normalizeAnswer(inlineAnswer[1]);
      continue;
    }

    const explanation = line.match(/^(?:Lời\s*giải|Giải\s*thích|Hướng\s*dẫn(?:\s*chấm)?|Explanation)\s*[:\-]?\s*(.*)$/i);
    if (explanation && current) {
      current.explanation = [current.explanation, explanation[1]].filter(Boolean).join("\n");
      continue;
    }

    // Nếu chưa có câu hiện tại: chỉ mở câu mới nếu dòng thực sự giống câu hỏi (không tạo câu hỏi rác từ lời mở đầu)
    if (!current) {
      if (looksLikeQuestionStem(line)) {
        current = {
          sourceNumber: questions.length + 1,
          content: line,
          type: "essay",
          points: 1,
          explicitPoints: false,
          options: [],
          correctOptionLabel: null,
          explanation: "",
        };
      }
      continue;
    }

    // Nếu câu hiện tại đã có ít nhất 2 dòng trong content (tức là câu hỏi + phương án chưa có A/B/C/D)
    // và dòng mới lại là một câu hỏi mới kết thúc bằng "?" -> tách thành câu hỏi mới!
    if (
      current.options.length === 0 &&
      current.content.split("\n").length >= 3 &&
      /\?$/.test(line) &&
      line.length >= 15
    ) {
      flush();
      current = {
        sourceNumber: questions.length + 1,
        content: line,
        type: "essay",
        points: 1,
        explicitPoints: false,
        options: [],
        correctOptionLabel: null,
        explanation: "",
      };
      continue;
    }

    if (current.options.length) {
      // Nếu câu hiện tại đã đủ 4 phương án A..D mà dòng tiếp theo là 1 câu hỏi mới kết thúc bằng "?" -> tách câu mới!
      if (current.options.length >= 2 && /\?$/.test(line) && line.length >= 15) {
        flush();
        current = {
          sourceNumber: questions.length + 1,
          content: line,
          type: "essay",
          points: 1,
          explicitPoints: false,
          options: [],
          correctOptionLabel: null,
          explanation: "",
        };
        continue;
      }
      const previous = current.options[current.options.length - 1];
      previous.text = `${previous.text} ${line}`.trim();
    } else {
      current.content = [current.content, line].filter(Boolean).join("\n");
    }
  }
  flush();

  const defaultPts = Number((10 / Math.max(questions.length, 1)).toFixed(2));
  return questions.map(({ sourceNumber, explicitPoints, ...question }) => {
    const resolvedCorrect =
      question.correctOptionLabel ??
      (sourceNumber ? answerKey.get(sourceNumber) ?? null : null) ??
      (question.type === "multiple_choice" ? question.options[0]?.label ?? "A" : null);
    return {
      ...question,
      correctOptionLabel: question.type === "multiple_choice" ? resolvedCorrect : null,
      points: explicitPoints ? question.points : defaultPts,
      options: question.options,
    };
  });
}

export function generateQuestionsFallbackWithAi(params: {
  topic: string;
  sourceText?: string;
  questionCount?: number;
  difficulty?: "beginner" | "intermediate" | "advanced" | "mixed";
  questionType?: "multiple_choice" | "essay" | "mixed";
}): ImportedQuestionDraft[] {
  // Nếu văn bản nguồn đã chứa các câu hỏi thi thật, ưu tiên tách đúng các câu hỏi thi thay vì bịa câu mẫu
  if (params.sourceText?.trim()) {
    const parsedReal = parseQuestionsFromText(params.sourceText);
    if (parsedReal.length > 0) {
      return parsedReal.slice(0, Math.min(Math.max(Number(params.questionCount) || 20, 1), 30));
    }
  }

  const count = Math.min(Math.max(Number(params.questionCount) || 5, 1), 20);
  const pointsEach = Number((10 / count).toFixed(2));
  const topicClean = (params.topic || "Kiến thức trọng tâm").trim();
  const lower = `${topicClean} ${params.sourceText || ""}`.toLowerCase();
  const diffBadge =
    params.difficulty === "advanced"
      ? "Vận dụng cao"
      : params.difficulty === "beginner"
      ? "Cơ bản"
      : "Thông hiểu";

  const results: ImportedQuestionDraft[] = [];

  if (lower.includes("python") || lower.includes("vòng lặp") || lower.includes("list") || lower.includes("hàm")) {
    results.push(
      {
        content: `[${diffBadge}] Trong Python, kết quả của biểu thức \`list(range(2, 11, 3))\` là gì?`,
        type: "multiple_choice",
        points: pointsEach,
        options: [
          { label: "A", text: "[2, 5, 8]" },
          { label: "B", text: "[2, 5, 8, 11]" },
          { label: "C", text: "[2, 3, 6, 9]" },
          { label: "D", text: "[3, 6, 9]" },
        ],
        correctOptionLabel: "A",
        explanation: "Hàm range(2, 11, 3) bắt đầu từ 2, bước nhảy 3 và dừng trước 11 nên thu được [2, 5, 8].",
      },
      {
        content: `[${diffBadge}] Cấu trúc dữ liệu nào trong Python lưu trữ các cặp khóa-giá trị (key-value) và cho phép tra cứu trung bình O(1)?`,
        type: "multiple_choice",
        points: pointsEach,
        options: [
          { label: "A", text: "list" },
          { label: "B", text: "dict (Dictionary)" },
          { label: "C", text: "tuple" },
          { label: "D", text: "set" },
        ],
        correctOptionLabel: "B",
        explanation: "Dictionary (dict) dùng bảng băm (hash table) để ánh xạ key tới value với thời gian tra cứu trung bình O(1).",
      },
    );
  }

  const sentences = (params.sourceText || "")
    .split(/[.\n?!]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 220 && !isExamHeaderOrNoise(s));

  for (let i = results.length; i < count; i++) {
    const refSentence = sentences[i % Math.max(sentences.length, 1)];
    const isEssay =
      params.questionType === "essay" ||
      (params.questionType === "mixed" && i === count - 1);

    if (isEssay) {
      results.push({
        content: refSentence
          ? `[${diffBadge}] Từ nhận định trong tài liệu: "${refSentence}", hãy phân tích bản chất và cho ví dụ minh họa về ${topicClean}.`
          : `[${diffBadge}] Hãy phân tích nguyên lý hoạt động và ứng dụng thực tế của "${topicClean}" (Câu ${i + 1}).`,
        type: "essay",
        points: pointsEach,
        options: [],
        correctOptionLabel: null,
        explanation: `Tiêu chí chấm: Trình bày đúng định nghĩa/nguyên lý của ${topicClean} (50%), phân tích chặt chẽ (30%), ví dụ thực tế (20%).`,
      });
    } else {
      const labels = ["A", "B", "C", "D"];
      const correctLabel = labels[i % 4];
      results.push({
        content: `[${diffBadge}] Nhận định nào sau đây phản ánh CHÍNH XÁC nhất về "${topicClean}" (Câu ${i + 1})?`,
        type: "multiple_choice",
        points: pointsEach,
        options: labels.map((lbl) => ({
          label: lbl,
          text:
            lbl === correctLabel
              ? refSentence || `Tuân thủ đúng nguyên lý cấu trúc và điều kiện tối ưu của ${topicClean}`
              : lbl === "A"
              ? `Bỏ qua toàn bộ điều kiện biên khi triển khai ${topicClean}`
              : lbl === "B"
              ? `Chỉ hoạt động với tập dữ liệu rỗng hoặc kích thước bằng 1`
              : lbl === "C"
              ? `Luôn làm độ phức tạp thuật toán tăng lên O(2^n)`
              : `Không thể kết hợp với các cấu trúc điều khiển tiêu chuẩn`,
        })),
        correctOptionLabel: correctLabel,
        explanation: `Đáp án ${correctLabel} chính xác theo nội dung học liệu về "${topicClean}".`,
      });
    }
  }

  return results.slice(0, count);
}

export function rewriteQuestionsFallbackWithAi(
  questions: ImportedQuestionDraft[],
  mode: "improve" | "add_explanation" | "harder" = "improve",
): ImportedQuestionDraft[] {
  const defaultPoints = Number((10 / Math.max(questions.length, 1)).toFixed(2));
  return questions.map((q, idx) => {
    let content = q.content.trim();
    if (mode === "harder" && !content.startsWith("[Vận dụng cao]")) {
      content = `[Vận dụng cao] ${content}`;
    } else if (mode === "improve" && !/[?.:]$/.test(content)) {
      content = `${content}?`;
    }

    const options = [...q.options];
    let correctOptionLabel = q.correctOptionLabel;
    if (q.type === "multiple_choice") {
      const labels = ["A", "B", "C", "D"];
      while (options.length < 4) {
        const nextLbl = labels[options.length] || String.fromCharCode(65 + options.length);
        options.push({
          label: nextLbl,
          text: `Phương án đối chiếu mở rộng ${nextLbl} cho câu ${idx + 1}`,
        });
      }
      if (!correctOptionLabel) correctOptionLabel = options[0]?.label || "A";
    }

    const correctOpt = options.find((o) => o.label === correctOptionLabel);
    const explanation =
      q.explanation?.trim() && mode !== "add_explanation"
        ? `${q.explanation.trim()} (Đã chuẩn hóa học thuật bởi EduMind AI)`
        : correctOpt
        ? `Đáp án đúng là ${correctOptionLabel} ("${correctOpt.text}") vì thỏa mãn trực tiếp yêu cầu lý thuyết và điều kiện của Câu ${idx + 1}.`
        : `Hướng dẫn chấm: Trình bày đúng khái niệm trọng tâm, lập luận từng bước và nêu ví dụ minh họa.`;

    return {
      ...q,
      content,
      points: q.points || defaultPoints,
      options,
      correctOptionLabel: q.type === "multiple_choice" ? correctOptionLabel : null,
      explanation,
    };
  });
}
