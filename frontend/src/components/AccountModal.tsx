import React, { useState } from "react";
import { ArrowCounterClockwise, DownloadSimple, SignOut, X } from "@phosphor-icons/react";
import { changePassword, logoutUser, resetProgress, updateProfile } from "../api";
import type { UserProfile, UserStats } from "../types";

interface Props {
  user: UserProfile;
  progress: Record<string, "done" | "skipped">;
  stats: UserStats;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onProgressReset: (progress: Record<string, "done" | "skipped">, stats: UserStats) => void;
  onLoggedOut: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AccountModal: React.FC<Props> = ({
  user,
  progress,
  stats,
  onClose,
  onUserUpdated,
  onProgressReset,
  onLoggedOut,
  onToast,
}) => {
  const [tab, setTab] = useState<"profile" | "password">("profile");
  const [fullName, setFullName] = useState(user.full_name);
  const [organization, setOrganization] = useState(user.organization);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  async function handleProfileSave(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const res = await updateProfile({
        full_name: fullName.trim(),
        organization: organization.trim(),
      });
      onUserUpdated(res.user);
      setMsg({ type: "ok", text: "Đã cập nhật thông tin tài khoản." });
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : "Lỗi cập nhật." });
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSave(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (newPassword.length < 8) {
      setMsg({ type: "err", text: "Mật khẩu mới cần tối thiểu 8 ký tự." });
      return;
    }
    setBusy(true);
    try {
      await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setMsg({ type: "ok", text: "Đã đổi mật khẩu thành công. Các phiên đăng nhập cũ đã được đăng xuất." });
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : "Không thể đổi mật khẩu." });
    } finally {
      setBusy(false);
    }
  }

  function handleExportJson() {
    const payload = {
      exported_at: new Date().toISOString(),
      user: {
        full_name: user.full_name,
        email: user.email,
        organization: user.organization,
      },
      summary: {
        done: stats.done,
        skipped: stats.skipped,
        total: stats.total,
        percent: stats.percent,
        essential_done: stats.essential_done,
        essential_total: stats.essential_total,
      },
      progress,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "checklist-an-toan-so-ca-nhan.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast("Đã tải bản sao lưu tiến độ cá nhân (.json).");
  }

  async function handleResetAll() {
    setBusy(true);
    try {
      const res = await resetProgress();
      onProgressReset(res.progress, res.stats);
      setConfirmReset(false);
      onToast("Đã đặt lại toàn bộ tiến độ checklist.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể đặt lại tiến độ.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await logoutUser();
      onLoggedOut();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể đăng xuất.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-root" role="dialog" aria-modal="true" aria-labelledby="account-modal-title">
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal">
        <div className="modal-head">
          <h3 id="account-modal-title">Tài khoản của bạn</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body stack-md">
          <div className="seg-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "profile"}
              className={`seg-btn ${tab === "profile" ? "active" : ""}`}
              onClick={() => {
                setTab("profile");
                setMsg(null);
              }}
            >
              Thông tin cá nhân
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "password"}
              className={`seg-btn ${tab === "password" ? "active" : ""}`}
              onClick={() => {
                setTab("password");
                setMsg(null);
              }}
            >
              Đổi mật khẩu
            </button>
          </div>

          {msg ? (
            <div className={msg.type === "ok" ? "form-ok" : "form-err"} role="status">
              {msg.text}
            </div>
          ) : null}

          {tab === "profile" ? (
            <form className="stack-sm" onSubmit={handleProfileSave}>
              <label className="field">
                <span>Email đăng nhập</span>
                <input className="input" name="account_email" type="email" value={user.email} disabled />
              </label>
              <label className="field">
                <span>
                  Họ và tên <i className="req">*</i>
                </span>
                <input
                  className="input"
                  name="account_full_name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={100}
                  required
                />
              </label>
              <label className="field">
                <span>Đơn vị / Phòng ban</span>
                <input
                  className="input"
                  name="account_organization"
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  maxLength={120}
                />
              </label>
              <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                {busy ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </form>
          ) : (
            <form className="stack-sm" onSubmit={handlePasswordSave}>
              <label className="field">
                <span>
                  Mật khẩu hiện tại <i className="req">*</i>
                </span>
                <input
                  className="input"
                  name="current_password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>
                  Mật khẩu mới <i className="req">*</i>
                </span>
                <input
                  className="input"
                  name="new_password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Tối thiểu 8 ký tự"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </label>
              <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                {busy ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
              </button>
            </form>
          )}

          <div
            style={{
              borderTop: "1px solid var(--color-line)",
              paddingTop: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <button type="button" className="btn btn-block" onClick={handleExportJson}>
              <DownloadSimple size={17} />
              Tải bản sao lưu tiến độ (.json)
            </button>

            {!confirmReset ? (
              <button
                type="button"
                className="btn btn-outline-danger btn-block"
                onClick={() => setConfirmReset(true)}
              >
                <ArrowCounterClockwise size={17} />
                Đặt lại toàn bộ tiến độ
              </button>
            ) : (
              <div className="form-err stack-sm">
                <div>Xác nhận xóa tất cả các mục đã đánh dấu ({stats.done} đã làm, {stats.skipped} bỏ qua)?</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleResetAll}
                    disabled={busy}
                  >
                    Xác nhận đặt lại
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setConfirmReset(false)}
                    disabled={busy}
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="modal-foot">
          <button
            type="button"
            className="btn btn-outline-danger"
            onClick={handleSignOut}
            disabled={busy}
          >
            <SignOut size={16} />
            Đăng xuất
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
