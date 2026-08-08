importScripts("config.js", "lib/normalize.js");

const voteCache = new Map(); // normalizedUrl -> { data, ts }
const CACHE_TTL_MS = 60_000;

async function getConfig() {
  const stored = await chrome.storage.sync.get(["supabaseUrl", "supabaseAnonKey", "storageMode"]);
  return {
    mode: stored.storageMode || "local", // "local" | "supabase" — defaults to local for easy testing
    url: (stored.supabaseUrl || WEBVOTE_CONFIG.SUPABASE_URL).replace(/\/+$/, ""),
    key: stored.supabaseAnonKey || WEBVOTE_CONFIG.SUPABASE_ANON_KEY
  };
}

async function getDeviceId() {
  const stored = await chrome.storage.local.get("webvote_device_id");
  if (stored.webvote_device_id) return stored.webvote_device_id;
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ webvote_device_id: id });
  return id;
}

function sbHeaders(config, extra = {}) {
  return {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    "Content-Type": "application/json",
    ...extra
  };
}

// ---------------- Local storage backend (for testing without Supabase) ----------------
// Mirrors the exact same row shape as the Supabase tables, so switching
// storageMode back to "supabase" later requires no code changes.

async function getLocalTable(name) {
  const stored = await chrome.storage.local.get(name);
  return stored[name] || [];
}

async function setLocalTable(name, rows) {
  await chrome.storage.local.set({ [name]: rows });
}

async function localFetchVotes(url) {
  const rows = await getLocalTable("webvote_votes");
  return rows.filter((r) => r.url === url);
}

async function localCastVote(url, elementSelector, value, userId, snippet) {
  const rows = await getLocalTable("webvote_votes");
  const idx = rows.findIndex(
    (r) => r.url === url && r.element_selector === elementSelector && r.user_id === userId
  );
  const row = {
    id: idx >= 0 ? rows[idx].id : crypto.randomUUID(),
    url,
    element_selector: elementSelector,
    snippet: snippet || (idx >= 0 ? rows[idx].snippet : "") || "",
    user_id: userId,
    value,
    created_at: idx >= 0 ? rows[idx].created_at : new Date().toISOString()
  };
  if (idx >= 0) rows[idx] = row;
  else rows.push(row);
  await setLocalTable("webvote_votes", rows);
  return [row];
}

async function localFetchComments(url, elementSelector) {
  const rows = await getLocalTable("webvote_comments");
  return rows
    .filter((r) => r.url === url && r.element_selector === elementSelector)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

async function localPostComment(url, elementSelector, parentId, body, userId, snippet) {
  const rows = await getLocalTable("webvote_comments");
  const row = {
    id: crypto.randomUUID(),
    url,
    element_selector: elementSelector,
    snippet: snippet || "",
    parent_id: parentId || null,
    user_id: userId,
    display_name: `anon-${userId.slice(0, 6)}`,
    body,
    created_at: new Date().toISOString()
  };
  rows.push(row);
  await setLocalTable("webvote_comments", rows);
  return [row];
}

async function localFetchCommentVotes(commentIds) {
  const rows = await getLocalTable("webvote_comment_votes");
  return rows.filter((r) => commentIds.includes(r.comment_id));
}

async function localCastCommentVote(commentId, value, userId) {
  const rows = await getLocalTable("webvote_comment_votes");
  const idx = rows.findIndex((r) => r.comment_id === commentId && r.user_id === userId);
  const row = {
    id: idx >= 0 ? rows[idx].id : crypto.randomUUID(),
    comment_id: commentId,
    user_id: userId,
    value,
    created_at: idx >= 0 ? rows[idx].created_at : new Date().toISOString()
  };
  if (idx >= 0) rows[idx] = row;
  else rows.push(row);
  await setLocalTable("webvote_comment_votes", rows);
  return [row];
}

async function localGetPageActivity(url) {
  const votes = (await getLocalTable("webvote_votes")).filter((r) => r.url === url);
  const comments = (await getLocalTable("webvote_comments")).filter((r) => r.url === url);
  return aggregateActivity(votes, comments);
}

// ---------------- Shared aggregation (used by both local + supabase) ----------------
function aggregateActivity(votes, comments) {
  const bySelector = new Map();

  function bucket(selector) {
    if (!bySelector.has(selector)) {
      bySelector.set(selector, { selector, up: 0, down: 0, commentCount: 0, snippet: "", lastActivity: 0 });
    }
    return bySelector.get(selector);
  }

  for (const v of votes) {
    const b = bucket(v.element_selector);
    if (v.value === 1) b.up++;
    else b.down++;
    if (v.snippet && !b.snippet) b.snippet = v.snippet;
    const t = new Date(v.created_at).getTime();
    if (t > b.lastActivity) b.lastActivity = t;
  }

  for (const c of comments) {
    const b = bucket(c.element_selector);
    b.commentCount++;
    if (c.snippet && !b.snippet) b.snippet = c.snippet;
    const t = new Date(c.created_at).getTime();
    if (t > b.lastActivity) b.lastActivity = t;
  }

  return Array.from(bySelector.values()).sort((a, b) => b.lastActivity - a.lastActivity);
}

async function fetchVotes(url) {
  const cached = voteCache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;

  const config = await getConfig();
  const deviceId = await getDeviceId();

  let rows;
  if (config.mode === "local") {
    rows = await localFetchVotes(url);
  } else {
    const res = await fetch(
      `${config.url}/rest/v1/votes?url=eq.${encodeURIComponent(url)}&select=value,element_selector,user_id`,
      { headers: sbHeaders(config) }
    );
    if (!res.ok) throw new Error(`Fetch votes failed: ${await res.text()}`);
    rows = await res.json();
  }

  const summary = {};
  for (const row of rows) {
    const key = row.element_selector || "__page__";
    if (!summary[key]) summary[key] = { up: 0, down: 0, myVote: 0 };
    if (row.value === 1) summary[key].up++;
    else summary[key].down++;
    if (row.user_id === deviceId) summary[key].myVote = row.value;
  }
  voteCache.set(url, { data: summary, ts: Date.now() });
  return summary;
}

async function castVote(url, elementSelector, value, snippet) {
  const config = await getConfig();
  const deviceId = await getDeviceId();
  const selector = elementSelector || "";

  let result;
  if (config.mode === "local") {
    result = await localCastVote(url, selector, value, deviceId, snippet);
  } else {
    const res = await fetch(`${config.url}/rest/v1/votes?on_conflict=url,element_selector,user_id`, {
      method: "POST",
      headers: sbHeaders(config, { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify([
        { url, element_selector: selector, user_id: deviceId, value, snippet: snippet || "" }
      ])
    });
    if (!res.ok) throw new Error(`Vote failed: ${await res.text()}`);
    result = await res.json();
  }
  voteCache.delete(url);
  return result;
}

async function fetchComments(url, elementSelector) {
  const config = await getConfig();
  const selector = elementSelector || "";

  if (config.mode === "local") {
    return localFetchComments(url, selector);
  }

  const query =
    `${config.url}/rest/v1/comments?url=eq.${encodeURIComponent(url)}` +
    `&element_selector=eq.${encodeURIComponent(selector)}` +
    `&select=*&order=created_at.asc`;
  const res = await fetch(query, { headers: sbHeaders(config) });
  if (!res.ok) throw new Error(`Fetch comments failed: ${await res.text()}`);
  return res.json();
}

async function postComment(url, elementSelector, parentId, body, snippet) {
  const config = await getConfig();
  const deviceId = await getDeviceId();
  const selector = elementSelector || "";

  if (config.mode === "local") {
    return localPostComment(url, selector, parentId, body, deviceId, snippet);
  }

  const res = await fetch(`${config.url}/rest/v1/comments`, {
    method: "POST",
    headers: sbHeaders(config, { Prefer: "return=representation" }),
    body: JSON.stringify([
      {
        url,
        element_selector: selector,
        snippet: snippet || "",
        parent_id: parentId || null,
        user_id: deviceId,
        display_name: `anon-${deviceId.slice(0, 6)}`,
        body
      }
    ])
  });
  if (!res.ok) throw new Error(`Comment failed: ${await res.text()}`);
  return res.json();
}

async function fetchCommentVotes(commentIds) {
  if (!commentIds.length) return {};
  const config = await getConfig();
  const deviceId = await getDeviceId();

  let rows;
  if (config.mode === "local") {
    rows = await localFetchCommentVotes(commentIds);
  } else {
    const idList = commentIds.map((id) => `"${id}"`).join(",");
    const res = await fetch(
      `${config.url}/rest/v1/comment_votes?comment_id=in.(${idList})&select=comment_id,value,user_id`,
      { headers: sbHeaders(config) }
    );
    if (!res.ok) throw new Error(`Fetch comment votes failed: ${await res.text()}`);
    rows = await res.json();
  }

  const summary = {};
  for (const row of rows) {
    const key = row.comment_id;
    if (!summary[key]) summary[key] = { up: 0, down: 0, myVote: 0 };
    if (row.value === 1) summary[key].up++;
    else summary[key].down++;
    if (row.user_id === deviceId) summary[key].myVote = row.value;
  }
  return summary;
}

async function castCommentVote(commentId, value) {
  const config = await getConfig();
  const deviceId = await getDeviceId();

  let result;
  if (config.mode === "local") {
    result = await localCastCommentVote(commentId, value, deviceId);
  } else {
    const res = await fetch(`${config.url}/rest/v1/comment_votes?on_conflict=comment_id,user_id`, {
      method: "POST",
      headers: sbHeaders(config, { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify([{ comment_id: commentId, user_id: deviceId, value }])
    });
    if (!res.ok) throw new Error(`Comment vote failed: ${await res.text()}`);
    result = await res.json();
  }
  return result;
}

async function getPageActivity(url) {
  const config = await getConfig();

  if (config.mode === "local") {
    return localGetPageActivity(url);
  }

  const [votesRes, commentsRes] = await Promise.all([
    fetch(
      `${config.url}/rest/v1/votes?url=eq.${encodeURIComponent(url)}&select=value,element_selector,snippet,created_at`,
      { headers: sbHeaders(config) }
    ),
    fetch(
      `${config.url}/rest/v1/comments?url=eq.${encodeURIComponent(url)}&select=element_selector,snippet,created_at`,
      { headers: sbHeaders(config) }
    )
  ]);
  if (!votesRes.ok) throw new Error(`Fetch activity (votes) failed: ${await votesRes.text()}`);
  if (!commentsRes.ok) throw new Error(`Fetch activity (comments) failed: ${await commentsRes.text()}`);

  const votes = await votesRes.json();
  const comments = await commentsRes.json();
  return aggregateActivity(votes, comments);
}

async function getUiSettings() {
  const stored = await chrome.storage.sync.get(["webvote_keep_controls_visible"]);
  return { keepControlsVisible: !!stored.webvote_keep_controls_visible };
}

async function setUiSettings(settings) {
  const patch = {};
  if (typeof settings.keepControlsVisible === "boolean") {
    patch.webvote_keep_controls_visible = settings.keepControlsVisible;
  }
  await chrome.storage.sync.set(patch);
  return getUiSettings();
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("guide/guide.html") });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      const url = normalizeUrl(msg.url);
      switch (msg.type) {
        case "GET_VOTES":
          sendResponse({ ok: true, data: await fetchVotes(url) });
          break;
        case "CAST_VOTE":
          sendResponse({
            ok: true,
            data: await castVote(url, msg.elementSelector, msg.value, msg.snippet)
          });
          break;
        case "GET_COMMENTS":
          sendResponse({ ok: true, data: await fetchComments(url, msg.elementSelector) });
          break;
        case "POST_COMMENT":
          sendResponse({
            ok: true,
            data: await postComment(url, msg.elementSelector, msg.parentId, msg.body, msg.snippet)
          });
          break;
        case "GET_PAGE_ACTIVITY":
          sendResponse({ ok: true, data: await getPageActivity(url) });
          break;
        case "GET_DEVICE_ID":
          sendResponse({ ok: true, data: await getDeviceId() });
          break;
        case "GET_COMMENT_VOTES":
          sendResponse({ ok: true, data: await fetchCommentVotes(msg.commentIds || []) });
          break;
        case "CAST_COMMENT_VOTE":
          sendResponse({ ok: true, data: await castCommentVote(msg.commentId, msg.value) });
          break;
        case "GET_SETTINGS":
          sendResponse({ ok: true, data: await getUiSettings() });
          break;
        case "SET_SETTINGS":
          sendResponse({ ok: true, data: await setUiSettings(msg.settings || {}) });
          break;
        default:
          sendResponse({ ok: false, error: "Unknown message type" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true; // keep the message channel open for the async response
});
