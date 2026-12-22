// ============================================================================
// EDUMIND AI - AI TUTOR CHAT COMPONENT (MODULE 9)
// Trợ lý học tập thông minh: Quản lý hội thoại, lịch sử tin nhắn & streaming response
// Quy tắc UI: Không có nút Edit trên tin nhắn để giữ nguyên tính toàn vẹn lịch sử
// ============================================================================

"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { Conversation, ConversationContextMode, ChatMessage, Course } from "@/types";
import { apiClient } from "@/services/apiClient";
import { courseDataService } from "@/services/courseDataService";
import { useToast } from "@/context/ToastContext";
import { Icon } from "@/components/ui/Icons";

function renderInlineMarkdown(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} style={{ padding: "1px 4px", borderRadius: "4px", background: "#EEEAFE", color: "#4338CA" }}>
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function renderMessageContent(content: string): React.ReactNode[] {
  return content.split(/(```[^\n]*\n?[\s\S]*?```)/g).map((part, index) => {
    const codeBlock = part.match(/^```[^\n]*\n?([\s\S]*?)```$/);
    if (codeBlock) {
      return (
        <pre
          key={index}
          style={{
            maxWidth: "100%",
            overflowX: "auto",
            margin: "10px 0",
            padding: "12px",
            borderRadius: "8px",
            background: "#2E3452",
            color: "#F8F9FD",
            fontSize: "12px",
            lineHeight: 1.55,
          }}
        >
          <code>{codeBlock[1]}</code>
        </pre>
      );
    }
    return <React.Fragment key={index}>{renderInlineMarkdown(part)}</React.Fragment>;
  });
}

interface AITutorViewProps {
  compact?: boolean;
  onClose?: () => void;
  initialPrompt?: string;
  initialCourseId?: string;
  initialConversationId?: string;
  onInitialPromptConsumed?: () => void;
  onInitialConversationConsumed?: () => void;
}

export function AITutorView({
  compact = false,
  onClose,
  initialPrompt,
  initialCourseId,
  initialConversationId,
  onInitialPromptConsumed,
  onInitialConversationConsumed,
}: AITutorViewProps) {
  const { currentUser } = useAuth();
  const { success, info, warning } = useToast();

  const [activeTab, setActiveTab] = useState<"active" | "archived">("active");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationSearch, setConversationSearch] = useState("");
  const [activeConversationCount, setActiveConversationCount] = useState(0);
  const [archivedConversationCount, setArchivedConversationCount] = useState(0);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [contextCourses, setContextCourses] = useState<Course[]>([]);
  const [isContextMenuOpen, setIsContextMenuOpen] = useState(false);
  const [isLoadingContextCourses, setIsLoadingContextCourses] = useState(false);
  const [selectedContextMode, setSelectedContextMode] = useState<ConversationContextMode>("course_plus_general");

  // Rename state
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  // Streaming / Typing simulation state
  const [isTyping, setIsTyping] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingPromptRef = useRef(initialPrompt?.trim() || "");
  const pendingCourseIdRef = useRef(initialCourseId);
  const pendingConversationIdRef = useRef(initialConversationId);
  const promptConsumedCallbackRef = useRef(onInitialPromptConsumed);
  const conversationConsumedCallbackRef = useRef(onInitialConversationConsumed);

  const stopCurrentResponse = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
    if (streamTimerRef.current) clearInterval(streamTimerRef.current);
    sendTimerRef.current = null;
    streamTimerRef.current = null;
    setIsTyping(false);
    setIsStreaming(false);
    setStreamingContent("");
  };

  useEffect(() => {
    promptConsumedCallbackRef.current = onInitialPromptConsumed;
    conversationConsumedCallbackRef.current = onInitialConversationConsumed;
  }, [onInitialPromptConsumed, onInitialConversationConsumed]);

  useEffect(() => {
    let cancelled = false;
    const loadConversations = async () => {
      try {
        const [activeList, archivedList] = await Promise.all([
          apiClient.getConversations(currentUser.id, false),
          apiClient.getConversations(currentUser.id, true),
        ]);
        if (cancelled) return;
        setActiveConversationCount(activeList.length);
        setArchivedConversationCount(archivedList.length);

        const allConversations = [...activeList, ...archivedList];
        const requestedConversation = pendingConversationIdRef.current
          ? allConversations.find((conversation) => conversation.id === pendingConversationIdRef.current)
          : undefined;
        let selected = requestedConversation;

        if (pendingPromptRef.current) {
          let promptConversation = requestedConversation || (pendingCourseIdRef.current
            ? activeList.find((conversation) => conversation.courseId === pendingCourseIdRef.current)
            : activeList[0]);
          if (!promptConversation || (pendingCourseIdRef.current && promptConversation.courseId !== pendingCourseIdRef.current)) {
            promptConversation = await apiClient.createConversation(
              currentUser.id,
              pendingCourseIdRef.current ? "Hỏi đáp bài học" : "Cuộc trò chuyện mới với AI Tutor",
              pendingCourseIdRef.current,
              pendingCourseIdRef.current ? "course_plus_general" : "general",
            );
          }
          const { userMsg, assistantMsg } = await apiClient.sendMessage(
            promptConversation.id,
            pendingPromptRef.current,
          );
          if (cancelled) return;
          setMessages(await apiClient.getMessages(promptConversation.id));
          setActiveConv(promptConversation);
          selected = promptConversation;
          pendingPromptRef.current = "";
          pendingCourseIdRef.current = undefined;
          promptConsumedCallbackRef.current?.();
          void userMsg;
          void assistantMsg;
        }

        const list = activeTab === "archived" ? archivedList : activeList;
        setConversations(list);
        if (!selected && pendingConversationIdRef.current) {
          selected = allConversations.find((conversation) => conversation.id === pendingConversationIdRef.current);
        }
        setActiveConv(selected || list[0] || null);
        if (pendingConversationIdRef.current && selected) {
          conversationConsumedCallbackRef.current?.();
        }
        pendingConversationIdRef.current = undefined;
      } catch (error) {
        if (!cancelled) {
          warning("Không tải được lịch sử trò chuyện", error instanceof Error ? error.message : "Vui lòng thử lại.");
          setConversations([]);
          setActiveConv(null);
        }
      }
    };

    void loadConversations();
    return () => {
      cancelled = true;
    };
  }, [currentUser.id, activeTab]);

  useEffect(() => {
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
    if (streamTimerRef.current) clearInterval(streamTimerRef.current);

    if (activeConv) {
      let cancelled = false;
      void apiClient.getMessages(activeConv.id).then((loadedMessages) => {
        if (!cancelled) setMessages(loadedMessages);
      }).catch((error) => {
        if (!cancelled) warning("Không tải được tin nhắn", error instanceof Error ? error.message : "Vui lòng thử lại.");
      });
      return () => {
        cancelled = true;
        if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
        if (streamTimerRef.current) clearInterval(streamTimerRef.current);
      };
    } else {
      setMessages([]);
    }

    return () => {
      if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
      if (streamTimerRef.current) clearInterval(streamTimerRef.current);
    };
  }, [activeConv?.id, warning]);

  useEffect(() => {
    if (activeConv?.courseId) {
      setSelectedContextMode(activeConv.contextMode === "course_only" ? "course_only" : "course_plus_general");
    } else {
      setSelectedContextMode("course_plus_general");
    }
  }, [activeConv?.id, activeConv?.contextMode, activeConv?.courseId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping, isStreaming, streamingContent]);

  // Conversation Management Actions
  const handleCreateNewConv = async () => {
    stopCurrentResponse();
    try {
      const newConv = await apiClient.createConversation(currentUser.id, "Cuộc trò chuyện mới với AI Tutor");
      const list = await apiClient.getConversations(currentUser.id, false);
      setActiveConversationCount(list.length);
      setActiveTab("active");
      setConversations(list);
      setActiveConv(newConv);
      success("Đã tạo cuộc trò chuyện mới");
    } catch (error) {
      warning("Không tạo được cuộc trò chuyện", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const handleOpenContextMenu = async () => {
    const shouldLoad = !isContextMenuOpen && contextCourses.length === 0;
    setIsContextMenuOpen((open) => !open);
    if (!shouldLoad) return;

    setIsLoadingContextCourses(true);
    try {
      const [allCourses, enrollments] = await Promise.all([
        courseDataService.getCourses("student", currentUser.id),
        courseDataService.getEnrollments("student", currentUser.id),
      ]);
      const enrolledCourseIds = new Set(
        enrollments.filter((enrollment) => enrollment.status !== "dropped").map((enrollment) => enrollment.courseId),
      );
      setContextCourses(allCourses.filter((course) => enrolledCourseIds.has(course.id)));
    } catch (error) {
      warning("Không tải được danh sách lớp học", error instanceof Error ? error.message : "Vui lòng thử lại.");
      setIsContextMenuOpen(false);
    } finally {
      setIsLoadingContextCourses(false);
    }
  };

  const handleChooseContext = async (course?: Course) => {
    const contextMode: ConversationContextMode = course ? selectedContextMode : "general";
    if ((activeConv?.courseId || undefined) === course?.id && (!course || activeConv?.contextMode === contextMode)) {
      setIsContextMenuOpen(false);
      return;
    }

    stopCurrentResponse();
    setIsContextMenuOpen(false);
    try {
      const title = course ? `Hỏi đáp: ${course.title}` : "Cuộc trò chuyện mới với AI Tutor";
      const newConv = await apiClient.createConversation(currentUser.id, title, course?.id, contextMode);
      const activeList = await apiClient.getConversations(currentUser.id, false);
      setActiveConversationCount(activeList.length);
      setActiveTab("active");
      setConversations(activeList);
      setActiveConv(newConv);
      info(course ? `Đã chọn ngữ cảnh: ${course.title}` : "Đã chuyển sang hỏi đáp chung trong EduMind");
    } catch (error) {
      warning("Không đổi được ngữ cảnh trò chuyện", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const handleStartRename = (conv: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingConvId(conv.id);
    setEditingTitle(conv.title);
  };

  const handleSaveRename = async (convId: string, e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!editingTitle.trim()) return;

    try {
      const renamed = await apiClient.renameConversation(convId, editingTitle.trim());
      setEditingConvId(null);
      setConversations((items) => items.map((conversation) => conversation.id === convId ? renamed : conversation));
      if (activeConv?.id === convId) setActiveConv(renamed);
      info("Đã đổi tên cuộc trò chuyện");
    } catch (error) {
      warning("Không đổi được tên cuộc trò chuyện", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const handleToggleArchive = async (convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    stopCurrentResponse();
    try {
      await apiClient.toggleArchiveConversation(convId);
      const wasArchived = activeTab === "archived";
      info(wasArchived ? "Đã khôi phục hội thoại" : "Đã chuyển hội thoại vào lưu trữ");
      const [activeList, archivedList] = await Promise.all([
        apiClient.getConversations(currentUser.id, false),
        apiClient.getConversations(currentUser.id, true),
      ]);
      setActiveConversationCount(activeList.length);
      setArchivedConversationCount(archivedList.length);
      const list = wasArchived ? archivedList : activeList;
      setConversations(list);
      if (!list.some((conversation) => conversation.id === activeConv?.id)) {
        setActiveConv(list[0] || null);
      }
    } catch (error) {
      warning("Không cập nhật được trạng thái lưu trữ", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const handleDeleteConv = async (convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm("Bạn có chắc chắn muốn xóa cuộc trò chuyện này khỏi lịch sử? Hành động này không thể hoàn tác.")) {
      stopCurrentResponse();
      try {
        await apiClient.deleteConversation(convId);
        info("Đã xóa cuộc trò chuyện");
        const [activeList, archivedList] = await Promise.all([
          apiClient.getConversations(currentUser.id, false),
          apiClient.getConversations(currentUser.id, true),
        ]);
        setActiveConversationCount(activeList.length);
        setArchivedConversationCount(archivedList.length);
        const list = activeTab === "archived" ? archivedList : activeList;
        setConversations(list);
        if (!list.some((conversation) => conversation.id === activeConv?.id)) setActiveConv(list[0] || null);
      } catch (error) {
        warning("Không xóa được cuộc trò chuyện", error instanceof Error ? error.message : "Vui lòng thử lại.");
      }
    }
  };

  // Sending and Simulated Streaming
  const handleSend = async (textToSend?: string) => {
    const text = textToSend || inputMessage;
    if (!text.trim() || !activeConv || activeConv.isArchived || isTyping || isStreaming) return;

    setInputMessage("");
    setIsTyping(true);
    const optimisticId = `pending_${Date.now()}`;
    const optimisticMessage: ChatMessage = {
      id: optimisticId,
      conversationId: activeConv.id,
      sender: "user",
      content: text.trim(),
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMessage]);
    try {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      let receivedFirstToken = false;
      const { userMsg, assistantMsg } = await apiClient.sendMessageStream(activeConv.id, text.trim(), {
        signal: controller.signal,
        onUserSaved: (savedUserMsg) => {
          setMessages((prev) => prev.map((message) => (message.id === optimisticId ? savedUserMsg : message)));
        },
        onToken: (delta) => {
          if (!receivedFirstToken) {
            receivedFirstToken = true;
            setIsTyping(false);
            setIsStreaming(true);
            setStreamingContent(delta);
          } else {
            setStreamingContent((prev) => prev + delta);
          }
        },
      });
      abortControllerRef.current = null;
      setMessages((prev) => {
        const replaced = prev.map((message) => (message.id === optimisticId ? userMsg : message));
        return [...replaced, assistantMsg];
      });
      setIsTyping(false);
      setIsStreaming(false);
      setStreamingContent("");
      void Promise.all([
        apiClient.getConversations(currentUser.id, false),
        apiClient.getConversations(currentUser.id, true),
      ]).then(([activeList, archivedList]) => {
        setActiveConversationCount(activeList.length);
        setArchivedConversationCount(archivedList.length);
        setConversations(activeTab === "archived" ? archivedList : activeList);
      });
    } catch (error) {
      abortControllerRef.current = null;
      setIsTyping(false);
      setIsStreaming(false);
      setStreamingContent("");
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setInputMessage(text.trim());
      warning("Không gửi được tin nhắn", error instanceof Error ? error.message : "Vui lòng thử lại.");
    }
  };

  const visibleConversations = conversations.filter((conversation) =>
    conversation.title.toLocaleLowerCase("vi").includes(conversationSearch.trim().toLocaleLowerCase("vi")),
  );

  return (
    <div className={compact ? "ai-tutor-view ai-tutor-view-compact" : "ai-tutor-view"}>
      {/* Header */}
      {!compact && <div className="section-heading" style={{ margin: 0 }}>
        <div>
          <span className="eyebrow">MODULE 9: TRỢ LÝ HỌC TẬP THÔNG MINH (AI TUTOR)</span>
          <h2>Hỏi đáp bài học và khóa học với EduMind</h2>
        </div>
      </div>}

      {/* Main Container */}
      <div
        className="ai-tutor-layout"
        style={{
          borderRadius: "14px",
          border: "1px solid #E5E8F2",
          background: "#FFFFFF",
          overflow: "hidden",
          boxShadow: "0 10px 30px rgba(0, 0, 0, 0.04)",
          gridTemplateColumns: compact ? "minmax(0, 1fr)" : undefined,
        }}
      >
        {/* Left Sidebar: Conversations */}
        {!compact && <div
          className="ai-tutor-sidebar"
          style={{
            background: "#F8F9FD",
            borderRight: "1px solid #E5E8F2",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* New Chat Button */}
          <div style={{ padding: "16px", borderBottom: "1px solid #E5E8F2", background: "#FFFFFF" }}>
            <button
              onClick={handleCreateNewConv}
              style={{
                width: "100%",
                minHeight: "44px",
                padding: "10px 14px",
                borderRadius: "8px",
                background: "#5B4BC4",
                color: "#FFFFFF",
                border: "none",
                fontSize: "14px",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                cursor: "pointer",
                boxShadow: "0 2px 4px rgba(91, 75, 196, 0.2)",
              }}
            >
              <Icon name="plus" size={14} /> Đoạn chat mới
            </button>

            {/* Tabs: Active vs Archived */}
            <div style={{ display: "flex", marginTop: "12px", background: "#E5E8F2", borderRadius: "8px", padding: "3px" }}>
              <button
                onClick={() => {
                  stopCurrentResponse();
                  setActiveTab("active");
                }}
                style={{
                  flex: 1,
                  minHeight: "38px",
                  padding: "7px 9px",
                  borderRadius: "6px",
                  border: "none",
                  fontSize: "13px",
                  fontWeight: activeTab === "active" ? 700 : 500,
                  background: activeTab === "active" ? "#FFFFFF" : "transparent",
                  color: activeTab === "active" ? "#2E3452" : "#667085",
                  cursor: "pointer",
                }}
              >
                Hội thoại ({activeConversationCount})
              </button>
              <button
                onClick={() => {
                  stopCurrentResponse();
                  setActiveTab("archived");
                }}
                style={{
                  flex: 1,
                  minHeight: "38px",
                  padding: "7px 9px",
                  borderRadius: "6px",
                  border: "none",
                  fontSize: "13px",
                  fontWeight: activeTab === "archived" ? 700 : 500,
                  background: activeTab === "archived" ? "#FFFFFF" : "transparent",
                  color: activeTab === "archived" ? "#2E3452" : "#667085",
                  cursor: "pointer",
                }}
              >
                Lưu trữ ({archivedConversationCount})
              </button>
            </div>
            <input
              type="search"
              aria-label="Tìm cuộc trò chuyện cũ"
              placeholder="Tìm theo tiêu đề cuộc trò chuyện..."
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
              style={{
                width: "100%",
                minHeight: "42px",
                marginTop: "10px",
                padding: "9px 12px",
                border: "1px solid #DCE1ED",
                borderRadius: "9px",
                background: "#FAFBFF",
                color: "#2E3452",
                fontSize: "13px",
                outlineColor: "#7668DE",
              }}
            />
          </div>

          {/* Conversations List */}
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
            {visibleConversations.length === 0 ? (
              <div style={{ padding: "30px 14px", textAlign: "center", color: "#7C879D", fontSize: "13px", lineHeight: 1.5 }}>
                {conversations.length === 0
                  ? activeTab === "active" ? "Chưa có cuộc trò chuyện nào." : "Kho lưu trữ trống."
                  : "Không tìm thấy cuộc trò chuyện phù hợp."}
              </div>
            ) : (
              visibleConversations.map((c) => {
                const isSelected = activeConv?.id === c.id;
                const isEditing = editingConvId === c.id;

                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      if (!isEditing && activeConv?.id !== c.id) {
                        stopCurrentResponse();
                        setActiveConv(c);
                      }
                    }}
                    style={{
                      padding: "13px 13px",
                      borderRadius: "11px",
                      background: isSelected ? "#EEEAFE" : "#FFFFFF",
                      border: isSelected ? "1.5px solid #6559DD" : "1px solid #E5E8F2",
                      color: isSelected ? "#4338CA" : "#46516B",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                      transition: "all 0.15s ease",
                    }}
                  >
                    {isEditing ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          autoFocus
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveRename(c.id);
                            if (e.key === "Escape") setEditingConvId(null);
                          }}
                          style={{
                            flex: 1,
                            padding: "4px 8px",
                            borderRadius: "4px",
                            border: "1px solid #6559DD",
                            fontSize: "12.5px",
                            outline: "none",
                          }}
                        />
                        <button
                          onClick={(e) => handleSaveRename(c.id, e)}
                          title="Lưu tên mới"
                          style={{ background: "#5B4BC4", color: "#FFFFFF", border: "none", borderRadius: "4px", padding: "4px 6px", cursor: "pointer" }}
                        >
                          <Icon name="check" size={11} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingConvId(null);
                          }}
                          title="Hủy"
                          style={{ background: "#F3F5FB", color: "#667085", border: "none", borderRadius: "4px", padding: "4px 6px", cursor: "pointer" }}
                        >
                          <Icon name="x" size={11} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                            <Icon name="messageSquare" size={13} className={isSelected ? "text-indigo-600" : "text-slate-400"} />
                            <strong
                              style={{
                                fontSize: "14px",
                                lineHeight: 1.35,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                display: "-webkit-box",
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: "vertical",
                              }}
                            >
                              {c.title}
                            </strong>
                          </div>

                          {/* Quick Action Icons: Rename, Archive, Delete */}
                          <div style={{ display: "flex", alignItems: "center", gap: "2px", flexShrink: 0 }}>
                            <button
                              onClick={(e) => handleStartRename(c, e)}
                              title="Đổi tên cuộc trò chuyện"
                              style={{ width: "30px", height: "30px", display: "grid", placeItems: "center", background: "none", border: "none", borderRadius: "7px", color: "#667085", cursor: "pointer", padding: "4px" }}
                            >
                              <Icon name="edit" size={14} />
                            </button>
                            <button
                              onClick={(e) => handleToggleArchive(c.id, e)}
                              title={c.isArchived ? "Khôi phục khỏi lưu trữ" : "Lưu trữ cuộc trò chuyện"}
                              style={{ width: "30px", height: "30px", display: "grid", placeItems: "center", background: "none", border: "none", borderRadius: "7px", color: "#667085", cursor: "pointer", padding: "4px" }}
                            >
                              <Icon name="archive" size={14} />
                            </button>
                            <button
                              onClick={(e) => handleDeleteConv(c.id, e)}
                              title="Xóa cuộc trò chuyện"
                              style={{ width: "30px", height: "30px", display: "grid", placeItems: "center", background: "none", border: "none", borderRadius: "7px", color: "#ef4444", cursor: "pointer", padding: "4px" }}
                            >
                              <Icon name="trash" size={14} />
                            </button>
                          </div>
                        </div>

                        <span style={{ fontSize: "11.5px", color: "#7C879D" }}>
                          Cập nhật: {new Date(c.updatedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · {new Date(c.updatedAt).toLocaleDateString("vi-VN")}
                        </span>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>}

        {/* Right Main Chat Window */}
        {activeConv ? (
          <div className="ai-tutor-window" style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: "hidden" }}>
            {/* Chat Top Banner */}
            <div
              style={{
                padding: compact ? "10px 12px" : "12px 20px",
                borderBottom: "1px solid #F3F5FB",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "#FFFFFF",
                position: "relative",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "50%",
                    background: "linear-gradient(135deg, #5B4BC4, #8B5CF6)",
                    color: "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    boxShadow: "0 2px 6px rgba(91, 75, 196, 0.3)",
                  }}
                >
                  <Icon name="sparkles" size={16} />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <strong style={{ fontSize: compact ? "12px" : "13.5px", color: "#2E3452" }}>Trợ lý học tập EduMind</strong>
                    {activeConv.isArchived && (
                      <span style={{ padding: "1px 6px", borderRadius: "4px", background: "#fef3c7", color: "#b45309", fontSize: "10px", fontWeight: 700 }}>
                        ĐÃ LƯU TRỮ
                      </span>
                    )}
                  </div>
                  <span style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "11px", color: "#667085", fontWeight: 500 }}>
                    {activeConv.courseId
                      ? `Ngữ cảnh: ${contextCourses.find((course) => course.id === activeConv.courseId)?.title || activeConv.title} · ${activeConv.contextMode === "course_only" ? "Chỉ nội dung khóa" : "Ưu tiên khóa + kiến thức chung"}`
                      : "Hỏi đáp trong EduMind"}
                  </span>
                </div>
              </div>

              {/* History protection note (No edit rule compliance) */}
              <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
                  {compact ? (
                  <button type="button" aria-label="Bắt đầu cuộc trò chuyện mới" title="Cuộc trò chuyện mới" onClick={handleCreateNewConv} style={widgetHeaderButtonStyle}>
                    <Icon name="plus" size={15} />
                  </button>
                  ) : null}
                  {onClose && <button type="button" aria-label="Đóng khung chat" title="Đóng khung chat" onClick={onClose} style={widgetHeaderButtonStyle}>
                    <Icon name="x" size={15} />
                  </button>}
                  {!compact && <div className="ai-tutor-history-note" style={{ fontSize: "11.5px", color: "#667085", background: "#F8F9FD", padding: "4px 8px", borderRadius: "6px", border: "1px solid #E5E8F2" }}>
                  🔒 Tin nhắn đã gửi được bảo lưu nguyên trạng lịch sử
                  </div>}
              </div>
            </div>

            {/* Messages Body */}
            <div
              style={{
                flex: 1,
                overflowY: "auto",
                padding: compact ? "12px" : "20px",
                display: "flex",
                flexDirection: "column",
                gap: compact ? "12px" : "16px",
                background: "#F8F9FD",
              }}
            >
              {messages.map((msg) => {
                const isUser = msg.sender === "user";
                return (
                  <div
                    key={msg.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: isUser ? "flex-end" : "flex-start",
                      maxWidth: "82%",
                      alignSelf: isUser ? "flex-end" : "flex-start",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px", fontSize: "11px", color: "#8E98AC" }}>
                      <span>{isUser ? currentUser.name : "EduMind AI Tutor"}</span>
                      <span>·</span>
                      <span>{new Date(msg.timestamp).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>

                    <div
                      style={{
                        padding: "12px 16px",
                        borderRadius: isUser ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                        background: isUser ? "#5B4BC4" : "#FFFFFF",
                        color: isUser ? "#FFFFFF" : "#2E3452",
                        border: isUser ? "none" : "1px solid #E5E8F2",
                        boxShadow: "0 2px 6px rgba(0, 0, 0, 0.03)",
                        fontSize: "13.5px",
                        lineHeight: "1.6",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {renderMessageContent(msg.content)}
                      {!isUser && msg.sources && msg.sources.length > 0 && (
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                            marginTop: "10px",
                            paddingTop: "8px",
                            borderTop: "1px solid #EEF1F8",
                            fontSize: "11px",
                          }}
                        >
                          {msg.sources.map((src, sIdx) => (
                            <span
                              key={`${msg.id}-src-${sIdx}`}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                padding: "2px 8px",
                                borderRadius: "999px",
                                background: "#F5F3FF",
                                color: "#4F46E5",
                                border: "1px solid #E0E7FF",
                                fontWeight: 600,
                              }}
                            >
                              {src}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                  </div>
                );
              })}

              {/* Streaming Assistant Response */}
              {isStreaming && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    maxWidth: "82%",
                    alignSelf: "flex-start",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px", fontSize: "11px", color: "#6559DD", fontWeight: 700 }}>
                    <Icon name="sparkles" size={12} />
                    <span>EduMind AI đang truyền dữ liệu trực tiếp...</span>
                  </div>
                  <div
                    style={{
                      padding: "12px 16px",
                      borderRadius: "16px 16px 16px 4px",
                      background: "#FFFFFF",
                      color: "#2E3452",
                      border: "1.5px solid #A796F4",
                      boxShadow: "0 4px 12px rgba(91, 75, 196, 0.08)",
                      fontSize: "13.5px",
                      lineHeight: "1.6",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {renderMessageContent(streamingContent)}
                    <span
                      style={{
                        display: "inline-block",
                        width: "8px",
                        height: "14px",
                        background: "#5B4BC4",
                        marginLeft: "4px",
                        verticalAlign: "middle",
                        animation: "pulse 0.8s infinite",
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Thinking / Typing Indicator */}
              {isTyping && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "8px 14px",
                    borderRadius: "16px",
                    background: "#FFFFFF",
                    border: "1px solid #E5E8F2",
                    width: "fit-content",
                    fontSize: "12px",
                    color: "#667085",
                  }}
                >
                  <Icon name="sparkles" size={14} className="text-indigo-600 animate-spin" />
                  <span>EduMind AI đang phân tích dữ liệu & chuẩn bị câu trả lời...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div
              style={{
                padding: compact ? "10px 10px" : "14px 20px",
                borderTop: "1px solid #F3F5FB",
                background: "#FFFFFF",
                display: "flex",
                gap: compact ? "6px" : "10px",
                alignItems: "center",
                position: "relative",
              }}
            >
              <button
                type="button"
                aria-label="Chọn khóa học hoặc lớp làm ngữ cảnh"
                aria-expanded={isContextMenuOpen}
                title={activeConv.courseId ? "Đổi khóa học hoặc lớp" : "Chọn khóa học hoặc lớp"}
                onClick={() => void handleOpenContextMenu()}
                style={contextToggleButtonStyle}
              >
                <Icon name="menu" size={17} />
              </button>
              {isContextMenuOpen && (
                <div style={{ position: "absolute", zIndex: 20, bottom: "calc(100% + 8px)", left: compact ? "8px" : "20px", width: "min(320px, calc(100vw - 48px))", maxHeight: "min(360px, 55vh)", overflowY: "auto", padding: "8px", border: "1px solid #E5E8F2", borderRadius: "12px", background: "#FFFFFF", boxShadow: "0 12px 30px rgba(31, 35, 68, .16)" }}>
                  <div style={{ padding: "8px 10px 10px", color: "#667085", fontSize: "11px", fontWeight: 700 }}>CHỌN NGỮ CẢNH TRÒ CHUYỆN</div>
                  <button type="button" onClick={() => void handleChooseContext()} style={contextMenuItemStyle}>
                    <Icon name="messageSquare" size={15} />
                    <span><strong>Hỏi đáp chung</strong><small style={contextMenuDescriptionStyle}>Các chức năng và nội dung chung trong EduMind</small></span>
                  </button>
                  <div style={{ margin: "6px 10px", borderTop: "1px solid #EEF0F6" }} />
                  <div style={{ padding: "4px 10px 6px", color: "#667085", fontSize: "11px", fontWeight: 700 }}>CÁCH AI TRẢ LỜI KHI CHỌN KHÓA</div>
                  <button type="button" onClick={() => setSelectedContextMode("course_plus_general")} style={{ ...contextModeOptionStyle, borderColor: selectedContextMode === "course_plus_general" ? "#6B5BD2" : "#E5E8F2", background: selectedContextMode === "course_plus_general" ? "#F4F1FF" : "#FFFFFF" }}>
                    <span><strong>Ưu tiên nội dung khóa</strong><small style={contextMenuDescriptionStyle}>Bổ sung kiến thức chung nếu bài giảng chưa đủ</small></span>
                  </button>
                  <button type="button" onClick={() => setSelectedContextMode("course_only")} style={{ ...contextModeOptionStyle, borderColor: selectedContextMode === "course_only" ? "#6B5BD2" : "#E5E8F2", background: selectedContextMode === "course_only" ? "#F4F1FF" : "#FFFFFF" }}>
                    <span><strong>Chỉ dùng nội dung khóa</strong><small style={contextMenuDescriptionStyle}>Báo rõ khi bài giảng chưa có câu trả lời</small></span>
                  </button>
                  <div style={{ margin: "8px 10px", borderTop: "1px solid #EEF0F6" }} />
                  {isLoadingContextCourses ? (
                    <div style={{ padding: "12px 10px", color: "#667085", fontSize: "12px" }}>Đang tải các lớp đã tham gia…</div>
                  ) : contextCourses.length ? contextCourses.map((course) => (
                    <button key={course.id} type="button" onClick={() => void handleChooseContext(course)} style={contextMenuItemStyle}>
                      <Icon name="book" size={15} />
                      <span><strong>{course.title}</strong><small style={contextMenuDescriptionStyle}>{course.subjectName} · {course.teacherName}</small></span>
                    </button>
                  )) : (
                    <div style={{ padding: "12px 10px", color: "#667085", fontSize: "12px" }}>Bạn chưa tham gia khóa học hoặc lớp nào.</div>
                  )}
                </div>
              )}
              <input
                type="text"
                disabled={activeConv.isArchived || isStreaming || isTyping}
                placeholder={
                  activeConv.isArchived
                    ? "Hội thoại đã lưu trữ — khôi phục để tiếp tục nhắn tin"
                    : isStreaming || isTyping
                    ? "Vui lòng chờ AI hoàn tất câu trả lời..."
                    : "Đặt câu hỏi về bài giảng, giải bài tập hoặc nhờ giải thích code..."
                }
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !isStreaming && !isTyping) handleSend();
                }}
                style={{
                  flex: 1,
                  padding: compact ? "9px 12px" : "10px 18px",
                  borderRadius: "24px",
                  border: "1px solid #E4E7F1",
                  fontSize: "13.5px",
                  outline: "none",
                  background: activeConv.isArchived || isStreaming || isTyping ? "#F8F9FD" : "#FFFFFF",
                }}
              />
              {(isStreaming || isTyping) ? (
                <button
                  type="button"
                  onClick={stopCurrentResponse}
                  style={{
                    padding: compact ? "9px 13px" : "10px 18px",
                    borderRadius: "24px",
                    background: "#FEF2F2",
                    color: "#DC2626",
                    border: "1px solid #FECACA",
                    fontWeight: 700,
                    fontSize: "13px",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    cursor: "pointer",
                  }}
                >
                  Dừng
                </button>
              ) : (
                <button
                  disabled={activeConv.isArchived || !inputMessage.trim()}
                  onClick={() => handleSend()}
                  style={{
                    padding: compact ? "9px 13px" : "10px 20px",
                    borderRadius: "24px",
                    background: activeConv.isArchived || !inputMessage.trim() ? "#E4E7F1" : "#5B4BC4",
                    color: "#FFFFFF",
                    border: "none",
                    fontWeight: 700,
                    fontSize: "13px",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    cursor: activeConv.isArchived || !inputMessage.trim() ? "not-allowed" : "pointer",
                    transition: "background 0.2s ease",
                  }}
                >
                  Gửi <Icon name="send" size={13} />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", placeItems: "center", alignContent: "center", gap: "12px", padding: "24px", color: "#667085", textAlign: "center", fontSize: "13px" }}>
            <Icon name="sparkles" size={24} />
            <span>{compact ? "Bắt đầu trò chuyện với trợ lý học tập AI." : "Chọn một cuộc hội thoại hoặc bấm “Đoạn chat mới” để bắt đầu."}</span>
            {compact && <button type="button" onClick={handleCreateNewConv} style={{ padding: "9px 14px", border: 0, borderRadius: "8px", background: "#5B4BC4", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, cursor: "pointer" }}>Bắt đầu trò chuyện</button>}
          </div>
        )}
      </div>
    </div>
  );
}

const widgetHeaderButtonStyle: React.CSSProperties = {
  width: "30px",
  height: "30px",
  display: "grid",
  placeItems: "center",
  border: "1px solid #E5E8F2",
  borderRadius: "8px",
  background: "#FFFFFF",
  color: "#667085",
  cursor: "pointer",
};

const contextToggleButtonStyle: React.CSSProperties = {
  width: "38px",
  height: "38px",
  flexShrink: 0,
  display: "grid",
  placeItems: "center",
  border: "1px solid #E4E7F1",
  borderRadius: "50%",
  background: "#FFFFFF",
  color: "#5B4BC4",
  cursor: "pointer",
};

const contextMenuItemStyle: React.CSSProperties = {
  display: "flex",
  width: "100%",
  alignItems: "flex-start",
  gap: "10px",
  padding: "10px",
  border: 0,
  borderRadius: "8px",
  background: "transparent",
  color: "#2E3452",
  textAlign: "left",
  cursor: "pointer",
};

const contextMenuDescriptionStyle: React.CSSProperties = {
  display: "block",
  marginTop: "3px",
  color: "#667085",
  fontSize: "11px",
  fontWeight: 400,
};

const contextModeOptionStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginBottom: "5px",
  padding: "9px 10px",
  border: "1px solid #E5E8F2",
  borderRadius: "8px",
  background: "#FFFFFF",
  color: "#2E3452",
  textAlign: "left",
  cursor: "pointer",
};
