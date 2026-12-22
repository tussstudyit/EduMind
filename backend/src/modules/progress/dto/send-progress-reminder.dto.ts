import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SendProgressReminderDto {
  @IsString() @MinLength(1) @MaxLength(64) studentId: string;
  @IsString() @MinLength(1) @MaxLength(64) courseId: string;
  @IsOptional() @IsString() @MaxLength(500) customMessage?: string;
}
