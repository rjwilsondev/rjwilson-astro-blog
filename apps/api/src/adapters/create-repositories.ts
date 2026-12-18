import type { Repositories } from "../ports/repositories.ts";
import { D1CommentRepository } from "./d1/comment-repository.ts";
import { D1ContactSubmissionRepository } from "./d1/contact-repository.ts";
import { D1ReactionRepository } from "./d1/reaction-repository.ts";
import { D1ViewCounterRepository } from "./d1/view-repository.ts";
import { MemoryCommentRepository } from "./memory/comment-repository.ts";
import { MemoryContactSubmissionRepository } from "./memory/contact-repository.ts";
import { MemoryReactionRepository } from "./memory/reaction-repository.ts";
import { MemoryViewCounterRepository } from "./memory/view-repository.ts";

export function createD1Repositories(db: D1Database): Repositories {
  return {
    comments: new D1CommentRepository(db),
    contact: new D1ContactSubmissionRepository(db),
    reactions: new D1ReactionRepository(db),
    views: new D1ViewCounterRepository(db),
  };
}

export function createMemoryRepositories(): Repositories {
  return {
    comments: new MemoryCommentRepository(),
    contact: new MemoryContactSubmissionRepository(),
    reactions: new MemoryReactionRepository(),
    views: new MemoryViewCounterRepository(),
  };
}
