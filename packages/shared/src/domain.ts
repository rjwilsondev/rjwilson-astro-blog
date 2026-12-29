export type CommentStatus = "pending" | "approved" | "hidden" | "spam";

export type ContactStatus = "new" | "read" | "archived" | "spam";

export type EmailStatus = "pending" | "sent" | "failed";

export type ReactionKind = "like" | "love" | "celebrate" | "insight";

export type ReactionTargetType = "post" | "comment";

export interface PageQuery {
  limit: number;
  cursor?: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Comment fields that are safe to return to readers. Email stays off this type. */
export interface Comment {
  id: string;
  postSlug: string;
  parentId: string | null;
  authorName: string;
  bodyMd: string;
  bodyHtml: string;
  status: CommentStatus;
  createdAt: string;
  updatedAt: string | null;
}

export interface AdminComment extends Comment {
  authorEmail: string | null;
  authorHash: string | null;
  flags: string | null;
}

export interface NewComment {
  postSlug: string;
  parentId?: string | null;
  authorName: string;
  authorEmail?: string | null;
  authorHash?: string | null;
  bodyMd: string;
  bodyHtml: string;
  status?: CommentStatus;
  flags?: string | null;
}

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  status: ContactStatus;
  emailStatus: EmailStatus;
  emailError: string | null;
  visitorHash: string | null;
  createdAt: string;
}

export interface NewContactSubmission {
  name: string;
  email: string;
  subject?: string | null;
  message: string;
  visitorHash?: string | null;
}

export interface ReactionCount {
  kind: ReactionKind;
  count: number;
}

export interface ReactionToggleResult {
  active: boolean;
  counts: ReactionCount[];
}

export interface ViewCount {
  postSlug: string;
  total: number;
  uniqueTotal: number;
}

export interface RecordView {
  postSlug: string;
  visitorHash: string;
  utcDate: string;
}
