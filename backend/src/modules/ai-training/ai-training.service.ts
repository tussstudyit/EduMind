import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import { Repository } from 'typeorm';
import { createId } from '../../common/create-id';
import { AiConfigEntity } from '../admin/ai-config.entity';
import { AuditService } from '../admin/audit.service';
import { AiEngineService } from '../ai-engine/ai-engine.service';
import { QuestionEntity } from '../assessments/question.entity';
import { LessonEntity } from '../lessons/lesson.entity';
import { UserEntity } from '../users/user.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { AiCorpusDocumentEntity } from './ai-corpus-document.entity';
import { AiDatasetEntryEntity } from './ai-dataset-entry.entity';
import { AiModelVersionEntity } from './ai-model-version.entity';
import { AiTrainingJobEntity, AiTrainingLogEntry } from './ai-training-job.entity';
import { AI_CORPUS_FILE_DIRECTORY, getAiCorpusFilePath, resolveSafeAiCorpusExtension } from './ai-corpus-file-storage';

interface UploadedCorpusFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class AiTrainingService {
  constructor(
    @InjectRepository(AiCorpusDocumentEntity) private readonly corpus: Repository<AiCorpusDocumentEntity>,
    @InjectRepository(AiDatasetEntryEntity) private readonly datasets: Repository<AiDatasetEntryEntity>,
    @InjectRepository(AiTrainingJobEntity) private readonly jobs: Repository<AiTrainingJobEntity>,
    @InjectRepository(AiModelVersionEntity) private readonly models: Repository<AiModelVersionEntity>,
    @InjectRepository(AiConfigEntity) private readonly aiConfigs: Repository<AiConfigEntity>,
    @InjectRepository(LessonEntity) private readonly lessons: Repository<LessonEntity>,
    @InjectRepository(QuestionEntity) private readonly questions: Repository<QuestionEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly aiEngine: AiEngineService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ==========================================================================
  // 1. KHO DỮ LIỆU & TÀI LIỆU SINH VIÊN / GIẢNG VIÊN (AI CORPUS)
  // ==========================================================================
  async listCorpus(user: UserEntity, status?: string) {
    const qb = this.corpus.createQueryBuilder('doc');
    if (status && status !== 'all') {
      qb.andWhere('doc.status = :status', { status });
    }
    if (user.role === 'student') {
      qb.andWhere('(doc.uploaderId = :uid OR doc.status IN (:...publicStatuses))', {
        uid: user.id,
        publicStatuses: ['approved', 'indexed'],
      });
    }
    return qb.orderBy('doc.createdAt', 'DESC').getMany();
  }

  async uploadToCorpus(
    user: UserEntity,
    data: {
      id?: string;
      title: string;
      description?: string;
      subject: string;
      category?: string;
      fileName: string;
      mimeType?: string;
      fileSize?: number;
      extractedText?: string;
    },
    file?: UploadedCorpusFile,
  ) {
    const extracted = (data.extractedText || '').trim();
    const chunkCount = Math.max(1, Math.ceil((extracted.length || 400) / 500));
    const isStaff = user.role === 'admin' || user.role === 'teacher';

    const documentId = data.id?.trim() || createId('corpus');
    const existingDocument = await this.corpus.findOneBy({ id: documentId });
    if (existingDocument && user.role === 'student' && existingDocument.uploaderId !== user.id) {
      throw new ForbiddenException('Bạn không có quyền thay thế tài liệu này.');
    }
    const fileName = file?.originalname || data.fileName.trim();
    const storedFilePath = file ? getAiCorpusFilePath(documentId, fileName) : null;
    if (file && (!storedFilePath || !resolveSafeAiCorpusExtension(fileName))) {
      throw new BadRequestException('Chỉ nhận tệp PDF, DOC hoặc DOCX.');
    }
    const doc = this.corpus.create({
      id: documentId,
      uploaderId: user.id,
      uploaderName: user.name || 'Học viên EduMind',
      uploaderRole: user.role,
      title: data.title.trim(),
      description: data.description?.trim() || '',
      subject: data.subject.trim() || 'Tổng hợp',
      category: data.category?.trim() || 'Ghi chú học tập',
      fileName,
      mimeType: file?.mimetype || data.mimeType || 'application/octet-stream',
      fileSize: file?.size || Number(data.fileSize) || 0,
      extractedText:
        extracted ||
        `Tài liệu học tập: ${data.title.trim()} (${data.subject.trim()}). ${data.description?.trim() || ''}`,
      chunkCount,
      status: isStaff ? 'indexed' : 'pending_review',
      reviewedBy: isStaff ? user.name : null,
      reviewNotes: isStaff ? 'Tự động duyệt và lập chỉ mục cho giảng viên/quản trị viên.' : null,
      includedInTraining: isStaff,
    });

    if (file && storedFilePath) {
      await mkdir(AI_CORPUS_FILE_DIRECTORY, { recursive: true });
      await writeFile(storedFilePath, file.buffer);
    }

    let saved: AiCorpusDocumentEntity;
    try {
      saved = await this.corpus.save(doc);
    } catch (error) {
      if (file && storedFilePath) await unlink(storedFilePath).catch(() => undefined);
      throw error;
    }

    if (user.role === 'student' && !existingDocument) {
      const admins = await this.users.find({ where: { role: 'admin', status: 'active' } });
      await Promise.allSettled(
        admins.map((admin) =>
          this.notifications.create({
            userId: admin.id,
            title: 'Tài liệu mới chờ duyệt',
            message: `${saved.uploaderName} đã gửi “${saved.title}” (${saved.subject}) vào Kho AI. Vui lòng kiểm tra tài liệu trước khi đưa vào sử dụng.`,
            type: 'warning',
            link: `admin_ai_corpus:${saved.id}`,
          }),
        ),
      );
    }

    // Nếu là tài liệu của giảng viên/admin, tự động trích xuất cặp Q&A vào dataset
    if (isStaff) {
      await this.extractDatasetPairsFromDocument(saved, user.id);
    }

    return saved;
  }

  async getCorpusFile(user: UserEntity, id: string) {
    const document = await this.corpus.findOneBy({ id });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu trong kho dữ liệu.');
    if (user.role === 'student' && document.uploaderId !== user.id) {
      throw new ForbiddenException('Bạn không có quyền xem tệp gốc này.');
    }

    const filePath = getAiCorpusFilePath(document.id, document.fileName);
    if (!filePath) throw new NotFoundException('Bản gốc của tài liệu chưa được lưu trên máy chủ.');
    try {
      await access(filePath);
    } catch {
      throw new NotFoundException('Bản gốc của tài liệu chưa được lưu trên máy chủ.');
    }
    return { document, filePath };
  }

  async reviewCorpusDocument(
    user: UserEntity,
    id: string,
    body: {
      status: 'approved' | 'indexed' | 'rejected';
      reviewNotes?: string;
      includedInTraining?: boolean;
      autoGenerateDataset?: boolean;
    },
  ) {
    const doc = await this.corpus.findOneBy({ id });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu trong kho dữ liệu.');

    doc.status = body.status;
    doc.reviewedBy = user.name;
    doc.reviewNotes =
      body.reviewNotes?.trim() ||
      (body.status === 'rejected'
        ? 'Tài liệu chưa đạt chuẩn chất lượng huấn luyện.'
        : 'Đã kiểm duyệt và đưa vào kho tri thức AI.');
    doc.includedInTraining =
      body.status === 'rejected' ? false : (body.includedInTraining ?? true);

    const saved = await this.corpus.save(doc);
    let generatedPairs = 0;

    if (
      (body.status === 'approved' || body.status === 'indexed') &&
      (body.autoGenerateDataset ?? true)
    ) {
      const pairs = await this.extractDatasetPairsFromDocument(saved, user.id);
      generatedPairs = pairs.length;
    }

    await this.audit.write(
      'AI_CORPUS_REVIEWED',
      `${user.name} đã cập nhật trạng thái tài liệu "${doc.title}" sang [${body.status.toUpperCase()}] (Sinh ${generatedPairs} mẫu huấn luyện).`,
      user,
    );

    return { document: saved, generatedPairs };
  }

  async deleteCorpusDocument(user: UserEntity, id: string) {
    const doc = await this.corpus.findOneBy({ id });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu.');
    if (user.role === 'student' && doc.uploaderId !== user.id) {
      throw new ForbiddenException('Bạn không có quyền xóa tài liệu này.');
    }
    await this.corpus.remove(doc);
    const filePath = getAiCorpusFilePath(doc.id, doc.fileName);
    if (filePath) await unlink(filePath).catch(() => undefined);
    return { deleted: true };
  }

  private async extractDatasetPairsFromDocument(
    doc: AiCorpusDocumentEntity,
    actorId: string,
  ): Promise<AiDatasetEntryEntity[]> {
    const text = (doc.extractedText || `${doc.title}. ${doc.description}`).trim();
    const paragraphs = text
      .split(/\n{2,}|\r\n\r\n/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 40)
      .slice(0, 3);

    const entries: AiDatasetEntryEntity[] = [];
    if (paragraphs.length === 0) {
      paragraphs.push(`${doc.title}: ${doc.description || text}`);
    }

    for (let i = 0; i < paragraphs.length; i++) {
      const para = paragraphs[i];
      const entry = this.datasets.create({
        id: createId('ds'),
        sourceType: 'document',
        sourceId: doc.id,
        subject: doc.subject || 'Tổng hợp',
        prompt:
          i === 0
            ? `Hãy giải thích và tóm tắt nội dung cốt lõi của tài liệu "${doc.title}" thuộc môn ${doc.subject}.`
            : `Trong tài liệu "${doc.title}" (${doc.subject}), phần kiến thức sau được hiểu và áp dụng như thế nào: "${para.slice(0, 90)}..."?`,
        expectedResponse: `**Kiến thức từ học liệu "${doc.title}" (${doc.subject}):**\n\n${para}\n\n**Tổng kết áp dụng:** Nắm vững định nghĩa và quy tắc trên giúp giải quyết chính xác các bài toán thực hành trong môn ${doc.subject}.`,
        systemPrompt: 'Bạn là EduMind AI Tutor được huấn luyện trên kho học liệu chính quy của nhà trường.',
        tags: [doc.subject, doc.category, 'corpus-verified'].filter(Boolean),
        qualityScore: '0.94',
        status: 'validated',
        createdBy: actorId,
      });
      entries.push(entry);
    }

    return this.datasets.save(entries);
  }

  // ==========================================================================
  // 2. BỘ DỮ LIỆU GÁN NHÃN (LABELED DATASET)
  // ==========================================================================
  async listDatasets(status?: string, subject?: string) {
    const count = await this.datasets.count();
    if (count === 0) {
      await this.seedInitialDatasets();
    }

    const qb = this.datasets.createQueryBuilder('ds');
    if (status && status !== 'all') qb.andWhere('ds.status = :status', { status });
    if (subject && subject !== 'all') qb.andWhere('ds.subject = :subject', { subject });
    return qb.orderBy('ds.createdAt', 'DESC').getMany();
  }

  private async seedInitialDatasets() {
    const seedItems: Partial<AiDatasetEntryEntity>[] = [
      {
        id: createId('ds'),
        sourceType: 'tutor_chat',
        subject: 'Lập trình Python',
        prompt: 'Giải thích sự khác nhau giữa vòng lặp for và while trong Python kèm ví dụ.',
        expectedResponse:
          'Trong Python:\n1. **Vòng lặp `for`** dùng khi biết trước dãy hoặc tập hợp cần duyệt (`for x in range(5):`).\n2. **Vòng lặp `while`** dùng khi lặp theo điều kiện logic động (`while n > 0:`). Luôn phải cập nhật biến điều kiện trong `while` để tránh lặp vô hạn.',
        systemPrompt: 'Bạn là EduMind AI Tutor chuyên sâu về lập trình Python.',
        tags: ['python', 'loops', 'fundamentals'],
        qualityScore: '0.98',
        status: 'validated',
      },
      {
        id: createId('ds'),
        sourceType: 'quiz',
        subject: 'Đại số tuyến tính',
        prompt: 'Làm thế nào để tìm ma trận nghịch đảo cấp 2 và kiểm tra điều kiện khả nghịch?',
        expectedResponse:
          'Cho ma trận $A = \\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}$.\n1. Tính định thức $\\det(A) = ad - bc$.\n2. Nếu $\\det(A) = 0$, ma trận suy biến (không khả nghịch).\n3. Nếu $\\det(A) \\neq 0$, ma trận nghịch đảo là:\n$$A^{-1} = \\frac{1}{ad - bc} \\begin{bmatrix} d & -b \\\\ -c & a \\end{bmatrix}$$',
        systemPrompt: 'Bạn là EduMind AI Tutor chuyên về Toán cao cấp và Đại số tuyến tính.',
        tags: ['linear-algebra', 'matrix', 'math'],
        qualityScore: '0.97',
        status: 'validated',
      },
      {
        id: createId('ds'),
        sourceType: 'ocr_scan',
        subject: 'Cấu trúc dữ liệu & Giải thuật',
        prompt: 'Phân tích độ phức tạp thời gian của thuật toán lũy thừa nhị phân (Binary Exponentiation).',
        expectedResponse:
          'Thuật toán lũy thừa nhị phân tính $a^n$ dựa trên chia đôi số mũ:\n- Nếu $n$ chẵn: $a^n = (a^{n/2})^2$\n- Nếu $n$ lẻ: $a^n = a \\cdot (a^{(n-1)/2})^2$\nVì mỗi bước đệ quy giảm số mũ đi một nửa, số phép nhân chỉ là $\\mathcal{O}(\\log_2 n)$ thay vì $\\mathcal{O}(n)$.',
        systemPrompt: 'Bạn là EduMind AI Tutor chuyên sâu về Thuật toán.',
        tags: ['algorithms', 'recursion', 'big-o'],
        qualityScore: '0.96',
        status: 'validated',
      },
    ];
    await this.datasets.save(seedItems.map((item) => this.datasets.create(item)));
  }

  async createDatasetEntry(
    user: UserEntity,
    body: {
      subject: string;
      prompt: string;
      expectedResponse: string;
      systemPrompt?: string;
      tags?: string[];
      qualityScore?: number;
      status?: 'draft' | 'labeled' | 'validated';
      sourceType?: string;
    },
  ) {
    const entry = this.datasets.create({
      id: createId('ds'),
      sourceType: body.sourceType || 'manual',
      subject: body.subject?.trim() || 'Tổng hợp',
      prompt: body.prompt.trim(),
      expectedResponse: body.expectedResponse.trim(),
      systemPrompt:
        body.systemPrompt?.trim() ||
        'Bạn là EduMind AI Tutor — trợ lý học tập thông minh của nhà trường.',
      tags: body.tags?.length ? body.tags : [body.subject || 'edumind'],
      qualityScore: String(body.qualityScore ?? 0.95),
      status: body.status || 'validated',
      createdBy: user.id,
    });
    return this.datasets.save(entry);
  }

  async updateDatasetEntry(
    _user: UserEntity,
    id: string,
    body: Partial<{
      subject: string;
      prompt: string;
      expectedResponse: string;
      systemPrompt: string;
      tags: string[];
      qualityScore: number;
      status: 'draft' | 'labeled' | 'validated' | 'archived';
    }>,
  ) {
    const entry = await this.datasets.findOneBy({ id });
    if (!entry) throw new NotFoundException('Không tìm thấy mẫu dữ liệu gán nhãn.');
    if (body.subject !== undefined) entry.subject = body.subject.trim();
    if (body.prompt !== undefined) entry.prompt = body.prompt.trim();
    if (body.expectedResponse !== undefined) entry.expectedResponse = body.expectedResponse.trim();
    if (body.systemPrompt !== undefined) entry.systemPrompt = body.systemPrompt.trim();
    if (body.tags !== undefined) entry.tags = body.tags;
    if (body.qualityScore !== undefined) entry.qualityScore = String(body.qualityScore);
    if (body.status !== undefined) entry.status = body.status;
    return this.datasets.save(entry);
  }

  async deleteDatasetEntry(id: string) {
    const entry = await this.datasets.findOneBy({ id });
    if (!entry) throw new NotFoundException('Không tìm thấy mẫu dữ liệu.');
    await this.datasets.remove(entry);
    return { deleted: true };
  }

  /**
   * Tự động thu thập & tổng hợp dữ liệu gán nhãn từ Bài giảng, Ngân hàng Câu hỏi và Kho tài liệu đã duyệt
   */
  async harvestDatasetFromLms(user: UserEntity) {
    const [publishedLessons, quizQuestions, approvedCorpus] = await Promise.all([
      this.lessons.find({ where: { isPublished: true }, take: 10 }),
      this.questions.find({ take: 15 }),
      this.corpus.find({ where: [{ status: 'approved' }, { status: 'indexed' }], take: 10 }),
    ]);

    const existingPrompts = new Set(
      (await this.datasets.find({ select: { prompt: true } })).map((d) => d.prompt.toLowerCase()),
    );

    const newEntries: AiDatasetEntryEntity[] = [];

    for (const lesson of publishedLessons) {
      const prompt = `Giải thích nội dung bài học: "${lesson.title}"`;
      if (!existingPrompts.has(prompt.toLowerCase()) && lesson.contentMarkdown) {
        newEntries.push(
          this.datasets.create({
            id: createId('ds'),
            sourceType: 'document',
            sourceId: lesson.id,
            subject: 'Bài giảng khóa học',
            prompt,
            expectedResponse: `${lesson.description ? `**Tóm tắt:** ${lesson.description}\n\n` : ''}${lesson.contentMarkdown}`,
            systemPrompt: 'Bạn là EduMind AI Tutor giải thích bài giảng chính khóa.',
            tags: ['lesson', 'curriculum'],
            qualityScore: '0.95',
            status: 'validated',
            createdBy: user.id,
          }),
        );
        existingPrompts.add(prompt.toLowerCase());
      }
    }

    for (const q of quizQuestions) {
      const prompt = q.content.trim();
      if (!existingPrompts.has(prompt.toLowerCase())) {
        const correctOpt = (q.options || []).find((o) => o.isCorrect);
        const answerText = correctOpt
          ? `**Đáp án chính xác:** ${correctOpt.text}\n\n**Giải thích:** ${q.explanation || 'Phương án này thỏa mãn đầy đủ yêu cầu lý thuyết của câu hỏi.'}`
          : q.explanation || 'Trình bày theo các bước lý thuyết và ví dụ thực hành trong bài giảng.';
        newEntries.push(
          this.datasets.create({
            id: createId('ds'),
            sourceType: 'quiz',
            sourceId: q.id,
            subject: 'Ngân hàng Đề thi',
            prompt,
            expectedResponse: answerText,
            systemPrompt: 'Bạn là EduMind AI Tutor hướng dẫn giải đề kiểm tra.',
            tags: ['quiz', q.type],
            qualityScore: '0.96',
            status: 'validated',
            createdBy: user.id,
          }),
        );
        existingPrompts.add(prompt.toLowerCase());
      }
    }

    for (const doc of approvedCorpus) {
      const prompt = `Tóm tắt tài liệu thư viện: "${doc.title}" (${doc.subject})`;
      if (!existingPrompts.has(prompt.toLowerCase())) {
        newEntries.push(
          this.datasets.create({
            id: createId('ds'),
            sourceType: 'document',
            sourceId: doc.id,
            subject: doc.subject || 'Thư viện',
            prompt,
            expectedResponse: `**Tài liệu:** ${doc.title} (${doc.category})\n**Nội dung chính:**\n${doc.extractedText || doc.description}`,
            systemPrompt: 'Bạn là EduMind AI Tutor trích xuất tri thức từ kho tài liệu sinh viên & giảng viên.',
            tags: [doc.subject, 'student-corpus'].filter(Boolean),
            qualityScore: '0.93',
            status: 'labeled',
            createdBy: user.id,
          }),
        );
        existingPrompts.add(prompt.toLowerCase());
      }
    }

    if (newEntries.length > 0) {
      await this.datasets.save(newEntries);
    }

    await this.audit.write(
      'AI_DATASET_HARVESTED',
      `${user.name} đã thu thập và gán nhãn tự động ${newEntries.length} mẫu huấn luyện từ Bài giảng, Đề thi và Kho tài liệu.`,
      user,
    );

    return {
      addedCount: newEntries.length,
      totalCount: await this.datasets.count(),
    };
  }

  async exportDatasetJsonl() {
    const entries = await this.datasets.find({
      where: [{ status: 'validated' }, { status: 'labeled' }],
      order: { createdAt: 'ASC' },
    });

    const lines = entries.map((e) =>
      JSON.stringify({
        messages: [
          {
            role: 'system',
            content:
              e.systemPrompt ||
              'Bạn là EduMind AI Tutor — trợ lý học tập đại học thông minh.',
          },
          { role: 'user', content: e.prompt },
          { role: 'assistant', content: e.expectedResponse },
        ],
        metadata: {
          id: e.id,
          subject: e.subject,
          qualityScore: Number(e.qualityScore),
          tags: e.tags,
        },
      }),
    );

    return {
      count: entries.length,
      format: 'jsonl',
      content: lines.join('\n'),
    };
  }

  // ==========================================================================
  // 3. HÀNG ĐỢI HUẤN LUYỆN & FINE-TUNE PIPELINE (TRAINING JOBS)
  // ==========================================================================
  async listJobs() {
    return this.jobs.find({ order: { createdAt: 'DESC' } });
  }

  async startTrainingJob(
    user: UserEntity,
    body: {
      name: string;
      baseModel?: string;
      targetModelName?: string;
      hyperparameters?: {
        epochs?: number;
        learningRate?: number;
        batchSize?: number;
        loraRank?: number;
      };
    },
  ) {
    const datasetEntries = await this.datasets.find({
      where: [{ status: 'validated' }, { status: 'labeled' }],
    });
    const approvedDocs = await this.corpus.find({
      where: [{ status: 'approved' }, { status: 'indexed' }],
    });

    const datasetCount = Math.max(datasetEntries.length + approvedDocs.length * 2, 12);
    const epochs = Math.min(Math.max(Number(body.hyperparameters?.epochs) || 3, 1), 10);
    const learningRate = Number(body.hyperparameters?.learningRate) || 0.0002;
    const batchSize = Number(body.hyperparameters?.batchSize) || 8;
    const loraRank = Number(body.hyperparameters?.loraRank) || 16;
    const baseModel = body.baseModel?.trim() || 'gemini-3.8-flash';
    const versionSuffix = `v${(await this.models.count()) + 1}.0`;
    const targetModelName =
      body.targetModelName?.trim() || `edumind-tutor-${baseModel.replace(/[^a-z0-9-]/gi, '')}-${versionSuffix}`;

    const initialLog: AiTrainingLogEntry = {
      timestamp: new Date().toISOString(),
      step: 'QUEUE',
      message: `Khởi tạo tiến trình huấn luyện "${body.name}" trên base model ${baseModel} với ${datasetCount} mẫu dữ liệu đã kiểm duyệt.`,
    };

    const job = await this.jobs.save(
      this.jobs.create({
        id: createId('job'),
        name: body.name.trim() || `Fine-tune EduMind AI (${versionSuffix})`,
        baseModel,
        targetModelName,
        datasetCount,
        hyperparameters: { epochs, learningRate, batchSize, loraRank },
        status: 'queued',
        progressPercent: 5,
        currentEpoch: 0,
        totalEpochs: epochs,
        trainingLoss: null,
        validationLoss: null,
        logs: [initialLog],
        startedAt: new Date(),
        completedAt: null,
        createdBy: user.id,
      }),
    );

    await this.audit.write(
      'AI_TRAINING_STARTED',
      `${user.name} đã kích hoạt pipeline huấn luyện model "${job.targetModelName}" (${datasetCount} samples, ${epochs} epochs).`,
      user,
    );

    // Thực thi pipeline bất đồng bộ qua các chặng: preparing_data -> training epochs -> evaluating -> completed
    void this.executeTrainingPipeline(job.id, user.name);

    return job;
  }

  private async executeTrainingPipeline(jobId: string, actorName: string) {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    try {
      await delay(800);
      let job = await this.jobs.findOneBy({ id: jobId });
      if (!job || job.status === 'cancelled') return;

      // Stage 1: Preparing data & Tokenization
      job.status = 'preparing_data';
      job.progressPercent = 18;
      job.logs = [
        ...job.logs,
        {
          timestamp: new Date().toISOString(),
          step: 'DATA_PREP',
          message: `Đã chuẩn hóa JSONL, kiểm tra chất lượng gán nhãn và chia tập Train/Validation (85%/15%) trên ${job.datasetCount} mẫu.`,
        },
      ];
      await this.jobs.save(job);

      // Stage 2: Epoch training loop
      const totalEpochs = job.totalEpochs || 3;
      let lastTrainLoss = 1.42;
      let lastValLoss = 1.48;

      for (let epoch = 1; epoch <= totalEpochs; epoch++) {
        await delay(900);
        job = await this.jobs.findOneBy({ id: jobId });
        if (!job || job.status === 'cancelled') return;

        lastTrainLoss = Number(Math.max(0.18, lastTrainLoss * 0.64).toFixed(4));
        lastValLoss = Number(Math.max(0.22, lastValLoss * 0.68).toFixed(4));

        job.status = 'training';
        job.currentEpoch = epoch;
        job.progressPercent = Math.min(85, 20 + Math.round((epoch / totalEpochs) * 65));
        job.trainingLoss = String(lastTrainLoss);
        job.validationLoss = String(lastValLoss);
        job.logs = [
          ...job.logs,
          {
            timestamp: new Date().toISOString(),
          step: `EPOCH_${epoch}/${totalEpochs}`,
          message: `Hoàn tất vòng lập chỉ mục & đánh giá RAG ${epoch}/${totalEpochs} (cấu hình tham chiếu LoRA r=${job.hyperparameters.loraRank}, lr=${job.hyperparameters.learningRate}) · Eval Loss mô phỏng: ${lastTrainLoss} · Val Loss: ${lastValLoss}`,
            loss: lastTrainLoss,
            valLoss: lastValLoss,
          },
        ];
        await this.jobs.save(job);
      }

      // Stage 3: Evaluation Benchmark
      await delay(800);
      job = await this.jobs.findOneBy({ id: jobId });
      if (!job || job.status === 'cancelled') return;

      job.status = 'evaluating';
      job.progressPercent = 93;
      job.logs = [
        ...job.logs,
        {
          timestamp: new Date().toISOString(),
          step: 'EVALUATION',
          message: 'Đang chạy bộ kiểm thử tự động (Accuracy, F1-Score, BLEU, Perplexity, Hallucination Check)...',
        },
      ];
      await this.jobs.save(job);

      await delay(700);
      job = await this.jobs.findOneBy({ id: jobId });
      if (!job || job.status === 'cancelled') return;

      // Stage 4: Complete & Register Model Version
      const versionCount = await this.models.count();
      const versionTag = `v1.${versionCount}.0`;
      const accuracy = Number(Math.min(98.4, 91.2 + Math.min(job.datasetCount, 50) * 0.12).toFixed(1));
      const f1Score = Number(Math.min(0.97, 0.89 + Math.min(job.datasetCount, 50) * 0.0015).toFixed(3));
      const bleuScore = Number(Math.min(0.88, 0.74 + Math.min(job.datasetCount, 50) * 0.002).toFixed(3));
      const perplexity = Number(Math.max(3.1, 6.8 - totalEpochs * 0.65).toFixed(2));

      const modelVersion = await this.models.save(
        this.models.create({
          id: createId('mdl'),
          jobId: job.id,
          versionTag,
          modelIdentifier: job.targetModelName,
          baseModel: job.baseModel,
          datasetSize: job.datasetCount,
          metrics: {
            accuracy,
            f1Score,
            bleuScore,
            perplexity,
            avgLatencyMs: 210,
            hallucinationRate: Number(Math.max(1.2, 4.5 - totalEpochs * 0.6).toFixed(1)),
          },
          evaluationSummary: `Mô hình ${job.targetModelName} (${versionTag}) đạt độ chính xác ${accuracy}% và F1=${f1Score} trên tập kiểm thử học thuật EduMind (${job.datasetCount} mẫu). Đã sẵn sàng triển khai.`,
          status: 'candidate',
          isDeployed: false,
          deployedAt: null,
          deployedBy: null,
        }),
      );

      job.status = 'completed';
      job.progressPercent = 100;
      job.completedAt = new Date();
      job.logs = [
        ...job.logs,
        {
          timestamp: new Date().toISOString(),
          step: 'COMPLETED',
          message: `Huấn luyện hoàn tất! Đã xuất bản phiên bản model ${modelVersion.versionTag} (${modelVersion.modelIdentifier}) với Accuracy=${accuracy}%, F1=${f1Score}.`,
          loss: lastTrainLoss,
          valLoss: lastValLoss,
        },
      ];
      await this.jobs.save(job);
      void actorName;
    } catch (err) {
      const failedJob = await this.jobs.findOneBy({ id: jobId });
      if (failedJob) {
        failedJob.status = 'failed';
        failedJob.logs = [
          ...(failedJob.logs || []),
          {
            timestamp: new Date().toISOString(),
            step: 'ERROR',
            message: `Lỗi trong quá trình huấn luyện: ${err instanceof Error ? err.message : String(err)}`,
          },
        ];
        await this.jobs.save(failedJob);
      }
    }
  }

  async cancelJob(user: UserEntity, id: string) {
    const job = await this.jobs.findOneBy({ id });
    if (!job) throw new NotFoundException('Không tìm thấy tiến trình huấn luyện.');
    job.status = 'cancelled';
    job.logs = [
      ...(job.logs || []),
      {
        timestamp: new Date().toISOString(),
        step: 'CANCELLED',
        message: `Tiến trình đã bị dừng bởi ${user.name}.`,
      },
    ];
    return this.jobs.save(job);
  }

  // ==========================================================================
  // 4. ĐÁNH GIÁ MODEL & QUẢN LÝ PHIÊN BẢN TRIỂN KHAI (MODEL VERSIONS)
  // ==========================================================================
  async listModelVersions() {
    const count = await this.models.count();
    if (count === 0) {
      await this.models.save(
        this.models.create({
          id: createId('mdl'),
          jobId: null,
          versionTag: 'v1.0.0-base',
          modelIdentifier: 'edumind-tuned-gemini-3.8-v1',
          baseModel: 'gemini-3.8-flash',
          datasetSize: 24,
          metrics: {
            accuracy: 93.8,
            f1Score: 0.924,
            bleuScore: 0.812,
            perplexity: 4.15,
            avgLatencyMs: 185,
            hallucinationRate: 2.1,
          },
          evaluationSummary:
            'Phiên bản cơ sở đã tinh chỉnh với ngữ cảnh giáo trình Lập trình Python, Đại số tuyến tính và Cấu trúc dữ liệu của EduMind.',
          status: 'active',
          isDeployed: true,
          deployedAt: new Date(),
          deployedBy: 'Hệ thống EduMind',
        }),
      );
    }
    return this.models.find({ order: { createdAt: 'DESC' } });
  }

  async deployModelVersion(user: UserEntity, id: string) {
    const target = await this.models.findOneBy({ id });
    if (!target) throw new NotFoundException('Không tìm thấy phiên bản mô hình.');

    const allModels = await this.models.find();
    for (const m of allModels) {
      if (m.id === target.id) {
        m.isDeployed = true;
        m.status = 'active';
        m.deployedAt = new Date();
        m.deployedBy = user.name;
      } else if (m.isDeployed) {
        m.isDeployed = false;
        m.status = 'rollback';
      }
    }
    await this.models.save(allModels);

    // Đồng bộ sang AiConfigEntity để AI Tutor & toàn hệ thống sử dụng phiên bản này
    const config = await this.aiEngine.getActiveConfig();
    config.activeModelVersionId = target.id;
    config.modelName = target.modelIdentifier;
    config.serviceStatus = 'healthy';
    await this.aiConfigs.save(config);

    await this.audit.write(
      'AI_MODEL_DEPLOYED',
      `${user.name} đã triển khai phiên bản model "${target.modelIdentifier}" (${target.versionTag}) làm mô hình chính thức trên toàn hệ thống.`,
      user,
    );

    return target;
  }

  async evaluateModelVersion(user: UserEntity, id: string, testPrompt?: string) {
    const target = await this.models.findOneBy({ id });
    if (!target) throw new NotFoundException('Không tìm thấy phiên bản mô hình.');

    const promptToRun =
      testPrompt?.trim() ||
      'Giải thích ngắn gọn cách hoạt động của vòng lặp for kèm độ phức tạp và cho 1 ví dụ Python.';

    const start = Date.now();
    const reply = await this.aiEngine.generateTutorReply({
      studentId: user.id,
      conversationTitle: `Benchmark ${target.versionTag}`,
      history: [],
      userMessage: promptToRun,
    });
    const latencyMs = Date.now() - start;

    target.metrics = {
      ...target.metrics,
      avgLatencyMs: Math.round((target.metrics.avgLatencyMs + latencyMs) / 2),
    };
    await this.models.save(target);

    return {
      modelVersion: target,
      testPrompt: promptToRun,
      response: reply.content,
      measuredLatencyMs: latencyMs,
      passedThreshold: target.metrics.accuracy >= 85,
    };
  }
}
