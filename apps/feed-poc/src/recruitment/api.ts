export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function apiOrigin(value: string): string {
  const url = new URL(value.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error("API_ORIGIN_INVALID");
  }
  return url.origin;
}

export async function request<T>(
  origin: string,
  path: string,
  token = "",
  method = "GET",
  body?: unknown,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${apiOrigin(origin)}/v1/${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = data as { code?: string; error?: { code?: string } } | null;
      throw new ApiError(
        response.status,
        error?.error?.code ?? error?.code ?? `HTTP_${response.status}`,
      );
    }
    if (data === null) throw new ApiError(response.status, "INVALID_RESPONSE");
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface Me {
  id: string;
  name: string;
  email: string;
  role: "candidate" | "recruiter" | "admin";
  profile?: {
    city?: string;
    title?: string;
    skills?: string[];
    urgentConsent?: boolean;
    companyName?: string;
    sector?: string;
    representativeFunction?: string;
    phone?: string;
    description?: string;
    verificationStatus?: string;
  };
}
export interface Meeting {
  id: string;
  ownerId: string;
  title: string;
  company: string;
  city: string;
  description: string;
  mode: "remote" | "in_person";
  location: string;
  urgent: boolean;
  status: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  capacity: number;
  eligible: boolean;
  skills: string[];
  activeRegistrationId: string | null;
  counts: { confirmed: number; waitlisted: number };
  registrations: {
    id: string;
    candidateId: string;
    candidateName?: string;
    status: string;
    slot: number | null;
    checkedInAt: string | null;
    decision: string | null;
  }[];
}
export interface Notice {
  id: string;
  meetingId: string;
  kind: string;
  read: boolean;
  createdAt: string;
}

export function canRegister(meeting: Meeting, now = Date.now()): boolean {
  return (
    meeting.eligible &&
    ["published", "open"].includes(meeting.status) &&
    Date.parse(meeting.endsAt) > now &&
    meeting.registrations.length === 0
  );
}
