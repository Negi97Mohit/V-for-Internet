const urlInput = document.getElementById("supabaseUrl");
const keyInput = document.getElementById("supabaseAnonKey");
const status = document.getElementById("status");
const supabaseFields = document.getElementById("supabaseFields");
const modeRadios = document.querySelectorAll('input[name="mode"]');
const clearStatus = document.getElementById("clearStatus");

function applyModeUI(mode) {
  supabaseFields.style.opacity = mode === "supabase" ? "1" : "0.4";
  supabaseFields.style.pointerEvents = mode === "supabase" ? "auto" : "none";
}

chrome.storage.sync.get(["supabaseUrl", "supabaseAnonKey", "storageMode"], (stored) => {
  if (stored.supabaseUrl) urlInput.value = stored.supabaseUrl;
  if (stored.supabaseAnonKey) keyInput.value = stored.supabaseAnonKey;

  const mode = stored.storageMode || "local"; // default to local so it's testable out of the box
  document.querySelector(`input[name="mode"][value="${mode}"]`).checked = true;
  applyModeUI(mode);
});

modeRadios.forEach((radio) => {
  radio.addEventListener("change", (e) => applyModeUI(e.target.value));
});

document.getElementById("save").addEventListener("click", () => {
  const supabaseUrl = urlInput.value.trim();
  const supabaseAnonKey = keyInput.value.trim();
  const storageMode = document.querySelector('input[name="mode"]:checked').value;

  chrome.storage.sync.set({ supabaseUrl, supabaseAnonKey, storageMode }, () => {
    status.textContent = "Saved.";
    setTimeout(() => (status.textContent = ""), 2000);
  });
});

document.getElementById("clearLocal").addEventListener("click", () => {
  chrome.storage.local.remove(["webvote_votes", "webvote_comments"], () => {
    clearStatus.textContent = "Local votes and comments cleared.";
    setTimeout(() => (clearStatus.textContent = ""), 2500);
  });
});
