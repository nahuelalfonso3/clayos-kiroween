/**
 * The fixed script every Piece_Frame runs before the Piece's own html. It is
 * ClayOS code, not a Piece, and is not checked by `pieceCheck`.
 *
 * It defines `window.clay = { onData, put, delete, event }`, sends `ready`
 * after DOMContentLoaded, applies `theme` messages to
 * `document.documentElement.style`, reports its height as `resize` through a
 * ResizeObserver, and posts with `parent.postMessage(msg, "*")` (the frame has
 * an opaque origin, so "*" is the only possible target).
 */
export const PIECE_BOOTSTRAP_SCRIPT = `(function () {
  var fonts = document.createElement("style");
  fonts.textContent = ":root{font-family:var(--clay-font-ui, system-ui)} h1,h2,h3{font-family:var(--clay-font-display, Georgia, serif);font-weight:400}";
  document.head.appendChild(fonts);
  var callbacks = [];
  var lastRecords = null;
  function post(msg) { parent.postMessage(msg, "*"); }
  window.clay = {
    onData: function (cb) {
      if (typeof cb !== "function") return;
      callbacks.push(cb);
      if (lastRecords) cb(lastRecords);
    },
    put: function (record) { post({ type: "put", record: record }); },
    delete: function (id) { post({ type: "delete", id: id }); },
    event: function (name, payload) {
      var msg = { type: "event", name: name };
      if (payload !== undefined) msg.payload = payload;
      post(msg);
    }
  };
  window.addEventListener("message", function (e) {
    if (e.source !== parent) return;
    var m = e.data;
    if (!m || typeof m !== "object") return;
    if (m.type === "theme" && m.vars && typeof m.vars === "object") {
      for (var k in m.vars) {
        if (Object.prototype.hasOwnProperty.call(m.vars, k) && k.indexOf("--") === 0) {
          document.documentElement.style.setProperty(k, String(m.vars[k]));
        }
      }
    } else if (m.type === "data" && Array.isArray(m.records)) {
      lastRecords = m.records;
      callbacks.slice().forEach(function (cb) { cb(m.records); });
    }
  });
  var lastHeight = -1;
  function reportHeight() {
    var h = Math.max(0, Math.min(4000, Math.ceil(document.documentElement.getBoundingClientRect().height)));
    if (h !== lastHeight) { lastHeight = h; post({ type: "resize", height: h }); }
  }
  document.addEventListener("DOMContentLoaded", function () {
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(reportHeight).observe(document.documentElement);
    }
    reportHeight();
    post({ type: "ready" });
  });
})();`;
