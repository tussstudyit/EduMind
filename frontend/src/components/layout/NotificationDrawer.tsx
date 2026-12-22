// ============================================================================
// EDUMIND AI - NOTIFICATION DRAWER (MODULE 12)
// Hộp thông báo người dùng với tính năng xem, đánh dấu đã đọc và xóa
// ============================================================================

"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { Notification } from "@/types";
import { Icon } from "@/components/ui/Icons";
import { apiClient } from "@/services/apiClient";
import { useToast } from "@/context/ToastContext";

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (view: string) => void;
  onUnreadCountChange?: (count: number) => void;
}

export function NotificationDrawer({ isOpen, onClose, onNavigate, onUnreadCountChange }: NotificationDrawerProps) {
  const { currentUser, isAuthenticated } = useAuth();
  const { error } = useToast();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const actionLinkStyle: React.CSSProperties = {
    appearance: "none",
    background: "none",
    border: "none",
    color: "#5B4BC4",
    fontFamily: "inherit",
    fontSize: "11px",
    fontWeight: 600,
    lineHeight: 1.4,
    cursor: "pointer",
    padding: 0,
  };

  const loadNotifications = async (showError = false) => {
    if (!isAuthenticated) {
      setNotifications([]);
      onUnreadCountChange?.(0);
      return;
    }

    try {
      const serverList = await apiClient.getNotifications();
      const result = [...serverList].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
      setNotifications(result);
      onUnreadCountChange?.(result.filter((notification) => !notification.isRead).length);
    } catch (cause) {
      setNotifications([]);
      onUnreadCountChange?.(0);
      if (showError) error("Không cập nhật được thông báo", cause instanceof Error ? cause.message : "Vui lòng thử lại.");
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadNotifications();
    }
  }, [isOpen, currentUser.id, isAuthenticated]);

  const handleMarkAsRead = async (id: string) => {
    try {
      await apiClient.markNotificationRead(id);
      await loadNotifications(true);
    } catch (cause) {
      error("Không đánh dấu được thông báo", cause instanceof Error ? cause.message : "Vui lòng thử lại.");
    }
  };

  const handleOpenNotificationLink = async (item: Notification, view: string) => {
    if (!onNavigate) return;
    if (!item.isRead) {
      try {
        await apiClient.markNotificationRead(item.id);
        setNotifications((current) => current.map((notification) =>
          notification.id === item.id ? { ...notification, isRead: true } : notification,
        ));
        onUnreadCountChange?.(notifications.filter((notification) => !notification.isRead && notification.id !== item.id).length);
      } catch (cause) {
        error("Không đánh dấu được thông báo", cause instanceof Error ? cause.message : "Vui lòng thử lại.");
      }
    }
    onNavigate(view);
    onClose();
  };

  const handleMarkAllAsRead = async () => {
    try {
      await apiClient.markAllNotificationsRead();
      await loadNotifications(true);
    } catch (cause) {
      error("Không cập nhật được thông báo", cause instanceof Error ? cause.message : "Vui lòng thử lại.");
    }
  };

  const handleDelete = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      await apiClient.deleteNotification(id);
      await loadNotifications(true);
    } catch (cause) {
      error("Không xóa được thông báo", cause instanceof Error ? cause.message : "Vui lòng thử lại.");
    }
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 8900,
        background: "rgba(0, 0, 0, 0.2)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          position: "absolute",
          top: "max(64px, calc(58px + env(safe-area-inset-top)))",
          right: "min(20px, 3vw)",
          width: "min(380px, calc(100vw - 24px))",
          maxHeight: "min(520px, calc(100dvh - 145px))",
          borderRadius: "12px",
          background: "#FFFFFF",
          border: "1px solid #E5E8F2",
          boxShadow: "0 20px 40px rgba(0, 0, 0, 0.12)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: "slideIn 0.2s ease",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 16px",
            borderBottom: "1px solid #F3F5FB",
            background: "#F8F9FD",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ color: "#6559DD" }}><Icon name="bell" size={16} /></span>
            <strong style={{ fontSize: "14px", color: "#2E3452" }}>Thông báo</strong>
            <span
              style={{
                fontSize: "11px",
                padding: "2px 6px",
                borderRadius: "10px",
                background: "#EEEAFE",
                color: "#4338CA",
                fontWeight: 700,
              }}
            >
              {notifications.filter((n) => !n.isRead).length} mới
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            {notifications.some((n) => !n.isRead) && (
              <button
                onClick={handleMarkAllAsRead}
                style={actionLinkStyle}
              >
                Đọc tất cả
              </button>
            )}
            <button
              onClick={onClose}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "#8E98AC",
                padding: "4px",
              }}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        </div>

        {/* Content list */}
        <div style={{ padding: "8px", overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
          {notifications.length === 0 ? (
            <div style={{ textAlign: "center", padding: "30px 16px", color: "#8E98AC", fontSize: "13px" }}>
              Bạn không có thông báo nào.
            </div>
          ) : (
            notifications.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: item.isRead ? "#F8F9FD" : "#F7F4FC",
                  border: item.isRead ? "1px solid #F3F5FB" : "1px solid #DED8FF",
                  display: "flex",
                  gap: "10px",
                  position: "relative",
                  transition: "background 0.15s ease",
                }}
              >
                <div style={{ marginTop: "2px" }}>
                  {item.type === "success" && <span style={{ color: "#E879B8" }}><Icon name="checkCircle" size={16} /></span>}
                  {item.type === "warning" && <span style={{ color: "#f59e0b" }}><Icon name="alertCircle" size={16} /></span>}
                  {item.type === "alert" && <span style={{ color: "#ef4444" }}><Icon name="alertCircle" size={16} /></span>}
                  {item.type === "info" && <span style={{ color: "#6559DD" }}><Icon name="sparkles" size={16} /></span>}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <strong style={{ fontSize: "13px", color: "#2E3452" }}>{item.title}</strong>
                    <span style={{ fontSize: "10px", color: "#8E98AC" }}>
                      {new Date(item.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p style={{ margin: "3px 0 0", fontSize: "12px", color: "#667085", lineHeight: "1.4" }}>
                    {item.message}
                  </p>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 10px", marginTop: "6px" }}>
                    {item.link === "admin_users" && onNavigate && (
                      <button
                        onClick={() => void handleOpenNotificationLink(item, "admin_users")}
                        style={actionLinkStyle}
                      >
                        Xem yêu cầu
                      </button>
                    )}
                    {item.link === "admin_courses" && onNavigate && (
                      <button
                        onClick={() => void handleOpenNotificationLink(item, "admin_courses")}
                        style={actionLinkStyle}
                      >
                        Xử lý báo cáo
                      </button>
                    )}
                    {item.link?.startsWith("admin_ai_corpus:") && onNavigate && (
                      <button
                        onClick={() => void handleOpenNotificationLink(item, item.link!)}
                        style={actionLinkStyle}
                      >
                        Mở tài liệu để duyệt
                      </button>
                    )}
                    {!item.isRead && (
                      <button
                        onClick={() => handleMarkAsRead(item.id)}
                        style={actionLinkStyle}
                      >
                        Đánh dấu đã đọc
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(item.id)}
                        style={{ ...actionLinkStyle, color: "#8E98AC", fontWeight: 500 }}
                    >
                      Xóa
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
