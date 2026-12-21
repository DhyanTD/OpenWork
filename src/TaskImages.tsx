import { useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { call } from "./api";
import { Dialog } from "./components";
import type { Task, TaskImage } from "./contracts";

const imageTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const taskImageAccept = imageTypes.join(",");

export function hasDesktopImageClipboard() {
  return isTauri() && /Linux/.test(navigator.userAgent);
}

export async function readDesktopClipboardImage(): Promise<TaskImage[]> {
  const image = await invoke<TaskImage | null>("read_clipboard_image");
  return image ? [image] : [];
}

export function clipboardImageFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files).filter(({ type }) =>
    type.startsWith("image/"),
  );
  if (files.length) return files;
  return Array.from(data.items).flatMap((item) => {
    const file =
      item.kind === "file" && item.type.startsWith("image/")
        ? item.getAsFile()
        : null;
    return file ? [file] : [];
  });
}

export function useTaskImages(task: Task | undefined) {
  return useQuery({
    queryKey: ["task-images", task?.id, task?.version],
    enabled: !!task,
    queryFn: async () =>
      (await call({ kind: "task_images", task_id: task!.id })).task_images ??
      [],
    gcTime: 0,
    retry: false,
  });
}

function imageSource(image: TaskImage) {
  return `data:${image.media_type};base64,${image.data}`;
}

export async function readTaskImage(file: File): Promise<TaskImage> {
  if (!imageTypes.includes(file.type)) {
    throw new Error("Choose a PNG, JPEG, WebP or GIF image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Each image can be up to 5 MB.");
  }
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
  const preview = new Image();
  preview.src = url;
  try {
    await preview.decode();
  } catch {
    throw new Error("Could not open this image.");
  }
  return {
    name: file.name.slice(0, 200) || "Pasted image",
    media_type: file.type,
    data: url.slice(url.indexOf(",") + 1),
  };
}

export function TaskImages({
  images,
  remove,
}: {
  images: TaskImage[];
  remove?: (index: number) => void;
}) {
  const [preview, setPreview] = useState<TaskImage>();
  if (!images.length) return null;
  return (
    <>
      <ul className="task-image-list" aria-label="Description images">
        {images.map((image, index) => (
          <li key={index}>
            <button
              type="button"
              className="task-image-thumbnail"
              aria-label={`View ${image.name}`}
              title={image.name}
              onClick={() => setPreview(image)}
            >
              <img src={imageSource(image)} alt="" />
            </button>
            {remove && (
              <button
                type="button"
                className="icon-button task-image-remove"
                aria-label={`Remove ${image.name}`}
                title="Remove image"
                onClick={() => remove(index)}
              >
                <X size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {preview && (
        <Dialog title={preview.name} wide close={() => setPreview(undefined)}>
          <img
            className="task-image-preview"
            src={imageSource(preview)}
            alt={preview.name}
          />
        </Dialog>
      )}
    </>
  );
}

export function SavedTaskImages({ task }: { task: Task }) {
  const images = useTaskImages(task);
  return images.isError ? (
    <p className="hint">Could not load description images.</p>
  ) : (
    <TaskImages images={images.data ?? []} />
  );
}
