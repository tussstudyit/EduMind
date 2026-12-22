// ============================================================================
// EDUMIND AI - SYSTEM LOGS, AI CONFIG & AI TRAINING/FINE-TUNING CENTER (MODULE 13 & 14)
// 1. Đồng bộ Cấu hình AI/OCR trực tiếp với Backend API (/api/admin/ai-config)
// 2. Nhật ký kiểm toán hệ thống (Audit Logs) CHỈ ĐỌC từ Backend (/api/admin/logs)
// 3. Pipeline Huấn luyện & Fine-tune AI: Kho tài liệu (Corpus), Bộ dữ liệu gán nhãn
//    (Labeled Dataset), Hàng đợi huấn luyện (Training Queue), Đánh giá & Triển khai Model
// ============================================================================

"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  AIConfig,
  AIProviderType,
  AiCorpusDocument,
  AiDatasetEntry,
  AiModelVersion,
  AiTrainingJob,
  SystemLog,
} from "@/types";
import { apiClient } from "@/services/apiClient";
import { initialAIConfig } from "@/mock/initialData";
import { useToast } from "@/context/ToastContext";
import { Icon } from "@/components/ui/Icons";
import { Modal } from "@/components/ui/Modal";

const MODEL_OPTIONS: Record<AIProviderType, { value: string; label: string }[]> = {
  gemini: [
    { value: "gemini-3.8-flash", label: "gemini-3.8-flash (Tốc độ cao & Đa phương thức chuẩn mới)" },
    { value: "gemini-4-argon", label: "gemini-4-argon (Tư duy Toán học & Code chuyên sâu nhất)" },
    { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Tối ưu chi phí, phản hồi tức thì)" },
    { value: "gemini-3.1-flash-lite", label: "gemini-3.1-flash-lite (Siêu nhẹ cho tác vụ tần suất cao)" },
  ],
  openai: [
    { value: "gpt-4o", label: "gpt-4o (Đa phương thức & Vision)" },
    { value: "gpt-4o-mini", label: "gpt-4o-mini (Nhanh & Tiết kiệm token)" },
    { value: "o3-mini", label: "o3-mini (Suy luận Toán & Thuật toán)" },
  ],
  anthropic: [
    { value: "claude-3-7-sonnet-latest", label: "claude-3-7-sonnet-latest (Phân tích & Lập trình)" },
    { value: "claude-3-5-haiku-latest", label: "claude-3-5-haiku-latest (Tốc độ cao)" },
  ],
  ollama: [
    { value: "qwen2.5:3b", label: "qwen2.5:3b (Đã cài trên máy này)" },
    { value: "qwen2.5:7b", label: "qwen2.5:7b (Mạnh & Tiếng Việt chuẩn - Đã cài)" },
    { value: "qwen2.5-coder:3b", label: "qwen2.5-coder:3b (Chuyên lập trình - Cần tải)" },
    { value: "deepseek-r1:1.5b", label: "deepseek-r1:1.5b (Suy luận nhanh - Cần tải)" },
    { value: "qwen2.5-coder:7b", label: "qwen2.5-coder:7b (Cần tải)" },
    { value: "llama3.2:8b", label: "llama3.2:8b (Cần tải)" },
    { value: "deepseek-r1:8b", label: "deepseek-r1:8b (Cần tải)" },
  ],
  "edumind-tuned": [
    { value: "edumind-tuned-gemini-3.8-v1", label: "edumind-tuned-gemini-3.8-v1 (Model Fine-tune nội bộ)" },
  ],
};

const providerLabel = (value: string) => {
  const normalized = value.toLowerCase();
  if (normalized.includes("ollama") || normalized.includes("n8n")) return "Mô hình cục bộ";
  return ({
    gemini: "Google Gemini",
    openai: "OpenAI",
    anthropic: "Anthropic",
    ollama: "Mô hình cục bộ",
    "edumind-tuned": "Mô hình EduMind",
  } as Record<string, string>)[normalized] || value;
};

export function SystemConfigView({
  initialTab = "config",
  initialDocumentId,
}: {
  initialTab?: "config" | "corpus" | "dataset" | "training";
  initialDocumentId?: string;
}) {
  const { success, info, warning } = useToast();

  const [activeTab, setActiveTab] = useState<"config" | "corpus" | "dataset" | "training">(initialTab);

  // 1. Config & Logs State
  const [config, setConfig] = useState<AIConfig>(initialAIConfig);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [logFilter, setLogFilter] = useState("all");
  const [searchLog, setSearchLog] = useState("");
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isTestingAi, setIsTestingAi] = useState(false);
  const [testReply, setTestReply] = useState<{
    modelName: string;
    provider: string;
    latencyMs: number;
    sampleReply: string;
  } | null>(null);

  // Config Form Fields
  const [provider, setProvider] = useState<AIProviderType>(config.provider || "gemini");
  const [modelName, setModelName] = useState(config.modelName || "gemini-3.8-flash");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [customEndpoint, setCustomEndpoint] = useState(config.customEndpoint || "");
  const [systemPrompt, setSystemPrompt] = useState(
    config.systemPrompt ||
      "Bạn là EduMind AI Tutor — trợ lý học tập đại học thông minh, giải thích rõ ràng bằng tiếng Việt.",
  );
  const [ocrEngine, setOcrEngine] = useState(config.ocrEngine || "gemini-multimodal");
  const [maxTokens, setMaxTokens] = useState(config.maxTokens || 2048);
  const [temperature, setTemperature] = useState(config.temperature ?? 0.7);
  const [ocrThreshold, setOcrThreshold] = useState(config.ocrConfidenceThreshold || 0.85);
  const [maxUploadSize, setMaxUploadSize] = useState(config.maxUploadSizeMB || 10);

  // 2. AI Corpus State (Tài liệu sinh viên & giảng viên tải lên)
  const [corpusList, setCorpusList] = useState<AiCorpusDocument[]>([]);
  const [corpusFilter, setCorpusFilter] = useState(initialDocumentId ? "pending_review" : "all");
  const [newCorpusTitle, setNewCorpusTitle] = useState("");
  const [newCorpusSubject, setNewCorpusSubject] = useState("Lập trình Python");
  const [newCorpusText, setNewCorpusText] = useState("");
  const [previewCorpusDocument, setPreviewCorpusDocument] = useState<AiCorpusDocument | null>(null);
  const [previewCorpusUrl, setPreviewCorpusUrl] = useState<string | null>(null);
  const [previewCorpusLoading, setPreviewCorpusLoading] = useState(false);
  const [previewCorpusError, setPreviewCorpusError] = useState("");

  const handlePreviewCorpus = async (document: AiCorpusDocument) => {
    setPreviewCorpusDocument(document);
    setPreviewCorpusUrl(null);
    setPreviewCorpusError("");
    setPreviewCorpusLoading(true);
    try {
      const file = await apiClient.getCorpusFile(document.id);
      setPreviewCorpusUrl(URL.createObjectURL(file));
    } catch (error) {
      setPreviewCorpusError(error instanceof Error ? error.message : "Không tải được tệp gốc.");
    } finally {
      setPreviewCorpusLoading(false);
    }
  };

  useEffect(() => () => {
    if (previewCorpusUrl) URL.revokeObjectURL(previewCorpusUrl);
  }, [previewCorpusUrl]);

  // 3. Labeled Dataset State
  const [datasets, setDatasets] = useState<AiDatasetEntry[]>([]);
  const [dsSubject, setDsSubject] = useState("Lập trình Python");
  const [dsPrompt, setDsPrompt] = useState("");
  const [dsResponse, setDsResponse] = useState("");
  const [isHarvesting, setIsHarvesting] = useState(false);

  // 4. Training Jobs & Model Versions State
  const [jobs, setJobs] = useState<AiTrainingJob[]>([]);
  const [models, setModels] = useState<AiModelVersion[]>([]);
  const [jobName, setJobName] = useState("Fine-tune EduMind Tutor trên Học liệu mới");
  const [jobBaseModel, setJobBaseModel] = useState("gemini-3.8-flash");
  const [jobEpochs, setJobEpochs] = useState(3);
  const [jobLr, setJobLr] = useState(0.0002);
  const [jobBatchSize, setJobBatchSize] = useState(8);
  const [jobLoraRank, setJobLoraRank] = useState(16);
  const [isStartingJob, setIsStartingJob] = useState(false);
  const [evalTestPrompt, setEvalTestPrompt] = useState(
    "Giải thích cách hoạt động của vòng lặp for kèm độ phức tạp và cho 1 ví dụ Python.",
  );
  const [evalResult, setEvalResult] = useState<{
    modelIdentifier: string;
    response: string;
    latencyMs: number;
  } | null>(null);

  const applyConfigToForm = (cfg: AIConfig) => {
    setConfig(cfg);
    setProvider((cfg.provider as AIProviderType) || "gemini");
    setModelName(cfg.modelName || "gemini-3.8-flash");
    setCustomEndpoint(cfg.customEndpoint || "");
    if (cfg.systemPrompt) setSystemPrompt(cfg.systemPrompt);
    setOcrEngine(cfg.ocrEngine || "gemini-multimodal");
    setMaxTokens(Number(cfg.maxTokens) || 2048);
    setTemperature(Number(cfg.temperature ?? 0.7));
    setOcrThreshold(Number(cfg.ocrConfidenceThreshold ?? 0.85));
    setMaxUploadSize(Number(cfg.maxUploadSizeMB ?? 10));
  };

  const loadAllData = useCallback(async () => {
    // 1. Load AI Config & Audit Logs from Backend API.
    try {
      const [remoteConfig, remoteLogs] = await Promise.all([
        apiClient.getAiConfig(),
        apiClient.getSystemLogs(100),
      ]);
      applyConfigToForm(remoteConfig);
      setLogs(remoteLogs);
    } catch (error) {
      warning("Không tải được cấu hình AI", error instanceof Error ? error.message : "Vui lòng kiểm tra Backend rồi thử lại.");
    }

    // 2. Load Corpus, Datasets, Jobs, Models
    try {
      const [remoteCorpus, remoteDatasets, remoteJobs, remoteModels] = await Promise.all([
        apiClient.getCorpusDocuments("all"),
        apiClient.getTrainingDatasets("all", "all"),
        apiClient.getTrainingJobs(),
        apiClient.getModelVersions(),
      ]);
      setCorpusList(remoteCorpus);
      setDatasets(remoteDatasets);
      setJobs(remoteJobs);
      setModels(remoteModels);
    } catch (error) {
      setCorpusList([]);
      setDatasets([]);
      setJobs([]);
      setModels([]);
      warning("Không tải được dữ liệu quản trị AI", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  }, [warning]);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Poll training jobs when any job is in progress
  useEffect(() => {
    const hasRunningJob = jobs.some((j) =>
      ["queued", "preparing_data", "training", "evaluating"].includes(j.status),
    );
    if (!hasRunningJob) return;
    const timer = setInterval(() => {
      Promise.all([apiClient.getTrainingJobs(), apiClient.getModelVersions()])
        .then(([updatedJobs, updatedModels]) => {
          setJobs(updatedJobs);
          setModels(updatedModels);
        })
        .catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [jobs]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    const payload: Partial<AIConfig> = {
      provider,
      modelName,
      ocrEngine,
      customEndpoint: customEndpoint.trim() || undefined,
      systemPrompt: systemPrompt.trim(),
      maxTokens: Number(maxTokens),
      temperature: Number(temperature),
      ocrConfidenceThreshold: Number(ocrThreshold),
      maxUploadSizeMB: Number(maxUploadSize),
      serviceStatus: "healthy",
      ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
    };

    try {
      const savedRemote = await apiClient.updateAiConfig(payload);
      applyConfigToForm(savedRemote);
      setApiKeyInput("");
      const updatedLogs = await apiClient.getSystemLogs(100).catch(() => []);
      setLogs(updatedLogs);
      success(
        "Đã lưu cấu hình AI lên Backend",
        `Provider ${savedRemote.provider.toUpperCase()} · Model '${savedRemote.modelName}' & OCR '${savedRemote.ocrEngine}' đã áp dụng cho AI Tutor và toàn hệ thống.`,
      );
    } catch (error) {
      warning("Không lưu được cấu hình AI", error instanceof Error ? error.message : "Backend chưa nhận cấu hình. Vui lòng thử lại.");
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleTestAiConnection = async () => {
    setIsTestingAi(true);
    setTestReply(null);
    try {
      const result = await apiClient.testAiConnection();
      setTestReply({
        modelName: result.modelName,
        provider: result.provider,
        latencyMs: result.latencyMs,
        sampleReply: result.sampleReply,
      });
      success("Kết nối AI hoạt động tốt!", `Phản hồi từ ${result.modelName} trong ${result.latencyMs}ms.`);
    } catch (error) {
      warning("Không kiểm tra được kết nối AI", error instanceof Error ? error.message : "Backend hoặc dịch vụ AI chưa phản hồi.");
    } finally {
      setIsTestingAi(false);
    }
  };

  // Corpus Actions
  const handleAddCorpusDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCorpusTitle.trim() || !newCorpusText.trim()) return;
    try {
      const created = await apiClient.uploadCorpusDocument({
        title: newCorpusTitle.trim(),
        subject: newCorpusSubject.trim(),
        category: "Học liệu huấn luyện AI",
        fileName: `${newCorpusTitle.trim().toLowerCase().replace(/\s+/g, "_")}.md`,
        mimeType: "text/markdown",
        fileSize: newCorpusText.length,
        extractedText: newCorpusText.trim(),
        description: "Tài liệu do Quản trị viên nạp trực tiếp vào Kho tri thức AI.",
      });
      setCorpusList((prev) => [created, ...prev]);
      const updatedDatasets = await apiClient.getTrainingDatasets();
      setDatasets(updatedDatasets);
      success("Đã nạp tài liệu vào Kho tri thức AI", "Tài liệu đã được lập chỉ mục và trích xuất cặp câu hỏi huấn luyện.");
    } catch (error) {
      warning("Không nạp được tài liệu", error instanceof Error ? error.message : "Backend chưa lưu tài liệu. Vui lòng thử lại.");
      return;
    }
    setNewCorpusTitle("");
    setNewCorpusText("");
  };

  const handleReviewCorpus = async (docId: string, status: "indexed" | "rejected") => {
    try {
      const res = await apiClient.reviewCorpusDocument(docId, {
        status,
        includedInTraining: status === "indexed",
        autoGenerateDataset: status === "indexed",
      });
      setCorpusList((prev) => prev.map((d) => (d.id === docId ? res.document : d)));
      if (status === "indexed") {
        const updatedDs = await apiClient.getTrainingDatasets();
        setDatasets(updatedDs);
        success("Đã duyệt & lập chỉ mục tài liệu", `Đã tự động sinh ${res.generatedPairs} mẫu dữ liệu huấn luyện từ tài liệu này.`);
      } else {
        info("Đã từ chối đưa tài liệu vào kho AI");
      }
    } catch (error) {
      warning("Không cập nhật được trạng thái tài liệu", error instanceof Error ? error.message : "Backend chưa nhận thao tác. Vui lòng thử lại.");
    }
  };

  // Dataset Actions
  const handleAddDatasetEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dsPrompt.trim() || !dsResponse.trim()) return;
    try {
      const created = await apiClient.createTrainingDataset({
        subject: dsSubject,
        prompt: dsPrompt.trim(),
        expectedResponse: dsResponse.trim(),
        qualityScore: 0.96,
        status: "validated",
      });
      setDatasets((prev) => [created, ...prev]);
      success("Đã thêm mẫu dữ liệu gán nhãn", "Mẫu Q&A đã sẵn sàng cho phiên huấn luyện tiếp theo.");
    } catch (error) {
      warning("Không thêm được mẫu dữ liệu", error instanceof Error ? error.message : "Backend chưa lưu mẫu. Vui lòng thử lại.");
      return;
    }
    setDsPrompt("");
    setDsResponse("");
  };

  const handleHarvestDatasets = async () => {
    setIsHarvesting(true);
    try {
      const res = await apiClient.harvestTrainingDatasets();
      const updated = await apiClient.getTrainingDatasets();
      setDatasets(updated);
      success("Thu thập & gán nhãn tự động hoàn tất", `Đã bổ sung ${res.addedCount} mẫu mới (Tổng: ${res.totalCount} mẫu).`);
    } catch (error) {
      warning("Không thu thập được dữ liệu", error instanceof Error ? error.message : "Backend chưa hoàn thành thao tác. Vui lòng thử lại.");
    } finally {
      setIsHarvesting(false);
    }
  };

  const handleExportJsonl = async () => {
    let jsonlContent = "";
    try {
      const res = await apiClient.exportTrainingDatasetsJsonl();
      jsonlContent = res.content;
    } catch (error) {
      warning("Không xuất được bộ dữ liệu", error instanceof Error ? error.message : "Backend chưa tạo được tệp. Vui lòng thử lại.");
      return;
    }
    const blob = new Blob([jsonlContent], { type: "application/jsonl;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `edumind_finetune_dataset_${Date.now()}.jsonl`;
    link.click();
    URL.revokeObjectURL(url);
    success("Đã xuất bộ dữ liệu JSONL", "Tệp huấn luyện chuẩn Fine-tuning đã được tải xuống.");
  };

  // Training & Model Deployment Actions
  const handleStartTrainingJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobName.trim()) return;
    setIsStartingJob(true);
    try {
      const started = await apiClient.startTrainingJob({
        name: jobName.trim(),
        baseModel: jobBaseModel,
        hyperparameters: {
          epochs: Number(jobEpochs),
          learningRate: Number(jobLr),
          batchSize: Number(jobBatchSize),
          loraRank: Number(jobLoraRank),
        },
      });
      setJobs((prev) => [started, ...prev]);
      success("Đã đưa tiến trình vào hàng đợi huấn luyện!", "Hệ thống đang chuẩn bị dữ liệu và huấn luyện qua từng Epoch.");
    } catch (error) {
      warning("Không khởi chạy được tiến trình", error instanceof Error ? error.message : "Backend chưa nhận yêu cầu. Vui lòng thử lại.");
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleDeployModel = async (modelVersion: AiModelVersion) => {
    try {
      const deployed = await apiClient.deployModelVersion(modelVersion.id);
      const [updatedModels, updatedCfg] = await Promise.all([
        apiClient.getModelVersions(),
        apiClient.getAiConfig(),
      ]);
      setModels(updatedModels);
      applyConfigToForm(updatedCfg);
      success(
        "Triển khai Model thành công!",
        `Phiên bản ${deployed.versionTag} (${deployed.modelIdentifier}) đã trở thành mô hình AI chính thức của hệ thống.`,
      );
    } catch (error) {
      warning("Không triển khai được mô hình", error instanceof Error ? error.message : "Backend chưa nhận thao tác. Vui lòng thử lại.");
    }
  };

  const handleEvaluateModel = async (modelVersion: AiModelVersion) => {
    try {
      const res = await apiClient.evaluateModelVersion(modelVersion.id, evalTestPrompt);
      setEvalResult({
        modelIdentifier: modelVersion.modelIdentifier,
        response: res.response,
        latencyMs: res.measuredLatencyMs,
      });
      success("Đã chạy Benchmark đánh giá Model", `Độ trễ thực tế: ${res.measuredLatencyMs}ms · Accuracy: ${modelVersion.metrics.accuracy}%.`);
    } catch (error) {
      warning("Không đánh giá được mô hình", error instanceof Error ? error.message : "Backend chưa chạy đánh giá. Vui lòng thử lại.");
    }
  };

  const availableModelsForProvider = React.useMemo(() => {
    if (provider === "edumind-tuned") {
      const dynamic = models.map((m) => ({
        value: m.modelIdentifier,
        label: `${m.modelIdentifier} (${m.versionTag} · Accuracy ${m.metrics?.accuracy ?? 94}%)${m.isDeployed ? " [Đang triển khai]" : ""}`,
      }));
      return dynamic.length > 0 ? dynamic : MODEL_OPTIONS["edumind-tuned"];
    }
    return MODEL_OPTIONS[provider] || MODEL_OPTIONS.gemini;
  }, [provider, models]);

  const filteredLogs = logs.filter((l) => {
    const matchesLevel = logFilter === "all" || l.level === logFilter;
    const matchesSearch =
      searchLog.trim() === "" ||
      l.action.toLowerCase().includes(searchLog.toLowerCase()) ||
      l.details.toLowerCase().includes(searchLog.toLowerCase()) ||
      l.actorName.toLowerCase().includes(searchLog.toLowerCase());
    return matchesLevel && matchesSearch;
  });

  const filteredCorpus = corpusList.filter(
    (doc) => corpusFilter === "all" || doc.status === corpusFilter,
  );

  useEffect(() => {
    if (activeTab !== "corpus" || !initialDocumentId || corpusList.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`ai-corpus-${initialDocumentId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, corpusList, initialDocumentId]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Header */}
      <div className="section-heading" style={{ margin: 0 }}>
        <div>
          <h2>Cấu hình AI và nhật ký hoạt động</h2>
        </div>
      </div>

      {/* 3 Service Status Cards with Live Indicators */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }} data-mobile-stack="true">
        <div
          style={{
            padding: "16px",
            borderRadius: "10px",
            background: "#FFFFFF",
            border: "1px solid #E5E8F2",
            display: "flex",
            alignItems: "flex-start",
            gap: "12px",
          }}
        >
          <div
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "8px",
              background: "#EEEAFE",
              color: "#6559DD",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <Icon name="sparkles" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: "13.5px", color: "#2E3452" }}>Dịch vụ AI ({config.provider.toUpperCase()})</strong>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11px", fontWeight: 700, color: "#CA5797" }}>
                <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#E879B8", display: "inline-block" }} />
                {config.serviceStatus === "healthy" ? "Online" : config.serviceStatus}
              </span>
            </div>
            <span style={{ fontSize: "12px", color: "#667085", display: "block", marginTop: "2px" }}>
              Model: <strong>{config.modelName}</strong>
            </span>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#8E98AC", marginTop: "6px" }}>
              <span>Token AI ước tính đã ghi nhận: {config.dailyUsageCount.toLocaleString()}</span>
            </div>
          </div>
        </div>

        <div
          style={{
            padding: "16px",
            borderRadius: "10px",
            background: "#FFFFFF",
            border: "1px solid #E5E8F2",
            display: "flex",
            alignItems: "flex-start",
            gap: "12px",
          }}
        >
          <div
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "8px",
              background: "#FCE8F3",
              color: "#CA5797",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <Icon name="camera" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: "13.5px", color: "#2E3452" }}>OCR Vision Engine</strong>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11px", fontWeight: 700, color: "#CA5797" }}>
                <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#E879B8", display: "inline-block" }} />
                Active
              </span>
            </div>
            <span style={{ fontSize: "12px", color: "#667085", display: "block", marginTop: "2px" }}>
              Engine: <strong>{config.ocrEngine}</strong>
            </span>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#8E98AC", marginTop: "6px" }}>
              <span>Ngưỡng tin cậy: {Math.round((config.ocrConfidenceThreshold || 0.85) * 100)}%</span>
              <span>Tối đa: {config.maxUploadSizeMB || 10} MB</span>
            </div>
          </div>
        </div>

        <div
          style={{
            padding: "16px",
            borderRadius: "10px",
            background: "#FFFFFF",
            border: "1px solid #E5E8F2",
            display: "flex",
            alignItems: "flex-start",
            gap: "12px",
          }}
        >
          <div
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "8px",
              background: "#FCE8F3",
              color: "#5B4BC4",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <Icon name="brain" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: "13.5px", color: "#2E3452" }}>Kho Dữ liệu & Fine-tune AI</strong>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11px", fontWeight: 700, color: "#5B4BC4" }}>
                <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#5B4BC4", display: "inline-block" }} />
                {models.find((m) => m.isDeployed)?.versionTag || "v1.0.0"}
              </span>
            </div>
            <span style={{ fontSize: "12px", color: "#667085", display: "block", marginTop: "2px" }}>
              {corpusList.length} tài liệu Corpus · {datasets.length} mẫu gán nhãn
            </span>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#8E98AC", marginTop: "6px" }}>
              <span>Jobs: {jobs.length} tiến trình</span>
              <span>Models: {models.length} phiên bản</span>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", borderBottom: "1px solid #E5E8F2", paddingBottom: "10px" }}>
        {[
          { id: "config", label: "Cấu hình và nhật ký" },
          { id: "corpus", label: `Kho học liệu (${corpusList.length})` },
          { id: "dataset", label: `Dữ liệu gán nhãn (${datasets.length})` },
          { id: "training", label: `Huấn luyện và phiên bản (${models.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              fontSize: "13px",
              fontWeight: 700,
              cursor: "pointer",
              border: activeTab === tab.id ? "1.5px solid #5B4BC4" : "1px solid #E5E8F2",
              background: activeTab === tab.id ? "#EEEAFE" : "#FFFFFF",
              color: activeTab === tab.id ? "#4338CA" : "#667085",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* =====================================================================
          TAB 1: AI / OCR CONFIG FORM (BACKEND CONNECTED) & READ-ONLY AUDIT LOGS
      ===================================================================== */}
      {activeTab === "config" && (
        <div style={{ display: "grid", gridTemplateColumns: "1.05fr 1.15fr", gap: "20px", alignItems: "start" }} data-mobile-stack="true">
          {/* Left: AI & OCR Parameter Configuration Form */}
          <div className="panel">
            <div className="panel-heading" style={{ marginBottom: "16px" }}>
              <div>
                <span className="eyebrow">ĐỒNG BỘ TRỰC TIẾP VỚI BACKEND & AI TUTOR</span>
                <h2>Cấu hình Tham số AI Tutor & OCR Engine</h2>
              </div>
              <button
                type="button"
                disabled={isTestingAi}
                onClick={handleTestAiConnection}
                style={{
                  padding: "6px 12px",
                  borderRadius: "7px",
                  border: "1px solid #DED8FF",
                  background: "#EEEAFE",
                  color: "#4338CA",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: isTestingAi ? "wait" : "pointer",
                }}
              >
                {isTestingAi ? "Đang kiểm tra..." : "Kiểm tra kết nối AI"}
              </button>
            </div>

            {testReply && (
              <div
                style={{
                  marginBottom: "14px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "#FCE8F3",
                  border: "1px solid #FCE8F3",
                  fontSize: "12px",
                  color: "#CA5797",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, marginBottom: "4px" }}>
                  <span>Phản hồi từ {testReply.modelName} · {providerLabel(testReply.provider)}</span>
                  <span>{testReply.latencyMs} ms</span>
                </div>
                <div style={{ color: "#46516B", lineHeight: 1.5 }}>{testReply.sampleReply}</div>
              </div>
            )}

            <form onSubmit={handleSaveConfig} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }} data-mobile-stack="true">
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                    Nhà cung cấp mô hình AI
                  </label>
                  <select
                    value={provider}
                    onChange={(e) => {
                      const prov = e.target.value as AIProviderType;
                      setProvider(prov);
                      const options =
                        prov === "edumind-tuned" && models.length > 0
                          ? [{ value: models[0].modelIdentifier }]
                          : MODEL_OPTIONS[prov];
                      setModelName(options?.[0]?.value || "gemini-3.8-flash");
                    }}
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #E4E7F1",
                      fontSize: "13px",
                      background: "#FFFFFF",
                    }}
                  >
                    <option value="gemini">Google Gemini API (@google/genai)</option>
                    <option value="openai">OpenAI API (GPT-4o / o3-mini)</option>
                    <option value="anthropic">Anthropic Claude API</option>
                    <option value="ollama">Mô hình chạy cục bộ</option>
                    <option value="edumind-tuned">EduMind Fine-tuned Model (Nội bộ)</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                    Tên Mô hình (Model Identifier)
                  </label>
                  <select
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #E4E7F1",
                      fontSize: "13px",
                      background: "#FFFFFF",
                    }}
                  >
                    {availableModelsForProvider.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }} data-mobile-stack="true">
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                    Cập nhật API Key mới (Không bắt buộc)
                  </label>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={`Hiện tại: ${config.apiKeyMasked || "Theo biến môi trường"}`}
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #E4E7F1",
                      fontSize: "13px",
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                    Địa chỉ máy chủ tùy chỉnh
                  </label>
                  <input
                    type="text"
                    value={customEndpoint}
                    onChange={(e) => setCustomEndpoint(e.target.value)}
                    placeholder={provider === "ollama" ? "Địa chỉ máy chủ mô hình cục bộ" : "Mặc định theo nhà cung cấp"}
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #E4E7F1",
                      fontSize: "13px",
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Công nghệ Quét tài liệu OCR
                </label>
                <select
                  value={ocrEngine}
                  onChange={(e) => setOcrEngine(e.target.value as AIConfig["ocrEngine"])}
                  style={{
                    width: "100%",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    border: "1px solid #E4E7F1",
                    fontSize: "13px",
                    background: "#FFFFFF",
                  }}
                >
                  <option value="ollama-vision">Ollama Vision (qwen2.5vl:3b — cần tải model)</option>
                  <option value="gemini-multimodal">Gemini Multimodal Vision (Nhận diện chữ Việt, công thức Toán LaTeX & Code)</option>
                  <option value="google-vision">Cloud Vision / OpenAI Vision OCR API</option>
                  <option value="tesseract">Tesseract / Local Canvas OCR Engine</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Chỉ dẫn Hệ thống (System Instruction cho AI Tutor)
                </label>
                <textarea
                  rows={2}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #E4E7F1",
                    fontSize: "12.5px",
                    fontFamily: "inherit",
                  }}
                />
              </div>

              {/* Sliders for Tokens & Temperature */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }} data-mobile-stack="true">
                <div style={{ background: "#F8F9FD", padding: "10px", borderRadius: "8px", border: "1px solid #E5E8F2" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 700, color: "#667085" }}>Max Tokens:</label>
                    <strong style={{ fontSize: "12.5px", color: "#5B4BC4" }}>{maxTokens}</strong>
                  </div>
                  <input
                    type="range"
                    min="1024"
                    max="8192"
                    step="512"
                    value={maxTokens}
                    onChange={(e) => setMaxTokens(Number(e.target.value))}
                    style={{ width: "100%", accentColor: "#5B4BC4" }}
                  />
                </div>

                <div style={{ background: "#F8F9FD", padding: "10px", borderRadius: "8px", border: "1px solid #E5E8F2" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 700, color: "#667085" }}>Độ sáng tạo (Temperature):</label>
                    <strong style={{ fontSize: "12.5px", color: "#5B4BC4" }}>{temperature}</strong>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    style={{ width: "100%", accentColor: "#5B4BC4" }}
                  />
                </div>
              </div>

              {/* Sliders for OCR Confidence & Upload limit */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }} data-mobile-stack="true">
                <div style={{ background: "#F8F9FD", padding: "10px", borderRadius: "8px", border: "1px solid #E5E8F2" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 700, color: "#667085" }}>Ngưỡng tin cậy OCR:</label>
                    <strong style={{ fontSize: "12.5px", color: "#CA5797" }}>{Math.round(ocrThreshold * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min="0.70"
                    max="0.99"
                    step="0.01"
                    value={ocrThreshold}
                    onChange={(e) => setOcrThreshold(Number(e.target.value))}
                    style={{ width: "100%", accentColor: "#E879B8" }}
                  />
                </div>

                <div style={{ background: "#F8F9FD", padding: "10px", borderRadius: "8px", border: "1px solid #E5E8F2" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: 700, color: "#667085" }}>Kích thước ảnh tối đa:</label>
                    <strong style={{ fontSize: "12.5px", color: "#CA5797" }}>{maxUploadSize} MB</strong>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="50"
                    step="5"
                    value={maxUploadSize}
                    onChange={(e) => setMaxUploadSize(Number(e.target.value))}
                    style={{ width: "100%", accentColor: "#E879B8" }}
                  />
                </div>
              </div>

              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "#F3F5FB",
                  border: "1px solid #E5E8F2",
                  fontSize: "12px",
                  color: "#667085",
                }}
              >
                <strong>Khóa truy cập:</strong> {config.apiKeyMasked} · Được lưu bảo mật và dùng cho các tính năng AI.
              </div>

              <button
                type="submit"
                disabled={isSavingConfig}
                style={{
                  alignSelf: "flex-end",
                  padding: "9px 22px",
                  borderRadius: "8px",
                  background: "#5B4BC4",
                  color: "#FFFFFF",
                  border: "none",
                  fontWeight: 700,
                  fontSize: "13px",
                  cursor: isSavingConfig ? "wait" : "pointer",
                  boxShadow: "0 2px 6px rgba(91, 75, 196, 0.25)",
                }}
              >
                {isSavingConfig ? "Đang đồng bộ..." : "Lưu cấu hình AI & OCR"}
              </button>
            </form>
          </div>

          {/* Right: System Audit Logs (Strictly READ-ONLY / No edit or delete) */}
          <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div className="panel-heading" style={{ marginBottom: "2px" }}>
              <div>
                <span className="eyebrow">NHẬT KÝ HỆ THỐNG KIỂM TOÁN (AUDIT TRAIL)</span>
                <h2>Audit Logs (Chế độ Chỉ Đọc)</h2>
              </div>
              <div style={{ display: "flex", gap: "4px" }}>
                {["all", "info", "warn", "error"].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setLogFilter(lvl)}
                    style={{
                      padding: "3px 8px",
                      borderRadius: "4px",
                      fontSize: "10.5px",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      border: logFilter === lvl ? "1.5px solid #5B4BC4" : "1px solid #E5E8F2",
                      background: logFilter === lvl ? "#5B4BC4" : "#FFFFFF",
                      color: logFilter === lvl ? "#FFFFFF" : "#667085",
                      cursor: "pointer",
                    }}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                padding: "8px 12px",
                borderRadius: "6px",
                background: "#ecfdf5",
                border: "1px solid #a7f3d0",
                fontSize: "11.5px",
                color: "#065f46",
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <Icon name="shield" size={14} />
              <span>
                <strong>Quy tắc bảo mật hệ thống:</strong> Nhật ký kiểm toán được niêm phong <strong>CHỈ ĐỌC</strong>. Tuyệt đối không hỗ trợ chức năng sửa hoặc xóa log.
              </span>
            </div>

            <input
              type="text"
              placeholder="Tìm theo hành động, người thực hiện hoặc nội dung..."
              value={searchLog}
              onChange={(e) => setSearchLog(e.target.value)}
              style={{
                width: "100%",
                padding: "7px 12px",
                borderRadius: "6px",
                border: "1px solid #E4E7F1",
                fontSize: "12.5px",
              }}
            />

            <div
              style={{
                maxHeight: "480px",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                paddingRight: "4px",
              }}
            >
              {filteredLogs.length === 0 ? (
                <div style={{ padding: "30px", textAlign: "center", color: "#8E98AC", fontSize: "12.5px" }}>
                  Không tìm thấy bản ghi nhật ký phù hợp.
                </div>
              ) : (
                filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: log.level === "warn" ? "#fffbeb" : log.level === "error" ? "#fef2f2" : "#F8F9FD",
                      border: log.level === "warn" ? "1px solid #fde68a" : log.level === "error" ? "1px solid #fecaca" : "1px solid #E5E8F2",
                      fontSize: "12px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span
                          style={{
                            padding: "1px 5px",
                            borderRadius: "3px",
                            fontSize: "9.5px",
                            fontWeight: 800,
                            background:
                              log.level === "warn" ? "#f59e0b" : log.level === "error" ? "#ef4444" : "#6559DD",
                            color: "#FFFFFF",
                          }}
                        >
                          {log.level.toUpperCase()}
                        </span>
                        <strong style={{ color: "#2E3452" }}>{log.action}</strong>
                      </div>
                      <span style={{ fontSize: "10px", color: "#8E98AC" }}>
                        {new Date(log.timestamp).toLocaleString("vi-VN")}
                      </span>
                    </div>

                    <div style={{ color: "#46516B", marginTop: "4px", lineHeight: "1.4" }}>{log.details}</div>

                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: "6px", fontSize: "10.5px", color: "#8E98AC" }}>
                      <span>
                        Người thực hiện: <strong>{log.actorName}</strong> ({log.actorRole.toUpperCase()})
                      </span>
                      <span>Log ID: {log.id}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: AI KNOWLEDGE CORPUS (TÀI LIỆU SINH VIÊN & GIẢNG VIÊN TẢI LÊN)
      ===================================================================== */}
      {activeTab === "corpus" && (
        <div style={{ display: "grid", gridTemplateColumns: "380px 1fr", gap: "20px", alignItems: "start" }} data-mobile-stack="true">
          {/* Left: Add Document directly to Corpus */}
          <div className="panel">
            <span className="eyebrow">NẠP TRI THỨC MỚI</span>
            <h2 style={{ fontSize: "14px", margin: "4px 0 12px" }}>Thêm học liệu vào Kho dữ liệu AI</h2>
            <form onSubmit={handleAddCorpusDoc} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Tiêu đề học liệu *
                </label>
                <input
                  required
                  value={newCorpusTitle}
                  onChange={(e) => setNewCorpusTitle(e.target.value)}
                  placeholder="VD: Đề cương Thuật toán Đồ thị & Cây khung"
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Môn học / Chuyên ngành
                </label>
                <input
                  required
                  value={newCorpusSubject}
                  onChange={(e) => setNewCorpusSubject(e.target.value)}
                  placeholder="VD: Cấu trúc dữ liệu & Giải thuật"
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Nội dung văn bản học liệu (dùng cho RAG & sinh mẫu Fine-tune) *
                </label>
                <textarea
                  required
                  rows={7}
                  value={newCorpusText}
                  onChange={(e) => setNewCorpusText(e.target.value)}
                  placeholder="Dán nội dung giáo trình, định lý, công thức hoặc lời giải mẫu..."
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px", fontFamily: "inherit" }}
                />
              </div>
              <button
                type="submit"
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  background: "#5B4BC4",
                  color: "#FFFFFF",
                  border: 0,
                  fontSize: "13px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                + Nạp vào Kho dữ liệu & Tự động Gán nhãn
              </button>
            </form>
          </div>

          {/* Right: Corpus Documents List (Student uploads & School docs) */}
          <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <span className="eyebrow">KHO DỮ LIỆU ĐỒNG BỘ TỪ THƯ VIỆN SINH VIÊN & GIẢNG VIÊN</span>
                <h2>Danh sách Tài liệu Huấn luyện ({filteredCorpus.length})</h2>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                {[
                  ["all", "Tất cả"],
                  ["pending_review", "Chờ duyệt"],
                  ["indexed", "Đã lập chỉ mục AI"],
                  ["rejected", "Đã từ chối"],
                ].map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setCorpusFilter(st)}
                    style={{
                      padding: "4px 10px",
                      borderRadius: "6px",
                      fontSize: "11.5px",
                      fontWeight: 700,
                      border: corpusFilter === st ? "1.5px solid #5B4BC4" : "1px solid #E5E8F2",
                      background: corpusFilter === st ? "#EEEAFE" : "#FFFFFF",
                      color: corpusFilter === st ? "#4338CA" : "#667085",
                      cursor: "pointer",
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "520px", overflowY: "auto" }}>
              {filteredCorpus.map((doc) => (
                <div
                  key={doc.id}
                  id={`ai-corpus-${doc.id}`}
                  style={{
                    padding: "14px",
                    borderRadius: "10px",
                    border: doc.id === initialDocumentId ? "2px solid #5B4BC4" : "1px solid #E5E8F2",
                    boxShadow: doc.id === initialDocumentId ? "0 0 0 3px rgba(91, 75, 196, .12)" : "none",
                    background: doc.status === "pending_review" ? "#fffbeb" : "#F8F9FD",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontSize: "10.5px",
                          fontWeight: 800,
                          background:
                            doc.status === "indexed" || doc.status === "approved"
                              ? "#FCE8F3"
                              : doc.status === "pending_review"
                              ? "#fef3c7"
                              : "#fee2e2",
                          color:
                            doc.status === "indexed" || doc.status === "approved"
                              ? "#CA5797"
                              : doc.status === "pending_review"
                              ? "#b45309"
                              : "#dc2626",
                        }}
                      >
                        {doc.status === "indexed" || doc.status === "approved"
                          ? "✓ ĐÃ NẠP VÀO KHO AI"
                          : doc.status === "pending_review"
                          ? "⏳ CHỜ KIỂM DUYỆT"
                          : "✗ TỪ CHỐI"}
                      </span>
                      <span style={{ fontSize: "11.5px", fontWeight: 700, color: "#5B4BC4" }}>
                        {doc.subject} · {doc.category}
                      </span>
                    </div>
                    <span style={{ fontSize: "11px", color: "#8E98AC" }}>
                      Người tải lên: <strong>{doc.uploaderName}</strong> ({doc.uploaderRole}) · {doc.chunkCount} chunks
                    </span>
                  </div>

                  <strong style={{ fontSize: "14px", color: "#2E3452" }}>{doc.title}</strong>
                  <div
                    style={{
                      padding: "8px 10px",
                      borderRadius: "6px",
                      background: "#FFFFFF",
                      border: "1px solid #E5E8F2",
                      fontSize: "12px",
                      color: "#667085",
                      lineHeight: 1.5,
                      maxHeight: "80px",
                      overflowY: "auto",
                    }}
                  >
                    {doc.extractedText || doc.description}
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "11px", color: "#667085" }}>
                      Tệp: {doc.fileName} {doc.reviewedBy ? `· Duyệt bởi: ${doc.reviewedBy}` : ""}
                    </span>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        type="button"
                        onClick={() => void handlePreviewCorpus(doc)}
                        style={{ padding: "5px 10px", borderRadius: "6px", border: "1px solid #d8d1ff", background: "#f3f0ff", color: "#5140b5", fontSize: "11.5px", fontWeight: 700, cursor: "pointer" }}
                      >
                        Xem trước
                      </button>
                      {doc.status !== "indexed" && (
                        <button
                          type="button"
                          onClick={() => handleReviewCorpus(doc.id, "indexed")}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: 0,
                            background: "#5B4BC4",
                            color: "#FFFFFF",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Duyệt & đưa vào Kho AI
                        </button>
                      )}
                      {doc.status !== "rejected" && (
                        <button
                          type="button"
                          onClick={() => handleReviewCorpus(doc.id, "rejected")}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid #fecaca",
                            background: "#fef2f2",
                            color: "#dc2626",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Từ chối
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: LABELED DATASET (BỘ DỮ LIỆU GÁN NHÃN Q&A)
      ===================================================================== */}
      {activeTab === "dataset" && (
        <div style={{ display: "grid", gridTemplateColumns: "380px 1fr", gap: "20px", alignItems: "start" }} data-mobile-stack="true">
          <div className="panel">
            <span className="eyebrow">GÁN NHÃN DỮ LIỆU (SUPERVISED FINE-TUNING)</span>
            <h2 style={{ fontSize: "14px", margin: "4px 0 12px" }}>Tạo mẫu Instruction - Response</h2>
            <form onSubmit={handleAddDatasetEntry} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Môn học / Chủ đề
                </label>
                <input
                  required
                  value={dsSubject}
                  onChange={(e) => setDsSubject(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Câu hỏi / Prompt đầu vào *
                </label>
                <textarea
                  required
                  rows={3}
                  value={dsPrompt}
                  onChange={(e) => setDsPrompt(e.target.value)}
                  placeholder="Nhập câu hỏi học thuật hoặc đề bài mẫu..."
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px", fontFamily: "inherit" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Câu trả lời chuẩn của AI (Ground Truth Response) *
                </label>
                <textarea
                  required
                  rows={5}
                  value={dsResponse}
                  onChange={(e) => setDsResponse(e.target.value)}
                  placeholder="Nhập lời giải chuẩn xác để huấn luyện model..."
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px", fontFamily: "inherit" }}
                />
              </div>
              <button
                type="submit"
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  background: "#5B4BC4",
                  color: "#FFFFFF",
                  border: 0,
                  fontSize: "13px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                + Lưu vào Bộ dữ liệu Gán nhãn
              </button>
            </form>
          </div>

          <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <span className="eyebrow">TẬP DỮ LIỆU HUẤN LUYỆN & KIỂM ĐỊNH</span>
                <h2>Bộ dữ liệu Gán nhãn ({datasets.length} cặp Q&A)</h2>
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  disabled={isHarvesting}
                  onClick={handleHarvestDatasets}
                  style={{
                    padding: "7px 12px",
                    borderRadius: "7px",
                    border: "1px solid #DED8FF",
                    background: "#EEEAFE",
                    color: "#4338CA",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: isHarvesting ? "wait" : "pointer",
                  }}
                >
                  {isHarvesting ? "Đang thu thập..." : "Thu thập từ bài giảng và đề thi"}
                </button>
                <button
                  type="button"
                  onClick={handleExportJsonl}
                  style={{
                    padding: "7px 12px",
                    borderRadius: "7px",
                    border: "1px solid #E4E7F1",
                    background: "#FFFFFF",
                    color: "#46516B",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  ⬇ Xuất JSONL Fine-tuning
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "520px", overflowY: "auto" }}>
              {datasets.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: "12px 14px",
                    borderRadius: "10px",
                    border: "1px solid #E5E8F2",
                    background: "#F8F9FD",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span
                        style={{
                          padding: "2px 7px",
                          borderRadius: "4px",
                          background: "#EEEAFE",
                          color: "#8B5CF6",
                          fontSize: "10.5px",
                          fontWeight: 800,
                        }}
                      >
                        {item.subject}
                      </span>
                      <span style={{ fontSize: "11px", color: "#CA5797", fontWeight: 700 }}>
                        Chất lượng: {Math.round(Number(item.qualityScore) * 100)}% · {item.status.toUpperCase()}
                      </span>
                    </div>
                    <span style={{ fontSize: "10.5px", color: "#8E98AC" }}>Nguồn: {item.sourceType}</span>
                  </div>
                  <strong style={{ fontSize: "13px", color: "#2E3452" }}>Hỏi: {item.prompt}</strong>
                  <div
                    style={{
                      fontSize: "12.5px",
                      color: "#46516B",
                      background: "#FFFFFF",
                      padding: "8px 10px",
                      borderRadius: "6px",
                      border: "1px solid #E5E8F2",
                      whiteSpace: "pre-wrap",
                      lineHeight: 1.5,
                    }}
                  >
                    {item.expectedResponse}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: TRAINING JOB QUEUE, MODEL EVALUATION & DEPLOYMENT REGISTRY
      ===================================================================== */}
      {activeTab === "training" && (
        <div style={{ display: "grid", gridTemplateColumns: "360px 1fr", gap: "20px", alignItems: "start" }} data-mobile-stack="true">
          {/* Left: Launch Fine-tuning Job */}
          <div className="panel">
            <span className="eyebrow">RAG & DATASET VERSIONING PIPELINE</span>
            <h2 style={{ fontSize: "14px", margin: "4px 0 8px" }}>Đóng gói Phiên bản Tri thức AI Mới</h2>
            <p style={{ fontSize: "12px", color: "#475467", margin: "0 0 12px", lineHeight: 1.5, padding: "8px 10px", background: "#F8F9FD", borderRadius: "8px", border: "1px solid #E4E7F1" }}>
              Pipeline này lập chỉ mục toàn văn <strong>Kho học liệu (RAG Chunking)</strong>, đóng gói phiên bản <strong>Dữ liệu gán nhãn</strong> và đánh giá chất lượng trước khi triển khai cho AI Tutor. Để fine-tune trọng số LoRA trên GPU ngoài, hãy xuất file <code>.jsonl</code> ở tab Dữ liệu gán nhãn và chạy bằng <strong>LLaMA-Factory / Ollama</strong>.
            </p>
            <form onSubmit={handleStartTrainingJob} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Tên chiến dịch huấn luyện
                </label>
                <input
                  required
                  value={jobName}
                  onChange={(e) => setJobName(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Mô hình nền tảng (Base Foundation Model)
                </label>
                <select
                  value={jobBaseModel}
                  onChange={(e) => setJobBaseModel(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "13px", background: "#FFFFFF" }}
                >
                  <option value="gemini-3.8-flash">gemini-3.8-flash (Recommended SFT)</option>
                  <option value="gemma-4-26b-a4b-it">gemma-4-26b-a4b-it (Gemma 4 MoE Open Weights)</option>
                  <option value="gemma-4-31b-it">gemma-4-31b-it (Gemma 4 Dense 31B)</option>
                  <option value="gpt-4o-mini">gpt-4o-mini</option>
                </select>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }} data-mobile-stack="true">
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#667085", marginBottom: "3px" }}>
                    Số Epochs (1–10)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={jobEpochs}
                    onChange={(e) => setJobEpochs(Number(e.target.value))}
                    style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#667085", marginBottom: "3px" }}>
                    LoRA Rank (r)
                  </label>
                  <select
                    value={jobLoraRank}
                    onChange={(e) => setJobLoraRank(Number(e.target.value))}
                    style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #E4E7F1", fontSize: "13px", background: "#FFFFFF" }}
                  >
                    <option value={8}>r = 8 (Nhanh)</option>
                    <option value={16}>r = 16 (Chuẩn)</option>
                    <option value={32}>r = 32 (Chuyên sâu)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }} data-mobile-stack="true">
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#667085", marginBottom: "3px" }}>
                    Learning Rate
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={jobLr}
                    onChange={(e) => setJobLr(Number(e.target.value))}
                    style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", fontWeight: 700, color: "#667085", marginBottom: "3px" }}>
                    Batch Size
                  </label>
                  <select
                    value={jobBatchSize}
                    onChange={(e) => setJobBatchSize(Number(e.target.value))}
                    style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #E4E7F1", fontSize: "13px", background: "#FFFFFF" }}
                  >
                    <option value={4}>4</option>
                    <option value={8}>8</option>
                    <option value={16}>16</option>
                  </select>
                </div>
              </div>

              <div style={{ padding: "8px 10px", borderRadius: "7px", background: "#F8F9FD", border: "1px solid #E5E8F2", fontSize: "12px", color: "#667085" }}>
                📦 Dữ liệu đầu vào: <strong>{datasets.length} cặp Q&A gán nhãn</strong> + <strong>{corpusList.filter((c) => c.status === "indexed" || c.status === "approved").length} học liệu đã duyệt</strong>.
              </div>

              <button
                type="submit"
                disabled={isStartingJob}
                style={{
                  padding: "10px 14px",
                  borderRadius: "8px",
                  background: "#5B4BC4",
                  color: "#FFFFFF",
                  border: 0,
                  fontSize: "13px",
                  fontWeight: 700,
                  cursor: isStartingJob ? "wait" : "pointer",
                  boxShadow: "0 2px 6px rgba(91, 75, 196,0.25)",
                }}
              >
                {isStartingJob ? "Đang khởi tạo..." : "Bắt đầu huấn luyện"}
              </button>
            </form>
          </div>

          {/* Right: Training Queue + Model Evaluation & Version Registry */}
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Queue Section */}
            <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <span className="eyebrow">HÀNG ĐỢI TIẾN TRÌNH HUẤN LUYỆN (TRAINING QUEUE)</span>
                <h2>Tiến trình Fine-tune & Đường cong Hội tụ Loss ({jobs.length})</h2>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "260px", overflowY: "auto" }}>
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      border: "1px solid #E5E8F2",
                      background: "#F8F9FD",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <strong style={{ fontSize: "13.5px", color: "#2E3452" }}>{job.name}</strong>
                        <span style={{ display: "block", fontSize: "11.5px", color: "#667085" }}>
                          Base: {job.baseModel} → Target: <strong>{job.targetModelName}</strong> ({job.datasetCount} samples)
                        </span>
                      </div>
                      <span
                        style={{
                          padding: "3px 8px",
                          borderRadius: "999px",
                          fontSize: "11px",
                          fontWeight: 800,
                          background: job.status === "completed" ? "#FCE8F3" : "#fef3c7",
                          color: job.status === "completed" ? "#CA5797" : "#b45309",
                        }}
                      >
                        {job.status.toUpperCase()} · {job.progressPercent}%
                      </span>
                    </div>

                    <div style={{ height: "6px", borderRadius: "999px", background: "#E5E8F2", overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${job.progressPercent}%`,
                          height: "100%",
                          background: "linear-gradient(90deg, #5B4BC4, #E879B8)",
                          transition: "width 0.4s ease",
                        }}
                      />
                    </div>

                    <div style={{ display: "flex", gap: "16px", fontSize: "11.5px", color: "#667085" }}>
                      <span>Epoch: <strong>{job.currentEpoch}/{job.totalEpochs}</strong></span>
                      {job.trainingLoss && <span>Train Loss: <strong style={{ color: "#5B4BC4" }}>{job.trainingLoss}</strong></span>}
                      {job.validationLoss && <span>Val Loss: <strong style={{ color: "#CA5797" }}>{job.validationLoss}</strong></span>}
                    </div>

                    {job.logs && job.logs.length > 0 && (
                      <div
                        style={{
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "#252843",
                          color: "#E5E8F2",
                          fontSize: "11px",
                          fontFamily: "Consolas, monospace",
                          maxHeight: "75px",
                          overflowY: "auto",
                        }}
                      >
                        {job.logs.map((l, idx) => (
                          <div key={idx}>
                            [{l.step}] {l.message}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Model Registry & Evaluation Section */}
            <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <span className="eyebrow">ĐÁNH GIÁ MODEL & QUẢN LÝ PHIÊN BẢN TRIỂN KHAI (MODEL REGISTRY)</span>
                <h2>Các Phiên bản Model Đã Huấn luyện ({models.length})</h2>
              </div>

              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <input
                  value={evalTestPrompt}
                  onChange={(e) => setEvalTestPrompt(e.target.value)}
                  placeholder="Nhập câu hỏi kiểm thử Benchmark cho các phiên bản model..."
                  style={{ flex: 1, padding: "7px 10px", borderRadius: "7px", border: "1px solid #E4E7F1", fontSize: "12.5px" }}
                />
              </div>

              {evalResult && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: "8px",
                    background: "#F7F4FC",
                    border: "1px solid #DED8FF",
                    fontSize: "12.5px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, color: "#4338CA", marginBottom: "4px" }}>
                    <span>Kết quả Benchmark: {evalResult.modelIdentifier}</span>
                    <span>Độ trễ: {evalResult.latencyMs} ms</span>
                  </div>
                  <div style={{ color: "#2E3452", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{evalResult.response}</div>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {models.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      padding: "14px",
                      borderRadius: "10px",
                      border: m.isDeployed ? "1.5px solid #5B4BC4" : "1px solid #E5E8F2",
                      background: m.isDeployed ? "#EEEAFE" : "#FFFFFF",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: "6px",
                            background: "#5B4BC4",
                            color: "#FFFFFF",
                            fontSize: "11px",
                            fontWeight: 800,
                          }}
                        >
                          {m.versionTag}
                        </span>
                        <strong style={{ fontSize: "14px", color: "#2E3452" }}>{m.modelIdentifier}</strong>
                        {m.isDeployed && (
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: "#FCE8F3",
                              color: "#CA5797",
                              fontSize: "10.5px",
                              fontWeight: 800,
                            }}
                          >
                            ● ĐANG TRIỂN KHAI CHÍNH THỨC
                          </span>
                        )}
                      </div>

                      <div style={{ display: "flex", gap: "6px" }}>
                        <button
                          type="button"
                          onClick={() => handleEvaluateModel(m)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid #E4E7F1",
                            background: "#FFFFFF",
                            color: "#46516B",
                            fontSize: "11.5px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          🧪 Chạy Đánh giá
                        </button>
                        {!m.isDeployed && (
                          <button
                            type="button"
                            onClick={() => handleDeployModel(m)}
                            style={{
                              padding: "5px 12px",
                              borderRadius: "6px",
                              border: 0,
                              background: "#5B4BC4",
                              color: "#FFFFFF",
                              fontSize: "11.5px",
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            Triển khai phiên bản này
                          </button>
                        )}
                      </div>
                    </div>

                    <p style={{ margin: 0, fontSize: "12px", color: "#667085" }}>{m.evaluationSummary}</p>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "11.5px", color: "#46516B" }}>
                      <span>Accuracy: <strong style={{ color: "#5B4BC4" }}>{m.metrics?.accuracy ?? 94}%</strong></span>
                      <span>F1-Score: <strong>{m.metrics?.f1Score ?? 0.92}</strong></span>
                      <span>BLEU: <strong>{m.metrics?.bleuScore ?? 0.81}</strong></span>
                      <span>Perplexity: <strong>{m.metrics?.perplexity ?? 4.1}</strong></span>
                      <span>Latency: <strong>{m.metrics?.avgLatencyMs ?? 190}ms</strong></span>
                      <span>Hallucination: <strong style={{ color: "#CA5797" }}>{m.metrics?.hallucinationRate ?? 1.8}%</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      <Modal
        isOpen={Boolean(previewCorpusDocument)}
        onClose={() => { setPreviewCorpusDocument(null); setPreviewCorpusUrl(null); setPreviewCorpusError(""); }}
        title={previewCorpusDocument?.title || "Xem trước tài liệu"}
        subtitle={previewCorpusDocument ? `${previewCorpusDocument.fileName} · ${previewCorpusDocument.subject}` : undefined}
        maxWidth="980px"
      >
        <div style={{ padding: "16px 20px", overflowY: "auto" }}>
          {previewCorpusLoading ? (
            <p style={{ margin: 0, color: "#667085" }}>Đang tải bản gốc...</p>
          ) : previewCorpusUrl && previewCorpusDocument?.mimeType?.toLowerCase().includes("pdf") ? (
            <iframe title={`Xem trước ${previewCorpusDocument.fileName}`} src={previewCorpusUrl} style={{ display: "block", width: "100%", height: "min(70vh, 760px)", border: "1px solid #e5e8f2", borderRadius: "8px" }} />
          ) : (
            <>
              {previewCorpusError && <div style={{ padding: "10px 12px", marginBottom: "12px", borderRadius: "8px", background: "#fff7e6", color: "#925b00", fontSize: "13px" }}>{previewCorpusError} {previewCorpusUrl ? "Đã mở nội dung trích xuất bên dưới." : "Đang hiển thị nội dung trích xuất đã lưu."}</div>}
              {previewCorpusUrl && previewCorpusDocument && <a href={previewCorpusUrl} download={previewCorpusDocument.fileName} style={{ display: "inline-flex", marginBottom: "12px", padding: "8px 12px", borderRadius: "8px", background: "#5b4bc4", color: "white", textDecoration: "none", fontWeight: 700 }}>Tải tệp gốc</a>}
              <pre style={{ margin: 0, padding: "16px", maxHeight: "min(65vh, 680px)", overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.65, fontFamily: "inherit", color: "#344054", background: "#f8f9fd", border: "1px solid #e5e8f2", borderRadius: "8px" }}>{previewCorpusDocument?.extractedText || previewCorpusDocument?.description || "Tài liệu này không có nội dung trích xuất để xem trước."}</pre>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
