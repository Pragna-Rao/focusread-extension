const $ = (id) => document.getElementById(id);

async function loadSettings() {
  const { fr_mode, fr_voice, fr_speed } = await chrome.storage.sync.get([
    "fr_mode", "fr_voice", "fr_speed"
  ]);
  $("mode").value = fr_mode || "read_summary";
  $("speed").value = fr_speed || 1.0;
  $("speedVal").textContent = `${parseFloat($("speed").value).toFixed(1)}×`;
  populateVoices(fr_voice || "");
  await chrome.storage.sync.remove("fr_backend");
}

async function saveSettings() {
  await chrome.storage.sync.set({
    fr_mode: $("mode").value,
    fr_voice: $("voice").value || "",
    fr_speed: parseFloat($("speed").value),
  });
}

function populateVoices(selectedVoice = $("voice").value) {
  const select = $("voice");
  const voices = window.speechSynthesis
    .getVoices()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const options = [new Option("System default", "")];
  voices.forEach((voice) => {
    const label = `${voice.name}${voice.lang ? ` (${voice.lang})` : ""}`;
    options.push(new Option(label, voice.name));
  });
  select.replaceChildren(...options);
  select.value = voices.some((voice) => voice.name === selectedVoice) ? selectedVoice : "";
}

$("speed").addEventListener("input", () => {
  $("speedVal").textContent = `${parseFloat($("speed").value).toFixed(1)}×`;
});

["mode", "voice", "speed"].forEach((id) =>
  $(id).addEventListener("change", saveSettings)
);

window.speechSynthesis.addEventListener?.("voiceschanged", () => populateVoices());

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ? tab : null;
}

async function activateContentScript(tabId, settings) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "FR_PING" });
  } catch {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["content.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  }
  await chrome.tabs.sendMessage(tabId, { type: "FR_ACTIVATE", settings });
}

$("activate").addEventListener("click", async () => {
  await saveSettings();
  const tab = await getActiveTab();
  if (!tab) return;

  const settings = {
    mode: $("mode").value,
    voice: $("voice").value,
    speed: parseFloat($("speed").value),
  };

  try {
    await activateContentScript(tab.id, settings);
  } catch (e) {
    console.error("FocusRead activation failed:", e);
    alert("FocusRead cannot run on this page (for example, browser settings pages or PDF viewers). Try a normal webpage.");
    return;
  }
  window.close();
});

$("stop").addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "FR_STOP" });
  } catch { }
  window.close();
});

loadSettings();
