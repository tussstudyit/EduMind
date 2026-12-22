import { join } from 'node:path';

export const AI_CORPUS_FILE_DIRECTORY = join(process.cwd(), 'uploads', 'course', 'ai-corpus');

const ALLOWED_AI_CORPUS_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);

export function resolveSafeAiCorpusExtension(fileName: string): string | null {
  const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
  return ALLOWED_AI_CORPUS_EXTENSIONS.has(extension) ? extension : null;
}

export function getAiCorpusFilePath(id: string, fileName: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const extension = resolveSafeAiCorpusExtension(fileName);
  return extension ? join(AI_CORPUS_FILE_DIRECTORY, `${id}${extension}`) : null;
}
