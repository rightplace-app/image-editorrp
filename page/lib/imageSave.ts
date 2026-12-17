import { pathDirname } from "./path-utils.js";

export interface ImageSaveRequest {
  path: string;
  basePath: string;
  data: number[];
}

/** Build the host write request with an OS-aware filesystem security base. */
export function buildImageSaveRequest(path: string, data: number[]): ImageSaveRequest {
  return {
    path,
    basePath: pathDirname(path),
    data,
  };
}
