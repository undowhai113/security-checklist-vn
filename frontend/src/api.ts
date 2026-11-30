import type {
  AdminOverviewResponse,
  AuthResponse,
  BootstrapResponse,
  ProgressStatus,
  UserProfile,
  UserStats,
} from "./types";

let csrfToken = "";

export function setCsrfToken(token: string) {
  csrfToken = token;
}

function getCookie(name: string): string {
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return "";
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { adminToken?: string } = {}
): Promise<T> {
  const { adminToken, headers: customHeaders, ...rest } = options;
  const method = (rest.method || "GET").toUpperCase();
  const headers = new Headers(customHeaders);

  if (rest.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (adminToken) {
    headers.set("Authorization", `Bearer ${adminToken}`);
  } else if (method !== "GET" && method !== "HEAD") {
    const token = getCookie("psc_csrf") || csrfToken;
    if (token) {
      headers.set("X-CSRF-Token", token);
    }
  }

  const res = await fetch(path, {
    credentials: "same-origin",
    ...rest,
    headers,
  });

  if (!res.ok) {
    let message = "Không thể kết nối máy chủ. Vui lòng thử lại.";
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        message = String(data.detail[0].msg);
      }
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export async function fetchBootstrap(): Promise<BootstrapResponse> {
  const data = await apiRequest<BootstrapResponse>("/api/bootstrap");
  setCsrfToken(data.csrf_token);
  return data;
}

export async function registerUser(payload: {
  full_name: string;
  email: string;
  password: string;
  organization: string;
  pending_item?: { item_id: string; status: ProgressStatus } | null;
}): Promise<AuthResponse> {
  const data = await apiRequest<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setCsrfToken(data.csrf_token);
  return data;
}

export async function loginUser(payload: {
  email: string;
  password: string;
  pending_item?: { item_id: string; status: ProgressStatus } | null;
}): Promise<AuthResponse> {
  const data = await apiRequest<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setCsrfToken(data.csrf_token);
  return data;
}

export async function logoutUser(): Promise<void> {
  const data = await apiRequest<{ ok: boolean; csrf_token: string }>("/api/auth/logout", {
    method: "POST",
  });
  setCsrfToken(data.csrf_token);
}

export async function updateProfile(payload: {
  full_name: string;
  organization: string;
}): Promise<{ user: UserProfile }> {
  return apiRequest<{ user: UserProfile }>("/api/auth/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function changePassword(payload: {
  current_password: string;
  new_password: string;
}): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>("/api/auth/password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function saveItemProgress(
  item_id: string,
  status: ProgressStatus
): Promise<{
  item_id: string;
  status: ProgressStatus;
  progress: Record<string, "done" | "skipped">;
  stats: UserStats;
}> {
  return apiRequest("/api/progress/item", {
    method: "PUT",
    body: JSON.stringify({ item_id, status }),
  });
}

export async function resetProgress(category_slug?: string): Promise<{
  progress: Record<string, "done" | "skipped">;
  stats: UserStats;
}> {
  return apiRequest("/api/progress/reset", {
    method: "POST",
    body: JSON.stringify({ category_slug: category_slug ?? null }),
  });
}

export async function adminLogin(password: string): Promise<{ token: string; expires_in: number }> {
  return apiRequest("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

export async function fetchAdminOverview(
  adminToken: string,
  search: string
): Promise<AdminOverviewResponse> {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  const qs = params.toString() ? `?${params.toString()}` : "";
  return apiRequest<AdminOverviewResponse>(`/api/admin/overview${qs}`, {
    adminToken,
  });
}

export async function deleteAdminUser(adminToken: string, userId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    adminToken,
  });
}

export async function downloadAdminCsv(adminToken: string, search: string): Promise<void> {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`/api/admin/export.csv${qs}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (!res.ok) {
    throw new Error("Không thể tải tệp CSV.");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "tien-do-checklist-attt.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
