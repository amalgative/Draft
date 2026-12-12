import { useCallback, useEffect, useRef, useState } from "react";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { Select } from "./Select";
import { Toggle } from "./Toggle";
import { useModalFocus } from "./modalFocus";
import {
  formatModified,
  formatSize,
  renameForFormat,
  resolveSaveName,
  visibleEntries,
  type DirEntry,
} from "./fileDialogModel";
import {
  acceptAction,
  acceptEnabled,
  activateAction,
  markClick,
  rowIsLit,
} from "./fileDialogAccept";
import {
  ALL_FILES,
  rememberDir,
  serveFileDialog,
  type FileDialogRequest,
} from "./fileDialogRequest";
import { noteFormatChosen } from "./fileDialogChoice";
/**
 * ⚠⚠ **Every path this component BUILDS or TAKES APART goes through these.**
 * `joinPath` and `split("/")` were POSIX-only: on Windows a save wrote
 * `C:\Users\me/plan.amdr` and a selected file's "name" was its whole path.
 * `fileDialogTyped.ts` holds the separator rules once, for typed text and for
 * these alike.
 */
import { joinIn, leafOf, typedTarget } from "./fileDialogTyped";

/**
 * Draft's own Open / Save dialog (spec.md §13).
 *
 * ⚠⚠ **It exists because a native chooser cannot be made to look like the app.**
 * GTK styles its own dialog, and on Linux the AppImage's bundled theme hook was
 * caught handing it the wrong variant outright — a white file chooser against a
 * dark app, reported from the desktop build. The established CAD applications
 * ship their own dialogs for the same reason. `fileDialogModel.ts` holds every
 * rule this renders, so the decisions are tested without a window and this
 * file stays wiring.
 *
 * ⚠ **Mounted once, by `App`**, and it answers `requestFilePath`. A command
 * awaiting a path knows nothing about React; the promise is what joins them.
 */
/**
 * What the chooser needs from its HOST to reach a filesystem.
 *
 * ⚠⚠ **An adapter, so this component belongs to no application.** It was written
 * importing Draft's `ipc/commands` and settings store directly, which made it
 * Draft's forever — and Editor and Manage were to be able to use it too.
 * Each of these is a thin wrapper over a Tauri command in the host app; nothing
 * here knows that, and nothing here may.
 */
export interface ChooserFs {
  listDir(path: string): Promise<DirEntry[]>;
  /** `[label, path]` for the sidebar. Only folders that EXIST. */
  userPlaces(): Promise<[string, string][]>;
  pathExists(path: string): Promise<boolean>;
  parentDir(path: string): Promise<string | null>;
  makeDir(path: string): Promise<void>;
  isDir(path: string): Promise<boolean>;
  /** ⚠ Must refuse to overwrite — see the Rust command's note. */
  rename(from: string, to: string): Promise<void>;
  /**
   * ⚠ Moves to the host's TRASH — recoverable, not a delete. A host that
   * cannot trash must REPORT, never fall back to destroying the file.
   */
  remove(path: string): Promise<void>;
  createFile(path: string): Promise<void>;
  /**
   * One line ABOUT the selected file, or null for nothing to say.
   *
   * ⚠⚠ **Deliberately a string, and deliberately optional.** Draft wants to show
   * a drawing's §18 branch and latest version here — but "branch" is Draft's
   * idea, and a chooser that knew about it would stop being portable the moment
   * it did. The host answers whatever its files mean; this only finds room for
   * the answer. `portable.test.ts` is what keeps that honest.
   */
  describeSelection?(path: string): Promise<string | null>;
}

/**
 * Something the HOST draws about the selected file, or nothing.
 *
 * ⚠⚠ **A component rather than data, and that is the whole design.** Draft shows
 * a drawing's version tree here — but a tree is §18's shape, drawn from a
 * summary this file must never learn to read. Handing back a node means the
 * chooser needs to know nothing about branches, nothing about SQLite, and
 * nothing about loading: the host's component does its own fetching and its own
 * empty state. `portable.test.ts` is what keeps that from eroding.
 *
 * ⚠ **The chooser gives it ROOM and no more.** It does not ask how tall the
 * preview is or what it means, so a host that returns null for most files costs
 * nothing.
 */
export type ChooserPreview = (path: string) => React.ReactNode;

/**
 * The host's preferences, passed in rather than read from a store.
 *
 * ⚠ **Favourites come in as a value and go out as a callback**, so the chooser
 * never learns where they are kept. Draft keeps them in `settings.json`; another
 * app may keep them anywhere, and neither has to tell this file.
 */
export interface ChooserPrefs {
  /** Where to start when nothing better is known. Empty for "no opinion". */
  workingFolder?: string;
  favourites: readonly string[];
  onFavouritesChange(next: string[]): void;
  /** Recently used paths, newest first. */
  recent: readonly string[];
}

/**
 * ⚠⚠ **EVERY WORD THE CHOOSER SHOWS, SUPPLIED BY THE HOST.**
 *
 * This component is PORTABLE — Draft, Redline and Manage carry the same file —
 * so it may import nothing outside `ui/common`, and that includes a string
 * catalogue. `ChooserFs` and `ChooserPrefs` already take the host's filesystem
 * and its favourites the same way; the component's own comment states the
 * principle: *"Favourites come in as a value and go out as a callback, so the
 * chooser never learns where they are kept."* **Words are the same kind of
 * thing.**
 *
 * ⚠ **Required, and no defaults.** An optional field with an English fallback is
 * how a surface comes to be half-translated with nothing reporting it. Required
 * makes a new string impossible to add without every host supplying it, which is
 * the same reasoning that made `Field.labelKey` required rather than a ratchet.
 *
 * ⚠ **Parameterised strings are FUNCTIONS**, so the host owns word ORDER. A
 * plain string with a `{path}` hole would force the interpolation rules into
 * portable code, which is exactly what cannot happen here.
 *
 * ⚠ US spelling is canonical (ruled 2026-08-20); the host's en-GB
 * overlay supplies *favourites*. **The portable file was British and exempt from
 * `canonicalIsUS` — it is neither now, because the words come from the host.**
 *
 * ✅ `ALL_FILES`' label IS here (`allFiles`), and the gated file never moved.
 * `fileDialogRequest.ts` is held byte-identical to Redline's copy, so changing
 * the const there would be a two-repo change — but this file is the only
 * CONSUMER and is not gated, so the label is overridden at the point of use.
 * **When a gated file holds a string, look for an ungated consumer first.**
 */
export interface ChooserText {
  readonly back: string;
  readonly forward: string;
  readonly upOneFolder: string;
  readonly path: string;
  readonly places: string;
  readonly files: string;
  readonly hiddenFiles: string;
  readonly newFolder: string;

  readonly addToFavorites: string;
  readonly removeFromFavorites: string;
  readonly addThisFolderToFavorites: string;
  readonly removeThisFolderFromFavorites: string;

  readonly openFolder: string;
  readonly choose: string;
  readonly rename: string;
  readonly newFolderItem: string;
  readonly newFileItem: string;
  readonly refresh: string;
  readonly deleteItem: string;

  readonly renameSelected: string;
  readonly fileName: string;
  readonly saveAsType: string;
  readonly filesOfType: string;
  readonly newName: string;
  readonly newFileName: string;
  readonly newFolderName: string;

  readonly chooseFolder: string;
  readonly save: string;
  readonly open: string;

  readonly allFiles: string;
  readonly newFolderButton: string;
  readonly favorites: string;
  readonly recent: string;
  readonly renameButton: string;
  readonly cancel: string;
  readonly create: string;
  readonly keepIt: string;
  readonly moveToTrash: string;
  readonly replace: string;
  readonly deleteNote: string;

  /**
   * ⚠⚠ **FRAGMENTS around an emphasised name, and that FIXES its position.**
   *
   * These four sentences put the file's name in a `<strong>`, which a plain
   * string cannot carry: *Move **drawing.amdr** to Trash?*. Splitting keeps the
   * emphasis — and on a DELETE confirmation the name is the one thing that must
   * stand out — at the cost of pinning where it sits.
   *
   * ⚠ French, German, Spanish and Italian all put it in the same place, so this
   * holds for every language `locales.ts` carries today. **A language that needs
   * the name elsewhere must move these to the FUNCTION form** the two refusals
   * below use, and accept losing the bold. Written down because the next person
   * to hit it will be reading a rendering bug, not this file.
   */
  readonly renameHeading: string;
  readonly newFileIn: string;
  readonly newFolderIn: string;
  readonly deleteConfirmBefore: string;
  readonly deleteConfirmAfter: string;
  readonly overwriteAfter: string;
  /**
   * ⚠ **An extra sentence for the overwrite confirm, or null.** Optional so
   * every existing caller keeps the prompt it had. It is a FUNCTION rather than
   * a string because only the caller can know whether that path is open in
   * another tab, and `ui/common` may import nothing outside itself.
   */
  readonly openElsewhereNote?: (path: string) => Promise<string | null>;
  /**
   * ⛔ **What a caught failure SAYS, in the host's words** (added 2026-10-20).
   * Every listing, rename, delete and create that fails shows its error in the
   * dialog, and that error can be the JavaScript ENGINE's own — a `TypeError`
   * whose message is *"Type error"* in one engine and a sentence about
   * `undefined` in another, in English whatever the drafter reads. Which words
   * replace it is a catalogue's decision, and this component has none, so the
   * host answers. A host's string rejection (*"No such file or directory"*) is
   * the host's to keep or reword too.
   *
   * ⚠ Optional, for `openElsewhereNote`'s reason: a host that supplies nothing
   * keeps exactly what it had, `String(err)`.
   */
  readonly describeError?: (err: unknown) => string;

  /** ⚠ FUNCTIONS — the host owns the ordering. */
  readonly removeNamedFromFavorites: (path: string) => string;
  readonly notAFolder: (path: string) => string;
  readonly noSuchFileOrFolder: (path: string) => string;
  /**
   * ⚠ A NAME typed in open mode that is not in the folder on screen — "No file
   * called doors.dxf here". A FUNCTION for the same reason as the two above.
   * Required: the alternative to saying so was saying nothing, which is the
   * defect it was added for (`fileDialogTyped.ts`).
   */
  readonly noFileCalled: (name: string) => string;
  /**
   * ⚠ The empty listing — "Nothing here matching DXF." It was the last English
   * this component rendered itself, and `jsxTextChildren.test.ts` could not see
   * it: a text line holding an `{expression}` matched none of its shapes.
   */
  readonly nothingMatching: (format: string) => string;
}

export function FileChooser({
  fs,
  prefs,
  preview,
  text,
}: {
  fs: ChooserFs;
  prefs: ChooserPrefs;
  preview?: ChooserPreview;
  text: ChooserText;
}) {
  const [req, setReq] = useState<FileDialogRequest | null>(null);
  const resolveRef = useRef<((paths: string[] | null) => void) | null>(null);
  /**
   * The files ticked in `multiple` mode, beside `selected`.
   *
   * ⚠ Kept BESIDE `selected` rather than replacing it: `selected` still drives
   * the preview, the name field and the context menu, all of which are about
   * ONE file. This only answers "what does Accept return".
   */
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());

  const [dir, setDir] = useState("/");
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [places, setPlaces] = useState<[string, string][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  /**
   * ⚠⚠ **Whether the name field holds what the drafter TYPED**, as opposed to
   * what a row click put there. In open mode those mean different things: a
   * clicked row's leaf is the selection echoed back, and the selection is the
   * answer; a typed name IS the answer, whatever is selected. Comparing the
   * field to the selected leaf cannot tell them apart — clicking a FOLDER leaves
   * the last file's leaf in the field, and that stale name would then outrank
   * the folder the drafter just picked. So it is tracked, not inferred: set by
   * the field's own `onChange`, cleared by everything else that writes `name`.
   */
  const [nameTyped, setNameTyped] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState<string | null>(null);
  /**
   * ⚠⚠ **The note is RESOLVED, not computed at render.** Deciding whether the
   * target is open in another tab means resolving symlinks, which is an IPC
   * call — so it is awaited once, when the confirm opens, and held here.
   *
   * ⛔ A synchronous version could only compare spellings, and **comparing
   * spellings is exactly the hole this note had**: a file open under
   * `.../real/plans/site.amdr` got no warning at all when saved onto
   * `.../link/plans/site.amdr`, which is the same file. Measured 2026-09-10,
   * with the real-path save as the control.
   */
  const [confirmNote, setConfirmNote] = useState<string | null>(null);
  const [formatIndex, setFormatIndex] = useState(0);
  const [pathText, setPathText] = useState("");
  const [newFolder, setNewFolder] = useState<string | null>(null);
  /**
   * ⚠ **Two stacks, not an index into one list** — browser semantics, which is
   * what a Back button trains a hand to expect: going somewhere new after Back
   * discards what was Forward, rather than stranding a branch nobody can reach.
   */
  const [back, setBack] = useState<string[]>([]);
  const [forward, setForward] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; entry: DirEntry | null } | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DirEntry | null>(null);
  const [newFile, setNewFile] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const favourites = prefs.favourites;
  const recent = prefs.recent;
  const nameRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  /**
   * ⚠⚠ **A MODAL for the keyboard as well as the eye** (2026-10-07). This was `role="dialog"` with
   * no `aria-modal` and no Tab trap: Tab walked out from behind the backdrop into the ribbon and
   * the command line, and closing dropped focus on `<body>`. `useModalFocus` focuses the name
   * field of a Save or the list of an Open, keeps Tab inside, and gives focus back to whatever
   * asked for the chooser — the Plot button, a Help dialog's "Save a copy".
   *
   * ⚠ Which modal is on top is decided by OPEN ORDER: this chooser is mounted once, early in
   * `App`, so a dialog that opens it (New drawing's "Choose template…") sits LATER in the document
   * and would otherwise win Tab from the chooser on top of it.
   */
  const dialogRef = useRef<HTMLDivElement | null>(null);
  /**
   * ⛔ **Every caught error reaches the drafter through HERE**, never quoted
   * raw — `text.describeError` when the host gives one. Held in a ref because
   * `load` below is memoised once, and a language switch replaces `text`.
   */
  const describeErrorRef = useRef(text.describeError);
  describeErrorRef.current = text.describeError;
  const failureSays = useCallback((err: unknown): string => {
    const describe = describeErrorRef.current;
    return describe ? describe(err) : String(err);
  }, []);

  /**
   * ⚠ Answers the ROWS it listed (null on failure), so a caller that has just
   * created or renamed something can select it by NAME, in the host's own
   * spelling of its path, rather than by a path it built itself.
   */
  const load = useCallback(async (target: string): Promise<DirEntry[] | null> => {
    try {
      const rows = await fs.listDir(target);
      setEntries(rows);
      setDir(target);
      setPathText(target);
      setError(null);
      setSelected(null);
      /**
       * ⚠⚠ **The ticks are cleared with the listing.** `marked` outliving the
       * folder it was made in is one of the four defects driving the Editor's
       * copy found: two files ticked here, navigate away, and Open in a folder
       * where NOTHING is lit returns the two left behind. **A tick is about a
       * row on screen, so it cannot outlive the rows.**
       *
       * ⚠ This clears on a REFRESH too (`goToTyped` re-`load`s the same folder),
       * which is the same answer `setSelected(null)` above gives and for the
       * same reason: the rows have been replaced.
       */
      setMarked(new Set());
      rememberDir(target);
      return rows;
    } catch (err) {
      // ⚠ The listing fails and the dialog STAYS. A folder that cannot be read
      // is the one thing a drafter needs told, and closing on it would look
      // like a cancelled command.
      setError(failureSays(err));
      return null;
    }
  }, []);

  /** Go somewhere, remembering where we were. Back/Forward use `load` directly. */
  const goTo = useCallback(
    async (target: string, from: string) => {
      if (target === from) return;
      setBack((b) => (from ? [...b, from] : b));
      // Navigating somewhere new abandons the forward branch, as a browser does.
      setForward([]);
      await load(target);
    },
    [load],
  );


  useEffect(
    () =>
      serveFileDialog((request, resolve) => {
        resolveRef.current = resolve;
        setReq(request);
        setName(request.defaultName ?? "");
        setNameTyped(false);
        setConfirmOverwrite(null);
        setConfirmNote(null);
        setFormatIndex(0);
        setNewFolder(null);
        /**
         * ⚠ **The places are AWAITED and used from the result, never read back
         * out of state.** The first version kicked off `fs.userPlaces()` and then
         * chose the starting directory from the `places` variable in the same
         * handler — which is the render's stale copy, still empty. Every first
         * Open landed at `/`, which for a drawing filter shows an empty list and
         * reads as "there are no drawings on this machine". Found by opening the
         * dialog in the built app; nothing in the types objects to it.
         */
        void (async () => {
          let found: [string, string][] = [];
          try {
            found = await fs.userPlaces();
          } catch {
            found = [];
          }
          setPlaces(found);
          // Home is `user_places`'s first entry, and the right place to start
          // when nothing better is remembered.
          // ⚠ Last used, then the WORKING FOLDER, then home. The working folder
          // is a drafter's project; falling straight to home would make them
          // walk the same tree every morning.
          const working = prefs.workingFolder;
          await load(request.startDir ?? (working || undefined) ?? found[0]?.[1] ?? "/");
        })();
      }),
    [load],
  );

  /**
   * Describe whatever is selected.
   *
   * ⚠ **Guarded against the answer arriving late.** Selection moves with the
   * arrow keys, so several of these can be in flight; without the check a slow
   * one lands after a faster one and labels the wrong file. `stale` is the
   * cheapest correct answer — the request cannot be cancelled, but its result
   * can be ignored.
   */
  useEffect(() => {
    const describe = fs.describeSelection;
    if (!describe || !selected) {
      setDetail(null);
      return;
    }
    let stale = false;
    setDetail(null);
    void describe(selected)
      .then((text) => {
        if (!stale) setDetail(text);
      })
      .catch(() => {
        // A description is a courtesy; failing to produce one costs nothing.
        if (!stale) setDetail(null);
      });
    return () => {
      stale = true;
    };
  }, [selected, fs]);

  // The name field is where a Save begins, and the list is where an Open does.
  // ⚠ ABOVE the early return (it is a hook) and BEFORE the effect below, so the name field is
  // focused first and then selected.
  useModalFocus(dialogRef, { open: !!req, initial: req?.mode === "save" ? nameRef : listRef });
  useEffect(() => {
    if (req?.mode === "save") nameRef.current?.select();
  }, [req]);

  if (!req) return null;

  // ⚠ ALL_FILES is appended HERE so no caller can forget it. Without a row that
  // matches everything, a file outside the filter is not merely hidden but
  // unreachable — which is exactly how SVG import broke.
  // ⚠⚠ The label is taken from the HOST rather than from `ALL_FILES` itself.
  // `fileDialogRequest.ts` is byte-identity gated against Redline's copy, so
  // translating the const there is a two-repo change in the same sitting —
  // while this file is not gated. **The consumer supplies the word and the
  // gated file never moves**, which is a shape worth reaching for again.
  const formats = [...req.formats, { ...ALL_FILES, label: text.allFiles }];
  const format = formats[Math.min(formatIndex, formats.length - 1)];
  const rows = visibleEntries(entries, format.extensions, showHidden);
  const isSave = req.mode === "save";
  const isFolder = req.mode === "folder";
  // ⚠ Open only. "Several" is meaningless for a save name or a folder pick.
  const allowMultiple = !!req.multiple && !isSave && !isFolder;
  /**
   * ⚠ Open mode with a name the drafter TYPED: that name is the answer, and the
   * Open button is live for it even with nothing selected — the defect was a
   * button disabled under a name it could have opened.
   */
  const typedOpen = req.mode === "open" && nameTyped && name.trim().length > 0;
  const pinned = favourites.includes(dir);
  // The selected file's own leaf name, so Rename can tell an edit from the
  // name as listed. A null selection reads as "" and disables the button.
  // ⚠ The HOST's name for the row when it is listed — it is what the name bar
  // was filled from — and `leafOf` only for a selection the listing lacks.
  const selectedLeaf = selected
    ? (entries.find((e) => e.path === selected)?.name ?? leafOf(selected))
    : "";
  const now = Date.now();

  /**
   * Back / Forward.
   *
   * ⚠ Named rather than inline because the ARROW BUTTONS are not the only way
   * in — the mouse's side buttons reach the same two, and two copies of this
   * bookkeeping is how the pair drift apart.
   */
  const goBack = () => {
    const prev = back[back.length - 1];
    if (!prev) return;
    setBack((b) => b.slice(0, -1));
    setForward((f) => [...f, dir]);
    void load(prev);
  };
  const goForward = () => {
    const next = forward[forward.length - 1];
    if (!next) return;
    setForward((f) => f.slice(0, -1));
    setBack((b) => [...b, dir]);
    void load(next);
  };

  const finish = (paths: string[] | null) => {
    // ⚠ Which ROW a save was accepted under, noted BEFORE the answer goes back —
    // see `fileDialogChoice.ts`: two rows can write one extension. The All-files
    // row is not the caller's and is not noted.
    if (paths && isSave && formatIndex < req.formats.length) {
      noteFormatChosen(req.formats, req.formats[formatIndex]);
    }
    resolveRef.current?.(paths);
    resolveRef.current = null;
    setReq(null);
    setConfirmOverwrite(null);
    setConfirmNote(null);
  };

  const chooseFile = async (path: string) => {
    if (!isSave) return finish([path]);
    // ⚠ Overwriting is CONFIRMED, and this is the only place that can ask —
    // the writer behind it takes a path and does as it is told.
    /**
     * ⚠⚠ **GUARDED HERE RATHER THAN IN `pathExists`, AND THAT WAS A RULING.**
     * `fs.pathExists` is a bare Tauri `invoke`, which REJECTS when the host
     * cannot stat the path — a permission, a dead network mount, a file that
     * vanished since the listing. Every caller of this reaches it through
     * `void accept()` or `void activate(e)`, so the rejection was dropped and
     * **the drafter clicked Open and nothing happened at all.**
     *
     * ⚠ The tempting fix is a `catch` inside `pathExists` returning `false`.
     * It was refused: that **conflates "does not exist" with "could not be
     * read"**, and a save treating `false` as absence would overwrite a file it
     * could not stat. That is a data-loss shape hiding inside a convenience.
     *
     * ⚠ So the failure is reported where the dialog can show it, which is the
     * same answer `load` already gives one screen up: the listing fails and the
     * dialog STAYS, because a path that cannot be read is the one thing a
     * drafter needs told.
     */
    let exists: boolean;
    try {
      exists = await fs.pathExists(path);
    } catch (err) {
      setError(failureSays(err));
      return;
    }
    if (exists) {
      // ⚠ Awaited BEFORE the confirm is shown, so the prompt never appears
      // without the sentence that belongs on it.
      setConfirmNote((await text.openElsewhereNote?.(path)) ?? null);
      return setConfirmOverwrite(path);
    }
    finish([path]);
  };

  /**
   * What the accept button should DO — decided by `fileDialogAccept.ts`, which
   * is byte-identical to the Editor's copy (`chooserDrift.test.ts`).
   *
   * ⚠⚠ **THE OPEN BUTTON USED TO HAND THE CALLER A DIRECTORY.** A single click
   * on a folder row sets `selected`, and this function ended
   * `if (selected) await chooseFile(selected)` with no `isDir` test — so
   * selecting a folder and pressing Open passed the directory to `amdrRead`.
   * **Driven on `:98` 2026-08-13**, before the fix and after:
   *
   *     Could not read /home/me/Documents: unable to open database file
   *
   * and it left a stray empty tab behind, because `OPEN` mints the document
   * before it reads the file. Double-click already entered a folder; **the
   * BUTTON never learned to.** The Editor found the same defect by driving its
   * own copy of this component and fixed it in `fileDialogAccept.ts`; this is
   * that fix arriving, rather than a second implementation of it.
   *
   * ⚠ `allowMultiple` comes from the REQUEST now — Draft grew multi-select on
   * 2026-08-13 and `req.multiple` is the one caller that asks for it. Passing
   * the flag rather than forking the rules is what keeps the file copyable, and
   * it is why this half needed no new decision: every tick rule was already here
   * and already byte-identical to the Editor's.
   */
  const accept = async () => {
    // ⚠ A typed name outranks the selection and the ticks — see `nameTyped`.
    if (typedOpen) return openTyped();
    const action = acceptAction({
      mode: req.mode,
      dir,
      selected,
      selectedIsDir: entries.some((e) => e.path === selected && e.isDir),
      marked,
      allowMultiple,
    });
    switch (action.kind) {
      case "folder":
        return finish([action.dir]);
      case "enter":
        return void goTo(action.path, dir);
      case "save":
        return saveTyped();
      case "files":
        // ⚠ Several files answer as several, and `chooseFile` is skipped
        // deliberately: its only extra job is the overwrite prompt, which is a
        // SAVE concern, and `multiple` is open-only. One file still goes through
        // it, because a single Open must still be able to ask.
        if (action.paths.length > 1) return finish(action.paths);
        await chooseFile(action.paths[0]);
        return;
      case "none":
        return;
    }
  };

  /**
   * Save to what was typed in the NAME field.
   *
   * ⛔⛔ **A typed ABSOLUTE path was joined onto the folder on screen.** Found
   * by the PM driving the built app, 2026-10-06: in `/home/me`, typing
   * `/var/home/me/Plans/site.amdr` and pressing Enter
   * answered
   *
   *     Save failed: unable to open database file: /home/me/var/home/me/Plans/site.amdr
   *
   * Save went through `joinIn`, which splits the name on the folder's
   * separators and folds the parts in BELOW the folder — so the leading `/`
   * became an empty part and was dropped. Open and the location bar already
   * resolved typed text through `typedTarget`; Save now does too, so a path
   * typed in any of the three goes to the same place: an absolute, drive or
   * UNC path stands as typed, and a relative one joins the folder on screen.
   *
   * ⚠ **The extension is added to the LEAF, after resolving** — never to the
   * text as typed. `resolveSaveName` reads the last dot in what it is given, so
   * handed `sub.d/plan` it found the "extension" `d/plan` and added none.
   *
   * ⚠ **Only the RESOLVING is Open's.** Open's folder lookup is not taken: a
   * typed save name is a name to WRITE, and a folder of that name is not
   * somewhere to go, which `chooserTypedName.test.tsx` pins (no `isDir` for a
   * save). `chooseFile` keeps the replace confirmation, unchanged.
   */
  const saveTyped = async () => {
    const target = typedTarget(dir, name);
    if (!target) return;
    const leaf = leafOf(target.path);
    // ⚠ A ROOT has no leaf (`/`, `..` typed at `/`, `C:\`), so there is no
    // file name to save under — the same nothing an empty field gets.
    if (!leaf) return;
    const named = resolveSaveName(leaf, format.extensions[0] ?? "");
    await chooseFile(target.path.slice(0, target.path.length - leaf.length) + named);
  };

  /**
   * Open what was typed in the NAME field — open mode only.
   *
   * ⚠⚠ **Never silent.** Each way out either answers, navigates, or puts a
   * sentence in the dialog: before this, a typed name went nowhere and said
   * nothing (`fileDialogTyped.ts` has the account).
   *
   * ⚠ **The type filter is NOT applied, deliberately.** The filter is a VIEW —
   * the dialog itself appends "All files" so that no file is unreachable — and
   * a drafter who types `notes.txt` has named the file more precisely than any
   * row could. Every caller already takes whatever "All files" lets through:
   * IMPORT routes an extension it does not know to IDENTIFY, OPEN reports a
   * file it cannot read. Refusing here would make typing LESS capable than
   * clicking, for no file the caller does not already handle.
   */
  const openTyped = async () => {
    const target = typedTarget(dir, name);
    if (!target) return;
    // ⚠ One `try` round the body — `chooserStatGuarded.test.ts` and `goToTyped`
    // below say why: every stat here rejects when the host cannot answer.
    try {
      if (await fs.isDir(target.path)) {
        // A typed FOLDER is somewhere to go, and the name has been spent getting
        // there — left in the field it would be resolved again inside itself.
        setName("");
        setNameTyped(false);
        if (target.path === dir) return load(dir);
        return goTo(target.path, dir);
      }
      if (await fs.pathExists(target.path)) return finish([target.path]);
      setError(target.bare ? text.noFileCalled(target.typed) : text.noSuchFileOrFolder(target.path));
    } catch (err) {
      setError(failureSays(err));
    }
  };

  /** Go to a typed path: a folder is navigated into, a file is chosen. */
  const goToTyped = async () => {
    /**
     * ⚠⚠ **Resolved against the folder ON SCREEN, through the same
     * `typedTarget` the name field uses.** This passed the text to the host
     * raw, so a RELATIVE path — `sub`, `../import/doors.dxf` — was resolved by
     * the host process against ITS working directory, which the drafter cannot
     * see and never chose. One rule for both fields means a path typed in
     * either goes to the same place.
     */
    const typed = typedTarget(dir, pathText);
    if (!typed) return;
    const target = typed.path;
    /**
     * ⚠⚠ **ONE `try` AROUND THE WHOLE BODY, AND THE FIRST VERSION OF THIS FIX
     * GUARDED ONE STAT OF THREE.** This reaches `fs.isDir`, `fs.pathExists`
     * and `fs.parentDir` — all bare Tauri `invoke`s that REJECT when the host
     * cannot answer — and it runs from `void goToTyped()`, so any of the three
     * dropped the failure and left the location bar doing nothing.
     *
     * ⚠ Guarding them one at a time is how the other two were missed: the
     * count is not visible from the call that prompted the fix. A `try` around
     * the body cannot be short of a site, and a fourth stat added below
     * inherits it.
     *
     * ⚠ Wrapped IN PLACE rather than by extracting a helper. The extracted
     * version was equally correct and `chooserStatGuarded.test.ts` could not
     * see it — that rule reads lexical position, so a guard in the caller is
     * invisible to it. Keeping the `try` where the awaits are keeps the code
     * and its gate talking about the same thing.
     */
    try {
      if (await fs.isDir(target)) {
        /**
         * ⚠⚠ **Submitting the path you are ALREADY at is a REFRESH.** `goTo`
         * returns early when the target equals where you are — right for a
         * navigation, because pushing the same folder onto the Back stack would
         * make Back do nothing — but it left the chooser with no way to re-read a
         * folder at all. A file written while the dialog was open could not be
         * seen without navigating away and coming back, and the obvious gesture
         * for "look again", which is Enter in the location bar, was the one that
         * did nothing.
         *
         * ⚠ `load` rather than `goTo`: a refresh is not a move, so it must not
         * touch the Back and Forward stacks. That is the whole difference between
         * the two functions and the reason both exist.
         */
        if (target === dir) return load(dir);
        return goTo(target, dir);
      }
      // ⚠ A typed FILE is an answer, not an error. Somebody who pastes the full
      // path of a drawing has said which one they want more precisely than any
      // amount of clicking would.
      if (await fs.pathExists(target)) {
        /**
         * ⚠⚠ **Except in folder mode, where the answer is the folder it is IN.**
         * This path accepted the file outright — driven by typing a `.txt` into
         * the Folder panel's chooser, which then reported `Not a directory (os
         * error 20)` and kept showing the previous listing underneath. Going to
         * the parent honours the same reading as the comment above (a pasted path
         * says where you want to be, precisely) without being able to answer with
         * the one thing this mode may never return.
         */
        if (isFolder) {
          const up = await fs.parentDir(target);
          if (up) return goTo(up, dir);
          setError(text.notAFolder(target));
          return;
        }
        if (isSave) setName(leafOf(target));
        else await chooseFile(target);
        return;
      }
      setError(text.noSuchFileOrFolder(target));
    } catch (err) {
      setError(failureSays(err));
    }
  };

  /** Rename, refusing an empty name and reporting a refusal from the host. */
  const doRename = async () => {
    if (!renaming) return;
    const leaf = renaming.name.trim();
    if (!leaf) return;
    const target = joinIn(dir, leaf);
    try {
      await fs.rename(renaming.path, target);
      setRenaming(null);
      const rows = await load(dir);
      setSelected(rows?.find((e) => e.name === leaf)?.path ?? target);
    } catch (err) {
      // ⚠ Reported and the prompt KEPT, so the name they typed is still there
      // to correct — "already exists" is the common case and retyping it is the
      // last thing they want.
      setError(failureSays(err));
    }
  };

  const doDelete = async () => {
    if (!confirmDelete) return;
    try {
      await fs.remove(confirmDelete.path);
      setConfirmDelete(null);
      await load(dir);
    } catch (err) {
      setError(failureSays(err));
      setConfirmDelete(null);
    }
  };

  const doCreateFile = async () => {
    if (newFile === null) return;
    const leaf = newFile.trim();
    if (!leaf) return;
    try {
      await fs.createFile(joinIn(dir, leaf));
      setNewFile(null);
      const rows = await load(dir);
      setSelected(rows?.find((e) => e.name === leaf)?.path ?? joinIn(dir, leaf));
    } catch (err) {
      setError(failureSays(err));
    }
  };

  /**
   * The right-click menu. `entry` is null when empty space was clicked.
   *
   * ⚠ **Delete is last and separated.** It is the one item here with no undo,
   * and putting it against the edge of the menu rather than beside Rename is
   * the cheapest thing that stops a slipped click from being irreversible.
   */
  const contextItems = (entry: DirEntry | null): ContextMenuItem[] => {
    const onEntry: ContextMenuItem[] = entry
      ? [
          {
            label: entry.isDir ? text.openFolder : text.choose,
            onClick: () => void activate(entry),
          },
          {
            label: text.rename,
            onClick: () => setRenaming({ path: entry.path, name: entry.name }),
          },
        ]
      : [];
    return [
      ...onEntry,
      { label: text.newFolderItem, onClick: () => setNewFolder(""), separatorBefore: onEntry.length > 0 },
      { label: text.newFileItem, onClick: () => setNewFile("") },
      { label: text.refresh, onClick: () => void load(dir) },
      ...(entry
        ? [
            {
              label: text.deleteItem,
              onClick: () => setConfirmDelete(entry),
              separatorBefore: true,
            },
          ]
        : []),
    ];
  };

  const activate = async (e: DirEntry) => {
    const action = activateAction({ mode: req.mode, entry: e });
    switch (action.kind) {
      case "enter":
        return void goTo(action.path, dir);
      case "name":
        return setName(action.name);
      case "files":
        await chooseFile(action.paths[0]);
        return;
      /**
       * ⚠⚠ **Folder mode, on a FILE — and this is the fix.** It used to fall
       * through to `chooseFile`, which in a non-save mode is `finish([path])`,
       * so a folder request was answered with a file and written straight into
       * a persisted setting. `.filedlg-row.is-inert` DIMS the row and stops
       * nothing, so the refusal has to be a decision rather than a style.
       * `fileDialogActivate.ts` holds the rule and the account.
       */
      case "none":
        return;
    }
  };

  return (
    /**
     * ⚠⚠ **`filedlg-backdrop` exists to STACK, and the defect it fixes is
     * structural.** Every modal in the app shares `.modal-backdrop`, which
     * carries one `z-index` — so among equals the DOM decides, and `App` mounts
     * this chooser BEFORE `NewFileDialog` and `PlotPreview`. **A dialog that
     * opened the chooser therefore covered it**: driven on `:98`, pressing
     * `Plot…` left the save chooser visible only as a sliver down the left edge,
     * still taking keystrokes, looking for all the world as though the button
     * had done nothing.
     *
     * A file dialog is always a NESTED request — something else asked for it —
     * so it belongs above whatever asked. The rule is in the host's stylesheet
     * (`tokens.css`), which is where a z-index can be reasoned about against the
     * app's other layers; this file only names the hook.
     *
     * ⚠ **A host that ports this component must carry the rule.** The Editor's
     * first port forgot the stylesheet entirely and every row rendered as
     * run-together text with five green gates saying nothing — nothing in either
     * repo renders CSS. `chooserBackdropStacks.test.ts` is Draft's guard.
     */
    <div className="modal-backdrop filedlg-backdrop" onClick={() => finish(null)}>
      <div
        ref={dialogRef}
        className="modal modal-wide filedlg"
        onClick={(ev) => ev.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={req.title}
        onKeyDown={(ev) => {
          if (ev.key === "Escape") {
            /**
             * ⚠⚠ **Escape closes the INNERMOST thing open, not the dialog.**
             * Found by driving: opening the format dropdown and pressing Escape
             * to dismiss it cancelled the whole Save — losing the name typed and
             * the folder navigated to, for pressing the key that everywhere else
             * means "never mind, not that".
             *
             * ⚠ **A `Select` renders its list through a PORTAL**, so it is not a
             * DOM ancestor of this handler and cannot stop the event on its way
             * up. Asking the document whether a popup is open is what answers
             * "is something nearer than me listening" — inspecting the event's
             * target cannot, because the target is outside this tree.
             */
            if (document.querySelector(".uisel-popup")) return;
            ev.stopPropagation();
            finish(null);
            return;
          }
          /**
           * ⚠ **Enter accepts from anywhere in the dialog, not only the name
           * field.** Found by driving: with focus away from that field, Enter
           * did nothing and the button had to be clicked — in a dialog that had
           * just been given arrow keys and type-ahead, which is exactly where a
           * drafter's hands would be.
           *
           * ⚠ **Skipped when something nearer has already answered.** The path
           * box navigates, the list opens a folder, a `Select` chooses an
           * option, and a button turns Enter into its own click. Accepting on
           * top of any of those makes one keypress do two things — which on a
           * Save that overwrites is the worst possible pair.
           */
          if (ev.key !== "Enter" || ev.defaultPrevented) return;
          // A `Select` with its list OPEN owns Enter — that keypress is choosing
          // an option, not accepting the dialog. Same portal problem as Escape,
          // so the same question: ask the document, not the target.
          if (document.querySelector(".uisel-popup")) return;
          const el = ev.target as HTMLElement;
          /**
           * ⚠ **A CLOSED `Select` does NOT swallow Enter, and the first version
           * of this fix got that wrong.** It skipped `.uisel` outright, which
           * left the exact case that prompted it — focus on the format dropdown,
           * Enter, nothing happens — still dead. Verified by driving, which is
           * also the only way it was ever going to be noticed.
           *
           * Real buttons keep their own Enter, because Enter on Cancel must
           * cancel rather than save. The select TRIGGER is a button too, hence
           * the exception rather than a plain button check.
           */
          if (el.closest("button") && !el.closest(".uisel")) return;
          ev.preventDefault();
          void accept();
        }}
      >
        <header className="modal-head">
          <strong>{req.title}</strong>
          <span className="spacer" />
          {/* ⚠ The app's Toggle, not a raw checkbox. The project's standing rule —
              a toggle wherever one is possible — and `Toggle`'s own note gives
              the reason: a checkbox says "include this in what I am about to
              do", a switch says "this mode is on", and showing hidden files is
              a mode. It also carries `role="switch"`, so a screen reader
              announces on/off rather than checked/unchecked. */}
          <Toggle
            label={text.hiddenFiles}
            checked={showHidden}
            onChange={setShowHidden}
            inline
          />
        </header>

        <div className="filedlg-crumbs">
          {/* ⚠ Back and Forward move WITHOUT recording, or the two buttons
              would fight each other: stepping back and then forward would push
              each step onto the other stack and neither would ever empty. */}
          <button
            className="btn"
            title={text.back}
            aria-label={text.back}
            disabled={back.length === 0}
            onClick={goBack}
          >
            ←
          </button>
          <button
            className="btn"
            title={text.forward}
            aria-label={text.forward}
            disabled={forward.length === 0}
            onClick={goForward}
          >
            →
          </button>
          <button
            className="btn"
            title={text.upOneFolder}
            aria-label={text.upOneFolder}
            onClick={async () => {
              const up = await fs.parentDir(dir);
              if (up && up !== dir) await goTo(up, dir);
            }}
          >
            ↑
          </button>
          {/* ⚠ Typing a path is the other half of reachability: the filter picker
              lets an unexpected FILE be seen, this lets an unexpected FOLDER be
              got to, and between them nothing on the disk is unreachable.
              ⚠⚠ It SPANS the bar because the read-only breadcrumb trail that used
              to share this row is gone (decided 2026-08-13, taking the
              Editor's layout) — one address, editable, rather than the same path
              twice with only one of them usable. `↑` is what replaces climbing
              the trail by clicking a crumb, and it was already here. */}
          <input
            className="filedlg-path"
            aria-label={text.path}
            value={pathText}
            spellCheck={false}
            onChange={(ev) => setPathText(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter") {
                ev.preventDefault();
                void goToTyped();
              }
            }}
          />
          <button
            className={"btn" + (pinned ? " btn-primary" : "")}
            title={pinned ? text.removeThisFolderFromFavorites : text.addThisFolderToFavorites}
            aria-label={pinned ? text.removeFromFavorites : text.addToFavorites}
            onClick={() =>
              prefs.onFavouritesChange(
                pinned ? favourites.filter((f) => f !== dir) : [...favourites, dir],
              )
            }
          >
            {pinned ? "★" : "☆"}
          </button>
          <button className="btn filedlg-wide" title={text.newFolder} onClick={() => setNewFolder("")}>
            {text.newFolderButton}
          </button>
        </div>

        {/* ⚠ Mouse buttons 3/4 are Back/Forward on every file manager, and the
            browser reports them on `mouseup` as `button` 3 and 4. Bound on the
            dialog body rather than the list so they work wherever the pointer
            is — a drafter reaching for Back does not aim first. */}
        <div
          className="filedlg-main"
          onMouseUp={(ev) => {
            if (ev.button === 3) {
              ev.preventDefault();
              goBack();
            } else if (ev.button === 4) {
              ev.preventDefault();
              goForward();
            }
          }}
        >
          <nav className="filedlg-places" aria-label={text.places}>
            {favourites.length > 0 && (
              <>
                <span className="filedlg-place-head">{text.favorites}</span>
                {favourites.map((p) => (
                  <span key={p} className="filedlg-fav-row">
                    <button
                      className={"filedlg-place" + (p === dir ? " is-current" : "")}
                      title={p}
                      onClick={() => void goTo(p, dir)}
                    >
                      {leafOf(p) || p}
                    </button>
                    {/* ⚠ Unpinning lives WITH the favourite. A pinned folder that
                        can only be removed by editing settings.json is a door
                        that opens one way. */}
                    <button
                      className="filedlg-unpin"
                      title={text.removeNamedFromFavorites(p)}
                      aria-label={text.removeNamedFromFavorites(p)}
                      onClick={() =>
                        prefs.onFavouritesChange(favourites.filter((f) => f !== p))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </>
            )}
            {recent.length > 0 && (
              <>
                <span className="filedlg-place-head">{text.recent}</span>
                {/* The app already keeps this list for its own menu; showing it
                    here costs one read and saves the walk back to a folder the
                    drafter was in ten minutes ago. */}
                {recent.slice(0, 5).map((p) => (
                  <button
                    key={p}
                    className="filedlg-place filedlg-recent"
                    title={p}
                    onClick={() => {
                      setSelected(p);
                      void (async () => {
                        const up = await fs.parentDir(p);
                        if (up) await load(up);
                        setSelected(p);
                        if (isSave) setName(leafOf(p));
                        setNameTyped(false);
                      })();
                    }}
                  >
                    {leafOf(p)}
                  </button>
                ))}
                <span className="filedlg-place-head">{text.places}</span>
              </>
            )}
            {places.map(([label, path]) => (
              <button
                key={path}
                className={"filedlg-place" + (path === dir ? " is-current" : "")}
                onClick={() => void goTo(path, dir)}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* ⚠ Arrow keys, Enter and type-ahead, because this is a CAD app and
              the drafter's hands are already on the keyboard — the same argument
              §11.1 makes for every action being typeable. */}
          <div
            className="filedlg-list"
            role="listbox"
            aria-label={text.files}
            tabIndex={0}
            ref={listRef}
            onContextMenu={(ev) => {
              // ⚠ Right-clicking EMPTY space is still a menu — that is where
              // "new folder" and "new file" are asked for, and an empty folder
              // is exactly when a drafter wants them.
              if (ev.target !== ev.currentTarget) return;
              ev.preventDefault();
              setMenu({ x: ev.clientX, y: ev.clientY, entry: null });
            }}
            onKeyDown={(ev) => {
              if (rows.length === 0) return;
              const at = rows.findIndex((r) => r.path === selected);
              if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
                ev.preventDefault();
                const next =
                  ev.key === "ArrowDown"
                    ? Math.min(rows.length - 1, at + 1)
                    : Math.max(0, at <= 0 ? 0 : at - 1);
                const row = rows[next];
                setSelected(row.path);
                if (!row.isDir && isSave) setName(row.name);
                // ⚠ Moving the caret is choosing a row, which is no longer
                // "the name I typed" — same reading as a click.
                setNameTyped(false);
                return;
              }
              if (ev.key === "Enter") {
                ev.preventDefault();
                const row = rows[at];
                if (row) void activate(row);
                return;
              }
              // Type-ahead: jump to the next entry starting with the letter.
              if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
                const ch = ev.key.toLowerCase();
                const from = at + 1;
                const order = [...rows.slice(from), ...rows.slice(0, Math.max(0, from))];
                const hit = order.find((r) => r.name.toLowerCase().startsWith(ch));
                if (hit) {
                  setSelected(hit.path);
                  setNameTyped(false);
                }
              }
            }}
          >
            {error && <p className="filedlg-error">{error}</p>}
            {!error && rows.length === 0 && (
              <p className="filedlg-empty">{text.nothingMatching(format.label)}</p>
            )}
            {rows.map((e) => (
              <div
                key={e.path}
                role="option"
                aria-selected={rowIsLit(e, selected, marked, allowMultiple)}
                className={
                  "filedlg-row" +
                  (e.isDir ? " is-dir" : "") +
                  // ⚠ A file in FOLDER mode is context, not a choice: listed
                  // because "does this folder hold my drawings" is the question
                  // being answered, dimmed because double-clicking it does
                  // nothing at all.
                  (isFolder && !e.isDir ? " is-inert" : "") +
                  (rowIsLit(e, selected, marked, allowMultiple) ? " is-selected" : "")
                }
                onClick={(ev) => {
                  setSelected(e.path);
                  // ⚠ In EVERY mode, not just save: the name bar is what Rename
                  // edits, so an open-mode selection has to reach it too.
                  if (!e.isDir) setName(e.name);
                  // ⚠ A click on ANY row — a folder too — makes the selection
                  // the answer again, so a name typed earlier stops outranking it.
                  setNameTyped(false);
                  // ⚠ The tick rules live in `fileDialogAccept`, where they can
                  // be tested — a folder is never ticked, and what a PLAIN click
                  // does to the set is the whole of why that function has a name.
                  setMarked((prev) => markClick(prev, e, ev.ctrlKey || ev.metaKey, allowMultiple));
                }}
                onDoubleClick={() => void activate(e)}
                onContextMenu={(ev) => {
                  ev.preventDefault();
                  setSelected(e.path);
                  setMenu({ x: ev.clientX, y: ev.clientY, entry: e });
                }}
              >
                <span className="filedlg-name">
                  {e.isDir ? "📁" : "📄"} {e.name}
                </span>
                <span className="filedlg-size">{formatSize(e.size, e.isDir)}</span>
                <span className="filedlg-when">{formatModified(e.modified, now)}</span>
              </div>
            ))}
          </div>

          {/* ⚠ **Keyed by the path**, so moving the selection remounts the
              host's component rather than leaving it showing the last file's
              history while it loads the next one's. Selection moves with the
              arrow keys, so that stale frame would be most of what a drafter
              sees. */}
          {/* ⚠ The column is held open from the moment a host supplies a
              preview at all, not from the first selection. Rendering it only
              once something is selected narrowed the file list by its whole
              width under the pointer that had just clicked a row — the same
              reflow the fixed width exists to prevent, moved to the one moment
              it is most disruptive. A host that offers previews has spent the
              width; when to spend it is not a second decision. */}
          {preview && (
            <aside className="filedlg-preview" key={selected ?? ""}>
              {selected ? preview(selected) : null}
            </aside>
          )}
        </div>

        {/**
         * ⚠⚠ **TWO COLUMNS, not one strip** — the Editor's layout, adopted
         * 2026-08-13. The fields stack (Rename beside the name bar,
         * the format row under it) and the actions stack beside them, so Open
         * lands next to the name it acts on and Cancel next to the format row.
         * One 28px row height is set in `tokens.css` on the ROWS rather than per
         * control, because two columns each sizing themselves from their own
         * contents is how the Editor's came out seven pixels apart.
         */}
        <footer className="modal-foot filedlg-foot">
          <div className="filedlg-foot-fields">
            {!isFolder && (
              <div className="filedlg-foot-row">
                {/**
                 * ⚠ **Rename lives here in OPEN mode, where the name bar is
                 * otherwise idle.** Save owns the field for the name being
                 * written; open mode had a field showing the selected file and
                 * nothing to do with it. ⚠ Disabled until the text actually
                 * DIFFERS from the file's own leaf, so pressing it can never be
                 * a no-op that looks like a failure.
                 */}
                {!isSave && (
                  <button
                    className="btn"
                    disabled={!selected || !name.trim() || name.trim() === selectedLeaf}
                    title={text.renameSelected}
                    onClick={async () => {
                      if (!selected) return;
                      try {
                        await fs.rename(selected, joinIn(dir, name.trim()));
                        setSelected(null);
                        /**
                         * ⚠ `load`, not `goTo(dir, dir)`: `goTo` returns at
                         * once when the target IS the folder, so the listing
                         * was never re-read and the renamed file went on
                         * showing its OLD name until the drafter navigated.
                         */
                        await load(dir);
                      } catch (e) {
                        setError(failureSays(e));
                      }
                    }}
                  >
                    {text.renameButton}
                  </button>
                )}
                <input
                  ref={nameRef}
                  className="filedlg-nameinput"
                  value={name}
                  aria-label={text.fileName}
                  spellCheck={false}
                  onChange={(ev) => {
                    setName(ev.target.value);
                    setNameTyped(true);
                    // ⚠ A refusal is about the name it quoted; once that name
                    // is being corrected, it is no longer true of the field.
                    setError(null);
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter") {
                      /**
                       * ⚠ **`preventDefault`, or Enter accepted TWICE.** The
                       * dialog's own handler accepts on any Enter it sees that
                       * nothing nearer has claimed, and this one bubbled up to
                       * it unclaimed — two `accept()`s per keypress, two stats,
                       * and on a save two overwrite questions racing. The first
                       * answer always won, so nothing showed; claiming the key
                       * is what makes one press one accept.
                       */
                      ev.preventDefault();
                      void accept();
                    }
                  }}
                />
              </div>
            )}
            {/* ⚠ Its own row, spanning the dialog, BELOW the name bar it acts on:
                in save mode changing the format REWRITES that name's extension,
                so the two belong stacked and adjacent rather than at opposite
                ends of one strip.
                ⚠ In SAVE mode this chooses the format WRITTEN, not merely what is
                listed — the design point that a new file type should not need a
                new command and a new menu entry. */}
            <div className="filedlg-foot-row">
              {!isFolder && (
                <Select
                  ariaLabel={isSave ? text.saveAsType : text.filesOfType}
                  className="filedlg-format"
                  value={String(formatIndex)}
                  options={formats.map((f, i) => ({
                    value: String(i),
                    label: f.extensions.length
                      ? `${f.label} (${f.extensions.map((e) => "." + e).join(", ")})`
                      : f.label,
                  }))}
                  onChange={(v: string) => {
                    const next = Number(v);
                    const from = format.extensions[0] ?? "";
                    const to = formats[next]?.extensions[0] ?? "";
                    setFormatIndex(next);
                    if (isSave) setName((n) => renameForFormat(n, from, to));
                  }}
                />
              )}
              {detail && <span className="filedlg-detail">{detail}</span>}
            </div>
          </div>
          {/* ⚠ A COLUMN at the right, beside the fields rather than under them.
              Without a container of its own the footer's column layout would
              stretch each button across the whole dialog. */}
          <div className="filedlg-foot-actions">
            {/* ⚠ The primary action FIRST, so it lands beside the name bar it
                acts on; Cancel sits under it beside the format row. */}
            <button
              className="btn btn-primary"
              // ⚠ From the SAME module as `accept`, so the button cannot be live
              // for a state the action calls "none" — the Editor's own note, and
              // the reason both live in `fileDialogAccept.ts` rather than one
              // being an inline ternary here.
              disabled={
                !typedOpen &&
                !acceptEnabled({
                  mode: req.mode,
                  name,
                  selected,
                  selectedIsDir: entries.some((e) => e.path === selected && e.isDir),
                  marked,
                  allowMultiple,
                })
              }
              onClick={() => void accept()}
            >
              {isFolder ? text.chooseFolder : isSave ? text.save : text.open}
            </button>
            <button className="btn" onClick={() => finish(null)}>
              {text.cancel}
            </button>
          </div>
        </footer>

        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            items={contextItems(menu.entry)}
          />
        )}

        {renaming && (
          <div className="filedlg-confirm">
            <p>
              {text.renameHeading} <strong>{leafOf(renaming.path)}</strong>
            </p>
            <input
              className="filedlg-nameinput"
              aria-label={text.newName}
              autoFocus
              value={renaming.name}
              spellCheck={false}
              onChange={(ev) => setRenaming({ ...renaming, name: ev.target.value })}
            />
            <div className="filedlg-confirm-actions">
              <button className="btn" onClick={() => setRenaming(null)}>
                {text.cancel}
              </button>
              <button
                className="btn btn-primary"
                disabled={!renaming.name.trim()}
                onClick={() => void doRename()}
              >
                {text.renameButton}
              </button>
            </div>
          </div>
        )}

        {newFile !== null && (
          <div className="filedlg-confirm">
            <p>
              {text.newFileIn} <strong>{leafOf(dir) || dir}</strong>
            </p>
            <input
              className="filedlg-nameinput"
              aria-label={text.newFileName}
              autoFocus
              value={newFile}
              spellCheck={false}
              onChange={(ev) => setNewFile(ev.target.value)}
            />
            <div className="filedlg-confirm-actions">
              <button className="btn" onClick={() => setNewFile(null)}>
                {text.cancel}
              </button>
              <button
                className="btn btn-primary"
                disabled={!newFile.trim()}
                onClick={() => void doCreateFile()}
              >
                {text.create}
              </button>
            </div>
          </div>
        )}

        {confirmDelete && (
          <div className="filedlg-confirm">
            <p>
              {text.deleteConfirmBefore} <strong>{confirmDelete.name}</strong>{" "}
              {text.deleteConfirmAfter}
              <br />
              {/* ⚠ The copy CHANGED with the mechanism. It read "this cannot be
                  undone — there is no trash", which was true of an unlink and is
                  now a lie: a warning that overstates is a warning a drafter
                  learns to click past. */}
              <span className="filedlg-note">{text.deleteNote}</span>
            </p>
            <div className="filedlg-confirm-actions">
              <button className="btn btn-primary" onClick={() => setConfirmDelete(null)}>
                {text.keepIt}
              </button>
              <button className="btn btn-danger" onClick={() => void doDelete()}>
                {text.moveToTrash}
              </button>
            </div>
          </div>
        )}

        {newFolder !== null && (
          <div className="filedlg-confirm">
            <p>
              {text.newFolderIn} <strong>{leafOf(dir) || dir}</strong>
            </p>
            <input
              className="filedlg-nameinput"
              aria-label={text.newFolderName}
              autoFocus
              value={newFolder}
              spellCheck={false}
              onChange={(ev) => setNewFolder(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") ev.currentTarget.blur();
              }}
            />
            <div className="filedlg-confirm-actions">
              <button className="btn" onClick={() => setNewFolder(null)}>
                {text.cancel}
              </button>
              <button
                className="btn btn-primary"
                disabled={!newFolder.trim()}
                onClick={() => {
                  const target = joinIn(dir, newFolder.trim());
                  void (async () => {
                    try {
                      await fs.makeDir(target);
                      setNewFolder(null);
                      await load(target);
                    } catch (err) {
                      // ⚠ Reported INSIDE the prompt, so the name they typed is
                      // still there to correct rather than retyped from scratch.
                      setError(failureSays(err));
                      setNewFolder(null);
                    }
                  })();
                }}
              >
                {text.create}
              </button>
            </div>
          </div>
        )}

        {confirmOverwrite && (
          <div className="filedlg-confirm">
            <p>
              <strong>{leafOf(confirmOverwrite)}</strong> {text.overwriteAfter}
            </p>
            {/* ⛔⛔ **The existence prompt above answers a DIFFERENT question.** A
                drafter choosing Replace is deliberately overwriting an old file;
                nothing told them the target is open in another tab right now,
                and saving onto it aims two tabs at one path — after which the
                next tab to save destroys the other's work. Measured 2026-09-10:
                a 22-entity drawing, one line saved from each of two tabs, and
                the file came back with 23 objects rather than 24.

                ⚠ The NOTE arrives as a function on `text`, like `notAFolder`
                and `noSuchFileOrFolder`, so this component still imports
                nothing outside `ui/common` — the caller knows which documents
                are open, and this only renders the sentence it is handed. */}
            {confirmNote && <p className="filedlg-confirm-note">{confirmNote}</p>}
            <div className="filedlg-confirm-actions">
              <button className="btn btn-primary" onClick={() => { setConfirmOverwrite(null); setConfirmNote(null); }}>
                {text.keepIt}
              </button>
              {/* ⚠ The DESTRUCTIVE action is not the primary one. Both were
                  accent-filled and indistinguishable, which on a confirm about
                  overwriting a drawing is the one place that must not be a
                  coin-toss. */}
              <button className="btn btn-danger" onClick={() => finish(confirmOverwrite === null ? null : [confirmOverwrite])}>
                {text.replace}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
