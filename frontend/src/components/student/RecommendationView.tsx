// ============================================================================
// EDUMIND AI - STUDENT RECOMMENDATIONS COMPONENT (MODULE 11)
// Đề xuất học tập cá nhân hóa tự động: Phân tích tiến độ khóa học, điểm số
// bài kiểm tra, lịch sử hỏi đáp AI Tutor & Quét OCR để tự sinh gợi ý mới.
// ============================================================================

"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { Recommendation } from "@/types";
import { apiClient } from "@/services/apiClient";
import { useToast } from "@/context/ToastContext";
import { Icon } from "@/components/ui/Icons";

interface RecommendationViewProps {
  onNavigate: (viewId: string) => void;
  onOpenCourse?: (courseId: string) => void;
}

export function RecommendationView({ onNavigate, onOpenCourse }: RecommendationViewProps) {
  const { currentUser } = useAuth();
  const { success, info, warning } = useToast();

  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [filterTab, setFilterTab] = useState<"all" | "unread" | "read">("all");
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeModel, setActiveModel] = useState("gemini-3.8-flash");

  const loadRecommendations = useCallback(async () => {
    try {
      const [remoteList, runtime] = await Promise.all([
        apiClient.getRecommendations(false),
        apiClient.getAiRuntimeStatus().catch(() => null),
      ]);
      if (runtime?.modelName) setActiveModel(runtime.modelName);
      setRecommendations(remoteList);
    } catch (error) {
      setRecommendations([]);
      warning("Không tải được đề xuất", error instanceof Error ? error.message : "Vui lòng kiểm tra kết nối rồi thử lại.");
    }
  }, [currentUser.id]);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  const handleMarkAsRead = async (recId: string) => {
    try {
      await apiClient.markRecommendationRead(recId);
      setRecommendations((prev) => prev.map((r) => (r.id === recId ? { ...r, isRead: true } : r)));
      success("Đã đánh dấu đã xem", "Gợi ý này đã được chuyển vào mục đã đọc.");
    } catch (error) {
      warning("Chưa thể cập nhật đề xuất", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const handleDismiss = async (recId: string) => {
    try {
      await apiClient.dismissRecommendation(recId);
      setRecommendations((prev) => prev.filter((r) => r.id !== recId));
      info("Đã bỏ qua gợi ý", "Đề xuất đã được ẩn khỏi danh sách của bạn.");
    } catch (error) {
      warning("Chưa thể bỏ qua đề xuất", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const handleAction = (rec: Recommendation) => {
    void handleMarkAsRead(rec.id);

    if (rec.type === "exercise") {
      onNavigate("student_quiz");
    } else if (rec.courseId && onOpenCourse && rec.type === "review") {
      onOpenCourse(rec.courseId);
    } else if (rec.type === "course") {
      onNavigate("student_courses");
    } else if (rec.type === "tip") {
      onNavigate("student_tutor");
    } else {
      onNavigate("student_learn");
    }
  };

  const handleGeneratePersonalized = async () => {
    setIsGenerating(true);
    try {
      const generated = await apiClient.generateRecommendations();
      setRecommendations(generated);
      setFilterTab("all");
      success(
        "Đã phân tích & sinh lộ trình cá nhân hóa mới!",
        `Engine AI (${activeModel}) đã tổng hợp tiến độ bài học, điểm bài thi và lịch sử AI Tutor của bạn.`,
      );
    } catch (error) {
      warning("Chưa thể tạo đề xuất", error instanceof Error ? error.message : "Dịch vụ chưa phản hồi. Vui lòng thử lại.");
    } finally {
      setIsGenerating(false);
    }
  };

  const filtered = recommendations.filter((r) => {
    if (filterTab === "unread") return !r.isRead;
    if (filterTab === "read") return r.isRead;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Header */}
      <div className="section-heading" style={{ margin: 0 }}>
        <div>
          <span className="eyebrow">MODULE 11: ĐỀ XUẤT HỌC TẬP THÔNG MINH (AI ADAPTIVE ENGINE)</span>
          <h2>Lộ trình & Gợi ý Bài học Cá nhân hóa</h2>
        </div>
        <button
          onClick={() => void handleGeneratePersonalized()}
          disabled={isGenerating}
          className="quick-action"
          style={{
            cursor: isGenerating ? "wait" : "pointer",
            background: "#5B4BC4",
            color: "#FFFFFF",
            borderColor: "#5B4BC4",
          }}
        >
          <Icon name="sparkles" size={13} />{" "}
          {isGenerating ? "AI đang phân tích hồ sơ..." : "Phân tích & Sinh gợi ý AI mới"}
        </button>
      </div>

      {/* AI Engine Banner */}
      <div
        style={{
          padding: "16px 20px",
          borderRadius: "12px",
          background: "linear-gradient(135deg, #F0F5FF 0%, #F7F4FC 100%)",
          border: "1px solid #DDEBFA",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "14px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div
            style={{
              width: "42px",
              height: "42px",
              borderRadius: "10px",
              background: "#5B4BC4",
              color: "#FFFFFF",
              display: "grid",
              placeItems: "center",
              boxShadow: "0 4px 10px rgba(91, 75, 196, 0.25)",
            }}
          >
            <Icon name="sparkles" size={20} />
          </div>
          <div>
            <strong style={{ fontSize: "14px", color: "#2E3452", display: "block" }}>
              EduMind Adaptive Learning Engine · Model: {activeModel}
            </strong>
            <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#667085" }}>
              Thuật toán tự động tổng hợp tiến độ từng bài học, kết quả chấm điểm Quiz, lịch sử hỏi đáp AI Tutor và bản quét OCR để sinh đề xuất cá nhân hóa cho riêng bạn.
            </p>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div style={{ display: "flex", gap: "8px" }}>
        {[
          { id: "all", label: `Tất cả đề xuất (${recommendations.length})` },
          { id: "unread", label: `Chưa xem (${recommendations.filter((r) => !r.isRead).length})` },
          { id: "read", label: `Đã xem (${recommendations.filter((r) => r.isRead).length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilterTab(tab.id as typeof filterTab)}
            style={{
              padding: "6px 14px",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
              border: filterTab === tab.id ? "1.5px solid #5B4BC4" : "1px solid #E5E8F2",
              background: filterTab === tab.id ? "#EEEAFE" : "#FFFFFF",
              color: filterTab === tab.id ? "#4338CA" : "#667085",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Recommendations Cards Grid */}
      {filtered.length === 0 ? (
        <div
          style={{
            padding: "56px 24px",
            textAlign: "center",
            background: "linear-gradient(135deg, #F8F9FD 0%, #F7F4FC 100%)",
            borderRadius: "16px",
            border: "2px dashed #DED8FF",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "64px",
              height: "64px",
              borderRadius: "16px",
              background: "linear-gradient(135deg, #EEEAFE, #EEEAFE)",
              display: "grid",
              placeItems: "center",
              color: "#6559DD",
            }}
          >
            <Icon name="sparkles" size={28} />
          </div>
          <div>
            <strong style={{ fontSize: "15px", color: "#2E3452", display: "block" }}>
              {filterTab === "unread"
                ? "Bạn đã xem hết tất cả gợi ý!"
                : filterTab === "read"
                ? "Chưa có gợi ý nào được đánh dấu đã xem"
                : "Không có đề xuất nào trong mục này"}
            </strong>
            <p style={{ fontSize: "13px", color: "#667085", margin: "6px 0 0", maxWidth: "380px", lineHeight: "1.6" }}>
              {filterTab === "unread"
                ? "Tuyệt vời! Hãy bấm nút bên dưới để AI phân tích tiến độ mới nhất và tạo thêm gợi ý phù hợp với bạn."
                : filterTab === "read"
                ? 'Hãy tương tác với các gợi ý học tập, nhấn "Đã xem" để chúng xuất hiện ở đây.'
                : "Bấm nút bên dưới để AI phân tích tiến độ khóa học, điểm thi và lịch sử học tập của bạn."}
            </p>
          </div>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
            <button
              onClick={() => void handleGeneratePersonalized()}
              disabled={isGenerating}
              style={{
                padding: "9px 20px",
                borderRadius: "8px",
                background: "#5B4BC4",
                color: "#FFFFFF",
                border: "none",
                fontSize: "13px",
                fontWeight: 700,
                cursor: isGenerating ? "wait" : "pointer",
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <Icon name="refresh" size={14} />{" "}
              {isGenerating ? "Đang phân tích..." : "Tạo lại gợi ý mới"}
            </button>
            {filterTab !== "all" && (
              <button
                onClick={() => setFilterTab("all")}
                style={{
                  padding: "9px 20px",
                  borderRadius: "8px",
                  background: "#FFFFFF",
                  color: "#5B4BC4",
                  border: "1.5px solid #DED8FF",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Xem tất cả đề xuất
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "16px" }}>
          {filtered.map((rec) => (
            <div
              key={rec.id}
              style={{
                padding: "20px",
                borderRadius: "12px",
                background: "#FFFFFF",
                border: rec.isRead ? "1px solid #E5E8F2" : "1.5px solid #DED8FF",
                boxShadow: rec.isRead ? "0 2px 6px rgba(0,0,0,0.02)" : "0 6px 16px rgba(91, 75, 196, 0.08)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "14px",
                position: "relative",
              }}
            >
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: "4px",
                      fontSize: "10.5px",
                      fontWeight: 800,
                      background:
                        rec.type === "course"
                          ? "#EEEAFE"
                          : rec.type === "exercise"
                          ? "#fef3c7"
                          : rec.type === "tip"
                          ? "#FCE8F3"
                          : "#ecfdf5",
                      color:
                        rec.type === "course"
                          ? "#6559DD"
                          : rec.type === "exercise"
                          ? "#b45309"
                          : rec.type === "tip"
                          ? "#CA5797"
                          : "#047857",
                    }}
                  >
                    {rec.type === "course"
                      ? "KHÓA HỌC BỔ TRỢ"
                      : rec.type === "exercise"
                      ? "BÀI TẬP ÔN LUYỆN"
                      : rec.type === "tip"
                      ? "GỢI Ý TỪ AI TUTOR / OCR"
                      : "BÀI GIẢNG TIẾP THEO"}
                  </span>

                  <span
                    style={{
                      padding: "1px 6px",
                      borderRadius: "4px",
                      fontSize: "10px",
                      fontWeight: 700,
                      background: rec.isRead ? "#F3F5FB" : "#F0F5FF",
                      color: rec.isRead ? "#8E98AC" : "#5B4BC4",
                    }}
                  >
                    {rec.isRead ? "ĐÃ XEM" : "● GỢI Ý MỚI"}
                  </span>
                </div>

                <div style={{ fontSize: "11.5px", color: "#6559DD", fontWeight: 700, marginBottom: "6px" }}>
                  ✦ {rec.reason || "Dựa trên tiến độ và kết quả làm bài của bạn"}
                </div>

                <h3 style={{ margin: "0 0 6px", fontSize: "15px", color: "#2E3452", fontWeight: 700, lineHeight: "1.4" }}>
                  {rec.title}
                </h3>

                <p style={{ margin: 0, fontSize: "13px", color: "#667085", lineHeight: "1.55" }}>
                  {rec.description}
                </p>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingTop: "12px",
                  borderTop: "1px solid #F3F5FB",
                  gap: "6px",
                }}
              >
                <button
                  onClick={() => handleAction(rec)}
                  style={{
                    padding: "7px 14px",
                    borderRadius: "7px",
                    background: "#5B4BC4",
                    color: "#FFFFFF",
                    border: "none",
                    fontSize: "12.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <Icon name="play" size={12} /> Xem ngay
                </button>

                <div style={{ display: "flex", gap: "6px" }}>
                  {!rec.isRead && (
                    <button
                      onClick={() => void handleMarkAsRead(rec.id)}
                      title="Đánh dấu đã xem gợi ý này"
                      style={{
                        padding: "6px 10px",
                        borderRadius: "6px",
                        border: "1px solid #E4E7F1",
                        background: "#FFFFFF",
                        color: "#667085",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Icon name="check" size={12} /> Đã xem
                    </button>
                  )}

                  <button
                    onClick={() => void handleDismiss(rec.id)}
                    title="Bỏ qua gợi ý này"
                    style={{
                      padding: "6px 10px",
                      borderRadius: "6px",
                      border: "1px solid #fee2e2",
                      background: "#fef2f2",
                      color: "#dc2626",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Bỏ qua
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
