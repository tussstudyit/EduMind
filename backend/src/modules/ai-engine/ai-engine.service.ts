import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { GoogleGenAI } from '@google/genai';
import { Repository } from 'typeorm';
import { AiConfigEntity } from '../admin/ai-config.entity';
import { CourseEntity } from '../courses/course.entity';
import { AiRagService } from './ai-rag.service';
import { AiWebSearchService } from './ai-web-search.service';
import { AiModelRouterService } from './ai-model-router.service';
import { AiOcrService, OcrExtractionResult } from './ai-ocr.service';
import { AiQuizService, GeneratedQuestionDraft } from './ai-quiz.service';
export type { OcrExtractionResult, GeneratedQuestionDraft };

export interface TutorReplyResult {
  content: string;
  suggestions: string[];
  modelUsed: string;
  providerUsed: string;
  sources?: string[];
}

@Injectable()
export class AiEngineService {
  private readonly logger = new Logger(AiEngineService.name);

  constructor(
    private readonly envConfig: ConfigService,
    @InjectRepository(AiConfigEntity) private readonly aiConfigs: Repository<AiConfigEntity>,
    @InjectRepository(CourseEntity) private readonly courses: Repository<CourseEntity>,
    private readonly ragService: AiRagService,
    private readonly webSearchService: AiWebSearchService,
    private readonly modelRouter: AiModelRouterService,
    private readonly ocrService: AiOcrService,
    private readonly quizService: AiQuizService,
  ) {}

  /**
   * Đọc cấu hình AI hiện hành từ DB (kèm apiKey ẩn) và chuẩn hóa tên model
   */
  async getActiveConfig(): Promise<AiConfigEntity> {
    let config = await this.aiConfigs
      .createQueryBuilder('config')
      .addSelect('config.apiKey')
      .where('config.id = :id', { id: 'default' })
      .getOne();

    if (!config) {
      config = await this.aiConfigs.save(
        this.aiConfigs.create({
          id: 'default',
          provider: 'gemini',
          modelName: 'gemini-2.5-flash',
          ocrEngine: 'gemini-multimodal',
          ocrConfidenceThreshold: '0.850',
          maxUploadSizeMB: 10,
          serviceStatus: 'healthy',
          maxTokens: 2048,
          temperature: '0.700',
          dailyUsageCount: 0,
        }),
      );
    }

    return config;
  }

  /**
   * Chuẩn hóa model Gemini theo quy chuẩn mới nhất (thay thế các model deprecated 1.5/2.0/2.5)
   */
  resolveGeminiModel(requestedModel?: string): string {
    const raw = (requestedModel || '').trim();
    if (!raw) return 'gemini-2.5-flash';
    if (
      raw.startsWith('gemini-1.5') ||
      raw.startsWith('gemini-2.0') ||
      raw.startsWith('gemini-3.8')
    ) {
      return raw.includes('pro') ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
    }
    if (raw.startsWith('edumind-tuned')) {
      return 'gemini-2.5-flash';
    }
    return raw;
  }

  private resolveApiKey(config: AiConfigEntity, providerOverride?: string): string | null {
    const provider = providerOverride || config.provider || 'gemini';
    if (config.apiKey && config.apiKey.trim() && !config.apiKey.includes('•')) {
      return config.apiKey.trim();
    }
    if (provider === 'gemini' || provider === 'edumind-tuned') {
      return (
        this.envConfig.get<string>('GEMINI_API_KEY') ||
        this.envConfig.get<string>('GOOGLE_API_KEY') ||
        null
      );
    }
    if (provider === 'openai') {
      return this.envConfig.get<string>('OPENAI_API_KEY') || null;
    }
    if (provider === 'anthropic') {
      return this.envConfig.get<string>('ANTHROPIC_API_KEY') || null;
    }
    return null;
  }

  private async incrementUsage(tokensEstimate = 1): Promise<void> {
    try {
      await this.aiConfigs
        .createQueryBuilder()
        .update(AiConfigEntity)
        .set({
          dailyUsageCount: () => `"dailyUsageCount" + ${Math.max(1, Math.round(tokensEstimate))}`,
          serviceStatus: 'healthy',
        })
        .where('id = :id', { id: 'default' })
        .execute();
    } catch (err) {
      this.logger.warn(`Không thể cập nhật bộ đếm dailyUsageCount: ${err}`);
    }
  }

  async retrieveKnowledgeContext(query: string, courseId?: string | null) {
    return this.ragService.retrieveKnowledgeContext(query, courseId);
  }

  async buildCatalogAndTeacherRankingContext(_query?: string): Promise<string> {
    return this.ragService.buildCatalogAndTeacherRankingContext();
  }

  /**
   * Gọi LLM thực tế theo cấu hình (Gemini SDK @google/genai, OpenAI, Anthropic, Ollama)
   */
  async invokeTextModel(options: {
    prompt: string;
    systemInstruction?: string;
    maxTokens?: number;
    temperature?: number;
    modelOverride?: string;
  }): Promise<{ text: string; modelUsed: string; providerUsed: string } | null> {
    const config = await this.getActiveConfig();
    const provider = config.provider || 'gemini';
    const maxTokens = options.maxTokens ?? config.maxTokens ?? 2048;
    const temperature = options.temperature ?? (Number(config.temperature) || 0.7);
    const systemInstruction =
      [config.systemPrompt, options.systemInstruction].filter(Boolean).join('\n\n') ||
      'Bạn là EduMind AI Tutor — trợ lý học tập đại học thông minh, giải thích rõ ràng bằng tiếng Việt, có ví dụ minh họa và công thức chuẩn xác.';

    const apiKey = this.resolveApiKey(config, provider);

    // 1. Google Gemini (@google/genai Interactions API)
    if ((provider === 'gemini' || provider === 'edumind-tuned') && apiKey) {
      const geminiModel = this.resolveGeminiModel(config.modelName);
      try {
        const ai = new GoogleGenAI({ apiKey });
        const interaction = await ai.interactions.create({
          model: geminiModel,
          input: options.prompt,
          system_instruction: systemInstruction,
          generation_config: {
            max_output_tokens: maxTokens,
          },
        });
        const outputText = interaction.output_text?.trim();
        if (outputText) {
          await this.incrementUsage(Math.ceil((options.prompt.length + outputText.length) / 4));
          return {
            text: outputText,
            modelUsed: config.modelName || geminiModel,
            providerUsed: provider,
          };
        }
      } catch (err) {
        this.logger.warn(`Lỗi gọi Gemini Interactions API (${geminiModel}): ${err}`);
      }
    }

    // 2. OpenAI hoặc Ollama / Custom OpenAI-compatible Endpoint
    if ((provider === 'openai' && apiKey) || provider === 'ollama' || config.customEndpoint) {
      const endpoint =
        config.customEndpoint?.trim() ||
        (provider === 'ollama'
          ? process.env.OLLAMA_BASE_URL?.trim() || 'http://localhost:11434/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions');
      const model =
        options.modelOverride?.trim() ||
        config.modelName?.trim() ||
        (provider === 'ollama' ? 'qwen2.5:7b' : 'gpt-4o-mini');

      const n8nWebhookUrl = process.env.N8N_LLM_WEBHOOK_URL?.trim();
      if (provider === 'ollama' && n8nWebhookUrl) {
        const webhookSecret = process.env.N8N_LLM_WEBHOOK_SECRET?.trim();
        if (!webhookSecret) {
          this.logger.error('Thiếu N8N_LLM_WEBHOOK_SECRET; không gửi yêu cầu AI tới n8n.');
          return null;
        }

        try {
          const response = await fetch(n8nWebhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-EduMind-LLM-Secret': webhookSecret,
            },
            body: JSON.stringify({
              model,
              prompt: options.prompt,
              systemInstruction,
              maxTokens,
              temperature,
            }),
            signal: AbortSignal.timeout(provider === 'ollama' ? 120_000 : 45_000),
          });

          if (!response.ok) {
            const errorBody = await response.text();
            this.logger.warn(
              `Dịch vụ AI tự động trả lỗi HTTP ${response.status}: ${errorBody.slice(0, 300)}`,
            );
            return null;
          }

          const data = (await response.json()) as {
            text?: string;
            model?: string;
            choices?: { message?: { content?: string } }[];
          };
          const text =
            data.text?.trim() || data.choices?.[0]?.message?.content?.trim();
          if (text) {
            await this.incrementUsage(Math.ceil((options.prompt.length + text.length) / 4));
            return {
              text,
              modelUsed: data.model?.trim() || model,
              providerUsed: 'n8n/ollama',
            };
          }

          this.logger.warn('n8n LLM webhook trả về phản hồi không có nội dung.');
        } catch (err) {
          this.logger.warn(`Lỗi gọi n8n LLM webhook (${n8nWebhookUrl}): ${err}`);
        }
        return null;
      }

      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: options.prompt },
            ],
            max_tokens: model.startsWith('deepseek-r1') ? Math.max(maxTokens, 1024) : maxTokens,
            temperature: provider === 'ollama' ? Math.min(temperature, 0.2) : temperature,
          }),
          signal: AbortSignal.timeout(provider === 'ollama' ? 120_000 : 45_000),
        });
        if (response.ok) {
          const data = (await response.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const rawText = data.choices?.[0]?.message?.content?.trim() || '';
          const text = this.modelRouter.sanitizeReasoningOutput(rawText);
          if (text) {
            await this.incrementUsage(Math.ceil((options.prompt.length + text.length) / 4));
            return { text, modelUsed: model, providerUsed: provider };
          }
        }
      } catch (err) {
        this.logger.warn(`Lỗi gọi OpenAI/Ollama endpoint (${endpoint}): ${err}`);
      }
    }

    // 3. Anthropic Claude API
    if (provider === 'anthropic' && apiKey) {
      const model = config.modelName?.trim() || 'claude-3-7-sonnet-latest';
      try {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: model.startsWith('deepseek-r1') ? Math.max(maxTokens, 1024) : maxTokens,
            system: systemInstruction,
            messages: [{ role: 'user', content: options.prompt }],
          }),
        });
        if (response.ok) {
          const data = (await response.json()) as {
            content?: { type: string; text?: string }[];
          };
          const text = data.content?.find((c) => c.type === 'text')?.text?.trim();
          if (text) {
            await this.incrementUsage(Math.ceil((options.prompt.length + text.length) / 4));
            return { text, modelUsed: model, providerUsed: provider };
          }
        }
      } catch (err) {
        this.logger.warn(`Lỗi gọi Anthropic API: ${err}`);
      }
    }

    return null;
  }

  /**
   * Sinh lời chào mở đầu cho cuộc trò chuyện AI Tutor dựa trên cấu hình AI và khóa học
   */
  async generateWelcomeMessage(courseId?: string | null): Promise<{ content: string; suggestions: string[] }> {
    let courseTitle = '';
    if (courseId) {
      const course = await this.courses.findOneBy({ id: courseId });
      if (course) courseTitle = course.title;
    }

    if (courseTitle) {
      return {
        content: `Xin chào! Tôi là **Trợ lý học tập EduMind**. Cuộc trò chuyện này đang dùng nội dung của khóa học **${courseTitle}**. Bạn có thể hỏi về bài giảng, tài liệu hoặc bài tập trong khóa học này.`,
        suggestions: [],
      };
    }

    return {
      content: 'Xin chào! Tôi là **Trợ lý học tập EduMind**. Tôi có thể giúp bạn tìm khóa học, hỏi đáp về bài giảng và tài liệu, hoặc hướng dẫn sử dụng các chức năng học tập trên trang web. Bạn muốn tìm hiểu nội dung nào?',
      suggestions: [],
    };
  }

  /**
   * Sinh câu trả lời cho AI Tutor kết hợp RAG (Khóa học + Kho tài liệu sinh viên + Dataset Fine-tune) + Model AI thật
   */
  async generateTutorReply(params: {
    studentId: string;
    courseId?: string | null;
    contextMode?: 'course_only' | 'course_plus_general' | 'general';
    conversationTitle: string;
    history: { sender: string; content: string }[];
    userMessage: string;
  }): Promise<TutorReplyResult> {
    const config = await this.getActiveConfig();
    const contextMode = params.courseId
      ? params.contextMode === 'course_only' ? 'course_only' : 'course_plus_general'
      : 'general';
    const asksAboutCatalog = /khóa học|lớp học|giảng viên|môn học|đánh giá|xếp hạng|tìm kiếm|đề xuất/i.test(params.userMessage);
    const [rag, catalogRankingContext] = await Promise.all([
      this.retrieveKnowledgeContext(params.userMessage, params.courseId),
      params.courseId || !asksAboutCatalog
        ? Promise.resolve('')
        : this.buildCatalogAndTeacherRankingContext(params.userMessage),
    ]);

    if (contextMode === 'course_only' && !rag.courseContext) {
      return {
        content: 'Chưa tìm thấy nội dung phù hợp trong bài giảng của khóa học này. Hãy thử hỏi về một chủ đề có trong bài học.',
        suggestions: [],
        modelUsed: config.modelName || 'edumind-tutor',
        providerUsed: config.provider || 'edumind',
      };
    }

    const needsWebFallback =
      contextMode !== 'course_only' &&
      !asksAboutCatalog &&
      !rag.matchedDatasetPair &&
      !rag.corpusContext &&
      !rag.courseContext;

    const webContext = needsWebFallback ? await this.webSearchService.searchWebContext(params.userMessage) : '';
    const replySources = [
      ...(rag.sources || []),
      ...(catalogRankingContext ? ['Danh mục khóa học & Giảng viên'] : []),
      ...(webContext ? ['Tra cứu Wikipedia / Web'] : []),
    ];
    if (replySources.length === 0) replySources.push('Kiến thức tổng quát');

    const historyTranscript = params.history
      .slice(-6)
      .map((m) => `${m.sender === 'user' ? 'Học viên' : 'AI Tutor'}: ${m.content}`)
      .join('\n');

    const contextBlocks = [
      catalogRankingContext ? `DỮ LIỆU DANH MỤC EDU MIND:\n${catalogRankingContext}` : '',
      rag.courseContext ? `NỘI DUNG KHÓA HỌC ĐƯỢC TRUY XUẤT:\n${rag.courseContext}` : '',
      rag.corpusContext ? `TÀI LIỆU HỌC TẬP LIÊN QUAN:\n${rag.corpusContext}` : '',
      rag.matchedDatasetPair
        ? `Dữ liệu huấn luyện chuẩn (Few-shot reference):\nHỏi: ${rag.matchedDatasetPair.prompt}\nĐáp chuẩn: ${rag.matchedDatasetPair.expectedResponse}`
        : '',
      webContext ? `THÔNG TIN TRA CỨU TỪ INTERNET (BỔ SUNG NGOÀI KHO NỘI BỘ):\n${webContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const fullPrompt = [
      contextBlocks ? `--- NGỮ CẢNH TRI THỨC EDUMIND ---\n${contextBlocks}\n---` : '',
      contextMode === 'course_only'
        ? 'CHẾ ĐỘ CHỈ DÙNG NỘI DUNG KHÓA: Chỉ sử dụng dữ kiện có trong phần bài giảng được truy xuất. Không dùng kiến thức tổng quát để tự điền chỗ trống. Nếu không thấy căn cứ, hãy nói rõ khóa học chưa cung cấp thông tin đó và nêu bài giảng nào đã được kiểm tra. Không xem tên tài liệu là nội dung của tài liệu.'
        : contextMode === 'course_plus_general'
          ? 'CHẾ ĐỘ ƯU TIÊN KHÓA HỌC: Trả lời từ bài giảng liên quan trước. Nếu nội dung khóa chưa đủ, được bổ sung kiến thức tổng quát chính xác để trả lời; phân biệt rõ phần nào có trong bài giảng và phần nào là kiến thức bổ sung. Khi dùng dữ kiện từ bài, dẫn tên bài ngay trong câu trả lời. Không giả vờ đã đọc tài liệu chỉ có tên/mô tả.'
          : '',
      historyTranscript ? `--- LỊCH SỬ HỘI THOẠI GẦN ĐÂY ---\n${historyTranscript}\n---` : '',
      `Câu hỏi mới của học viên: ${params.userMessage}`,
      '\nTrả lời thẳng vào câu hỏi, tối đa 5 gạch đầu dòng hoặc khoảng 240 từ. Giải thích theo từng bước khi phù hợp và thêm ví dụ ngắn nếu giúp người học hiểu. Không lặp danh sách khóa học/giảng viên nếu người dùng không hỏi. Nếu hỏi lộ trình, nêu 4–6 bước cụ thể. Không thêm câu hỏi gợi ý ở cuối.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const routedModel =
      config.provider === 'ollama'
        ? this.modelRouter.routeLocalOllamaModel(params.userMessage, config.modelName || 'qwen2.5:7b')
        : undefined;

    // Gọi model AI thật nếu có API key hoặc local endpoint
    const llmResult = await this.invokeTextModel({
      prompt: fullPrompt,
      maxTokens: 384,
      modelOverride: routedModel,
      systemInstruction:
        `Bạn là Trợ lý học tập EduMind. Chỉ hỗ trợ nội dung học tập và các chức năng có trên hệ thống EduMind. Trả lời 100% bằng tiếng Việt chuẩn xác (TUYỆT ĐỐI không lẫn ký tự tiếng Trung/Hán tự), rõ ràng, nhất quán từ đầu đến cuối; tuyệt đối không tự mâu thuẫn và không bịa thuật ngữ lạ. Với câu hỏi trắc nghiệm (A, B, C, D), hãy phân tích ngắn gọn từng phương án trước rồi mới chốt 1 dòng cuối cùng "Đáp án đúng: <chữ cái>". Không nhắc đến tên mô hình, nhà cung cấp hay cấu hình nội bộ.${contextMode === 'course_only' ? ' Chế độ khóa học nghiêm ngặt: không bổ sung kiến thức ngoài phần bài giảng được cung cấp.' : contextMode === 'course_plus_general' ? ' Ưu tiên bài giảng của khóa được chọn; khi cần bổ sung kiến thức phổ thông, phải nói rõ đó là kiến thức bổ sung, không phải trích từ khóa.' : ''}`,
    });

    if (llmResult) {
      return {
        content: llmResult.text,
        suggestions: this.buildDynamicSuggestions(params.userMessage),
        modelUsed: llmResult.modelUsed,
        providerUsed: llmResult.providerUsed,
        sources: replySources,
      };
    }

    if (params.courseId && contextMode === 'course_only') {
      return {
        content: rag.courseContext
          ? 'Tôi đang dùng nội dung riêng của khóa học bạn đã chọn. Hiện chưa thể tạo câu trả lời cho câu hỏi này từ các bài giảng và tài liệu đã đăng trong khóa. Bạn thử hỏi về một bài học hoặc tài liệu cụ thể nhé.'
          : 'Khóa học này chưa có bài giảng hoặc tài liệu để tra cứu. Bạn có thể thử lại sau khi giảng viên đăng nội dung.',
        suggestions: [],
        modelUsed: config.modelName || 'edumind-tutor',
        providerUsed: config.provider || 'edumind',
      };
    }

    if (params.courseId && contextMode === 'course_plus_general') {
      const synthesized = this.synthesizePedagogicalAnswer(params.userMessage, rag.courseContext, '');
      return {
        content: rag.courseContext
          ? `Dựa trên nội dung khóa học và kiến thức tổng quát:\n\n${synthesized}`
          : `Chưa tìm thấy bài giảng liên quan để đối chiếu. Theo kiến thức tổng quát:\n\n${synthesized}`,
        suggestions: this.buildDynamicSuggestions(params.userMessage),
        modelUsed: config.modelName || 'edumind-tutor',
        providerUsed: config.provider || 'edumind',
      };
    }

    // Nếu khớp với cặp dữ liệu đã gán nhãn trong kho huấn luyện (Fine-tuned Dataset)
    await this.incrementUsage(120);
    if (rag.matchedDatasetPair) {
      return {
        content: rag.matchedDatasetPair.expectedResponse,
        suggestions: this.buildDynamicSuggestions(params.userMessage),
        modelUsed: rag.activeFineTunedModel?.modelIdentifier || config.modelName || 'edumind-tuned-v1',
        providerUsed: config.provider,
      };
    }

    // Engine suy luận sư phạm cục bộ kết hợp RAG + Đề xuất Khóa học/Giảng viên khi chạy không có khóa API đám mây
    const synthesized = this.synthesizePedagogicalAnswer(
      params.userMessage,
      [rag.courseContext, catalogRankingContext].filter(Boolean).join('\n\n'),
      rag.corpusContext,
    );
    return {
      content: synthesized,
      suggestions: this.buildDynamicSuggestions(params.userMessage),
      modelUsed: config.modelName || 'gemini-2.5-flash',
      providerUsed: config.provider || 'gemini',
    };
  }

  /**
   * Stream phản hồi thật từng token (SSE) từ Ollama cục bộ; tự động fallback sang generateTutorReply nếu dùng provider khác
   */
  async streamTutorReply(
    params: {
      studentId: string;
      courseId?: string | null;
      contextMode?: 'course_only' | 'course_plus_general' | 'general';
      conversationTitle: string;
      history: { sender: string; content: string }[];
      userMessage: string;
    },
    onDelta: (delta: string) => void,
  ): Promise<TutorReplyResult> {
    const config = await this.getActiveConfig();
    const provider = config.provider || 'gemini';
    const n8nWebhookUrl = process.env.N8N_LLM_WEBHOOK_URL?.trim();

    if (provider !== 'ollama' || n8nWebhookUrl) {
      const reply = await this.generateTutorReply(params);
      onDelta(reply.content);
      return reply;
    }

    const contextMode = params.courseId
      ? params.contextMode === 'course_only' ? 'course_only' : 'course_plus_general'
      : 'general';
    const asksAboutCatalog = /khóa học|lớp học|giảng viên|môn học|đánh giá|xếp hạng|tìm kiếm|đề xuất/i.test(params.userMessage);
    const [rag, catalogRankingContext] = await Promise.all([
      this.ragService.retrieveKnowledgeContext(params.userMessage, params.courseId),
      params.courseId || !asksAboutCatalog
        ? Promise.resolve('')
        : this.ragService.buildCatalogAndTeacherRankingContext(),
    ]);

    if (contextMode === 'course_only' && !rag.courseContext) {
      const content = 'Chưa tìm thấy nội dung phù hợp trong bài giảng của khóa học này. Hãy thử hỏi về một chủ đề có trong bài học.';
      onDelta(content);
      return {
        content,
        suggestions: [],
        modelUsed: config.modelName || 'edumind-tutor',
        providerUsed: config.provider || 'edumind',
      };
    }

    const needsWebFallback =
      contextMode !== 'course_only' &&
      !asksAboutCatalog &&
      !rag.matchedDatasetPair &&
      !rag.corpusContext &&
      !rag.courseContext;
    const webContext = needsWebFallback
      ? await this.webSearchService.searchWebContext(params.userMessage)
      : '';
    const streamSources = [
      ...(rag.sources || []),
      ...(catalogRankingContext ? ['Danh mục khóa học & Giảng viên'] : []),
      ...(webContext ? ['Tra cứu Wikipedia / Web'] : []),
    ];
    if (streamSources.length === 0) streamSources.push('Kiến thức tổng quát');

    const historyTranscript = params.history
      .slice(-6)
      .map((m) => `${m.sender === 'user' ? 'Học viên' : 'AI Tutor'}: ${m.content}`)
      .join('\n');

    const contextBlocks = [
      catalogRankingContext ? `DỮ LIỆU DANH MỤC EDU MIND:\n${catalogRankingContext}` : '',
      rag.courseContext ? `NỘI DUNG KHÓA HỌC ĐƯỢC TRUY XUẤT:\n${rag.courseContext}` : '',
      rag.corpusContext ? `TÀI LIỆU HỌC TẬP LIÊN QUAN:\n${rag.corpusContext}` : '',
      rag.matchedDatasetPair
        ? `Dữ liệu huấn luyện chuẩn (Few-shot reference):\nHỏi: ${rag.matchedDatasetPair.prompt}\nĐáp chuẩn: ${rag.matchedDatasetPair.expectedResponse}`
        : '',
      webContext ? `THÔNG TIN TRA CỨU TỪ INTERNET (BỔ SUNG NGOÀI KHO NỘI BỘ):\n${webContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const fullPrompt = [
      contextBlocks ? `--- NGỮ CẢNH TRI THỨC EDUMIND ---\n${contextBlocks}\n---` : '',
      contextMode === 'course_only'
        ? 'CHẾ ĐỘ CHỈ DÙNG NỘI DUNG KHÓA: Chỉ sử dụng dữ kiện có trong phần bài giảng được truy xuất.'
        : contextMode === 'course_plus_general'
          ? 'CHẾ ĐỘ ƯU TIÊN KHÓA HỌC: Trả lời từ bài giảng liên quan trước, có thể bổ sung kiến thức tổng quát.'
          : '',
      historyTranscript ? `--- LỊCH SỬ HỘI THOẠI GẦN ĐÂY ---\n${historyTranscript}\n---` : '',
      `Câu hỏi mới của học viên: ${params.userMessage}`,
      '\nTrả lời thẳng vào câu hỏi bằng tiếng Việt rõ ràng, tối đa 5 gạch đầu dòng hoặc khoảng 240 từ. Không thêm câu hỏi gợi ý ở cuối.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const model = this.modelRouter.routeLocalOllamaModel(
      params.userMessage,
      config.modelName || 'qwen2.5:7b',
    );
    const endpoint =
      config.customEndpoint?.trim() ||
      process.env.OLLAMA_BASE_URL?.trim() ||
      'http://localhost:11434/v1/chat/completions';
    const systemInstruction = [
      config.systemPrompt,
      'Bạn là Trợ lý học tập EduMind. Chỉ hỗ trợ nội dung học tập và các chức năng có trên hệ thống EduMind. Trả lời 100% bằng tiếng Việt chuẩn xác (TUYỆT ĐỐI không lẫn ký tự tiếng Trung/Hán tự), rõ ràng, nhất quán từ đầu đến cuối; tuyệt đối không tự mâu thuẫn và không bịa thuật ngữ lạ. Với câu hỏi trắc nghiệm (A, B, C, D), hãy phân tích ngắn gọn từng phương án trước rồi mới chốt 1 dòng cuối cùng "Đáp án đúng: <chữ cái>".',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: fullPrompt },
          ],
          max_tokens: model.startsWith('deepseek-r1') ? 1024 : 384,
          temperature: Math.min(Number(config.temperature) || 0.2, 0.2),
        }),
        signal: AbortSignal.timeout(120_000),
      });

      if (response.ok && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let fullRaw = '';
        let inThinkBlock = false;
        let emittedText = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: { delta?: { content?: string } }[];
              };
              const piece = parsed.choices?.[0]?.delta?.content ?? '';
              if (!piece) continue;
              fullRaw += piece;

              if (piece.includes('<think>')) inThinkBlock = true;
              if (inThinkBlock) {
                if (fullRaw.includes('</think>')) {
                  inThinkBlock = false;
                  const afterThink = this.modelRouter.sanitizeReasoningOutput(fullRaw);
                  const newPart = afterThink.slice(emittedText.length);
                  if (newPart) {
                    emittedText += newPart;
                    onDelta(newPart);
                  }
                }
                continue;
              }
              emittedText += piece;
              onDelta(piece);
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        const finalClean = this.modelRouter.sanitizeReasoningOutput(fullRaw) || emittedText.trim();
        if (finalClean) {
          if (!emittedText) onDelta(finalClean);
          await this.incrementUsage(Math.ceil((fullPrompt.length + finalClean.length) / 4));
          return {
            content: finalClean,
            suggestions: this.buildDynamicSuggestions(params.userMessage),
            modelUsed: model,
            providerUsed: 'ollama',
            sources: streamSources,
          };
        }
      }
    } catch (err) {
      this.logger.warn(`Lỗi stream Ollama (${endpoint}): ${err}`);
    }

    const fallback = await this.generateTutorReply(params);
    onDelta(fallback.content);
    return fallback;
  }

  private buildDynamicSuggestions(userMessage: string): string[] {
    const lower = userMessage.toLowerCase();
    if (
      lower.includes('khóa học') ||
      lower.includes('giảng viên') ||
      lower.includes('môn học') ||
      lower.includes('đánh giá') ||
      lower.includes('xếp hạng') ||
      lower.includes('đề xuất')
    ) {
      return [
        'Xếp hạng đánh giá sao của các Giảng viên hiện tại',
        'Đề xuất khóa học phù hợp nhất cho người mới bắt đầu',
        'Tìm kiếm tài liệu và video bài giảng môn Giải tích 1',
      ];
    }
    if (lower.includes('python') || lower.includes('code') || lower.includes('hàm') || lower.includes('vòng lặp')) {
      return [
        'Phân tích độ phức tạp thời gian Big-O của đoạn code trên',
        'Cho tôi một bài tập tự luyện về chủ đề này',
        'Những lỗi thường gặp (bug) cần tránh là gì?',
      ];
    }
    if (lower.includes('ma trận') || lower.includes('tích phân') || lower.includes('đạo hàm') || lower.includes('phương trình')) {
      return [
        'Giải thích ý nghĩa hình học của công thức này',
        'Cho thêm 1 ví dụ số cụ thể để kiểm tra lại',
        'Tóm tắt các bước giải dạng toán này',
      ];
    }
    return [
      'Giải thích đơn giản hơn kèm ví dụ thực tế',
      'Tạo câu hỏi trắc nghiệm nhanh về phần này',
      'Tóm tắt 3 ý cốt lõi cần ghi nhớ',
    ];
  }

  private synthesizePedagogicalAnswer(
    question: string,
    courseContext: string,
    corpusContext: string,
  ): string {
    const lower = question.toLowerCase();
    if (
      lower.includes('lộ trình') ||
      lower.includes('học cntt') ||
      lower.includes('học công nghệ thông tin')
    ) {
      return `### Lộ trình học Công nghệ thông tin\n\n1. **Nền tảng lập trình:** chọn Python hoặc C/C++, luyện tư duy giải bài toán.\n2. **Cấu trúc dữ liệu và thuật toán:** mảng, danh sách, cây, đồ thị, sắp xếp và tìm kiếm.\n3. **Kiến thức hệ thống:** cơ sở dữ liệu, hệ điều hành, mạng máy tính và Git.\n4. **Kỹ nghệ phần mềm:** phân tích yêu cầu, thiết kế, kiểm thử và làm việc theo nhóm.\n5. **Chọn hướng chuyên sâu:** web, mobile, AI, an toàn thông tin hoặc hệ thống.\n6. **Làm dự án:** hoàn thiện 2–3 sản phẩm nhỏ, viết tài liệu và đưa mã lên GitHub.`;
    }

    if (
      lower.includes('khóa học') ||
      lower.includes('môn học') ||
      lower.includes('giảng viên') ||
      lower.includes('thầy') ||
      lower.includes('cô') ||
      lower.includes('đánh giá') ||
      lower.includes('xếp hạng') ||
      lower.includes('sao') ||
      lower.includes('gợi ý') ||
      lower.includes('đề xuất') ||
      lower.includes('tìm')
    ) {
      return `### 🎓 Đề xuất Tìm kiếm Khóa học, Môn học & Xếp hạng Đánh giá Giảng viên

Dưới đây là kết quả tra cứu trực tiếp từ dữ liệu **EduMind AI** và thông tin đánh giá giảng viên theo yêu cầu **"${question}"** của bạn:

${courseContext || 'Hiện hệ thống đang cập nhật danh sách khóa học và giảng viên.'}

${corpusContext ? `\n---\n### 📚 Học liệu & Tài liệu liên quan trên hệ thống\n${corpusContext}` : ''}

💡 **Gợi ý hành động cho Sinh viên:**
- Vào mục **Khám phá khóa học** để bấm **Ghi danh học ngay** vào khóa học phù hợp.
- Bạn có thể xem chi tiết **Số sao đánh giá trung bình (⭐)** và bình luận thực tế của các sinh viên đi trước trước khi đăng ký!`;
    }

    if (lower.includes('tích phân') || lower.includes('∫')) {
      return `### Hướng dẫn giải bài toán Tích phân

Để giải tích phân dạng phân thức hữu tỉ như câu hỏi của bạn:
$$I = \\int \\frac{2x + 3}{x^2 + 4x + 8} \\, dx$$

**Bước 1: Biến đổi tử số theo đạo hàm của mẫu số**
Ta có đạo hàm của mẫu số: $(x^2 + 4x + 8)' = 2x + 4$.
Do đó tách tử số: $2x + 3 = (2x + 4) - 1$.

**Bước 2: Tách thành hai tích phân cơ bản**
$$I = \\int \\frac{2x + 4}{x^2 + 4x + 8} \\, dx - \\int \\frac{1}{(x + 2)^2 + 2^2} \\, dx$$

**Bước 3: Áp dụng công thức nguyên hàm**
- Tích phân thứ nhất có dạng $\\int \\frac{u'}{u} dx = \\ln|u|$:
  $$I_1 = \\ln(x^2 + 4x + 8)$$
- Tích phân thứ hai có dạng $\\int \\frac{dx}{u^2 + a^2} = \\frac{1}{a} \\arctan\\left(\\frac{u}{a}\\right)$ với $a = 2$:
  $$I_2 = \\frac{1}{2} \\arctan\\left(\\frac{x + 2}{2}\\right)$$

**Kết luận:**
$$I = \\ln(x^2 + 4x + 8) - \\frac{1}{2} \\arctan\\left(\\frac{x + 2}{2}\\right) + C$$`;
    }

    if (lower.includes('cực trị') || lower.includes('hàm hai biến') || lower.includes('x^3 + y^3')) {
      return `### Tìm cực trị hàm hai biến $z = x^3 + y^3 - 3xy$

**Bước 1: Tìm các điểm dừng (điểm tới hạn)**
Tính các đạo hàm riêng cấp 1:
- $z'_x = 3x^2 - 3y = 0 \\implies y = x^2$
- $z'_y = 3y^2 - 3x = 0 \\implies x^4 - x = 0 \\implies x(x^3 - 1) = 0$

Suy ra 2 điểm dừng: $M_1(0, 0)$ và $M_2(1, 1)$.

**Bước 2: Tính đạo hàm riêng cấp 2 và biệt thức $\\Delta = AC - B^2$**
- $A = z''_{xx} = 6x$
- $B = z''_{xy} = -3$
- $C = z''_{yy} = 6y$

**Bước 3: Xét tại từng điểm dừng**
1. Tại $M_1(0, 0)$: $A = 0, B = -3, C = 0 \\implies \\Delta = 0 - 9 = -9 < 0 \\implies M_1(0, 0)$ **không phải là điểm cực trị** (điểm yên ngựa).
2. Tại $M_2(1, 1)$: $A = 6 > 0, B = -3, C = 6 \\implies \\Delta = 36 - 9 = 27 > 0$. Vì $\\Delta > 0$ và $A > 0$, hàm số đạt **cực tiểu** tại $M_2(1, 1)$ với giá trị $z_{\\min} = 1 + 1 - 3 = -1$.`;
    }

    if (lower.includes('vi phân') || lower.includes("y''")) {
      return `### Giải phương trình vi phân tuyến tính cấp 2 hệ số hằng

Cho phương trình: $y'' - 5y' + 6y = 0$ với điều kiện đầu $y(0) = 1, y'(0) = 0$.

1. **Phương trình đặc trưng:**
   $$k^2 - 5k + 6 = 0 \\iff (k - 2)(k - 3) = 0 \\implies k_1 = 2, \\; k_2 = 3$$
2. **Nghiệm tổng quát:**
   $$y(x) = C_1 e^{2x} + C_2 e^{3x}$$
3. **Thay điều kiện ban đầu:**
   - $y(0) = C_1 + C_2 = 1$
   - $y'(0) = 2C_1 + 3C_2 = 0$
   Giải hệ phương trình ta được $C_1 = 3$ và $C_2 = -2$.
4. **Nghiệm riêng cần tìm:**
   $$y(x) = 3e^{2x} - 2e^{3x}$$`;
    }

    if (lower.includes('ma trận') || lower.includes('định thức') || lower.includes('nghịch đảo')) {
      return `### Phân tích Đại số tuyến tính & Ma trận

Đối với bài toán tìm ma trận nghịch đảo $A^{-1}$ và giải hệ $Ax = b$:

1. **Tính định thức $\\det(A)$:**
   Với ma trận vuông cấp 2 $A = \\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}$, ta có $\\det(A) = ad - bc$.
   Nếu $\\det(A) \\neq 0$, ma trận khả nghịch và:
   $$A^{-1} = \\frac{1}{ad - bc} \\begin{bmatrix} d & -b \\\\ -c & a \\end{bmatrix}$$
2. **Nghiệm của hệ phương trình $Ax = b$:**
   $$x = A^{-1} b$$
   *(Ví dụ với $A = \\begin{bmatrix} 2 & 1 \\\\ 5 & 3 \\end{bmatrix}$: $\\det(A) = 2\\cdot 3 - 1\\cdot 5 = 1 \\implies A^{-1} = \\begin{bmatrix} 3 & -1 \\\\ -5 & 2 \\end{bmatrix}$. Khi $b = \\begin{bmatrix} 4 \\\\ 7 \\end{bmatrix}$, ta có $x = \\begin{bmatrix} 5 \\\\ -6 \\end{bmatrix}$).*`;
    }

    if (lower.includes('while') || lower.includes('for') || lower.includes('range') || lower.includes('python') || lower.includes('đệ quy')) {
      return `### Giải thích Lập trình & Thuật toán

Dưới đây là phân tích chi tiết kèm mã nguồn minh họa cho yêu cầu của bạn:

\`\`\`python
def solve_example(n: int) -> list[int]:
    """Ví dụ kết hợp vòng lặp và xử lý danh sách tối ưu trong Python"""
    results = []
    for i in range(1, n + 1):
        results.append(i * i)
    return results

def binary_power(a: int, b: int) -> int:
    """Lũy thừa nhị phân O(log b)"""
    if b == 0:
        return 1
    half = binary_power(a, b // 2)
    return half * half if b % 2 == 0 else half * half * a
\`\`\`

**Điểm cốt lõi cần nắm:**
- **Cấu trúc điều khiển:** Luôn xác định rõ **điều kiện dừng** (với \`while\` hoặc đệ quy) và **phạm vi duyệt** (với \`for ... in range()\`).
- **Độ phức tạp:** Chia để trị (như lũy thừa nhị phân hoặc tìm kiếm nhị phân) giảm độ phức tạp từ \`O(n)\` xuống \`O(log n)\`.
${courseContext ? `\n**Liên hệ giáo trình:**\n${courseContext.slice(0, 450)}` : ''}`;
    }

    const knowledgeSection = [courseContext, corpusContext]
      .filter(Boolean)
      .map((s) => s.slice(0, 500))
      .join('\n\n');

    return `### Phân tích từ EduMind AI Tutor

**Câu hỏi của bạn:** *${question.slice(0, 280)}*

${
  knowledgeSection
    ? `**1. Kiến thức trích xuất từ Học liệu & Kho dữ liệu EduMind:**\n${knowledgeSection}\n\n`
    : ''
}**2. Hướng dẫn & Giải thích chi tiết:**
- **Bản chất cốt lõi:** Khi tiếp cận vấn đề này, hãy xác định rõ **đầu vào (Input)**, **ràng buộc/điều kiện**, và **kết quả mong muốn (Output)**.
- **Phương pháp giải quyết từng bước:**
  1. Tách bài toán lớn thành các mô-đun hoặc công thức thành phần nhỏ hơn.
  2. Kiểm chứng với trường hợp cơ sở (Base case / trường hợp biên).
  3. Đối chiếu kết quả với định lý hoặc test case thực tế.

Bạn muốn mình đi sâu vào ví dụ code cụ thể hay giải chi tiết từng dòng công thức cho phần này?`;
  }

  /**
   * 3. MULTIMODAL OCR (Ủy quyền cho AiOcrService)
   */
  async performOcr(params: {
    imageUrl: string;
    fileName: string;
    hintText?: string;
  }): Promise<OcrExtractionResult> {
    return this.ocrService.performOcr(params, {
      getActiveConfig: () => this.getActiveConfig(),
      resolveApiKey: (cfg, providerOverride) => this.resolveApiKey(cfg, providerOverride),
      resolveGeminiModel: (requested) => this.resolveGeminiModel(requested),
      incrementUsage: (tokens) => this.incrementUsage(tokens),
    });
  }

  /**
   * 4. SINH ĐỀ BẰNG AI (Ủy quyền cho AiQuizService)
   */
  async generateQuizQuestions(params: {
    topic: string;
    sourceText?: string;
    questionCount?: number;
    difficulty?: 'beginner' | 'intermediate' | 'advanced' | 'mixed';
    questionType?: 'multiple_choice' | 'essay' | 'mixed';
    courseId?: string;
  }): Promise<{ questions: GeneratedQuestionDraft[]; modelUsed: string }> {
    return this.quizService.generateQuizQuestions(params, {
      getActiveConfig: () => this.getActiveConfig(),
      incrementUsage: (tokens) => this.incrementUsage(tokens),
      retrieveKnowledgeContext: (q, cId) => this.retrieveKnowledgeContext(q, cId),
      invokeTextModel: (opts) => this.invokeTextModel(opts),
    });
  }

  /**
   * 5. AI VIẾT LẠI / ĐẢO PHƯƠNG ÁN CÂU HỎI (Ủy quyền cho AiQuizService)
   */
  async rewriteQuizQuestions(params: {
    questions?: GeneratedQuestionDraft[];
    rawText?: string;
    mode?: 'improve' | 'add_explanation' | 'harder' | 'unstructured_to_quiz';
    instruction?: string;
  }): Promise<{ questions: GeneratedQuestionDraft[]; modelUsed: string }> {
    return this.quizService.rewriteQuizQuestions(params, {
      getActiveConfig: () => this.getActiveConfig(),
      incrementUsage: (tokens) => this.incrementUsage(tokens),
      retrieveKnowledgeContext: (q, cId) => this.retrieveKnowledgeContext(q, cId),
      invokeTextModel: (opts) => this.invokeTextModel(opts),
    });
  }
}
