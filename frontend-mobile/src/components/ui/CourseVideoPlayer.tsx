"use client";

import React, { useEffect, useRef, useState } from "react";
import { apiClient } from "@/services/apiClient";
import {
  cleanCourseVideoTitle,
  getCourseFile,
  isStoredCourseFile,
  migrateLocalCourseFile,
  parseVideoSource,
} from "@/services/courseFileUploadService";
import { Icon } from "@/components/ui/Icons";

export interface VideoPlayableItem {
  id: string;
  title: string;
  url: string;
  fileSize?: string;
  description?: string;
}

interface CourseVideoPlayerProps {
  items: VideoPlayableItem[];
  activeItemId?: string;
  onSelectItem?: (item: VideoPlayableItem) => void;
  onWatched85Percent?: () => void;
  isTeacherPreview?: boolean;
}

export function CourseVideoPlayer({
  items,
  activeItemId,
  onSelectItem,
  onWatched85Percent,
  isTeacherPreview = false,
}: CourseVideoPlayerProps) {
  const [selectedId, setSelectedId] = useState<string>(activeItemId || items[0]?.id || "");
  const [resolvedStreamUrl, setResolvedStreamUrl] = useState<string>("");
  const [isLoadingStream, setIsLoadingStream] = useState<boolean>(false);
  const [streamError, setStreamError] = useState<string>("");
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [hasNoAudioTrack, setHasNoAudioTrack] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const notifiedCompleteRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (activeItemId && items.some((i) => i.id === activeItemId)) {
      setSelectedId(activeItemId);
    } else if (!items.some((i) => i.id === selectedId)) {
      setSelectedId(items[0]?.id || "");
    }
  }, [activeItemId, items]);

  const currentItem = items.find((i) => i.id === selectedId) || items[0] || null;
  const parsedSource = parseVideoSource(currentItem?.url);
  const displayTitle = currentItem ? cleanCourseVideoTitle(currentItem.title) : "";

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";
    setResolvedStreamUrl("");
    setStreamError("");
    setHasNoAudioTrack(false);

    if (!currentItem || !parsedSource) return;

    if (parsedSource.provider !== "server-file") {
      setResolvedStreamUrl(parsedSource.embedUrl);
      return;
    }

    setIsLoadingStream(true);
    const rawFileId = isStoredCourseFile(currentItem.url)
      ? currentItem.url.slice("course-file://".length).split(".")[0]
      : currentItem.id;
    const materialId = currentItem.id.startsWith("mat-") ? currentItem.id : rawFileId;

    apiClient
      .createMaterialPlaybackUrl(materialId)
      .then(({ streamUrl }) => {
        if (!cancelled) {
          setResolvedStreamUrl(streamUrl);
          setIsLoadingStream(false);
        }
      })
      .catch(async () => {
        try {
          const localStored = await getCourseFile(materialId);
          if (!localStored || cancelled) {
            if (!cancelled) {
              setStreamError(
                "Tệp video đang chờ trình duyệt của Giảng viên đồng bộ lên Server, hoặc Giảng viên có thể gắn trực tiếp link Google Drive cho buổi học này.",
              );
              setIsLoadingStream(false);
            }
            return;
          }
          objectUrl = URL.createObjectURL(localStored.blob);
          setResolvedStreamUrl(objectUrl);
          setIsLoadingStream(false);
          // Tự động đồng bộ bản lưu cục bộ trong trình duyệt lên máy chủ Docker ở chế độ nền
          void migrateLocalCourseFile(materialId, localStored.courseId || "", "").catch(() => undefined);
        } catch {
          if (!cancelled) {
            setStreamError(
              "Chưa thể phát tệp video này từ máy chủ. Giảng viên hãy tải lại tệp video hoặc dán link Google Drive vào buổi học.",
            );
            setIsLoadingStream(false);
          }
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [currentItem?.id, currentItem?.url]);

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  const handleTogglePiP = async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current.requestPictureInPicture) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch {
      // Trình duyệt không hỗ trợ PiP
    }
  };

  if (!items.length || !currentItem || !parsedSource) {
    return (
      <div
        style={{
          width: "100%",
          minHeight: "220px",
          borderRadius: "12px",
          background: "linear-gradient(135deg, #252843, #4338CA)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          color: "#FFFFFF",
          textAlign: "center",
          padding: "24px",
        }}
      >
        <span
          style={{
            width: "52px",
            height: "52px",
            borderRadius: "50%",
            background: "rgba(255, 255, 255, 0.16)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name="play" size={22} />
        </span>
        <strong style={{ marginTop: "12px", fontSize: "14px" }}>
          Chưa có video bài giảng cho buổi học này
        </strong>
        <span style={{ marginTop: "4px", fontSize: "12px", color: "#DED8FF" }}>
          Mỗi buổi học dùng một nguồn video: tải tệp, YouTube hoặc Google Drive.
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "14px",
        borderRadius: "12px",
        background: "#252843",
        border: "1px solid #2E3452",
        color: "#F8F9FD",
      }}
    >
      {/* Top Toolbar: Video Title, Source Badge & Controls */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span
            style={{
              padding: "3px 9px",
              borderRadius: "6px",
              fontSize: "11px",
              fontWeight: 800,
              background:
                parsedSource.provider === "google-drive"
                  ? "#5B4BC4"
                  : parsedSource.provider === "youtube"
                  ? "#dc2626"
                  : "#5B4BC4",
              color: "#FFFFFF",
            }}
          >
            {parsedSource.provider === "google-drive"
              ? "GOOGLE DRIVE"
              : parsedSource.provider === "youtube"
              ? "YOUTUBE"
              : "VIDEO ĐÃ TẢI LÊN"}
          </span>
          <strong style={{ fontSize: "14px", color: "#F8F9FD" }}>{displayTitle}</strong>
          {currentItem.fileSize && (
            <span style={{ fontSize: "12px", color: "#8E98AC" }}>({currentItem.fileSize})</span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          {!parsedSource.isIframe && resolvedStreamUrl && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "3px",
                  background: "#2E3452",
                  padding: "3px 6px",
                  borderRadius: "6px",
                }}
              >
                <span style={{ fontSize: "11px", color: "#8E98AC", marginRight: 2 }}>Tốc độ:</span>
                {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => handleSpeedChange(rate)}
                    style={{
                      padding: "2px 6px",
                      borderRadius: "4px",
                      border: "none",
                      background: playbackRate === rate ? "#5B4BC4" : "transparent",
                      color: playbackRate === rate ? "#FFFFFF" : "#E4E7F1",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleTogglePiP()}
                title="Thu nhỏ video góc màn hình (Picture-in-Picture)"
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: "1px solid #46516B",
                  background: "#2E3452",
                  color: "#E5E8F2",
                  fontSize: "11.5px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                📺 Thu nhỏ góc
              </button>
            </>
          )}

        </div>
      </div>

      {/* Playlist Selector if multiple videos exist in this lesson */}
      {items.length > 1 && (
        <div
          style={{
            display: "flex",
            gap: "6px",
            overflowX: "auto",
            paddingBottom: "4px",
            borderBottom: "1px solid #2E3452",
          }}
        >
          {items.map((item, idx) => {
            const active = item.id === currentItem.id;
            const itemParsed = parseVideoSource(item.url);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  onSelectItem?.(item);
                }}
                style={{
                  padding: "6px 12px",
                  borderRadius: "6px",
                  border: active ? "1.5px solid #6559DD" : "1px solid #46516B",
                  background: active ? "#4338CA" : "#2E3452",
                  color: active ? "#FFFFFF" : "#E4E7F1",
                  fontSize: "12px",
                  fontWeight: active ? 700 : 500,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span>
                  {itemParsed?.provider === "google-drive"
                    ? "☁️"
                    : itemParsed?.provider === "youtube"
                    ? "▶️"
                    : "🎬"}
                </span>
                <span>
                  Phần {idx + 1}: {cleanCourseVideoTitle(item.title)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Video Frame */}
      {isLoadingStream ? (
        <div
          style={{
            width: "100%",
            aspectRatio: "16 / 9",
            maxHeight: "460px",
            borderRadius: "10px",
            background: "#252843",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            color: "#8E98AC",
            gap: "8px",
          }}
        >
          <span style={{ fontSize: "13.5px", fontWeight: 700, color: "#E5E8F2" }}>
            Đang kết nối luồng phát video bài giảng...
          </span>
        </div>
      ) : streamError ? (
        <div
          style={{
            width: "100%",
            minHeight: "220px",
            borderRadius: "10px",
            background: "#252843",
            border: "1px dashed #6559DD",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            textAlign: "center",
            gap: "8px",
          }}
        >
          <Icon name="alertCircle" size={24} />
          <strong style={{ fontSize: "14px", color: "#F8F9FD" }}>
            Tệp video đang chờ đồng bộ hoặc chưa sẵn sàng trên Server
          </strong>
          <p style={{ margin: 0, fontSize: "12.5px", color: "#DED8FF", maxWidth: "520px", lineHeight: 1.55 }}>
            {streamError}
          </p>
        </div>
      ) : parsedSource.provider === "youtube" ? (
        <iframe
          key={resolvedStreamUrl || parsedSource.embedUrl}
          src={resolvedStreamUrl || parsedSource.embedUrl}
          title={currentItem.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          style={{
            width: "100%",
            aspectRatio: "16 / 9",
            maxHeight: "480px",
            border: 0,
            borderRadius: "10px",
            background: "#000000",
          }}
        />
      ) : parsedSource.isIframe ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            flexWrap: "wrap",
            padding: "24px",
            border: "1px solid #DED8FF",
            borderRadius: "12px",
            background: "linear-gradient(135deg, #F7F4FC, #FFFFFF)",
            color: "#2E3452",
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <strong style={{ display: "block", fontSize: "16px", marginBottom: "6px" }}>Video xem trên Google Drive</strong>
            <span style={{ color: "#667085", fontSize: "13px", lineHeight: 1.55 }}>
              {currentItem.description || "Mở tệp hoặc thư mục Drive để xem video."} Hãy bảo đảm liên kết đã được chia sẻ quyền xem.
            </span>
          </div>
          <a
            href={parsedSource.directViewUrl || currentItem.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minHeight: "40px",
              padding: "0 16px",
              borderRadius: "8px",
              border: "1px solid #5B4BC4",
              background: "#5B4BC4",
              color: "#FFFFFF",
              fontSize: "13px",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Mở Google Drive
          </a>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <video
            ref={videoRef}
            key={resolvedStreamUrl}
            src={resolvedStreamUrl}
            controls
            preload="metadata"
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              vid.playbackRate = playbackRate;
              vid.muted = false;
              if (vid.volume === 0) vid.volume = 1;
              try {
                const savedTime = Number(window.localStorage.getItem(`edumind_vpos_${currentItem.id}`) || 0);
                if (savedTime > 5 && savedTime < vid.duration - 5) {
                  vid.currentTime = savedTime;
                }
              } catch {
                // ignore
              }
            }}
            onTimeUpdate={(e) => {
              const vid = e.currentTarget as HTMLVideoElement & {
                mozHasAudio?: boolean;
                webkitAudioDecodedByteCount?: number;
                audioTracks?: { length: number };
              };
              if (!vid.duration) return;

              // Kiểm tra sau 1.5 giây phát nếu tệp MP4 gốc hoàn toàn không có kênh âm thanh (ví dụ file videoplayback DASH của YouTube)
              if (vid.currentTime > 1.5 && !hasNoAudioTrack) {
                const noAudio =
                  vid.mozHasAudio === false ||
                  (vid.audioTracks !== undefined && vid.audioTracks.length === 0) ||
                  (vid.webkitAudioDecodedByteCount !== undefined && vid.webkitAudioDecodedByteCount === 0);
                if (noAudio) {
                  setHasNoAudioTrack(true);
                }
              }

              try {
                window.localStorage.setItem(`edumind_vpos_${currentItem.id}`, String(Math.floor(vid.currentTime)));
              } catch {
                // ignore
              }
              if (
                onWatched85Percent &&
                !notifiedCompleteRef.current.has(currentItem.id) &&
                vid.currentTime / vid.duration >= 0.85
              ) {
                notifiedCompleteRef.current.add(currentItem.id);
                onWatched85Percent();
              }
            }}
            style={{
              width: "100%",
              maxHeight: "480px",
              aspectRatio: "16 / 9",
              borderRadius: "10px",
              background: "#000000",
            }}
          >
            Trình duyệt của bạn không hỗ trợ phát video HTML5.
          </video>

          {hasNoAudioTrack && (
            <div
              style={{
                padding: "9px 12px",
                borderRadius: "8px",
                background: "#451a03",
                border: "1px solid #f59e0b",
                color: "#fef3c7",
                fontSize: "12px",
                lineHeight: 1.5,
              }}
            >
              🔇 <strong>Video này không có âm thanh.</strong> Hãy tải lên tệp video có âm thanh rồi thay video hiện tại.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
