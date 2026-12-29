import { useEffect, useState } from "react";
import { useFlag } from "../../flags";
import { cachedPython, downloadPython, removePython } from "./pythonCache";

export function OfflinePython() {
  const enabled = useFlag("offline-python") === "on";
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const supported = typeof caches !== "undefined";

  useEffect(() => {
    if (!enabled || !supported) return;
    let active = true;
    cachedPython().then(
      (cache) => { if (active) setReady(Boolean(cache)); },
      () => { if (active) setError("Cannot read the Python download. Check device storage."); },
    );
    return () => { active = false; };
  }, [enabled, supported]);

  if (!enabled) return null;
  const toggle = async () => {
    setBusy(true);
    setError("");
    try {
      if (ready) await removePython();
      else await downloadPython();
      setReady(!ready);
    } catch (err) {
      setError(`Could not ${ready ? "remove" : "download"} Python. Check storage and connectivity. ${
        err instanceof Error ? err.message : ""}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="al-course-bar__group al-python-download">
      <span role="status">
        {!supported ? "Python requires a connection on this device."
          : busy ? (ready ? "Removing Python…" : "Downloading Python…")
          : ready ? "Python ready offline" : "Python needs a connection on first run."}
      </span>
      {supported ? (
        <button className="al-course-btn" type="button" disabled={busy} onClick={toggle}>
          {ready ? "Remove offline Python" : "Download Python for offline use"}
        </button>
      ) : null}
      {error ? <span role="alert">{error}</span> : null}
    </div>
  );
}
