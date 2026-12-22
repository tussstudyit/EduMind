// ============================================================================
// EDUMIND AI - STUDENT COURSE CATALOG & LEARNING RESOURCE HUB
// Giao diện chính cho Sinh viên (không dùng Dashboard cũ): Tìm kiếm & Gợi ý kiểu
// Học liệu, xếp hạng giảng viên, ghi danh và đánh giá
// Quản lý đánh giá giảng viên và báo cáo vi phạm khóa học.
// ============================================================================

"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import {
  Course,
  Enrollment,
  Subject,
  Lesson,
  Material,
  TeacherReview,
  TeacherReviewSummary,
  User,
} from "@/types";
import { courseDataService } from "@/services/courseDataService";
import { useToast } from "@/context/ToastContext";
import { Icon } from "@/components/ui/Icons";
import { Modal } from "@/components/ui/Modal";
import { cleanCourseVideoTitle } from "@/services/courseFileUploadService";

interface CourseCatalogProps {
  onLearnCourse: (courseId: string) => void;
  onOpenView?: (viewId: string) => void;
  onAskAITutor?: (prompt: string) => void;
}

export function CourseCatalog({ onLearnCourse, onOpenView, onAskAITutor }: CourseCatalogProps) {
  const { currentUser, isAuthenticated } = useAuth();
  const { success, info, error, warning } = useToast();

  const [courses, setCourses] = useState<Course[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [teachers, setTeachers] = useState<User[]>([]);
  const [allReviews, setAllReviews] = useState<TeacherReview[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Main Tabs: Explore all vs My Enrolled
  const [viewTab, setViewTab] = useState<"all" | "my">("all");
  const [selectedSubject, setSelectedSubject] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Course Detail Modal
  const [detailCourse, setDetailCourse] = useState<Course | null>(null);
  const [detailLessons, setDetailLessons] = useState<Lesson[]>([]);
  const [detailMaterials, setDetailMaterials] = useState<Material[]>([]);

  // Teacher Profile & Rating Modal
  const [teacherProfileCourse, setTeacherProfileCourse] = useState<Course | null>(null);
  const [teacherModalSummary, setTeacherModalSummary] = useState<TeacherReviewSummary>({
    averageRating: 0,
    totalReviews: 0,
    starCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    badge: "Chưa có đánh giá",
  });
  const [selectedRating, setSelectedRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  // Course Violation Report Modal (SV -> Admin)
  const [reportingCourse, setReportingCourse] = useState<Course | null>(null);
  const [reportReason, setReportReason] = useState("Nội dung bài giảng/video vi phạm hoặc không truy cập được");
  const [reportDesc, setReportDesc] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [pubCourses, pubSubjects, teacherList, myEnr, reviewRes] = await Promise.all([
        courseDataService.getCourses(),
        courseDataService.getSubjects(false).catch(() => []),
        courseDataService.getTeacherDirectory().catch(() => []),
        isAuthenticated ? courseDataService.getEnrollments("student").catch(() => []) : Promise.resolve([]),
        courseDataService.getTeacherReviews().catch(() => ({ reviews: [], summary: null })),
      ]);

      setCourses(pubCourses.filter((c) => c.status === "published"));
      setSubjects(pubSubjects.filter((s) => !s.isHidden));
      setTeachers(teacherList);
      setEnrollments(myEnr);
      setAllReviews(reviewRes.reviews || []);
    } catch (err) {
      error("Không tải được danh sách lớp học", err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [currentUser.id, isAuthenticated]);

  const handleOpenDetail = async (course: Course) => {
    setDetailCourse(course);
    setDetailLessons([]);
    setDetailMaterials([]);
    try {
      const [les, mats] = await Promise.all([
        courseDataService.getLessons(course.id).catch(() => []),
        courseDataService.getMaterials(course.id).catch(() => []),
      ]);
      setDetailLessons(les);
      setDetailMaterials(mats);
    } catch {
      // ignore
    }
  };

  const openTeacherProfile = async (course: Course) => {
    setTeacherProfileCourse(course);
    setSelectedRating(5);
    setReviewComment("");
    try {
      const res = await courseDataService.getTeacherReviews(course.teacherId);
      if (res.summary) setTeacherModalSummary(res.summary);
      const own = (res.reviews || []).find(
        (r) => r.studentId === currentUser.id && (!r.courseId || r.courseId === course.id),
      );
      if (own) {
        setSelectedRating(own.rating);
        setReviewComment(own.comment);
      }
    } catch {}
  };

  const handleSaveReview = async () => {
    if (!teacherProfileCourse || selectedRating < 1) return;
    setIsSubmittingReview(true);
    try {
      const res = await courseDataService.submitTeacherReview({
        teacherId: teacherProfileCourse.teacherId,
        courseId: teacherProfileCourse.id,
        rating: selectedRating,
        comment: reviewComment.trim(),
      });
      setTeacherModalSummary(res.summary);
      success(
        "Đã gửi đánh giá giảng viên thành công.",
        `Trung bình sao lớn mới của ${teacherProfileCourse.teacherName}: ⭐ ${res.summary.averageRating}/5.0 (${res.summary.totalReviews} đánh giá).`,
      );
      await loadData();
    } catch (err) {
      warning("Không gửi được đánh giá", err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleSubmitViolationReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingCourse || !reportReason.trim()) return;
    setIsSubmittingReport(true);
    try {
      await courseDataService.submitCourseReport(reportingCourse.id, {
        reason: reportReason.trim(),
        description: reportDesc.trim(),
      });
      success(
        "Đã gửi báo cáo vi phạm tới Quản trị viên.",
        `Báo cáo khóa học "${reportingCourse.title}" đã được chuyển tới Quản trị viên để xem xét.`,
      );
      setReportingCourse(null);
      setReportDesc("");
    } catch (err) {
      warning("Không gửi được báo cáo", err instanceof Error ? err.message : "Vui lòng thử lại.");
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const isEnrolled = (courseId: string) => {
    return enrollments.some((e) => e.courseId === courseId && e.status === "active");
  };

  const handleEnroll = async (course: Course) => {
    if (!isAuthenticated) {
      info("Cần đăng nhập", "Vui lòng đăng nhập tài khoản Học viên để tham gia lớp học.");
      return;
    }
    try {
      await courseDataService.enrollCourse(course.id);
      success("Ghi danh thành công!", `Bạn đã đăng ký tham gia '${course.title}'.`);
      await loadData();
    } catch (err) {
      error("Không thể ghi danh", err instanceof Error ? err.message : "Vui lòng thử lại.");
    }
  };

  const handleDrop = async (course: Course) => {
    if (!confirm(`Bạn có chắc chắn muốn hủy tham gia khóa học '${course.title}'?`)) return;
    try {
      await courseDataService.dropCourse(course.id);
      info("Đã hủy ghi danh", `Bạn đã rút khỏi khóa học '${course.title}'.`);
      await loadData();
      if (detailCourse?.id === course.id) {
        setDetailCourse(null);
      }
    } catch (err) {
      error("Không thể hủy ghi danh", err instanceof Error ? err.message : "Vui lòng thử lại.");
    }
  };

  // Compute Top Rated Teachers Ranking
  const rankedTeachers = React.useMemo(() => {
    const map = new Map<
      string,
      {
        teacherId: string;
        teacherName: string;
        department: string;
        courseCount: number;
        totalReviews: number;
        avgRating: number;
        sampleCourse: Course | null;
      }
    >();

    for (const c of courses) {
      const existing = map.get(c.teacherId);
      const tUser = teachers.find((u) => u.id === c.teacherId);
      const tRevs = allReviews.filter((r) => r.teacherId === c.teacherId);
      const avg =
        tRevs.length > 0
          ? Number((tRevs.reduce((s, r) => s + Number(r.rating || 0), 0) / tRevs.length).toFixed(2))
          : Number(c.averageRating || 5.0);
      if (!existing) {
        map.set(c.teacherId, {
          teacherId: c.teacherId,
          teacherName: c.teacherName,
          department: tUser?.department || tUser?.institution || c.subjectName,
          courseCount: 1,
          totalReviews: tRevs.length || c.reviewCount || 0,
          avgRating: avg || 5.0,
          sampleCourse: c,
        });
      } else {
        existing.courseCount += 1;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.avgRating - a.avgRating || b.totalReviews - a.totalReviews);
  }, [courses, teachers, allReviews]);

  // Filter logic
  let displayCourses = courses;
  if (viewTab === "my") {
    const enrolledCourseIds = new Set(
      enrollments.filter((e) => e.status === "active").map((e) => e.courseId),
    );
    displayCourses = courses.filter((c) => enrolledCourseIds.has(c.id));
  }

  const filteredCourses = displayCourses.filter((c) => {
    const matchSub = selectedSubject === "all" || c.subjectId === selectedSubject;
    const matchSearch =
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.teacherName.toLowerCase().includes(search.toLowerCase()) ||
      c.description.toLowerCase().includes(search.toLowerCase()) ||
      c.subjectName.toLowerCase().includes(search.toLowerCase());
    return matchSub && matchSearch;
  });

  const enrolledCount = enrollments.filter((e) => e.status === "active").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* EduMind discovery hero and primary search */}
      <div
        style={{
          padding: "24px 26px",
          borderRadius: "16px",
          background: "linear-gradient(115deg, #F1EEFF 0%, #F5F7FF 54%, #FFF0F8 100%)",
          color: "#252843",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          boxShadow: "0 10px 28px rgba(91, 75, 196, 0.10)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <span
              style={{
                display: "inline-block",
                padding: "4px 10px",
                borderRadius: "99px",
                background: "#DED8FF",
                color: "#4338CA",
                fontSize: "11.5px",
                fontWeight: 800,
                letterSpacing: "0.06em",
              }}
            >
              EDUMIND ACADEMIC HUB · HỌC LIỆU VÀ LỚP HỌC
            </span>
            <h2 style={{ margin: "8px 0 4px", fontSize: "22px", fontWeight: 800, color: "#252843" }}>
              Tìm học liệu, khóa học và giảng viên
            </h2>
            <p style={{ margin: 0, fontSize: "13.5px", color: "#667085" }}>
              Tìm tài liệu theo môn học, tham gia lớp, xem bài giảng và nhận gợi ý học tập từ AI.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px", width: "100%" }}>
            {onAskAITutor && (
              <button
                type="button"
                onClick={() =>
                  onAskAITutor(
                    "Hãy đề xuất cho tôi các khóa học, môn học và bảng xếp hạng đánh giá sao giảng viên nổi bật hiện có trên hệ thống!",
                  )
                }
                style={{
                  padding: "9px 14px",
                  borderRadius: "10px",
                  border: "1px solid #5B4BC4",
                  background: "#5B4BC4",
                  color: "#FFFFFF",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  width: "100%",
                  minHeight: "44px",
                }}
              >
                <Icon name="sparkles" size={14} /> Hỏi AI Đề xuất Khóa học & GV
              </button>
            )}
            {onOpenView && (
              <button
                type="button"
                onClick={() => onOpenView("ocr")}
                style={{
                  padding: "9px 14px",
                  borderRadius: "10px",
                  border: "none",
                  background: "#E879B8",
                  color: "#FFFFFF",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  width: "100%",
                  minHeight: "44px",
                }}
              >
                <Icon name="camera" size={14} /> Quét Camera & Upload Tài liệu AI
              </button>
            )}
          </div>
        </div>

        {/* Primary course and learning resource search */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            padding: "12px 18px",
            borderRadius: "12px",
            background: "#FFFFFF",
            color: "#252843",
            boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
          }}
        >
          <Icon name="search" size={18} />
          <input
            type="text"
            placeholder="Tìm khóa học, môn học, tài liệu hoặc giảng viên..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: "100%",
              border: "none",
              outline: "none",
              fontSize: "14px",
              fontWeight: 500,
              color: "#252843",
              background: "transparent",
            }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              style={{
                border: "none",
                background: "#F3F5FB",
                color: "#667085",
                padding: "4px 10px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Xóa
            </button>
          )}
        </div>

      </div>

      {/* TOP RANKED TEACHERS BAR */}
      {rankedTeachers.length > 0 && (
        <div
          style={{
            padding: "14px 18px",
            borderRadius: "12px",
            background: "#FFFFFF",
            border: "1px solid #E5E8F2",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "15px" }}>🏆</span>
              <strong style={{ fontSize: "14px", color: "#2E3452" }}>
                Bảng xếp hạng giảng viên được đánh giá cao
              </strong>
            </div>
            <span style={{ fontSize: "12px", color: "#047857", fontWeight: 700 }}>
              ⚡ Đánh giá tổng hợp từ học viên
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: "10px" }}>
            {rankedTeachers.map((t, idx) => (
              <div
                key={t.teacherId}
                style={{
                  padding: "11px 14px",
                  borderRadius: "10px",
                  border: "1px solid #fde68a",
                  background: "linear-gradient(135deg, #fffbeb 0%, #FFFFFF 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span
                      style={{
                        padding: "1px 6px",
                        borderRadius: "4px",
                        background: "#f59e0b",
                        color: "#FFFFFF",
                        fontSize: "10.5px",
                        fontWeight: 800,
                      }}
                    >
                      TOP #{idx + 1}
                    </span>
                    <strong
                      style={{
                        fontSize: "13.5px",
                        color: "#2E3452",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {t.teacherName}
                    </strong>
                  </div>
                  <div style={{ fontSize: "12px", color: "#b45309", fontWeight: 800, marginTop: "3px" }}>
                    ⭐ {t.avgRating.toFixed(1)} / 5.0{" "}
                    <span style={{ color: "#667085", fontWeight: 500 }}>
                      ({t.totalReviews} đánh giá · {t.courseCount} khóa học)
                    </span>
                  </div>
                </div>

                {t.sampleCourse && (
                  <button
                    type="button"
                    onClick={() => void openTeacherProfile(t.sampleCourse!)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: "7px",
                      border: "1px solid #fcd34d",
                      background: "#fef3c7",
                      color: "#92400e",
                      fontSize: "11.5px",
                      fontWeight: 700,
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  >
                    Đánh giá ★
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Primary Tabs: Explore vs My Enrolled Courses */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: "1px solid #E5E8F2",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", gap: "10px" }}>
          <button
            onClick={() => setViewTab("all")}
            style={{
              padding: "10px 18px",
              border: "none",
              borderBottom: viewTab === "all" ? "2.5px solid #5B4BC4" : "2.5px solid transparent",
              background: "none",
              fontSize: "14px",
              fontWeight: viewTab === "all" ? 750 : 550,
              color: viewTab === "all" ? "#5B4BC4" : "#667085",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <Icon name="search" size={15} />
            Khóa học & Học liệu gợi ý ({courses.length})
          </button>

          <button
            onClick={() => setViewTab("my")}
            style={{
              padding: "10px 18px",
              border: "none",
              borderBottom: viewTab === "my" ? "2.5px solid #5B4BC4" : "2.5px solid transparent",
              background: "none",
              fontSize: "14px",
              fontWeight: viewTab === "my" ? 750 : 550,
              color: viewTab === "my" ? "#5B4BC4" : "#667085",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <Icon name="book" size={15} />
            Khóa học đã ghi danh ({enrolledCount})
          </button>
        </div>

        {/* Subjects Filter */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", paddingBottom: "6px" }}>
          <button
            onClick={() => setSelectedSubject("all")}
            style={{
              padding: "5px 11px",
              borderRadius: "6px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
              border: selectedSubject === "all" ? "1px solid #5B4BC4" : "1px solid #E5E8F2",
              background: selectedSubject === "all" ? "#EEEAFE" : "#F8F9FD",
              color: selectedSubject === "all" ? "#4338CA" : "#667085",
            }}
          >
            Tất cả môn
          </button>
          {subjects.map((sub) => (
            <button
              key={sub.id}
              onClick={() => setSelectedSubject(sub.id)}
              style={{
                padding: "5px 11px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                border: selectedSubject === sub.id ? "1px solid #5B4BC4" : "1px solid #E5E8F2",
                background: selectedSubject === sub.id ? "#EEEAFE" : "#F8F9FD",
                color: selectedSubject === sub.id ? "#4338CA" : "#667085",
              }}
            >
              {sub.name}
            </button>
          ))}
        </div>
      </div>

      {/* Grid of Courses */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "16px" }}>
        {isLoading ? (
          <div style={{ gridColumn: "1 / -1", padding: "40px", textAlign: "center", color: "#8E98AC" }}>
            Đang tải danh sách khóa học & gợi ý từ hệ thống...
          </div>
        ) : filteredCourses.length === 0 ? (
          <div style={{ gridColumn: "1 / -1", padding: "40px", textAlign: "center", color: "#8E98AC" }}>
            {viewTab === "my"
              ? "Bạn chưa ghi danh khóa học nào. Chuyển sang tab 'Khóa học & Học liệu gợi ý' để đăng ký."
              : "Không tìm thấy khóa học phù hợp với từ khóa tìm kiếm."}
          </div>
        ) : (
          filteredCourses.map((c) => {
            const enrolled = isEnrolled(c.id);
            const enrData = enrollments.find((e) => e.courseId === c.id && e.status === "active");
            const teacherRevs = allReviews.filter((r) => r.teacherId === c.teacherId);
            const avgStar =
              teacherRevs.length > 0
                ? (teacherRevs.reduce((s, r) => s + Number(r.rating || 0), 0) / teacherRevs.length).toFixed(1)
                : c.averageRating
                ? Number(c.averageRating).toFixed(1)
                : "5.0";

            return (
              <div
                key={c.id}
                style={{
                  borderRadius: "12px",
                  border: "1px solid #E5E8F2",
                  background: "#FFFFFF",
                  overflow: "hidden",
                  boxShadow: "0 4px 12px rgba(0, 0, 0, 0.03)",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                {/* Visual Banner */}
                <div
                  className={`course-visual ${c.tone || "lavender"}`}
                  style={{ height: "95px", cursor: "pointer" }}
                  onClick={() => void handleOpenDetail(c)}
                >
                  <span className="course-subject">{c.subjectName}</span>
                  <span className="course-mark">{c.badgeMark || "EDU"}</span>
                  <div className="course-visual-orb" />
                </div>

                {/* Content Body */}
                <div style={{ padding: "16px", display: "flex", flexDirection: "column", flex: 1, gap: "10px" }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                      <button
                        type="button"
                        onClick={() => void openTeacherProfile(c)}
                        style={{
                          padding: 0,
                          border: 0,
                          background: "none",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          color: "#5B4BC4",
                          cursor: "pointer",
                          textAlign: "left",
                        }}
                      >
                        👨‍🏫 GV: {c.teacherName}
                      </button>
                      <button
                        type="button"
                        onClick={() => void openTeacherProfile(c)}
                        style={{
                          padding: "2px 7px",
                          borderRadius: "99px",
                          border: "1px solid #fde68a",
                          background: "#fffbeb",
                          color: "#b45309",
                          fontSize: "11.5px",
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                      >
                        ⭐ {avgStar}/5 ({teacherRevs.length || c.reviewCount || 0})
                      </button>
                    </div>

                    <h3
                      onClick={() => void handleOpenDetail(c)}
                      style={{ margin: "5px 0 4px", fontSize: "14px", fontWeight: 700, color: "#2E3452", cursor: "pointer" }}
                    >
                      {c.title}
                    </h3>
                    <p style={{ margin: 0, fontSize: "12.5px", color: "#667085", lineHeight: "1.4" }}>
                      {c.description || "Khóa học trực tuyến trên EduMind AI."}
                    </p>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "12px",
                      color: "#8E98AC",
                      paddingTop: "4px",
                    }}
                  >
                    <span>⏱️ {c.durationHours} giờ</span>
                    <span>📚 {c.lessonCount} buổi học</span>
                    <span>👥 {c.enrolledCount} học viên</span>
                  </div>

                  {/* Progress bar if enrolled */}
                  {enrolled && enrData && (
                    <div style={{ marginTop: "2px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#5B4BC4", fontWeight: 700, marginBottom: "3px" }}>
                        <span>Tiến độ tham gia buổi học</span>
                        <span>{enrData.progressPercent}%</span>
                      </div>
                      <div style={{ height: "5px", background: "#F3F5FB", borderRadius: "10px", overflow: "hidden" }}>
                        <div
                          style={{
                            width: `${enrData.progressPercent}%`,
                            height: "100%",
                            background: "#5B4BC4",
                            borderRadius: "10px",
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Secondary row: Rate Teacher + Report Violation */}
                  <div style={{ display: "flex", gap: "6px", paddingTop: "4px" }}>
                    <button
                      type="button"
                      onClick={() => void openTeacherProfile(c)}
                      style={{
                        flex: 1,
                        padding: "6px 8px",
                        borderRadius: "7px",
                        border: "1px solid #fde68a",
                        background: "#fffbeb",
                        color: "#b45309",
                        fontSize: "11.5px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      ⭐ Đánh giá giảng viên
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReportingCourse(c);
                        setReportReason("Nội dung bài giảng/video vi phạm hoặc không truy cập được");
                        setReportDesc("");
                      }}
                      style={{
                        padding: "6px 9px",
                        borderRadius: "7px",
                        border: "1px solid #fecaca",
                        background: "#fef2f2",
                        color: "#dc2626",
                        fontSize: "11.5px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                      title="Gửi báo cáo khóa học tới Quản trị viên"
                    >
                      🚨 Báo cáo vi phạm
                    </button>
                  </div>

                  {/* Primary Action buttons */}
                  <div style={{ marginTop: "auto", paddingTop: "6px", display: "flex", gap: "8px" }}>
                    <button
                      onClick={() => void handleOpenDetail(c)}
                      style={{
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #E5E8F2",
                        background: "#F8F9FD",
                        color: "#667085",
                        fontSize: "12px",
                        fontWeight: 650,
                        cursor: "pointer",
                      }}
                    >
                      Đề cương
                    </button>

                    {enrolled ? (
                      <>
                        <button
                          onClick={() => onLearnCourse(c.id)}
                          style={{
                            flex: 1,
                            padding: "8px 0",
                            borderRadius: "8px",
                            background: "#5B4BC4",
                            color: "#FFFFFF",
                            border: "none",
                            fontSize: "12.5px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          ▶️ Vào Phòng học
                        </button>
                        <button
                          onClick={() => void handleDrop(c)}
                          title="Hủy tham gia khóa học"
                          style={{
                            padding: "8px 10px",
                            borderRadius: "8px",
                            background: "#F8F9FD",
                            color: "#667085",
                            border: "1px solid #E4E7F1",
                            fontSize: "12px",
                            cursor: "pointer",
                          }}
                        >
                          Hủy
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => void handleEnroll(c)}
                        style={{
                          flex: 1,
                          padding: "8px 0",
                          borderRadius: "8px",
                          background: "#5B4BC4",
                          color: "#FFFFFF",
                          border: "none",
                          fontSize: "12.5px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        + Đăng ký / Ghi danh học
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Course Detail Modal */}
      <Modal
        isOpen={!!detailCourse}
        onClose={() => setDetailCourse(null)}
        title={detailCourse?.title || "Chi tiết Khóa học"}
        subtitle={`Giảng viên: ${detailCourse?.teacherName} · Môn học: ${detailCourse?.subjectName} · Cấp độ: ${detailCourse?.level.toUpperCase()}`}
        maxWidth="680px"
      >
        {detailCourse && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                padding: "14px 16px",
                borderRadius: "10px",
                background: "#F8F9FD",
                border: "1px solid #E5E8F2",
                fontSize: "13px",
                color: "#667085",
                lineHeight: "1.5",
              }}
            >
              {detailCourse.description || "Khóa học trực tuyến trên hệ thống EduMind AI."}
            </div>

            <div>
              <strong style={{ fontSize: "14px", color: "#2E3452", display: "block", marginBottom: "8px" }}>
                Đề cương bài giảng ({detailLessons.length} buổi học đã phát hành):
              </strong>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {detailLessons.length === 0 ? (
                  <div style={{ padding: "12px", borderRadius: "6px", background: "#F8F9FD", color: "#8E98AC", fontSize: "13px" }}>
                    Giảng viên đang cập nhật danh sách bài giảng cho khóa học này.
                  </div>
                ) : (
                  detailLessons.map((les, index) => (
                    <div
                      key={les.id}
                      style={{
                        padding: "8px 12px",
                        borderRadius: "6px",
                        background: "#FFFFFF",
                        border: "1px solid #E5E8F2",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: "13px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ color: "#6559DD", fontWeight: 700 }}>#{index + 1}</span>
                        <strong style={{ color: "#2E3452" }}>{les.title}</strong>
                      </div>
                      <span style={{ fontSize: "11px", color: "#8E98AC" }}>⏱️ {les.durationMinutes} phút</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {detailMaterials.length > 0 && (
              <div>
                <strong style={{ fontSize: "14px", color: "#2E3452", display: "block", marginBottom: "8px" }}>
                  Video & Tài liệu học tập ({detailMaterials.length}):
                </strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {detailMaterials.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        padding: "6px 10px",
                        borderRadius: "6px",
                        background: "#F3F5FB",
                        border: "1px solid #E5E8F2",
                        fontSize: "12px",
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        color: "#46516B",
                      }}
                    >
                      <Icon name="fileText" size={13} className="text-indigo-600" />
                      <span>{m.fileType === "video" ? cleanCourseVideoTitle(m.title) : m.title}</span>
                      <span style={{ fontSize: "10px", color: "#8E98AC" }}>({m.fileSize})</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="course-detail-actions">
              <button
                type="button"
                onClick={() => setDetailCourse(null)}
                className="course-detail-action"
                style={{
                  border: "1px solid #E4E7F1",
                  background: "#F8F9FD",
                }}
              >
                Đóng
              </button>

              <button
                type="button"
                onClick={() => void openTeacherProfile(detailCourse)}
                className="course-detail-action"
                style={{ border: "1px solid #fde68a", background: "#fffbeb", color: "#b45309" }}
              >
                Hồ sơ giảng viên
              </button>
              {isEnrolled(detailCourse.id) ? (
                <button
                  type="button"
                  onClick={() => {
                    setDetailCourse(null);
                    onLearnCourse(detailCourse.id);
                  }}
                  className="course-detail-action"
                  style={{ border: "none", background: "#5B4BC4", color: "#FFFFFF" }}
                >
                  Vào phòng học
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnroll(detailCourse)}
                  className="course-detail-action"
                  style={{ border: "none", background: "#5B4BC4", color: "#FFFFFF" }}
                >
                  Ghi danh khóa học
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Teacher Profile & Rating Summary Modal */}
      <Modal
        isOpen={!!teacherProfileCourse}
        onClose={() => setTeacherProfileCourse(null)}
        title="Hồ sơ giảng viên và đánh giá"
        subtitle={
          teacherProfileCourse
            ? `${teacherProfileCourse.teacherName} · ${teacherProfileCourse.subjectName} · ${teacherProfileCourse.title}`
            : undefined
        }
        maxWidth="640px"
      >
        {teacherProfileCourse &&
          (() => {
            const teacher: User | undefined = teachers.find((user) => user.id === teacherProfileCourse.teacherId);
            const teacherCourses = courses.filter((course) => course.teacherId === teacherProfileCourse.teacherId);
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 14,
                    alignItems: "center",
                    padding: 16,
                    borderRadius: 12,
                    background: "linear-gradient(120deg,#fffbeb,#fef3c7)",
                    border: "1px solid #fde68a",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        borderRadius: 16,
                        background: "#f59e0b",
                        color: "#FFFFFF",
                        fontWeight: 800,
                        fontSize: 16,
                      }}
                    >
                      {teacher?.avatar || teacherProfileCourse.teacherName.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <h3 style={{ margin: 0, color: "#2E3452", fontSize: 16 }}>
                        {teacher?.name || teacherProfileCourse.teacherName}
                      </h3>
                      <div style={{ marginTop: 3, color: "#667085", fontSize: 13 }}>
                        {teacher?.institution || teacher?.department || "Giảng viên EduMind AI"}
                      </div>
                      <div style={{ marginTop: 4, color: "#047857", fontSize: 12, fontWeight: 700 }}>
                        {teacherModalSummary.badge}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: "center", padding: "8px 14px", borderRadius: 10, background: "#FFFFFF", border: "1px solid #fcd34d" }}>
                    <div style={{ fontSize: 26, fontWeight: 900, color: "#d97706", lineHeight: 1 }}>
                      ★ {teacherModalSummary.averageRating > 0 ? teacherModalSummary.averageRating.toFixed(1) : "5.0"}
                      <span style={{ fontSize: 13, color: "#92400e" }}>/5.0</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: "#667085", marginTop: 3 }}>
                      Điểm đánh giá trung bình ({teacherModalSummary.totalReviews} đánh giá)
                    </div>
                  </div>
                </div>

                {/* Submit Review Form */}
                <div style={{ padding: 14, borderRadius: 10, border: "1px solid #DED8FF", background: "#FAF9FD" }}>
                  <strong style={{ color: "#46516B", fontSize: 14 }}>
                    ⭐ Gửi đánh giá và nhận xét cho giảng viên
                  </strong>
                  <div role="radiogroup" aria-label="Mức đánh giá" style={{ display: "flex", gap: 6, margin: "8px 0" }}>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setSelectedRating(value)}
                        style={{
                          padding: "2px 6px",
                          border: 0,
                          background: "transparent",
                          color: value <= selectedRating ? "#f59e0b" : "#E4E7F1",
                          fontSize: 24,
                          cursor: "pointer",
                        }}
                      >
                        ★
                      </button>
                    ))}
                    <span style={{ alignSelf: "center", color: "#b45309", fontSize: 13, fontWeight: 700 }}>
                      {selectedRating} / 5 sao
                    </span>
                  </div>
                  <textarea
                    value={reviewComment}
                    onChange={(event) => setReviewComment(event.target.value)}
                    rows={3}
                    maxLength={500}
                    placeholder="Viết bình luận nhận xét của bạn về chất lượng bài giảng, sự nhiệt tình của giảng viên..."
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      resize: "vertical",
                      padding: 10,
                      border: "1px solid #E4E7F1",
                      borderRadius: 8,
                      font: "inherit",
                      fontSize: 13,
                    }}
                  />
                  <div style={{ display: "flex", justifyContent: "center", marginTop: 12 }}>
                    <button
                      type="button"
                      disabled={isSubmittingReview}
                      onClick={() => void handleSaveReview()}
                      style={{
                        minWidth: 120,
                        padding: "9px 28px",
                        border: 0,
                        borderRadius: 9,
                        background: "#5B4BC4",
                        color: "#FFFFFF",
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: isSubmittingReview ? "wait" : "pointer",
                      }}
                    >
                      {isSubmittingReview ? "Đang gửi..." : "Gửi"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
      </Modal>

      {/* Course Violation Report Modal (SV -> Admin) */}
      <Modal
        isOpen={!!reportingCourse}
        onClose={() => setReportingCourse(null)}
        title="🚨 Báo cáo vi phạm khóa học"
        subtitle={
          reportingCourse
            ? `Khóa học: ${reportingCourse.title} · Giảng viên: ${reportingCourse.teacherName}`
            : undefined
        }
        maxWidth="540px"
      >
        {reportingCourse && (
          <form onSubmit={handleSubmitViolationReport} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "8px",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#991b1b",
                fontSize: "12.5px",
                lineHeight: 1.55,
              }}
            >
              <strong>⚡ Báo cáo sẽ được gửi tới Quản trị viên.</strong> Quản trị viên có thể quyết định{" "}
              <strong>Tạm khóa (hidden)</strong> hoặc <strong>Khóa vĩnh viễn (archived)</strong> khóa học này.
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Lý do báo cáo vi phạm *
              </label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  border: "1px solid #E4E7F1",
                  fontSize: "13px",
                  background: "#FFFFFF",
                }}
              >
                <option value="Nội dung bài giảng/video vi phạm hoặc không truy cập được">
                  Nội dung bài giảng/video vi phạm hoặc không truy cập được
                </option>
                <option value="Tài liệu học tập sai lệch hoặc vi phạm bản quyền">
                  Tài liệu học tập sai lệch hoặc vi phạm bản quyền
                </option>
                <option value="Đề thi / Đáp án trắc nghiệm có sai sót nghiêm trọng">
                  Đề thi / Đáp án trắc nghiệm có sai sót nghiêm trọng
                </option>
                <option value="Nội dung spam hoặc không đúng chương trình môn học">
                  Nội dung spam hoặc không đúng chương trình môn học
                </option>
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Mô tả chi tiết bằng chứng vi phạm (Bổ sung cho Admin)
              </label>
              <textarea
                rows={4}
                value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)}
                placeholder="Mô tả cụ thể buổi học, video hoặc nội dung vi phạm để Admin kiểm tra và xử lý..."
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid #E4E7F1",
                  fontSize: "13px",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setReportingCourse(null)}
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
                type="submit"
                disabled={isSubmittingReport}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#dc2626",
                  color: "#FFFFFF",
                  fontSize: "13px",
                  fontWeight: 700,
                  cursor: isSubmittingReport ? "wait" : "pointer",
                }}
              >
                {isSubmittingReport ? "⏳ Đang gửi..." : "🚨 Gửi báo cáo tới Quản trị viên"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
