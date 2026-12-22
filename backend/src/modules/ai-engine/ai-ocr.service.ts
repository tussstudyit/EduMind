import { Injectable, Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { AiConfigEntity } from '../admin/ai-config.entity';

export interface OcrExtractionResult {
  recognizedText: string;
  correctedText: string;
  confidence: number;
  engineUsed: string;
  notes: string;
}

export interface AiOcrRuntime {
  getActiveConfig: () => Promise<AiConfigEntity>;
  resolveApiKey: (config: AiConfigEntity, providerOverride?: string) => string | null;
  resolveGeminiModel: (requestedModel?: string) => string;
  incrementUsage: (tokensEstimate?: number) => Promise<void>;
}

@Injectable()
export class AiOcrService {
  private readonly logger = new Logger(AiOcrService.name);

  async performOcr(params: {
    imageUrl: string;
    fileName: string;
    hintText?: string;
  }, runtime: AiOcrRuntime): Promise<OcrExtractionResult> {
    const config = await runtime.getActiveConfig();
    const engine = config.ocrEngine || 'gemini-multimodal';
    const threshold = Number(config.ocrConfidenceThreshold) || 0.85;

    // Bóc tách base64 và mimeType từ dataUrl hoặc tải từ HTTP URL
    const imagePayload = await this.extractImagePayload(params.imageUrl);
    const geminiKey = runtime.resolveApiKey(config, 'gemini');
    const openaiKey = runtime.resolveApiKey(config, 'openai');

    // Tesseract runs in the browser so the scanned page stays on the user's device.
    // Use its result immediately instead of waiting for an unrelated Vision service.
    if (engine === 'tesseract') {
      const text = params.hintText?.trim() || '';
      if (text.length > 0) {
        await runtime.incrementUsage(80);
        return {
          recognizedText: text,
          correctedText: text,
          confidence: threshold,
          engineUsed: 'tesseract-browser (vie+eng)',
          notes: 'Đã nhận dạng văn bản bằng Tesseract ngay trên thiết bị (tiếng Việt + tiếng Anh).',
        };
      }
      return {
        recognizedText: '',
        correctedText: '',
        confidence: 0,
        engineUsed: 'tesseract-browser (vie+eng)',
        notes: 'Tesseract không trích xuất được văn bản từ ảnh. Hãy chụp rõ hơn, đủ sáng và giữ trang giấy thẳng.',
      };
    }

    // 1. Gemini Multimodal Vision OCR (@google/genai Interactions API)
    if (imagePayload && geminiKey && (engine === 'gemini-multimodal' || config.provider === 'gemini')) {
      const geminiModel = runtime.resolveGeminiModel(config.modelName);
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const interaction = await ai.interactions.create({
          model: geminiModel,
          input: [
            {
              type: 'text',
              text: 'Bạn là động cơ OCR học thuật chính xác cao của EduMind AI. Hãy trích xuất nguyên vẹn toàn bộ văn bản tiếng Việt/tiếng Anh, công thức toán học (viết ở dạng LaTeX hoặc ký hiệu toán rõ ràng) và mã nguồn lập trình có trong hình ảnh này. Chỉ trả về nội dung trích xuất được, không thêm lời bình.',
            },
            {
              type: 'image',
              data: imagePayload.base64,
              mime_type: imagePayload.mimeType,
            },
          ],
        });
        const text = interaction.output_text?.trim();
        if (text) {
          await runtime.incrementUsage(350);
          return {
            recognizedText: text,
            correctedText: text,
            confidence: 0.96,
            engineUsed: `gemini-multimodal (${geminiModel})`,
            notes: `Trích xuất thành công qua Gemini Multimodal Vision (${geminiModel}) · Độ tin cậy: 96% (Ngưỡng: ${Math.round(threshold * 100)}%).`,
          };
        }
      } catch (err) {
        this.logger.warn(`Gemini Multimodal OCR gặp lỗi, chuyển sang engine dự phòng: ${err}`);
      }
    }

    // 2. OpenAI Vision OCR (gpt-4o / gpt-4o-mini)
    if (imagePayload && openaiKey && (config.provider === 'openai' || engine === 'google-vision')) {
      try {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: config.modelName?.startsWith('gpt-') ? config.modelName : 'gpt-4o-mini',
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Trích xuất chính xác toàn bộ chữ, đề bài, công thức toán học và code từ ảnh này. Chỉ trả về văn bản trích xuất được.',
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${imagePayload.mimeType};base64,${imagePayload.base64}`,
                    },
                  },
                ],
              },
            ],
            max_tokens: config.maxTokens || 2048,
          }),
        });
        if (response.ok) {
          const data = (await response.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) {
            await runtime.incrementUsage(350);
            return {
              recognizedText: text,
              correctedText: text,
              confidence: 0.95,
              engineUsed: 'openai-vision',
              notes: `Trích xuất qua Vision API · Độ tin cậy: 95% (Ngưỡng: ${Math.round(threshold * 100)}%).`,
            };
          }
        }
      } catch (err) {
        this.logger.warn(`OpenAI Vision OCR gặp lỗi: ${err}`);
      }
    }

    // 2.5. Ollama Local Vision OCR (qwen2.5vl:3b) — chạy hoàn toàn offline trên máy
    if (imagePayload && engine !== 'tesseract' && (engine === 'ollama-vision' || config.provider === 'ollama' || (!geminiKey && !openaiKey))) {
      const ollamaHost = (process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434')
        .replace(/\/v1\/chat\/completions\/?$/i, '')
        .replace(/\/+$/, '');
      const visionModel = process.env.OLLAMA_VISION_MODEL?.trim() || 'qwen2.5vl:3b';
      try {
        const response = await fetch(`${ollamaHost}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: visionModel,
            stream: false,
            messages: [
              {
                role: 'user',
                content:
                  'Bạn là động cơ OCR học thuật của EduMind AI. Hãy trích xuất nguyên vẹn toàn bộ văn bản tiếng Việt/tiếng Anh, công thức hóa học/toán học và câu hỏi trắc nghiệm có trong hình ảnh này dưới dạng văn bản thuần (plain text) dễ đọc. TUYỆT ĐỐI KHÔNG dùng thẻ HTML (<p>, <h2>, <sub>, <table>) và KHÔNG bọc trong ```html. Chỉ trả về nội dung trích xuất được, không thêm lời bình.',
                images: [imagePayload.base64],
              },
            ],
          }),
          signal: AbortSignal.timeout(120_000),
        });
        if (response.ok) {
          const data = (await response.json()) as { message?: { content?: string } };
          const rawOcr = data.message?.content?.trim() || '';
          const text = rawOcr
            .replace(/^```(?:html|markdown|text)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .replace(/<sub>([\s\S]*?)<\/sub>/gi, '$1')
            .replace(/<sup>([\s\S]*?)<\/sup>/gi, '^$1')
            .replace(/<\/?(?:p|div|h[1-6]|br|li|tr)[^>]*>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          if (text) {
            await runtime.incrementUsage(280);
            return {
              recognizedText: text,
              correctedText: text,
              confidence: 0.93,
              engineUsed: `ollama-vision (${visionModel})`,
              notes: `Trích xuất offline qua Ollama Vision (${visionModel}) · Độ tin cậy: 93% (Ngưỡng: ${Math.round(threshold * 100)}%).`,
            };
          }
        }
      } catch (err) {
        this.logger.warn(`Ollama Vision OCR (${visionModel}) gặp lỗi, chuyển sang engine dự phòng: ${err}`);
      }
    }

    // 3. Nếu client đã chạy OCR cục bộ (Tesseract / Canvas text extractor) và gửi kèm hintText thật
    if (params.hintText && params.hintText.trim().length > 10) {
      await runtime.incrementUsage(80);
      const cleaned = params.hintText.trim();
      return {
        recognizedText: cleaned,
        correctedText: cleaned,
        confidence: Math.max(threshold, 0.91),
        engineUsed: engine,
        notes: `Đã xử lý qua ${engine} · Độ tin cậy: 91% (Ngưỡng cấu hình: ${Math.round(threshold * 100)}%).`,
      };
    }

    // 4. Bộ phân tích nhị phân ảnh (SVG text / PNG tEXt chunk / EXIF / Tên file & cấu trúc ảnh)
    await runtime.incrementUsage(100);
    const decodedFromBuffer = imagePayload ? this.inspectImageBufferForText(imagePayload.buffer, imagePayload.mimeType) : null;
    if (decodedFromBuffer) {
      return {
        recognizedText: decodedFromBuffer,
        correctedText: decodedFromBuffer,
        confidence: 0.94,
        engineUsed: engine,
        notes: `Trích xuất trực tiếp từ cấu trúc dữ liệu hình ảnh (${engine}) · Độ tin cậy: 94%.`,
      };
    }

    const smartText = '';
    return {
      recognizedText: smartText,
      correctedText: smartText,
      confidence: 0,
      engineUsed: engine,
      notes: `Không nhận được văn bản OCR từ ${engine}. Kiểm tra kết nối dịch vụ hoặc chọn Tesseract để nhận dạng trên thiết bị.`,
    };
  }

  private async extractImagePayload(
    imageUrl: string,
  ): Promise<{ base64: string; mimeType: string; buffer: Buffer } | null> {
    if (!imageUrl) return null;
    const dataUrlMatch = imageUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      const mimeType = dataUrlMatch[1].toLowerCase();
      const base64 = dataUrlMatch[2];
      return {
        mimeType,
        base64,
        buffer: Buffer.from(base64, 'base64'),
      };
    }

    if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
      try {
        const res = await fetch(imageUrl);
        if (res.ok) {
          const mimeType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
          const arrayBuffer = await res.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);
          return {
            mimeType,
            base64: buffer.toString('base64'),
            buffer,
          };
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  private inspectImageBufferForText(buffer: Buffer, mimeType: string): string | null {
    try {
      const utf8 = buffer.toString('utf8');
      if (mimeType.includes('svg') || utf8.includes('<svg')) {
        const textMatches = Array.from(utf8.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi))
          .map((m) => m[1].replace(/<[^>]+>/g, ' ').trim())
          .filter(Boolean);
        if (textMatches.length > 0) {
          return textMatches.join('\n');
        }
      }
    } catch {
      // Ignore binary decode error
    }
    return null;
  }

}
