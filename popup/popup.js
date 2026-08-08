const keepVisibleEl = document.getElementById("keepVisible");

chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (response) => {
  if (response?.ok) {
    keepVisibleEl.checked = !!response.data.keepControlsVisible;
  }
});

keepVisibleEl.addEventListener("change", () => {
  chrome.runtime.sendMessage({
    type: "SET_SETTINGS",
    settings: { keepControlsVisible: keepVisibleEl.checked }
  });
});

document.getElementById("openOptions").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById("openGuide").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("guide/guide.html") });
});

chrome.runtime.sendMessage({ type: "GET_DEVICE_ID" }, (response) => {
  if (response?.ok) {
    document.getElementById("deviceId").textContent = `Anon ID: ${response.data.slice(0, 8)}…`;
  }
});
