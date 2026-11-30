import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ShieldCheck, UserCircle, X } from "@phosphor-icons/react";
import { fetchBootstrap, resetProgress, saveItemProgress } from "./api";
import { AccountModal } from "./components/AccountModal";
import { AdminPage } from "./components/AdminPage";
import { AuthForm } from "./components/AuthForm";
import { ChecklistWorkspace } from "./components/ChecklistWorkspace";
import type {
  AuthResponse,
  BrandConfig,
  CatalogSummary,
  ChecklistCategory,
  ChecklistItem,
  PriorityLevel,
  ProgressStatus,
  UserProfile,
  UserStats,
} from "./types";
import { getInitials } from "./utils/vietnamese";

const EMPTY_STATS: UserStats = {
  total: 0,
  done: 0,
  skipped: 0,
  remaining: 0,
  percent: 0,
  essential_total: 0,
  essential_done: 0,
  essential_skipped: 0,
  essential_percent: 0,
  by_category: {},
};

export const App: React.FC = () => {
  const [route, setRoute] = useState<string>(() => window.location.pathname);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [brand, setBrand] = useState<BrandConfig | null>(null);
  const [summary, setSummary] = useState<CatalogSummary | null>(null);
  const [categories, setCategories] = useState<ChecklistCategory[]>([]);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [progress, setProgress] = useState<Record<string, "done" | "skipped">>({});
  const [stats, setStats] = useState<UserStats>(EMPTY_STATS);

  // Workspace UI filters
  const [activeSlug, setActiveSlug] = useState<string>("overview");
  const [priorityFilter, setPriorityFilter] = useState<"all" | PriorityLevel>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "todo" | "done" | "skipped">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Modals & Toasts
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: "login" | "register";
    pendingItem: { item_id: string; status: ProgressStatus; title?: string } | null;
  }>({ open: false, mode: "register", pendingItem: null });
  const [accountOpen, setAccountOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toggleSeqRef = useRef<number>(0);
  const itemSeqRef = useRef<Record<string, number>>({});

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, "", path);
    setRoute(path);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const loadApp = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await fetchBootstrap();
      setBrand(data.brand);
      setSummary(data.summary);
      setCategories(data.categories);
      setUser(data.user);
      setProgress(data.progress);
      setStats(data.stats);
      document.title = data.brand.site_title;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Không thể tải dữ liệu ứng dụng.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApp();
  }, [loadApp]);

  function handleAuthSuccess(res: AuthResponse, mode: "login" | "register") {
    setUser(res.user);
    setProgress(res.progress);
    setStats(res.stats);
    setAuthModal({ open: false, mode: "login", pendingItem: null });
    showToast(
      mode === "register"
        ? `Chào mừng ${res.user.full_name}! Tài khoản đã sẵn sàng lưu tiến độ.`
        : `Đăng nhập thành công. Xin chào ${res.user.full_name}!`
    );
  }

  async function handleToggleItem(item: ChecklistItem, nextStatus: ProgressStatus) {
    if (!user) {
      setAuthModal({
        open: true,
        mode: "register",
        pendingItem: { item_id: item.id, status: nextStatus, title: item.point },
      });
      return;
    }

    const reqSeq = ++toggleSeqRef.current;
    itemSeqRef.current[item.id] = reqSeq;
    const prevStatus: "done" | "skipped" | undefined = progress[item.id];

    setProgress((curr) => {
      const next = { ...curr };
      if (nextStatus === "todo") {
        delete next[item.id];
      } else {
        next[item.id] = nextStatus;
      }
      return next;
    });

    try {
      const res = await saveItemProgress(item.id, nextStatus);
      // Only overwrite full map/stats when this is still the latest in-flight toggle;
      // otherwise avoid clobbering newer concurrent toggles on other items.
      if (toggleSeqRef.current === reqSeq) {
        setProgress(res.progress);
        setStats(res.stats);
      } else {
        setStats(res.stats);
      }
    } catch (err) {
      if (itemSeqRef.current[item.id] === reqSeq) {
        setProgress((curr) => {
          const reverted = { ...curr };
          if (!prevStatus) {
            delete reverted[item.id];
          } else {
            reverted[item.id] = prevStatus;
          }
          return reverted;
        });
      }
      showToast(err instanceof Error ? err.message : "Không thể lưu thay đổi.", true);
    }
  }

  async function handleResetCategory(slug: string, title: string) {
    try {
      const res = await resetProgress(slug);
      setProgress(res.progress);
      setStats(res.stats);
      showToast(`Đã đặt lại tiến độ nhóm “${title}”.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Không thể đặt lại nhóm.", true);
    }
  }

  function handleJumpToEssentialTodo() {
    setPriorityFilter("essential");
    setStatusFilter("todo");
    setSearchQuery("");
    setActiveSlug("all");
    const el = document.getElementById("checklist-workspace");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const isAdminRoute = route.startsWith("/admin");

  return (
    <>
      <header className="pub-header">
        <div className="pub-header-in">
          <a
            href="/"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
              setActiveSlug("overview");
              setSearchQuery("");
            }}
          >
            {brand?.site_logo_url ? (
              <img className="brand-logo-img" src={brand.site_logo_url} alt={brand.site_org_name} />
            ) : (
              <span className="brand-mark" aria-hidden="true">
                <ShieldCheck size={20} weight="fill" />
              </span>
            )}
            <i className="brand-sep" aria-hidden="true" />
            <span className="brand-text">
              <span className="brand-name">{brand?.site_org_name || "An toàn Số Cá nhân"}</span>
              <span className="brand-sub">Danh mục tự kiểm tra an toàn thông tin</span>
            </span>
          </a>

          <div className="header-actions">
            {isAdminRoute ? (
              <button type="button" className="btn btn-sm" onClick={() => navigate("/")}>
                Về trang Checklist
              </button>
            ) : user ? (
              <button
                type="button"
                className="user-chip"
                onClick={() => setAccountOpen(true)}
                aria-label="Mở cài đặt tài khoản"
              >
                <span className="user-avatar" aria-hidden="true">
                  {getInitials(user.full_name)}
                </span>
                <span className="user-chip-name">{user.full_name}</span>
                <span className="user-chip-pct">{stats.percent}%</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-header-login"
                  onClick={() =>
                    setAuthModal({ open: true, mode: "login", pendingItem: null })
                  }
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    setAuthModal({ open: true, mode: "register", pendingItem: null })
                  }
                >
                  Tạo tài khoản
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {isAdminRoute ? (
        <AdminPage
          brand={brand}
          onNavigateHome={() => navigate("/")}
          onToast={showToast}
        />
      ) : loading ? (
        <div className="home">
          <div className="spinner" aria-label="Đang tải danh mục checklist" />
        </div>
      ) : loadError ? (
        <div className="home">
          <div className="empty-state">
            <h3>Không thể tải danh mục checklist</h3>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadApp()}>
              Tải lại
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Hero — Split 1.15fr / 0.85fr matching quiz.cyaz.vn */}
          <section className="hero">
            <div className="hero-in">
              <div className="hero-copy">
                <div className="hero-eyebrow">Tự kiểm tra an toàn số</div>
                <h1>{brand?.site_title || "Cẩm nang & Checklist An toàn Số Cá nhân"}</h1>
                <p>
                  {brand?.site_subtitle ||
                    "Từng bước rà soát mật khẩu, thiết bị, tài khoản và dữ liệu cá nhân — lưu tiến độ riêng theo tài khoản của bạn."}
                </p>
              </div>

              <div className="entry-card">
                {user ? (
                  <>
                    <div className="entry-k">Tiến độ của bạn</div>
                    <h2>Xin chào, {user.full_name}</h2>
                    <p className="entry-sub">
                      {user.organization
                        ? `${user.organization} · ${user.email}`
                        : user.email}
                    </p>

                    <div className="score-row">
                      <div className="score-big">
                        {stats.percent}
                        <span>%</span>
                      </div>
                      <span className={`score-badge ${stats.percent >= 80 ? "strong" : ""}`}>
                        {stats.percent >= 80
                          ? "Mức bảo vệ tốt"
                          : stats.done > 0
                          ? "Đang cải thiện"
                          : "Sẵn sàng bắt đầu"}
                      </span>
                    </div>

                    <div className="progress-track">
                      <div
                        className={`progress-fill ${stats.percent >= 80 ? "ok" : ""}`}
                        style={{ width: `${stats.percent}%` }}
                      />
                    </div>

                    <div className="mini-facts">
                      <div>
                        <span>Đã hoàn thành</span>
                        <b>{stats.done}</b>
                      </div>
                      <div>
                        <span>Bỏ qua</span>
                        <b>{stats.skipped}</b>
                      </div>
                      <div>
                        <span>Còn lại</span>
                        <b>{stats.remaining}</b>
                      </div>
                    </div>

                    <div className="essential-strip">
                      <div className="essential-strip-copy">
                        <b className="num">
                          Mục Thiết yếu: {stats.essential_done}/{stats.essential_total} (
                          {stats.essential_percent}%)
                        </b>
                        <span>Ưu tiên hoàn thành nhóm này trước để giảm rủi ro lớn nhất.</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleJumpToEssentialTodo}
                      >
                        Làm tiếp
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="entry-k">Lưu tiến độ cá nhân</div>
                    <h2>Đăng ký miễn phí</h2>
                    <p className="entry-sub">
                      Tạo tài khoản nhanh để lưu các mục đã thực hiện và tiếp tục trên mọi thiết bị.
                    </p>
                    <AuthForm
                      initialMode="register"
                      onSuccess={handleAuthSuccess}
                      compactFooter={
                        <>
                          <div className="entry-or">
                            <span>hoặc</span>
                          </div>
                          <p className="entry-foot-note">
                            Bạn có thể{" "}
                            <a href="#checklist-workspace">xem toàn bộ danh mục bên dưới</a> trước
                            khi tạo tài khoản.
                          </p>
                        </>
                      }
                    />
                  </>
                )}
              </div>

              <div className="hero-points">
                <div>
                  <b className="num">
                    {summary?.total_categories ?? 11} nhóm · {summary?.total_items ?? 244} mục
                  </b>
                  <span>
                    Chọn lọc sát thực tế từ mật khẩu, duyệt web, email, di động tới tài chính
                  </span>
                </div>
                <div>
                  <b className="num">{summary?.essential_count ?? 87} mục Thiết yếu</b>
                  <span>
                    Phân 3 cấp độ rõ ràng giúp bạn biết việc nào nên làm ngay hôm nay
                  </span>
                </div>
                <div>
                  <b>Thân thiện, dễ áp dụng</b>
                  <span>
                    Diễn giải tiếng Việt dễ hiểu, kèm tùy chọn bỏ qua mục không phù hợp với bạn
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Main Checklist Workspace */}
          <main className="home">
            <ChecklistWorkspace
              categories={categories}
              progress={progress}
              stats={stats}
              user={user}
              activeSlug={activeSlug}
              priorityFilter={priorityFilter}
              statusFilter={statusFilter}
              searchQuery={searchQuery}
              onSelectCategory={setActiveSlug}
              onPriorityFilterChange={setPriorityFilter}
              onStatusFilterChange={setStatusFilter}
              onSearchQueryChange={setSearchQuery}
              onToggleItem={handleToggleItem}
              onResetCategory={handleResetCategory}
            />

            {/* Brand-Blue Guidance Block (.notes DNA quiz.cyaz.vn) */}
            <section className="notes-sec" aria-label="Gợi ý sử dụng danh mục hiệu quả">
              <div className="notes">
                <div className="notes-h">
                  <div className="notes-k">Gợi ý thực hành</div>
                  <h2>Cách dùng checklist hiệu quả</h2>
                  <p>
                    An toàn thông tin không cần phải phức tạp hay làm xong trong một buổi. Chỉ cần
                    từng thay đổi nhỏ nhưng bền vững.
                  </p>
                </div>
                <ul className="notes-list">
                  <li>
                    <b>1. Bắt đầu từ nhóm Thiết yếu</b>
                    <span>
                      Hoàn thành các mục Thiết yếu trước (mật khẩu mạnh, xác thực 2 lớp, cập nhật
                      thiết bị) đã giúp chặn phần lớn rủi ro phổ biến.
                    </span>
                  </li>
                  <li>
                    <b>2. Làm từng nhóm mỗi tuần</b>
                    <span>
                      Mỗi tuần dành 15 phút rà soát 1 nhóm — tiến độ được lưu tự động trên tài khoản
                      của bạn.
                    </span>
                  </li>
                  <li>
                    <b>3. Mạnh dạn bấm “Bỏ qua”</b>
                    <span>
                      Nếu một mục không áp dụng với bạn (ví dụ hướng dẫn cho hệ điều hành bạn không
                      dùng), hãy bấm Bỏ qua để tỷ lệ phản ánh đúng thực tế.
                    </span>
                  </li>
                  <li>
                    <b>4. Rà soát lại định kỳ</b>
                    <span>
                      Mỗi 6 tháng quay lại kiểm tra tài khoản ngân hàng, thiết bị đã đăng nhập và
                      bản sao lưu dữ liệu quan trọng.
                    </span>
                  </li>
                </ul>
              </div>
            </section>
          </main>
        </>
      )}

      {/* Minimal Single-Row Footer (Ft1 DNA quiz.cyaz.vn) */}
      <footer className="site-foot">
        <div className="site-foot-in">
          <p className="site-foot-copy">
            {brand?.site_footer_note ||
              "Nội dung Việt hoá & chọn lọc từ dự án mã nguồn mở Personal Security Checklist (MIT License)."}
          </p>
          <div className="site-foot-links">
            {!user && !isAdminRoute ? (
              <button
                type="button"
                className="link-btn mute"
                onClick={() => setAuthModal({ open: true, mode: "login", pendingItem: null })}
              >
                <UserCircle size={15} />
                Đăng nhập tài khoản
              </button>
            ) : null}
            <a
              href="/admin"
              className="link-btn mute"
              onClick={(e) => {
                e.preventDefault();
                navigate("/admin");
              }}
            >
              Quản trị
            </a>
          </div>
        </div>
      </footer>

      {/* Auth Modal (Triggered when guest tries to tick an item or clicks header button) */}
      {authModal.open ? (
        <div className="modal-root" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
          <div
            className="modal-backdrop"
            onClick={() => setAuthModal({ open: false, mode: "login", pendingItem: null })}
          />
          <div className="modal">
            <div className="modal-head">
              <h3 id="auth-modal-title">
                {authModal.pendingItem
                  ? "Đăng nhập để lưu tiến độ"
                  : authModal.mode === "register"
                  ? "Tạo tài khoản mới"
                  : "Đăng nhập tài khoản"}
              </h3>
              <button
                type="button"
                className="icon-btn"
                aria-label="Đóng hộp thoại"
                onClick={() => setAuthModal({ open: false, mode: "login", pendingItem: null })}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <AuthForm
                initialMode={authModal.mode}
                pendingItem={authModal.pendingItem}
                onSuccess={handleAuthSuccess}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Account Settings Modal */}
      {accountOpen && user ? (
        <AccountModal
          user={user}
          progress={progress}
          stats={stats}
          onClose={() => setAccountOpen(false)}
          onUserUpdated={(updated) => setUser(updated)}
          onProgressReset={(nextProg, nextStats) => {
            setProgress(nextProg);
            setStats(nextStats);
          }}
          onLoggedOut={() => {
            setUser(null);
            setProgress({});
            void loadApp();
            showToast("Bạn đã đăng xuất.");
          }}
          onToast={showToast}
        />
      ) : null}

      {/* Toast Notification */}
      {toast ? (
        <div className="toast-wrap" role="status" aria-live="polite">
          <div className={`toast ${toast.isError ? "err" : ""}`}>{toast.text}</div>
        </div>
      ) : null}
    </>
  );
};
