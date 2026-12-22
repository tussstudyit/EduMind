// ============================================================================
// EDUMIND AI - TEACHER STUDENT PROGRESS & N8N EMAIL REMINDER VIEW (MODULE 5 & 8)
// Theo dõi tiến độ học viên tham gia số buổi học qua truy cập buổi xem video
// và dùng n8n (/webhook/edumind-progress-reminder) nhắc nhở qua mail bằng mail GV
// ============================================================================

"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { Enrollment, Course } from "@/types";
import { apiClient } from "@/services/apiClient";
import { courseDataService } from "@/services/courseDataService";
import { useToast } from "@/context/ToastContext";
import { Modal } from "@/components/ui/Modal";

export function StudentProgressView() {
  const { currentUser } = useAuth();
  const { success, warning, info } = useToast();

  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("all");
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [isBulkSending, setIsBulkSending] = useState(false);

  // Modal gửi nhắc nhở tùy chỉnh qua n8n
  const [reminderTarget, setReminderTarget] = useState<Enrollment | null>(null);
  const [customMessage, setCustomMessage] = useState("");

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    Promise.all([
      courseDataService.getCourses().catch(() => []),
      apiClient.getEnrollments().catch(() => []),
    ])
      .then(([myCourses, myEnrollments]) => {
        if (!mounted) return;
        setCourses(myCourses);
        setEnrollments(myEnrollments);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentUser.id]);

  const filteredEnrollments = enrollments.filter((e) => {
    if (selectedCourseId === "all") return true;
    return e.courseId === selectedCourseId;
  });

  const getCourseTotalLessons = (courseId: string) => {
    const found = courses.find((c) => c.id === courseId);
    return Math.max(found?.lessonCount || 1, 1);
  };

  const getAttendedCount = (enr: Enrollment, totalLessons: number) => {
    if (Array.isArray(enr.completedLessonIds) && enr.completedLessonIds.length > 0) {
      return enr.completedLessonIds.length;
    }
    return Math.round(((enr.progressPercent || 0) / 100) * totalLessons);
  };

  const handleOpenReminderModal = (enr: Enrollment) => {
    const totalLessons = getCourseTotalLessons(enr.courseId);
    const attended = getAttendedCount(enr, totalLessons);
    setReminderTarget(enr);
    setCustomMessage(
      `Chào ${enr.studentName}, thầy/cô (${currentUser.name} - ${currentUser.email}) nhận thấy em mới hoàn thành ${attended}/${totalLessons} buổi học video (${enr.progressPercent}%) của khóa "${enr.courseTitle}". Em hãy sắp xếp thời gian vào xem video bài giảng và hoàn thành bài tập đúng hạn nhé!`,
    );
  };

  const handleSendSingleReminder = async (enr: Enrollment, messageText?: string) => {
    setSendingId(enr.id);
    try {
      const res = await apiClient.sendProgressReminderN8n({
        studentId: enr.studentId,
        courseId: enr.courseId,
        customMessage: messageText || undefined,
      });
      success(
        "Đã gửi email nhắc học",
        `Đã gửi từ mail GV (${res.teacherEmail}) tới ${res.studentEmail} (${res.attendedLessons}/${res.totalLessons} buổi · ${res.percentCompleted}%).`,
      );
      setReminderTarget(null);
    } catch (err) {
      warning("Không gửi được nhắc nhở", err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setSendingId(null);
    }
  };

  const handleBulkRemindLowProgress = async () => {
    const targets = filteredEnrollments.filter((e) => (e.progressPercent || 0) < 80);
    if (targets.length === 0) {
      info("Tất cả học viên đều đạt tiến độ tốt (≥ 80%)!");
      return;
    }
    setIsBulkSending(true);
    let sentCount = 0;
    for (const enr of targets) {
      try {
        await apiClient.sendProgressReminderN8n({
          studentId: enr.studentId,
          courseId: enr.courseId,
        });
        sentCount++;
      } catch {
        // continue
      }
    }
    setIsBulkSending(false);
    success(
      `Đã gửi ${sentCount} email nhắc học.`,
      `Toàn bộ email nhắc nhở đã được gửi bằng danh nghĩa email Giảng viên (${currentUser.email}).`,
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Header */}
      <div className="section-heading" style={{ margin: 0 }}>
        <div>
          <span className="eyebrow">TIẾN ĐỘ HỌC TẬP</span>
          <h2>Tiến độ học viên và nhắc học</h2>
        </div>
        <button
          type="button"
          disabled={isBulkSending || filteredEnrollments.length === 0}
          onClick={() => void handleBulkRemindLowProgress()}
          style={{
            padding: "9px 15px",
            borderRadius: "8px",
            border: "none",
            background: "linear-gradient(135deg, #5B4BC4, #5B4BC4)",
            color: "#FFFFFF",
            fontSize: "13px",
            fontWeight: 700,
            cursor: isBulkSending ? "wait" : "pointer",
            boxShadow: "0 2px 8px rgba(91, 75, 196, 0.25)",
          }}
        >
          {isBulkSending ? "Đang gửi..." : "Gửi nhắc học cho học viên dưới 80% tiến độ"}
        </button>
      </div>

      {/* n8n Teacher Email Banner */}
      <div
        style={{
          padding: "12px 16px",
          borderRadius: "10px",
          background: "linear-gradient(135deg, #EEEAFE 0%, #F0F5FF 100%)",
          border: "1px solid #DED8FF",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "10px",
          fontSize: "12.5px",
          color: "#4338CA",
        }}
      >
        <div>
          <strong>Nhắc nhở tiến độ:</strong> Hệ thống thống kê số buổi học viên đã xem và gửi email nhắc học thông qua{" "}
          <code>/webhook/edumind-progress-reminder</code> với địa chỉ Reply-To là Email của Giảng viên:{" "}
          <strong style={{ color: "#4338CA" }}>{currentUser.email}</strong>.
        </div>
        <span
          style={{
            padding: "3px 10px",
            borderRadius: "99px",
            background: "#dcfce7",
            color: "#166534",
            fontSize: "11.5px",
            fontWeight: 800,
          }}
        >
          Đang hoạt động
        </span>
      </div>

      {/* Course Filter */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          padding: "12px 16px",
          borderRadius: "10px",
          background: "#FFFFFF",
          border: "1px solid #E5E8F2",
          flexWrap: "wrap",
        }}
      >
        <label style={{ fontSize: "13px", fontWeight: 700, color: "#667085" }}>
          Lọc theo Lớp / Khóa học:
        </label>
        <select
          value={selectedCourseId}
          onChange={(e) => setSelectedCourseId(e.target.value)}
          style={{
            padding: "6px 12px",
            borderRadius: "6px",
            border: "1px solid #E4E7F1",
            fontSize: "13px",
            background: "#FFFFFF",
            maxWidth: "360px",
          }}
        >
          <option value="all">Tất cả các khóa học phụ trách</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title} ({c.lessonCount || 0} buổi)
            </option>
          ))}
        </select>
        <span style={{ fontSize: "12px", color: "#667085", marginLeft: "auto" }}>
          Tổng số học viên: <strong>{filteredEnrollments.length}</strong> · Email Giảng viên gửi nhắc:{" "}
          <strong>{currentUser.email}</strong>
        </span>
      </div>

      {/* Roster Table */}
      <div
        style={{
          background: "#FFFFFF",
          borderRadius: "10px",
          border: "1px solid #E5E8F2",
          overflow: "hidden",
        }}
      >
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
          <thead>
            <tr style={{ background: "#F8F9FD", borderBottom: "1px solid #E5E8F2", color: "#667085" }}>
              <th style={{ padding: "12px 16px", fontWeight: 700 }}>Sinh viên</th>
              <th style={{ padding: "12px 16px", fontWeight: 700 }}>Khóa học</th>
              <th style={{ padding: "12px 16px", fontWeight: 700 }}>Số buổi đã xem Video</th>
              <th style={{ padding: "12px 16px", fontWeight: 700 }}>Tiến độ hoàn thành</th>
              <th style={{ padding: "12px 16px", fontWeight: 700 }}>Truy cập xem lần cuối</th>
              <th style={{ padding: "12px 16px", fontWeight: 700, textAlign: "right" }}>Email nhắc học</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={6} style={{ padding: "30px", textAlign: "center", color: "#8E98AC" }}>
                  Đang tải danh sách học viên...
                </td>
              </tr>
            ) : filteredEnrollments.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "30px", textAlign: "center", color: "#8E98AC" }}>
                  Chưa có học viên nào ghi danh vào lớp học này.
                </td>
              </tr>
            ) : (
              filteredEnrollments.map((enr) => {
                const totalLessons = getCourseTotalLessons(enr.courseId);
                const attendedCount = getAttendedCount(enr, totalLessons);
                return (
                  <tr key={enr.id} style={{ borderBottom: "1px solid #F3F5FB" }}>
                    <td style={{ padding: "12px 16px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <div
                          style={{
                            width: "28px",
                            height: "28px",
                            borderRadius: "50%",
                            background: "#fee2e2",
                            color: "#dc2626",
                            display: "grid",
                            placeItems: "center",
                            fontSize: "11px",
                            fontWeight: 800,
                          }}
                        >
                          {enr.studentAvatar || "HV"}
                        </div>
                        <div>
                          <strong style={{ color: "#2E3452", display: "block" }}>{enr.studentName}</strong>
                          <span style={{ fontSize: "11px", color: "#8E98AC" }}>{enr.studentEmail}</span>
                        </div>
                      </div>
                    </td>

                    <td style={{ padding: "12px 16px", color: "#46516B", fontWeight: 600 }}>
                      {enr.courseTitle}
                    </td>

                    <td style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          padding: "3px 9px",
                          borderRadius: "99px",
                          fontSize: "12px",
                          fontWeight: 700,
                          background: attendedCount >= totalLessons ? "#dcfce7" : "#EEEAFE",
                          color: attendedCount >= totalLessons ? "#166534" : "#4338CA",
                        }}
                      >
                        🎬 {attendedCount} / {totalLessons} buổi
                      </span>
                    </td>

                    {/* Progress bar */}
                    <td style={{ padding: "12px 16px", minWidth: "170px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <div style={{ flex: 1, height: "6px", background: "#F3F5FB", borderRadius: "10px", overflow: "hidden" }}>
                          <div
                            style={{
                              width: `${enr.progressPercent}%`,
                              height: "100%",
                              background: enr.progressPercent >= 80 ? "#E879B8" : "#5B4BC4",
                              borderRadius: "10px",
                            }}
                          />
                        </div>
                        <strong style={{ fontSize: "12px", color: "#5B4BC4", width: "32px", textAlign: "right" }}>
                          {enr.progressPercent}%
                        </strong>
                      </div>
                    </td>

                    <td style={{ padding: "12px 16px", color: "#667085", fontSize: "12px" }}>
                      {new Date(enr.lastAccessedAt).toLocaleString("vi-VN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        day: "2-digit",
                        month: "2-digit",
                      })}
                    </td>

                    <td style={{ padding: "12px 16px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "6px" }}>
                        <button
                          type="button"
                          disabled={sendingId === enr.id}
                          onClick={() => void handleSendSingleReminder(enr)}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid #DED8FF",
                            background: "#EEEAFE",
                            color: "#4338CA",
                            fontSize: "12px",
                            fontWeight: 700,
                            cursor: sendingId === enr.id ? "wait" : "pointer",
                          }}
                        >
                          {sendingId === enr.id ? "Đang gửi..." : "Nhắc học"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenReminderModal(enr)}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid #E4E7F1",
                            background: "#FFFFFF",
                            color: "#46516B",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          ✍️ Soạn lời nhắn
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal soạn lời nhắn nhắc học gửi qua n8n bằng mail GV */}
      <Modal
        isOpen={Boolean(reminderTarget)}
        onClose={() => setReminderTarget(null)}
        title="Gửi email nhắc học"
        subtitle={
          reminderTarget
            ? `Gửi từ Email Giảng viên (${currentUser.email}) tới học viên ${reminderTarget.studentName} (${reminderTarget.studentEmail})`
            : ""
        }
      >
        {reminderTarget && (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "8px",
                background: "#F8F9FD",
                border: "1px solid #E5E8F2",
                fontSize: "12.5px",
                color: "#46516B",
                lineHeight: 1.6,
              }}
            >
              <div>
                <strong>Khóa học:</strong> {reminderTarget.courseTitle}
              </div>
              <div>
                <strong>Số buổi đã truy cập xem video:</strong>{" "}
                {getAttendedCount(reminderTarget, getCourseTotalLessons(reminderTarget.courseId))} /{" "}
                {getCourseTotalLessons(reminderTarget.courseId)} buổi ({reminderTarget.progressPercent}%)
              </div>
              <div>
                <strong>Email Giảng viên gửi (Reply-To):</strong> {currentUser.name} &lt;{currentUser.email}&gt;
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Nội dung lời nhắn gửi cho học viên *
              </label>
              <textarea
                rows={4}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid #E4E7F1",
                  fontSize: "13px",
                  lineHeight: 1.55,
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setReminderTarget(null)}
                style={{
                  padding: "8px 14px",
                  borderRadius: "8px",
                  border: "1px solid #E4E7F1",
                  background: "#F8F9FD",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={sendingId === reminderTarget.id}
                onClick={() => void handleSendSingleReminder(reminderTarget, customMessage)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#5B4BC4",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {sendingId === reminderTarget.id ? "Đang gửi..." : "Gửi email nhắc học"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
