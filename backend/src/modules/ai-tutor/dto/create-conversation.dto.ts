import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { ConversationContextMode } from '../conversation.entity';

export class CreateConversationDto {
  @IsString() @MaxLength(64) studentId: string;
  @IsOptional() @IsString() @MaxLength(64) courseId?: string;
  @IsOptional()
  @IsIn(['course_only', 'course_plus_general', 'general'])
  contextMode?: ConversationContextMode;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
}
