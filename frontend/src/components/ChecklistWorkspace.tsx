import React, { useMemo, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  CaretDown,
  CaretUp,
  Check,
  MagnifyingGlass,
  Minus,
  SquaresFour,
  X,
} from "@phosphor-icons/react";
import type {
  ChecklistCategory,
  ChecklistItem,
  PriorityLevel,
  ProgressStatus,
  UserProfile,
  UserStats,
} from "../types";
import { normalizeSearchText, PRIORITY_LABELS } from "../utils/vietnamese";
import { CategoryIcon } from "./CategoryIcon";
import { SafeMarkdownText } from "./SafeMarkdownText";

interface Props {
  categories: ChecklistCategory[];
  progress: Record<string, "done" | "skipped">;
  stats: UserStats;
  user: UserProfile | null;
  activeSlug: string;
  priorityFilter: "all" | PriorityLevel;
  statusFilter: "all" | "todo" | "done" | "skipped";
  searchQuery: string;
  onSelectCategory: (slug: string) => void;
  onPriorityFilterChange: (val: "all" | PriorityLevel) => void;
  onStatusFilterChange: (val: "all" | "todo" | "done" | "skipped") => void;
  onSearchQueryChange: (val: string) => void;
  onToggleItem: (item: ChecklistItem, nextStatus: ProgressStatus) => void;
  onResetCategory: (slug: string, title: string) => void;
}

interface FlatItem {
  item: ChecklistItem;
  categorySlug: string;
  categoryTitle: string;
}

export const ChecklistWorkspace: React.FC<Props> = ({
  categories,
  progress,
  stats,
  user,
  activeSlug,
  priorityFilter,
  statusFilter,
  searchQuery,
  onSelectCategory,
  onPriorityFilterChange,
  onStatusFilterChange,
  onSearchQueryChange,
  onToggleItem,
  onResetCategory,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState(false);
  const [confirmCatReset, setConfirmCatReset] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const activeCategory = useMemo(
    () => categories.find((c) => c.slug === activeSlug) ?? null,
    [categories, activeSlug]
  );

  const normalizedQuery = useMemo(() => normalizeSearchText(searchQuery), [searchQuery]);
  const isAllMode = activeSlug === "all";
  const isOverviewMode = activeSlug === "overview" && !normalizedQuery;

  const sourceItems = useMemo<FlatItem[]>(() => {
    if (activeCategory) {
      return activeCategory.checklist.map((item) => ({
        item,
        categorySlug: activeCategory.slug,
        categoryTitle: activeCategory.title,
      }));
    }
    const list: FlatItem[] = [];
    for (const cat of categories) {
      for (const item of cat.checklist) {
        list.push({ item, categorySlug: cat.slug, categoryTitle: cat.title });
      }
    }
    return list;
  }, [activeCategory, categories]);

  const priorityCounts = useMemo(() => {
    const counts = { all: 0, essential: 0, optional: 0, advanced: 0 };
    for (const entry of sourceItems) {
      if (normalizedQuery) {
        const hay = normalizeSearchText(
          `${entry.item.point} ${entry.item.details} ${entry.categoryTitle}`
        );
        if (!hay.includes(normalizedQuery)) continue;
      }
      counts.all += 1;
      counts[entry.item.priority] += 1;
    }
    return counts;
  }, [sourceItems, normalizedQuery]);

  const filteredItems = useMemo(() => {
    return sourceItems.filter(({ item, categoryTitle }) => {
      if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
      const st = progress[item.id] ?? "todo";
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (normalizedQuery) {
        const hay = normalizeSearchText(`${item.point} ${item.details} ${categoryTitle}`);
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [sourceItems, priorityFilter, statusFilter, progress, normalizedQuery]);

  function selectAndScroll(slug: string) {
    setConfirmCatReset(null);
    onSelectCategory(slug);
    if (topRef.current) {
      const rect = topRef.current.getBoundingClientRect();
      if (rect.top < 0 || rect.top > 320) {
        topRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !(prev[id] ?? expandAll),
    }));
  }

  function handleToggleExpandAll() {
    const next = !expandAll;
    setExpandAll(next);
    setExpandedIds({});
  }

  const activeCatStats = activeCategory ? stats.by_category[activeCategory.slug] : null;
  const activeCatIndex = activeCategory
    ? categories.findIndex((c) => c.slug === activeCategory.slug)
    : -1;
  const nextCategory =
    activeCatIndex >= 0 && activeCatIndex + 1 < categories.length
      ? categories[activeCatIndex + 1]
      : null;

  return (
    <div id="checklist-workspace" ref={topRef} className="workspace-grid">
      {/* Desktop Sticky Category Rail */}
      <aside className="cat-sidebar" aria-label="Danh mục 11 nhóm bảo mật">
        <div className="sidebar-title">Danh mục kiểm tra</div>
        <ul className="cat-nav-list">
          <li>
            <button
              type="button"
              className={`cat-nav-btn ${activeSlug === "overview" ? "active" : ""}`}
              onClick={() => selectAndScroll("overview")}
            >
              <span className="cat-nav-icon">
                <SquaresFour size={18} weight="duotone" aria-hidden="true" />
              </span>
              <span className="cat-nav-label">Tổng quan 11 nhóm</span>
              <span className="cat-nav-count">
                {stats.done}/{stats.total}
              </span>
            </button>
          </li>

          {categories.map((cat) => {
            const cStat = stats.by_category[cat.slug] ?? {
              done: 0,
              total: cat.checklist.length,
              percent: 0,
            };
            const isAllDone = cStat.percent === 100 && cStat.done > 0;
            return (
              <li key={cat.slug}>
                <button
                  type="button"
                  className={`cat-nav-btn ${activeSlug === cat.slug ? "active" : ""} ${
                    isAllDone ? "done-all" : ""
                  }`}
                  onClick={() => selectAndScroll(cat.slug)}
                >
                  <span className="cat-nav-icon">
                    <CategoryIcon slug={cat.slug} size={17} />
                  </span>
                  <span className="cat-nav-label">{cat.title}</span>
                  <span className="cat-nav-count">
                    {cStat.done}/{cStat.total}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Main Content Area */}
      <div style={{ minWidth: 0 }}>
        {/* Mobile Horizontal Category Strip */}
        <nav className="mobile-cat-bar" aria-label="Chọn nhóm checklist">
          <button
            type="button"
            className={`pill-btn ${activeSlug === "overview" ? "active" : ""}`}
            onClick={() => onSelectCategory("overview")}
          >
            <SquaresFour size={15} weight="duotone" aria-hidden="true" />
            Tổng quan
          </button>
          <button
            type="button"
            className={`pill-btn ${activeSlug === "all" ? "active" : ""}`}
            onClick={() => onSelectCategory("all")}
          >
            Tất cả ({stats.total})
          </button>
          {categories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              className={`pill-btn ${activeSlug === cat.slug ? "active" : ""}`}
              onClick={() => onSelectCategory(cat.slug)}
            >
              {cat.title}
            </button>
          ))}
        </nav>

        {/* Global / Scoped Search Bar */}
        <div className="search-bar">
          <span className="search-bar-icon">
            <MagnifyingGlass size={19} aria-hidden="true" />
          </span>
          <input
            type="search"
            name="checklist_search"
            className="search-input"
            aria-label="Tìm kiếm mục checklist"
            placeholder={
              activeCategory
                ? `Tìm trong nhóm “${activeCategory.title}”...`
                : "Tìm nhanh trong 244 mục (VD: mật khẩu, 2FA, Wi-Fi, ngân hàng, lừa đảo...)"
            }
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
          />
          {searchQuery ? (
            <button
              type="button"
              className="search-clear"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => onSearchQueryChange("")}
            >
              <X size={16} />
            </button>
          ) : null}
        </div>

        {/* View 1: Overview 11 Category Cards */}
        {isOverviewMode ? (
          <section aria-label="Tổng quan các nhóm an toàn số">
            <div className="sec-head">
              <div className="sec-head-top">
                <h2>Chọn một nhóm để bắt đầu rà soát</h2>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    onPriorityFilterChange("essential");
                    onStatusFilterChange("todo");
                    selectAndScroll("all");
                  }}
                >
                  Xem nhanh {stats.essential_total} mục Thiết yếu
                  <ArrowRight size={15} />
                </button>
              </div>
              <p>
                Bạn không cần làm hết trong một ngày. Hãy chọn nhóm gần gũi nhất trước (như{" "}
                <strong>Xác thực &amp; Mật khẩu</strong> hoặc <strong>Thiết bị di động</strong>) và
                lưu dần theo tài khoản.
              </p>
            </div>

            <div className="qcards">
              {categories.map((cat) => {
                const cStat = stats.by_category[cat.slug] ?? {
                  total: cat.checklist.length,
                  done: 0,
                  skipped: 0,
                  remaining: cat.checklist.length,
                  percent: 0,
                };
                const dotClass =
                  cStat.percent === 100 && cStat.done > 0
                    ? "ok"
                    : cStat.done > 0
                    ? "live"
                    : "";
                const dotLabel =
                  cStat.percent === 100 && cStat.done > 0
                    ? "Hoàn thành"
                    : cStat.done > 0
                    ? `${cStat.percent}%`
                    : "Chưa bắt đầu";
                const essCount = cat.checklist.filter((i) => i.priority === "essential").length;

                return (
                  <button
                    key={cat.slug}
                    type="button"
                    className="qcard"
                    onClick={() => selectAndScroll(cat.slug)}
                  >
                    <div className="qc-body">
                      <div className="qc-top">
                        <span className="qc-idx">
                          <CategoryIcon slug={cat.slug} size={15} />
                          Nhóm {String(cat.order).padStart(2, "0")}
                        </span>
                        <span className={`status-dot ${dotClass}`}>{dotLabel}</span>
                      </div>

                      <h3>{cat.title}</h3>
                      <p className="qc-desc">{cat.description}</p>

                      <div className={`qc-bar ${cStat.percent === 100 && cStat.done > 0 ? "done" : ""}`}>
                        <i style={{ width: `${cStat.percent}%` }} />
                      </div>
                    </div>

                    <div className="qc-foot">
                      <span className="qc-meta">
                        <b>
                          {cStat.done}/{cStat.total}
                        </b>{" "}
                        mục · {essCount} thiết yếu
                      </span>
                      <span className="qc-go">
                        Mở nhóm <ArrowRight size={14} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          /* View 2: Category Detail or All-Items / Search List */
          <section className="detail-card" aria-label="Danh sách mục kiểm tra">
            <div className="detail-head">
              <div style={{ marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    onSearchQueryChange("");
                    onPriorityFilterChange("all");
                    onStatusFilterChange("all");
                    selectAndScroll("overview");
                  }}
                >
                  <ArrowLeft size={15} />
                  Tổng quan 11 nhóm
                </button>

                {activeCategory && user && activeCatStats && (activeCatStats.done > 0 || activeCatStats.skipped > 0) ? (
                  confirmCatReset === activeCategory.slug ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 12.5, color: "var(--color-bad)", fontWeight: 600 }}>
                        Xóa dấu tích nhóm này?
                      </span>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          onResetCategory(activeCategory.slug, activeCategory.title);
                          setConfirmCatReset(null);
                        }}
                      >
                        Đồng ý
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setConfirmCatReset(null)}
                      >
                        Hủy
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="link-btn mute"
                      onClick={() => setConfirmCatReset(activeCategory.slug)}
                    >
                      <ArrowCounterClockwise size={14} />
                      Đặt lại nhóm
                    </button>
                  )
                ) : null}
              </div>

              {activeCategory ? (
                <>
                  <div className="detail-head-row">
                    <div className="detail-title-wrap">
                      <div className="detail-icon-box">
                        <CategoryIcon slug={activeCategory.slug} size={22} />
                      </div>
                      <div>
                        <h2>{activeCategory.title}</h2>
                        <div style={{ fontSize: 13.5, color: "var(--color-muted)" }}>
                          {activeCategory.description}
                        </div>
                      </div>
                    </div>
                    {activeCatStats ? (
                      <div className="detail-stat">
                        <div className="detail-stat-pct">{activeCatStats.percent}%</div>
                        <div className="detail-stat-meta">
                          {activeCatStats.done}/{activeCatStats.total} đã làm
                          {activeCatStats.skipped > 0 ? ` · ${activeCatStats.skipped} bỏ qua` : ""}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {activeCatStats ? (
                    <div className="progress-track" style={{ marginTop: 14 }}>
                      <div
                        className={`progress-fill ${activeCatStats.percent === 100 && activeCatStats.done > 0 ? "ok" : ""}`}
                        style={{ width: `${activeCatStats.percent}%` }}
                      />
                    </div>
                  ) : null}

                  {activeCategory.intro ? (
                    <div className="detail-intro">
                      <SafeMarkdownText text={activeCategory.intro} />
                    </div>
                  ) : null}

                  {activeCategory.softwareLinks.length > 0 ? (
                    <details className="detail-tools">
                      <summary>
                        Công cụ &amp; tài nguyên gợi ý ({activeCategory.softwareLinks.length})
                      </summary>
                      <div className="tool-links">
                        {activeCategory.softwareLinks.map((lnk) => (
                          <a
                            key={lnk.url + lnk.title}
                            className="tool-chip"
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {lnk.title}
                            <ArrowSquareOut size={13} aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </>
              ) : (
                <div className="detail-head-row">
                  <div>
                    <h2>
                      {normalizedQuery
                        ? `Kết quả tìm kiếm cho “${searchQuery.trim()}”`
                        : "Toàn bộ danh mục kiểm tra"}
                    </h2>
                    <div style={{ fontSize: 13.5, color: "var(--color-muted)" }}>
                      Đang hiển thị <strong className="num">{filteredItems.length}</strong> mục phù
                      hợp trên cả 11 nhóm bảo mật.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Filter Toolbar */}
            <div className="toolbar">
              <div className="toolbar-top">
                <div className="status-pills" role="group" aria-label="Lọc theo trạng thái">
                  {(
                    [
                      ["all", "Tất cả"],
                      ["todo", "Chưa làm"],
                      ["done", "Đã làm"],
                      ["skipped", "Bỏ qua"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`pill-btn ${statusFilter === key ? "active" : ""}`}
                      onClick={() => onStatusFilterChange(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="link-btn mute"
                  onClick={handleToggleExpandAll}
                >
                  {expandAll ? "Thu gọn hướng dẫn" : "Mở hết hướng dẫn"}
                </button>
              </div>

              <div className="filter-tabs" role="tablist" aria-label="Lọc theo mức độ ưu tiên">
                {(
                  [
                    ["all", "Tất cả mức độ", priorityCounts.all],
                    ["essential", "Thiết yếu", priorityCounts.essential],
                    ["optional", "Khuyến nghị", priorityCounts.optional],
                    ["advanced", "Nâng cao", priorityCounts.advanced],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={priorityFilter === key}
                    className={`filter-tab ${priorityFilter === key ? "active" : ""}`}
                    onClick={() => onPriorityFilterChange(key)}
                  >
                    {label}
                    <span className="tab-count">{count}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Checklist Items */}
            {filteredItems.length === 0 ? (
              <div className="empty-state">
                <h3>Không có mục nào khớp bộ lọc hiện tại</h3>
                <p>Thử xóa từ khóa tìm kiếm hoặc chuyển sang chế độ xem “Tất cả”.</p>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    onSearchQueryChange("");
                    onPriorityFilterChange("all");
                    onStatusFilterChange("all");
                  }}
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            ) : (
              <ul className="item-list">
                {filteredItems.map(({ item, categoryTitle }) => {
                  const currentStatus = progress[item.id] ?? "todo";
                  const isDone = currentStatus === "done";
                  const isSkipped = currentStatus === "skipped";
                  const isExpanded = expandedIds[item.id] ?? expandAll;

                  return (
                    <li
                      key={item.id}
                      className={`item-row ${isDone ? "is-done" : ""} ${
                        isSkipped ? "is-skipped" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="check-btn"
                        aria-label={
                          isDone
                            ? `Bỏ đánh dấu hoàn thành: ${item.point}`
                            : `Đánh dấu đã hoàn thành: ${item.point}`
                        }
                        aria-pressed={isDone}
                        onClick={() => onToggleItem(item, isDone ? "todo" : "done")}
                      >
                        <span className="check-box">
                          {isDone ? (
                            <Check size={15} weight="bold" aria-hidden="true" />
                          ) : isSkipped ? (
                            <Minus size={14} weight="bold" aria-hidden="true" />
                          ) : null}
                        </span>
                      </button>

                      <div className="item-content">
                        <div className="item-top">
                          <div
                            className="item-title-block"
                            onClick={() => toggleExpanded(item.id)}
                            style={{ cursor: "pointer" }}
                          >
                            <div className="item-badges">
                              <span className={`prio-tag ${item.priority}`}>
                                {PRIORITY_LABELS[item.priority]}
                              </span>
                              {isAllMode || normalizedQuery ? (
                                <span className="cat-origin-tag">{categoryTitle}</span>
                              ) : null}
                              {isSkipped ? (
                                <span className="cat-origin-tag">Không áp dụng</span>
                              ) : null}
                            </div>
                            <h3 className="item-title">{item.point}</h3>
                          </div>

                          <div className="item-actions">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => toggleExpanded(item.id)}
                              aria-expanded={isExpanded}
                            >
                              {isExpanded ? "Ẩn" : "Chi tiết"}
                              {isExpanded ? <CaretUp size={14} /> : <CaretDown size={14} />}
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm ${isSkipped ? "btn-soft" : "btn-ghost"}`}
                              title="Đánh dấu mục này không áp dụng với thiết bị/nhu cầu của bạn"
                              onClick={() => onToggleItem(item, isSkipped ? "todo" : "skipped")}
                            >
                              {isSkipped ? "Khôi phục" : "Bỏ qua"}
                            </button>
                          </div>
                        </div>

                        {isExpanded && item.details ? (
                          <div className="item-details">
                            <SafeMarkdownText text={item.details} />
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Next Category Footer Bar */}
            {activeCategory && nextCategory ? (
              <div
                style={{
                  padding: "14px 20px",
                  borderTop: "1px solid var(--color-line)",
                  background: "var(--color-surface-subtle)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: 13.5, color: "var(--color-muted)" }}>
                  Nhóm tiếp theo:{" "}
                  <strong style={{ color: "var(--color-ink)" }}>{nextCategory.title}</strong>
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => selectAndScroll(nextCategory.slug)}
                >
                  Chuyển nhóm tiếp theo
                  <ArrowRight size={15} />
                </button>
              </div>
            ) : null}
          </section>
        )}
      </div>
    </div>
  );
};
