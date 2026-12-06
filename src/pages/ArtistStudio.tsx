import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, Disc3, Loader2, RefreshCw, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openAccount } from "../components/AccountDialog";
import { Cover } from "../components/Cover";
import { useAccount } from "../lib/account";
import {
  applyForArtist, artistMedia, loadStudio, publishRelease, RELEASE_LABELS, reviewApplication, saveArtist, uploadArtistFile,
  type Application, type ReleaseKind,
} from "../lib/artistCatalog";
import { go } from "../lib/settings";
import { ReleaseShelf } from "./Artist";

const fieldClass = "w-full rounded-xl bg-black/20 px-3 py-2.5 text-sm outline-none ring-1 ring-inset ring-white/10 focus:ring-accent/70";
const buttonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-full bg-white/[0.09] px-4 py-2 text-sm font-semibold hover:bg-white/[0.16] disabled:opacity-45";
const primaryClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-bold text-black hover:brightness-110 disabled:opacity-45";
const imageTypes = ".png,.jpg,.jpeg,.webp";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 space-y-1.5"><span className="block text-sm font-semibold">{label}</span>{children}</label>;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl bg-white/[0.04] p-5 ring-1 ring-inset ring-white/[0.07]">
      <h2 className="mb-4 text-xl font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export function ArtistStudio() {
  const me = useAccount((s) => s.me);
  const token = useAccount((s) => s.token);
  return (
    <div className="h-full overflow-y-auto px-6 pb-12 pt-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 flex items-center gap-4">
          <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent"><Disc3 className="size-6" /></div>
          <div>
            <h1 className="text-3xl font-extrabold tracking-[-0.04em]">Artist Studio</h1>
            <p className="mt-1 text-sm text-muted">Apply for an artist profile and publish your music on Glint.</p>
          </div>
        </header>
        {me && token ? <Studio key={token} admin={!!me.admin} /> : (
          <Panel title="Sign in to get started">
            <button type="button" className={primaryClass} onClick={() => openAccount()}>Sign in to Glint</button>
          </Panel>
        )}
      </div>
    </div>
  );
}

type StudioData = Awaited<ReturnType<typeof loadStudio>>;

function Studio({ admin }: { admin: boolean }) {
  const [data, setData] = useState<StudioData | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const running = useRef(false);
  const version = useRef(0);

  useEffect(() => {
    let active = true;
    const request = ++version.current;
    loadStudio().then(
      (studio) => { if (active && request === version.current) setData(studio); },
      (err) => { if (active && request === version.current) setError(err.message); },
    );
    return () => { active = false; };
  }, []);

  async function run(label: string, fn: (checkAccount: () => void) => Promise<void>, success = "") {
    if (running.current) return;
    running.current = true;
    ++version.current;
    const token = useAccount.getState().token;
    const checkAccount = () => {
      if (!token || useAccount.getState().token !== token) throw new Error("Your Glint account changed. Please try again.");
    };
    setMessage("");
    setError("");
    setBusy(label);
    try {
      checkAccount();
      await fn(checkAccount);
      setMessage(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      running.current = false;
      setBusy("");
    }
  }

  const refresh = () => run("Refreshing…", async () => setData(await loadStudio()));
  const app = data?.application ?? null;
  const artist = app && data && { name: app.name, bio: app.bio, handle: app.handle, avatar: data.avatar };
  return (
    <>
      <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm">
          {error && <p role="alert" className="text-red-300">{error}</p>}
          {busy && <p role="status" className="flex items-center gap-2 text-muted"><Loader2 className="size-4 animate-spin" />{busy}</p>}
          {message && <p role="status" className="text-accent">{message}</p>}
        </div>
        <button type="button" onClick={refresh} className={buttonClass} disabled={!!busy}><RefreshCw className="size-3.5" /> Refresh status</button>
      </div>
      {!data && !error && !busy && <p role="status" className="text-sm text-muted">Loading Artist Studio…</p>}
      {data && (
        <div className="space-y-5">
          {admin && (
            <Panel title="Artist applications">
              {!data.pending.length && <p className="text-sm text-muted">No applications to review.</p>}
              <div className="space-y-3">
                {data.pending.map((pending) => (
                  <Review
                    key={pending.id}
                    application={pending}
                    busy={!!busy}
                    onReview={(status, reason) => run("Saving decision…", async () => {
                      await reviewApplication(pending.id, status, reason);
                      setData((studio) => studio && { ...studio, pending: studio.pending.filter((a) => a.id !== pending.id) });
                    }, status === "approved" ? "Application approved." : "Application rejected.")}
                  />
                ))}
              </div>
            </Panel>
          )}
          {app?.status === "pending" ? (
            <Panel title="Application under review">
              <p className="text-sm text-muted">Your application for <strong className="text-white">{app.name}</strong> (@{app.handle}) is waiting for a Glint admin.</p>
            </Panel>
          ) : app?.status === "approved" && artist ? (
            <>
              <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                <Panel title="Artist profile">
                  <ArtistDetails
                    key={app.id}
                    application={app}
                    avatar={data.avatar}
                    busy={!!busy}
                    onSave={({ name, bio, photo, remove }) => run("Saving artist profile…", async (check) => {
                      const avatar = photo ? await uploadArtistFile(photo, "image") : remove ? null : undefined;
                      check();
                      const saved = await saveArtist({ name, bio, avatar });
                      setData((studio) => studio?.application ? {
                        ...studio, avatar: saved.avatar, application: { ...studio.application, name: saved.name, bio: saved.bio },
                      } : studio);
                    }, "Artist profile saved.")}
                  />
                </Panel>
                <Panel title="Publish a release">
                  <PublishForm
                    busy={!!busy}
                    onPublish={(input, done) => run("Preparing release…", async (check) => {
                      const tracks = [];
                      for (const [i, track] of input.tracks.entries()) {
                        check();
                        setBusy(`Uploading track ${i + 1} of ${input.tracks.length}…`);
                        tracks.push({ title: track.title, asset: await uploadArtistFile(track.file, "audio") });
                      }
                      check();
                      setBusy(input.cover ? "Uploading artwork…" : "Publishing release…");
                      const cover = input.cover ? await uploadArtistFile(input.cover, "image") : null;
                      check();
                      setBusy("Publishing release…");
                      const release = await publishRelease({ title: input.title, kind: input.kind, cover, tracks, rights: input.rights });
                      setData((studio) => studio && { ...studio, releases: [release, ...studio.releases] });
                      done();
                    }, `Published ${input.title.trim()}.`)}
                  />
                </Panel>
              </div>
              <ReleaseShelf artist={artist} releases={data.releases} />
            </>
          ) : (
            <Panel title={app ? "Reapply as an artist" : "Apply to be an artist"}>
              {app?.reason && <p className="mb-4 rounded-lg bg-white/[0.06] p-3 text-sm text-white/75">Application declined. {app.reason}</p>}
              <ApplicationForm
                key={app?.id ?? "new"}
                application={app}
                busy={!!busy}
                onApply={(input) => run("Submitting application…", async () => {
                  const application = await applyForArtist(input);
                  setData((studio) => studio && { ...studio, application });
                }, "Application submitted.")}
              />
            </Panel>
          )}
        </div>
      )}
    </>
  );
}

function ApplicationForm({ application, busy, onApply }: {
  application: Application | null;
  busy: boolean;
  onApply(input: Parameters<typeof applyForArtist>[0]): void;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onApply({ name: String(form.get("name")), handle: String(form.get("handle")), bio: String(form.get("bio")), proof: String(form.get("proof")) });
  };
  return (
    <form onSubmit={submit} className="max-w-2xl">
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Artist name"><input className={fieldClass} name="name" required maxLength={80} defaultValue={application?.name} /></Field>
          <Field label="Artist handle">
            <input className={fieldClass} name="handle" required minLength={3} maxLength={32} pattern={String.raw`[a-zA-Z0-9][a-zA-Z0-9_\-]{2,31}`} placeholder="yourartistname" defaultValue={application?.handle} />
          </Field>
        </div>
        <Field label="Bio"><textarea className={fieldClass} name="bio" rows={3} maxLength={600} defaultValue={application?.bio} /></Field>
        <Field label="Link to your music">
          <input className={fieldClass} name="proof" type="url" required maxLength={500} placeholder="https://…" defaultValue={application?.proof} />
        </Field>
        <button className={primaryClass}>Submit application</button>
      </fieldset>
    </form>
  );
}

function Review({ application, busy, onReview }: {
  application: Application;
  busy: boolean;
  onReview(status: "approved" | "rejected", reason?: string): void;
}) {
  const [reason, setReason] = useState("");
  return (
    <article className="space-y-3 rounded-xl bg-black/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words font-bold">{application.name}</h3>
          <p className="text-sm text-muted">@{application.handle}</p>
        </div>
        <a
          className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
          href={application.proof}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            if (!window.glint) return;
            e.preventDefault();
            void openUrl(application.proof).catch(() => {});
          }}
        >
          Open music link <ArrowUpRight className="size-4" />
        </a>
      </div>
      {application.bio && <p className="whitespace-pre-wrap break-words text-sm text-muted">{application.bio}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onReview("approved")} className={primaryClass} disabled={busy}>Approve</button>
        <input aria-label={`Rejection reason for ${application.name}`} className={`${fieldClass} min-w-40 flex-1`} maxLength={400} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for rejection" disabled={busy} />
        <button type="button" onClick={() => onReview("rejected", reason)} className={buttonClass} disabled={busy || !reason.trim()}>Reject</button>
      </div>
    </article>
  );
}

function ArtistDetails({ application, avatar, busy, onSave }: {
  application: Application;
  avatar: string | null;
  busy: boolean;
  onSave(input: { name: string; bio: string; photo: File | null; remove: boolean }): void;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [remove, setRemove] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({ name: String(form.get("name")), bio: String(form.get("bio")), photo, remove });
  };
  useEffect(() => {
    setPhoto(null);
    setRemove(false);
    if (fileInput.current) fileInput.current.value = "";
  }, [avatar]);
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="space-y-4">
        <div className="flex min-w-0 items-center gap-3">
          <Cover src={artistMedia(remove ? null : avatar)} seed={application.name} className="size-14 shrink-0" rounded="rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">@{application.handle}</p>
            <button type="button" onClick={() => go({ page: "artist", id: application.handle })} className="mt-1 inline-flex items-center gap-1 text-sm text-accent hover:underline">
              View artist page <ArrowUpRight className="size-3.5" />
            </button>
          </div>
        </div>
        <Field label="Artist name"><input className={fieldClass} name="name" required maxLength={80} defaultValue={application.name} /></Field>
        <Field label="Bio"><textarea className={fieldClass} name="bio" maxLength={600} rows={3} defaultValue={application.bio} /></Field>
        <Field label="Profile photo">
          <input ref={fileInput} className={fieldClass} type="file" accept={imageTypes} onChange={(e) => {
            setPhoto(e.currentTarget.files?.[0] ?? null);
            setRemove(false);
          }} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button className={primaryClass}>Save profile</button>
          {avatar && !remove && <button className={buttonClass} type="button" onClick={() => {
            setRemove(true);
            setPhoto(null);
            if (fileInput.current) fileInput.current.value = "";
          }}>Remove photo</button>}
        </div>
      </fieldset>
    </form>
  );
}

type DraftTrack = { key: string; title: string; file: File };
type ReleaseDraft = { title: string; kind: ReleaseKind; cover: File | null; tracks: DraftTrack[]; rights: boolean };

function PublishForm({ busy, onPublish }: { busy: boolean; onPublish(draft: ReleaseDraft, done: () => void): void }) {
  const [kind, setKind] = useState<ReleaseKind>("single");
  const [tracks, setTracks] = useState<DraftTrack[]>([]);
  const [rights, setRights] = useState(false);
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const image = data.get("cover");
    const cover = image instanceof File && image.size ? image : null;
    onPublish({ title: String(data.get("title")), kind, cover, tracks, rights }, () => {
      form.reset();
      setKind("single");
      setTracks([]);
      setRights(false);
      setError("");
    });
  };

  const move = (from: number, to: number) => setTracks((list) => {
    const next = [...list];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });

  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <Field label="Release title"><input className={fieldClass} name="title" required maxLength={120} /></Field>
          <Field label="Release type">
            <select className={`${fieldClass} [color-scheme:dark]`} value={kind} onChange={(e) => setKind(e.target.value as ReleaseKind)}>
              {Object.entries(RELEASE_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Audio files">
          <input className={fieldClass} type="file" accept=".mp3,.wav,.flac,.ogg,.opus,.m4a,.aac,.webm" multiple={kind !== "single"} onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            const count = kind === "single" ? files.length : tracks.length + files.length;
            if (!files.length) return;
            if (count > 25) return setError("Choose up to 25 tracks for a release.");
            const added = files.map((file) => ({ key: crypto.randomUUID(), file, title: file.name.replace(/\.[^.]+$/, "").slice(0, 120) }));
            setTracks((list) => kind === "single" ? added : [...list, ...added]);
            setError("");
          }} />
        </Field>
        {kind === "single" && tracks.length > 1 && <p className="text-sm text-amber-200">A single needs one track. Remove the extra tracks or change the release type.</p>}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {tracks.length > 0 && (
          <ol className="space-y-2">
            {tracks.map((track, i) => (
              <li key={track.key} className="flex min-w-0 items-center gap-2">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted">{i + 1}</span>
                <input aria-label={`Track ${i + 1} title`} className={`${fieldClass} min-w-0 flex-1`} value={track.title} required maxLength={120} onChange={(e) => {
                  const title = e.target.value;
                  setTracks((list) => list.map((t) => t.key === track.key ? { ...t, title } : t));
                }} />
                <div className="flex shrink-0 text-muted">
                  {tracks.length > 1 && (
                    <>
                      <button type="button" className="p-1 hover:text-white disabled:opacity-25" aria-label={`Move track ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-4" /></button>
                      <button type="button" className="p-1 hover:text-white disabled:opacity-25" aria-label={`Move track ${i + 1} down`} disabled={i === tracks.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-4" /></button>
                    </>
                  )}
                  <button type="button" className="p-1 hover:text-white" aria-label={`Remove track ${i + 1}`} onClick={() => setTracks((list) => list.filter((t) => t.key !== track.key))}><X className="size-4" /></button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <Field label="Cover artwork"><input className={fieldClass} name="cover" type="file" accept={imageTypes} /></Field>
        <label className="flex items-start gap-2 text-sm text-white/75">
          <input className="mt-0.5 size-4 shrink-0 accent-accent" type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
          I have the rights to publish this music and artwork.
        </label>
        <button className={primaryClass} disabled={!rights || !tracks.length || kind === "single" && tracks.length !== 1}>Publish release</button>
      </fieldset>
    </form>
  );
}
