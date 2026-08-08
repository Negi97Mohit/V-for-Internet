(function () {
  const PAGE_URL = window.location.href;

  // Elements that get a hover overlay. Kept to "content" tags so hovering
  // doesn't light up every generic <div> on the page.
  const HOVER_SELECTOR = "a, img, p, li, h1, h2, h3, h4, h5, h6, blockquote, figure, td, th";
  const OWN_UI_SELECTOR = "#webvote-pill, #webvote-badge, #webvote-thread, #webvote-activity";

  const HOVER_SHOW_DELAY = 150;
  const HOVER_HIDE_DELAY = 250;
  const LONG_PRESS_MS = 500;
  const LONG_PRESS_MOVE_TOLERANCE = 6;

  let badgeEl = null;
  let threadEl = null;
  let activityEl = null;
  let hoverTarget = null;
  let showTimer = null;
  let hideTimer = null;
  let longPressTimer = null;
  let longPressStart = null;

  // ---------------- messaging ----------------
  function send(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!response || !response.ok) return reject(new Error(response?.error || "Unknown error"));
        resolve(response.data);
      });
    });
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function toast(message) {
    const t = document.createElement("div");
    t.className = "webvote-toast";
    t.textContent = message;
    document.documentElement.appendChild(t);
    requestAnimationFrame(() => t.classList.add("webvote-toast-visible"));
    setTimeout(() => {
      t.classList.remove("webvote-toast-visible");
      setTimeout(() => t.remove(), 200);
    }, 2600);
  }

  function timeAgo(ts) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  // ---------------- selector + snippet ----------------
  function getSelector(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const path = [];
    let node = el;
    while (node && node.nodeType === 1 && path.length < 6) {
      let piece = node.tagName.toLowerCase();
      if (node.className && typeof node.className === "string") {
        const cls = node.className.trim().split(/\s+/).slice(0, 2).join(".");
        if (cls) piece += `.${cls}`;
      }
      const parent = node.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (siblings.length > 1) piece += `:nth-of-type(${siblings.indexOf(node) + 1})`;
      }
      path.unshift(piece);
      node = node.parentElement;
    }
    return path.join(" > ");
  }

  function getSnippet(el) {
    if (!el) return "";
    if (el.tagName === "A") return el.textContent.trim().slice(0, 90) || el.href;
    if (el.tagName === "IMG") return el.alt || el.src.split("/").pop();
    const text = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ");
    return text.slice(0, 90);
  }

  function findHoverable(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.closest(OWN_UI_SELECTOR)) return null;
    return el.closest(HOVER_SELECTOR);
  }

  // ---------------- persistent page pill ----------------
  function createPill() {
    const pill = document.createElement("div");
    pill.id = "webvote-pill";
    pill.innerHTML = `
      <button class="webvote-pill-btn" data-vote="1" title="Upvote this page">▲</button>
      <span class="webvote-pill-count">0</span>
      <button class="webvote-pill-btn" data-vote="-1" title="Downvote this page">▼</button>
      <span class="webvote-pill-divider"></span>
      <button class="webvote-pill-comment" title="Comment on this page">💬</button>
      <button class="webvote-pill-activity" title="See everything people have interacted with on this page">✦ Activity</button>
    `;
    document.documentElement.appendChild(pill);

    pill.querySelectorAll(".webvote-pill-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await send({ type: "CAST_VOTE", url: PAGE_URL, elementSelector: "", value: parseInt(btn.dataset.vote, 10), snippet: document.title });
          refreshPill();
        } catch (e) {
          toast("Vote failed — see console");
          console.error("[WebVote]", e);
        }
      });
    });

    pill.querySelector(".webvote-pill-comment").addEventListener("click", (e) => {
      openThread("", document.title, pill.getBoundingClientRect(), "above");
    });

    pill.querySelector(".webvote-pill-activity").addEventListener("click", () => {
      openActivity();
    });

    refreshPill();
  }

  async function refreshPill() {
    try {
      const summary = await send({ type: "GET_VOTES", url: PAGE_URL });
      const page = summary["__page__"] || { up: 0, down: 0, myVote: 0 };
      const countEl = document.querySelector("#webvote-pill .webvote-pill-count");
      if (countEl) countEl.textContent = page.up - page.down;
      document.querySelectorAll("#webvote-pill .webvote-pill-btn").forEach((btn) => {
        btn.classList.toggle("webvote-active", page.myVote === parseInt(btn.dataset.vote, 10));
      });
    } catch (e) {
      console.error("[WebVote] pill refresh failed", e);
    }
  }

  // ---------------- hover badge ----------------
  function showBadge(target) {
    hideBadge();
    const selector = getSelector(target);
    const rect = target.getBoundingClientRect();

    badgeEl = document.createElement("div");
    badgeEl.id = "webvote-badge";
    badgeEl.innerHTML = `
      <button data-vote="1" title="Upvote">▲</button>
      <span class="webvote-badge-count">···</span>
      <button data-vote="-1" title="Downvote">▼</button>
      <button class="webvote-badge-comment" title="Comment">💬<span class="webvote-badge-ccount"></span></button>
    `;
    document.documentElement.appendChild(badgeEl);

    positionBadge(rect);

    badgeEl.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    badgeEl.addEventListener("mouseleave", scheduleHideBadge);

    badgeEl.querySelectorAll("button[data-vote]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          await send({
            type: "CAST_VOTE",
            url: PAGE_URL,
            elementSelector: selector,
            value: parseInt(btn.dataset.vote, 10),
            snippet: getSnippet(target)
          });
          loadBadgeCounts(selector);
        } catch (err) {
          toast("Vote failed — see console");
          console.error("[WebVote]", err);
        }
      });
    });

    badgeEl.querySelector(".webvote-badge-comment").addEventListener("click", (e) => {
      e.stopPropagation();
      openThread(selector, getSnippet(target), rect, "auto");
    });

    loadBadgeCounts(selector);
  }

  function positionBadge(rect) {
    if (!badgeEl) return;
    const top = Math.max(8, rect.top - 34);
    const left = Math.min(window.innerWidth - 160, Math.max(8, rect.right - 150));
    badgeEl.style.top = `${top}px`;
    badgeEl.style.left = `${left}px`;
  }

  async function loadBadgeCounts(selector) {
    try {
      const [votes, comments] = await Promise.all([
        send({ type: "GET_VOTES", url: PAGE_URL }),
        send({ type: "GET_COMMENTS", url: PAGE_URL, elementSelector: selector })
      ]);
      if (!badgeEl) return;
      const v = votes[selector] || { up: 0, down: 0, myVote: 0 };
      const countEl = badgeEl.querySelector(".webvote-badge-count");
      if (countEl) countEl.textContent = v.up - v.down;
      badgeEl.querySelectorAll("button[data-vote]").forEach((btn) => {
        btn.classList.toggle("webvote-active", v.myVote === parseInt(btn.dataset.vote, 10));
      });
      const cCountEl = badgeEl.querySelector(".webvote-badge-ccount");
      if (cCountEl) cCountEl.textContent = comments.length ? comments.length : "";
    } catch (e) {
      console.error("[WebVote] badge counts failed", e);
    }
  }

  function scheduleHideBadge() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideBadge, HOVER_HIDE_DELAY);
  }

  function hideBadge() {
    if (badgeEl) {
      badgeEl.remove();
      badgeEl = null;
    }
    hoverTarget = null;
  }

  // ---------------- glass comment thread ----------------
  function closeThread() {
    if (threadEl) {
      threadEl.remove();
      threadEl = null;
    }
  }

  function positionThread(anchorRect, placement) {
    if (!threadEl) return;
    const w = 360;
    threadEl.style.width = `${w}px`;

    let top, left;
    if (!anchorRect) {
      top = window.innerHeight / 2 - 200;
      left = window.innerWidth / 2 - w / 2;
    } else if (placement === "above") {
      top = anchorRect.top - 8;
      left = Math.min(window.innerWidth - w - 12, Math.max(12, anchorRect.left));
      threadEl.style.transform = "translateY(-100%)";
    } else {
      top = Math.min(window.innerHeight - 460, anchorRect.bottom + 10);
      left = Math.min(window.innerWidth - w - 12, Math.max(12, anchorRect.left));
    }
    top = Math.max(12, top);
    threadEl.style.top = `${top}px`;
    threadEl.style.left = `${left}px`;
  }

  async function openThread(selector, snippet, anchorRect, placement) {
    closeThread();
    hideBadge();

    threadEl = document.createElement("div");
    threadEl.id = "webvote-thread";
    threadEl.innerHTML = `
      <div class="webvote-thread-header">
        <div class="webvote-thread-title">${selector ? "On this" : "This page"}</div>
        <button class="webvote-thread-close">✕</button>
      </div>
      ${snippet ? `<div class="webvote-thread-snippet">"${escapeHtml(snippet)}"</div>` : ""}
      <div class="webvote-thread-votes">
        <button data-vote="1">▲</button>
        <span class="webvote-thread-count">0</span>
        <button data-vote="-1">▼</button>
      </div>
      <div class="webvote-thread-list">Loading…</div>
      <div class="webvote-thread-input">
        <textarea placeholder="Add a comment…" maxlength="2000"></textarea>
        <button class="webvote-thread-send">Post</button>
      </div>
    `;
    document.documentElement.appendChild(threadEl);
    positionThread(anchorRect, placement);
    threadEl.style.transform = threadEl.style.transform || "";

    threadEl.querySelector(".webvote-thread-close").addEventListener("click", closeThread);

    threadEl.querySelectorAll(".webvote-thread-votes button").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await send({
            type: "CAST_VOTE",
            url: PAGE_URL,
            elementSelector: selector,
            value: parseInt(btn.dataset.vote, 10),
            snippet
          });
          refreshThreadVotes(selector);
          refreshPill();
        } catch (e) {
          toast("Vote failed — see console");
          console.error("[WebVote]", e);
        }
      });
    });

    threadEl.querySelector(".webvote-thread-send").addEventListener("click", () => postToThread(selector, snippet, null));

    refreshThreadVotes(selector);
    loadThreadComments(selector);
  }

  async function refreshThreadVotes(selector) {
    try {
      const votes = await send({ type: "GET_VOTES", url: PAGE_URL });
      const v = votes[selector] || { up: 0, down: 0, myVote: 0 };
      if (!threadEl) return;
      threadEl.querySelector(".webvote-thread-count").textContent = v.up - v.down;
      threadEl.querySelectorAll(".webvote-thread-votes button").forEach((btn) => {
        btn.classList.toggle("webvote-active", v.myVote === parseInt(btn.dataset.vote, 10));
      });
    } catch (e) {
      console.error("[WebVote] thread votes failed", e);
    }
  }

  async function loadThreadComments(selector) {
    const listEl = threadEl?.querySelector(".webvote-thread-list");
    if (!listEl) return;
    try {
      const comments = await send({ type: "GET_COMMENTS", url: PAGE_URL, elementSelector: selector });
      listEl.innerHTML = renderCommentTree(comments);
      attachCommentHandlers(listEl, selector, snippetOf(threadEl));
    } catch (e) {
      listEl.innerHTML = `<div class="webvote-empty">Couldn't load comments. Check Settings — is a storage mode configured?</div>`;
      console.error("[WebVote] load comments failed", e);
    }
  }

  function snippetOf(el) {
    const snippetEl = el?.querySelector(".webvote-thread-snippet");
    return snippetEl ? snippetEl.textContent.replace(/^"|"$/g, "") : "";
  }

  function renderCommentTree(comments) {
    if (!comments.length) {
      return `<div class="webvote-empty">No comments yet. Be the first to say something.</div>`;
    }
    const byParent = new Map();
    for (const c of comments) {
      const key = c.parent_id || "root";
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(c);
    }
    function renderLevel(parentKey, depth) {
      const items = byParent.get(parentKey) || [];
      return items
        .map((c) => {
          const ts = new Date(c.created_at).getTime();
          return `
        <div class="webvote-comment" style="margin-left:${depth * 16}px" data-id="${c.id}">
          <div class="webvote-comment-meta">
            <span class="webvote-comment-author">${escapeHtml(c.display_name || "anon")}</span>
            <span class="webvote-comment-time">${timeAgo(ts)}</span>
          </div>
          <div class="webvote-comment-body">${escapeHtml(c.body)}</div>
          <button class="webvote-comment-reply" data-id="${c.id}">Reply</button>
          <div class="webvote-reply-box" data-for="${c.id}" hidden>
            <textarea placeholder="Reply…" maxlength="2000"></textarea>
            <button class="webvote-reply-send" data-parent="${c.id}">Reply</button>
          </div>
          ${renderLevel(c.id, depth + 1)}
        </div>`;
        })
        .join("");
    }
    return renderLevel("root", 0);
  }

  function attachCommentHandlers(listEl, selector, snippet) {
    listEl.querySelectorAll(".webvote-comment-reply").forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = listEl.querySelector(`.webvote-reply-box[data-for="${btn.dataset.id}"]`);
        if (box) {
          box.hidden = !box.hidden;
          if (!box.hidden) box.querySelector("textarea").focus();
        }
      });
    });
    listEl.querySelectorAll(".webvote-reply-send").forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = listEl.querySelector(`.webvote-reply-box[data-for="${btn.dataset.parent}"]`);
        const textarea = box?.querySelector("textarea");
        const body = textarea?.value.trim();
        if (!body) return;
        postToThread(selector, snippet, btn.dataset.parent, body, textarea);
      });
    });
  }

  async function postToThread(selector, snippet, parentId, bodyOverride, textareaOverride) {
    const textarea = textareaOverride || threadEl?.querySelector(".webvote-thread-input textarea");
    const body = bodyOverride !== undefined ? bodyOverride : textarea?.value.trim();
    if (!body) return;
    try {
      await send({ type: "POST_COMMENT", url: PAGE_URL, elementSelector: selector, parentId, body, snippet });
      if (textarea) textarea.value = "";
      loadThreadComments(selector);
      refreshPill();
    } catch (e) {
      toast("Couldn't post — see console");
      console.error("[WebVote] post comment failed", e);
    }
  }

  // ---------------- activity panel ----------------
  function closeActivity() {
    if (activityEl) {
      activityEl.remove();
      activityEl = null;
    }
  }

  async function openActivity() {
    closeActivity();
    activityEl = document.createElement("div");
    activityEl.id = "webvote-activity";
    activityEl.innerHTML = `
      <div class="webvote-activity-header">
        <span>Activity on this page</span>
        <button class="webvote-activity-close">✕</button>
      </div>
      <div class="webvote-activity-list">Loading…</div>
    `;
    document.documentElement.appendChild(activityEl);
    activityEl.querySelector(".webvote-activity-close").addEventListener("click", closeActivity);

    const listEl = activityEl.querySelector(".webvote-activity-list");
    try {
      const items = await send({ type: "GET_PAGE_ACTIVITY", url: PAGE_URL });
      if (!items.length) {
        listEl.innerHTML = `<div class="webvote-empty">Nothing yet. Vote or comment on the page or hover an element to get started.</div>`;
        return;
      }
      listEl.innerHTML = items
        .map((it) => {
          const label = it.selector ? escapeHtml(it.snippet || it.selector) : "Whole page";
          const score = it.up - it.down;
          return `
        <div class="webvote-activity-item" data-selector="${escapeHtml(it.selector)}" data-snippet="${escapeHtml(it.snippet)}">
          <div class="webvote-activity-label">${it.selector ? "On selection" : "📄"} — ${label}</div>
          <div class="webvote-activity-stats">
            <span>${score >= 0 ? "▲" : "▼"} ${Math.abs(score)}</span>
            <span>💬 ${it.commentCount}</span>
            <span class="webvote-activity-time">${timeAgo(it.lastActivity)}</span>
          </div>
        </div>`;
        })
        .join("");

      listEl.querySelectorAll(".webvote-activity-item").forEach((row) => {
        row.addEventListener("click", () => {
          const selector = row.dataset.selector;
          const snippet = row.dataset.snippet;
          closeActivity();
          if (!selector) {
            openThread("", document.title, null, "auto");
            return;
          }
          const el = document.querySelector(selector);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.classList.add("webvote-highlight");
            setTimeout(() => el.classList.remove("webvote-highlight"), 1600);
            setTimeout(() => openThread(selector, snippet, el.getBoundingClientRect(), "auto"), 350);
          } else {
            openThread(selector, snippet, null, "auto");
          }
        });
      });
    } catch (e) {
      listEl.innerHTML = `<div class="webvote-empty">Couldn't load activity — see console.</div>`;
      console.error("[WebVote] activity load failed", e);
    }
  }

  // ---------------- hover + long-press event wiring ----------------
  document.addEventListener("mouseover", (e) => {
    const match = findHoverable(e.target);
    if (!match) return;
    if (match === hoverTarget) {
      clearTimeout(hideTimer);
      return;
    }
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    hoverTarget = match;
    showTimer = setTimeout(() => {
      if (hoverTarget === match) showBadge(match);
    }, HOVER_SHOW_DELAY);
  });

  document.addEventListener("mouseout", (e) => {
    const match = findHoverable(e.target);
    if (!match) return;
    if (e.relatedTarget && badgeEl && badgeEl.contains(e.relatedTarget)) return;
    scheduleHideBadge();
  });

  window.addEventListener(
    "scroll",
    () => {
      hideBadge();
    },
    { passive: true }
  );

  document.addEventListener("mousedown", (e) => {
    if (e.target.closest(OWN_UI_SELECTOR)) return;
    longPressStart = { x: e.clientX, y: e.clientY };
    longPressTimer = setTimeout(() => {
      const target = e.target.nodeType === 1 ? e.target : e.target.parentElement;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      openThread(getSelector(target), getSnippet(target), rect, "auto");
    }, LONG_PRESS_MS);
  });

  document.addEventListener("mousemove", (e) => {
    if (!longPressTimer || !longPressStart) return;
    const dx = Math.abs(e.clientX - longPressStart.x);
    const dy = Math.abs(e.clientY - longPressStart.y);
    if (dx > LONG_PRESS_MOVE_TOLERANCE || dy > LONG_PRESS_MOVE_TOLERANCE) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  });

  document.addEventListener("mouseup", () => {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  });

  document.addEventListener("mousedown", (e) => {
    // click-outside-to-close for thread + activity panel
    if (threadEl && !e.target.closest("#webvote-thread")) closeThread();
    if (activityEl && !e.target.closest("#webvote-activity") && !e.target.closest(".webvote-pill-activity")) {
      closeActivity();
    }
  });

  // ---------------- init ----------------
  createPill();
})();
