"use client";

import { useEffect, useRef, useState } from "react";
import { ATTACHMENT_BUCKET, fileError, type Attachment } from "@/lib/attachments";
import { createClient } from "@/lib/supabase/client";

function isImage(type: string) {
  return /^image\/(png|jpeg|webp|gif|avif)$/i.test(type);
}

function Preview({ file }: { file: File | Attachment }) {
  const [src, setSrc] = useState("");
  const name = "filename" in file ? file.filename : file.name;
  const type = "content_type" in file ? file.content_type : file.type;

  useEffect(() => {
    if (!isImage(type)) return;
    let active = true;
    let url: string;
    async function load() {
      const blob = "object_path" in file
        ? (await createClient().storage.from(ATTACHMENT_BUCKET).download(file.object_path)).data
        : file;
      if (active && blob) {
        url = URL.createObjectURL(blob);
        setSrc(url);
      }
    }
    void load();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, type]);

  return src ? (
    // Private and local blobs are unavailable to the Next.js image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} className="size-16 rounded-md object-cover" />
  ) : (
    <span className="flex h-16 max-w-36 flex-col justify-center gap-1 px-3 text-xs">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
        {name.includes(".") ? name.split(".").pop()?.slice(0, 8) : "File"}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

export function AttachmentList({ files }: { files: Attachment[] }) {
  const [error, setError] = useState("");
  async function download(file: Attachment) {
    setError("");
    const result = await createClient().storage.from(ATTACHMENT_BUCKET)
      .createSignedUrl(file.object_path, 60, { download: file.filename });
    if (result.error) return setError(result.error.message);
    const link = document.createElement("a");
    link.href = result.data.signedUrl;
    link.download = file.filename;
    link.click();
  }
  if (!files.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((file) => (
        <button
          key={file.id}
          type="button"
          title={`Download ${file.filename} · ${Math.ceil(file.size_bytes / 1024)} KB`}
          aria-label={`Download ${file.filename}`}
          onClick={() => download(file)}
          className="rounded-lg border border-zinc-200 bg-white text-left shadow-sm hover:border-zinc-500"
        >
          <Preview file={file} />
        </button>
      ))}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function AttachmentField({
  label, children, files, onFiles, busy, saved = [],
}: {
  label: string;
  children: React.ReactNode;
  files: File[];
  onFiles: (files: File[]) => void;
  busy: boolean;
  saved?: Attachment[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");

  function add(incoming: FileList) {
    setOver(false);
    if (busy || !incoming.length) return;
    const added = Array.from(incoming);
    const problem = added.map(fileError).find(Boolean);
    setError(problem ?? "");
    if (!problem) onFiles([...files, ...added]);
  }

  return (
    <div
      className={`min-w-0 flex-1 rounded-lg border p-2 focus-within:border-zinc-500 ${over ? "border-violet-500 bg-violet-50 ring-2 ring-violet-200" : "border-zinc-200 bg-white"}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = busy ? "none" : "copy";
        setOver(!busy);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        add(e.dataTransfer.files);
      }}
    >
      {children}
      <AttachmentList files={saved} />
      {files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-3">
          {files.map((file, i) => (
            <div key={i} title={file.name} className="relative rounded-lg border border-zinc-200 bg-zinc-50">
              <Preview key={file.name + file.lastModified} file={file} />
              {!busy && (
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => onFiles(files.filter((_, index) => index !== i))}
                  className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-zinc-800 text-xs text-white hover:bg-black"
                >✕</button>
              )}
            </div>
          ))}
        </div>
      )}
      <input hidden multiple type="file" ref={input} disabled={busy}
        onChange={(e) => {
          if (e.target.files) add(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={busy}
        aria-label={`Attach files to ${label}`}
        title="Drop files here or choose files up to 6 MiB each"
        onClick={() => input.current?.click()}
        className="mt-1 flex items-center gap-1 rounded px-1 py-0.5 text-xs text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m21 11-9 9a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8-8" />
        </svg>
        {over ? "Drop files here" : busy && files.length ? "Uploading…" : "Attach files"}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
