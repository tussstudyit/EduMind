import { Injectable } from '@nestjs/common';

@Injectable()
export class AiWebSearchService {
  /**
   * Tra cứu kiến thức ngoài Internet miễn phí (Wikipedia vi/en + DuckDuckGo fallback)
   * khi câu hỏi nằm ngoài Kho học liệu & Dữ liệu đã nạp
   */
  async searchWebContext(query: string): Promise<string> {
    const cleanQuery = (query || '')
      .replace(/[?!.,;:()"]/g, ' ')
      .replace(
        /\b(là gì|như thế nào|có nghĩa là gì|hãy giải thích|giải thích|cho tôi biết|ngắn gọn|về|của|trong|và|hoặc|nêu|kể tên)\b/gi,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanQuery || cleanQuery.length < 3) return '';

    const chunks: string[] = [];

    const fetchWiki = async (lang: 'vi' | 'en') => {
      try {
        const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQuery)}&srlimit=2&format=json&origin=*`;
        const res = await fetch(searchUrl, {
          headers: { 'User-Agent': 'EduMindAI/1.0 (Local Educational RAG)' },
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          query?: { search?: { title: string; snippet: string }[] };
        };
        const hits = data.query?.search ?? [];
        for (const hit of hits.slice(0, 2)) {
          const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`;
          const sumRes = await fetch(summaryUrl, {
            headers: { 'User-Agent': 'EduMindAI/1.0 (Local Educational RAG)' },
            signal: AbortSignal.timeout(3500),
          });
          if (sumRes.ok) {
            const sumData = (await sumRes.json()) as { extract?: string };
            if (sumData.extract) {
              chunks.push(`[Wikipedia (${lang}) - ${hit.title}]: ${sumData.extract.slice(0, 550)}`);
              continue;
            }
          }
          const plainSnippet = hit.snippet.replace(/<[^>]+>/g, '').trim();
          if (plainSnippet) {
            chunks.push(`[Wikipedia (${lang}) - ${hit.title}]: ${plainSnippet}`);
          }
        }
      } catch {
        // Bỏ qua lỗi mạng khi tra cứu Wikipedia
      }
    };

    const fetchDuckDuckGo = async () => {
      try {
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
        const res = await fetch(ddgUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) EduMindAI/1.0',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return;
        const html = await res.text();
        const matches = [...html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)];
        for (const m of matches.slice(0, 3)) {
          const text = m[1]
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#x27;/g, "'")
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/\s+/g, ' ')
            .trim();
          if (text) chunks.push(`[Web Search]: ${text}`);
        }
      } catch {
        // Bỏ qua lỗi mạng khi tra cứu DuckDuckGo
      }
    };

    await fetchWiki('vi');
    if (chunks.length === 0) {
      await Promise.all([fetchWiki('en'), fetchDuckDuckGo()]);
    }

    return chunks.join('\n\n').slice(0, 1600);
  }
}
