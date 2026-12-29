import type {
  AdminComment,
  Comment,
  CommentStatus,
  ContactStatus,
  ContactSubmission,
  EmailStatus,
  NewComment,
  NewContactSubmission,
  Page,
  PageQuery,
  ReactionCount,
  ReactionKind,
  ReactionTargetType,
  ReactionToggleResult,
  RecordView,
  ViewCount,
} from "@rjwilson/shared";

export interface CommentRepository {
  listApproved(postSlug: string, page: PageQuery): Promise<Page<Comment>>;
  listByStatus(
    status: CommentStatus,
    page: PageQuery,
  ): Promise<Page<AdminComment>>;
  insert(input: NewComment): Promise<AdminComment>;
  setStatus(id: string, status: CommentStatus): Promise<boolean>;
  delete(id: string): Promise<boolean>;
}

export interface ContactSubmissionRepository {
  insert(input: NewContactSubmission): Promise<ContactSubmission>;
  list(page: PageQuery): Promise<Page<ContactSubmission>>;
  setStatus(id: string, status: ContactStatus): Promise<boolean>;
  markEmailStatus(
    id: string,
    status: EmailStatus,
    error: string | null,
  ): Promise<boolean>;
  /**
   * Oldest submissions whose notification email is still pending or failed
   * with a retryable error. Permanent delivery failures stay out of the queue.
   */
  listEmailQueue(limit: number): Promise<ContactSubmission[]>;
  /** Deletes rows with `createdAt` strictly before this ISO timestamp. */
  deleteCreatedBefore(createdBefore: string): Promise<number>;
}

export interface ReactionRepository {
  counts(
    targetType: ReactionTargetType,
    targetId: string,
  ): Promise<ReactionCount[]>;
  kindsForVisitor(
    targetType: ReactionTargetType,
    targetId: string,
    visitorHash: string,
  ): Promise<ReactionKind[]>;
  toggle(input: {
    targetType: ReactionTargetType;
    targetId: string;
    kind: ReactionKind;
    visitorHash: string;
  }): Promise<ReactionToggleResult>;
}

export interface ViewCounterRepository {
  get(postSlug: string): Promise<ViewCount>;
  getMany(postSlugs: string[]): Promise<ViewCount[]>;
  record(input: RecordView): Promise<ViewCount>;
  /** Deletes daily dedupe rows before `utcDate`. Does not change stored totals. */
  purgeDailyUniquesBefore(utcDate: string): Promise<number>;
}

export interface Repositories {
  comments: CommentRepository;
  contact: ContactSubmissionRepository;
  reactions: ReactionRepository;
  views: ViewCounterRepository;
}
