import React, { useState } from "react";
import { loginUser, registerUser } from "../api";
import type { AuthResponse, ProgressStatus } from "../types";

interface Props {
  initialMode?: "login" | "register";
  pendingItem?: { item_id: string; status: ProgressStatus; title?: string } | null;
  onSuccess: (res: AuthResponse, mode: "login" | "register") => void;
  compactFooter?: React.ReactNode;
}

export const AuthForm: React.FC<Props> = ({
  initialMode = "register",
  pendingItem = null,
  onSuccess,
  compactFooter,
}) => {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [fullName, setFullName] = useState("");
  const [organization, setOrganization] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Vui lòng nhập địa chỉ email.");
      return;
    }

    if (mode === "register") {
      if (fullName.trim().length < 2) {
        setError("Vui lòng nhập họ và tên (ít nhất 2 ký tự).");
        return;
      }
      if (password.length < 8) {
        setError("Mật khẩu cần tối thiểu 8 ký tự để đảm bảo an toàn.");
        return;
      }
    } else if (!password) {
      setError("Vui lòng nhập mật khẩu.");
      return;
    }

    setBusy(true);
    try {
      const pendingPayload = pendingItem
        ? { item_id: pendingItem.item_id, status: pendingItem.status }
        : null;

      if (mode === "register") {
        const res = await registerUser({
          full_name: fullName.trim(),
          email: trimmedEmail,
          password,
          organization: organization.trim(),
          pending_item: pendingPayload,
        });
        onSuccess(res, "register");
      } else {
        const res = await loginUser({
          email: trimmedEmail,
          password,
          pending_item: pendingPayload,
        });
        onSuccess(res, "login");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xử lý yêu cầu.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="seg-tabs" role="tablist" aria-label="Chọn đăng ký hoặc đăng nhập">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          className={`seg-btn ${mode === "register" ? "active" : ""}`}
          onClick={() => {
            setMode("register");
            setError("");
          }}
        >
          Tạo tài khoản
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          className={`seg-btn ${mode === "login" ? "active" : ""}`}
          onClick={() => {
            setMode("login");
            setError("");
          }}
        >
          Đăng nhập
        </button>
      </div>

      {pendingItem?.title ? (
        <div
          className="form-ok"
          style={{ marginBottom: 14, fontSize: 13 }}
          role="status"
        >
          Sau khi {mode === "register" ? "tạo tài khoản" : "đăng nhập"}, mục{" "}
          <strong>“{pendingItem.title}”</strong> sẽ tự động được lưu lại.
        </div>
      ) : null}

      <form className="stack-sm" onSubmit={handleSubmit} noValidate>
        {mode === "register" && (
          <label className="field">
            <span>
              Họ và tên <i className="req">*</i>
            </span>
            <input
              className="input"
              name="full_name"
              type="text"
              autoComplete="name"
              placeholder="VD: Nguyễn Minh Anh"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={100}
              required
            />
          </label>
        )}

        <label className="field">
          <span>
            Email <i className="req">*</i>
          </span>
          <input
            className="input"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="ten.ban@donvi.vn"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={180}
            required
          />
        </label>

        <label className="field">
          <span>
            Mật khẩu <i className="req">*</i>
          </span>
          <input
            className="input"
            name="password"
            type="password"
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            placeholder={mode === "register" ? "Tối thiểu 8 ký tự" : "Nhập mật khẩu của bạn"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={128}
            required
          />
        </label>

        {mode === "register" && (
          <label className="field">
            <span>Đơn vị / Phòng ban (không bắt buộc)</span>
            <input
              className="input"
              name="organization"
              type="text"
              autoComplete="organization"
              placeholder="VD: Phòng CNTT, Cá nhân..."
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              maxLength={120}
            />
          </label>
        )}

        {error ? (
          <div className="form-err" role="alert">
            {error}
          </div>
        ) : null}

        <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
          {busy
            ? "Đang xử lý..."
            : mode === "register"
            ? "Tạo tài khoản & lưu tiến độ"
            : "Đăng nhập"}
        </button>
      </form>

      {compactFooter}
    </div>
  );
};
