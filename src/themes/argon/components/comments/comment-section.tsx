"use client";
import { LoadingSkeleton, SkeletonShape } from "../ui/loading-skeleton";
import { UiText } from "@/core/i18n/provider";

import { randomUUID } from "@/core/browser/crypto";
import { Button, TextLink } from "@/themes/argon/components/ui/primitives";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicComment } from "@/core/content/types";
import { useCommentLocation } from "./use-comment-location";
import { Icon } from "../icon";
import { CommentComposer } from "./comment-composer";
import { CommentItem } from "./comment-item";
import { exampleComments } from "./examples";
import { useCaptcha } from "@/core/captcha/use-captcha";
import {
  readDiscussionPolicy,
  submitAccountReaderComment,
  submitReaderComment,
  type CaptchaAnswer,
} from "@/core/contracts/captcha";
import { RequestError } from "@/core/http/request";
import { commentSubmissionFailure } from "./submission";
import { useReaderData } from "../reader-data";
import { usePublicAccount } from "@/core/auth/use-public-account";
import { useCommentLikes } from "./use-comment-likes";
import { useSiteCommentsDisabled } from "./availability";
import {
  COMMENT_PAGE_SIZE,
  commentPage,
  commentPageFor,
  commentWebsite,
  historicalComments,
  orderComments,
  type CommentDraft,
  type CommentEntry,
} from "./model";

interface Props {
  comments: PublicComment[];
  path: string;
  initialPage?: number;
  open?: boolean;
  contentId?: string;
  readReceipt?: string;
  /** Previews can show history without challenge, like or submission requests. */
  interactive?: boolean;
}

export function CommentSection(props: Props) {
  return useSiteCommentsDisabled() ? null : (
    <VisibleCommentSection {...props} />
  );
}

function VisibleCommentSection({
  comments,
  path,
  initialPage = 1,
  open = true,
  contentId,
  readReceipt,
  interactive = true,
}: Props) {
  const { store } = useReaderData();
  const account = usePublicAccount(store.baseUrl);
  const session =
    account.state.phase === "ready" ? account.state.session : null;
  const user = session?.user;
  const signedInName = user ? user.display_name || user.username : null;
  const section = useRef<HTMLElement>(null);
  const [nearby, setNearby] = useState(false);
  // Keep published comments in the HTML. Fetch visitor-specific state once
  // the reader approaches them, including jumps to a paginated comment.
  useEffect(() => {
    const element = section.current;
    if (!element || !interactive || !contentId || nearby) return;
    if (
      !("IntersectionObserver" in window) ||
      location.hash.startsWith("#comment")
    ) {
      const frame = requestAnimationFrame(() => setNearby(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNearby(true);
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [contentId, interactive, nearby]);
  const [allowGuests, setAllowGuests] = useState<boolean | null>(null);
  const [disabled, setDisabled] = useState(false);
  useEffect(() => {
    if (!contentId || !interactive || !nearby) return;
    const controller = new AbortController();
    let reading = false;
    const readPolicy = () => {
      if (reading) return;
      reading = true;
      void readDiscussionPolicy(store.baseUrl, { signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted) {
            setAllowGuests(data.allow_guest_comments);
            setDisabled(data.comments_disabled === true);
          }
        })
        .catch(() => {
          // Submission still enforces the server policy if the read is unavailable.
          if (!controller.signal.aborted)
            setAllowGuests((current) => current ?? true);
        })
        .finally(() => {
          reading = false;
        });
    };
    readPolicy();
    window.addEventListener("focus", readPolicy);
    return () => {
      controller.abort();
      window.removeEventListener("focus", readPolicy);
    };
  }, [contentId, interactive, nearby, store.baseUrl]);
  const canWrite =
    !disabled &&
    open &&
    interactive &&
    (!contentId || !!user || allowGuests === true);
  const checking = account.state.phase === "checking" || allowGuests === null;
  const loginHref = `/login?next=${encodeURIComponent(`${path.split("#")[0]}#comments`)}`;
  const captcha = useCaptcha(
    store.baseUrl,
    "comment",
    contentId,
    Boolean(contentId && canWrite),
    { lazy: true },
  );
  const submission = useRef<{ fingerprint: string; id: string } | null>(null);
  const [local, setLocal] = useState<CommentEntry[]>([]);
  const [approved, setApproved] = useState<PublicComment[]>([]);
  const published = useMemo(() => {
    const byId = new Map(approved.map((entry) => [entry.id, entry]));
    comments.forEach((entry) => byId.set(entry.id, entry));
    return historicalComments([...byId.values()]);
  }, [approved, comments]);
  const [examples, setExamples] = useState(!contentId);
  const [reply, setReply] = useState<{
    entry: CommentEntry | null;
    active: boolean;
  }>({ entry: null, active: false });
  const [requestedPage, setRequestedPage] = useState(initialPage);
  const [continuous, setContinuous] = useState(false);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const initialAnchor = useRef(false);
  const entries = useMemo(
    () =>
      orderComments([
        ...published,
        ...(examples && open ? exampleComments : []),
        ...local,
      ]),
    [published, examples, local, open],
  );
  const { entries: paged, page, pages } = commentPage(entries, requestedPage);
  const shown = continuous ? entries.slice(0, page * COMMENT_PAGE_SIZE) : paged;
  const likes = useCommentLikes(
    shown
      .filter((entry) => entry.origin === "history")
      .map((entry) => entry.id),
    contentId,
    readReceipt,
    interactive && !disabled && (!contentId || nearby),
  );
  useCommentLocation(target, page);
  useEffect(() => {
    if (initialAnchor.current) return;
    let hash: string;
    try {
      hash = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return;
    }
    if (!hash.startsWith("comment-")) {
      initialAnchor.current = true;
      return;
    }
    const destination = commentPageFor(entries, hash.slice("comment-".length));
    if (!destination) return;
    const frame = requestAnimationFrame(() => {
      initialAnchor.current = true;
      setRequestedPage(destination);
      setTarget({ id: hash });
    });
    return () => cancelAnimationFrame(frame);
  }, [entries]);
  function locate(id: string) {
    const destination = commentPageFor(entries, id);
    if (!destination) return;
    setRequestedPage(destination);
    setTarget({ id: `comment-${id}` });
  }
  async function add(
    draft: CommentDraft,
    answer?: CaptchaAnswer,
    signal?: AbortSignal,
  ) {
    if (!interactive || !open) throw new RequestError("http", 403, 40388);
    if (disabled) throw new RequestError("http", 403, 40391);
    if (contentId) {
      const parentId =
        reply.active && reply.entry?.origin === "history"
          ? reply.entry.id
          : undefined;
      const fingerprint = JSON.stringify({
        draft,
        parentId,
        contentId,
        userId: user?.id,
      });
      if (submission.current?.fingerprint !== fingerprint)
        submission.current = { fingerprint, id: randomUUID() };
      try {
        const input = {
          operation_id: submission.current.id,
          content_id: contentId,
          client_id: captcha.clientId,
          parent_id: parentId,
          author: draft.author,
          body: draft.body,
          format: draft.formatted ? ("markdown" as const) : ("plain" as const),
          website: commentWebsite(draft.website),
          captcha: answer,
          read_receipt: readReceipt,
        };
        const { data } = session?.user
          ? await submitAccountReaderComment(
              store.baseUrl,
              input,
              session.csrf_token,
              { signal },
            )
          : await submitReaderComment(store.baseUrl, input, { signal });
        if (signal?.aborted) throw new RequestError("cancelled");
        setReply((current) => ({ ...current, active: false }));
        submission.current = null;
        if (data.status === "approved") {
          const comment = data.comment;
          if (comment) {
            setApproved((current) => [
              ...current.filter(({ id }) => id !== comment.id),
              comment,
            ]);
            const page = commentPageFor(
              orderComments([
                ...entries.filter(({ id }) => id !== comment.id),
                ...historicalComments([comment]),
              ]),
              comment.id,
            );
            if (page) setRequestedPage(page);
          }
          return { accepted: true, message: "评论已发布。" };
        }
        return {
          accepted: true,
          message: "评论已提交，等待审核。通过审核后会公开显示。",
        };
      } catch (reason) {
        if (reason instanceof RequestError && reason.code === 40391)
          setDisabled(true);
        if (reason instanceof RequestError && reason.code === 40389)
          setAllowGuests(false);
        return { accepted: false, message: commentSubmissionFailure(reason) };
      }
    }
    const entry: CommentEntry = {
      id: `local-${randomUUID()}`,
      parentId: reply.active ? (reply.entry?.id ?? null) : null,
      replyTo: reply.active ? reply.entry?.author : null,
      author: draft.author,
      body: draft.body,
      createdAt: new Date().toISOString(),
      origin: "local",
      format: draft.formatted ? "formatted" : "plain",
      website: commentWebsite(draft.website),
    };
    setLocal((current) => [...current, entry]);
    setRequestedPage(
      commentPageFor(orderComments([...entries, entry]), entry.id)!,
    );
    setTarget({ id: `comment-${entry.id}` });
    setReply((current) => ({ ...current, active: false }));
    return {
      accepted: true,
      message: "已加入本页预览。这条留言没有发布到网站。",
    };
  }
  if (disabled) return null;
  return (
    <>
      <section
        ref={section}
        onFocus={() => setNearby(true)}
        onPointerDown={() => setNearby(true)}
        id="comments"
        className="surface comments-card"
        tabIndex={-1}
        aria-labelledby="comments-title"
      >
        <header className="comments-header">
          <div>
            <h2 id="comments-title">
              <Icon name="comment" />
              <UiText text="篝火旁的声音" />
            </h2>
            <p>
              {published.length} <UiText text="条历史留言" />
              {examples && open ? ` · ${exampleComments.length} 条示例` : ""}
              {local.length ? ` · ${local.length} 条本页留言` : ""}
            </p>
          </div>
          {canWrite && (
            <TextLink
              href="#comment-composer"
              className="comments-write"
              onClick={(event) => {
                if (
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.shiftKey &&
                  !event.altKey &&
                  !event.button
                ) {
                  event.preventDefault();
                  setTarget({ id: "comment-composer" });
                }
              }}
            >
              <Icon name="edit" />
              <UiText text="写留言" />
            </TextLink>
          )}
        </header>
        {!interactive ? (
          <p className="comments-demo-note">
            <UiText text="预览模式下无法提交评论。" />
          </p>
        ) : open && !contentId ? (
          <div className="comments-demo-note">
            <span>
              <span className="preview-badge">
                <UiText text="效果预览" />
              </span>
              <UiText text="历史留言保留原文，示例人物与对话均为虚构。" />
            </span>
            <Button
              type="button"
              aria-pressed={examples}
              onClick={() => {
                setExamples(!examples);
                setRequestedPage(1);
              }}
            >
              {examples ? (
                <UiText text="隐藏示例" />
              ) : (
                <UiText text="显示示例" />
              )}
            </Button>
          </div>
        ) : !open ? (
          <p className="comments-demo-note">
            <UiText text="评论已关闭，已有留言仍可阅读。" />
          </p>
        ) : !canWrite ? (
          checking ? (
            <LoadingSkeleton
              label="正在检查评论权限…"
              className="comments-demo-note"
            >
              <SkeletonShape
                style={{ inlineSize: "8em", marginBlock: "0.45em" }}
              />
            </LoadingSkeleton>
          ) : (
            <p className="comments-demo-note">
              <TextLink href={loginHref}>
                <UiText text="登录后发表评论" />
              </TextLink>
            </p>
          )
        ) : null}
        <div className="comment-view-options" aria-label="留言浏览方式">
          <Button
            type="button"
            aria-pressed={!continuous}
            onClick={() => {
              setContinuous(false);
              setRequestedPage(1);
              setTarget(null);
            }}
          >
            <UiText text="分页阅读" />
          </Button>
          <Button
            type="button"
            aria-pressed={continuous}
            onClick={() => {
              setContinuous(true);
              setRequestedPage(1);
              setTarget(null);
            }}
          >
            <UiText text="连续阅读" />
          </Button>
        </div>
        <ol className="comment-list">
          {shown.map((entry, index) => (
            <CommentItem
              key={entry.id}
              entry={entry}
              entries={entries}
              path={path}
              floor={
                (continuous ? 0 : (page - 1) * COMMENT_PAGE_SIZE) + index + 1
              }
              liked={likes.get(entry.id)?.liked ?? false}
              likeCount={likes.get(entry.id)?.count}
              liking={likes.pending.has(entry.id)}
              interactive={interactive}
              onLike={() => {
                void likes.toggle(entry.id);
              }}
              onReply={
                canWrite
                  ? () => {
                      setReply({ entry, active: true });
                      setTarget({ id: "comment-composer" });
                    }
                  : undefined
              }
              onLocate={locate}
            />
          ))}
        </ol>
        {!shown.length && (
          <div className="comment-empty">
            <Icon name="campfire" />
            <p>
              <UiText text="这里还很安静，等你来添一束光。" />
            </p>
          </div>
        )}
        {continuous && page < pages && (
          <Button
            className="comment-load-more"
            type="button"
            onClick={() => {
              setRequestedPage(page + 1);
              setTarget(null);
            }}
          >
            <UiText text="再看看更多留言 ·" />
            {entries.length - shown.length} <UiText text="条" />
          </Button>
        )}
        {!continuous && pages > 1 && (
          <nav className="comment-pagination" aria-label="评论分页">
            <Button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setRequestedPage(page - 1);
                setTarget({ id: "comments" });
              }}
            >
              <UiText text="上一页" />
            </Button>
            <span>
              <UiText text="第" />
              {page} / {pages} <UiText text="页" />
            </span>
            <Button
              type="button"
              disabled={page >= pages}
              onClick={() => {
                setRequestedPage(page + 1);
                setTarget({ id: "comments" });
              }}
            >
              <UiText text="下一页" />
            </Button>
          </nav>
        )}
      </section>
      {open && interactive && (
        <div hidden={!canWrite}>
          <CommentComposer
            captcha={contentId ? captcha : undefined}
            reply={reply.entry}
            replying={reply.active}
            signedInName={signedInName}
            onCancelReply={() =>
              setReply((current) => ({ ...current, active: false }))
            }
            onAdd={add}
          />
        </div>
      )}
    </>
  );
}
