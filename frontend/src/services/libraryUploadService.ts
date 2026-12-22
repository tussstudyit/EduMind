import { apiClient } from "@/services/apiClient";
import { extractQuestionText } from "@/services/questionImportService";
import { createLocalId, storageService } from "@/services/storageService";

export type StudentUploadStatus = "pending_review" | "approved" | "rejected" | "indexed";

export interface StudentLibraryUpload {
  id: string;
  userId: string;
  uploaderName?: string;
  uploaderRole?: string;
  title: string;
  description: string;
  subject: string;
  category: string;
  fileName: string;
  mimeType: string;
  size: number;
  submittedAt: string;
  status: StudentUploadStatus;
  extractedText?: string;
  corpusId?: string;
  file?: Blob;
}

interface SaveStudentUploadInput {
  userId: string;
  userName?: string;
  title: string;
  description: string;
  subject: string;
  category: string;
  file: File;
}

const DATABASE_NAME = "edumind-library";
const DATABASE_VERSION = 1;
const STORE_NAME = "student-uploads";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Trình duyệt này chưa hỗ trợ lưu tài liệu."));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("userId", "userId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Không mở được kho tài liệu."));
    request.onblocked = () => reject(new Error("Kho tài liệu đang được dùng ở một thẻ trình duyệt khác."));
  });
}

async function extractUploadTextForAiCorpus(file: File, title: string, subject: string, description: string): Promise<string> {
  try {
    const raw = await extractQuestionText(file);
    if (raw && raw.trim().length > 15) {
      return raw.trim().slice(0, 20000);
    }
  } catch {
    // Nếu là định dạng .doc cũ hoặc PDF scan ảnh chưa có lớp text, ghi nhận metadata chi tiết cho kho dữ liệu AI
  }
  return `Tài liệu học tập: ${title.trim()} (Môn: ${subject.trim()}). ${description.trim() || "Tài liệu do sinh viên đóng góp vào thư viện và kho dữ liệu huấn luyện EduMind AI."}`;
}

export async function saveStudentUpload(input: SaveStudentUploadInput): Promise<StudentLibraryUpload> {
  const uploadId = createLocalId("upload");
  const extractedText = await extractUploadTextForAiCorpus(
    input.file,
    input.title,
    input.subject,
    input.description,
  );

  // Backend là nguồn dữ liệu chung giữa desktop và mobile; IndexedDB chỉ giữ bản xem trước cục bộ.
  let remoteDoc;
  try {
    remoteDoc = await apiClient.uploadCorpusDocument({
      id: uploadId,
      title: input.title.trim(),
      description: input.description.trim(),
      subject: input.subject.trim(),
      category: input.category,
      fileName: input.file.name,
      mimeType: input.file.type || "application/octet-stream",
      fileSize: input.file.size,
      extractedText,
    }, input.file);
  } catch (uploadError) {
    throw new Error(uploadError instanceof Error ? `Không đồng bộ được lên máy chủ: ${uploadError.message}` : "Không đồng bộ được tài liệu lên máy chủ. Hãy thử lại khi có kết nối.");
  }

  // IndexedDB is only a local preview cache. The shared copy is already stored by the backend.
  const upload: StudentLibraryUpload = {
    id: remoteDoc.id,
    userId: input.userId,
    title: remoteDoc.title,
    description: remoteDoc.description || "",
    subject: remoteDoc.subject,
    category: remoteDoc.category,
    fileName: remoteDoc.fileName,
    mimeType: remoteDoc.mimeType,
    size: remoteDoc.fileSize,
    submittedAt: remoteDoc.createdAt,
    status: remoteDoc.status as StudentUploadStatus,
    extractedText: remoteDoc.extractedText,
    corpusId: remoteDoc.id,
    file: input.file,
  };

  try {
    const database = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(upload);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Không lưu được tài liệu."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Việc lưu tài liệu đã bị hủy."));
      });
    } finally {
      database.close();
    }
  } catch {
    // Không ảnh hưởng tài liệu đã lưu trên backend nếu bộ nhớ cục bộ không khả dụng.
  }
  return upload;
}

export async function getStudentUploads(userId: string): Promise<StudentLibraryUpload[]> {
  let localUploads: StudentLibraryUpload[] = [];
  try {
    const database = await openDatabase();
    try {
      localUploads = await new Promise<StudentLibraryUpload[]>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readonly");
        const request = transaction.objectStore(STORE_NAME).index("userId").getAll(userId);
        request.onsuccess = () => resolve(request.result as StudentLibraryUpload[]);
        request.onerror = () => reject(request.error ?? new Error("Không tải được tài liệu đã gửi."));
      });
    } finally {
      database.close();
    }
  } catch {
    // The backend list remains available even when this browser has no local preview cache.
  }

  try {
    const remoteCorpus = await apiClient.getCorpusDocuments("all");
    // The backend is the shared library source for every authenticated role.
    const accessibleDocuments = new Map(remoteCorpus.map((document) => [document.id, document]));
    const localByCorpusId = new Map(localUploads.map((item) => [item.corpusId || item.id, item]));

    // Older uploads may have been cached locally after a temporary API failure. Retry syncing them
    // from the device that still has the file, so the other frontend can see them too.
    const localOnly = localUploads.filter((item) => !accessibleDocuments.has(item.corpusId || item.id));
    const retriedDocuments = await Promise.all(localOnly.map(async (item) => {
      if (!item.file) return null;
      try {
        const file = new File([item.file], item.fileName, { type: item.mimeType });
        return await apiClient.uploadCorpusDocument({
          id: item.corpusId || item.id,
          title: item.title,
          description: item.description,
          subject: item.subject,
          category: item.category,
          fileName: item.fileName,
          mimeType: item.mimeType,
          fileSize: item.size,
          extractedText: item.extractedText,
        }, file);
      } catch {
        return null;
      }
    }));
    for (const document of retriedDocuments) {
      if (document) accessibleDocuments.set(document.id, document);
    }

    const remoteUploads: StudentLibraryUpload[] = [...accessibleDocuments.values()].map((document) => {
      const local = localByCorpusId.get(document.id);
      return {
        id: document.id,
        userId: document.uploaderId,
        uploaderName: document.uploaderName,
        uploaderRole: document.uploaderRole,
        title: document.title,
        description: document.description || "",
        subject: document.subject,
        category: document.category,
        fileName: document.fileName,
        mimeType: document.mimeType,
        size: document.fileSize,
        submittedAt: document.createdAt,
        status: document.status as StudentUploadStatus,
        extractedText: document.extractedText,
        corpusId: document.id,
        file: local?.file,
      };
    });
    const unsyncedLocalUploads = localUploads.filter((item) => !accessibleDocuments.has(item.corpusId || item.id));
    return [...remoteUploads, ...unsyncedLocalUploads].sort((left, right) => right.submittedAt.localeCompare(left.submittedAt));
  } catch {
    const localCorpus = storageService.getCorpusDocuments();
    const statusMap = new Map(localCorpus.map((d) => [d.id, d.status as StudentUploadStatus]));
    return localUploads.map((item) => ({
      ...item,
      status: statusMap.get(item.corpusId || item.id) || item.status,
    })).sort((left, right) => right.submittedAt.localeCompare(left.submittedAt));
  }
}
