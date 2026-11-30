export type PriorityLevel = "essential" | "optional" | "advanced";
export type ProgressStatus = "done" | "skipped" | "todo";

export interface BrandConfig {
  site_title: string;
  site_subtitle: string;
  site_org_name: string;
  site_logo_url: string;
  site_footer_note: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  organization: string;
  created_at: string;
  last_login_at: string | null;
}

export interface SoftwareLink {
  title: string;
  url: string;
}

export interface ChecklistItem {
  id: string;
  order: number;
  point: string;
  priority: PriorityLevel;
  details: string;
}

export interface ChecklistCategory {
  order: number;
  slug: string;
  title: string;
  description: string;
  intro: string;
  icon: string;
  softwareLinks: SoftwareLink[];
  checklist: ChecklistItem[];
}

export interface CategoryStats {
  total: number;
  done: number;
  skipped: number;
  remaining: number;
  percent: number;
}

export interface UserStats {
  total: number;
  done: number;
  skipped: number;
  remaining: number;
  percent: number;
  essential_total: number;
  essential_done: number;
  essential_skipped: number;
  essential_percent: number;
  by_category: Record<string, CategoryStats>;
}

export interface CatalogSummary {
  total_categories: number;
  total_items: number;
  essential_count: number;
  optional_count: number;
  advanced_count: number;
}

export interface BootstrapResponse {
  brand: BrandConfig;
  csrf_token: string;
  user: UserProfile | null;
  progress: Record<string, "done" | "skipped">;
  stats: UserStats;
  summary: CatalogSummary;
  categories: ChecklistCategory[];
}

export interface AuthResponse {
  user: UserProfile;
  csrf_token: string;
  progress: Record<string, "done" | "skipped">;
  stats: UserStats;
}

export interface AdminUserRow {
  id: string;
  full_name: string;
  email: string;
  organization: string;
  created_at: string;
  last_login_at: string | null;
  last_activity_at: string;
  done: number;
  skipped: number;
  total: number;
  percent: number;
  essential_done: number;
  essential_total: number;
  essential_percent: number;
}

export interface AdminOverviewResponse {
  summary: {
    total_users: number;
    active_users: number;
    avg_percent: number;
    avg_essential_percent: number;
    total_items: number;
    essential_count: number;
  };
  category_averages: Array<{
    slug: string;
    title: string;
    item_count: number;
    avg_percent: number;
  }>;
  users: AdminUserRow[];
  filtered_total: number;
}
