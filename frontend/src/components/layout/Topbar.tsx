// ============================================================================
// EDUMIND AI - UNIVERSAL TOPBAR COMPONENT
// Thanh điều hướng trên cùng dành riêng cho FE Desktop.
// ============================================================================

"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { Icon } from "@/components/ui/Icons";
import { NotificationDrawer } from "./NotificationDrawer";
import { AuthModal } from "@/components/auth/AuthModal";
import { apiClient } from "@/services/apiClient";
import { courseDataService } from "@/services/courseDataService";
import { Course } from "@/types";

interface TopbarProps {
  onNavigate?: (view: string) => void;
  onOpenCourse?: (courseId: string) => void;
  onAskAITutor?: (prompt: string) => void;
}

export function Topbar({ onNavigate, onOpenCourse, onAskAITutor }: TopbarProps) {
  const { currentUser, role, isAuthenticated, signOut } = useAuth();
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchableCourses, setSearchableCourses] = useState<Course[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      } else if (e.key === "Escape") {
        setIsSearchOpen(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!isSearchOpen || searchableCourses.length > 0) return;
    courseDataService
      .getCourses()
      .then((list) => setSearchableCourses(list))
      .catch(() => {});
  }, [isSearchOpen, searchableCourses.length]);

  useEffect(() => {
    let isMounted = true;
    const refreshUnreadCount = async () => {
      if (!isAuthenticated) {
        if (isMounted) setUnreadCount(0);
        return;
      }

      try {
        const serverNotifications = await apiClient.getNotifications();
        if (!isMounted) return;
        setUnreadCount(serverNotifications.filter((notification) => !notification.isRead).length);
      } catch {
        if (isMounted) setUnreadCount(0);
      }
    };

    void refreshUnreadCount();
    const pollId = isAuthenticated ? window.setInterval(() => void refreshUnreadCount(), 15000) : undefined;

    return () => {
      isMounted = false;
      if (pollId !== undefined) window.clearInterval(pollId);
    };
  }, [currentUser.id, isNotifOpen, isAuthenticated]);

  const roleLabel = !isAuthenticated
    ? "Chưa đăng nhập"
    : role === "admin"
    ? "Quản trị viên"
    : role === "teacher"
    ? "Giảng viên"
    : "Học viên";

  const roleColor = !isAuthenticated
    ? { bg: "#F3F5FB", text: "#667085", border: "#E4E7F1" }
    : role === "admin"
    ? { bg: "#fee2e2", text: "#b91c1c", border: "#fca5a5" }
    : role === "teacher"
    ? { bg: "#DDEBFA", text: "#4338CA", border: "#9CC9F0" }
    : { bg: "#d1fae5", text: "#047857", border: "#6ee7b7" };

  return (
    <>
      <header className="topbar">
        {/* Global Search (Left side, matching report layout) */}
        <div className="topbar-search-wrap">
          <div className="topbar-search">
            <Icon name="search" size={15} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setIsSearchOpen(true)}
              onBlur={() => setTimeout(() => setIsSearchOpen(false), 180)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && searchQuery.trim()) {
                  if (role === "student" && onAskAITutor) {
                    onAskAITutor(searchQuery.trim());
                    setSearchQuery("");
                    setIsSearchOpen(false);
                  } else {
                    onNavigate?.(role === "admin" ? "admin_courses" : role === "teacher" ? "teacher_courses" : "student_courses");
                    setIsSearchOpen(false);
                  }
                }
              }}
              placeholder="Tìm khóa học, bài học, tài liệu..."
              aria-label="Tìm kiếm nhanh"
            />
            <span className="topbar-kbd">Ctrl K</span>
          </div>

          {isSearchOpen && (
            <div
              style={{
                position: "absolute",
                top: "calc(100% + 8px)",
                left: 0,
                width: "100%",
                minWidth: "320px",
                maxHeight: "360px",
                overflowY: "auto",
                padding: "8px",
                borderRadius: "12px",
                border: "1px solid #E5E8F2",
                background: "#FFFFFF",
                boxShadow: "0 14px 32px rgba(15, 23, 42, 0.12)",
                zIndex: 50,
              }}
            >
              {searchQuery.trim() && role === "student" && onAskAITutor && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onAskAITutor(searchQuery.trim());
                    setSearchQuery("");
                    setIsSearchOpen(false);
                  }}
                  style={{
                    ...accountMenuItemStyle,
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    background: "#EEEAFE",
                    color: "#5B4BC4",
                    fontWeight: 700,
                    marginBottom: "6px",
                  }}
                >
                  <Icon name="sparkles" size={15} />
                  <span>Hỏi AI Tutor: &ldquo;{searchQuery.trim()}&rdquo;</span>
                </button>
              )}

              <div style={{ padding: "4px 8px", fontSize: "11px", fontWeight: 700, color: "#8E98AC" }}>
                KHÓA HỌC & MÔN HỌC
              </div>
              {searchableCourses
                .filter((c) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    c.title.toLowerCase().includes(q) ||
                    (c.subjectName || "").toLowerCase().includes(q) ||
                    (c.teacherName || "").toLowerCase().includes(q)
                  );
                })
                .slice(0, 5)
                .map((course) => (
                  <button
                    key={course.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      if (role === "student" && onOpenCourse) {
                        onOpenCourse(course.id);
                      } else {
                        onNavigate?.(role === "admin" ? "admin_courses" : role === "teacher" ? "teacher_courses" : "student_courses");
                      }
                      setSearchQuery("");
                      setIsSearchOpen(false);
                    }}
                    style={{
                      ...accountMenuItemStyle,
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    <strong style={{ fontSize: "13px", color: "#252843" }}>{course.title}</strong>
                    <span style={{ fontSize: "11px", color: "#667085" }}>
                      {course.subjectName} · {course.teacherName}
                    </span>
                  </button>
                ))}
              {searchableCourses.length === 0 && (
                <div style={{ padding: "8px", fontSize: "12px", color: "#8E98AC" }}>
                  Chưa có khóa học nào.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Actions & Profile */}
        <div className="topbar-actions">
          <div style={{ position: "relative", order: 3 }}>
            <button
              className="topbar-profile"
              type="button"
              aria-label={isAuthenticated ? `Tài khoản của ${currentUser.name}` : "Đăng nhập"}
              aria-haspopup="menu"
              aria-expanded={isAccountMenuOpen}
              aria-controls="topbar-account-menu"
              onClick={() => setIsAccountMenuOpen((open) => !open)}
              title={isAuthenticated ? "Mở tùy chọn tài khoản" : "Đăng nhập hoặc đăng ký"}
              style={{
                padding: "5px 8px",
                border: `1px solid ${isAccountMenuOpen ? "#DED8FF" : "transparent"}`,
                borderRadius: "9px",
                background: isAccountMenuOpen ? "#F8F9FD" : "transparent",
                color: "#46516B",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <div
                className="avatar"
                style={{
                  background:
                    role === "admin"
                      ? "linear-gradient(140deg, #fca5a5, #ef4444)"
                      : role === "teacher"
                      ? "linear-gradient(140deg, #9CC9F0, #6559DD)"
                      : "linear-gradient(140deg, #ffdfc6, #f2b89e)",
                  color: role === "student" ? "#7e4537" : "#FFFFFF",
                }}
              >
                {isAuthenticated ? currentUser.avatar : "?"}
              </div>
              <div className="topbar-profile-copy">
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <strong>{isAuthenticated ? currentUser.name : "Đăng nhập"}</strong>
                  {isAuthenticated && (
                    <span
                      style={{
                        padding: "2px 6px",
                        borderRadius: "999px",
                        background: roleColor.bg,
                        color: roleColor.text,
                        fontSize: "10px",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {roleLabel}
                    </span>
                  )}
                </div>
                <span>
                  {isAuthenticated
                    ? currentUser.institution || currentUser.department || currentUser.email
                    : "Để truy cập tài khoản"}
                </span>
              </div>
              <Icon name="chevron" size={13} />
            </button>
            {isAccountMenuOpen && (
              <div
                id="topbar-account-menu"
                role="menu"
                aria-label="Tùy chọn tài khoản"
                style={{
                  position: "absolute",
                  zIndex: 40,
                  top: "calc(100% + 8px)",
                  right: 0,
                  width: "236px",
                  padding: "8px",
                  border: "1px solid #E5E8F2",
                  borderRadius: "10px",
                  background: "#FFFFFF",
                  boxShadow: "0 12px 32px rgba(15, 23, 42, .14)",
                }}
              >
                <div style={{ padding: "8px 10px 10px", borderBottom: "1px solid #F3F5FB", marginBottom: "6px" }}>
                  {isAuthenticated ? (
                    <>
                      <strong style={{ display: "block", fontSize: "13px", color: "#2E3452", marginBottom: "2px" }}>
                        {currentUser.name} ({roleLabel})
                      </strong>
                      <span style={{ display: "block", fontSize: "11px", color: "#667085", overflowWrap: "anywhere" }}>
                        {currentUser.email}
                      </span>
                    </>
                  ) : (
                    <strong style={{ display: "block", fontSize: "13px", color: "#2E3452" }}>
                      Bạn chưa đăng nhập
                    </strong>
                  )}
                </div>
                {isAuthenticated && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      onNavigate?.("profile");
                    }}
                    style={accountMenuItemStyle}
                  >
                    Hồ sơ cá nhân
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsAccountMenuOpen(false);
                    setIsAuthOpen(true);
                  }}
                  style={accountMenuItemStyle}
                >
                  {isAuthenticated ? "Đổi tài khoản / đăng nhập khác" : "Đăng nhập hoặc đăng ký"}
                </button>
                {isAuthenticated && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      signOut();
                      setIsAccountMenuOpen(false);
                      setIsAuthOpen(true);
                    }}
                    style={accountMenuItemStyle}
                  >
                    Đăng xuất
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Notification Button with unread count */}
          <button
            className="icon-button notification-button"
            type="button"
            aria-label="Thông báo"
            onClick={() => setIsNotifOpen(!isNotifOpen)}
            style={{ position: "relative", order: 1 }}
          >
            <Icon name="bell" size={18} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: "-4px",
                  right: "-4px",
                  minWidth: "18px",
                  height: "18px",
                  borderRadius: "10px",
                  background: "#ef4444",
                  color: "#FFFFFF",
                  fontSize: "11px",
                  fontWeight: 800,
                  display: "grid",
                  placeItems: "center",
                  padding: "0 4px",
                  border: "2px solid #FFFFFF",
                  boxShadow: "0 2px 4px rgba(239, 68, 68, 0.3)",
                }}
              >
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          <div className="topbar-divider" style={{ order: 2 }} />
        </div>
      </header>

      {/* Notification Drawer */}
      <NotificationDrawer
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
        onNavigate={onNavigate}
        onUnreadCountChange={setUnreadCount}
      />

      {/* Auth Modal (Login / Register / Forgot Password) */}
      <AuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />
    </>
  );
}

const accountMenuItemStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 10px",
  border: 0,
  borderRadius: "7px",
  background: "transparent",
  color: "#46516B",
  fontSize: "13px",
  textAlign: "left",
  cursor: "pointer",
};
