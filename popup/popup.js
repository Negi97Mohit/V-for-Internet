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
