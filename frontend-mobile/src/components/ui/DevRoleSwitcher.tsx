// ============================================================================
// EDUMIND AI - DEV ROLE SWITCHER
// Thanh chuyển đổi nhanh vai trò (Admin / Teacher / Student) & Khôi phục dữ liệu
// ============================================================================

"use client";

import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { storageService } from "@/services/storageService";
import { Icon } from "@/components/ui/Icons";
import { UserRole } from "@/types";

export function DevRoleSwitcher() {
  const { role, currentUser, switchRole } = useAuth();
  const { info, success } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [isMobileView, setIsMobileView] = useState(false);

  React.useEffect(() => {
    const checkViewport = () => {
      const mobile = window.innerWidth <= 767;
      setIsMobileView(mobile);
      setCollapsed(mobile);
    };
    checkViewport();
    window.addEventListener("resize", checkViewport);
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  const handleRoleChange = (newRole: UserRole) => {
    if (newRole === role) return;
    switchRole(newRole);
    info(
      `Đã chuyển vai trò: ${newRole.toUpperCase()}`,
      `Hiện đang xem giao diện với quyền ${
        newRole === "admin"
          ? "Quản trị viên (Nguyễn Quản Trị)"
          : newRole === "teacher"
          ? "Giảng viên (ThS. Nguyễn Hoàng Nam)"
          : "Học viên (Lê Quốc Bảo)"
      }`
    );
  };

  const handleResetFactory = () => {
    if (confirm("Bạn có chắc chắn muốn khôi phục toàn bộ dữ liệu mẫu (13 Module) về mặc định không?")) {
      storageService.resetToFactoryDefaults();
      success("Đã khôi phục dữ liệu gốc!", "Tất cả các bảng Mock Data đã trở về trạng thái ban đầu.");
      setTimeout(() => {
        window.location.reload();
      }, 500);
    }
  };

  if (collapsed) {
    return (
      <button
        onClick={() => setCollapsed(false)}
        style={{
          position: "fixed",
          bottom: isMobileView ? "calc(76px + env(safe-area-inset-bottom))" : "20px",
          left: isMobileView ? "12px" : undefined,
          right: isMobileView ? undefined : "20px",
          zIndex: 85,
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "8px 14px",
          borderRadius: "30px",
          background: "#252843",
          color: "#FFFFFF",
          border: "1px solid #4338CA",
          boxShadow: "0 10px 25px rgba(30, 27, 75, 0.4)",
          fontSize: "12px",
          fontWeight: 700,
          cursor: "pointer",
          letterSpacing: "0.5px",
        }}
        title="Mở thanh chuyển đổi vai trò (Dev Role Switcher)"
      >
        <span
          style={{
            width: "8px",
            height: "8px",
            borderRadius: "50%",
            background: role === "admin" ? "#ef4444" : role === "teacher" ? "#6559DD" : "#10b981",
          }}
        />
        <span>ROLE: {role.toUpperCase()}</span>
        <Icon name="chevron" size={12} />
      </button>
    );
  }

  return (
    <aside
      aria-label="Thanh công cụ kiểm thử vai trò"
      style={{
        position: "fixed",
        bottom: isMobileView ? "calc(76px + env(safe-area-inset-bottom))" : "20px",
        left: isMobileView ? "12px" : undefined,
        right: isMobileView ? "12px" : "20px",
        zIndex: 85,
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        padding: "12px 14px",
        borderRadius: "14px",
        background: "#252843",
        color: "#F8F9FD",
        border: "1px solid #46516B",
        boxShadow: "0 20px 35px -10px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05)",
        fontFamily: "var(--font-sans)",
        minWidth: isMobileView ? "0" : "280px",
        maxWidth: isMobileView ? "calc(100vw - 24px)" : "320px",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <div
            style={{
              display: "grid",
              width: "20px",
              height: "20px",
              placeItems: "center",
              borderRadius: "5px",
              background: "#5B4BC4",
              color: "#FFFFFF",
            }}
          >
            <Icon name="sparkles" size={12} />
          </div>
          <span style={{ fontSize: "11px", fontWeight: 800, letterSpacing: "1px", color: "#8E98AC" }}>
            DEV ROLE SWITCHER
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <button
            onClick={handleResetFactory}
            title="Khôi phục Mock Data ban đầu"
            style={{
              background: "#2E3452",
              border: "1px solid #46516B",
              borderRadius: "4px",
              color: "#8E98AC",
              cursor: "pointer",
              padding: "3px 6px",
              fontSize: "10px",
              display: "flex",
              alignItems: "center",
              gap: "4px",
            }}
          >
            <Icon name="refresh" size={10} /> Reset
          </button>
          <button
            onClick={() => setCollapsed(true)}
            style={{
              background: "transparent",
              border: "none",
              color: "#667085",
              cursor: "pointer",
              padding: "3px",
            }}
            title="Thu nhỏ thanh công cụ"
          >
            <Icon name="x" size={13} />
          </button>
        </div>
      </div>

      {/* Current Active User Info */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "6px 8px",
          borderRadius: "8px",
          background: "#2E3452",
          border: "1px solid #46516B",
        }}
      >
        <div
          style={{
            width: "26px",
            height: "26px",
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            fontSize: "11px",
            fontWeight: 800,
            background: role === "admin" ? "#dc2626" : role === "teacher" ? "#5B4BC4" : "#059669",
            color: "#FFFFFF",
          }}
        >
          {currentUser.avatar}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "12px", fontWeight: 700, color: "#F3F5FB", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {currentUser.name}
          </div>
          <div style={{ fontSize: "10px", color: "#8E98AC" }}>{currentUser.email}</div>
        </div>
        <span
          style={{
            padding: "2px 6px",
            borderRadius: "4px",
            fontSize: "9.5px",
            fontWeight: 800,
            background:
              role === "admin"
                ? "rgba(239, 68, 68, 0.2)"
                : role === "teacher"
                ? "rgba(59, 130, 246, 0.2)"
                : "rgba(16, 185, 129, 0.2)",
            color: role === "admin" ? "#f87171" : role === "teacher" ? "#A796F4" : "#34d399",
            border: `1px solid ${
              role === "admin"
                ? "rgba(239, 68, 68, 0.4)"
                : role === "teacher"
                ? "rgba(59, 130, 246, 0.4)"
                : "rgba(16, 185, 129, 0.4)"
            }`,
          }}
        >
          {role.toUpperCase()}
        </span>
      </div>

      {/* Role Switch Buttons */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px" }} data-mobile-stack="true">
        {/* Admin button */}
        <button
          onClick={() => handleRoleChange("admin")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "5px",
            padding: "6px 0",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 700,
            cursor: "pointer",
            border: role === "admin" ? "1px solid #ef4444" : "1px solid #46516B",
            background: role === "admin" ? "#7f1d1d" : "#2E3452",
            color: role === "admin" ? "#fecaca" : "#E4E7F1",
            transition: "all 0.15s ease",
          }}
        >
          <Icon name="shield" size={11} /> Admin
        </button>

        {/* Teacher button */}
        <button
          onClick={() => handleRoleChange("teacher")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "5px",
            padding: "6px 0",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 700,
            cursor: "pointer",
            border: role === "teacher" ? "1px solid #6559DD" : "1px solid #46516B",
            background: role === "teacher" ? "#4338CA" : "#2E3452",
            color: role === "teacher" ? "#DDEBFA" : "#E4E7F1",
            transition: "all 0.15s ease",
          }}
        >
          <Icon name="award" size={11} /> Teacher
        </button>

        {/* Student button */}
        <button
          onClick={() => handleRoleChange("student")}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "5px",
            padding: "6px 0",
            borderRadius: "6px",
            fontSize: "11px",
            fontWeight: 700,
            cursor: "pointer",
            border: role === "student" ? "1px solid #10b981" : "1px solid #46516B",
            background: role === "student" ? "#064e3b" : "#2E3452",
            color: role === "student" ? "#a7f3d0" : "#E4E7F1",
            transition: "all 0.15s ease",
          }}
        >
          <Icon name="book" size={11} /> Student
        </button>
      </div>
    </aside>
  );
}
