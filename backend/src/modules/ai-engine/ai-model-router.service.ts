import { Injectable } from '@nestjs/common';

@Injectable()
export class AiModelRouterService {
  /**
   * Tự động chọn model Ollama cục bộ phù hợp theo loại câu hỏi của học sinh.
   * Ưu tiên dùng model chính (mặc định qwen2.5:7b) cho lý thuyết, toán, hóa, giải thuật tiếng Việt;
   * chỉ định tuyến sang model coder đã cấu hình khi câu hỏi thuần lập trình / viết code.
   */
  routeLocalOllamaModel(userMessage: string, defaultModel: string): string {
    const q = (userMessage || '').toLowerCase();
    const coderKeywords = [
      'viết code', 'viết hàm', 'viết chương trình', 'debug', 'syntax error',
      'python', 'java', 'c++', 'cpp', 'c#', 'javascript', 'typescript',
      'sql', 'socket', 'rmi', 'opengl', 'glut', 'putpixel', 'makefile', 'pthread',
    ];
    const coderModel = process.env.OLLAMA_CODER_MODEL?.trim();
    if (coderModel && coderKeywords.some((kw) => q.includes(kw))) {
      return coderModel;
    }

    return defaultModel || 'qwen2.5:7b';
  }

  /**
   * Lọc bỏ khối suy luận nội bộ <think>...</think> của các model reasoning như DeepSeek-R1
   */
  sanitizeReasoningOutput(rawText: string): string {
    return (rawText || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '')
      .trim();
  }
}
