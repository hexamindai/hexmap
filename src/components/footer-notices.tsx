import { useEffect, useState } from "react"
// Notices the sidebar's footer carries (minmux had them in its status bar): who is connected
// through remote control, and a new version.
import { DeviceMobile } from "./icons"
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { applyUpdateResult, type UpdateStatus } from "../lib/version"
import { updateCheck } from "../lib/update-check"

/** An update notice (nothing while hexmap is current): checked at start, then every 6 h. */
export function UpdateBadge() {
  const [version, setVersion] = useState("")
  const [update, setUpdate] = useState<UpdateStatus | null>(updateCheck.status)
  useEffect(() => {
    void ipc.appVersion().then(setVersion)
    const check = () => {
      updateCheck.at = Date.now()
      void ipc
        .checkUpdate()
        .then((r) => setUpdate((prev) => (updateCheck.status = applyUpdateResult(prev, r))))
    }
    const REFRESH_FIRST = 6 * 60 * 60 * 1000
    if (Date.now() - updateCheck.at > REFRESH_FIRST) check()
    const REFRESH = 6 * 60 * 60 * 1000
    const onFocus = () => {
      if (Date.now() - updateCheck.at > REFRESH) check()
    }
    const t = setInterval(check, REFRESH)
    window.addEventListener("focus", onFocus)
    return () => {
      clearInterval(t)
      window.removeEventListener("focus", onFocus)
    }
  }, [])
  if (!version || !update?.updateAvailable) return null
  return (
    <button
      className="side-update"
      title={`Update available: v${update.latest} (you have v${version}). Click to view.`}
      onClick={() => ipc.openExternal(update.url)}
    >
      <span className="dot accent pulse" />
      hexmap {update.latest} is out
    </button>
  )
}

/** Who is connected through remote control right now (nothing when nobody is). */
export function RemoteClients() {
  const enabled = useStore((s) => s.settings.remote.enabled)
  const [names, setNames] = useState<string[]>([])
  useEffect(() => {
    if (!enabled) {
      setNames([])
      return
    }
    let live = true
    const load = () =>
      void ipc.remoteView().then((v) => live && setNames(v?.clients.map((c) => c.name) ?? []))
    load()
    const off = ipc.onRemoteChanged(load)
    return () => {
      live = false
      off()
    }
  }, [enabled])
  if (!names.length) return null
  return (
    <button
      className="side-remote-clients"
      title={`Connected through remote control: ${names.join(", ")}. Manage in Settings.`}
      onClick={() => useStore.getState().setSettingsOpen(true)}
    >
      <DeviceMobile size={13} weight="fill" color="var(--accent)" />
      {names.length === 1 ? `${names[0]} connected` : `${names.length} devices connected`}
    </button>
  )
}
