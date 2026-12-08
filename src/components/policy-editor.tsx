// The policy.yml editor on the Policies page: CodeMirror with the file editor's pieces (keymap,
// highlighting, two-space indent) and YAML. Lazy: CodeMirror never loads with the app.
import { useEffect, useRef } from "react"
import { Compartment, EditorSelection, EditorState } from "@codemirror/state"
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view"
import { history } from "@codemirror/commands"
import { indentOnInput, LanguageDescription } from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { editorKeymap, highlighting, indentFor } from "../lib/editor-cm"

const isMac = navigator.platform.toLowerCase().includes("mac")

export default function PolicyEditor(o: {
  value: string
  onChange: (text: string) => void
  onSave: () => void
  line?: number // put the cursor there (a mistake's line, a new rule)
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const cb = useRef(o)
  cb.current = o

  useEffect(() => {
    const lang = new Compartment()
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: o.value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          indentOnInput(),
          highlighting,
          indentFor({ tabs: false, width: 2 }),
          lang.of([]),
          keymap.of(
            editorKeymap(() => {
              cb.current.onSave()
              return true
            }, isMac),
          ),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cb.current.onChange(u.state.doc.toString())
          }),
          EditorView.contentAttributes.of({ "aria-label": "policy.yml" }),
        ],
      }),
    })
    view.current = v
    void LanguageDescription.matchFilename(languages, "policy.yml")
      ?.load()
      .then((s) => view.current === v && v.dispatch({ effects: lang.reconfigure(s) }))
      .catch(() => {})
    return () => {
      view.current = null
      v.destroy()
    }
    // (made once; the text follows below)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // a text from outside (Revert): replace the document
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== o.value)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: o.value } })
  }, [o.value])

  useEffect(() => {
    const v = view.current
    if (!v || !o.line) return
    const l = v.state.doc.line(Math.min(Math.max(1, o.line), v.state.doc.lines))
    v.dispatch({
      selection: EditorSelection.cursor(l.from),
      effects: EditorView.scrollIntoView(l.from, { y: "center" }),
    })
    v.focus()
  }, [o.line])

  return <div className="pol-editor" ref={host} />
}
