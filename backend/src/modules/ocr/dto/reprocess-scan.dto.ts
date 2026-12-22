import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ReprocessScanDto {
  @IsOptional()
  @IsString()
  @MaxLength(500_000)
  recognizedText?: string;
}
