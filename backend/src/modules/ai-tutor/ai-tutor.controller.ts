import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { UserEntity } from '../users/user.entity';
import { AiTutorService } from './ai-tutor.service';
import { CreateConversationDto } from './dto/create-conversation.dto';
import { RenameConversationDto } from './dto/rename-conversation.dto';
import { SendMessageDto } from './dto/send-message.dto';

@Controller('ai/conversations')
@UseGuards(JwtAuthGuard)
export class AiTutorController {
  constructor(private readonly aiTutor: AiTutorService) {}

  @Get('runtime-status')
  getRuntimeStatus() {
    return this.aiTutor.getRuntimeStatus();
  }

  @Get()
  findConversations(
    @CurrentUser() user: UserEntity,
    @Query('studentId') studentId?: string,
    @Query('archived') archived?: string,
  ) {
    return this.aiTutor.findConversations(studentId, archived === 'true', user);
  }

  @Post()
  createConversation(@CurrentUser() user: UserEntity, @Body() data: CreateConversationDto) {
    return this.aiTutor.createConversation(data, user);
  }

  @Get(':id/messages')
  getMessages(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    return this.aiTutor.getMessages(id, user);
  }

  @Post(':id/messages')
  sendMessage(@CurrentUser() user: UserEntity, @Param('id') id: string, @Body() data: SendMessageDto) {
    return this.aiTutor.sendMessage(id, data.content, user);
  }

  @Post(':id/messages/stream')
  async sendMessageStream(
    @CurrentUser() user: UserEntity,
    @Param('id') id: string,
    @Body() data: SendMessageDto,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      await this.aiTutor.sendMessageStream(
        id,
        data.content,
        (event) => {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify(event)}\n\n`);
          }
        },
        user,
      );
    } catch (err) {
      if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({ type: 'error', message: err instanceof Error ? err.message : 'Lỗi stream AI.' })}\n\n`,
        );
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  @Patch(':id/rename')
  renameConversation(@CurrentUser() user: UserEntity, @Param('id') id: string, @Body() data: RenameConversationDto) {
    return this.aiTutor.renameConversation(id, data.title, user);
  }

  @Patch(':id/toggle-archive')
  toggleArchiveConversation(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    return this.aiTutor.toggleArchiveConversation(id, user);
  }

  @Delete(':id')
  deleteConversation(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    return this.aiTutor.deleteConversation(id, user);
  }
}
