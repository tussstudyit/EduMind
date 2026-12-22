// ============================================================================
// EDUMIND AI - USER PROFILE & TEACHER STAR RATING AGGREGATION (MODULE 1)
// Xem & sửa thông tin cá nhân, đổi mật khẩu, và hiển thị Profile Giảng viên
// Tổng hợp điểm đánh giá và nhận xét của sinh viên.
// ============================================================================

"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiClient } from "@/services/apiClient";
import { TeacherReview, TeacherReviewSummary } from "@/types";
import { PasswordInput } from "@/components/ui/PasswordInput";

export function ProfileView() {
  const { currentUser, updateCurrentUserProfile, role } = useAuth();
  const { success, error } = useToast();

  // Profile fields
  const [name, setName] = useState(currentUser.name);
  const [phone, setPhone] = useState(currentUser.phone || "");
  const [institution, setInstitution] = useState(currentUser.institution || currentUser.department || "");
  const [bio, setBio] = useState(currentUser.bio || "");

  // Change password fields
  const [currentPass, setCurrentPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");

  // Teacher rating and review summary.
  const [reviews, setReviews] = useState<TeacherReview[]>([]);
  const [ratingSummary, setRatingSummary] = useState<TeacherReviewSummary>({
    averageRating: 0,
    totalReviews: 0,
    starCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    badge: "Chưa có đánh giá",
  });
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);

  useEffect(() => {
    if (role !== "teacher") return;
    let mounted = true;
    setIsLoadingReviews(true);
    apiClient
      .getTeacherReviews(currentUser.id)
      .then((res) => {
        if (!mounted) return;
        setReviews(res.reviews || []);
        if (res.summary) setRatingSummary(res.summary);
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        if (mounted) setIsLoadingReviews(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentUser.id, role]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      error("Lỗi", "Họ tên không được để trống.");
      return;
    }

    updateCurrentUserProfile({
      name: name.trim(),
      phone: phone.trim(),
      institution: institution.trim(),
      bio: bio.trim(),
    });

    success("Đã cập nhật hồ sơ cá nhân", "Thông tin mới đã được lưu thành công.");
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPass || !newPass) {
      error("Lỗi", "Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.");
      return;
    }
    if (newPass.length < 8) {
      error("Lỗi", "Mật khẩu mới phải từ 8 ký tự trở lên.");
      return;
    }
    if (newPass !== confirmPass) {
      error("Lỗi", "Mật khẩu xác nhận không trùng khớp.");
      return;
    }

    try {
      await apiClient.changePassword(currentPass, newPass);
      success("Đổi mật khẩu thành công!", "Mật khẩu của bạn đã được cập nhật an toàn trên máy chủ.");
      setCurrentPass("");
      setNewPass("");
      setConfirmPass("");
    } catch (err) {
      error("Đổi mật khẩu thất bại", err instanceof Error ? err.message : "Vui lòng kiểm tra lại mật khẩu hiện tại.");
    }
  };

  const renderStars = (rating: number, size = 15) => {
    const rounded = Math.round(rating);
    return (
      <span style={{ color: "#f59e0b", fontSize: `${size}px`, letterSpacing: "1px" }}>
        {"★".repeat(Math.max(0, Math.min(5, rounded)))}
        <span style={{ color: "#E4E7F1" }}>{"★".repeat(Math.max(0, 5 - rounded))}</span>
      </span>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "22px", maxWidth: "980px" }}>
      {/* Header */}
      <div className="section-heading" style={{ margin: 0 }}>
        <div>
          <span className="eyebrow">
            {role === "teacher"
              ? "HỒ SƠ GIẢNG VIÊN & ĐÁNH GIÁ CỦA HỌC VIÊN"
              : "MODULE 1: QUẢN LÝ HỒ SƠ & TÀI KHOẢN CÁ NHÂN"}
          </span>
          <h2>{role === "teacher" ? "Profile Giảng viên & Xếp hạng Đánh giá từ Sinh viên" : "Hồ Sơ Của Bạn"}</h2>
        </div>
      </div>

      {/* Profile Card Banner */}
      <div
        style={{
          padding: "20px 24px",
          borderRadius: "14px",
          background: "#FFFFFF",
          border: "1px solid #E5E8F2",
          boxShadow: "0 4px 15px rgba(0, 0, 0, 0.03)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "18px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "64px",
              height: "64px",
              borderRadius: "50%",
              background:
                role === "admin"
                  ? "linear-gradient(135deg, #f87171, #dc2626)"
                  : role === "teacher"
                  ? "linear-gradient(135deg, #A796F4, #5B4BC4)"
                  : "linear-gradient(135deg, #34d399, #059669)",
              color: "#FFFFFF",
              display: "grid",
              placeItems: "center",
              fontSize: "20px",
              fontWeight: 800,
              boxShadow: "0 8px 16px rgba(0, 0, 0, 0.1)",
            }}
          >
            {currentUser.avatar}
          </div>

          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: "18px", color: "#2E3452" }}>{currentUser.name}</h2>
              <span
                style={{
                  padding: "2px 8px",
                  borderRadius: "12px",
                  fontSize: "11px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  background:
                    role === "admin"
                      ? "#fee2e2"
                      : role === "teacher"
                      ? "#DDEBFA"
                      : "#ecfdf5",
                  color:
                    role === "admin"
                      ? "#b91c1c"
                      : role === "teacher"
                      ? "#4338CA"
                      : "#047857",
                }}
              >
                {role === "teacher" ? "GIẢNG VIÊN" : role.toUpperCase()}
              </span>
            </div>
            <div style={{ fontSize: "13px", color: "#667085", marginTop: "3px" }}>
              {currentUser.email} · {currentUser.institution || currentUser.department || "Thành viên EduMind AI"}
            </div>
            <div style={{ fontSize: "12px", color: "#8E98AC", marginTop: "4px" }}>
              Tham gia từ: {new Date(currentUser.createdAt).toLocaleDateString("vi-VN")}
            </div>
          </div>
        </div>

        {role === "teacher" && (
          <div
            style={{
              padding: "12px 18px",
              borderRadius: "12px",
              background: "linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)",
              border: "1px solid #fde68a",
              display: "flex",
              alignItems: "center",
              gap: "14px",
            }}
          >
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: "28px", fontWeight: 900, color: "#b45309", lineHeight: 1 }}>
                {ratingSummary.averageRating > 0 ? ratingSummary.averageRating.toFixed(1) : "5.0"}
                <span style={{ fontSize: "14px", color: "#d97706" }}>/5</span>
              </div>
              <div>{renderStars(ratingSummary.averageRating || 5, 16)}</div>
            </div>
            <div style={{ borderLeft: "1px solid #fcd34d", paddingLeft: "12px" }}>
              <div style={{ fontSize: "12px", fontWeight: 800, color: "#92400e" }}>
                ĐÁNH GIÁ TRUNG BÌNH
              </div>
              <div style={{ fontSize: "12px", color: "#b45309", marginTop: "2px" }}>
                {ratingSummary.totalReviews} lượt đánh giá từ Sinh viên
              </div>
              <div style={{ fontSize: "11px", color: "#047857", fontWeight: 700, marginTop: "2px" }}>
                {ratingSummary.badge}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* TEACHER ONLY: RATING SUMMARY & STUDENT COMMENTS */}
      {role === "teacher" && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="panel-heading" style={{ marginBottom: 0 }}>
            <div>
              <span className="eyebrow">TỔNG HỢP ĐÁNH GIÁ CỦA HỌC VIÊN</span>
              <h2>Xếp hạng Trung bình Sao lớn & Bình luận Đánh giá của Sinh viên</h2>
            </div>
            <span
              style={{
                padding: "4px 10px",
                borderRadius: "99px",
                background: "#ecfdf5",
                color: "#047857",
                fontSize: "12px",
                fontWeight: 800,
              }}
            >
              ⚡ Điểm trung bình được cập nhật tự động
            </span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "260px 1fr",
              gap: "20px",
              padding: "16px",
              borderRadius: "12px",
              background: "#F8F9FD",
              border: "1px solid #E5E8F2",
              alignItems: "center",
            }}
           data-mobile-stack="true">
            {/* Big Star Summary Box */}
            <div
              style={{
                padding: "18px",
                borderRadius: "12px",
                background: "#FFFFFF",
                border: "1px solid #fde68a",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <span style={{ fontSize: "11.5px", fontWeight: 800, color: "#b45309", letterSpacing: "0.04em" }}>
                ĐIỂM SAO TRUNG BÌNH LỚN
              </span>
              <div style={{ fontSize: "44px", fontWeight: 900, color: "#d97706", lineHeight: 1.05 }}>
                {ratingSummary.averageRating > 0 ? ratingSummary.averageRating.toFixed(2) : "—"}
              </div>
              <div>{renderStars(ratingSummary.averageRating || 0, 22)}</div>
              <span style={{ fontSize: "12.5px", color: "#667085", fontWeight: 600 }}>
                Tổng hợp từ <strong>{ratingSummary.totalReviews}</strong> bình luận đánh giá
              </span>
              <span
                style={{
                  marginTop: "4px",
                  padding: "4px 10px",
                  borderRadius: "99px",
                  background: "#fffbeb",
                  color: "#b45309",
                  fontSize: "11.5px",
                  fontWeight: 700,
                }}
              >
                {ratingSummary.badge}
              </span>
            </div>

            {/* 5-star to 1-star progress bars */}
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {[5, 4, 3, 2, 1].map((star) => {
                const count = ratingSummary.starCounts?.[star] || 0;
                const percent =
                  ratingSummary.totalReviews > 0
                    ? Math.round((count / ratingSummary.totalReviews) * 100)
                    : 0;
                return (
                  <div key={star} style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "13px" }}>
                    <strong style={{ width: "54px", color: "#46516B" }}>{star} sao ★</strong>
                    <div
                      style={{
                        flex: 1,
                        height: "9px",
                        borderRadius: "99px",
                        background: "#E5E8F2",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${percent}%`,
                          height: "100%",
                          borderRadius: "99px",
                          background: "linear-gradient(90deg, #f59e0b, #eab308)",
                        }}
                      />
                    </div>
                    <span style={{ width: "75px", textAlign: "right", color: "#667085", fontSize: "12px" }}>
                      {count} ({percent}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Individual Student Comments & Star Ratings */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <strong style={{ fontSize: "14px", color: "#2E3452" }}>
              Chi tiết Bình luận & Số sao từ Sinh viên ({reviews.length})
            </strong>
            {isLoadingReviews ? (
              <div style={{ padding: "20px", textAlign: "center", color: "#8E98AC", fontSize: "13px" }}>
                Đang tải danh sách đánh giá...
              </div>
            ) : reviews.length === 0 ? (
              <div
                style={{
                  padding: "24px",
                  borderRadius: "10px",
                  background: "#F8F9FD",
                  border: "1px dashed #E4E7F1",
                  textAlign: "center",
                  color: "#667085",
                  fontSize: "13px",
                }}
              >
                Chưa có nhận xét nào từ học viên. Đánh giá sẽ xuất hiện tại đây sau khi học viên gửi nhận xét ở trang khóa học hoặc phòng học.
              </div>
            ) : (
              reviews.map((rev) => (
                <div
                  key={rev.id}
                  style={{
                    padding: "14px 16px",
                    borderRadius: "10px",
                    border: "1px solid #E5E8F2",
                    background: "#FFFFFF",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <div
                        style={{
                          width: "30px",
                          height: "30px",
                          borderRadius: "50%",
                          background: "#EEEAFE",
                          color: "#4338CA",
                          display: "grid",
                          placeItems: "center",
                          fontSize: "12px",
                          fontWeight: 800,
                        }}
                      >
                        {(rev.studentName || "SV").slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <strong style={{ fontSize: "13.5px", color: "#2E3452" }}>{rev.studentName}</strong>
                        {rev.courseTitle && (
                          <span style={{ marginLeft: "8px", fontSize: "12px", color: "#5B4BC4", fontWeight: 600 }}>
                            · Khóa học: {rev.courseTitle}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      {renderStars(rev.rating, 14)}
                      <strong style={{ fontSize: "13px", color: "#b45309" }}>{rev.rating}.0 / 5.0</strong>
                      <span style={{ fontSize: "11.5px", color: "#8E98AC" }}>
                        {new Date(rev.createdAt).toLocaleString("vi-VN")}
                      </span>
                    </div>
                  </div>

                  <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#46516B", lineHeight: 1.55 }}>
                    {rev.comment || "Sinh viên đánh giá sao không kèm lời bình."}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Two Columns: Edit Info on Left, Change Password on Right */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: "20px" }} data-mobile-stack="true">
        {/* Edit Info */}
        <div className="panel">
          <div className="panel-heading" style={{ marginBottom: "16px" }}>
            <div>
              <span className="eyebrow">CẬP NHẬT THÔNG TIN</span>
              <h2>Thông tin cá nhân</h2>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Họ và tên *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Email (Định danh)
              </label>
              <input
                type="email"
                disabled
                value={currentUser.email}
                style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E5E8F2", fontSize: "13px", background: "#F8F9FD", color: "#8E98AC" }}
              />
              <span style={{ fontSize: "10.5px", color: "#8E98AC", marginTop: "3px", display: "block" }}>
                Địa chỉ email được quản lý bởi Quản trị viên hệ thống.
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }} data-mobile-stack="true">
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Số điện thoại
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: 0912 345 678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                  Trường / Đơn vị công tác
                </label>
                <input
                  type="text"
                  maxLength={160}
                  placeholder="Tên trường bạn đang học hoặc công tác"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Giới thiệu bản thân / Chuyên môn giảng dạy
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Chia sẻ về chuyên môn, hướng nghiên cứu..."
                style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
              />
            </div>

            <button
              type="submit"
              style={{
                alignSelf: "flex-end",
                padding: "8px 18px",
                borderRadius: "8px",
                background: "#5B4BC4",
                color: "#FFFFFF",
                border: "none",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                marginTop: "4px",
              }}
            >
              Lưu thay đổi hồ sơ
            </button>
          </form>
        </div>

        {/* Change Password */}
        <div className="panel">
          <div className="panel-heading" style={{ marginBottom: "16px" }}>
            <div>
              <span className="eyebrow">BẢO MẬT TÀI KHOẢN</span>
              <h2>Đổi mật khẩu</h2>
            </div>
          </div>

          <form onSubmit={handleChangePassword} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Mật khẩu hiện tại *
              </label>
              <PasswordInput
                required
                placeholder="••••••••"
                value={currentPass}
                onChange={(e) => setCurrentPass(e.target.value)}
                style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Mật khẩu mới (≥ 8 ký tự) *
              </label>
              <PasswordInput
                required
                placeholder="••••••••"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "#667085", marginBottom: "4px" }}>
                Xác nhận mật khẩu mới *
              </label>
              <PasswordInput
                required
                placeholder="••••••••"
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #E4E7F1", fontSize: "13px" }}
              />
            </div>

            <button
              type="submit"
              style={{
                marginTop: "6px",
                padding: "8px 16px",
                borderRadius: "8px",
                background: "#252843",
                color: "#FFFFFF",
                border: "none",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Cập nhật mật khẩu
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
