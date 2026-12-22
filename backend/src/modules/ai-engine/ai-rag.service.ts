import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CourseEntity } from '../courses/course.entity';
import { LessonEntity } from '../lessons/lesson.entity';
import { MaterialEntity } from '../materials/material.entity';
import { AiCorpusDocumentEntity } from '../ai-training/ai-corpus-document.entity';
import { AiDatasetEntryEntity } from '../ai-training/ai-dataset-entry.entity';
import { AiModelVersionEntity } from '../ai-training/ai-model-version.entity';
import { SubjectEntity } from '../subjects/subject.entity';
import { UserEntity } from '../users/user.entity';
import { TeacherReviewEntity } from '../courses/teacher-review.entity';

@Injectable()
export class AiRagService {
  constructor(
    @InjectRepository(CourseEntity) private readonly courses: Repository<CourseEntity>,
    @InjectRepository(LessonEntity) private readonly lessons: Repository<LessonEntity>,
    @InjectRepository(MaterialEntity) private readonly materials: Repository<MaterialEntity>,
    @InjectRepository(AiCorpusDocumentEntity) private readonly corpusDocs: Repository<AiCorpusDocumentEntity>,
    @InjectRepository(AiDatasetEntryEntity) private readonly datasetEntries: Repository<AiDatasetEntryEntity>,
    @InjectRepository(AiModelVersionEntity) private readonly modelVersions: Repository<AiModelVersionEntity>,
    @InjectRepository(SubjectEntity) private readonly subjects: Repository<SubjectEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(TeacherReviewEntity) private readonly teacherReviews: Repository<TeacherReviewEntity>,
  ) {}

  /**
   * Chuẩn hóa văn bản tiếng Việt (bỏ dấu, chữ thường) để so khớp RAG chính xác cả khi gõ có dấu hoặc không dấu
   */
  normalizeForRag(value: string): string {
    return (value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9\s+#*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Chia văn bản dài thành các đoạn (chunks) có gối đầu (overlap) theo ranh giới đoạn/câu
   */
  splitIntoRagChunks(text: string, maxChunkChars = 650, overlapChars = 120): string[] {
    const cleaned = (text || '').replace(/\r\n/g, '\n').trim();
    if (!cleaned) return [];
    if (cleaned.length <= maxChunkChars) return [cleaned];

    const paragraphs = cleaned
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const chunks: string[] = [];
    let current = '';

    for (const para of paragraphs) {
      if (para.length > maxChunkChars) {
        if (current) {
          chunks.push(current.trim());
          current = '';
        }
        let start = 0;
        while (start < para.length) {
          const end = Math.min(para.length, start + maxChunkChars);
          chunks.push(para.slice(start, end).trim());
          if (end >= para.length) break;
          start = Math.max(start + 1, end - overlapChars);
        }
        continue;
      }

      if (current && current.length + para.length + 2 > maxChunkChars) {
        chunks.push(current.trim());
        const tail = current.slice(-overlapChars).trim();
        current = tail ? `${tail}\n\n${para}` : para;
      } else {
        current = current ? `${current}\n\n${para}` : para;
      }
    }

    if (current.trim()) chunks.push(current.trim());
    return chunks;
  }

  /**
   * Tính điểm liên quan của 1 chunk theo TF-IDF rút gọn + điểm cụm từ (bigram)
   */
  scoreRagText(
    normalizedText: string,
    keywords: string[],
    bigrams: string[],
    idfMap: Map<string, number>,
  ): number {
    if (!normalizedText || keywords.length === 0) return 0;
    let score = 0;
    let uniqueMatches = 0;
    for (const kw of keywords) {
      const idx = normalizedText.indexOf(kw);
      if (idx !== -1) {
        uniqueMatches += 1;
        let count = 1;
        let pos = idx + kw.length;
        while (count < 3) {
          const next = normalizedText.indexOf(kw, pos);
          if (next === -1) break;
          count += 1;
          pos = next + kw.length;
        }
        const idf = idfMap.get(kw) ?? 1.0;
        score += (1 + Math.log(count)) * idf;
      }
    }
    for (const bg of bigrams) {
      if (normalizedText.includes(bg)) {
        score += 2.2;
      }
    }
    if (uniqueMatches > 0) {
      score += (uniqueMatches / keywords.length) * 2.0;
    }
    return score;
  }

  /** Prevent a single generic word from attaching an unrelated source to a reply. */
  private hasEnoughQueryOverlap(normalizedText: string, keywords: string[]): boolean {
    if (keywords.length === 0) return false;
    const textWords = new Set(normalizedText.split(/\s+/).filter(Boolean));
    const matchedKeywords = keywords.filter((keyword) => textWords.has(keyword)).length;
    const requiredMatches = keywords.length === 1 ? 1 : Math.max(2, Math.ceil(keywords.length * 0.5));
    return matchedKeywords >= requiredMatches;
  }

  /**
   * Truy xuất ngữ cảnh học tập nâng cao (Chunking + BM25/TF-IDF + Bigram không phân biệt dấu)
   */
  async retrieveKnowledgeContext(query: string, courseId?: string | null): Promise<{
    courseContext: string;
    corpusContext: string;
    matchedDatasetPair: AiDatasetEntryEntity | null;
    activeFineTunedModel: AiModelVersionEntity | null;
    sources: string[];
  }> {
    const sources: string[] = [];
    const stopWords = new Set([
      'ban', 'cho', 'cua', 'giup', 'hay', 'la', 'mot', 'nao', 'nay', 'noi', 'dung', 'the',
      'trong', 'voi', 'cac', 'nhung', 'khi', 'sau', 'truoc', 'nhu', 'sao', 'gi', 've', 'va',
      'hoac', 'neu', 'thi', 'co', 'khong', 'duoc', 'toi', 'minh', 'em', 'ngan', 'gon',
      'what', 'how', 'the', 'and', 'for', 'from', 'this', 'that', 'please', 'explain', 'tell',
    ]);

    const normalizedQuery = this.normalizeForRag(query);
    const rawTokens = normalizedQuery.split(' ').filter((w) => w.length >= 2 && !stopWords.has(w));
    const keywords = [...new Set(rawTokens)].slice(0, 14);
    const bigrams: string[] = [];
    for (let i = 0; i < rawTokens.length - 1; i++) {
      const bg = `${rawTokens[i]} ${rawTokens[i + 1]}`;
      if (bg.length >= 5) bigrams.push(bg);
    }

    let courseContext = '';
    if (courseId) {
      const [course, courseLessons, courseMaterials] = await Promise.all([
        this.courses.findOneBy({ id: courseId }),
        this.lessons.find({ where: { courseId, isPublished: true }, order: { order: 'ASC' }, take: 50 }),
        this.materials.find({ where: { courseId }, take: 10 }),
      ]);
      if (course) {
        const lessonChunks: { lesson: LessonEntity; chunkIdx: number; text: string; norm: string; titleNorm: string }[] = [];
        for (const lesson of courseLessons) {
          const titleNorm = this.normalizeForRag(`${lesson.title} ${lesson.description || ''}`);
          const chunks = this.splitIntoRagChunks(lesson.contentMarkdown || lesson.description || '', 700, 120);
          if (chunks.length === 0) {
            lessonChunks.push({ lesson, chunkIdx: 1, text: '', norm: titleNorm, titleNorm });
          } else {
            chunks.forEach((chunk, idx) => {
              lessonChunks.push({
                lesson,
                chunkIdx: idx + 1,
                text: chunk,
                norm: this.normalizeForRag(`${lesson.title} ${chunk}`),
                titleNorm,
              });
            });
          }
        }

        const idfMap = new Map<string, number>();
        const totalChunks = Math.max(1, lessonChunks.length);
        for (const kw of keywords) {
          const df = lessonChunks.filter((c) => c.norm.includes(kw)).length;
          idfMap.set(kw, Math.log((totalChunks + 1) / (df + 1)) + 1);
        }

        const ranked = lessonChunks
          .map((c) => ({
            ...c,
            score:
              this.scoreRagText(c.norm, keywords, bigrams, idfMap) +
              this.scoreRagText(c.titleNorm, keywords, bigrams, idfMap) * 1.4,
          }))
          .sort((a, b) => b.score - a.score || a.lesson.order - b.lesson.order);

        const topChunks = ranked
          .filter((r) => r.score > 0 && this.hasEnoughQueryOverlap(r.norm, keywords))
          .slice(0, 4);
        const selectedLessonIds = new Set(topChunks.map((c) => c.lesson.id));
        if (topChunks.length > 0) {
          const lessonSummaries = topChunks
            .map(
              (c) =>
                `- [Nguồn: Bài ${c.lesson.order} — ${c.lesson.title} (Đoạn #${c.chunkIdx}); điểm ${c.score.toFixed(1)}]\n  Nội dung: ${c.text || 'Giảng viên chưa nhập nội dung văn bản cho bài này.'}`,
            )
            .join('\n');
          const relatedMaterials = courseMaterials
            .filter((material) => selectedLessonIds.has(material.lessonId))
            .map((material) => `- [Tài liệu đính kèm: ${material.title}]${material.description ? ` ${material.description}` : ''}`)
            .join('\n');
          courseContext = `KHÓA HỌC ĐƯỢC CHỌN: ${course.title} (${course.subjectName}, cấp độ ${course.level}).\nCÁC ĐOẠN BÀI GIẢNG LIÊN QUAN NHẤT:\n${lessonSummaries}${relatedMaterials ? `\nTÀI LIỆU ĐÍNH KÈM:\n${relatedMaterials}` : ''}`;
          sources.push(`Khóa học: ${course.title}`);
        }
      }
    } else if (keywords.length > 0) {
      const allLessons = await this.lessons.find({ where: { isPublished: true }, take: 50 });
      const candidates: { lesson: LessonEntity; chunk: string; score: number }[] = [];
      const idfMap = new Map<string, number>();
      const normLessons = allLessons.map((l) => ({
        lesson: l,
        norm: this.normalizeForRag(`${l.title} ${l.description || ''} ${l.contentMarkdown || ''}`),
      }));
      for (const kw of keywords) {
        const df = normLessons.filter((item) => item.norm.includes(kw)).length;
        idfMap.set(kw, Math.log((normLessons.length + 1) / (df + 1)) + 1);
      }
      for (const { lesson } of normLessons) {
        const chunks = this.splitIntoRagChunks(lesson.contentMarkdown || lesson.description || '', 550, 100);
        for (const chunk of chunks) {
          const score = this.scoreRagText(
            this.normalizeForRag(`${lesson.title} ${chunk}`),
            keywords,
            bigrams,
            idfMap,
          );
          const normalizedChunk = this.normalizeForRag(`${lesson.title} ${chunk}`);
          if (score > 1.5 && this.hasEnoughQueryOverlap(normalizedChunk, keywords)) {
            candidates.push({ lesson, chunk, score });
          }
        }
      }
      const topLessons = candidates.sort((a, b) => b.score - a.score).slice(0, 3);
      if (topLessons.length > 0) {
        courseContext =
          'Các đoạn bài giảng liên quan trong hệ thống EduMind:\n' +
          topLessons
            .map((item) => `- ${item.lesson.title}: ${item.chunk}`)
            .join('\n');
        sources.push(`Bài giảng: ${topLessons[0].lesson.title}`);
      }
    }

    let corpusContext = '';
    if (!courseId) {
      try {
        const approvedDocs = await this.corpusDocs.find({
          where: [{ status: 'approved' }, { status: 'indexed' }],
          order: { updatedAt: 'DESC' },
          take: 60,
        });

        const allDocChunks: {
          doc: AiCorpusDocumentEntity;
          chunkIdx: number;
          text: string;
          norm: string;
          headerNorm: string;
        }[] = [];

        for (const doc of approvedDocs) {
          const headerNorm = this.normalizeForRag(`${doc.subject} ${doc.title} ${doc.description || ''}`);
          const chunks = this.splitIntoRagChunks(doc.extractedText || doc.description || '', 600, 120);
          chunks.forEach((chunk, idx) => {
            allDocChunks.push({
              doc,
              chunkIdx: idx + 1,
              text: chunk,
              norm: this.normalizeForRag(`${doc.subject} ${doc.title} ${chunk}`),
              headerNorm,
            });
          });
        }

        if (allDocChunks.length > 0 && keywords.length > 0) {
          const idfMap = new Map<string, number>();
          const totalChunks = allDocChunks.length;
          for (const kw of keywords) {
            const df = allDocChunks.filter((c) => c.norm.includes(kw)).length;
            idfMap.set(kw, Math.log((totalChunks + 1) / (df + 1)) + 1);
          }

          const scoredChunks = allDocChunks
            .map((c) => ({
              ...c,
              score:
                this.scoreRagText(c.norm, keywords, bigrams, idfMap) +
                this.scoreRagText(c.headerNorm, keywords, bigrams, idfMap) * 0.6,
            }))
            .filter((c) => c.score >= 2.2 && this.hasEnoughQueryOverlap(`${c.norm} ${c.headerNorm}`, keywords))
            .sort((a, b) => b.score - a.score)
            .slice(0, 4);

          if (scoredChunks.length > 0) {
            corpusContext =
              'Trích đoạn liên quan nhất từ Kho tri thức EduMind (RAG Chunking):\n' +
              scoredChunks
                .map(
                  (c) =>
                    `- [${c.doc.subject} — ${c.doc.title} · Đoạn #${c.chunkIdx}]:\n  ${c.text}`,
                )
                .join('\n\n');
            const uniqueDocLabels = [...new Set(scoredChunks.map((c) => `Kho học liệu: ${c.doc.subject}`))];
            sources.push(...uniqueDocLabels.slice(0, 2));
          }
        }
      } catch {
        // Bảng có thể chưa chạy migration ở môi trường cũ
      }
    }

    let matchedDatasetPair: AiDatasetEntryEntity | null = null;
    let activeFineTunedModel: AiModelVersionEntity | null = null;
    if (!courseId) {
      try {
        activeFineTunedModel = await this.modelVersions.findOne({
          where: { isDeployed: true },
          order: { deployedAt: 'DESC' },
        });

        const datasetItems = await this.datasetEntries.find({
          where: [{ status: 'validated' }, { status: 'labeled' }],
          order: { updatedAt: 'DESC' },
          take: 120,
        });

        let bestScore = 0;
        for (const item of datasetItems) {
          const promptNorm = this.normalizeForRag(item.prompt);
          if (promptNorm === normalizedQuery) {
            matchedDatasetPair = item;
            bestScore = 100;
            break;
          }
          if (!this.hasEnoughQueryOverlap(promptNorm, keywords)) continue;
          const hitCount = keywords.filter((kw) => promptNorm.includes(kw)).length;
          const bigramHits = bigrams.filter((bg) => promptNorm.includes(bg)).length;
          const ratio = keywords.length > 0 ? hitCount / keywords.length : 0;
          const combined = ratio + bigramHits * 0.15;
          if (ratio >= 0.45 && combined > bestScore) {
            bestScore = combined;
            matchedDatasetPair = item;
          }
        }
        if (matchedDatasetPair) {
          sources.push(`Dữ liệu gán nhãn: ${matchedDatasetPair.subject}`);
        }
      } catch {
        // Ignore if table not initialized yet
      }
    }

    return {
      courseContext,
      corpusContext,
      matchedDatasetPair,
      activeFineTunedModel,
      sources: [...new Set(sources)],
    };
  }

  /**
   * Truy xuất danh mục Khóa học, Môn học và Bảng xếp hạng Đánh giá Giảng viên (Star Rating)
   */
  async buildCatalogAndTeacherRankingContext(): Promise<string> {
    try {
      const [publishedCourses, activeSubjects, teachers, allReviews] = await Promise.all([
        this.courses.find({ where: { status: 'published' }, order: { createdAt: 'DESC' }, take: 20 }),
        this.subjects.find({ where: { isHidden: false }, take: 20 }),
        this.users.find({ where: { role: 'teacher', status: 'active' }, take: 20 }),
        this.teacherReviews.find(),
      ]);

      const teacherRankings = teachers
        .map((t) => {
          const revs = allReviews.filter((r) => r.teacherId === t.id);
          const avg =
            revs.length > 0
              ? Number((revs.reduce((s, r) => s + Number(r.rating), 0) / revs.length).toFixed(2))
              : 5.0;
          const teacherCourses = publishedCourses.filter((c) => c.teacherId === t.id);
          const latestComments = revs
            .slice(0, 2)
            .map((r) => `"${r.comment}" (${r.rating}⭐ - ${r.studentName})`)
            .join('; ');
          return {
            name: t.name,
            email: t.email,
            department: t.department || t.institution || 'Khoa Công nghệ & Khoa học',
            avgRating: avg,
            reviewCount: revs.length,
            courseCount: teacherCourses.length,
            courseTitles: teacherCourses.map((c) => c.title).join(', ') || 'Đang cập nhật khóa học',
            latestComments,
          };
        })
        .sort((a, b) => b.avgRating - a.avgRating || b.reviewCount - a.reviewCount);

      const courseLines = publishedCourses
        .map((c) => {
          const tRank = teacherRankings.find((tr) => tr.name === c.teacherName);
          const ratingStr = tRank ? `⭐ ${tRank.avgRating}/5.0 (${tRank.reviewCount} đánh giá)` : '⭐ 5.0/5.0';
          return `- Khóa học: **${c.title}** | Môn: ${c.subjectName} | Giảng viên: **${c.teacherName}** (${ratingStr}) | Cấp độ: ${c.level} | Thời lượng: ${c.durationHours}h`;
        })
        .join('\n');

      const subjectLines = activeSubjects.map((s) => `- Môn học: **${s.name}** (Mã: ${s.code})`).join('\n');

      const rankingLines = teacherRankings
        .map(
          (tr, idx) =>
            `${idx + 1}. Giảng viên **${tr.name}** — Trung bình sao: **⭐ ${tr.avgRating}/5.0** (${tr.reviewCount} lượt SV đánh giá) | Phụ trách: ${tr.courseTitles}${tr.latestComments ? ` | Nhận xét SV: ${tr.latestComments}` : ''}`,
        )
        .join('\n');

      return [
        `DANH SÁCH KHÓA HỌC ĐANG MỞ (${publishedCourses.length}):\n${courseLines || 'Chưa có khóa học xuất bản.'}`,
        `DANH MỤC MÔN HỌC (${activeSubjects.length}):\n${subjectLines || 'Chưa có môn học.'}`,
        `BẢNG XẾP HẠNG & ĐÁNH GIÁ GIẢNG VIÊN TỪ SINH VIÊN (${teacherRankings.length}):\n${rankingLines || 'Chưa có dữ liệu giảng viên.'}`,
      ].join('\n\n');
    } catch {
      return '';
    }
  }
}
