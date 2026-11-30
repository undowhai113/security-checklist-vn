import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  DownloadSimple,
  MagnifyingGlass,
  SignOut,
  Trash,
} from "@phosphor-icons/react";
import { adminLogin, deleteAdminUser, downloadAdminCsv, fetchAdminOverview } from "../api";
import type { AdminOverviewResponse, BrandConfig } from "../types";
import { formatVnDateTime } from "../utils/vietnamese";

const ADMIN_TOKEN_KEY = "psc_admin_token";

interface Props {
  brand: BrandConfig | null;
  onNavigateHome: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const AdminPage: React.FC<Props> = ({ brand, onNavigateHome, onToast }) => {
  const [token, setToken] = useState<string>(() => sessionStorage.getItem(ADMIN_TOKEN_KEY) || "");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadData = useCallback(
    async (tok: string, q: string) => {
      setLoading(true);
      try {
        const data = await fetchAdminOverview(tok, q);
        setOverview(data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Lỗi tải dữ liệu.";
        if (msg.includes("hết hạn") || msg.includes("không hợp lệ") || msg.includes("quản trị")) {
          sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          setToken("");
          setOverview(null);
        }
        onToast(msg, true);
      } finally {
        setLoading(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      void loadData(token, search);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [token, search, loadData]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    try {
      const res = await adminLogin(password);
      sessionStorage.setItem(ADMIN_TOKEN_KEY, res.token);
      setToken(res.token);
      setPassword("");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Đăng nhập thất bại.");
    } finally {
      setAuthBusy(false);
    }
  }

  function handleLogout() {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken("");
    setOverview(null);
  }

  async function handleExport() {
    try {
      await downloadAdminCsv(token, search);
      onToast("Đã tải danh sách tiến độ (.csv chuẩn Excel).");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể xuất CSV.", true);
    }
  }

  async function handleDeleteUser(userId: string, fullName: string) {
    if (!window.confirm(`Xóa tài khoản “${fullName}” và toàn bộ dữ liệu tiến độ của họ?`)) {
      return;
    }
    setDeletingId(userId);
    try {
      await deleteAdminUser(token, userId);
      onToast(`Đã xóa tài khoản ${fullName}.`);
      await loadData(token, search);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể xóa tài khoản.", true);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div>
      <section className="band">
        <div className="band-in">
          <button type="button" className="link-btn" onClick={onNavigateHome}>
            <ArrowLeft size={15} />
            Quay lại trang Checklist
          </button>
          <h1>Quản trị &amp; Theo dõi Tiến độ</h1>
          <p>
            Tổng hợp tình hình tự rà soát an toàn số theo tài khoản đăng ký —{" "}
            {brand?.site_org_name || "An toàn Số Cá nhân"}.
          </p>
        </div>
      </section>

      <main className="home" style={{ paddingTop: 0 }}>
        {!token ? (
          <div style={{ maxWidth: 440, margin: "32px auto" }}>
            <div className="entry-card">
              <div className="entry-k">Khu vực quản trị</div>
              <h2>Đăng nhập Quản trị viên</h2>
              <p className="entry-sub">
                Nhập mật khẩu quản trị cấu hình trong biến môi trường <code>ADMIN_PASSWORD</code>.
              </p>
              <form className="stack-sm" onSubmit={handleLogin}>
                <label className="field">
                  <span>Mật khẩu quản trị</span>
                  <input
                    className="input"
                    name="admin_password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu..."
                    required
                  />
                </label>
                {authError ? (
                  <div className="form-err" role="alert">
                    {authError}
                  </div>
                ) : null}
                <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={authBusy}>
                  {authBusy ? "Đang xác thực..." : "Đăng nhập quản trị"}
                </button>
              </form>
            </div>
          </div>
        ) : !overview && loading ? (
          <div className="spinner" aria-label="Đang tải dữ liệu quản trị" />
        ) : overview ? (
          <>
            <div className="facts">
              <div>
                <div className="v">{overview.summary.total_users}</div>
                <div className="l">Tài khoản đăng ký</div>
              </div>
              <div>
                <div className="v">{overview.summary.active_users}</div>
                <div className="l">Đã bắt đầu đánh dấu</div>
              </div>
              <div>
                <div className="v">{overview.summary.avg_percent}%</div>
                <div className="l">Hoàn thành trung bình</div>
              </div>
              <div>
                <div className="v">{overview.summary.avg_essential_percent}%</div>
                <div className="l">Mục Thiết yếu trung bình</div>
              </div>
            </div>

            <div className="admin-card">
              <div className="admin-card-head">
                <h2>Tỷ lệ hoàn thành trung bình theo 11 nhóm</h2>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleExport}>
                    <DownloadSimple size={15} />
                    Xuất Excel (CSV)
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleLogout}>
                    <SignOut size={15} />
                    Đăng xuất
                  </button>
                </div>
              </div>
              <div className="cat-bars">
                {overview.category_averages.map((cat) => (
                  <div key={cat.slug} className="cat-bar-item">
                    <div className="cat-bar-top">
                      <b>{cat.title}</b>
                      <span>
                        {cat.avg_percent}% ({cat.item_count} mục)
                      </span>
                    </div>
                    <div className="progress-track" style={{ marginTop: 0, height: 6 }}>
                      <div
                        className={`progress-fill ${cat.avg_percent >= 80 ? "ok" : ""}`}
                        style={{ width: `${cat.avg_percent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="admin-card">
              <div className="admin-card-head">
                <h2>Danh sách người dùng ({overview.filtered_total})</h2>
                <div style={{ position: "relative", minWidth: 240, flex: "0 1 320px" }}>
                  <span className="search-bar-icon" style={{ left: 11, top: "50%", transform: "translateY(-50%)" }}>
                    <MagnifyingGlass size={16} aria-hidden="true" />
                  </span>
                  <input
                    type="search"
                    name="admin_search"
                    className="input"
                    style={{ minHeight: 38, paddingLeft: 34, fontSize: 13.5 }}
                    placeholder="Tìm họ tên, email, đơn vị..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>

              {overview.users.length === 0 ? (
                <div className="empty-state">
                  <h3>Chưa có tài khoản phù hợp</h3>
                  <p>Khi người dùng đăng ký và thực hiện checklist, tiến độ sẽ xuất hiện tại đây.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Họ và tên</th>
                        <th>Đơn vị</th>
                        <th className="r">Đã làm</th>
                        <th className="r">Thiết yếu</th>
                        <th className="r">Hoàn thành</th>
                        <th>Hoạt động cuối</th>
                        <th className="r">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.users.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <div style={{ fontWeight: 600, color: "var(--color-ink)" }}>
                              {u.full_name}
                            </div>
                            <div style={{ fontSize: 12.5, color: "var(--color-muted)" }}>
                              {u.email}
                            </div>
                          </td>
                          <td>{u.organization || "—"}</td>
                          <td className="r num">
                            {u.done}/{u.total}
                          </td>
                          <td className="r num">
                            {u.essential_done}/{u.essential_total} ({u.essential_percent}%)
                          </td>
                          <td className="r num" style={{ fontWeight: 700, color: "var(--color-ink-brand)" }}>
                            {u.percent}%
                          </td>
                          <td style={{ fontSize: 13, color: "var(--color-muted)", whiteSpace: "nowrap" }}>
                            {formatVnDateTime(u.last_activity_at)}
                          </td>
                          <td className="r">
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Xóa tài khoản ${u.full_name}`}
                              disabled={deletingId === u.id}
                              onClick={() => handleDeleteUser(u.id, u.full_name)}
                            >
                              <Trash size={15} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {overview.filtered_total > overview.users.length ? (
                <div
                  style={{
                    padding: "12px 20px",
                    borderTop: "1px solid var(--color-line)",
                    background: "var(--color-surface-subtle)",
                    fontSize: 13,
                    color: "var(--color-muted)",
                  }}
                >
                  Đang hiển thị <strong className="num">{overview.users.length}</strong> /{" "}
                  <strong className="num">{overview.filtered_total}</strong> tài khoản gần nhất.
                  Dùng ô tìm kiếm hoặc bấm <strong>Xuất Excel (CSV)</strong> để xem toàn bộ danh
                  sách.
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
};
