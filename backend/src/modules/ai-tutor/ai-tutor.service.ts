import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createId } from '../../common/create-id';
import { AiEngineService } from '../ai-engine/ai-engine.service';
import { UserEntity } from '../users/user.entity';
import { ChatMessageEntity } from './chat-message.entity';
import { ConversationEntity } from './conversation.entity';
import { CreateConversationDto } from './dto/create-conversation.dto';

@Injectable()
export class AiTutorService {
  constructor(
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    @InjectRepository(ChatMessageEntity) private readonly messages: Repository<ChatMessageEntity>,
    private readonly aiEngine: AiEngineService,
  ) {}

  private assertOwnership(conversation: ConversationEntity, user?: UserEntity) {
    if (!user) return;
    if (user.role === 'admin') return;
    if (conversation.studentId !== user.id) {
      throw new ForbiddenException('Bạn không có quyền truy cập cuộc trò chuyện này.');
    }
  }

  async getRuntimeStatus() {
    const config = await this.aiEngine.getActiveConfig();
    return {
      provider: config.provider || 'ollama',
      modelName: config.modelName || 'qwen2.5:7b',
      ocrEngine: config.ocrEngine || 'ollama-vision',
      serviceStatus: config.serviceStatus || 'healthy',
      dailyUsageCount: config.dailyUsageCount || 0,
      updatedAt: config.updatedAt,
    };
  }

  findConversations(studentId?: string, archived = false, user?: UserEntity) {
    const effectiveStudentId = user && user.role !== 'admin' ? user.id : studentId;
    const where = effectiveStudentId
      ? { studentId: effectiveStudentId, isArchived: archived }
      : { isArchived: archived };
    return this.conversations.find({
      where,
      order: { updatedAt: 'DESC' },
    });
  }

  async getConversation(id: string, user?: UserEntity) {
    const conversation = await this.conversations.findOneBy({ id });
    if (!conversation) throw new NotFoundException('Không tìm thấy cuộc trò chuyện.');
    this.assertOwnership(conversation, user);
    return conversation;
  }

  async createConversation(data: CreateConversationDto, user?: UserEntity) {
    const effectiveStudentId = user && user.role !== 'admin' ? user.id : data.studentId;
    const conversation = await this.conversations.save(
      this.conversations.create({
        id: createId('conv'),
        studentId: effectiveStudentId,
        courseId: data.courseId ?? null,
        contextMode: data.courseId
          ? data.contextMode === 'course_only'
            ? 'course_only'
            : 'course_plus_general'
          : 'general',
        title: data.title?.trim() || 'Cuộc trò chuyện mới với AI Tutor',
        isArchived: false,
      }),
    );

    const welcome = await this.aiEngine.generateWelcomeMessage(conversation.courseId);

    await this.messages.save(
      this.messages.create({
        id: createId('msg'),
        conversationId: conversation.id,
        sender: 'assistant',
        content: welcome.content,
        suggestions: welcome.suggestions,
      }),
    );

    return conversation;
  }

  async renameConversation(id: string, title: string, user?: UserEntity) {
    const conversation = await this.getConversation(id, user);
    conversation.title = title.trim();
    return this.conversations.save(conversation);
  }

  async toggleArchiveConversation(id: string, user?: UserEntity) {
    const conversation = await this.getConversation(id, user);
    conversation.isArchived = !conversation.isArchived;
    return this.conversations.save(conversation);
  }

  async deleteConversation(id: string, user?: UserEntity) {
    await this.getConversation(id, user);
    await this.messages.delete({ conversationId: id });
    await this.conversations.delete({ id });
    return { deleted: true };
  }

  async getMessages(conversationId: string, user?: UserEntity) {
    const conversation = await this.getConversation(conversationId, user);
    const messages = await this.messages.find({ where: { conversationId }, order: { createdAt: 'ASC' } });
    const firstMessage = messages[0];

    if (firstMessage?.sender === 'assistant' && firstMessage.content.startsWith('Xin chào!')) {
      const welcome = await this.aiEngine.generateWelcomeMessage(conversation.courseId);
      if (firstMessage.content !== welcome.content || firstMessage.suggestions?.length) {
        messages[0] = await this.messages.save({
          ...firstMessage,
          content: welcome.content,
          suggestions: null,
        });
      }
    }

    return messages;
  }

  async sendMessage(conversationId: string, content: string, user?: UserEntity) {
    const conversation = await this.getConversation(conversationId, user);
    if (conversation.isArchived) {
      throw new NotFoundException('Hãy khôi phục cuộc trò chuyện trước khi gửi tin nhắn.');
    }

    const previousMessages = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
    });

    const trimmedContent = content.trim();
    const userMsg = await this.messages.save(
      this.messages.create({
        id: createId('msg'),
        conversationId,
        sender: 'user',
        content: trimmedContent,
        suggestions: null,
      }),
    );

    const aiReply = await this.aiEngine.generateTutorReply({
      studentId: conversation.studentId,
      courseId: conversation.courseId,
      contextMode: conversation.contextMode,
      conversationTitle: conversation.title,
      history: previousMessages.map((m) => ({ sender: m.sender, content: m.content })),
      userMessage: trimmedContent,
    });

    const assistantMsg = await this.messages.save(
      this.messages.create({
        id: createId('msg'),
        conversationId,
        sender: 'assistant',
        content: aiReply.content,
        suggestions: aiReply.suggestions,
        modelUsed: aiReply.modelUsed || null,
        sources: aiReply.sources?.length ? aiReply.sources : null,
      }),
    );

    conversation.updatedAt = new Date();
    if (
      conversation.title === 'Cuộc trò chuyện mới với AI Tutor' ||
      conversation.title === 'Hỏi đáp bài học'
    ) {
      conversation.title = trimmedContent.slice(0, 64) || conversation.title;
    }
    await this.conversations.save(conversation);

    return {
      userMsg,
      assistantMsg,
      modelUsed: aiReply.modelUsed,
      providerUsed: aiReply.providerUsed,
    };
  }

  async sendMessageStream(
    conversationId: string,
    content: string,
    onEvent: (event: Record<string, unknown>) => void,
    user?: UserEntity,
  ) {
    const conversation = await this.getConversation(conversationId, user);
    if (conversation.isArchived) {
      throw new NotFoundException('Hãy khôi phục cuộc trò chuyện trước khi gửi tin nhắn.');
    }

    const previousMessages = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
    });

    const trimmedContent = content.trim();
    const userMsg = await this.messages.save(
      this.messages.create({
        id: createId('msg'),
        conversationId,
        sender: 'user',
        content: trimmedContent,
        suggestions: null,
      }),
    );

    onEvent({ type: 'user_saved', userMsg });

    const aiReply = await this.aiEngine.streamTutorReply(
      {
        studentId: conversation.studentId,
        courseId: conversation.courseId,
        contextMode: conversation.contextMode,
        conversationTitle: conversation.title,
        history: previousMessages.map((m) => ({ sender: m.sender, content: m.content })),
        userMessage: trimmedContent,
      },
      (delta) => onEvent({ type: 'token', delta }),
    );

    const assistantMsg = await this.messages.save(
      this.messages.create({
        id: createId('msg'),
        conversationId,
        sender: 'assistant',
        content: aiReply.content,
        suggestions: aiReply.suggestions,
        modelUsed: aiReply.modelUsed || null,
        sources: aiReply.sources?.length ? aiReply.sources : null,
      }),
    );

    conversation.updatedAt = new Date();
    if (
      conversation.title === 'Cuộc trò chuyện mới với AI Tutor' ||
      conversation.title === 'Hỏi đáp bài học'
    ) {
      conversation.title = trimmedContent.slice(0, 64) || conversation.title;
    }
    await this.conversations.save(conversation);

    onEvent({
      type: 'done',
      userMsg,
      assistantMsg,
      modelUsed: aiReply.modelUsed,
      providerUsed: aiReply.providerUsed,
    });
  }
}
