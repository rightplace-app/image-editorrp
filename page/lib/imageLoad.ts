import { pathBasename, pathDirname } from "./path-utils.js";

export type ImageLoadStage = "read" | "decode" | "outside" | "unknown";

export interface ImageLoadErrorDetails {
  title: string;
  message: string;
  hint: string;
  technicalDetails: string;
  stage: ImageLoadStage;
}

interface LoadImageViaBase64Input {
  filePath: string;
  openImage: (args: { path: string; basePath: string }) => Promise<string>;
  loadDataUrl: (dataUrl: string) => Promise<void>;
}

export class ImageLoadFailure extends Error {
  readonly stage: ImageLoadStage;
  readonly technicalDetails: string;

  constructor(stage: ImageLoadStage, cause: unknown) {
    const technicalDetails = errorText(cause);
    super(technicalDetails);
    this.name = "ImageLoadFailure";
    this.stage = stage;
    this.technicalDetails = technicalDetails;
  }
}

export function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    for (const key of ["message", "error", "detail", "reason"]) {
      if (typeof record[key] === "string" && record[key].trim()) {
        return record[key];
      }
    }
    try {
      return JSON.stringify(error);
    } catch {
      // Fall through to the stable fallback below.
    }
  }
  return "No technical error details were returned.";
}

function mimeFromPath(filePath: string): string {
  const ext = pathBasename(filePath).split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "avif") return "image/avif";
  if (ext === "bmp") return "image/bmp";
  if (ext === "ico") return "image/x-icon";
  return "image/jpeg";
}

export async function loadImageViaBase64({
  filePath,
  openImage,
  loadDataUrl,
}: LoadImageViaBase64Input): Promise<void> {
  let base64: string;
  try {
    base64 = await openImage({
      path: filePath,
      basePath: pathDirname(filePath),
    });
  } catch (error) {
    throw new ImageLoadFailure("read", error);
  }

  if (!base64.trim()) {
    throw new ImageLoadFailure("read", "The staged image file contained no data.");
  }

  try {
    await loadDataUrl(`data:${mimeFromPath(filePath)};base64,${base64}`);
  } catch (error) {
    throw new ImageLoadFailure("decode", error);
  }
}

export function describeImageLoadFailure(
  error: unknown,
  filePath: string,
): ImageLoadErrorDetails {
  const stageValue =
    error && typeof error === "object" && "stage" in error
      ? (error as { stage?: unknown }).stage
      : undefined;
  const stage: ImageLoadStage =
    stageValue === "read" || stageValue === "decode" ? stageValue : "unknown";
  const technicalDetails =
    error instanceof ImageLoadFailure ? error.technicalDetails : errorText(error);
  const technicalLower = technicalDetails.toLowerCase();

  if (stage === "read") {
    let hint = "Retry the load. If it continues, check that RightPlace can access its temporary files.";
    if (
      technicalLower.includes("no such file") ||
      technicalLower.includes("not found") ||
      technicalLower.includes("cannot resolve target")
    ) {
      hint = "The temporary file no longer exists. Close the editor and open the image from WordPress Media again.";
    } else if (
      technicalLower.includes("permission") ||
      technicalLower.includes("denied") ||
      technicalLower.includes("scope")
    ) {
      hint = "RightPlace does not currently have permission to read the temporary file. Retry after reopening the app.";
    } else if (technicalLower.includes("base path")) {
      hint = "RightPlace could not resolve the temporary folder containing the staged image. Retry the load or reopen the image.";
    }

    return {
      title: `Couldn’t load ${pathBasename(filePath, "image")}`,
      message: "RightPlace downloaded the attachment, but the editor could not read the temporary image file.",
      hint,
      technicalDetails,
      stage,
    };
  }

  if (stage === "decode") {
    return {
      title: `Couldn’t load ${pathBasename(filePath, "image")}`,
      message: "The image file was read, but the editor could not decode its contents.",
      hint: "The file may be corrupt, use an unsupported format, have the wrong extension, or contain non-image data returned by the website.",
      technicalDetails,
      stage,
    };
  }

  return {
    title: `Couldn’t load ${pathBasename(filePath, "image")}`,
    message: "The editor encountered an unexpected error while opening this image.",
    hint: "Retry the load. If it continues, close the editor and open the image from WordPress Media again.",
    technicalDetails,
    stage,
  };
}

/** True for an absolute path: an image an older version left outside the Resource's folder. */
export function isOutsideFolder(path: string): boolean {
  return /^([a-zA-Z]:)?[\\/]/.test(path);
}

/** A Resource made before 0.3 whose image is not in its folder yet. */
export function describeOutsideFolder(filePath: string): ImageLoadErrorDetails {
  return {
    title: `Bring ${pathBasename(filePath, "the image")} in`,
    message: "This image is outside the Image Editor folder. The editor now keeps each image in its Resource’s folder, so it can open and save it there.",
    hint: "Choose the image to copy it into the folder. The original file stays where it is.",
    technicalDetails: filePath,
    stage: "outside",
  };
}
