// Giữ luồng hình của tab Tinder để Chrome không tạm dừng tab đó khi chạy nền.
let stream = null;

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.target !== "offscreen") return false;
  if (msg.type === "start") {
    start(msg.streamId).then(
      () => reply({ ok: true }),
      (e) => reply({ ok: false, error: String((e && e.message) || e) })
    );
    return true;
  }
  if (msg.type === "stop") {
    stop();
    reply({ ok: true });
  }
  return false;
});

async function start(streamId) {
  stop();
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId, maxFrameRate: 10 } }
  });
  stream.getVideoTracks()[0].addEventListener("ended", () => {
    stream = null;
    chrome.runtime.sendMessage({ cmd: "bgEnded" }).catch(() => {});
  });
  const v = document.getElementById("v");
  v.srcObject = stream;
  await v.play().catch(() => {});
}

function stop() {
  if (!stream) return;
  const s = stream;
  stream = null;
  s.getTracks().forEach((t) => t.stop()); // stop() không phát sự kiện "ended"
  document.getElementById("v").srcObject = null;
}
